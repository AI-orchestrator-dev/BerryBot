"""Many exams on one account, round timers, live questions and daily practice."""
import io
import json
from datetime import date, datetime, timedelta, timezone

import pytest

from app import db
from app.live import without_contact
from app.models import (
    AptitudeAttempt, AssessmentSession, CodingAttempt, DailyPractice, InterviewSession, LiveQuestions, PracticeExam, Resume,
    SavedResume, User, WorkflowProgress,
)
from app.practice import practice_streak

from test_app import auth_headers, client, configure_judge0, register  # noqa: F401
from test_exam import EVALUATION, leave
from test_fixes import LlmReply, gemini_env, make_pdf, set_stage

CV = ("Jordan Lee", "jordan.lee@example.com  +91 98765 43210", "https://github.com/jordanlee",
      "Built the Falcon sales dashboard at Acme with Python, SQL and Power BI, used by 40 people since 2021 - 2024.")


def save_resume(client, headers, role="Data Analyst", lines=CV):
    response = client.post("/api/practice/resumes", headers=headers, content_type="multipart/form-data",
                           data={"resume": (io.BytesIO(make_pdf(*lines)), "cv.pdf"), "job_role": role})
    assert response.status_code == 201, response.get_json()
    return response.get_json()["resume"]["id"]


def start_exam(client, headers, resume_id, **data):
    return client.post("/api/practice/exams", headers=headers, json={"resume_id": resume_id, **data})


def overview(client, headers, **query):
    return client.get("/api/practice/overview", headers=headers, query_string=query).get_json()


def workflow(client, headers):
    return client.get("/api/workflow", headers=headers).get_json()


def shift(client, model, row_id, **changes):
    with client.application.app_context():
        row = db.session.get(model, row_id)
        for name, value in changes.items():
            setattr(row, name, value)
        db.session.commit()


def ago(**delta):
    return datetime.now(timezone.utc) - timedelta(**delta)


def rounds_done(client, headers, score=80):
    """Finish the current exam up to its final report without playing it."""
    with client.application.app_context():
        user = User.query.first()
        now = datetime.now(timezone.utc)
        db.session.add_all([
            AptitudeAttempt(user_id=user.id, session_id=0, questions=[], answers={}, score=score, completed_at=now),
            InterviewSession(user_id=user.id, interviewer="female", mode="text", questions=["Q"], answers=[], technical_score=score,
                             hr_score=score, communication_score=score, completed_at=now),
        ])
        db.session.commit()
    set_stage(client, ["resume_upload", "aptitude", "coding", "ai_interview"], "behaviour_analysis")
    for report in ("behaviour", "rejection", "roadmap"):
        assert client.post(f"/api/report/{report}", headers=headers).status_code == 200
    return client.get("/api/report/final", headers=headers).get_json()


# --- exams -------------------------------------------------------------------

def test_one_account_takes_many_exams_for_different_roles(client):
    headers = auth_headers(register(client))
    analyst, engineer = save_resume(client, headers), save_resume(client, headers, "Data Engineer")
    assert save_resume(client, headers) == analyst  # the same file for the same role is kept once
    first = start_exam(client, headers, analyst, after=1)
    assert first.status_code == 201 and first.get_json()["workflow"]["current"] == "aptitude"
    assert first.get_json()["analysis"]["role_match_score"] == 50
    done = rounds_done(client, headers)

    second = start_exam(client, headers, engineer, after=1, time_percent=150).get_json()
    assert second["workflow"]["completed"] == ["resume_upload"] and second["workflow"]["exam"]["number"] == 2
    # A double click, or a second tab still showing exam 1, does not start a third.
    assert start_exam(client, headers, engineer, after=1).status_code == 409
    # Nothing from exam 1 leaks into exam 2.
    ended = client.get("/api/proctor", headers=headers).get_json()
    assert ended["scores"]["aptitude"] is None and ended["scores"]["interview"] is None
    assert client.get("/api/report/final", headers=headers).status_code == 403

    data = overview(client, headers)
    assert [(item["number"], item["status"], item["job_role"]) for item in data["exams"]] == [(1, "finished", "Data Analyst"), (2, "open", "Data Engineer")]
    assert data["exams"][0]["overall"] == done["overall_score"] and data["exams"][1]["overall"] is None
    assert [item["job_role"] for item in data["resumes"]] == ["Data Engineer", "Data Analyst"]
    old = client.get("/api/practice/exams/1", headers=headers).get_json()
    assert old["report"]["scores"] == done["scores"] and old["current"] is False
    from pypdf import PdfReader
    pdf = client.get("/api/report/final/pdf?exam=1", headers=headers)
    assert "Data Analyst" in PdfReader(io.BytesIO(pdf.data)).pages[0].extract_text()
    assert client.get("/api/report/final/pdf?exam=2", headers=headers).status_code == 404

    start_exam(client, headers, analyst)
    assert [item["status"] for item in overview(client, headers)["exams"]] == ["finished", "stopped", "open"]


