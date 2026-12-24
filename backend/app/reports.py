import io
from datetime import datetime, timezone

from flask import Blueprint, jsonify, request, send_file
from flask_jwt_extended import get_jwt_identity, jwt_required
from reportlab.lib.pagesizes import A4
from reportlab.pdfgen import canvas

from . import db
from .models import (
    AptitudeAttempt, BehaviourAnalysis, CodingAttempt, FinalReport,
    InterviewEvaluation, InterviewSession, LearningRoadmap,
    PracticeExam, RejectionAnalysis, Resume, ResumeAnalysis, User,
)
from .exams import exam_number, scoped, utc
from .proctor import eye_summary, guard_for
from .workflow import complete_user_stage, require_stage

reports_bp = Blueprint("reports", __name__)


def latest(model, user_id):
    return scoped(model, user_id).order_by(model.id.desc()).first()


def latest_completed(model, user_id):
    """Newest finished attempt, so an unscored attempt never hides a real score."""
    return (
        scoped(model, user_id).filter(model.completed_at.isnot(None))
        .order_by(model.id.desc())
        .first()
    )


def behaviour_observations(user_id):
    """Everything here was measured during the exam and stored on the server."""
    guard = guard_for(user_id)
    eyes = eye_summary(user_id) or {}
    interview = latest_completed(InterviewSession, user_id)
    deliveries = [item.get("delivery") or {} for item in (interview.answers or [])] if interview else []
    spoken = [item for item in deliveries if item.get("spoken")]
    seconds = sum(item.get("seconds") or 0 for item in spoken)
    words = sum(item.get("words") or 0 for item in spoken)
    return {
        "eyes_on_screen_percentage": eyes.get("eyes_on_screen_percentage"),
        "face_visible_percentage": eyes.get("face_visible_percentage"),
        "look_aways": eyes.get("look_aways"),
        "extra_faces": eyes.get("extra_faces"),
        "extra_face_seconds": eyes.get("extra_face_seconds"),
        "eye_rounds": eyes.get("rounds") or {},
        "tab_switches": len(guard.leaves or []) if guard else 0,
        "answers_spoken": len(spoken),
        "answers_total": len(deliveries),
        "speaking_seconds": seconds or None,
        "words_per_minute": round(words / seconds * 60) if seconds >= 10 else None,
        "fillers": sum(item.get("fillers") or 0 for item in spoken) if spoken else None,
        "long_pauses": sum(item.get("long_pauses") or 0 for item in spoken) if spoken else None,
    }


def behaviour_feedback(seen):
    strengths, improve = [], []
    eyes, pace, fillers, pauses = seen["eyes_on_screen_percentage"], seen["words_per_minute"], seen["fillers"], seen["long_pauses"]
    if eyes is not None:
        if eyes >= 85:
            strengths.append(f"Your eyes stayed on the screen {eyes}% of the time.")
        else:
            improve.append(f"Your eyes were on the screen {eyes}% of the time. Keep notes and second screens out of reach, and look at the camera when you speak.")
    if seen["face_visible_percentage"] is not None and seen["face_visible_percentage"] < 90:
        improve.append("Your face left the picture at times. Sit so your head and shoulders fill the frame, with light in front of you.")
    if seen["tab_switches"]:
        improve.append(f"You left the exam tab {seen['tab_switches']} time{'s' if seen['tab_switches'] > 1 else ''}. In a real exam that can end your application.")
    else:
        strengths.append("You stayed in the exam from start to finish.")
    if pace is not None:
        if pace > 170:
            improve.append(f"You spoke at about {pace} words a minute, which is fast. Pause for a breath between points.")
        elif pace < 100:
            improve.append(f"You spoke at about {pace} words a minute, which is slow. Decide on your main point before you start talking.")
        else:
            strengths.append(f"You spoke at a comfortable pace, about {pace} words a minute.")
    if fillers is not None:
        if fillers >= 8:
            improve.append(f"You used {fillers} filler words such as \"basically\" or \"you know\". A short silence sounds more confident.")
        elif seen["speaking_seconds"] and seen["speaking_seconds"] >= 60:
            strengths.append("You used few filler words.")
    if pauses and pauses >= 4:
        improve.append(f"You stopped for a long pause {pauses} times. Plan each answer as situation, action, result.")
    return {
        "strengths": strengths or ["Not enough was measured to name a strength."],
        "areas_for_improvement": improve or ["Nothing stood out. Keep practising with new questions."],
        "interpretation_note": "These are measurements. Looking away or pausing does not show dishonesty or a lack of confidence, and it does not change your scores.",
    }


