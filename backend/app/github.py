import os
import re

import requests
from flask import Blueprint, current_app, request
from flask_jwt_extended import get_jwt_identity, jwt_required
from . import db
from .models import GithubProject, GithubVerification, Resume, User
from .workflow import complete_user_stage, require_stage

github_bp = Blueprint("github", __name__)


@github_bp.post("/verify")
@jwt_required()
def verify():
    user_id = int(get_jwt_identity())
    user = db.session.get(User, user_id)
    require_stage(user, "github_verification", "Complete the resume stage before GitHub verification.")
    resume = Resume.query.filter_by(user_id=user_id).order_by(Resume.id.desc()).first()
    if not resume:
        return {"error": "Upload a resume before GitHub verification."}, 400

    data = request.get_json(silent=True) or {}
    github_url = (data.get("github_url") or resume.github_url or "").strip().rstrip("/")
    match = re.search(r"github\.com/([A-Za-z0-9_-]+)", github_url, re.I)
    if not match:
        return {"error": "Provide a valid GitHub profile URL."}, 400
    username = match.group(1)
    resume_match = re.search(r"github\.com/([A-Za-z0-9_-]+)", resume.github_url or "", re.I)
    if resume_match and resume_match.group(1).lower() != username.lower():
        # Without GitHub sign-in we cannot prove ownership, so at least the profile
        # must be the one printed on the candidate's own resume.
        return {"error": "Use the GitHub profile listed on your resume."}, 400

    headers = {"Accept": "application/vnd.github+json"}
    token = os.getenv("GITHUB_TOKEN")
    if token:
        headers["Authorization"] = f"Bearer {token}"
    try:
        response = requests.get(
            f"https://api.github.com/users/{username}/repos",
            headers=headers,
            params={"per_page": 100, "sort": "updated"},
            timeout=15,
        )
    except requests.RequestException:
        current_app.logger.exception("GitHub request failed")
        return {"error": "GitHub could not be reached. Try again shortly."}, 502
    if response.status_code == 404:
        return {"error": "GitHub profile or repositories were not found."}, 404
    if response.status_code in (403, 429):
        return {"error": "GitHub's rate limit was reached. Try again later."}, 503
    if not response.ok:
        return {"error": "GitHub API returned an error."}, 502

    repos = response.json()
    projects = []
    if not isinstance(repos, list):
        return {"error": "GitHub API returned an unexpected response."}, 502
    for repo in repos:
        if repo.get("fork"):
            # Forks are copies of someone else's work, so they are not scored.
            continue
        # The repository listing already includes the primary language, so no
        # extra request per repository is needed (avoids N+1 calls and rate limits).
        languages = {repo["language"]: 1} if repo.get("language") else {}
        evidence = {
            "description": repo.get("description"),
            "languages": list(languages),
            "updated_at": repo.get("updated_at"),
            "watchers": repo.get("watchers_count", 0),
        }
        confidence = min(
            100,
            35
            + (20 if repo.get("description") else 0)
            + (25 if languages else 0)
            + (20 if repo.get("size", 0) > 0 else 0),
        )
        status = "verified" if confidence >= 75 else "partially_verified"
        project = {
            "name": repo["name"],
            "url": repo["html_url"],
            "status": status,
            "confidence": confidence,
            "evidence": evidence,
        }
        projects.append(project)

    score = round(
        sum(project["confidence"] for project in projects) / len(projects)
    ) if projects else 0
    verification = GithubVerification(
        user_id=user_id,
        github_url=github_url,
        username=username,
        verification_score=score,
        report={
            "verified": [p for p in projects if p["status"] == "verified"],
            "partially_verified": [p for p in projects if p["status"] == "partially_verified"],
            "total_repositories": len(projects),
        },
    )
    db.session.add(verification)
    db.session.flush()
    for project in projects:
        db.session.add(GithubProject(
            verification_id=verification.id,
            repository_name=project["name"],
            repository_url=project["url"],
            status=project["status"],
            confidence=project["confidence"],
            evidence=project["evidence"],
        ))

    complete_user_stage(user, "github_verification")
    db.session.commit()

    return {
        "verification_score": score,
        "username": username,
        "projects": projects,
    }
