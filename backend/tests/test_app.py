import io

import pytest

from app import create_app, db
from app.models import AptitudeAttempt, CodingAttempt, User


@pytest.fixture()
def client(tmp_path):
    from app import ratelimit
    ratelimit.reset()
    app = create_app({
        "TESTING": True,
        "SQLALCHEMY_DATABASE_URI": "sqlite:///" + str(tmp_path / "test.db"),
        "JWT_SECRET_KEY": "test-secret-key-with-at-least-32-characters",
        "UPLOAD_FOLDER": str(tmp_path / "resumes"),
    })
    with app.test_client() as test_client:
        yield test_client


def register(client):
    response = client.post("/api/auth/register", json={
        "name": "Test Candidate",
        "email": "candidate@example.com",
        "password": "StrongPass123",
    })
    assert response.status_code == 201
    return response.get_json()["access_token"]


def auth_headers(token):
    return {"Authorization": f"Bearer {token}"}


def test_register_login_and_initial_workflow(client):
    token = register(client)
    me = client.get("/api/auth/me", headers=auth_headers(token))
    workflow = client.get("/api/workflow", headers=auth_headers(token))

    assert me.status_code == 200
    assert me.get_json()["email"] == "candidate@example.com"
    assert workflow.status_code == 200
    assert workflow.get_json()["current"] == "resume_upload"
    assert workflow.get_json()["percentage"] == 0


def test_candidates_cannot_complete_stages_themselves(client):
    token = register(client)
    for stage in ("resume_upload", "aptitude"):
        response = client.post(
            f"/api/workflow/complete/{stage}",
            headers=auth_headers(token),
        )
        assert response.status_code in (404, 405)
    workflow = client.get("/api/workflow", headers=auth_headers(token)).get_json()
    assert workflow["current"] == "resume_upload"
    assert workflow["completed"] == []


def aptitude_ready_token(client):
    token = register(client)
    with client.application.app_context():
        user = User.query.filter_by(email="candidate@example.com").first()
        user.workflow.completed_stages = ["resume_upload"]
        user.workflow.current_stage = "aptitude"
        db.session.commit()
    return token


def coding_attempt(client, language="Python 3"):
    token = register(client)
    with client.application.app_context():
        user = User.query.filter_by(email="candidate@example.com").first()
        user.workflow.completed_stages = [
            "resume_upload", "aptitude",
        ]
        user.workflow.current_stage = "coding"
        db.session.commit()
    headers = auth_headers(token)
    response = client.post(
        "/api/assessment/coding/start",
        headers=headers,
        json={"language": language},
    )
    assert response.status_code == 200
    return headers, response.get_json()


class Judge0Response:
    ok = True
    status_code = 200

    def __init__(self, stdout="", status="Accepted", compile_output="", stderr=""):
        self.payload = {
            "status": {"id": 3, "description": status},
            "stdout": stdout,
            "time": "0.01",
            "memory": 1024,
            "compile_output": compile_output,
            "stderr": stderr,
        }

    def json(self):
        return self.payload


class JsonResponse:
    def __init__(self, payload, status_code=200, headers=None):
        self.payload, self.status_code, self.headers = payload, status_code, headers or {}
        self.ok = status_code < 400
        self.text = str(payload)

    def json(self):
        return self.payload


def configure_judge0(monkeypatch, fake_request, http_calls=None):
    """Serve Judge0's batch API in memory; `fake_request` decides each single run's result."""
    monkeypatch.setenv("JUDGE0_API_URL", "https://judge0.example")
    monkeypatch.setenv("JUDGE0_API_KEY", "test-api-key")
    monkeypatch.setenv("JUDGE0_HOST", "judge0.example")
    monkeypatch.setattr("app.assessments.time.sleep", lambda seconds: None)
    stored = {}

    def fake_http(method, url, headers, timeout, **kwargs):
        if http_calls is not None:
            http_calls.append((method, url))
        if method == "POST" and url.endswith("/submissions/batch"):
            tokens = []
            for submission in kwargs["json"]["submissions"]:
                result = fake_request("POST", url.replace("/batch", ""), headers, timeout,
                                      params=kwargs.get("params"), json=submission)
                if not result.ok:
                    return result
                token = f"token-{len(stored)}"
                stored[token] = result.json()
                tokens.append({"token": token})
            return JsonResponse(tokens, 201)
        if method == "GET" and url.endswith("/submissions/batch"):
            tokens = kwargs["params"]["tokens"].split(",")
            return JsonResponse({"submissions": [{"token": token, **stored[token]} for token in tokens]})
        raise AssertionError(f"unexpected Judge0 call {method} {url}")

    monkeypatch.setattr("app.http_retry.requests.request", fake_http)