@reports_bp.post("/behaviour")
@jwt_required()
def behaviour():
    user_id = int(get_jwt_identity())
    user = db.session.get(User, user_id)
    require_stage(user, "behaviour_analysis", "Complete the AI Interview before Behaviour Analysis.")
    observations = behaviour_observations(user_id)
    report = BehaviourAnalysis(
        user_id=user_id,
        observations=observations,
        communication_feedback=behaviour_feedback(observations),
    )
    db.session.add(report)
    complete_user_stage(user, "behaviour_analysis")
    db.session.commit()
    return {"observations": observations, "communication_feedback": report.communication_feedback}


@reports_bp.post("/rejection")
@jwt_required()
def rejection():
    user_id = int(get_jwt_identity())
    user = db.session.get(User, user_id)
    require_stage(user, "rejection_analysis", "Complete Behaviour Analysis before Rejection Analysis.")
    resume = latest(Resume, user_id)
    analysis = resume.analysis if resume else None
    aptitude = latest_completed(AptitudeAttempt, user_id)
    coding = latest_completed(CodingAttempt, user_id)
    interview = latest_completed(InterviewSession, user_id)
    reasons = []
    if analysis and analysis.role_match_score < 70:
        reasons.append("The resume-to-role skill match is below 70%.")
    if analysis and analysis.missing_skills:
        reasons.append("Missing role-specific skills: " + ", ".join(analysis.missing_skills[:5]) + ".")
    if aptitude and aptitude.score is not None and aptitude.score < 60:
        reasons.append("Aptitude performance requires improvement.")
    if coding and coding.score is not None and coding.score < 60:
        reasons.append("Coding assessment performance requires improvement.")
    if interview and interview.technical_score is not None and interview.technical_score < 60:
        reasons.append("Role-specific technical interview responses need stronger evidence.")
    report = RejectionAnalysis(
        user_id=user_id,
        report={
            "possible_reasons": reasons or ["No dominant weakness was identified by the available evidence."],
            "disclaimer": "These are possible improvement areas, not an actual company rejection reason.",
            "recommendations": analysis.missing_skills[:5] if analysis else [],
        },
    )
    db.session.add(report)
    complete_user_stage(user, "rejection_analysis")
    db.session.commit()
    return report.report


@reports_bp.post("/roadmap")
@jwt_required()
def roadmap():
    user_id = int(get_jwt_identity())
    user = db.session.get(User, user_id)
    require_stage(user, "learning_roadmap", "Complete Rejection Analysis before the learning roadmap.")
    resume = latest(Resume, user_id)
    analysis = resume.analysis if resume else None
    aptitude = latest_completed(AptitudeAttempt, user_id)
    coding = latest_completed(CodingAttempt, user_id)
    missing = analysis.missing_skills if analysis else []
    skills = []
    for index, skill in enumerate(missing[:8]):
        skills.append({
            "skill": skill,
            "status": "Missing",
            "current": "Not established",
            "required": "Role-ready",
            "priority": index + 1,
            "topics": ["Fundamentals", "Practical application", "Assessment practice"],
        })
    report = LearningRoadmap(
        user_id=user_id,
        roadmap={
            "skills": skills,
            "weekly_schedule": [
                "Monday: fundamentals",
                "Tuesday: guided practice",
                "Wednesday: project implementation",
                "Thursday: mock questions",
                "Friday: timed assessment",
                "Weekend: review and build",
            ],
            "aptitude_gap": "Improve with timed practice" if aptitude and aptitude.score is not None and aptitude.score < 70 else "Maintain pace",
            "coding_gap": "Practice one medium problem daily" if coding and (coding.score is None or coding.score < 70) else "Maintain coding practice",
        },
    )
    db.session.add(report)
    complete_user_stage(user, "learning_roadmap")
    db.session.commit()
    return report.roadmap


