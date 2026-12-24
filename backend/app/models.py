from datetime import datetime, timezone

from flask_sqlalchemy import SQLAlchemy

from . import db


class User(db.Model):
    __tablename__ = "users"

    id = db.Column(db.Integer, primary_key=True)
    name = db.Column(db.String(120), nullable=False)
    email = db.Column(db.String(255), unique=True, nullable=False, index=True)
    password_hash = db.Column(db.String(255), nullable=True)
    google_sub = db.Column(db.String(255), unique=True, nullable=True)
    created_at = db.Column(db.DateTime, default=lambda: datetime.now(timezone.utc))

    workflow = db.relationship("WorkflowProgress", back_populates="user", uselist=False)


class WorkflowProgress(db.Model):
    __tablename__ = "workflow_progress"

    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(db.Integer, db.ForeignKey("users.id"), unique=True, nullable=False)
    current_stage = db.Column(db.String(40), default="resume_upload", nullable=False)
    completed_stages = db.Column(db.JSON, default=list, nullable=False)
    overall_percentage = db.Column(db.Integer, default=0, nullable=False)
    updated_at = db.Column(
        db.DateTime,
        default=lambda: datetime.now(timezone.utc),
        onupdate=lambda: datetime.now(timezone.utc),
    )

    user = db.relationship("User", back_populates="workflow")


class ResumeText(db.Model):
    """Text pulled from an uploaded PDF, kept so analysis never depends on the
    upload folder, which is wiped whenever the server restarts."""
    __tablename__ = "resume_texts"

    id = db.Column(db.Integer, primary_key=True)
    resume_id = db.Column(db.Integer, db.ForeignKey("resumes.id"), nullable=False, unique=True, index=True)
    text = db.Column(db.Text, nullable=False)


class Resume(db.Model):
    __tablename__ = "resumes"

    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(db.Integer, db.ForeignKey("users.id"), nullable=False, index=True)
    original_filename = db.Column(db.String(255), nullable=False)
    stored_filename = db.Column(db.String(255), nullable=False)
    mime_type = db.Column(db.String(100), nullable=False)
    size_bytes = db.Column(db.Integer, nullable=False)
    job_role = db.Column(db.String(120), nullable=True)
    github_url = db.Column(db.String(500), nullable=True)
    created_at = db.Column(db.DateTime, default=lambda: datetime.now(timezone.utc))
    analysis = db.relationship("ResumeAnalysis", back_populates="resume", uselist=False)


class ResumeAnalysis(db.Model):
    __tablename__ = "resume_analysis"

    id = db.Column(db.Integer, primary_key=True)
    resume_id = db.Column(db.Integer, db.ForeignKey("resumes.id"), unique=True, nullable=False)
    extracted_data = db.Column(db.JSON, nullable=False)
    ats_score = db.Column(db.Integer, nullable=False)
    role_match_score = db.Column(db.Integer, nullable=False)
    matching_skills = db.Column(db.JSON, nullable=False)
    missing_skills = db.Column(db.JSON, nullable=False)
    strong_skills = db.Column(db.JSON, nullable=False)
    weak_skills = db.Column(db.JSON, nullable=False)
    suggestions = db.Column(db.JSON, nullable=False)
    created_at = db.Column(db.DateTime, default=lambda: datetime.now(timezone.utc))

    resume = db.relationship("Resume", back_populates="analysis")


class AssessmentSession(db.Model):
    __tablename__ = "assessment_sessions"
    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(db.Integer, db.ForeignKey("users.id"), nullable=False, index=True)
    module = db.Column(db.String(40), nullable=False)
    status = db.Column(db.String(20), default="in_progress", nullable=False)
    started_at = db.Column(db.DateTime, default=lambda: datetime.now(timezone.utc))
    completed_at = db.Column(db.DateTime, nullable=True)
    metadata_json = db.Column(db.JSON, nullable=False, default=dict)


