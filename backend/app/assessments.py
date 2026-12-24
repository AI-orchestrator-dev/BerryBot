import os
import random
import time

import requests
from flask import Blueprint, request
from flask_jwt_extended import get_jwt_identity, jwt_required
from sqlalchemy.exc import IntegrityError

from . import db
from .models import (
    AssessmentSession, AptitudeAttempt, CodingAttempt, CodingSubmission,
    LiveQuestions, ProctoringViolation, User,
)
from .aptitude_bank import build_round, question as aptitude_question
from .coding_bank import pick_problems
from .exams import EARLIER_EXAM, clock, exam_number, in_current_exam, past_grace, round_limit, scoped, time_is_up
from .http_retry import request_with_retry
from .live import RESUME_CATEGORY, RESUME_QUESTIONS, bank_quiz, exam_resume, write_quiz
from .proctor import ensure_exam_open
from .workflow import complete_user_stage, require_stage

assessments_bp = Blueprint("assessments", __name__)


def current_user():
    return db.session.get(User, int(get_jwt_identity()))


APTITUDE_BANK = [
    aptitude_question("q01", "Quantitative Aptitude", "Easy", "A product marked at Rs. 800 is sold at a 10% discount. What is its selling price?", ["Rs. 700", "Rs. 720", "Rs. 740", "Rs. 760"], "B", "A 10% discount is Rs. 80, so the selling price is Rs. 800 - Rs. 80 = Rs. 720."),
    aptitude_question("q02", "Quantitative Aptitude", "Easy", "A train travels 150 km in 2.5 hours. What is its average speed?", ["50 km/h", "55 km/h", "60 km/h", "65 km/h"], "C", "Average speed is distance divided by time: 150 / 2.5 = 60 km/h."),
    aptitude_question("q03", "Logical Reasoning", "Easy", "Find the next number: 3, 7, 11, 15, __.", ["17", "18", "19", "20"], "C", "The sequence increases by 4 each time, so the next number is 19."),
    aptitude_question("q04", "Logical Reasoning", "Easy", "In a code, CAT is written as DBU (each letter moves one place forward). How is DOG written?", ["EPH", "EOG", "FPH", "DPH"], "A", "Move each letter one place forward: D→E, O→P, G→H."),
    aptitude_question("q05", "Verbal Ability", "Easy", "Choose the grammatically correct sentence.", ["Each of the applicants have submitted a form.", "Each of the applicants has submitted a form.", "Each applicants has submitted a form.", "Each of applicants have submitted form."], "B", "'Each' is singular and takes the singular verb 'has'."),
    aptitude_question("q06", "Verbal Ability", "Easy", "Choose the word closest in meaning to 'concise'.", ["Brief", "Unclear", "Lengthy", "Informal"], "A", "Concise means brief and expressed in few words."),
    aptitude_question("q07", "Data Interpretation", "Easy", "A team closed 20, 25, and 30 tickets on Monday, Tuesday, and Wednesday. What was the average per day?", ["20", "25", "30", "75"], "B", "The average is (20 + 25 + 30) / 3 = 25 tickets."),
    aptitude_question("q08", "Data Interpretation", "Easy", "A store sold 40 notebooks in week 1 and 50 in week 2. What was the percentage increase?", ["10%", "20%", "25%", "50%"], "C", "The increase is 10 on a base of 40: (10/40) × 100 = 25%."),
    aptitude_question("q09", "Analytical Reasoning", "Easy", "Ravi is older than Mina. Mina is older than Dev. Who is the youngest?", ["Ravi", "Mina", "Dev", "Cannot be determined"], "C", "The order is Ravi > Mina > Dev, so Dev is youngest."),
    aptitude_question("q10", "Analytical Reasoning", "Easy", "Four people sit in a row. Ana is left of Ben; Ben is left of Cara; Dan is right of Cara. Who is third from the left?", ["Ana", "Ben", "Cara", "Dan"], "C", "The only order satisfying all clues is Ana, Ben, Cara, Dan."),

    aptitude_question("q11", "Quantitative Aptitude", "Medium", "A sum becomes Rs. 6,600 in 2 years at 10% simple interest per year. What was the principal?", ["Rs. 5,000", "Rs. 5,400", "Rs. 5,500", "Rs. 6,000"], "C", "At 10% simple interest for 2 years, amount = 1.2P. Therefore P = 6,600/1.2 = Rs. 5,500."),
    aptitude_question("q12", "Quantitative Aptitude", "Medium", "A can finish a task in 12 days and B in 18 days. How many days will they take working together?", ["6 days", "7.2 days", "8 days", "9 days"], "B", "Their combined daily rate is 1/12 + 1/18 = 5/36, so time is 36/5 = 7.2 days."),
    aptitude_question("q13", "Logical Reasoning", "Medium", "Find the next term: 2, 6, 12, 20, 30, __.", ["36", "40", "42", "44"], "C", "Terms are n(n+1): 1×2, 2×3, ...; next is 6×7 = 42."),
    aptitude_question("q14", "Logical Reasoning", "Medium", "If the 1st day of a month is Wednesday, what day is the 23rd?", ["Thursday", "Friday", "Saturday", "Sunday"], "A", "The 23rd is 22 days after the 1st. 22 mod 7 is 1, so it is Thursday."),
    aptitude_question("q15", "Verbal Ability", "Medium", "Choose the best correction: 'Neither the manager nor the employees was available.'", ["Neither the manager nor the employees were available.", "Neither the manager or the employees were available.", "Neither the manager nor the employees is available.", "No change"], "A", "With 'neither...nor', the verb agrees with the nearer subject; 'employees' is plural, so use 'were'."),
    aptitude_question("q16", "Verbal Ability", "Medium", "Choose the best connector: 'The proposal was well researched; __, it lacked a clear budget.'", ["therefore", "however", "similarly", "because"], "B", "'However' introduces a contrast between research quality and the missing budget."),
    aptitude_question("q17", "Data Interpretation", "Medium", "Quarterly sales were 120, 150, 135, and 195 units. What was the percentage increase from Q1 to Q4?", ["50%", "55%", "60%", "62.5%"], "D", "Increase is 75 units; 75/120 × 100 = 62.5%."),
    aptitude_question("q18", "Data Interpretation", "Medium", "A department has 40 employees: 18 in engineering, 12 in sales, and the rest in support. What percentage are in support?", ["20%", "25%", "30%", "35%"], "B", "Support has 40 - 18 - 12 = 10 employees; 10/40 = 25%."),
    aptitude_question("q19", "Analytical Reasoning", "Medium", "Five candidates P, Q, R, S, T are ranked. P is above Q; R is below Q; S is above P; T is below R. Who ranks highest?", ["P", "Q", "R", "S"], "D", "The clues establish S > P > Q > R > T."),
    aptitude_question("q20", "Analytical Reasoning", "Medium", "A project has tasks A, B, C. A must finish before B; C must finish after B. Which task must be last?", ["A", "B", "C", "Either A or C"], "C", "The dependency chain is A before B before C, so C must be last."),

    aptitude_question("q21", "Quantitative Aptitude", "Hard", "A 180 m train crosses a pole in 9 seconds. How long will it take to cross a 220 m platform at the same speed?", ["18 s", "20 s", "22 s", "24 s"], "B", "Speed is 180/9 = 20 m/s. Total distance is 180 + 220 = 400 m, requiring 400/20 = 20 seconds."),
    aptitude_question("q22", "Quantitative Aptitude", "Hard", "A 30 L solution is 40% acid. How much pure acid must be added to make it 50% acid?", ["4 L", "5 L", "6 L", "7.5 L"], "C", "Initial acid is 12 L. Solve (12+x)/(30+x)=0.5, giving x=6 L."),
    aptitude_question("q23", "Logical Reasoning", "Hard", "Find the next number: 5, 11, 23, 47, __.", ["89", "93", "95", "97"], "C", "Each term is multiplied by 2 then 1 is added: 47×2+1=95."),
    aptitude_question("q24", "Logical Reasoning", "Hard", "If A#B means A is the mother of B, A@B means A is the brother of B, and A$B means A is the father of B, which expression means P is the maternal uncle of Q?", ["P@R#Q", "P#R@Q", "P$R#Q", "P@Q$R"], "A", "P is brother of R, and R is mother of Q; therefore P is Q's maternal uncle."),
    aptitude_question("q25", "Verbal Ability", "Hard", "Choose the best completion: 'Had the team tested the patch earlier, the outage __.'", ["will be avoided", "would have been avoided", "would avoid", "had avoided"], "B", "This is a past unreal conditional: 'Had...tested', 'would have been avoided'."),
    aptitude_question("q26", "Verbal Ability", "Hard", "Choose the sentence with correct parallel structure.", ["The role requires analyzing data, to write reports, and presenting findings.", "The role requires analysis of data, writing reports, and to present findings.", "The role requires analyzing data, writing reports, and presenting findings.", "The role requires to analyze data, writing reports, and presentations."], "C", "All three items use parallel gerund forms: analyzing, writing, presenting."),
    aptitude_question("q27", "Data Interpretation", "Hard", "A company has 800 applicants. 35% pass screening; of those, 40% pass interviews. How many pass interviews?", ["98", "108", "112", "120"], "C", "Screening passers = 800×0.35=280. Interview passers = 280×0.40=112."),
    aptitude_question("q28", "Data Interpretation", "Hard", "A chart shows revenue (Rs. lakh): A=48, B=60, C=72, D=90. By what percentage does D exceed the average of A, B, and C?", ["40%", "45%", "50%", "55%"], "C", "Average of A, B, C is 60. D exceeds it by 30, which is 30/60=50%."),
    aptitude_question("q29", "Analytical Reasoning", "Hard", "Four interviews W, X, Y, Z occur Monday to Thursday, one per day. X is before Z; W is immediately after Y; Z is Thursday. Which schedule is possible?", ["W, Y, X, Z", "X, Y, W, Z", "Y, W, Z, X", "Z, X, Y, W"], "B", "X, Y, W, Z satisfies X before Z, W immediately after Y, and Z on Thursday."),
    aptitude_question("q30", "Analytical Reasoning", "Hard", "A team of 3 is selected from A, B, C, D. A and C must be selected, and B cannot be selected. Which team is valid?", ["A, B, C", "A, C, D", "B, C, D", "A, B, D"], "B", "A and C are required while B is excluded, so the team must be A, C, D."),
]

