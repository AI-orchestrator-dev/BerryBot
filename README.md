# VERITY

VERITY takes a candidate through a whole hiring process: resume check, aptitude round, coding round and a spoken interview with an AI interviewer in a 3D office, then a behaviour report, rejection risks, a learning roadmap and a final report as PDF.

- **Frontend:** React 19, Vite, three.js, MediaPipe (`frontend/`)
- **Backend:** Python, Flask, SQLAlchemy (`backend/`)
- **Database:** SQLite on your own computer, PostgreSQL or MySQL on a server

What changed in each version is in [CHANGES.md](CHANGES.md).

## Run it on Windows

You need [Python](https://www.python.org/downloads/) 3.11 or newer, [Node.js](https://nodejs.org/) 22.12 or newer, and Chrome or Edge (the voice interview uses their speech recognition).

Open a terminal in this folder.

**1. Backend, first time only**

```
python -m venv .venv
.venv\Scripts\python.exe -m pip install -r backend\requirements.txt
copy backend\.env.example backend\.env
.venv\Scripts\python.exe -c "import secrets; print(secrets.token_urlsafe(48))"
```

The last command prints a random key. Open `backend\.env` and paste it after `JWT_SECRET_KEY=`. Then fill in the AI key as described below. If you already have a `backend\.env` from an earlier version, copy that file here instead.

**2. Start the backend**

```
.venv\Scripts\python.exe backend\run.py
```

**3. Start the frontend, in a second terminal**

```
cd frontend
npm.cmd install
npm.cmd run dev
```

`npm.cmd install` is only needed the first time. Open http://localhost:5173 and create an account.

On macOS or Linux use `.venv/bin/python` instead of `.venv\Scripts\python.exe`, `cp` instead of `copy`, and `npm` instead of `npm.cmd`.

## Keys in `backend/.env`

| Setting | Needed for | Without it |
| --- | --- | --- |
| `JWT_SECRET_KEY` | Signing people in. Random, 32 characters or more | The backend does not start |
| `LLM_API_URL`, `LLM_API_KEY`, `LLM_MODEL` | The AI interviewer and its scores | The interview cannot start, so the exam stops after coding |
| `LLM_FALLBACK_MODELS` | Other models to try when the first is busy, separated by commas | Only the first model is used |
| `JUDGE0_API_KEY` | Running and scoring code (Judge0 CE on RapidAPI) | Code can be submitted, but is not run or scored |
| `DATABASE_URL` | Another database | A local SQLite file in `backend/instance/` |
| `CORS_ORIGINS` | Frontend addresses that may call the backend, separated by commas | `http://localhost:5173` and `http://127.0.0.1:5173` |

Two ways to set the AI interviewer:

- **Google Gemini:** `LLM_API_URL=https://generativelanguage.googleapis.com/v1beta/openai`, your key from Google AI Studio, and the name of a Gemini model.
- **Claude:** leave `LLM_API_URL` empty, and set your Anthropic key and the name of a Claude model.

Restart the backend after changing this file. Keep keys only in `backend/.env`, never in `frontend/`. If the backend runs somewhere other than `http://localhost:5000/api`, put its address in `frontend/.env` as `VITE_API_URL`.

## How the exam is supervised

- The exam runs in full screen from the moment the resume is submitted until the interview is over.
- Leaving the tab or window is counted. The first two times show a warning, the third ends the exam for good. To try again, create another account.
- The camera follows the eyes and looks for other people. This happens inside the browser; the picture is never recorded or sent. Only seconds and counts reach the report, and they never change a score.
- The camera and microphone work on `localhost` and on HTTPS addresses only.

## Tests

```
cd backend
..\.venv\Scripts\python.exe -m pytest
```

`npm.cmd run lint` in `frontend` checks the frontend code.

## Hosting

`render.yaml` and `render-3d.yaml` describe the services on Render. `backend/run.py` is a development server; on a server the backend runs with gunicorn, as those files show.

## Before you share this folder

Leave out `backend/.env` (your keys), `backend/instance/` (accounts and uploaded resumes), `.venv/` and `frontend/node_modules/`.