class ProctoringViolation(db.Model):
    __tablename__ = "proctoring_violations"
    id = db.Column(db.Integer, primary_key=True)
    session_id = db.Column(db.Integer, db.ForeignKey("assessment_sessions.id"), nullable=False)
    violation_type = db.Column(db.String(50), nullable=False)
    severity = db.Column(db.String(20), nullable=False)
    details = db.Column(db.JSON, nullable=False)
    created_at = db.Column(db.DateTime, default=lambda: datetime.now(timezone.utc))


class AptitudeAttempt(db.Model):
    __tablename__ = "aptitude_attempts"
    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(db.Integer, db.ForeignKey("users.id"), nullable=False, index=True)
    session_id = db.Column(db.Integer, db.ForeignKey("assessment_sessions.id"), nullable=False)
    questions = db.Column(db.JSON, nullable=False)
    answers = db.Column(db.JSON, nullable=False, default=list)
    score = db.Column(db.Integer, nullable=True)
    completed_at = db.Column(db.DateTime, nullable=True)


class CodingAttempt(db.Model):
    __tablename__ = "coding_attempts"
    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(db.Integer, db.ForeignKey("users.id"), nullable=False, index=True)
    session_id = db.Column(db.Integer, db.ForeignKey("assessment_sessions.id"), nullable=False)
    language = db.Column(db.String(30), nullable=False)
    questions = db.Column(db.JSON, nullable=False)
    submissions = db.Column(db.JSON, nullable=False, default=list)
    score = db.Column(db.Integer, nullable=True)
    completed_at = db.Column(db.DateTime, nullable=True)


class CodingSubmission(db.Model):
    __tablename__ = "coding_submissions"
    id = db.Column(db.Integer, primary_key=True)
    attempt_id = db.Column(db.Integer, db.ForeignKey("coding_attempts.id"), nullable=False)
    question_id = db.Column(db.String(100), nullable=False)
    source_code = db.Column(db.Text, nullable=False)
    judge0_token = db.Column(db.String(100), nullable=True)
    result = db.Column(db.JSON, nullable=True)
    created_at = db.Column(db.DateTime, default=lambda: datetime.now(timezone.utc))


class InterviewSession(db.Model):
    __tablename__ = "interview_sessions"
    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(db.Integer, db.ForeignKey("users.id"), nullable=False, index=True)
    interviewer = db.Column(db.String(20), nullable=False)
    mode = db.Column(db.String(10), nullable=False)
    questions = db.Column(db.JSON, nullable=False, default=list)
    answers = db.Column(db.JSON, nullable=False, default=list)
    technical_score = db.Column(db.Integer, nullable=True)
    hr_score = db.Column(db.Integer, nullable=True)
    communication_score = db.Column(db.Integer, nullable=True)
    completed_at = db.Column(db.DateTime, nullable=True)


class BehaviourAnalysis(db.Model):
    __tablename__ = "behaviour_analysis"
    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(db.Integer, db.ForeignKey("users.id"), nullable=False, index=True)
    observations = db.Column(db.JSON, nullable=False)
    communication_feedback = db.Column(db.JSON, nullable=False)
    created_at = db.Column(db.DateTime, default=lambda: datetime.now(timezone.utc))


class RejectionAnalysis(db.Model):
    __tablename__ = "rejection_analysis"
    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(db.Integer, db.ForeignKey("users.id"), nullable=False, index=True)
    report = db.Column(db.JSON, nullable=False)
    created_at = db.Column(db.DateTime, default=lambda: datetime.now(timezone.utc))


class LearningRoadmap(db.Model):
    __tablename__ = "learning_roadmaps"
    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(db.Integer, db.ForeignKey("users.id"), nullable=False, index=True)
    roadmap = db.Column(db.JSON, nullable=False)
    created_at = db.Column(db.DateTime, default=lambda: datetime.now(timezone.utc))


class FinalReport(db.Model):
    __tablename__ = "final_reports"
    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(db.Integer, db.ForeignKey("users.id"), unique=True, nullable=False)
    report = db.Column(db.JSON, nullable=False)
    created_at = db.Column(db.DateTime, default=lambda: datetime.now(timezone.utc))