def test_aptitude_round_has_thirty_balanced_placement_questions(client):
    token = aptitude_ready_token(client)
    response = client.post("/api/assessment/aptitude/start", headers=auth_headers(token))

    assert response.status_code == 200
    questions = response.get_json()["questions"]
    assert len(questions) == 30
    assert len({question["id"] for question in questions}) == 30
    assert all(len(question["options"]) == 4 for question in questions)
    assert all("answer" not in question and "explanation" not in question for question in questions)
    assert all([option["key"] for option in question["options"]] == ["A", "B", "C", "D"]
               for question in questions)
    assert all(question["prompt"] and question["category"] for question in questions)
    assert {level: sum(question["difficulty"] == level for question in questions)
            for level in ("Easy", "Medium", "Hard")} == {"Easy": 10, "Medium": 10, "Hard": 10}
    assert {category: sum(question["category"] == category for question in questions)
            for category in {question["category"] for question in questions}} == {
                "Quantitative Aptitude": 6,
                "Logical Reasoning": 6,
                "Verbal Ability": 6,
                "Data Interpretation": 6,
                "Analytical Reasoning": 6,
            }


def test_aptitude_submission_requires_all_answers_and_returns_review(client):
    token = aptitude_ready_token(client)
    headers = auth_headers(token)
    attempt = client.post("/api/assessment/aptitude/start", headers=headers).get_json()
    attempt_id = attempt["attempt_id"]
    question_ids = [question["id"] for question in attempt["questions"]]

    incomplete = client.post(
        f"/api/assessment/aptitude/{attempt_id}/submit",
        headers=headers,
        json={"answers": {question_ids[0]: "A"}},
    )
    assert incomplete.status_code == 400

    with client.application.app_context():
        stored_attempt = db.session.get(AptitudeAttempt, attempt_id)
        correct_answers = {question["id"]: question["answer"] for question in stored_attempt.questions}

    submitted = client.post(
        f"/api/assessment/aptitude/{attempt_id}/submit",
        headers=headers,
        json={"answers": correct_answers},
    )
    result = submitted.get_json()
    assert submitted.status_code == 200
    assert len(result["review"]) == 30
    assert result["correct"] + result["incorrect"] + result["unanswered"] == 30
    assert result["accuracy"] == result["score"] == 100
    assert result["correct"] == 30
    assert all(item["correct_answer"] and item["explanation"] for item in result["review"])


def test_terminated_aptitude_attempt_reports_unanswered(client):
    token = aptitude_ready_token(client)
    headers = auth_headers(token)
    attempt = client.post("/api/assessment/aptitude/start", headers=headers).get_json()
    response = client.post(
        f"/api/assessment/aptitude/{attempt['attempt_id']}/submit",
        headers=headers,
        json={"answers": {}, "terminated": True},
    )

    assert response.status_code == 200
    assert response.get_json()["unanswered"] == 30
    # A terminated attempt is final: the stage closes and no retake is possible.
    workflow = client.get("/api/workflow", headers=headers).get_json()
    assert workflow["current"] == "coding"
    retake = client.post("/api/assessment/aptitude/start", headers=headers)
    assert retake.status_code == 403


def test_coding_run_executes_visible_cases_with_server_side_credentials(client, monkeypatch):
    headers, attempt = coding_attempt(client)
    question = attempt["questions"][0]
    assert question["visible_test_cases"]
    assert "hidden_test_cases" not in question
    expected_outputs = {
        test_case["input"]: test_case["expected_output"]
        for test_case in question["visible_test_cases"]
    }
    calls = []

    def fake_request(method, url, headers, timeout, **kwargs):
        calls.append((method, url, headers, kwargs))
        return Judge0Response(stdout=expected_outputs[kwargs["json"]["stdin"]])

    configure_judge0(monkeypatch, fake_request)
    response = client.post(
        f"/api/assessment/coding/{attempt['attempt_id']}/run",
        headers=headers,
        json={
            "question_id": question["id"],
            "source_code": "print('output')",
        },
    )

    assert response.status_code == 200
    result = response.get_json()["result"]
    assert result["status"]["description"] == "Accepted"
    assert result["passed"] == result["total"] == len(question["visible_test_cases"])
    assert result["test_results"][0]["actual_output"] == result["test_results"][0]["expected_output"]
    assert result["test_results"][0]["time"] == "0.01"
    assert result["test_results"][0]["memory"] == 1024
    assert len(calls) == len(question["visible_test_cases"])
    assert all(call[2]["X-RapidAPI-Key"] == "test-api-key" for call in calls)
    assert all(call[3]["json"]["language_id"] == 71 for call in calls)


def test_coding_submit_evaluates_visible_and_hidden_cases_and_scores_them(client, monkeypatch):
    headers, attempt = coding_attempt(client, "JavaScript")
    with client.application.app_context():
        stored_attempt = db.session.get(CodingAttempt, attempt["attempt_id"])
        cases_by_input = {
            test_case["input"]: test_case["expected_output"]
            for question in stored_attempt.questions
            for test_case in question["visible_test_cases"] + question["hidden_test_cases"]
        }
        source_codes = {question["id"]: "console.log('output')" for question in attempt["questions"]}
        total_cases = sum(len(cases) for cases in cases_by_question(stored_attempt.questions))
    calls = []

    def fake_request(method, url, headers, timeout, **kwargs):
        calls.append((method, kwargs["json"]["language_id"]))
        return Judge0Response(stdout=cases_by_input[kwargs["json"]["stdin"]])

    configure_judge0(monkeypatch, fake_request)
    response = client.post(
        f"/api/assessment/coding/{attempt['attempt_id']}/submit",
        headers=headers,
        json={"source_codes": source_codes},
    )

    assert response.status_code == 200
    result = response.get_json()
    assert result["score"] == 100
    assert result["passed_tests"] == result["total_tests"] == total_cases
    assert len(calls) == total_cases
    assert all(language_id == 63 for _, language_id in calls)
    assert all(len(question["test_results"]) == 4 for question in result["results"])


