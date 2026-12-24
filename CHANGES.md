# VERITY changes

## Daily practice, timers and live questions (24 Dec 2026)

- **One account, many exams.** Resumes are saved per role (up to 12) and used again. Each exam keeps its own results, report and PDF. Leaving the tab three times ends that exam only.
- **Daily practice.** Eight questions in six minutes, then one interview question with 30 seconds to think and two minutes to answer, with feedback and a better version of the answer. Missed questions come back, weak topics come up more often, and the level follows recent scores.
- **Dashboard and progress.** Streak and calendar, a daily calendar reminder, score charts, topics from weakest to strongest, and every past exam.
- **Timers** on aptitude, coding and each interview answer, with an extra-time option. Work is saved on the way and sent when time is up.
- **Live questions.** The AI writes questions from the resume, checks its own answer key with a second request, and the interviewer builds on the resume, the earlier rounds and the answers so far. Contact details are removed before the resume text goes to the AI.
- **Bigger question sets.** Aptitude questions with new numbers each time, about 140 role questions, and 12 coding problems.
- **Fixed:** one hidden test of Two Sum had two right answers.
- New tables: `practice_exams`, `saved_resumes`, `daily_practices`, `live_questions` (created on start, nothing existing is changed).

## Supervised exam and voice interview (22 Dec 2026)

- **Full screen from the moment the resume is submitted** until the interview is over. Leaving full screen covers the questions until the candidate goes back.
- **Leaving the exam three times ends it.** Another tab, window or app counts once per trip. The first two show a warning; the third ends the exam on the page at once and closes it on the server, so a reload or a new browser does not reopen it. Trips the server has not heard about yet are kept in the browser and sent again until it has, each counted once.
- **Other people in the camera.** A second detector goes over the picture in overlapping squares, so it also finds small faces behind the candidate. Each extra face gets a red frame in the preview and a warning on the page, a round cannot start until the candidate is alone, and the report says how often and for how long.
- **The site refuses a server without exam rules.** The 3D site was still wired to the old API, which ignored every tab switch; `/api/workflow` without an `exam` part now shows an error instead of an unsupervised exam.
- **Eye tracking in aptitude, coding and interview.** MediaPipe Face Landmarker runs in the browser. The picture never leaves the device; the server only gets seconds per state (on screen, away, no face, extra face). It never changes a score.
- **Voice interview.** Ava or Noah asks HR questions out loud and reacts to the last answer. The microphone opens by itself, the words appear on screen, and the answer is sent after a few seconds of silence. Typing is the fallback when the browser has no speech recognition.
- **Evaluation of the spoken answers:** three scores, a verdict, and a score with feedback for each answer, using measured pace, filler words and pauses.
- **An answer counts once,** even if a slow computer or a lost connection sends it twice.
- **Behaviour report and PDF** now show what was measured during the exam.
- **New 3D room.** An office modelled for this project: oak floor, walnut desk, slatted wall, plant and a photographed city outside. Its light is ray traced in Blender and stored in light maps, so it looks real and still runs on a laptop. The camera walks in at an easy pace, takes its seat, and the background falls out of focus.
- **Up to 4K.** The 3D view starts at the screen's own resolution, moves up to 4K on fast computers and down on slow ones.
- **Ava and Noah** have finer skin and fabric detail, glossy eyes and softer light on the skin.
- **Natural hands.** Ava and Noah fold their hands on the desk, fingers bend the right way, and both hands gesture while they talk. The camera keeps them above the captions.
- **The interviewer greets once.** It accepts "I don't know", moves on, and never asks for a typed answer.
- New tables: `exam_guards`, `interview_evaluations` (created on start, nothing existing is changed).

## Launch pass (20 Dec 2026)

Found by clicking through every stage in a real (headless Chromium) browser, with an invented candidate and resume.

- **Fixed: "Continue to Aptitude" sent candidates back to an empty resume page.** React Router reused the stage guard between pages, so it kept the old stage. It is now keyed by stage. The same bug hit every "Continue" button.
- **Fixed: the progress sidebar stayed on the old stage** after finishing a stage (and at 88% on the final report). It now refreshes after every saved step.
- **New landing page** at `/` for visitors who are not signed in: what VERITY does, the 8 steps, an example report, and a "Start your free assessment" button that opens sign-up. It also wakes the free server while the visitor reads.
- **Slow-server notice** on loading screens after 5 seconds (free Render servers take up to a minute to wake).
- **Final dashboard:** plain labels with units and bars ("Resume (ATS) 96/100", not "resume ats 96"), fixed order, strong skills, skills to build, focus areas, and a note on how the overall score is worked out.
- **PDF report rebuilt:** candidate name, role, date, score bars, skills, focus areas and learning plan, instead of raw `resume_ats: 96` lines. New test checks it.
- **Readable names everywhere:** sidebar ("AI Interview", "Gap Analysis", "Final Report"), skills ("SQL", "Power BI"), coding headings.
- **Empty states:** "Skills to improve" and "Matching skills" say something when empty.
- **Coding:** the camera bar no longer shows "Reconnect camera" after the round is submitted.
- **Mobile:** step counter and progress bar at the top (the sidebar is hidden on phones); "Sign out" no longer wraps; score tiles fit two per row.
- **Wording:** "Rejection Reason Analysis" is now "Gap Analysis" to match the sidebar.

