"""Один двійник на процес: каталог даних і офлайн-режим — із загальних налаштувань FieldTwin."""

from __future__ import annotations

import threading

from agrozone.settings import get_settings

from ..container import Twin, build

_twin: Twin | None = None
_lock = threading.Lock()


def twin() -> Twin:
    global _twin
    with _lock:
        if _twin is None:
            settings = get_settings()
            _twin = build(settings.data_dir, offline=settings.offline)
        return _twin


def reset(instance: Twin | None = None) -> None:
    """Для тестів: підставити двійник у тимчасовому каталозі (або скинути)."""
    global _twin
    with _lock:
        _twin = instance