def cases_by_question(questions):
    return [
        question["visible_test_cases"] + question["hidden_test_cases"]
        for question in questions
    ]


def test_coding_run_reports_compile_errors_and_missing_configuration(client, monkeypatch):
    headers, attempt = coding_attempt(client)
    question = attempt["questions"][0]
    monkeypatch.delenv("JUDGE0_API_KEY", raising=False)
    missing_configuration = client.post(
        f"/api/assessment/coding/{attempt['attempt_id']}/run",
        headers=headers,
        json={"question_id": question["id"], "source_code": "print('broken')"},
    )
    assert missing_configuration.status_code == 503
    assert "code runner is not set up" in missing_configuration.get_json()["error"]
    assert "JUDGE0_API_KEY" not in missing_configuration.get_json()["error"]

    configure_judge0(
        monkeypatch,
        lambda *args, **kwargs: Judge0Response(
            status="Compilation Error",
            compile_output="Syntax error",
        ),
    )
    compile_error = client.post(
        f"/api/assessment/coding/{attempt['attempt_id']}/run",
        headers=headers,
        json={"question_id": question["id"], "source_code": "print('broken')"},
    )
    assert compile_error.status_code == 200
    test_result = compile_error.get_json()["result"]["test_results"][0]
    assert test_result["status"] == "Compilation Error"
    assert test_result["compile_output"] == "Syntax error"
    assert not test_result["passed"]


def test_coding_submit_uses_two_judge0_requests_and_retries_rate_limits(client, monkeypatch):
    headers, attempt = coding_attempt(client)
    with client.application.app_context():
        stored_attempt = db.session.get(CodingAttempt, attempt["attempt_id"])
        cases_by_input = {
            test_case["input"]: test_case["expected_output"]
            for question in stored_attempt.questions
            for test_case in question["visible_test_cases"] + question["hidden_test_cases"]
        }
    monkeypatch.setattr("app.http_retry.time.sleep", lambda seconds: None)
    busy = {"left": 1}

    def fake_request(method, url, headers, timeout, **kwargs):
        if busy["left"]:
            busy["left"] -= 1
            return JsonResponse({"error": "Too many requests"}, 429, {"Retry-After": "1"})
        return Judge0Response(stdout=cases_by_input[kwargs["json"]["stdin"]])

    http_calls = []
    configure_judge0(monkeypatch, fake_request, http_calls)
    response = client.post(
        f"/api/assessment/coding/{attempt['attempt_id']}/submit",
        headers=headers,
        json={"source_codes": {question["id"]: "print(1)" for question in attempt["questions"]}},
    )
    assert response.status_code == 200
    assert response.get_json()["score"] == 100
    # One rate-limited submit, its retry, and one poll per question (3 questions).
    assert [method for method, _ in http_calls].count("POST") == 4
    assert [method for method, _ in http_calls].count("GET") == 3


def test_judge0_rate_limit_gives_friendly_error(client, monkeypatch):
    headers, attempt = coding_attempt(client)
    question = attempt["questions"][0]
    monkeypatch.setattr("app.http_retry.time.sleep", lambda seconds: None)
    configure_judge0(monkeypatch, lambda *args, **kwargs: JsonResponse({}, 429, {"Retry-After": "3600"}))
    response = client.post(
        f"/api/assessment/coding/{attempt['attempt_id']}/run",
        headers=headers,
        json={"question_id": question["id"], "source_code": "print(1)"},
    )
    assert response.status_code == 503
    assert "busy" in response.get_json()["error"]


def test_github_verification_is_gone_and_old_progress_still_works(client):
    token = register(client)
    headers = auth_headers(token)
    with client.application.app_context():
        user = User.query.filter_by(email="candidate@example.com").first()
        # An account that finished GitHub verification before the stage was removed.
        user.workflow.completed_stages = ["resume_upload", "github_verification"]
        user.workflow.current_stage = "aptitude"
        db.session.commit()
    workflow = client.get("/api/workflow", headers=headers).get_json()
    assert workflow["current"] == "aptitude"
    assert workflow["completed"] == ["resume_upload"]
    assert [stage["key"] for stage in workflow["stages"]][:2] == ["resume_upload", "aptitude"]
    assert "github_verification" not in [stage["key"] for stage in workflow["stages"]]
    assert workflow["percentage"] == 12  # 1 of 8 stages
    assert client.post("/api/github/verify", headers=headers, json={}).status_code == 404
    assert client.post("/api/assessment/aptitude/start", headers=headers).status_code == 200
