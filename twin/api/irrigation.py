"""Полив: порада на 72 год, план на тиждень по зонах, історія."""

from __future__ import annotations

from fastapi import APIRouter
from pydantic import BaseModel, Field

from ..engine import season as se
from .deps import twin

router = APIRouter()


class AsOfIn(BaseModel):
    as_of: str | None = None  # «станом на» (ISO); порожньо — зараз


class PlanIn(AsOfIn):
    start_hour: float = Field(default=6.0, ge=0, lt=24)
    members: int | None = Field(default=None, ge=1, le=10)


@router.post("/seasons/{field_id}/advice")
def advice(field_id: str, body: AsOfIn = AsOfIn()):
    return twin().irrigation.advice(field_id, se.utc(body.as_of) if body.as_of else None)


@router.post("/seasons/{field_id}/irrigation-plan")
def weekly_plan(field_id: str, body: PlanIn = PlanIn()):
    return twin().irrigation.weekly_plan(field_id, body.start_hour, body.members, body.as_of)


@router.get("/seasons/{field_id}/irrigation-history")
def history(field_id: str):
    return twin().irrigation.history(field_id)


@router.post("/seasons/{field_id}/calibrate-soil")
def calibrate_soil(field_id: str):
    """Як «Калібрувати ґрунт» в HydroBrain: θFC/θWP за показами датчика з журналу; стан сезону — з журналу заново."""
    t = twin()
    t.fields.season(field_id)
    res = t.brain.calibrate_soil(field_id)
    t.journal.resync(field_id)
    return res


@router.post("/seasons/{field_id}/finetune")
def finetune(field_id: str):
    """Як «Донавчити на полі» в HydroBrain (режим експерта): ML-ядро на показах датчика цього поля."""
    t = twin()
    t.fields.season(field_id)
    return t.brain.finetune_local(field_id)