def test_third_tab_switch_ends_only_that_exam(client):
    headers = auth_headers(register(client))
    resume = save_resume(client, headers)
    start_exam(client, headers, resume)
    attempt = client.post("/api/assessment/aptitude/start", headers=headers).get_json()
    for name in "abc":
        body = leave(client, headers, id=name, exam=1).get_json()
    assert body["exam"]["ended"] is True
    assert client.post("/api/assessment/aptitude/start", headers=headers).status_code == 403

    fresh = start_exam(client, headers, resume).get_json()["workflow"]
    assert fresh["exam"] == {"number": 2, "active": True, "leaves": 0, "leave_ids": [], "limit": 3, "ended": False}
    # A switch from exam 1 that arrives late is not counted against exam 2.
    assert leave(client, headers, id="late", exam=1).get_json()["exam"]["leaves"] == 0
    assert leave(client, headers, id="new", exam=2).get_json()["exam"]["leaves"] == 1
    # Nor can a round left open in exam 1 finish a stage of exam 2.
    old = client.post(f"/api/assessment/aptitude/{attempt['attempt_id']}/submit", headers=headers, json={"answers": {}, "terminated": True})
    assert old.status_code == 409 and workflow(client, headers)["current"] == "aptitude"
    assert overview(client, headers)["exams"][0]["status"] == "ended"


def test_accounts_from_before_keep_their_exam_and_resume(client):
    headers = auth_headers(register(client))
    form = {"resume": (io.BytesIO(make_pdf(*CV)), "old.pdf"), "job_role": "Data Analyst"}
    resume_id = client.post("/api/resume/upload", headers=headers, data=form, content_type="multipart/form-data").get_json()["resume"]["id"]
    client.post("/api/resume/analyze", headers=headers, json={"resume_id": resume_id, "job_role": "Data Analyst"})
    with client.application.app_context():  # as if it happened before resumes were saved
        SavedResume.query.delete()
        db.session.commit()
    rounds_done(client, headers)
    data = overview(client, headers)
    assert [item["filename"] for item in data["resumes"]] == ["old.pdf"]
    assert [(item["number"], item["status"]) for item in data["exams"]] == [(1, "finished")]
    start_exam(client, headers, data["resumes"][0]["id"])
    assert [(item["number"], item["status"]) for item in overview(client, headers)["exams"]] == [(1, "finished"), (2, "open")]
    # Removing the last saved resume does not bring an old one back.
    client.delete(f"/api/practice/resumes/{data['resumes'][0]['id']}", headers=headers)
    assert overview(client, headers)["resumes"] == []


def test_nobody_reaches_another_accounts_practice(client):
    headers = auth_headers(register(client))
    resume = save_resume(client, headers)
    daily = client.post("/api/practice/daily", headers=headers, json={"resume_id": resume}).get_json()["id"]
    other = client.post("/api/auth/register", json={"name": "Someone Else", "email": "other@example.com", "password": "StrongPass123"}).get_json()
    theirs = auth_headers(other["access_token"])
    assert start_exam(client, theirs, resume).status_code == 404
    assert client.delete(f"/api/practice/resumes/{resume}", headers=theirs).status_code == 404
    assert client.get(f"/api/practice/daily/{daily}", headers=theirs).status_code == 404
    assert client.post(f"/api/practice/daily/{daily}/quiz", headers=theirs, json={"answers": {}}).status_code == 404
    assert client.get("/api/practice/exams/1", headers=theirs).status_code == 404
    assert client.get("/api/practice/overview").status_code == 401