def compile_report(user_id):
    """The current exam's results so far, whether or not it is finished."""
    resume = latest(Resume, user_id)
    analysis = resume.analysis if resume else None
    aptitude = latest_completed(AptitudeAttempt, user_id)
    coding = latest_completed(CodingAttempt, user_id)
    interview = latest_completed(InterviewSession, user_id)
    behaviour = latest(BehaviourAnalysis, user_id)
    rejection = latest(RejectionAnalysis, user_id)
    roadmap = latest(LearningRoadmap, user_id)
    review = InterviewEvaluation.query.filter_by(session_id=interview.id).first() if interview else None

    scores = {
        "resume_ats": analysis.ats_score if analysis else None,
        "role_match": analysis.role_match_score if analysis else None,
        "aptitude": aptitude.score if aptitude else None,
        "coding": coding.score if coding else None,
        "technical_interview": interview.technical_score if interview else None,
        "hr_interview": interview.hr_score if interview else None,
        "communication": interview.communication_score if interview else None,
    }
    weights = {
        "resume_ats": 0.13, "role_match": 0.14,
        "aptitude": 0.14, "coding": 0.20, "technical_interview": 0.17,
        "hr_interview": 0.11, "communication": 0.11,
    }
    available = [(key, value, weights[key]) for key, value in scores.items() if value is not None]
    overall = round(sum(value * weight for _, value, weight in available) / sum(weight for _, _, weight in available)) if available else 0
    return {
        "scores": scores,
        "overall_score": overall,
        "job_role_readiness": overall,
        "behaviour": behaviour.observations if behaviour else None,
        "interview_verdict": review.evaluation.get("verdict") if review else None,
        "possible_rejection_reasons": rejection.report["possible_reasons"] if rejection else [],
        "learning_roadmap": roadmap.roadmap if roadmap else None,
        "strong_skills": analysis.strong_skills if analysis else [],
        "missing_skills": analysis.missing_skills if analysis else [],
        "formula": "Available-score weighted average; unavailable scores are excluded, never treated as zero.",
    }


@reports_bp.get("/final")
@jwt_required()
def final_report():
    user_id = int(get_jwt_identity())
    user = db.session.get(User, user_id)
    saved = FinalReport.query.filter_by(user_id=user_id).first()
    if "final_dashboard" in (user.workflow.completed_stages or []) and saved:
        # Reloading the dashboard returns the stored report and changes nothing.
        return saved.report
    require_stage(user, "final_dashboard", "Complete the learning roadmap before the final dashboard.")
    report = compile_report(user_id)
    if saved:
        saved.report = report
    else:
        db.session.add(FinalReport(user_id=user_id, report=report))
    complete_user_stage(user, "final_dashboard")
    db.session.commit()
    return report


def supervision_lines(seen):
    lines = []
    if seen.get("eyes_on_screen_percentage") is not None:
        lines.append(f"Eyes on the screen {seen['eyes_on_screen_percentage']}% of the time; looked away {seen.get('look_aways') or 0} times.")
    if seen.get("extra_faces"):
        times = "once" if seen["extra_faces"] == 1 else f"{seen['extra_faces']} times"
        lines.append(f"Someone else was in the picture {times}, {seen.get('extra_face_seconds') or 0} seconds in all.")
    if seen.get("tab_switches") is not None:
        lines.append(f"Left the exam tab {seen['tab_switches']} times.")
    return lines


