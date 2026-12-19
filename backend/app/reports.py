import io
from datetime import datetime, timezone

from flask import Blueprint, jsonify, request, send_file
from flask_jwt_extended import get_jwt_identity, jwt_required
from reportlab.lib.pagesizes import A4
from reportlab.pdfgen import canvas

from . import db
from .models import (
    AptitudeAttempt, BehaviourAnalysis, CodingAttempt, FinalReport,
    GithubVerification, InterviewSession, LearningRoadmap,
    RejectionAnalysis, Resume, ResumeAnalysis, User,
)
from .workflow import complete_user_stage, require_stage

reports_bp = Blueprint("reports", __name__)


def latest(model, user_id):
    return model.query.filter_by(user_id=user_id).order_by(model.id.desc()).first()


def latest_completed(model, user_id):
    """Newest finished attempt, so an unscored attempt never hides a real score."""
    return (
        model.query.filter(model.user_id == user_id, model.completed_at.isnot(None))
        .order_by(model.id.desc())
        .first()
    )


def number_or_none(value, low=0, high=None):
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return None
    value = max(low, value)
    return min(high, value) if high is not None else value


@reports_bp.post("/behaviour")
@jwt_required()
def behaviour():
    user_id = int(get_jwt_identity())
    user = db.session.get(User, user_id)
    require_stage(user, "behaviour_analysis", "Complete the AI Interview before Behaviour Analysis.")
    data = request.get_json(silent=True) or {}
    indicators = data.get("indicators") if isinstance(data, dict) else None
    indicators = indicators or {}
    if not isinstance(indicators, dict):
        return {"error": "Invalid behaviour indicators."}, 400
    gaze = indicators.get("gaze_observations") or []
    observations = {
        "face_visible_percentage": number_or_none(indicators.get("face_visible_percentage"), 0, 100),
        "gaze_observations": [str(item)[:200] for item in gaze[:50]] if isinstance(gaze, list) else [],
        "speaking_seconds": number_or_none(indicators.get("speaking_seconds")),
        "hesitation_count": number_or_none(indicators.get("hesitation_count")),
        "camera_available": indicators.get("camera_available") is True,
        "microphone_available": indicators.get("microphone_available") is True,
    }
    report = BehaviourAnalysis(
        user_id=user_id,
        observations=observations,
        communication_feedback={
            "strengths": ["Interview response activity was captured when permitted."],
            "areas_for_improvement": ["Use deliberate pauses and clear concise answers."],
            "interpretation_note": "Facial and gaze indicators are measurements, not proof of confidence or honesty.",
        },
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
    github = latest(GithubVerification, user_id)
    aptitude = latest_completed(AptitudeAttempt, user_id)
    coding = latest_completed(CodingAttempt, user_id)
    interview = latest_completed(InterviewSession, user_id)
    reasons = []
    if analysis and analysis.role_match_score < 70:
        reasons.append("The resume-to-role skill match is below 70%.")
    if analysis and analysis.missing_skills:
        reasons.append("Missing role-specific skills: " + ", ".join(analysis.missing_skills[:5]) + ".")
    if github and github.verification_score < 60:
        reasons.append("GitHub project evidence is limited or incomplete.")
    if aptitude and aptitude.score < 60:
        reasons.append("Aptitude performance requires improvement.")
    if coding and coding.score < 60:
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
            "aptitude_gap": "Improve with timed practice" if aptitude and aptitude.score < 70 else "Maintain pace",
            "coding_gap": "Practice one medium problem daily" if coding and coding.score < 70 else "Maintain coding practice",
        },
    )
    db.session.add(report)
    complete_user_stage(user, "learning_roadmap")
    db.session.commit()
    return report.roadmap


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
    resume = latest(Resume, user_id)
    analysis = resume.analysis if resume else None
    github = latest(GithubVerification, user_id)
    aptitude = latest_completed(AptitudeAttempt, user_id)
    coding = latest_completed(CodingAttempt, user_id)
    interview = latest_completed(InterviewSession, user_id)
    behaviour = latest(BehaviourAnalysis, user_id)
    rejection = latest(RejectionAnalysis, user_id)
    roadmap = latest(LearningRoadmap, user_id)

    scores = {
        "resume_ats": analysis.ats_score if analysis else None,
        "role_match": analysis.role_match_score if analysis else None,
        "github_verification": github.verification_score if github else None,
        "aptitude": aptitude.score if aptitude else None,
        "coding": coding.score if coding else None,
        "technical_interview": interview.technical_score if interview else None,
        "hr_interview": interview.hr_score if interview else None,
        "communication": interview.communication_score if interview else None,
    }
    weights = {
        "resume_ats": 0.12, "role_match": 0.12, "github_verification": 0.10,
        "aptitude": 0.12, "coding": 0.18, "technical_interview": 0.16,
        "hr_interview": 0.10, "communication": 0.10,
    }
    available = [(key, value, weights[key]) for key, value in scores.items() if value is not None]
    overall = round(sum(value * weight for _, value, weight in available) / sum(weight for _, _, weight in available)) if available else 0
    report = {
        "scores": scores,
        "overall_score": overall,
        "job_role_readiness": overall,
        "behaviour": behaviour.observations if behaviour else None,
        "possible_rejection_reasons": rejection.report["possible_reasons"] if rejection else [],
        "learning_roadmap": roadmap.roadmap if roadmap else None,
        "strong_skills": analysis.strong_skills if analysis else [],
        "missing_skills": analysis.missing_skills if analysis else [],
        "formula": "Available-score weighted average; unavailable scores are excluded, never treated as zero.",
    }
    if saved:
        saved.report = report
    else:
        db.session.add(FinalReport(user_id=user_id, report=report))
    complete_user_stage(user, "final_dashboard")
    db.session.commit()
    return report


@reports_bp.get("/final/pdf")
@jwt_required()
def final_pdf():
    user_id = int(get_jwt_identity())
    saved = FinalReport.query.filter_by(user_id=user_id).first()
    if not saved:
        return {"error": "Open the final dashboard before downloading the report."}, 404
    report = saved.report
    buffer = io.BytesIO()
    pdf = canvas.Canvas(buffer, pagesize=A4)
    pdf.setTitle("VERITY Candidate Evaluation Report")
    pdf.drawString(72, 800, "VERITY - Candidate Evaluation Report")
    pdf.drawString(72, 775, f"Overall score: {report.get('overall_score', 0)}")
    y = 745
    for label, value in report.get("scores", {}).items():
        pdf.drawString(72, y, f"{label}: {value if value is not None else 'Unavailable'}")
        y -= 22
    pdf.drawString(72, y - 10, "Generated: " + datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC"))
    pdf.save()
    buffer.seek(0)
    return send_file(buffer, as_attachment=True, download_name="verity-final-report.pdf", mimetype="application/pdf")
