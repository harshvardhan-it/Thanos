"""Lightweight, single-process abuse controls for chat and registration.

The deployment currently runs one Uvicorn worker with SQLite. These counters are
therefore in-process and reset on restart. They are intentionally simple: the
goal is to prevent casual abuse and cap inference spend, not to replace a
multi-instance rate-limit/cost-control service. If THANOS is scaled to multiple
workers, move these counters to Redis/Postgres or keep a single worker.
"""

from __future__ import annotations

import time
from collections import deque
from typing import Deque, Dict


class UsageLimitExceeded(Exception):
    def __init__(self, retry_after: int) -> None:
        self.retry_after = max(1, int(retry_after))


class UsageLimiter:
    """Sliding-window quotas for authenticated chat and registration attempts.

    Per-user and per-IP chat windows are 60 seconds/24 hours; registration
    windows are 1 hour. The global chat counter is a rolling 24-hour budget.
    """

    def __init__(
        self,
        *,
        user_chat_per_minute: int,
        user_chat_per_day: int,
        ip_chat_per_minute: int,
        global_chat_per_day: int,
        registration_per_ip_per_hour: int,
        registration_global_per_hour: int,
        max_keys: int = 4096,
    ) -> None:
        self._user_chat_per_minute = max(0, int(user_chat_per_minute))
        self._user_chat_per_day = max(0, int(user_chat_per_day))
        self._ip_chat_per_minute = max(0, int(ip_chat_per_minute))
        self._global_chat_per_day = max(0, int(global_chat_per_day))
        self._registration_per_ip_per_hour = max(0, int(registration_per_ip_per_hour))
        self._registration_global_per_hour = max(0, int(registration_global_per_hour))
        self._max_keys = max(16, int(max_keys))

        self._user_events: Dict[str, Deque[float]] = {}
        self._ip_events: Dict[str, Deque[float]] = {}
        self._global_chat: Deque[float] = deque()
        self._registration_ip: Dict[str, Deque[float]] = {}
        self._registration_global: Deque[float] = deque()

    @staticmethod
    def _prune(queue: Deque[float], now: float, window_seconds: int) -> None:
        cutoff = now - window_seconds
        while queue and queue[0] < cutoff:
            queue.popleft()

    @staticmethod
    def _retry_after(queue: Deque[float], window_seconds: int, now: float) -> int:
        if not queue:
            return window_seconds
        return max(1, int(window_seconds - (now - queue[0])) + 1)

    def _prune_keys(self, now: float) -> None:
        if len(self._user_events) <= self._max_keys and len(self._ip_events) <= self._max_keys:
            return
        for store in (self._user_events, self._ip_events, self._registration_ip):
            stale = [k for k, q in store.items() if not q or q[-1] < now - 86400]
            for key in stale:
                store.pop(key, None)
        while len(self._user_events) > self._max_keys:
            oldest = min(self._user_events, key=lambda k: self._user_events[k][-1])
            self._user_events.pop(oldest, None)
        while len(self._ip_events) > self._max_keys:
            oldest = min(self._ip_events, key=lambda k: self._ip_events[k][-1])
            self._ip_events.pop(oldest, None)

    def _prune_registration_keys(self, now: float) -> None:
        if len(self._registration_ip) <= self._max_keys:
            return
        stale = [k for k, q in self._registration_ip.items() if not q or q[-1] < now - 3600]
        for key in stale:
            self._registration_ip.pop(key, None)
        while len(self._registration_ip) > self._max_keys:
            oldest = min(self._registration_ip, key=lambda k: self._registration_ip[k][-1])
            self._registration_ip.pop(oldest, None)

    def check_chat(self, user_id: str, client_ip: str) -> None:
        now = time.monotonic()
        self._prune_keys(now)

        user_events = self._user_events.setdefault(user_id, deque())
        self._prune(user_events, now, 86400)
        if self._user_chat_per_minute and sum(
            1 for ts in user_events if ts >= now - 60
        ) >= self._user_chat_per_minute:
            raise UsageLimitExceeded(self._retry_after(user_events, 60, now))
        if self._user_chat_per_day and len(user_events) >= self._user_chat_per_day:
            raise UsageLimitExceeded(self._retry_after(user_events, 86400, now))

        ip_events = self._ip_events.setdefault(client_ip, deque())
        self._prune(ip_events, now, 86400)
        if self._ip_chat_per_minute and sum(
            1 for ts in ip_events if ts >= now - 60
        ) >= self._ip_chat_per_minute:
            raise UsageLimitExceeded(self._retry_after(ip_events, 60, now))

        if self._global_chat_per_day:
            self._prune(self._global_chat, now, 86400)
            if len(self._global_chat) >= self._global_chat_per_day:
                raise UsageLimitExceeded(self._retry_after(self._global_chat, 86400, now))

        user_events.append(now)
        ip_events.append(now)
        self._global_chat.append(now)

    def check_registration(self, client_ip: str) -> None:
        now = time.monotonic()
        self._prune_registration_keys(now)
        ip_events = self._registration_ip.setdefault(client_ip, deque())
        self._prune(ip_events, now, 3600)
        if self._registration_per_ip_per_hour and len(ip_events) >= self._registration_per_ip_per_hour:
            raise UsageLimitExceeded(self._retry_after(ip_events, 3600, now))

        if self._registration_global_per_hour:
            self._prune(self._registration_global, now, 3600)
            if len(self._registration_global) >= self._registration_global_per_hour:
                raise UsageLimitExceeded(self._retry_after(self._registration_global, 3600, now))

        ip_events.append(now)
        self._registration_global.append(now)


def get_limiter(request) -> UsageLimiter:
    """Return the per-app limiter attached by create_app()."""
    limiter = getattr(getattr(request.app, "state", None), "usage_limiter", None)
    if limiter is None:
        raise RuntimeError("Usage limiter is not initialized on the application state.")
    return limiter


def get_limiter_from_scope(scope) -> UsageLimiter:
    """Return the per-app limiter from an ASGI scope (HTTP or WebSocket)."""
    app = scope.get("app")
    limiter = getattr(getattr(app, "state", None), "usage_limiter", None)
    if limiter is None:
        raise RuntimeError("Usage limiter is not initialized on the application state.")
    return limiter