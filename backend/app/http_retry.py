"""Outbound HTTP with timeouts, retries and backoff for rate limits and server errors."""
import email.utils
import logging
import random
import time

import requests

log = logging.getLogger(__name__)

RETRY_STATUSES = frozenset({429, 500, 502, 503, 504, 529})


def retry_after_seconds(response):
    """Seconds the server asked us to wait, from Retry-After or GitHub's rate-limit reset."""
    value = response.headers.get("Retry-After")
    if value:
        try:
            return max(0.0, float(value))
        except ValueError:
            parsed = email.utils.parsedate_to_datetime(value)
            if parsed is not None:
                return max(0.0, parsed.timestamp() - time.time())
    reset = response.headers.get("X-RateLimit-Reset")
    if reset and response.headers.get("X-RateLimit-Remaining") == "0":
        try:
            return max(0.0, float(reset) - time.time())
        except ValueError:
            return None
    return None


def request_with_retry(method, url, *, retries=2, timeout=15.0, max_wait=8.0, budget=60.0,
                       retry_statuses=RETRY_STATUSES, is_retryable=None, **kwargs):
    """Send a request, retrying network errors and retryable statuses with backoff and jitter.

    Gives up early (returning the last response) when the server asks for a wait longer
    than `max_wait`, or when the total `budget` in seconds would be exceeded.
    Raises the last requests exception if every attempt failed at the network level.
    """
    deadline = time.monotonic() + budget
    attempt = 0
    while True:
        remaining = deadline - time.monotonic()
        try:
            response = requests.request(method, url, timeout=max(1.0, min(timeout, remaining)), **kwargs)
        except requests.RequestException as error:
            if attempt >= retries or deadline - time.monotonic() < 1.5:
                raise
            wait = min(0.5 * (2 ** attempt) + random.uniform(0, 0.5), max_wait)
            log.warning("%s %s failed (%s); retrying in %.1fs", method, url.split("?")[0], type(error).__name__, wait)
        else:
            retryable = response.status_code in retry_statuses or (is_retryable is not None and is_retryable(response))
            if not retryable or attempt >= retries:
                return response
            asked = retry_after_seconds(response)
            wait = asked if asked is not None else 0.5 * (2 ** attempt) + random.uniform(0, 0.5)
            if wait > max_wait or time.monotonic() + wait >= deadline:
                return response
            log.warning("%s %s returned HTTP %s; retrying in %.1fs", method, url.split("?")[0], response.status_code, wait)
        time.sleep(wait)
        attempt += 1
