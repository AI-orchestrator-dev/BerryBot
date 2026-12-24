"""Exam supervision and the spoken HR interview."""
import json
from datetime import datetime

from app import db
from app.models import AssessmentSession, InterviewSession, User

from test_app import auth_headers, client, register  # noqa: F401
from test_fixes import LlmReply, gemini_env, set_stage

EVALUATION = json.dumps({
    "technical_score": 61, "hr_score": 74, "communication_score": 140, "verdict": "You told a clear story.",
    "strengths": ["The dashboard example"], "improvements": ["Give numbers"],
    "answers": [{"score": 70, "feedback": "Good opening."}, "broken", {"score": "x"}],
})


def leave(client, headers, **data):
    return client.post("/api/proctor/leave", headers=headers, json={"stage": "aptitude", "reason": "tab", **data})


def test_third_tab_switch_ends_the_exam_for_good(client):
    headers = auth_headers(register(client))
    # Nothing counts before the resume is in.
    assert leave(client, headers).get_json()["exam"] == {"number": 1, "active": False, "leaves": 0, "leave_ids": [], "limit": 3, "ended": False}

    set_stage(client, ["resume_upload"], "aptitude")
    attempt = client.post("/api/assessment/aptitude/start", headers=headers).get_json()
    assert [leave(client, headers).get_json()["exam"]["leaves"] for _ in range(2)] == [1, 2]
    assert client.get("/api/workflow", headers=headers).get_json()["exam"]["active"] is True

    body = leave(client, headers, reason="window").get_json()
    assert body["exam"] == {"number": 1, "active": False, "leaves": 3, "leave_ids": [], "limit": 3, "ended": True}
    assert {stage["status"] for stage in body["stages"]} == {"completed", "locked"}
    answers = {question["id"]: "A" for question in attempt["questions"]}
    blocked = [
        client.post(f"/api/assessment/aptitude/{attempt['attempt_id']}/submit", headers=headers, json={"answers": answers}),
        client.post("/api/assessment/aptitude/start", headers=headers),
    ]
    assert [response.status_code for response in blocked] == [403, 403]
    assert "ended" in blocked[0].get_json()["error"]
    assert leave(client, headers).get_json()["exam"]["leaves"] == 3
    with client.application.app_context():
        assert AssessmentSession.query.first().status == "terminated"

    summary = client.get("/api/proctor", headers=headers).get_json()
    assert summary["ended"] and len(summary["leaves"]) == 3 and summary["scores"]["aptitude"] is None


def test_a_tab_switch_sent_twice_counts_once(client):
    headers = auth_headers(register(client))
    set_stage(client, ["resume_upload", "aptitude"], "coding")
    seen = [leave(client, headers, id=name).get_json()["exam"] for name in ("a", "a", "b", "b", "c", "c")]
    assert [exam["leaves"] for exam in seen] == [1, 1, 2, 2, 3, 3]
    assert [exam["ended"] for exam in seen] == [False] * 4 + [True] * 2
    assert seen[-1]["leave_ids"] == ["a", "b", "c"]


def test_a_late_tab_switch_keeps_its_own_time(client):
    headers = auth_headers(register(client))
    set_stage(client, ["resume_upload"], "aptitude")
    for name, delay in (("a", 90), ("b", "x"), ("c", -5)):
        leave(client, headers, id=name, seconds_ago=delay)
    first, second, third = [datetime.fromisoformat(item["at"]) for item in client.get("/api/proctor", headers=headers).get_json()["leaves"]]
    assert 89 < (second - first).total_seconds() < 95 and third >= second


def test_switching_tabs_after_the_interview_is_not_counted(client):
    headers = auth_headers(register(client))
    set_stage(client, ["resume_upload", "aptitude", "coding", "ai_interview"], "behaviour_analysis")
    assert leave(client, headers).get_json()["exam"]["leaves"] == 0


def test_eye_tracking_adds_up_and_ignores_bad_numbers(client):
    headers = auth_headers(register(client))
    set_stage(client, ["resume_upload", "aptitude", "coding"], "ai_interview")
    for data in (
        {"stage": "aptitude", "watched": 60, "on_screen": 54, "away": 6, "look_aways": 2},
        {"stage": "ai_interview", "watched": 40, "on_screen": 30, "no_face": 10, "extra_face": 7, "look_aways": 1, "extra_faces": 2},
        {"stage": "ai_interview", "watched": "x", "on_screen": -5, "away": True, "look_aways": 1e9},
    ):
        assert client.post("/api/proctor/eyes", headers=headers, json=data).status_code == 200
    assert client.post("/api/proctor/eyes", headers=headers, json={"stage": "resume"}).status_code == 400
    assert client.post("/api/proctor/note", headers=headers, json={"type": "left_full_screen"}).status_code == 200
    assert client.post("/api/proctor/note", headers=headers, json={"type": "anything"}).status_code == 400
    eyes = client.get("/api/proctor", headers=headers).get_json()["eyes"]
    assert (eyes["eyes_on_screen_percentage"], eyes["face_visible_percentage"], eyes["look_aways"]) == (84, 90, 3)
    assert (eyes["extra_faces"], eyes["extra_face_seconds"]) == (2, 7)
    assert eyes["rounds"]["aptitude"] == {"eyes_on_screen_percentage": 90, "look_aways": 2}