# --- timers ------------------------------------------------------------------

def test_aptitude_timer_saves_answers_and_closes_the_round(client):
    headers = auth_headers(register(client))
    start_exam(client, headers, save_resume(client, headers), time_percent=150)
    attempt = client.post("/api/assessment/aptitude/start", headers=headers).get_json()
    assert attempt["limit_seconds"] == 35 * 60 * 1.5 and 3145 < attempt["seconds_left"] <= 3150
    url = f"/api/assessment/aptitude/{attempt['attempt_id']}"
    ids = [item["id"] for item in attempt["questions"]]
    assert client.post(f"{url}/save", headers=headers, json={"answers": {ids[0]: "A", ids[1]: "B"}}).status_code == 200
    assert client.post(f"{url}/save", headers=headers, json={"answers": {"x": "A"}}).status_code == 400
    assert client.post("/api/assessment/aptitude/start", headers=headers).get_json()["answers"] == {ids[0]: "A", ids[1]: "B"}
    # Unanswered questions are refused while there is time.
    assert client.post(f"{url}/submit", headers=headers, json={"answers": {ids[0]: "A"}}).status_code == 400

    # Long after the end, new answers no longer count, only the saved ones.
    shift(client, AssessmentSession, attempt["session_id"], started_at=ago(hours=2))
    assert client.post(f"{url}/save", headers=headers, json={"answers": {}}).status_code == 409
    result = client.post(f"{url}/submit", headers=headers, json={"answers": dict.fromkeys(ids, "A")}).get_json()
    assert result["unanswered"] == len(ids) - 2
    assert workflow(client, headers)["current"] == "coding"


def test_answers_sent_right_at_the_end_still_count(client):
    headers = auth_headers(register(client))
    start_exam(client, headers, save_resume(client, headers))
    attempt = client.post("/api/assessment/aptitude/start", headers=headers).get_json()
    shift(client, AssessmentSession, attempt["session_id"], started_at=ago(seconds=35 * 60 + 10))
    ids = [item["id"] for item in attempt["questions"]]
    result = client.post(f"/api/assessment/aptitude/{attempt['attempt_id']}/submit", headers=headers, json={"answers": dict.fromkeys(ids[:3], "A")})
    assert result.status_code == 200 and result.get_json()["unanswered"] == len(ids) - 3


def test_coding_timer_scores_what_was_saved(client, monkeypatch):
    headers = auth_headers(register(client))
    start_exam(client, headers, save_resume(client, headers))
    set_stage(client, ["resume_upload", "aptitude"], "coding")
    attempt = client.post("/api/assessment/coding/start", headers=headers, json={"language": "Java"}).get_json()
    url, first = f"/api/assessment/coding/{attempt['attempt_id']}", attempt["questions"][0]["id"]
    assert client.post(f"{url}/save", headers=headers, json={"source_codes": {first: "saved code"}}).status_code == 200
    again = client.post("/api/assessment/coding/start", headers=headers, json={"language": "Python 3"}).get_json()
    assert again["sources"] == {first: "saved code"} and again["language"] == "Java"
    shift(client, AssessmentSession, attempt["session_id"], started_at=ago(hours=3))
    assert client.post(f"{url}/run", headers=headers, json={"question_id": first, "source_code": "x"}).status_code == 409

    with client.application.app_context():
        outputs = {case["input"]: case["expected_output"] for item in db.session.get(CodingAttempt, attempt["attempt_id"]).questions
                   for case in item["visible_test_cases"] + item["hidden_test_cases"]}
    from test_app import Judge0Response
    ran = []
    configure_judge0(monkeypatch, lambda *args, **kwargs: ran.append(kwargs["json"]["source_code"]) or Judge0Response(stdout=outputs[kwargs["json"]["stdin"]]))
    result = client.post(f"{url}/submit", headers=headers, json={"source_codes": {first: "written too late"}}).get_json()
    assert set(ran) == {"saved code"} and len(ran) == 4  # empty answers are not sent to the runner
    assert result["score"] == 33 and result["questions_passed"] == 1