def public_aptitude_questions(questions):
    return [
        {key: value for key, value in question.items() if key not in ("answer", "explanation")}
        for question in questions
    ]


def clean_violations(violations):
    """Accept only a bounded list of small objects describing proctoring events."""
    if not isinstance(violations, list):
        return None
    cleaned = []
    for violation in violations[:500]:
        if not isinstance(violation, dict):
            return None
        cleaned.append({
            "type": str(violation.get("type", "unknown"))[:50],
            "severity": str(violation.get("severity", "warning"))[:20],
            "timestamp": str(violation.get("timestamp", ""))[:40],
        })
    return cleaned


def resume_questions(user_id, seen):
    """Written live for this exam where the AI managed it, topped up from the bank."""
    prepared = LiveQuestions.query.filter_by(user_id=user_id, exam_number=exam_number(user_id)).first()
    live = list(prepared.questions) if prepared else []
    role, skills, _missing, _text = exam_resume(user_id)
    rng = random.SystemRandom()
    return live[:RESUME_QUESTIONS] + bank_quiz(rng, role, skills, RESUME_QUESTIONS - len(live), seen, RESUME_CATEGORY)


@assessments_bp.post("/prepare")
@jwt_required()
def prepare():
    """Write this exam's resume questions while the candidate reads their resume result."""
    user = current_user()
    require_stage(user, "aptitude", "Complete the resume stage first.")
    number = exam_number(user.id)
    if LiveQuestions.query.filter_by(user_id=user.id, exam_number=number).first():
        return {"ready": True}
    if scoped(AptitudeAttempt, user.id).first():
        return {"ready": False}
    role, _skills, _missing, text = exam_resume(user.id)
    avoid = [
        question["prompt"]
        for row in LiveQuestions.query.filter_by(user_id=user.id).order_by(LiveQuestions.id) for question in row.questions
    ]
    db.session.rollback()  # no open transaction while the AI writes
    questions = write_quiz(role or "this role", text, RESUME_QUESTIONS, "Medium", avoid)
    if questions:
        db.session.add(LiveQuestions(user_id=user.id, exam_number=number, questions=questions))
        try:
            db.session.commit()
        except IntegrityError:  # a second tab was faster
            db.session.rollback()
    return {"ready": bool(questions)}


