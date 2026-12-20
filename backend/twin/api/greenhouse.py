"""Теплиця (мікроклімат), швидка порада HydroBrain і ретранслятор погоди."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter
from pydantic import BaseModel, Field

from ..engine import season as se
from ..services import quick
from .deps import twin

router = APIRouter()


class SimIn(BaseModel):
    config: dict[str, Any] | None = None  # None — збережені налаштування
    start: str | None = None
    days: int = Field(default=7, ge=1, le=366)
    crop: str | None = None
    field_id: str | None = None


class QuickIn(BaseModel):
    lat: float = Field(ge=-60, le=75)
    lon: float = Field(ge=-180, le=180)
    crop: str
    sowing_date: str
    irrigation_method: str = "drip"
    area_m2: float = Field(default=100, gt=0, le=1e8)
    theta: float | None = None
    depth_cm: float = Field(default=20, ge=2, le=200)
    as_of: str | None = None
    mode: str = "beginner"
    inputs: dict[str, Any] | None = None  # розширений режим: будь-які параметри моделі


class RelayIn(BaseModel):
    id: str = Field(min_length=40, max_length=40)
    data: dict[str, Any] | None = None  # None — браузеру теж не відповіли


@router.get("/plots/{plot_id}/greenhouse")
def config(plot_id: str):
    return twin().greenhouse.config(plot_id)


@router.put("/plots/{plot_id}/greenhouse")
def save(plot_id: str, body: dict[str, Any]):
    return twin().greenhouse.save(plot_id, body)


@router.post("/plots/{plot_id}/greenhouse/simulate")
def simulate(plot_id: str, body: SimIn = SimIn()):
    return twin().greenhouse.simulate(plot_id, body.config, body.start, body.days, body.crop, body.field_id)


@router.post("/quick-advice")
def quick_advice(body: QuickIn):
    """Порада HydroBrain без збереження поля (сторінка HydroBrain)."""
    inputs = body.model_dump(include={"lat", "lon", "crop", "sowing_date", "irrigation_method", "area_m2"})
    return quick.advise(twin().brain, inputs, body.theta, body.depth_cm, se.utc(body.as_of) if body.as_of else None,
                        mode=body.mode, extra=body.inputs)


@router.get("/weather/pending")
def pending():
    """Запити до Open-Meteo, які має виконати браузер користувача зі своєї IP-адреси."""
    return dict(requests=twin().brain.sources.pending())


@router.post("/weather/relay")
def relay(body: RelayIn):
    s = twin().brain.sources
    if body.data is None or not s.accept_relay(body.id, body.data):
        return dict(accepted=False, failed=s.fail_relay(body.id))
    return dict(accepted=True, failed=False)
