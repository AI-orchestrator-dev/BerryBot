from flask import Blueprint
from flask_jwt_extended import get_jwt_identity, jwt_required

from . import db
from .models import User
from .proctor import ensure_exam_open, exam_state

workflow_bp = Blueprint("workflow", __name__)

STAGES = [
    "resume_upload",
    "aptitude",
    "coding",
    "ai_interview",
    "behaviour_analysis",
    "rejection_analysis",
    "learning_roadmap",
    "final_dashboard",
]


# GitHub verification was removed from the pipeline. Accounts that finished it keep
# that entry in completed_stages; it is ignored because only known STAGES count.


def stage_for_progress(progress):
    completed = set(progress.completed_stages or [])
    for stage in STAGES:
        if stage not in completed:
            return stage
    return "final_dashboard"


def completed_stages(progress):
    """Known stages that are done, without duplicates, in pipeline order."""
    done = set(progress.completed_stages or [])
    return [stage for stage in STAGES if stage in done]


def serialize(progress):
    completed = completed_stages(progress)
    current = stage_for_progress(progress)
    percentage = round(len(completed) / len(STAGES) * 100)
    exam = exam_state(progress.user_id, completed)
    return {
        "completed": completed,
        "current": current,
        "percentage": percentage,
        "exam": exam,
        "stages": [
            {
                "key": stage,
                "status": (
                    "completed"
                    if stage in completed
                    else "active"
                    if stage == current and not exam["ended"]
                    else "locked"
                ),
            }
            for stage in STAGES
        ],
    }


def is_stage_open(progress, stage):
    """True when the stage is the user's current stage and is not finished yet."""
    return stage not in (progress.completed_stages or []) and stage == stage_for_progress(progress)


def require_stage(user, stage, message=None):
    if not user or not user.workflow:
        raise PermissionError("Workflow not initialized.")
    ensure_exam_open(user.id)
    if stage in (user.workflow.completed_stages or []):
        raise PermissionError("This stage is already completed.")
    if not is_stage_open(user.workflow, stage):
        raise PermissionError(message or "This stage is locked.")


def complete_user_stage(user, stage):
    if stage not in STAGES:
        raise ValueError("Unknown workflow stage")
    progress = user.workflow
    require_stage(user, stage)
    completed = completed_stages(progress) + [stage]
    progress.completed_stages = completed
    progress.current_stage = stage_for_progress(progress)
    progress.overall_percentage = round(len(completed) / len(STAGES) * 100)


@workflow_bp.get("")
@jwt_required()
def status():
    user = db.session.get(User, int(get_jwt_identity()))
    if not user or not user.workflow:
        return {"error": "Workflow not initialized."}, 404
    return serialize(user.workflow)