@assessments_bp.post("/aptitude/start")
@jwt_required()
def start_aptitude():
    user = current_user()
    require_stage(user, "aptitude", "Complete the resume stage before Aptitude.")
    # One attempt per candidate: a page reload resumes the open attempt instead of
    # creating a fresh one.
    open_attempt = (
        scoped(AptitudeAttempt, user.id).filter_by(completed_at=None)
        .order_by(AptitudeAttempt.id.desc())
        .first()
    )
    if open_attempt:
        return {
            "attempt_id": open_attempt.id,
            "session_id": open_attempt.session_id,
            "questions": public_aptitude_questions(open_attempt.questions),
            "answers": open_attempt.answers or {},
            **clock(db.session.get(AssessmentSession, open_attempt.session_id)),
        }
    session = AssessmentSession(user_id=user.id, module="aptitude", metadata_json={"limit_seconds": round_limit(user.id, "aptitude")})
    db.session.add(session)
    db.session.flush()
    seen = {
        question["id"]: attempt.id
        for attempt in AptitudeAttempt.query.filter_by(user_id=user.id).order_by(AptitudeAttempt.id)
        for question in attempt.questions
    }
    questions = build_round(APTITUDE_BANK, seen) + resume_questions(user.id, seen)
    attempt = AptitudeAttempt(user_id=user.id, session_id=session.id, questions=questions, answers={})
    db.session.add(attempt)
    db.session.commit()
    return {"attempt_id": attempt.id, "session_id": session.id, "questions": public_aptitude_questions(questions), "answers": {}, **clock(session)}


