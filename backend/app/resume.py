import os
import re
import secrets
from pathlib import Path

from flask import Blueprint, current_app, request
from flask_jwt_extended import get_jwt_identity, jwt_required
from pypdf import PdfReader
from werkzeug.utils import secure_filename

from . import db
from .models import Resume, ResumeAnalysis, User
from .workflow import complete_user_stage, is_stage_open

resume_bp = Blueprint("resume", __name__)

ROLE_SKILLS = {
    "Data Analyst": ["sql", "python", "excel", "statistics", "tableau", "power bi"],
    "Data Engineer": ["python", "sql", "spark", "airflow", "aws", "docker", "etl"],
    "Software Engineer": ["data structures", "algorithms", "git", "sql", "testing"],
    "Python Developer": ["python", "django", "flask", "sql", "rest api", "git"],
    "Java Developer": ["java", "spring", "sql", "rest api", "git"],
    "Full Stack Developer": ["javascript", "react", "node", "sql", "html", "css", "git"],
    "Cloud Engineer": ["aws", "azure", "docker", "kubernetes", "linux", "terraform"],
    "Machine Learning Engineer": ["python", "machine learning", "tensorflow", "pytorch", "sql", "docker"],
}


def extract_text(path):
    try:
        reader = PdfReader(path)
        return "\n".join(page.extract_text() or "" for page in reader.pages)
    except Exception as exc:
        raise ValueError("The uploaded PDF could not be read.") from exc


def extract_github_url(text):
    match = re.search(r"https?://(?:www\.)?github\.com/[A-Za-z0-9_-]+", text, re.I)
    return match.group(0).rstrip("/") if match else None


def extract_name(text):
    for line in text.strip().splitlines():
        line = line.strip()
        if len(line) in range(2, 80) and re.match(r"^[A-Za-z][A-Za-z .'-]+$", line):
            return line
    return None


def extract_skills(text):
    skills = {
        "python", "java", "javascript", "typescript", "react", "node", "sql",
        "flask", "django", "spring", "docker", "kubernetes", "aws", "azure",
        "git", "html", "css", "excel", "statistics", "tableau", "power bi",
        "spark", "airflow", "etl", "tensorflow", "pytorch", "machine learning",
        "data structures", "algorithms", "rest api", "terraform", "linux", "testing",
    }
    lowered = text.lower()
    return sorted(skill for skill in skills if skill in lowered)


@resume_bp.post("/upload")
@jwt_required()
def upload():
    user_id = int(get_jwt_identity())
    user = db.session.get(User, user_id)
    if not user or not is_stage_open(user.workflow, "resume_upload"):
        return {"error": "Your resume stage is already complete."}, 409
    file = request.files.get("resume")
    job_role = (request.form.get("job_role") or "").strip()
    if not file or not file.filename:
        return {"error": "Choose a PDF resume."}, 400
    if not file.filename.lower().endswith(".pdf"):
        return {"error": "Only PDF resumes are accepted."}, 400
    # MAX_CONTENT_LENGTH (10 MB) already rejects larger uploads before this point.

    filename = f"{secrets.token_hex(16)}_{secure_filename(file.filename)}"
    path = os.path.join(current_app.config["UPLOAD_FOLDER"], filename)
    file.save(path)
    try:
        text = extract_text(path)
    except ValueError as exc:
        os.remove(path)
        return {"error": str(exc)}, 400
    github_url = extract_github_url(text)

    resume = Resume(
        user_id=user_id,
        original_filename=secure_filename(file.filename),
        stored_filename=filename,
        mime_type="application/pdf",
        size_bytes=os.path.getsize(path),
        job_role=job_role or None,
        github_url=github_url,
    )
    db.session.add(resume)
    db.session.commit()
    return {"resume": {
        "id": resume.id,
        "filename": resume.original_filename,
        "job_role": resume.job_role,
        "github_url": resume.github_url,
    }}, 201


@resume_bp.post("/analyze")
@jwt_required()
def analyze():
    data = request.get_json(silent=True) or {}
    resume_id = data.get("resume_id")
    job_role = (data.get("job_role") or "").strip()[:120]
    if not isinstance(resume_id, int) or isinstance(resume_id, bool):
        return {"error": "Resume not found."}, 404
    resume = db.session.get(Resume, resume_id)
    if not resume or resume.user_id != int(get_jwt_identity()):
        return {"error": "Resume not found."}, 404
    if not job_role:
        return {"error": "Select or enter a job role."}, 400
    user = db.session.get(User, resume.user_id)
    if not is_stage_open(user.workflow, "resume_upload"):
        # Scores feed later stages, so they are fixed once the stage is complete.
        return {"error": "Your resume stage is already complete."}, 409

    resume.job_role = job_role
    path = os.path.join(current_app.config["UPLOAD_FOLDER"], resume.stored_filename)
    try:
        text = extract_text(path)
    except ValueError as exc:
        return {"error": str(exc)}, 400
    extracted_skills = extract_skills(text)
    required = ROLE_SKILLS.get(job_role, ["problem solving", "communication", "git", "testing"])
    matching = sorted(set(extracted_skills).intersection(required))
    missing = sorted(set(required).difference(extracted_skills))
    role_score = round(len(matching) / len(required) * 100)
    ats_score = min(100, 45 + len(matching) * 8 + min(20, len(text) // 250))

    analysis = resume.analysis or ResumeAnalysis(resume_id=resume.id)
    analysis_values = dict(
        extracted_data={
            "name": extract_name(text),
            "github_url": resume.github_url,
            "email": next((m.group(0) for m in re.finditer(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}", text)), None),
            "detected_skills": extracted_skills,
        },
        ats_score=ats_score,
        role_match_score=role_score,
        matching_skills=matching,
        missing_skills=missing,
        strong_skills=matching,
        weak_skills=missing[:3],
        suggestions=[
            "Use role-specific keywords from the selected job description.",
            "Add measurable outcomes to project and experience bullet points.",
            "Include a direct GitHub repository link in a prominent contact section.",
        ],
    )
    # Re-analyzing a resume updates its analysis instead of inserting a duplicate row.
    for field, value in analysis_values.items():
        setattr(analysis, field, value)
    db.session.add(analysis)

    complete_user_stage(user, "resume_upload")
    db.session.commit()

    return {
        "analysis": {
            "extracted": analysis.extracted_data,
            "ats_score": analysis.ats_score,
            "role_match_score": analysis.role_match_score,
            "matching_skills": analysis.matching_skills,
            "missing_skills": analysis.missing_skills,
            "strong_skills": analysis.strong_skills,
            "weak_skills": analysis.weak_skills,
            "suggestions": analysis.suggestions,
        }
    }
