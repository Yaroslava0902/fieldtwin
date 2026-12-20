"""Ділянки, сезони і культури."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter
from pydantic import BaseModel, Field

from agrozone.errors import NotFound

from ..engine import crops
from .deps import twin

router = APIRouter()


class PlotIn(BaseModel):
    name: str = ""
    lat: float = Field(ge=-60, le=75)
    lon: float = Field(ge=-180, le=180)
    area_m2: float | None = Field(default=None, gt=0)
    polygon: list[list[float]] | None = None
    kind: str = "field"  # field — поле/город, orchard — сад/виноградник, greenhouse — теплиця
    farm_id: str | None = None


class PlotPatch(BaseModel):
    name: str | None = None
    kind: str | None = None
    farm_id: str | None = None
    area_m2: float | None = Field(default=None, gt=0)


class SeasonPatch(BaseModel):
    name: str | None = None
    planting_year: int | None = Field(default=None, ge=1900, le=2100)


class AsOfIn(BaseModel):
    as_of: str


class FarmIn(BaseModel):
    name: str = ""
    data: dict[str, Any] = {}


class OutlineIn(BaseModel):
    polygon: list[list[float]]
    use_area: bool = False


class SeasonIn(BaseModel):
    crop: str
    sowing_date: str | None = None  # для багаторічних можна не вказувати: двійник оцінить відновлення вегетації
    year: int | None = None
    planting_year: int | None = Field(default=None, ge=1900, le=2100)
    irrigation_method: str = "drip"
    mode: str = "beginner"
    inputs: dict[str, Any] = {}


class ParamsIn(BaseModel):
    values: dict[str, Any] = {}
    reset: list[str] = []
    mode: str | None = None  # beginner | expert — що показувати у формі параметрів


class CropIn(BaseModel):
    name_uk: str
    base: str
    params: dict[str, Any] = {}


@router.get("/health")
def health():
    t = twin()
    core = t.brain.ml_core
    return dict(ok=True, offline=t.offline, ml_core_loaded=core is not None)


@router.get("/plots")
def plots():
    return twin().fields.tree()


@router.post("/plots")
def create_plot(body: PlotIn):
    return twin().fields.create_plot(body.name, body.lat, body.lon, body.area_m2, body.polygon, body.kind, body.farm_id)


@router.patch("/plots/{plot_id}")
def patch_plot(plot_id: str, body: PlotPatch):
    return twin().fields.update_plot(plot_id, **body.model_dump(exclude_unset=True))


@router.delete("/plots/{plot_id}")
def delete_plot(plot_id: str):
    return twin().fields.delete_plot(plot_id)


@router.patch("/seasons/{field_id}")
def patch_season(field_id: str, body: SeasonPatch):
    return twin().fields.update_season(field_id, **body.model_dump(exclude_unset=True))


@router.put("/seasons/{field_id}/as-of")
def set_as_of(field_id: str, body: AsOfIn):
    """Ділянка-приклад: пересунути її «сьогодні»."""
    t = twin()
    out = t.fields.set_as_of(field_id, body.as_of)
    t.journal.resync(field_id)
    return out


@router.delete("/seasons/{field_id}")
def delete_season(field_id: str):
    return twin().fields.delete_season(field_id)


@router.get("/calendar/check")
def calendar_check(crop: str, sowing_date: str, plot_id: str):
    return twin().fields.check_sowing(plot_id, crop, sowing_date)


@router.get("/calendar/suggest")
def calendar_suggest(crop: str, lat: float, kind: str = "field"):
    """Найближча слушна дата сівби: цього року, якщо вікно ще не минуло, інакше — наступного."""
    return twin().fields.suggest_sowing(crop, lat, kind)


@router.get("/calendar/{crop}")
def calendar_info(crop: str, plot_id: str, year: int):
    return twin().fields.calendar(plot_id, crop, year)


@router.get("/farms")
def farms():
    return twin().fields.farms()


@router.post("/farms")
def create_farm(body: FarmIn):
    return twin().fields.create_farm(body.name, body.data)


@router.patch("/farms/{farm_id}")
def patch_farm(farm_id: str, body: FarmIn):
    return twin().fields.update_farm(farm_id, body.name or None, body.data or None)


@router.get("/farms/{farm_id}/schedule")
def farm_schedule(farm_id: str):
    return twin().farm.schedule(farm_id)


@router.delete("/farms/{farm_id}")
def delete_farm(farm_id: str):
    return twin().fields.delete_farm(farm_id)


@router.put("/plots/{plot_id}/outline")
def set_outline(plot_id: str, body: OutlineIn):
    return twin().fields.set_outline(plot_id, body.polygon, body.use_area)


@router.post("/plots/{plot_id}/seasons")
def create_season(plot_id: str, body: SeasonIn):
    return twin().fields.create_season(plot_id, body.crop, body.sowing_date, body.irrigation_method, body.mode, body.inputs,
                                       year=body.year, planting_year=body.planting_year)


@router.get("/seasons/{field_id}")
def season_info(field_id: str):
    return twin().fields.season(field_id)


@router.get("/param-schema")
def param_schema():
    """Опис усіх параметрів HydroBrain для форми нового сезону (простий режим — лише beginner, розширений — усі)."""
    from hydrobrain import GROUP_NAMES, input_schema

    from ..services.fields import LOCKED_PARAMS, MODEL_SETTINGS, OPTIONAL_MEASUREMENTS

    rows = [
        dict(p, category="model" if p["key"] in MODEL_SETTINGS else "optional" if p["key"] in OPTIONAL_MEASUREMENTS else None,
             locked=LOCKED_PARAMS.get(p["key"]))
        for p in input_schema("expert")
    ]
    for row in rows:
        if row["key"] == "crop":
            row["options"] = crops.form_options(twin().store)
    return dict(groups=GROUP_NAMES, params=rows)


@router.get("/seasons/{field_id}/params")
def season_params(field_id: str):
    return twin().fields.params(field_id)


@router.patch("/seasons/{field_id}/params")
def set_season_params(field_id: str, body: ParamsIn):
    t = twin()
    out = t.fields.set_params(field_id, body.values, body.reset, body.mode)
    t.journal.resync(field_id)  # стан і події сезону — заново з журналу, вже з новими параметрами
    return out


@router.get("/crops")
def crop_catalog():
    return crops.catalog(twin().store)


@router.get("/crops/{crop_id}")
def crop(crop_id: str):
    if crop_id not in crops.known_ids(twin().store):
        raise NotFound("crop", crop_id)
    return crops.describe(crop_id, twin().store)


@router.post("/crops/custom")
def create_crop(body: CropIn):
    return crops.create_custom(twin().store, body.name_uk, body.base, body.params)