def open_round(model, attempt_id):
    """Return (attempt, session, None), or (None, None, error reply)."""
    attempt = db.session.get(model, attempt_id)
    if not attempt or attempt.user_id != int(get_jwt_identity()):
        name = "Aptitude" if model is AptitudeAttempt else "Coding"
        return None, None, ({"error": f"{name} attempt not found."}, 404)
    if not in_current_exam(attempt):
        return None, None, ({"error": EARLIER_EXAM}, 409)
    ensure_exam_open(attempt.user_id)
    if attempt.completed_at:
        message = "This attempt is already submitted." if model is AptitudeAttempt else "This coding round is already submitted."
        return None, None, ({"error": message}, 409)
    return attempt, db.session.get(AssessmentSession, attempt.session_id), None


@assessments_bp.post("/aptitude/<int:attempt_id>/save")
@jwt_required()
def save_aptitude(attempt_id):
    """Keep the answers so far, so a reload or a lost connection loses nothing."""
    attempt, session, problem = open_round(AptitudeAttempt, attempt_id)
    if problem:
        return problem
    if past_grace(session):
        return {"error": "The time for this round is over."}, 409
    answers = (request.get_json(silent=True) or {}).get("answers")
    keys = {question["id"] for question in attempt.questions}
    if not isinstance(answers, dict) or not set(answers) <= keys or not all(choice in ("A", "B", "C", "D") for choice in answers.values()):
        return {"error": "These answers could not be saved."}, 400
    attempt.answers = answers
    db.session.commit()
    return clock(session)


