"""End-to-end product checks added after testing the live site in December 2026."""
import io
import os

from app import db
from app.models import Resume, ResumeText

from test_app import auth_headers, client, coding_attempt, register  # noqa: F401
from test_fixes import LlmReply, gemini_env, make_pdf, set_stage


def upload(client, headers, *lines):
    return client.post(
        "/api/resume/upload",
        headers=headers,
        data={"resume": (io.BytesIO(make_pdf(*lines)), "cv.pdf")},
        content_type="multipart/form-data",
    )


def test_resume_analysis_survives_a_restart_that_wipes_uploads(client):
    headers = auth_headers(register(client))
    response = upload(client, headers, "Jordan Lee", "Springfield, IL", "Skills: Python, SQL, JavaScript, Airflow")
    assert response.status_code == 201
    resume_id = response.get_json()["resume"]["id"]
    with client.application.app_context():
        resume = db.session.get(Resume, resume_id)
        assert ResumeText.query.filter_by(resume_id=resume_id).first().text
        os.remove(os.path.join(client.application.config["UPLOAD_FOLDER"], resume.stored_filename))
    analysis = client.post("/api/resume/analyze", headers=headers, json={"resume_id": resume_id, "job_role": "Data Engineer"})
    assert analysis.status_code == 200
    body = analysis.get_json()["analysis"]
    skills = body["extracted"]["detected_skills"]
    # Whole-word matching: "Springfield" is not Spring and "JavaScript" is not Java.
    assert "spring" not in skills and "java" not in skills
    assert {"python", "sql", "javascript", "airflow"} <= set(skills)
    assert not any("github" in item.lower() for item in body["suggestions"])
    assert any("spark" in item for item in body["suggestions"])


def test_scanned_pdf_without_text_gets_a_clear_message(client):
    headers = auth_headers(register(client))
    response = upload(client, headers)
    assert response.status_code == 400
    assert "No text could be read" in response.get_json()["error"]


def test_coding_without_a_code_runner_is_saved_unscored_and_left_out_of_reports(client, monkeypatch):
    for name in ("JUDGE0_API_KEY", "JUDGE0_API_URL", "JUDGE0_HOST"):
        monkeypatch.delenv(name, raising=False)
    headers, attempt = coding_attempt(client)
    assert attempt["runner_available"] is False
    sources = {question["id"]: "print(1)" for question in attempt["questions"]}
    result = client.post(f"/api/assessment/coding/{attempt['attempt_id']}/submit", headers=headers, json={"source_codes": sources})
    assert result.status_code == 200
    body = result.get_json()
    assert body["scored"] is False and body["score"] is None
    workflow = client.get("/api/workflow", headers=headers).get_json()
    assert workflow["current"] == "ai_interview"
    set_stage(client, ["resume_upload", "aptitude", "coding", "ai_interview", "behaviour_analysis"], "rejection_analysis")
    assert client.post("/api/report/rejection", headers=headers).status_code == 200
    assert client.post("/api/report/roadmap", headers=headers).status_code == 200
    final = client.get("/api/report/final", headers=headers).get_json()
    assert final["scores"]["coding"] is None


def test_ai_health_can_check_a_real_reply_and_reuses_the_result(client, monkeypatch):
    from app import interview
    interview._generation_check.update(at=0.0, result=None)
    gemini_env(monkeypatch)

    class Ok:
        status_code, ok, text = 200, True, "{}"

    monkeypatch.setattr("app.interview.requests.get", lambda url, headers, timeout: Ok())
    calls = []

    def fake(method, url, headers, json, timeout):
        calls.append(url)
        return LlmReply(content="ready")

    monkeypatch.setattr("app.http_retry.requests.request", fake)
    assert client.get("/api/health/ai?generate=1").get_json() == {"ai": "ok", "generation": "ok"}
    assert client.get("/api/health/ai?generate=1").status_code == 200
    assert len(calls) == 1
    interview._generation_check.update(at=0.0, result=None)


def test_logins_last_long_enough_for_the_whole_assessment(client):
    assert client.application.config["JWT_ACCESS_TOKEN_EXPIRES"] >= 4 * 3600


def test_final_pdf_is_readable_with_name_role_and_plain_labels(client):
    from pypdf import PdfReader
    headers = auth_headers(register(client))
    resume_id = upload(client, headers, "Test Candidate", "Skills: Python, SQL, Power BI, Excel").get_json()["resume"]["id"]
    assert client.post("/api/resume/analyze", headers=headers, json={"resume_id": resume_id, "job_role": "Data Analyst"}).status_code == 200
    set_stage(client, ["resume_upload", "aptitude", "coding", "ai_interview", "behaviour_analysis", "rejection_analysis", "learning_roadmap"], "final_dashboard")
    assert client.get("/api/report/final", headers=headers).status_code == 200
    response = client.get("/api/report/final/pdf", headers=headers)
    assert response.status_code == 200 and response.mimetype == "application/pdf"
    text = " ".join(page.extract_text() for page in PdfReader(io.BytesIO(response.data)).pages)
    assert "Test Candidate" in text and "Data Analyst" in text
    assert "Resume (ATS)" in text and "resume_ats" not in text
    assert "SQL" in text and "Power BI" in text