Tests: 34 pass (was 33). Full browser run passes all 8 stages, PDF download and returning sign-in.

## Fixes (19 December 2026)

Fixes from the VERITY audit report. Backend tests: 20 of 20 pass (8 existing, 12 new). The frontend builds with no errors.

## Before you run it

- **`JWT_SECRET_KEY` is now required.** The backend refuses to start without a random value of at least 32 characters. Generate one with `python -c "import secrets; print(secrets.token_urlsafe(48))"` and put it in `backend/.env`.
- **`run.py` now listens on 127.0.0.1 with debug off.** Set `FLASK_DEBUG=1` in `backend/.env` only on your own machine.
- **CORS is limited** to `http://localhost:5173` and `http://127.0.0.1:5173`. Set `CORS_ORIGINS` for any other frontend address.
- **`backend/instance/` is not in this zip.** It held a local database and two people's resumes. Keep it out of every zip and repository you share.

## Security fixes

1. Removed the default JWT secret (`development-only-change-me`); tokens could be forged with it. (`app/__init__.py`)
2. Debug mode and network-wide listening are off by default. (`run.py`)
3. Removed `POST /api/workflow/complete/<stage>`, which let candidates mark any stage done. Only the server completes a stage now, after a real result. (`app/workflow.py`)
4. Aptitude: one attempt per candidate. Reloading resumes the open attempt, and a `terminated` submit is final, so the answer key in the review can no longer be used for a retake. (`app/assessments.py`)
5. Every stage endpoint now checks the stage order: GitHub verify, aptitude, coding, interview start, behaviour, rejection, roadmap and final. Locked stages return 403 instead of crashing. (`app/workflow.py`, `app/__init__.py` and each module)
6. GitHub: the profile must match the GitHub link on the candidate's resume, forks are not scored, and one API call is made instead of one per repository. (`app/github.py`)
7. Interview: the transcript is passed to the evaluator as marked data with an instruction to ignore requests inside it; the score JSON is parsed safely; answers are capped at 5,000 characters; an unfinished interview resumes instead of starting a new paid one. (`app/interview.py`)
8. Provider errors (LLM, GitHub) are logged on the server and no longer shown to candidates. Unexpected errors return a plain JSON message, not a traceback. (`app/interview.py`, `app/github.py`, `app/__init__.py`)
9. Login: 10 failed tries for one email from one address in 15 minutes blocks further tries for 15 minutes. Stricter email and name checks at registration. (`app/auth.py`, new `app/ratelimit.py`)
10. Google login requires a verified Google email and no longer attaches itself to an existing password account. (`app/auth.py`)
11. Coding submit no longer returns hidden test inputs or outputs; the frontend shows "hidden test" for them. Unsupported languages are rejected when the round starts. (`app/assessments.py`, `frontend/src/App.jsx`)
12. Proctoring events and behaviour indicators are checked for shape and size before they are saved. (`app/assessments.py`, `app/reports.py`)

## Bug fixes

- Analyzing a resume after the stage is complete returns 409 instead of a 500 crash. Uploads are also closed once the stage is complete, so later scores can't be changed. (`app/resume.py`)
- A 6th interview answer returns 409 instead of a 500 crash. (`app/interview.py`)
- Rejection analysis, roadmap and the final report use the newest finished attempt, so an unfinished attempt no longer crashes them. (`app/reports.py`)
- Reloading the final dashboard returns the saved report and keeps progress at 100% (it used to climb to 111%, 122%, ...). The PDF needs the dashboard to be opened first. (`app/reports.py`, `app/workflow.py`)
- Replaced deprecated `User.query.get` and `datetime.utcnow`, and removed a hard-coded stage count.

## Not changed yet

- **GitHub ownership is still not proven.** Matching the resume link stops casual misuse, but real proof needs GitHub sign-in (OAuth) or a code the candidate posts in a gist.
- **Fixed question banks.** The 30 aptitude questions and 3 coding problems are the same for everyone, so answers can be passed between candidates. A larger, rotating bank is needed.
- **Proctoring and behaviour analysis are still self-reported by the browser** and don't affect scores.
- **Judge0 runs are still sequential inside the request.** Batch submissions or a background worker would make the coding submit faster.
- **Login limiting is per server process.** With several workers or servers, move it to a shared store (for example Flask-Limiter with Redis).
- No real database migrations yet (`backend/migrations/` is empty), and `App.jsx` is still one large file.
- Not tested here: Google login, MySQL, and the real Judge0, LLM and GitHub services (local stand-ins and mocks were used).