@assessments_bp.post("/aptitude/<int:attempt_id>/submit")
@jwt_required()
def submit_aptitude(attempt_id):
    attempt, session, problem = open_round(AptitudeAttempt, attempt_id)
    if problem:
        return problem
    data = request.get_json(silent=True) or {}
    if not isinstance(data, dict):
        return {"error": "Submission details must be an object."}, 400
    # Long after the end only what was saved in time counts.
    answers = (attempt.answers or {}) if past_grace(session) else data.get("answers") or {}
    violations = clean_violations(data.get("violations") or [])
    if violations is None:
        return {"error": "Proctoring events must be a list of objects."}, 400
    question_ids = {question["id"] for question in attempt.questions}
    terminated = data.get("terminated") is True
    if not isinstance(answers, dict) or not set(answers).issubset(question_ids):
        return {"error": "One or more submitted question IDs are invalid."}, 400
    if not terminated and not time_is_up(session) and set(answers) != question_ids:
        return {"error": "Answer every aptitude question before submitting."}, 400
    valid_choices = {option["key"] for question in attempt.questions for option in question["options"]}
    if any(choice not in valid_choices for choice in answers.values()):
        return {"error": "One or more selected answers are invalid."}, 400
    correct = sum(answers.get(q["id"]) == q["answer"] for q in attempt.questions)
    unanswered = len(attempt.questions) - len(answers)
    incorrect = len(answers) - correct
    score = round(correct / len(attempt.questions) * 100)
    category_totals = {}
    for question in attempt.questions:
        category = question["category"]
        result = category_totals.setdefault(category, {"correct": 0, "total": 0})
        result["total"] += 1
        result["correct"] += answers.get(question["id"]) == question["answer"]
    weak_areas = [
        {"category": category, "accuracy": round(values["correct"] / values["total"] * 100)}
        for category, values in category_totals.items()
        if values["correct"] / values["total"] < 0.6
    ]
    review = [
        {
            "id": question["id"],
            "category": question["category"],
            "difficulty": question["difficulty"],
            "prompt": question["prompt"],
            "selected_answer": answers.get(question["id"]),
            "options": question["options"],
            "correct_answer": question["answer"],
            "correct": answers.get(question["id"]) == question["answer"],
            "explanation": question["explanation"],
        }
        for question in attempt.questions
    ]
    attempt.answers = answers
    attempt.score = score
    attempt.completed_at = db.func.now()
    for violation in violations:
        db.session.add(ProctoringViolation(
            session_id=attempt.session_id,
            violation_type=violation.get("type", "unknown"),
            severity=violation.get("severity", "warning"),
            details=violation,
        ))
    session.status = "terminated" if terminated else "completed"
    session.completed_at = db.func.now()
    # A terminated attempt is final too. Otherwise a candidate could end an attempt
    # early, read the answer key from the review below, and retake the round.
    complete_user_stage(current_user(), "aptitude")
    db.session.commit()
    recommendations = [
        f"Practice timed {area['category'].lower()} exercises; current accuracy is {area['accuracy']}%."
        for area in weak_areas
    ]
    if not recommendations:
        recommendations.append("Maintain your balanced performance with timed mixed-topic placement tests.")
    return {
        "score": score,
        "correct": correct,
        "incorrect": incorrect,
        "unanswered": unanswered,
        "accuracy": score,
        "weak_areas": weak_areas,
        "recommendations": recommendations,
        "review": review,
        "violations": len(violations),
    }


def public_coding_questions(questions):
    return [
        {key: value for key, value in question.items() if key != "hidden_test_cases"}
        for question in questions
    ]


@assessments_bp.post("/coding/start")
@jwt_required()
def start_coding():
    user = current_user()
    require_stage(user, "coding", "Complete Aptitude before Coding.")
    data = request.get_json(silent=True) or {}
    language = (data.get("language") or "Python 3").strip() if isinstance(data, dict) else ""
    if language not in JUDGE0_LANGUAGES:
        return {"error": "Choose a supported programming language."}, 400
    open_attempt = (
        scoped(CodingAttempt, user.id).filter_by(completed_at=None)
        .order_by(CodingAttempt.id.desc())
        .first()
    )
    if open_attempt:
        open_session = db.session.get(AssessmentSession, open_attempt.session_id)
        if not saved_sources(open_session):  # code already written keeps its language
            open_attempt.language = language
        db.session.commit()
        return {
            "attempt_id": open_attempt.id,
            "session_id": open_attempt.session_id,
            "questions": public_coding_questions(open_attempt.questions),
            "runner_available": judge0_ready(),
            "sources": saved_sources(open_session),
            "language": open_attempt.language,
            **clock(open_session),
        }
    session = AssessmentSession(user_id=user.id, module="coding", metadata_json={"limit_seconds": round_limit(user.id, "coding")})
    db.session.add(session)
    db.session.flush()
    seen = {
        question["id"]: attempt.id
        for attempt in CodingAttempt.query.filter_by(user_id=user.id).order_by(CodingAttempt.id)
        for question in attempt.questions
    }
    questions = pick_problems(random.SystemRandom(), seen)
    attempt = CodingAttempt(
        user_id=user.id,
        session_id=session.id,
        language=language,
        questions=questions,
    )
    db.session.add(attempt)
    db.session.commit()
    return {
        "attempt_id": attempt.id,
        "session_id": session.id,
        "questions": public_coding_questions(questions),
        "runner_available": judge0_ready(),
        "sources": {},
        "language": language,
        **clock(session),
    }


def saved_sources(session):
    return (session.metadata_json or {}).get("sources") or {} if session else {}


