"""ML-лабораторія: збережені результати і запуск розрахунку у фоні (один за раз)."""

from __future__ import annotations

import json
import os
import threading

from fastapi import APIRouter
from pydantic import BaseModel, Field

from agrozone.errors import NotFound, UserError

from ..engine import ml_lab

router = APIRouter()
_job = dict(running=False, log=[], error=None)
_job_lock = threading.Lock()


class RunIn(BaseModel):
    h: int = Field(default=1, ge=1, le=2)
    quick: bool = True


def _path(h, quick):
    return ml_lab.OUT / f"ml_results_h{h}{'_quick' if quick else ''}.json"


@router.get("/ml/results")
def results(h: int = 1, quick: bool = False):
    """Повний розрахунок, якщо є (або швидкий, якщо попросили / повного ще немає)."""
    for q in (True, False) if quick else (False, True):
        if _path(h, q).exists():
            return json.loads(_path(h, q).read_text(encoding="utf-8"))
    raise NotFound("ml_results", f"h{h}")


@router.get("/ml/status")
def status():
    """Стан фонового розрахунку, а також чи можна рахувати тут (scikit-learn) і для яких горизонтів є збережені результати."""
    saved = [h for h in (1, 2) if _path(h, False).exists() or _path(h, True).exists()]
    available = not ml_lab.SKLEARN_ERROR
    return dict(running=_job["running"], log=_job["log"][-8:], error=_job["error"], available=available, saved=saved)


@router.post("/ml/run")
def run(body: RunIn = RunIn()):
    if ml_lab.SKLEARN_ERROR:
        raise UserError("ml_unavailable")
    if os.environ.get("FIELDTWIN_PUBLIC") == "1":  # навчання займає весь процесор кілька хвилин і спільне для всіх
        raise UserError("ml_public_off")
    with _job_lock:
        if _job["running"]:
            return status()
        _job.update(running=True, log=[dict(code="ml_start")], error=None)

    def work():
        try:
            res = ml_lab.run(body.h, body.quick, progress=_job["log"].append)
            _path(body.h, body.quick).write_text(json.dumps(res, ensure_ascii=False, indent=1), encoding="utf-8")
        except Exception as e:  # noqa: BLE001 — будь-яку помилку фонового розрахунку показуємо в інтерфейсі
            _job["error"] = str(e)[:300]
        finally:
            _job["running"] = False

    threading.Thread(target=work, daemon=True).start()
    return status()