SCORE_LABELS = {
    "resume_ats": ("Resume (ATS)", "/100"),
    "role_match": ("Role match", "%"),
    "aptitude": ("Aptitude", "%"),
    "coding": ("Coding", "%"),
    "technical_interview": ("Technical interview", "/100"),
    "hr_interview": ("HR interview", "/100"),
    "communication": ("Communication", "/100"),
}


SKILL_NAMES = {
    "sql": "SQL", "aws": "AWS", "gcp": "GCP", "html": "HTML", "css": "CSS", "etl": "ETL", "nlp": "NLP",
    "power bi": "Power BI", "javascript": "JavaScript", "typescript": "TypeScript", "nosql": "NoSQL",
    "mysql": "MySQL", "postgresql": "PostgreSQL", "mongodb": "MongoDB", "node.js": "Node.js",
    "github": "GitHub", "numpy": "NumPy", "pytorch": "PyTorch", "tensorflow": "TensorFlow",
    "scikit-learn": "scikit-learn", "c++": "C++", "c#": "C#", "ci/cd": "CI/CD", "rest": "REST",
}


def pretty_skill(skill):
    key = str(skill).strip().lower()
    return SKILL_NAMES.get(key) or key.title()


def skill_line(skills):
    return [", ".join(pretty_skill(item) for item in skills)] if skills else []


def wrap_text(pdf, text, font, size, width):
    words, lines, line = str(text).split(), [], ""
    for word in words:
        trial = f"{line} {word}".strip()
        if pdf.stringWidth(trial, font, size) <= width:
            line = trial
        else:
            if line:
                lines.append(line)
            line = word
    if line:
        lines.append(line)
    return lines


