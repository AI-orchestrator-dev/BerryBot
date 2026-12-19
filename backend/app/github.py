import math
import os
import re
import time
from datetime import datetime, timezone

import requests
from flask import Blueprint, current_app, request
from flask_jwt_extended import get_jwt_identity, jwt_required
from . import db
from .models import GithubProject, GithubVerification, Resume, User
from .http_retry import request_with_retry, retry_after_seconds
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

    repos, error = fetch_public_repos(username)
    if error:
        message, status = error
        # When GitHub is rate limited, reuse a recent check of the same public profile.
        previous = recent_verification(username) if status == 503 else None
        if previous is None:
            return {"error": message}, status
        projects = previous.report.get("verified", []) + previous.report.get("partially_verified", [])
        return finish_verification(user, user_id, github_url, username, projects)

    if not isinstance(repos, list):
        return {"error": "GitHub API returned an unexpected response."}, 502
    return finish_verification(user, user_id, github_url, username, score_repositories(repos))



CACHE_SECONDS = 30 * 60
REUSE_SECONDS = 7 * 24 * 3600
_repo_cache = {}  # username -> (fetched_at, etag, repos)


def github_headers():
    headers = {"Accept": "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28"}
    token = (os.getenv("GITHUB_TOKEN") or "").strip()
    if token:
        # A token raises the limit from 60 to 5,000 requests an hour.
        headers["Authorization"] = f"Bearer {token}"
    return headers


def is_rate_limited(response):
    if response.status_code == 429:
        return True
    if response.status_code == 403:
        return response.headers.get("X-RateLimit-Remaining") == "0" or "rate limit" in response.text.lower()
    return False


def rate_limit_message(response):
    wait = retry_after_seconds(response)
    if wait:
        minutes = max(1, math.ceil(wait / 60))
        return f"GitHub is busy right now. Try again in about {minutes} minute{'s' if minutes != 1 else ''}."
    return "GitHub is busy right now. Try again in a few minutes."


def fetch_public_repos(username):
    """Return (repos, None) or (None, (message, status)). Results are cached for 30 minutes."""
    key = username.lower()
    cached = _repo_cache.get(key)
    if cached and time.time() - cached[0] < CACHE_SECONDS:
        return cached[2], None

    headers = github_headers()
    if cached and cached[1]:
        # A conditional request: GitHub answers 304 if nothing changed.
        headers["If-None-Match"] = cached[1]
    try:
        response = request_with_retry(
            "GET",
            f"https://api.github.com/users/{username}/repos",
            headers=headers,
            params={"per_page": 100, "sort": "updated", "type": "owner"},
            timeout=15,
            max_wait=5,
            budget=30,
            is_retryable=is_rate_limited,
        )
    except requests.RequestException:
        current_app.logger.exception("GitHub request failed")
        return (cached[2], None) if cached else (None, ("GitHub could not be reached. Try again shortly.", 502))

    remaining = response.headers.get("X-RateLimit-Remaining")
    if remaining is not None and remaining.isdigit() and int(remaining) < 10:
        current_app.logger.warning("GitHub rate limit nearly used up (%s left). Set GITHUB_TOKEN to raise it.", remaining)
    if response.status_code == 304 and cached:
        _repo_cache[key] = (time.time(), cached[1], cached[2])
        return cached[2], None
    if response.status_code == 404:
        return None, ("GitHub profile or repositories were not found.", 404)
    if is_rate_limited(response):
        current_app.logger.warning("GitHub rate limit reached (token set: %s).", "Authorization" in headers)
        if cached:
            return cached[2], None
        return None, (rate_limit_message(response), 503)
    if response.status_code in (401, 403):
        current_app.logger.error("GitHub refused the request with HTTP %s; check GITHUB_TOKEN.", response.status_code)
        return None, ("GitHub verification is unavailable right now. Try again later.", 502)
    if not response.ok:
        return None, ("GitHub API returned an error. Try again shortly.", 502)
    try:
        repos = response.json()
    except ValueError:
        return None, ("GitHub API returned an unexpected response.", 502)
    if isinstance(repos, list):
        _repo_cache[key] = (time.time(), response.headers.get("ETag"), repos)
    return repos, None


def recent_verification(username):
    """The newest stored check of this public profile from the last 7 days, if any."""
    previous = (
        GithubVerification.query.filter(db.func.lower(GithubVerification.username) == username.lower())
        .order_by(GithubVerification.id.desc())
        .first()
    )
    if previous is None or previous.created_at is None:
        return None
    created = previous.created_at if previous.created_at.tzinfo else previous.created_at.replace(tzinfo=timezone.utc)
    if (datetime.now(timezone.utc) - created).total_seconds() > REUSE_SECONDS:
        return None
    return previous


def score_repositories(repos):
    projects = []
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

    return projects


def finish_verification(user, user_id, github_url, username, projects):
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
