"""Журнал сезону і імпорт спостережень."""

from __future__ import annotations

from typing import Any, Literal

from fastapi import APIRouter
from fastapi.responses import PlainTextResponse
from pydantic import BaseModel

from ..engine.plant import PHENO
from ..services import data_import
from .deps import twin

router = APIRouter()


class EntryIn(BaseModel):
    kind: str
    time: str | None = None
    payload: dict[str, Any] = {}
    source: Literal["manual", "scan"] = "manual"  # «скан» — висота, виміряна зі скану в 3D-вкладці


class EditIn(BaseModel):
    time: str | None = None
    payload: dict[str, Any] | None = None


class VoidIn(BaseModel):
    reason: str | None = None


class CsvIn(BaseModel):
    text: str
    dry_run: bool = False


@router.get("/seasons/{field_id}/journal")
def entries(field_id: str, include_voided: bool = True):
    return twin().journal.timeline(field_id, include_voided)


@router.post("/seasons/{field_id}/journal")
def add_entry(field_id: str, body: EntryIn):
    return twin().journal.add(field_id, body.kind, body.time, body.payload, source=body.source)


@router.patch("/journal/{entry_id}")
def edit_entry(entry_id: str, body: EditIn):
    return twin().journal.edit(entry_id, body.time, body.payload)


@router.post("/journal/{entry_id}/void")
def void_entry(entry_id: str, body: VoidIn = VoidIn()):
    return twin().journal.void(entry_id, body.reason)


@router.post("/journal/{entry_id}/restore")
def restore_entry(entry_id: str):
    return twin().journal.restore(entry_id)


@router.get("/phenology-codes")
def phenology_codes():
    return list(PHENO)


@router.post("/seasons/{field_id}/import")
def import_csv(field_id: str, body: CsvIn):
    return twin().imports.csv(field_id, body.text, body.dry_run)


@router.get("/csv-template", response_class=PlainTextResponse)
def csv_template():
    return data_import.template()


@router.get("/csv-example", response_class=PlainTextResponse)
def csv_example():
    return data_import.example()


@router.post("/seasons/{field_id}/modis")
def modis(field_id: str):
    return twin().imports.modis_ndvi(field_id)
