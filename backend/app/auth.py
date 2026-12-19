import os
import re

import bcrypt
from flask import Blueprint, request
from flask_jwt_extended import create_access_token, get_jwt_identity, jwt_required
from google.oauth2 import id_token
from google.auth.transport import requests as google_requests

from . import db, ratelimit
from .models import User, WorkflowProgress

EMAIL_PATTERN = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")

auth_bp = Blueprint("auth", __name__)


def public_user(user):
    return {"id": user.id, "name": user.name, "email": user.email}


@auth_bp.post("/register")
def register():
    data = request.get_json(silent=True) or {}
    name = (data.get("name") or "").strip()
    email = (data.get("email") or "").strip().lower()
    password = data.get("password") or ""
    if len(name) < 2 or len(name) > 120:
        return {"error": "Name must contain at least 2 characters."}, 400
    if not EMAIL_PATTERN.match(email) or len(email) > 255:
        return {"error": "Enter a valid email address."}, 400
    if len(password) < 8:
        return {"error": "Password must contain at least 8 characters."}, 400
    if User.query.filter_by(email=email).first():
        return {"error": "An account with this email already exists."}, 409

    user = User(
        name=name,
        email=email,
        password_hash=bcrypt.hashpw(password.encode(), bcrypt.gensalt()).decode(),
    )
    db.session.add(user)
    db.session.flush()
    db.session.add(WorkflowProgress(user_id=user.id))
    db.session.commit()
    token = create_access_token(identity=str(user.id))
    return {"access_token": token, "user": public_user(user)}, 201


@auth_bp.post("/login")
def login():
    data = request.get_json(silent=True) or {}
    email = (data.get("email") or "").strip().lower()
    password = data.get("password") or ""
    limit_key = (request.remote_addr, email)
    if ratelimit.is_blocked(limit_key):
        return {"error": "Too many failed sign-in attempts. Try again in 15 minutes."}, 429
    user = User.query.filter_by(email=email).first()
    if (
        not user
        or not user.password_hash
        or not bcrypt.checkpw(password.encode(), user.password_hash.encode())
    ):
        ratelimit.record_failure(limit_key)
        return {"error": "Invalid email or password."}, 401
    ratelimit.reset(limit_key)
    token = create_access_token(identity=str(user.id))
    return {"access_token": token, "user": public_user(user)}


@auth_bp.post("/google")
def google_login():
    data = request.get_json(silent=True) or {}
    credential = data.get("credential")
    client_id = os.getenv("GOOGLE_CLIENT_ID")
    if not credential or not client_id:
        return {"error": "Google OAuth is not configured on the server."}, 503
    try:
        claim = id_token.verify_oauth2_token(
            credential,
            google_requests.Request(),
            audience=client_id,
        )
    except Exception:
        return {"error": "Google authentication failed."}, 401

    email = (claim.get("email") or "").lower()
    if not email:
        return {"error": "Google account did not provide an email."}, 400
    if claim.get("email_verified") is not True:
        return {"error": "Your Google email address is not verified."}, 401
    user = User.query.filter_by(email=email).first()
    if not user:
        user = User(
            name=claim.get("name") or email.split("@")[0],
            email=email,
            google_sub=claim.get("sub"),
        )
        db.session.add(user)
        db.session.flush()
        db.session.add(WorkflowProgress(user_id=user.id))
    elif not user.google_sub:
        if user.password_hash:
            # Do not silently attach a Google login to an existing password account.
            return {"error": "This email already has a password account. Sign in with your password."}, 409
        user.google_sub = claim.get("sub")
    elif user.google_sub != claim.get("sub"):
        return {"error": "Google authentication failed."}, 401
    db.session.commit()
    token = create_access_token(identity=str(user.id))
    return {"access_token": token, "user": public_user(user)}


@auth_bp.get("/me")
@jwt_required()
def me():
    user = db.session.get(User, int(get_jwt_identity()))
    if not user:
        return {"error": "User not found."}, 404
    return public_user(user)
