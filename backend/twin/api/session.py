"""Сесія користувача: стан, копія для браузера, відновлення."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter

from .. import sessions
from .deps import twin

router = APIRouter()


@router.get("/session")
def session():
    """Перший запит кожної сторінки: створює cookie і каже, чи є в сесії дані."""
    return dict(empty=sessions.is_empty(twin()))


@router.get("/session/export")
def export():
    return sessions.dump(twin())


@router.post("/session/import")
def restore(body: dict[str, Any]):
    return sessions.load(twin(), body)
