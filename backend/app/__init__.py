import os

from dotenv import load_dotenv
from flask import Flask
from werkzeug.exceptions import HTTPException
from flask_cors import CORS
from flask_jwt_extended import JWTManager
from flask_migrate import Migrate
from flask_sqlalchemy import SQLAlchemy

load_dotenv()

db = SQLAlchemy()
migrate = Migrate()
jwt = JWTManager()


def create_app(test_config=None):
    app = Flask(__name__)

    database_url = os.getenv("DATABASE_URL", "sqlite:///verity-dev.db")
    # Hosts such as Render hand out postgres:// or postgresql:// URLs; use the psycopg 3 driver.
    for prefix in ("postgres://", "postgresql://"):
        if database_url.startswith(prefix):
            database_url = "postgresql+psycopg://" + database_url[len(prefix):]
            break

    app.config.update(
        SQLALCHEMY_DATABASE_URI=database_url,
        SQLALCHEMY_ENGINE_OPTIONS={"pool_pre_ping": True},
        SQLALCHEMY_TRACK_MODIFICATIONS=False,
        JWT_SECRET_KEY=os.getenv("JWT_SECRET_KEY", ""),
        # The full assessment can take a few hours; a one-hour token logged
        # candidates out partway through.
        JWT_ACCESS_TOKEN_EXPIRES=8 * 3600,
        UPLOAD_FOLDER=os.getenv(
            "UPLOAD_FOLDER",
            os.path.join(app.instance_path, "resumes"),
        ),
        MAX_CONTENT_LENGTH=10 * 1024 * 1024,
    )
    if test_config:
        app.config.update(test_config)

    # Refuse to start with a missing or weak signing key: a known key lets anyone forge logins.
    if len(app.config.get("JWT_SECRET_KEY") or "") < 32:
        raise RuntimeError(
            "JWT_SECRET_KEY must be set to a random value of at least 32 characters "
            "(see backend/.env.example)."
        )

    os.makedirs(app.config["UPLOAD_FOLDER"], exist_ok=True)
    allowed_origins = [
        origin.strip()
        for origin in os.getenv(
            "CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173"
        ).split(",")
        if origin.strip()
    ]
    CORS(app, resources={r"/api/*": {"origins": allowed_origins}})
    db.init_app(app)
    migrate.init_app(app, db)
    jwt.init_app(app)

    from . import models
    from .auth import auth_bp
    from .workflow import workflow_bp
    from .resume import resume_bp
    from .assessments import assessments_bp
    from .interview import interview_bp
    from .proctor import proctor_bp
    from .reports import reports_bp

    app.register_blueprint(auth_bp, url_prefix="/api/auth")
    app.register_blueprint(workflow_bp, url_prefix="/api/workflow")
    app.register_blueprint(resume_bp, url_prefix="/api/resume")
    app.register_blueprint(assessments_bp, url_prefix="/api/assessment")
    app.register_blueprint(interview_bp, url_prefix="/api/interview")
    app.register_blueprint(proctor_bp, url_prefix="/api/proctor")
    app.register_blueprint(reports_bp, url_prefix="/api/report")

    @app.errorhandler(PermissionError)
    def stage_locked(error):
        return {"error": str(error) or "This stage is locked or already completed."}, 403

    @app.errorhandler(Exception)
    def unexpected_error(error):
        if isinstance(error, HTTPException):
            return error
        app.logger.exception("Unhandled error")
        db.session.rollback()
        return {"error": "Something went wrong on the server. Please try again."}, 500

    @app.get("/api/health")
    def health():
        return {"status": "ok"}

    @app.get("/api/health/ai")
    def ai_health():
        # Checks that the configured Anthropic key and model work, using a free
        # model lookup (no tokens). Never returns the key or provider details.
        from flask import request

        from .interview import check_generation, check_llm

        status = check_llm()
        body = {"ai": status}
        if status == "ok" and request.args.get("generate") == "1":
            body["generation"] = check_generation()
        healthy = status == "ok" and body.get("generation", "ok") == "ok"
        return body, 200 if healthy else 503

    with app.app_context():
        db.create_all()

    return app
