"""Сівозміна поля: історія сезонів → аналіз FieldTwin → збережений план → наступний сезон."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter
from pydantic import BaseModel

from .deps import twin

router = APIRouter()


class AnalyzeIn(BaseModel):
    options: dict[str, Any] = {}


class PlanIn(BaseModel):
    strategy: dict[str, Any]


class NextSeasonIn(BaseModel):
    sowing_date: str
    irrigation_method: str = "drip"
    mode: str = "beginner"


@router.get("/plots/{plot_id}/rotation")
def baseline(plot_id: str):
    t = twin()
    return dict(t.rotation.baseline(plot_id), plan=t.rotation.plan(plot_id))


@router.post("/plots/{plot_id}/rotation/analyze")
def analyze(plot_id: str, body: AnalyzeIn = AnalyzeIn()):
    return twin().rotation.analyze(plot_id, body.options)


@router.put("/plots/{plot_id}/rotation/plan")
def save_plan(plot_id: str, body: PlanIn):
    return twin().rotation.save_plan(plot_id, body.strategy)


@router.get("/plots/{plot_id}/rotation/next")
def next_crop(plot_id: str, year: int):
    return twin().rotation.next_crop(plot_id, year)


@router.post("/plots/{plot_id}/rotation/next-season")
def next_season(plot_id: str, body: NextSeasonIn):
    return twin().rotation.create_next_season(plot_id, body.sowing_date, body.irrigation_method, body.mode)