@assessments_bp.post("/coding/<int:attempt_id>/save")
@jwt_required()
def save_coding(attempt_id):
    attempt, session, problem = open_round(CodingAttempt, attempt_id)
    if problem:
        return problem
    if past_grace(session):
        return {"error": "The time for this round is over."}, 409
    sources = (request.get_json(silent=True) or {}).get("source_codes")
    keys = {question["id"] for question in attempt.questions}
    if not isinstance(sources, dict) or not set(sources) <= keys or not all(isinstance(code, str) and len(code) <= 100_000 for code in sources.values()):
        return {"error": "This code could not be saved."}, 400
    session.metadata_json = {**(session.metadata_json or {}), "sources": sources}
    db.session.commit()
    return clock(session)


JUDGE0_LANGUAGES = {
    "C": 50, "C++": 54, "Java": 62, "JavaScript": 63,
    "Python 3": 71, "SQL": 82,
}


class Judge0Error(Exception):
    def __init__(self, message, status_code=502):
        super().__init__(message)
        self.status_code = status_code


def judge0_configuration():
    configuration = {
        "api_url": os.getenv("JUDGE0_API_URL", "").strip().rstrip("/"),
        "api_key": os.getenv("JUDGE0_API_KEY", "").strip(),
        "host": os.getenv("JUDGE0_HOST", "").strip(),
    }
    if not all(configuration.values()):
        raise Judge0Error(
            "Judge0 is not configured. Set JUDGE0_API_URL, JUDGE0_API_KEY, and JUDGE0_HOST.",
            503,
        )
    return configuration


def judge0_ready():
    try:
        judge0_configuration()
    except Judge0Error:
        return False
    return True


RUNNER_MISSING = "The code runner is not set up on this site yet, so code cannot be run here."


def judge0_request(method, url, headers, **kwargs):
    try:
        response = request_with_retry(method, url, headers=headers, timeout=15, max_wait=6, budget=40, **kwargs)
    except requests.Timeout as error:
        raise Judge0Error("Judge0 did not respond in time.", 504) from error
    except requests.RequestException as error:
        raise Judge0Error("Unable to reach the Judge0 service.", 502) from error

    if not response.ok:
        if response.status_code in (401, 403):
            message = "Judge0 authentication failed. Check JUDGE0_API_KEY and JUDGE0_HOST."
        elif response.status_code == 429:
            message = "The code runner is busy right now. Wait a minute and try again."
        else:
            message = f"Judge0 returned an HTTP {response.status_code} error."
        raise Judge0Error(message, 503 if response.status_code == 429 else 502)
    try:
        result = response.json()
    except (requests.exceptions.JSONDecodeError, ValueError) as error:
        raise Judge0Error("Judge0 returned an invalid response.", 502) from error
    if not isinstance(result, (dict, list)):
        raise Judge0Error("Judge0 returned an invalid response.", 502)
    return result


JUDGE0_BATCH_LIMIT = 20
JUDGE0_PENDING = (1, 2)  # In Queue, Processing


def judge0_headers(configuration):
    return {
        "X-RapidAPI-Key": configuration["api_key"],
        "X-RapidAPI-Host": configuration["host"],
        "Content-Type": "application/json",
    }


def execute_judge0_batch(source_code, language_id, stdins, configuration):
    """Run one program against several inputs with as few Judge0 requests as possible.

    Uses Judge0's batch endpoint: one request to submit every input, then polling
    with growing gaps, instead of one request per test case.
    """
    headers = judge0_headers(configuration)
    base_url = configuration["api_url"]
    results = []
    for start in range(0, len(stdins), JUDGE0_BATCH_LIMIT):
        chunk = stdins[start:start + JUDGE0_BATCH_LIMIT]
        created = judge0_request(
            "POST",
            f"{base_url}/submissions/batch",
            headers,
            params={"base64_encoded": "false"},
            json={"submissions": [
                {"source_code": source_code, "language_id": language_id, "stdin": stdin} for stdin in chunk
            ]},
        )
        if not isinstance(created, list) or len(created) != len(chunk) or not all(
            isinstance(item, dict) and item.get("token") for item in created
        ):
            raise Judge0Error("Judge0 did not accept the submissions.")
        tokens = [item["token"] for item in created]
        deadline = time.monotonic() + 30
        delay = 1.0
        while True:
            time.sleep(delay)
            polled = judge0_request(
                "GET",
                f"{base_url}/submissions/batch",
                headers,
                params={
                    "tokens": ",".join(tokens),
                    "base64_encoded": "false",
                    "fields": "token,status,stdout,stderr,compile_output,message,time,memory",
                },
            )
            submissions = polled.get("submissions") if isinstance(polled, dict) else None
            if not isinstance(submissions, list) or len(submissions) != len(tokens):
                raise Judge0Error("Judge0 returned an invalid response.", 502)
            pending = [
                item for item in submissions
                if not isinstance(item, dict) or (item.get("status") or {}).get("id") in JUDGE0_PENDING
            ]
            if not pending:
                results.extend(submissions)
                break
            if time.monotonic() + delay > deadline:
                raise Judge0Error("Judge0 execution timed out while waiting for a result.", 504)
            delay = min(delay * 1.5, 4.0)
    return results