# --- live questions ----------------------------------------------------------

def test_contact_details_are_removed_before_the_ai_reads_a_resume():
    text = without_contact("\n".join(CV), "Jordan Lee")
    for secret in ("jordan", "Lee", "@", "98765", "github.com"):
        assert secret not in text
    assert "Falcon sales dashboard at Acme" in text and "2021 - 2024" in text and "40 people" in text


def fake_ai(monkeypatch, replies):
    """`replies` maps a word in the system prompt to the reply, or to a function of the user prompt."""
    gemini_env(monkeypatch)
    calls = []

    def fake(method, url, headers, json, timeout):
        system, prompt = (message["content"] for message in json["messages"])
        calls.append((system, prompt))
        for word, reply in replies.items():
            if word in system:
                return LlmReply(content=reply(prompt) if callable(reply) else reply)
        return LlmReply(503)

    monkeypatch.setattr("app.http_retry.requests.request", fake)
    monkeypatch.setattr("app.http_retry.time.sleep", lambda seconds: None)
    return calls


def written(count, start=0):
    return "```json\n" + json.dumps([
        {"topic": "SQL", "question": f"Falcon question {n}?", "correct": f"right {n}", "wrong": ["w1", "w2", "w3"], "why": "Because."}
        for n in range(start, start + count)] + [{"question": "broken"}]) + "\n```"


def check(prompt):
    """Agrees with every key except question 2's."""
    paper = json.loads(prompt[prompt.index("\n[") + 1:])
    right = lambda item: next(key for key, text in item["options"].items() if text.startswith("right"))  # noqa: E731
    wrong = lambda item: next(key for key, text in item["options"].items() if text == "w1")  # noqa: E731
    return json.dumps({str(item["n"]): wrong(item) if item["n"] == 2 else right(item) for item in paper})


def test_exam_questions_are_written_from_the_resume_and_checked(client, monkeypatch):
    headers = auth_headers(register(client))
    assert client.post("/api/assessment/prepare", headers=headers).status_code == 403
    start_exam(client, headers, save_resume(client, headers))
    calls = fake_ai(monkeypatch, {"write multiple-choice": written(6), "check multiple-choice": check})
    assert client.post("/api/assessment/prepare", headers=headers).get_json() == {"ready": True}
    assert client.post("/api/assessment/prepare", headers=headers).get_json() == {"ready": True}
    assert len(calls) == 2
    assert "Acme" in calls[0][1] and "jordan" not in calls[0][1].lower() and "Data Analyst" in calls[0][1]
    assert "Because." not in calls[1][1]
    questions = client.post("/api/assessment/aptitude/start", headers=headers).get_json()["questions"]
    assert len(questions) == 35 and not any("answer" in item or "explanation" in item for item in questions)
    # Question 1 (the second one) failed the check and is not used.
    assert [item["prompt"] for item in questions[30:]] == [f"Falcon question {n}?" for n in (0, 2, 3, 4, 5)]


def test_exam_falls_back_to_role_questions_without_the_ai(client):
    headers = auth_headers(register(client))
    start_exam(client, headers, save_resume(client, headers))
    assert client.post("/api/assessment/prepare", headers=headers).get_json() == {"ready": False}
    questions = client.post("/api/assessment/aptitude/start", headers=headers).get_json()["questions"]
    assert len({item["id"] for item in questions}) == 35
    assert {item["category"] for item in questions[30:]} == {"Your resume and role"}
    assert len({item["topic"] for item in questions[30:]}) == 5