def test_spoken_hr_interview_is_evaluated_and_reaches_the_reports(client, monkeypatch):
    headers = auth_headers(register(client))
    set_stage(client, ["resume_upload", "aptitude", "coding"], "ai_interview")
    gemini_env(monkeypatch)
    prompts = []

    def fake(method, url, headers, json, timeout):
        prompts.append(json["messages"])
        if "evaluator" in json["messages"][0]["content"]:
            return LlmReply(content=EVALUATION)
        return LlmReply(content="**Ava:** Nice, a sales dashboard. (smiles) What did you do yourself?")

    monkeypatch.setattr("app.http_retry.requests.request", fake)
    session = client.post("/api/interview/start", headers=headers, json={"mode": "voice"}).get_json()
    assert session["total_questions"] == 5 and session["question"] == "Nice, a sales dashboard. What did you do yourself?"
    answer = "I basically built a sales dashboard and um presented it to the team every week."
    for turn in range(5):
        response = client.post(f"/api/interview/{session['session_id']}/answer", headers=headers, json={
            "answer": answer, "delivery": {"spoken": True, "seconds": 6, "long_pauses": 1},
        })
        if turn == 0:
            # Read aloud, so no markup, stage directions or name labels.
            assert response.get_json()["question"] == "Nice, a sales dashboard. What did you do yourself?"
            assert "HR interviewer" in prompts[1][0]["content"] and answer in prompts[1][1]["content"]
    result = response.get_json()["evaluation"]
    assert result["communication_score"] == 100 and result["verdict"]
    assert len(result["answers"]) == 5 and result["answers"][0]["feedback"] == "Good opening."
    assert result["answers"][0]["delivery"] == {
        "spoken": True, "seconds": 6, "words": 15, "words_per_minute": 150, "fillers": 2, "long_pauses": 1,
    }

    behaviour = client.post("/api/report/behaviour", headers=headers).get_json()
    assert behaviour["observations"]["words_per_minute"] == 150 and behaviour["observations"]["answers_spoken"] == 5
    client.post("/api/report/rejection", headers=headers)
    client.post("/api/report/roadmap", headers=headers)
    assert client.get("/api/report/final", headers=headers).get_json()["interview_verdict"] == "You told a clear story."
    assert client.get("/api/report/final/pdf", headers=headers).status_code == 200


def test_an_answer_sent_twice_counts_once(client, monkeypatch):
    headers = auth_headers(register(client))
    set_stage(client, ["resume_upload", "aptitude", "coding"], "ai_interview")
    gemini_env(monkeypatch)
    monkeypatch.setattr("app.http_retry.requests.request", lambda method, url, headers, json, timeout: LlmReply(
        content=EVALUATION if "evaluator" in json["messages"][0]["content"] else "What did you do next?"))
    session_id = client.post("/api/interview/start", headers=headers, json={"mode": "voice"}).get_json()["session_id"]
    for number in range(1, 6):
        data = {"answer": f"This is answer {number}.", "question_number": number}
        replies = [client.post(f"/api/interview/{session_id}/answer", headers=headers, json=data) for _ in range(2)]
        assert [reply.status_code for reply in replies] == [200, 200]
        assert replies[0].get_json() == replies[1].get_json()
    with client.application.app_context():
        answers = db.session.get(InterviewSession, session_id).answers
        assert [item["answer"] for item in answers] == [f"This is answer {number}." for number in range(1, 6)]


def test_interview_keeps_going_when_the_model_is_down(client, monkeypatch):
    headers = auth_headers(register(client))
    set_stage(client, ["resume_upload", "aptitude", "coding"], "ai_interview")
    gemini_env(monkeypatch)
    monkeypatch.setattr("app.http_retry.requests.request", lambda method, url, headers, json, timeout: LlmReply(503))
    session = client.post("/api/interview/start", headers=headers, json={"mode": "voice"}).get_json()
    asked = [client.post(f"/api/interview/{session['session_id']}/answer", headers=headers, json={"answer": "My answer."}) for _ in range(4)]
    assert all(response.status_code == 200 and response.get_json()["question"].endswith("?") for response in asked)
    # The last answer can be sent again once the evaluator is back.
    last = client.post(f"/api/interview/{session['session_id']}/answer", headers=headers, json={"answer": "My answer."})
    assert last.status_code == 503
    with client.application.app_context():
        assert len(db.session.get(InterviewSession, session["session_id"]).answers) == 4
        assert User.query.first().workflow.current_stage == "ai_interview"
