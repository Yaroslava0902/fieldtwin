"""Сезон: вода + рослина, калібрування, сценарії, карта, 3D-розкладка і скани."""

from __future__ import annotations

from fastapi import APIRouter, Request
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field

from .deps import twin

router = APIRouter()


class ScenarioIn(BaseModel):
    horizon_days: int | None = Field(default=None, ge=1, le=240)
    schedule_mm: float = Field(default=20.0, gt=0, le=150)
    schedule_every_days: int = Field(default=5, ge=1, le=30)
    members: int | None = Field(default=None, ge=1, le=10)


class ToggleIn(BaseModel):
    active: bool


@router.get("/seasons/{field_id}/simulation")
def simulation(field_id: str, demo: bool = False):
    return twin().seasons.simulate(field_id, prefer_demo=demo)


@router.post("/seasons/{field_id}/plant/calibrate")
def plant_calibrate(field_id: str):
    return twin().seasons.calibrate_plant(field_id)


@router.post("/seasons/{field_id}/scenarios")
def scenarios(field_id: str, body: ScenarioIn = ScenarioIn()):
    return twin().seasons.scenarios(field_id, body.horizon_days, body.schedule_mm, body.schedule_every_days, body.members)


@router.get("/seasons/{field_id}/calibrations")
def calibrations(field_id: str, kind: str | None = None):
    return twin().calibration.versions(field_id, kind)


@router.post("/calibrations/{cid}/active")
def calibration_active(cid: str, body: ToggleIn):
    return twin().calibration.toggle(cid, body.active)


@router.post("/seasons/{field_id}/experiment")
def experiment(field_id: str):
    return twin().calibration.water_experiment(field_id)


@router.post("/seasons/{field_id}/calibrations/{cid}/apply")
def calibration_apply(field_id: str, cid: str):
    return twin().calibration.apply_water(field_id, cid)


@router.get("/map")
def map_data(field_id: str | None = None):
    return twin().map.data(field_id)


@router.get("/seasons/{field_id}/layout")
def layout(field_id: str):
    t = twin()
    info = t.fields.season(field_id)
    return dict(
        field_id=field_id,
        crop=info["crop"],
        base=t.seasons.base_crop(info["crop"]),
        area_m2=info["area_m2"],
        method=info["method"],
        polygon=info["plot"].get("polygon"),
        network=t.networks.layout(field_id),
    )


@router.get("/seasons/{field_id}/scans")
def scans(field_id: str):
    return twin().scans.list(field_id)


@router.post("/seasons/{field_id}/scans")
async def upload_scan(field_id: str, request: Request, name: str = "scan.ply"):
    return twin().scans.save(field_id, name, await request.body())


@router.get("/seasons/{field_id}/scans/{scan_id}")
def scan_file(field_id: str, scan_id: str):
    return FileResponse(twin().scans.path(field_id, scan_id), media_type="application/octet-stream")


@router.delete("/seasons/{field_id}/scans/{scan_id}")
def delete_scan(field_id: str, scan_id: str):
    return twin().scans.delete(field_id, scan_id)