@reports_bp.get("/final/pdf")
@jwt_required()
def final_pdf():
    user_id = int(get_jwt_identity())
    user = db.session.get(User, user_id)
    number = request.args.get("exam", type=int)
    earlier = PracticeExam.query.filter_by(user_id=user_id, number=number).first() if number else None
    if earlier and earlier.summary:
        if earlier.summary["status"] != "finished":
            return {"error": "Only finished exams have a report."}, 404
        report = earlier.summary["report"]
        role = earlier.job_role or "Not selected"
        finished = datetime.fromisoformat(earlier.summary["last_activity"]) if earlier.summary.get("last_activity") else utc(earlier.started_at)
    else:
        saved = FinalReport.query.filter_by(user_id=user_id).first()
        finished_now = number == exam_number(user_id) and latest_completed(InterviewSession, user_id)
        if number and number != exam_number(user_id) or not (saved or finished_now):
            return {"error": "Open the final dashboard before downloading the report."}, 404
        report = compile_report(user_id) if finished_now else saved.report or {}
        resume = latest(Resume, user_id)
        role = resume.job_role if resume and resume.job_role else "Not selected"
        finished = datetime.now(timezone.utc)

    buffer = io.BytesIO()
    pdf = canvas.Canvas(buffer, pagesize=A4)
    width, height = A4
    pdf.setTitle("VERITY Candidate Evaluation Report")
    navy, blue, muted = (0.063, 0.102, 0.212), (0.192, 0.357, 0.918), (0.41, 0.45, 0.54)
    left, right = 56, width - 56

    pdf.setFillColorRGB(*navy)
    pdf.rect(0, height - 120, width, 120, stroke=0, fill=1)
    pdf.setFillColorRGB(1, 1, 1)
    pdf.setFont("Helvetica-Bold", 22)
    pdf.drawString(left, height - 58, "VERITY")
    pdf.setFont("Helvetica", 11)
    pdf.drawString(left, height - 78, "Candidate evaluation report")
    pdf.drawRightString(right, height - 58, (user.name if user else "")[:60])
    pdf.drawRightString(right, height - 78, f"Target role: {role[:50]}")
    pdf.drawRightString(right, height - 98, finished.strftime("%d %b %Y"))

    y = height - 165
    pdf.setFillColorRGB(*blue)
    pdf.setFont("Helvetica-Bold", 40)
    pdf.drawString(left, y, str(report.get("overall_score", 0)))
    pdf.setFillColorRGB(*muted)
    pdf.setFont("Helvetica", 11)
    pdf.drawString(left + 90, y + 18, "Overall score out of 100")
    pdf.drawString(left + 90, y + 2, "Weighted average of the scores below; anything not scored is left out.")

    y -= 40
    pdf.setFont("Helvetica-Bold", 13)
    pdf.setFillColorRGB(*navy)
    pdf.drawString(left, y, "Scores")
    y -= 22
    for key, value in (report.get("scores") or {}).items():
        label, unit = SCORE_LABELS.get(key, (key.replace("_", " ").title(), ""))
        pdf.setFont("Helvetica", 11)
        pdf.setFillColorRGB(*navy)
        pdf.drawString(left, y, label)
        bar_x, bar_w = left + 170, 220
        pdf.setFillColorRGB(0.93, 0.945, 0.97)
        pdf.roundRect(bar_x, y - 2, bar_w, 9, 4, stroke=0, fill=1)
        if value is not None:
            pdf.setFillColorRGB(*blue)
            pdf.roundRect(bar_x, y - 2, max(4, bar_w * max(0, min(100, value)) / 100), 9, 4, stroke=0, fill=1)
            text = f"{value}{unit}"
        else:
            text = "Not scored"
        pdf.setFillColorRGB(*navy)
        pdf.drawRightString(right, y, text)
        y -= 20

    def section(title, items, empty):
        nonlocal y
        y -= 14
        pdf.setFont("Helvetica-Bold", 13)
        pdf.setFillColorRGB(*navy)
        pdf.drawString(left, y, title)
        y -= 18
        pdf.setFont("Helvetica", 10.5)
        pdf.setFillColorRGB(0.2, 0.24, 0.32)
        for item in (items or [empty]):
            for index, line in enumerate(wrap_text(pdf, item, "Helvetica", 10.5, right - left - 14)):
                if y < 70:
                    pdf.showPage()
                    y = height - 70
                    pdf.setFont("Helvetica", 10.5)
                    pdf.setFillColorRGB(0.2, 0.24, 0.32)
                pdf.drawString(left + 14, y, line)
                if index == 0:
                    pdf.drawString(left, y, "-")
                y -= 15

    section("Strong skills", skill_line(report.get("strong_skills")), "None found in the resume yet.")
    section("Skills to build", skill_line(report.get("missing_skills")), "The resume covers this role's core skills.")
    if report.get("interview_verdict"):
        section("Interview", [report["interview_verdict"]], "")
    supervision = supervision_lines(report.get("behaviour") or {})
    if supervision:
        section("Exam supervision", supervision, "")
    section("Focus areas", report.get("possible_rejection_reasons"), "No major gaps found.")
    roadmap = report.get("learning_roadmap") or {}
    plan = [f"{pretty_skill(item.get('skill'))}: {', '.join(item.get('topics') or [])}" for item in roadmap.get("skills") or [] if isinstance(item, dict)]
    section("Learning plan", plan + list(roadmap.get("weekly_schedule") or []), "Go deeper on projects in your target role.")

    pdf.setFont("Helvetica", 8.5)
    pdf.setFillColorRGB(*muted)
    pdf.drawString(left, 40, "Generated by VERITY. Scores are guidance for practice, not a hiring decision.")
    pdf.save()
    buffer.seek(0)
    return send_file(buffer, as_attachment=True, download_name="verity-final-report.pdf", mimetype="application/pdf")