class ExamGuard(db.Model):
    """One row per candidate: how often they left the exam and where they looked."""
    __tablename__ = "exam_guards"
    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(db.Integer, db.ForeignKey("users.id"), unique=True, nullable=False)
    leaves = db.Column(db.JSON, nullable=False, default=list)
    notes = db.Column(db.JSON, nullable=False, default=list)
    eyes = db.Column(db.JSON, nullable=False, default=dict)
    ended_at = db.Column(db.DateTime, nullable=True)


class InterviewEvaluation(db.Model):
    """The evaluator's full written feedback for one interview."""
    __tablename__ = "interview_evaluations"
    id = db.Column(db.Integer, primary_key=True)
    session_id = db.Column(db.Integer, db.ForeignKey("interview_sessions.id"), unique=True, nullable=False)
    evaluation = db.Column(db.JSON, nullable=False)
    created_at = db.Column(db.DateTime, default=lambda: datetime.now(timezone.utc))


class PracticeExam(db.Model):
    """One trip through the exam. An account can have any number, one after another.

    Rounds and reports are stored per account, so `floors` keeps the highest id each
    table had when this exam began: rows above it belong to this exam.
    An account from before this table has no row until its second exam starts.
    """
    __tablename__ = "practice_exams"
    __table_args__ = (db.UniqueConstraint("user_id", "number"),)
    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(db.Integer, db.ForeignKey("users.id"), nullable=False, index=True)
    number = db.Column(db.Integer, nullable=False)
    job_role = db.Column(db.String(120), nullable=True)
    time_percent = db.Column(db.Integer, default=100, nullable=False)
    floors = db.Column(db.JSON, nullable=False, default=dict)
    started_at = db.Column(db.DateTime, default=lambda: datetime.now(timezone.utc))
    # Filled in when the next exam starts; from then on this exam no longer changes.
    summary = db.Column(db.JSON, nullable=True)


class SavedResume(db.Model):
    """A resume kept for one role, ready for the next exam or daily practice."""
    __tablename__ = "saved_resumes"
    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(db.Integer, db.ForeignKey("users.id"), nullable=False, index=True)
    job_role = db.Column(db.String(120), nullable=False)
    filename = db.Column(db.String(255), nullable=False)
    size_bytes = db.Column(db.Integer, nullable=False, default=0)
    text = db.Column(db.Text, nullable=False)
    created_at = db.Column(db.DateTime, default=lambda: datetime.now(timezone.utc))
    used_at = db.Column(db.DateTime, nullable=True)


class DailyPractice(db.Model):
    """One short daily session: a timed quiz, then one interview question."""
    __tablename__ = "daily_practices"
    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(db.Integer, db.ForeignKey("users.id"), nullable=False, index=True)
    day = db.Column(db.String(10), nullable=False)  # the candidate's own date
    job_role = db.Column(db.String(120), nullable=False)
    questions = db.Column(db.JSON, nullable=False)
    answers = db.Column(db.JSON, nullable=False, default=dict)
    score = db.Column(db.Integer, nullable=True)
    prompt = db.Column(db.Text, nullable=False)
    answer = db.Column(db.Text, nullable=True)
    feedback = db.Column(db.JSON, nullable=True)
    limit_seconds = db.Column(db.Integer, nullable=False)
    started_at = db.Column(db.DateTime, default=lambda: datetime.now(timezone.utc))
    quiz_at = db.Column(db.DateTime, nullable=True)
    completed_at = db.Column(db.DateTime, nullable=True)


class LiveQuestions(db.Model):
    """Questions the AI wrote for one exam, from the resume, before the round starts."""
    __tablename__ = "live_questions"
    __table_args__ = (db.UniqueConstraint("user_id", "exam_number"),)
    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(db.Integer, db.ForeignKey("users.id"), nullable=False, index=True)
    exam_number = db.Column(db.Integer, nullable=False)
    questions = db.Column(db.JSON, nullable=False)