def execute_judge0(source_code, stdin, language_id, configuration):
    return execute_judge0_batch(source_code, language_id, [stdin], configuration)[0]


def normalized_output(value):
    return (value or "").strip()


def grade_result(result, test_case):
    status = result.get("status") or {}
    status_description = status.get("description", "Unknown") if isinstance(status, dict) else "Unknown"
    actual_output = result.get("stdout") or ""
    passed = (
        status_description == "Accepted"
        and normalized_output(actual_output) == normalized_output(test_case["expected_output"])
    )
    if status_description == "Accepted" and not passed:
        status_description = "Wrong Answer"
    return {
        "id": test_case["id"],
        "status": status_description,
        "passed": passed,
        "input": test_case["input"],
        "actual_output": actual_output,
        "expected_output": test_case["expected_output"],
        "time": result.get("time"),
        "memory": result.get("memory"),
        "stderr": result.get("stderr") or "",
        "compile_output": result.get("compile_output") or "",
        "message": result.get("message") or "",
    }


def execute_test_cases(source_code, language_id, test_cases, configuration):
    if not test_cases:
        return []
    results = execute_judge0_batch(source_code, language_id, [case["input"] for case in test_cases], configuration)
    return [grade_result(result, case) for result, case in zip(results, test_cases)]


def execute_test_case(source_code, language_id, test_case, configuration):
    return execute_test_cases(source_code, language_id, [test_case], configuration)[0]


@assessments_bp.post("/coding/<int:attempt_id>/run")
@jwt_required()
def run_code(attempt_id):
    attempt, session, problem = open_round(CodingAttempt, attempt_id)
    if problem:
        return problem
    if past_grace(session):
        return {"error": "The time for this round is over."}, 409
    data = request.get_json(silent=True) or {}
    if not isinstance(data, dict):
        return {"error": "Execution details must be an object."}, 400
    source_code = data.get("source_code")
    if not isinstance(source_code, str) or not source_code.strip():
        return {"error": "Enter source code before running it."}, 400
    if len(source_code) > 100_000:
        return {"error": "Source code must be 100,000 characters or fewer."}, 400
    language_id = JUDGE0_LANGUAGES.get(attempt.language)
    if not language_id:
        return {"error": "This programming language is not supported."}, 400
    question_id = data.get("question_id")
    question = next((item for item in attempt.questions if item["id"] == question_id), None)
    if not question:
        return {"error": "Coding question not found in this attempt."}, 400
    if not judge0_ready():
        return {"error": RUNNER_MISSING + " You can still submit your answers."}, 503
    try:
        configuration = judge0_configuration()
        test_results = execute_test_cases(
            source_code, language_id, question.get("visible_test_cases", []), configuration
        )
    except Judge0Error as error:
        return {"error": str(error)}, error.status_code
    if not test_results:
        return {"error": "No visible test cases are configured for this question."}, 500
    descriptions = {item["status"] for item in test_results}
    overall_status = "Accepted" if all(item["passed"] for item in test_results) else next(
        (description for description in descriptions if description != "Accepted"),
        "Wrong Answer",
    )
    result = {
        "status": {"description": overall_status},
        "test_results": test_results,
        "passed": sum(item["passed"] for item in test_results),
        "total": len(test_results),
    }
    submission = CodingSubmission(
        attempt_id=attempt.id,
        question_id=question_id,
        source_code=source_code,
        judge0_token=None,
        result=result,
    )
    db.session.add(submission)
    db.session.commit()
    return {"submission_id": submission.id, "result": result}


