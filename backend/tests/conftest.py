"""Tests never use the keys in backend/.env, so they cannot call a paid service."""
import os

# The app does not overwrite a setting that already exists, even an empty one.
for name in (
    "LLM_API_URL", "LLM_API_KEY", "LLM_MODEL", "LLM_FALLBACK_MODELS", "ANTHROPIC_API_KEY",
    "JUDGE0_API_URL", "JUDGE0_API_KEY", "JUDGE0_HOST", "GOOGLE_CLIENT_ID",
):
    os.environ[name] = ""