def test_the_interviewer_knows_the_resume_the_rounds_and_every_answer(client, monkeypatch):
    headers = auth_headers(register(client))
    start_exam(client, headers, save_resume(client, headers))
    attempt = client.post("/api/assessment/aptitude/start", headers=headers).get_json()
    client.post(f"/api/assessment/aptitude/{attempt['attempt_id']}/submit", headers=headers, json={"answers": {}, "terminated": True})
    coding = client.post("/api/assessment/coding/start", headers=headers, json={}).get_json()
    sources = {item["id"]: f"solve_{index}()" for index, item in enumerate(coding["questions"])}
    client.post(f"/api/assessment/coding/{coding['attempt_id']}/submit", headers=headers, json={"source_codes": sources})
    calls = fake_ai(monkeypatch, {"live video call": "What did you decide on the Falcon dashboard?", "evaluator": EVALUATION})
    session = client.post("/api/interview/start", headers=headers, json={"mode": "text"}).get_json()
    assert session["question"] == "What did you decide on the Falcon dashboard?" and session["answer_seconds"] == 120
    client.post(f"/api/interview/{session['session_id']}/answer", headers=headers, json={"answer": "I chose weekly totals."})
    system, prompt = calls[-1]
    title = coding["questions"][0]["title"]
    for part in ("Falcon", '"correct": "0 of 35"', "missed_on_resume_topics", title, "solve_0()", "I chose weekly totals."):
        assert part in prompt
    assert "jordan" not in prompt.lower() and "98765" not in prompt

    # Without the AI the questions are still about this candidate.
    monkeypatch.setattr("app.http_retry.requests.request", lambda *args, **kwargs: LlmReply(503))
    asked = [client.post(f"/api/interview/{session['session_id']}/answer", headers=headers, json={"answer": "More."}).get_json()["question"] for _ in range(3)]
    assert title in asked[0] and "Excel" in asked[1]


# --- daily practice ----------------------------------------------------------

def play_daily(client, headers, resume_id, right=True, offset=0):
    session = client.post("/api/practice/daily", headers=headers, json={"resume_id": resume_id, "offset": offset}).get_json()
    with client.application.app_context():
        key = {item["id"]: item["answer"] for item in db.session.get(DailyPractice, session["id"]).questions}
    answers = key if right else {name: "A" if letter != "A" else "B" for name, letter in key.items()}
    quiz = client.post(f"/api/practice/daily/{session['id']}/quiz", headers=headers, json={"answers": answers}).get_json()
    done = client.post(f"/api/practice/daily/{session['id']}/answer", headers=headers, json={"answer": "I built a dashboard."}).get_json()
    return session, quiz, done


def test_daily_practice_from_quiz_to_feedback(client):
    headers = auth_headers(register(client))
    resume = save_resume(client, headers)
    session = client.post("/api/practice/daily", headers=headers, json={"resume_id": resume}).get_json()
    assert len(session["questions"]) == 8 and session["limit_seconds"] == 360 and "prompt" not in session
    assert not any("answer" in item for item in session["questions"])
    assert client.post("/api/practice/daily", headers=headers, json={"resume_id": resume}).get_json()["id"] == session["id"]
    url = f"/api/practice/daily/{session['id']}"
    assert client.post(f"{url}/answer", headers=headers, json={"answer": "Too early"}).status_code == 409
    assert client.post(f"{url}/quiz", headers=headers, json={"answers": {"x": "A"}}).status_code == 400
    quiz = client.post(f"{url}/quiz", headers=headers, json={"answers": {}}).get_json()
    assert quiz["score"] == 0 and quiz["prompt"] and quiz["review"][0]["explanation"]
    assert overview(client, headers)["streak"]["current"] == 0
    done = client.post(f"{url}/answer", headers=headers, json={"answer": "I like data."}).get_json()
    # No AI in tests: honest tips, and no made-up score.
    assert done["done"] and done["feedback"]["score"] is None and done["feedback"]["improvements"]
    assert client.post(f"{url}/answer", headers=headers, json={"answer": "Again"}).get_json()["answer"] == "I like data."
    streak = overview(client, headers)["streak"]
    assert (streak["current"], streak["best"], streak["today"], len(streak["calendar"])) == (1, 1, True, 35)