def finish_unscored_coding(attempt, source_codes):
    """Without a code runner the answers are saved but not graded. The score stays
    empty, so later reports leave coding out instead of counting it as zero."""
    results = [
        {"question_id": question["id"], "title": question["title"], "status": "not_scored",
         "passed": 0, "total": 0, "test_results": []}
        for question in attempt.questions
    ]
    attempt.submissions = results
    attempt.score = None
    attempt.completed_at = db.func.now()
    for result in results:
        db.session.add(CodingSubmission(
            attempt_id=attempt.id,
            question_id=result["question_id"],
            source_code=source_codes[result["question_id"]],
            result=result,
        ))
    session = db.session.get(AssessmentSession, attempt.session_id)
    session.status = "completed"
    session.completed_at = db.func.now()
    complete_user_stage(current_user(), "coding")
    db.session.commit()
    return {
        "score": None,
        "scored": False,
        "message": RUNNER_MISSING + " Your answers were saved and this round is left out of your final score.",
        "passed_tests": 0,
        "total_tests": 0,
        "questions_passed": 0,
        "questions": len(attempt.questions),
        "results": results,
    }


@assessments_bp.post("/coding/<int:attempt_id>/submit")
@jwt_required()
def submit_coding(attempt_id):
    attempt, session, problem = open_round(CodingAttempt, attempt_id)
    if problem:
        return problem
    data = request.get_json(silent=True) or {}
    if not isinstance(data, dict):
        return {"error": "Submission details must be an object."}, 400
    question_ids = {question["id"] for question in attempt.questions}
    source_codes = data.get("source_codes")
    if past_grace(session):
        source_codes = saved_sources(session)
    over = time_is_up(session)
    if over and isinstance(source_codes, dict):
        source_codes = {**dict.fromkeys(question_ids, ""), **source_codes}
    if not isinstance(source_codes, dict) or set(source_codes) != question_ids:
        return {"error": "Provide source code for every coding question before submitting."}, 400
    if any(not isinstance(source, str) or not (over or source.strip()) for source in source_codes.values()):
        return {"error": "Every coding question must have source code before submitting."}, 400
    if any(len(source) > 100_000 for source in source_codes.values()):
        return {"error": "Source code must be 100,000 characters or fewer per question."}, 400
    language_id = JUDGE0_LANGUAGES.get(attempt.language)
    if not language_id:
        return {"error": "This programming language is not supported."}, 400
    if not judge0_ready():
        return finish_unscored_coding(attempt, source_codes)
    try:
        configuration = judge0_configuration()
        results = []
        for question in attempt.questions:
            visible = question.get("visible_test_cases", [])
            hidden = question.get("hidden_test_cases", [])
            source = source_codes[question["id"]]
            graded = (
                execute_test_cases(source, language_id, visible + hidden, configuration) if source.strip()
                else [grade_result({"status": {"description": "No answer"}}, case) for case in visible + hidden]
            )
            test_results = graded[:len(visible)] + [{**item, "hidden": True} for item in graded[len(visible):]]
            results.append({
                "question_id": question["id"],
                "title": question["title"],
                "status": "passed" if all(item["passed"] for item in test_results) else "failed",
                "passed": sum(item["passed"] for item in test_results),
                "total": len(test_results),
                "test_results": test_results,
            })
    except Judge0Error as error:
        return {"error": str(error)}, error.status_code
    passed = sum(result["passed"] for result in results)
    total = sum(result["total"] for result in results)
    score = round(passed / total * 100) if total else 0
    attempt.submissions = results
    attempt.score = score
    attempt.completed_at = db.func.now()
    for result in results:
        db.session.add(CodingSubmission(
            attempt_id=attempt.id,
            question_id=result["question_id"],
            source_code=source_codes[result["question_id"]],
            result=result,
        ))
    session.status = "completed"
    session.completed_at = db.func.now()
    complete_user_stage(current_user(), "coding")
    db.session.commit()
    # Hidden test inputs, expected outputs and program output stay on the server so
    # they cannot be collected and shared with later candidates.
    hidden_fields = ("input", "expected_output", "actual_output", "stderr")
    public_results = [
        {
            **result,
            "test_results": [
                {key: ("" if item.get("hidden") and key in hidden_fields else value) for key, value in item.items()}
                for item in result["test_results"]
            ],
        }
        for result in results
    ]
    return {
        "score": score,
        "scored": True,
        "passed_tests": passed,
        "total_tests": total,
        "questions_passed": sum(result["status"] == "passed" for result in results),
        "questions": len(attempt.questions),
        "results": public_results,
    }
