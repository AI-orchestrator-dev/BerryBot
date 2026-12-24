"""Exam supervision: tab switches, full-screen exits and where the candidate looks.

The camera picture never reaches the server. The browser works out where the
eyes point and sends only the number of seconds spent in each state.
"""
from datetime import datetime, timedelta, timezone

from flask import Blueprint, request
from flask_jwt_extended import get_jwt_identity, jwt_required

from . import db
from .exams import exam_number
from .models import (
    AptitudeAttempt, AssessmentSession, CodingAttempt, ExamGuard, InterviewSession,
    Resume, User,
)

proctor_bp = Blueprint("proctor", __name__)

# The exam runs from the moment the resume is analysed until the interview is over.
EXAM_STAGES = ("aptitude", "coding", "ai_interview")
LEAVE_LIMIT = 3
LEAVE_REASONS = ("tab", "window")
EYE_SECONDS = ("watched", "on_screen", "away", "no_face", "extra_face")
EYE_COUNTS = ("look_aways", "extra_faces")
ENDED_MESSAGE = f"This exam has ended because the exam tab was left {LEAVE_LIMIT} times. You can start a new one from your dashboard."


def guard_for(user_id, create=False):
    guard = ExamGuard.query.filter_by(user_id=user_id).first()
    if guard is None and create:
        guard = ExamGuard(user_id=user_id, leaves=[], notes=[], eyes={})
        db.session.add(guard)
        db.session.flush()
    return guard


def ensure_exam_open(user_id):
    guard = guard_for(user_id)
    if guard and guard.ended_at:
        raise PermissionError(ENDED_MESSAGE)


def exam_state(user_id, completed):
    guard = guard_for(user_id)
    ended = bool(guard and guard.ended_at)
    return {
        "number": exam_number(user_id),
        "active": not ended and "resume_upload" in completed and "ai_interview" not in completed,
        "leaves": len(guard.leaves or []) if guard else 0,
        "leave_ids": [item["id"] for item in (guard.leaves or []) if item.get("id")] if guard else [],
        "limit": LEAVE_LIMIT,
        "ended": ended,
    }


def eye_summary(user_id):
    """Totals over all rounds, or None when eye tracking never ran."""
    guard = guard_for(user_id)
    rounds = (guard.eyes or {}) if guard else {}
    totals = {key: sum(entry.get(key, 0) for entry in rounds.values()) for key in EYE_SECONDS + EYE_COUNTS}
    if totals["watched"] < 1:
        return None
    share = lambda key, entry: round(min(1, entry.get(key, 0) / entry["watched"]) * 100)  # noqa: E731
    return {
        "eyes_on_screen_percentage": share("on_screen", totals),
        "face_visible_percentage": 100 - share("no_face", totals),
        "look_aways": totals["look_aways"],
        "extra_faces": totals["extra_faces"],
        "extra_face_seconds": round(totals["extra_face"]),
        "rounds": {
            stage: {"eyes_on_screen_percentage": share("on_screen", rounds[stage]), "look_aways": rounds[stage].get("look_aways", 0)}
            for stage in EXAM_STAGES if rounds.get(stage, {}).get("watched", 0) >= 1
        },
    }


def _payload():
    data = request.get_json(silent=True)
    return data if isinstance(data, dict) else {}


def _delay(data):
    """How long the browser needed to get this through, up to a day."""
    seconds = data.get("seconds_ago")
    if isinstance(seconds, bool) or not isinstance(seconds, (int, float)) or not 0 <= seconds <= 86400:
        return timedelta()
    return timedelta(seconds=seconds)


def _stage(data):
    stage = data.get("stage")
    return stage if stage in EXAM_STAGES else None


@proctor_bp.post("/leave")
@jwt_required()
def leave():
    """Count one switch away from the exam. The third one ends the exam.

    The browser repeats a request that got no answer, so each switch has an id.
    """
    from .workflow import completed_stages, serialize

    user = db.session.get(User, int(get_jwt_identity()))
    if not user or not user.workflow:
        return {"error": "Workflow not initialized."}, 404
    exam = exam_state(user.id, completed_stages(user.workflow))
    data = _payload()
    leave_id = data.get("id") if isinstance(data.get("id"), str) else ""
    # A switch the browser could not send in time must not count against the next exam.
    if data.get("exam") not in (None, exam["number"]):
        return serialize(user.workflow)
    if not exam["active"] or leave_id[:40] in exam["leave_ids"]:
        return serialize(user.workflow)
    guard = guard_for(user.id, create=True)
    reason = data.get("reason") if data.get("reason") in LEAVE_REASONS else "tab"
    now = datetime.now(timezone.utc)
    guard.leaves = [*(guard.leaves or []), {
        "id": leave_id[:40], "at": (now - _delay(data)).isoformat(), "stage": _stage(data), "reason": reason,
    }]
    if len(guard.leaves) >= LEAVE_LIMIT:
        guard.ended_at = now
        AssessmentSession.query.filter_by(user_id=user.id, status="in_progress").update(
            {"status": "terminated", "completed_at": now}
        )
    db.session.commit()
    return serialize(user.workflow)


@proctor_bp.post("/note")
@jwt_required()
def note():
    """Things worth showing in the report that do not end the exam."""
    kind = _payload().get("type")
    if kind not in ("left_full_screen", "eye_tracking_unavailable", "round_reopened"):
        return {"error": "Unknown note."}, 400
    guard = guard_for(int(get_jwt_identity()), create=True)
    guard.notes = [*(guard.notes or []), {
        "at": datetime.now(timezone.utc).isoformat(), "stage": _stage(_payload()), "type": kind,
    }][-200:]
    db.session.commit()
    return {"ok": True}


@proctor_bp.post("/eyes")
@jwt_required()
def eyes():
    """Add the seconds measured since the last report to the round's totals."""
    data = _payload()
    stage = _stage(data)
    if not stage:
        return {"error": "Unknown exam round."}, 400
    guard = guard_for(int(get_jwt_identity()), create=True)
    entry = dict((guard.eyes or {}).get(stage) or {})
    for key in EYE_SECONDS + EYE_COUNTS:
        value = data.get(key)
        if isinstance(value, bool) or not isinstance(value, (int, float)) or not 0 <= value <= 600:
            value = 0
        entry[key] = round(entry.get(key, 0) + value, 1)
    guard.eyes = {**(guard.eyes or {}), stage: entry}
    db.session.commit()
    return {"ok": True}


@proctor_bp.get("")
@jwt_required()
def summary():
    """What the page after an ended exam shows."""
    from .reports import latest, latest_completed

    user_id = int(get_jwt_identity())
    guard = guard_for(user_id)
    resume = latest(Resume, user_id)
    analysis = resume.analysis if resume else None
    aptitude = latest_completed(AptitudeAttempt, user_id)
    coding = latest_completed(CodingAttempt, user_id)
    interview = latest_completed(InterviewSession, user_id)
    return {
        "ended": bool(guard and guard.ended_at),
        "limit": LEAVE_LIMIT,
        "leaves": guard.leaves if guard else [],
        "eyes": eye_summary(user_id),
        "scores": {
            "role_match": analysis.role_match_score if analysis else None,
            "aptitude": aptitude.score if aptitude else None,
            "coding": coding.score if coding else None,
            "interview": interview.technical_score if interview else None,
        },
    }
