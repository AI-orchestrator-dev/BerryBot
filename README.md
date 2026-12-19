# VERITY

VERITY is a modular AI-powered candidate evaluation platform built with React, Flask, and MySQL.

## Development setup

### Backend

1. Copy `backend/.env.example` to `backend/.env` and set `JWT_SECRET_KEY` to a random value of at least 32 characters (the server refuses to start otherwise):
   `python -c "import secrets; print(secrets.token_urlsafe(48))"`
2. Set `JUDGE0_API_URL`, `JUDGE0_API_KEY`, and `JUDGE0_HOST` in `backend/.env` using the values from your Judge0/RapidAPI application. The API key must stay in the backend environment file; do not add it to `frontend/.env` or React code.
3. Configure `DATABASE_URL` for MySQL.
4. Install dependencies:
   `& ".venv\Scripts\python.exe" -m pip install -r backend\requirements.txt`
5. Run:
   `& ".venv\Scripts\python.exe" backend\run.py`

On macOS or Linux: `python3 -m venv .venv`, `.venv/bin/pip install -r backend/requirements.txt`, then `cd backend && ../.venv/bin/python run.py`. Run the tests with `cd backend && ../.venv/bin/python -m pytest`.

`run.py` is a development server: it listens on 127.0.0.1 with debug off by default. Set `FLASK_DEBUG=1` only on your own machine, and use a production WSGI server (gunicorn or waitress) for any shared deployment.

Never commit or share `backend/instance/`: it holds the local database and uploaded resumes.

The backend uses SQLite only as a local fallback. Set `DATABASE_URL` to a MySQL URL for the production database.

### Frontend

1. Run `cd frontend`
2. Run `npm.cmd install`
3. Run `npm.cmd run dev`

Create `frontend/.env` to override `VITE_API_URL` if the backend is not at `http://localhost:5000/api`.

The Aptitude and Coding stages require browser camera permission. Camera access works on `localhost` during development and requires HTTPS in production; the live stream stays in the browser and is not uploaded by these pages.

## Environment variables

- `DATABASE_URL`: SQLAlchemy MySQL connection string.
- `JWT_SECRET_KEY`: Required. Random secret of 32+ characters used to sign access tokens.
- `CORS_ORIGINS`: Comma-separated frontend addresses allowed to call the API (default `http://localhost:5173,http://127.0.0.1:5173`).
- `FLASK_DEBUG`, `FLASK_RUN_HOST`, `FLASK_RUN_PORT`: Development server settings for `run.py`.
- `GOOGLE_CLIENT_ID`: Google OAuth web client ID.
- `LLM_API_URL`, `LLM_API_KEY`, `LLM_MODEL`: Optional adaptive-interview provider configuration.
- `GITHUB_TOKEN`: Optional higher GitHub REST API rate limit.
- `JUDGE0_API_URL`, `JUDGE0_API_KEY`, `JUDGE0_HOST`: Judge0 endpoint credentials.

For Judge0 on RapidAPI, `JUDGE0_API_URL` is typically `https://judge0-ce.p.rapidapi.com` and `JUDGE0_HOST` is `judge0-ce.p.rapidapi.com`; copy your own API key into the `JUDGE0_API_KEY` line in `backend/.env`. Restart the backend after editing it. The coding round sends visible cases when you click **Run Code** and evaluates visible plus hidden configured cases when you click **Submit Coding Round**.
