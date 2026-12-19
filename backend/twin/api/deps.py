"""Двійник поточної сесії. Ключ сесії ставить проміжний шар agrozone.app (cookie), тут — лише пошук за ним."""

from __future__ import annotations

import os
import threading

from agrozone.settings import get_settings

from .. import sessions
from ..container import Twin

_override: Twin | None = None
_sessions: sessions.Sessions | None = None
_lock = threading.Lock()


def manager() -> sessions.Sessions:
    global _sessions
    with _lock:
        if _sessions is None:
            s = get_settings()
            _sessions = sessions.Sessions(s.data_dir, offline=s.offline, adopt=os.environ.get("FIELDTWIN_ADOPT") == "1")
        return _sessions


def twin() -> Twin:
    if _override is not None:
        return _override
    ctx = sessions.current.get()
    if ctx is None:  # виклик поза HTTP (скрипти, консоль)
        return manager().get("0" * 32)
    if ctx.get("twin") is None:
        ctx["twin"] = manager().get(ctx["key"])
    return ctx["twin"]


def reset(instance: Twin | None = None) -> None:
    """Для тестів: підставити двійник у тимчасовому каталозі (або скинути)."""
    global _override
    _override = instance


def reset_sessions(instance: sessions.Sessions | None = None) -> None:
    global _sessions
    with _lock:
        _sessions = instance
