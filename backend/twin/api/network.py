"""Креслення поливних мереж, каталог обладнання, розрахунок і DXF."""

from __future__ import annotations

from typing import Any
from urllib.parse import quote

from fastapi import APIRouter
from fastapi.responses import Response
from pydantic import BaseModel

from .deps import twin

router = APIRouter()


class DrawingIn(BaseModel):
    name: str = "network"
    drawing: dict[str, Any]


class CatalogIn(BaseModel):
    kind: str
    name: str
    data: dict[str, Any]


class FitIn(BaseModel):
    kind: str
    points: list[list[float]]
    unit: str = "l/h"


class PointsIn(BaseModel):
    points: list[list[float]]


class EffectIn(BaseModel):
    drawing: dict
    field_id: str


@router.post("/network/elevation")
def elevation(body: PointsIn):
    """Висота над рівнем моря точок мережі на карті (Copernicus DEM, 90 м) — для перепадів у гідравліці."""
    return twin().networks.elevation(body.points)


@router.get("/network/spec")
def spec():
    return twin().networks.spec()


@router.get("/network/templates/{key}")
def template(key: str):
    return twin().networks.template(key)


@router.post("/network/analyze")
def analyze(drawing: dict[str, Any]):
    return twin().networks.analyze(drawing)


@router.post("/network/effect")
def effect(body: EffectIn):
    """Як схема змінить сезон: хвилини, втрати через нерівномірність, вода й витрати за сезон."""
    t = twin()
    return t.networks.effect(body.drawing, body.field_id, t.seasons)


@router.post("/network/layout")
def layout(drawing: dict[str, Any]):
    """«Упорядкувати»: блоки схеми розкладаються деревом від джерела."""
    from ..engine import flowsheet

    return flowsheet.layout({**drawing, "blocks": [dict(b) for b in drawing.get("blocks") or []]})


@router.post("/network/dxf")
def export_dxf(body: DrawingIn):
    svc = twin().networks
    filename = svc.dxf_name(body.name)
    return Response(
        svc.export_dxf(body.drawing),
        media_type="application/dxf",
        headers={"Content-Disposition": f"attachment; filename*=UTF-8''{quote(filename)}"},
    )


@router.get("/networks")
def networks():
    return twin().networks.list()


@router.post("/networks")
def save(body: DrawingIn, network_id: str | None = None):
    return twin().networks.save(body.name, body.drawing, network_id)


@router.get("/networks/{network_id}")
def get(network_id: str):
    return twin().networks.get(network_id)


@router.delete("/networks/{network_id}")
def delete(network_id: str):
    return twin().networks.delete(network_id)


@router.post("/networks/{network_id}/apply")
def apply(network_id: str):
    return twin().networks.apply(network_id)


@router.get("/catalog")
def catalog(kind: str | None = None):
    return twin().networks.catalog(kind)


@router.post("/catalog")
def save_item(body: CatalogIn, item_id: str | None = None):
    return twin().networks.save_catalog_item(body.kind, body.name, body.data, item_id)


@router.delete("/catalog/{item_id}")
def delete_item(item_id: str):
    return twin().networks.delete_catalog_item(item_id)


@router.post("/catalog/fit")
def fit(body: FitIn):
    return twin().networks.fit_preview(body.kind, body.points, body.unit)