def test_daily_answer_is_scored_and_the_question_comes_from_the_resume(client, monkeypatch):
    headers = auth_headers(register(client))
    resume = save_resume(client, headers)
    calls = fake_ai(monkeypatch, {
        "write multiple-choice": written(5), "check multiple-choice": check, "Write one interview question": "Who used the Falcon dashboard, and why?",
        "interview coach": json.dumps({"score": 72.4, "summary": "Clear.", "strengths": ["Named Falcon"], "improvements": ["Add a number"], "example": "At Acme..."}),
    })
    session, quiz, done = play_daily(client, headers, resume)
    assert sum(bool(item["live"]) for item in session["questions"]) == 4 and quiz["score"] == 100
    assert quiz["prompt"] == "Who used the Falcon dashboard, and why?"
    assert (done["feedback"]["score"], done["feedback"]["strengths"]) == (72, ["Named Falcon"])
    assert all("jordan" not in prompt.lower() for _, prompt in calls)


def test_missed_questions_come_back_and_others_are_new(client):
    headers = auth_headers(register(client))
    resume = save_resume(client, headers)
    first, _, _ = play_daily(client, headers, resume, right=False)
    second, _, _ = play_daily(client, headers, resume)
    ids = lambda session: {item["id"] for item in session["questions"]}  # noqa: E731
    assert not ids(first) & ids(second)  # too soon to repeat
    three_days_ago = (datetime.now(timezone.utc) - timedelta(days=3)).date().isoformat()
    shift(client, DailyPractice, first["id"], day=three_days_ago)
    third, _, _ = play_daily(client, headers, resume)
    back = [item for item in third["questions"] if item["again"]]
    assert len(back) == 2 and {item["id"] for item in back} <= ids(first)
    fourth, _, _ = play_daily(client, headers, resume)
    assert not {item["id"] for item in back} & ids(fourth)  # answered correctly since


def test_streaks_follow_the_candidates_own_calendar(client):
    day = date(2026, 12, 24)
    back = lambda *days: {day - timedelta(days=n) for n in days}  # noqa: E731
    assert practice_streak(set(), day) == (0, 0)
    assert practice_streak(back(0, 1, 2), day) == (3, 3)
    assert practice_streak(back(1, 2), day) == (2, 2)  # today can still be done
    assert practice_streak(back(2, 3, 4, 7), day) == (0, 3)

    headers = auth_headers(register(client))
    session, _, _ = play_daily(client, headers, save_resume(client, headers), offset=840)
    now = datetime.now(timezone.utc)
    assert session["day"] == (now + timedelta(hours=14)).date().isoformat()
    # Practised on a date that is still tomorrow in UTC, then opened from there: never negative or lost.
    assert overview(client, headers, offset=840)["streak"]["current"] == 1


def test_a_daily_quiz_that_ran_out_is_replaced_and_days_are_capped(client):
    headers = auth_headers(register(client))
    resume = save_resume(client, headers)
    session = client.post("/api/practice/daily", headers=headers, json={"resume_id": resume}).get_json()
    shift(client, DailyPractice, session["id"], started_at=ago(hours=1))
    fresh = client.post("/api/practice/daily", headers=headers, json={"resume_id": resume}).get_json()
    assert fresh["seconds_left"] > 350
    for _ in range(8):
        play_daily(client, headers, resume)
    assert client.post("/api/practice/daily", headers=headers, json={"resume_id": resume}).status_code == 429


@pytest.mark.parametrize("role", ["Nurse", "Cloud Engineer"])
def test_any_role_can_practise_without_a_resume(client, role):
    headers = auth_headers(register(client))
    session = client.post("/api/practice/daily", headers=headers, json={"job_role": role}).get_json()
    assert len({item["id"] for item in session["questions"]}) == 8 and session["job_role"] == role
    assert client.post("/api/practice/daily", headers=headers, json={}).status_code == 400
