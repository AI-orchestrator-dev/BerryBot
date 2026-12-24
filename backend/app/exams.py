"""Exams on one account: which rows belong to the current one, and how the next one starts."""
from datetime import datetime, timedelta, timezone

from . import db
from .models import (
    AptitudeAttempt, AssessmentSession, BehaviourAnalysis, CodingAttempt, ExamGuard, FinalReport,
    InterviewSession, LearningRoadmap, PracticeExam, RejectionAnalysis, Resume, ResumeText,
)

TIME_CHOICES = (100, 150)  # 150 gives half as much time again
ROUND_SECONDS = {"aptitude": 35 * 60, "coding": 60 * 60}
ANSWER_SECONDS = 120
GRACE_SECONDS = 45  # for a slow connection when the time runs out

PER_EXAM = (Resume, AptitudeAttempt, CodingAttempt, InterviewSession, BehaviourAnalysis, RejectionAnalysis, LearningRoadmap)


def utc(moment):
    """Databases hand times back without a time zone; they are all UTC."""
    return moment.replace(tzinfo=timezone.utc) if moment and moment.tzinfo is None else moment


def current_exam(user_id):
    return PracticeExam.query.filter_by(user_id=user_id).order_by(PracticeExam.number.desc()).first()


def exam_number(user_id):
    exam = current_exam(user_id)
    return exam.number if exam else 1


def time_percent(user_id):
    exam = current_exam(user_id)
    return exam.time_percent if exam else 100


def floor_of(model, user_id):
    exam = current_exam(user_id)
    return (exam.floors or {}).get(model.__tablename__, 0) if exam else 0


def scoped(model, user_id):
    """Rows of the current exam only."""
    return model.query.filter(model.user_id == user_id, model.id > floor_of(model, user_id))


def in_current_exam(row):
    return row.id > floor_of(type(row), row.user_id)


EARLIER_EXAM = "This round belongs to an earlier exam. Go to your dashboard to see the current one."


# --- round clocks ------------------------------------------------------------

def round_limit(user_id, module):
    return ROUND_SECONDS[module] * time_percent(user_id) // 100


def clock(session):
    """Time left in a round. Rounds opened before timers existed have none."""
    limit = (session.metadata_json or {}).get("limit_seconds") if session else None
    if not limit:
        return {"limit_seconds": None, "seconds_left": None}
    end = utc(session.started_at) + timedelta(seconds=limit)
    return {"limit_seconds": limit, "seconds_left": round((end - datetime.now(timezone.utc)).total_seconds(), 1)}


def time_is_up(session):
    left = clock(session)["seconds_left"]
    return left is not None and left <= 2  # the browser's clock may be a moment ahead


def past_grace(session):
    left = clock(session)["seconds_left"]
    return left is not None and left < -GRACE_SECONDS


# --- one exam after another --------------------------------------------------

def summarise(user):
    """Everything worth keeping about the current exam."""
    from .proctor import guard_for
    from .reports import compile_report, latest, latest_completed
    from .workflow import completed_stages

    done = completed_stages(user.workflow)
    guard = guard_for(user.id)
    aptitude = latest_completed(AptitudeAttempt, user.id)
    coding = latest_completed(CodingAttempt, user.id)
    interview = latest_completed(InterviewSession, user.id)
    resume = latest(Resume, user.id)
    finished = "ai_interview" in done
    ended = bool(guard and guard.ended_at)
    report = compile_report(user.id)
    ends = [utc(row.completed_at) for row in (aptitude, coding, interview) if row and row.completed_at]
    if ended:
        ends.append(utc(guard.ended_at))
    return {
        "status": "finished" if finished else "ended" if ended else "open",
        "job_role": resume.job_role if resume else None,
        "filename": resume.original_filename if resume else None,
        "completed": done,
        # Without the interview the average would compare unlike things.
        "overall": report["overall_score"] if finished else None,
        "report": report,
        "tab_switches": len(guard.leaves or []) if guard else 0,
        "coding": [{"title": item.get("title"), "status": item.get("status"), "passed": item.get("passed"), "total": item.get("total")}
                   for item in (coding.submissions or [])] if coding else [],
        "last_activity": max(ends).isoformat() if ends else None,
    }


def next_exam(user, job_role, percent):
    """Close the current exam and open an empty one. The caller commits."""
    progress = user.workflow
    guard = ExamGuard.query.filter_by(user_id=user.id).first()
    now = datetime.now(timezone.utc)
    exam = current_exam(user.id)
    used = bool(progress.completed_stages) or bool(guard and guard.leaves)
    if exam is None and used:
        first = Resume.query.filter_by(user_id=user.id).order_by(Resume.id).first()
        exam = PracticeExam(user_id=user.id, number=1, floors={}, started_at=first.created_at if first else now)
        db.session.add(exam)
        db.session.flush()
    if exam:
        summary = summarise(user)
        if summary["status"] == "open":
            summary["status"] = "stopped"
        exam.summary = summary
        exam.job_role = summary["job_role"] or exam.job_role
    AssessmentSession.query.filter_by(user_id=user.id, status="in_progress").update({"status": "stopped", "completed_at": now})
    floors = {
        model.__tablename__: db.session.query(db.func.max(model.id)).filter(model.user_id == user.id).scalar() or 0
        for model in PER_EXAM
    }
    fresh = PracticeExam(user_id=user.id, number=exam.number + 1 if exam else 1, job_role=job_role, time_percent=percent, floors=floors)
    db.session.add(fresh)
    # One row per account in these tables. Their contents are in the summary above.
    FinalReport.query.filter_by(user_id=user.id).delete()
    if guard:
        guard.leaves, guard.notes, guard.eyes, guard.ended_at = [], [], {}, None
    progress.completed_stages = []
    progress.current_stage = "resume_upload"
    progress.overall_percentage = 0
    db.session.flush()
    return fresh


def use_resume(user, saved):
    """Copy a saved resume into the current exam, so later changes never alter its report."""
    resume = Resume(user_id=user.id, original_filename=saved.filename, stored_filename="", mime_type="application/pdf",
                    size_bytes=saved.size_bytes, job_role=saved.job_role)
    db.session.add(resume)
    db.session.flush()
    db.session.add(ResumeText(resume_id=resume.id, text=saved.text))
    saved.used_at = datetime.now(timezone.utc)
    return resume
