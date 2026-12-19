"""Small in-memory limiter for failed logins.

It works per server process. Behind several workers or servers, move this to a
shared store (for example Redis with Flask-Limiter).
"""
import threading
import time

_lock = threading.Lock()
_failures = {}

MAX_FAILURES = 10
WINDOW_SECONDS = 15 * 60


def _recent(key, now):
    return [stamp for stamp in _failures.get(key, []) if now - stamp < WINDOW_SECONDS]


def is_blocked(key):
    now = time.monotonic()
    with _lock:
        recent = _recent(key, now)
        _failures[key] = recent
        return len(recent) >= MAX_FAILURES


def record_failure(key):
    now = time.monotonic()
    with _lock:
        _failures[key] = _recent(key, now) + [now]


def reset(key=None):
    with _lock:
        if key is None:
            _failures.clear()
        else:
            _failures.pop(key, None)
