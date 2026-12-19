"""Request contracts for the Field Shift API."""

from typing import Any

from pydantic import BaseModel, Field

from .engine import CRITERIA


class Slot(BaseModel):
    crop: str
    cover: str | None = None


class ConstraintsIn(BaseModel):
    irrigation: str = "rainfed"
    quota_mm: float = 0.0
    tillage: str = "conventional"
    residues_retained: bool = True
    equipment: list[str] = Field(default_factory=lambda: ["grain", "row"])
    allow_legumes: bool = True
    allow_covers: bool = True
    allow_perennials: bool = False
    excluded: list[str] = Field(default_factory=list)
    slope_length_m: float = 100.0
    irrigation_method: str = "sprinkler"  # surface | sprinkler | drip
    mulch: str = "none"  # none | organic | plastic
    cover_policy: str = "gap"  # none | slopes | gap
    must_include: list[str] = Field(default_factory=list)
    min_income_ratio: float | None = None  # 0.5..1.2; None = no limit
    risk_not_worse: bool = False
    manure_t_ha: float = Field(default=0.0, ge=0, le=150)  # farmyard manure / compost, t/ha/yr


class YieldObs(BaseModel):
    crop: str
    year: int = Field(ge=1980, le=2100)
    yield_t_ha: float = Field(gt=0, lt=300)


class AnalyzeIn(BaseModel):
    lat: float | None = None
    lon: float | None = None
    polygon: list[list[float]] | None = None  # [[lat, lon], ...]
    rotation: list[Slot]
    weights: dict[str, float] = Field(default_factory=lambda: {k: 1.0 for k in CRITERIA})
    constraints: ConstraintsIn = Field(default_factory=ConstraintsIn)
    soil: dict[str, Any] = Field(default_factory=lambda: {"mode": "auto"})
    slope: dict[str, Any] = Field(default_factory=lambda: {"mode": "auto"})
    econ_overrides: dict[str, dict[str, float | None]] = Field(default_factory=dict)
    ranking: list[str] | None = None  # priorities in order → rank-order-centroid weights
    params: dict[str, float | None] = Field(default_factory=dict)  # Expert mode: model parameters
    crop_overrides: dict[str, dict[str, float | None]] = Field(default_factory=dict)  # Expert mode: crop data
    observations: list[YieldObs] = Field(default_factory=list, max_length=200)  # farmer's real yields
    mode: str = "field"  # field | garden (display only)


class ScenarioIn(BaseModel):
    analysis_id: str
    precip_delta_pct: float = 0.0
    temp_delta_c: float = 0.0


class SatIn(BaseModel):
    analysis_id: str
