"""ML-лабораторія: збережені результати і запуск розрахунку у фоні (один за раз).

Навчання йде окремим процесом із найнижчим пріоритетом: сайт для інших відповідає й під час розрахунку. На спільному сервері
(FIELDTWIN_PUBLIC=1) доступний лише швидкий прогін: повний на чверті ядра тривав би близько пів години."""

from __future__ import annotations

import json
import os
import subprocess
import sys
import threading
from pathlib import Path

from fastapi import APIRouter
from pydantic import BaseModel, Field

from agrozone.errors import NotFound, UserError

from ..engine import ml_hybrid, ml_lab

router = APIRouter()
_job = dict(running=False, log=[], error=None)
_job_lock = threading.Lock()
BACKEND = Path(__file__).resolve().parents[2]


def _public() -> bool:
    return os.environ.get("FIELDTWIN_PUBLIC") == "1"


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


@router.get("/ml/hybrid")
def hybrid():
    """Збережені результати «фізика + дані» (python -m twin.engine.ml_hybrid) для сторінки /ml."""
    return json.loads(ml_hybrid.OUT.read_text(encoding="utf-8"))


@router.get("/ml/status")
def status():
    """Стан фонового розрахунку, а також чи можна рахувати тут (scikit-learn) і для яких горизонтів є збережені результати."""
    saved = [h for h in (1, 2) if _path(h, False).exists() or _path(h, True).exists()]
    available = not ml_lab.SKLEARN_ERROR
    return dict(running=_job["running"], log=_job["log"][-8:], error=_job["error"], available=available, saved=saved,
                full=available and not _public())


@router.post("/ml/run")
def run(body: RunIn = RunIn()):
    if ml_lab.SKLEARN_ERROR:
        raise UserError("ml_unavailable")
    if _public() and not body.quick:
        raise UserError("ml_public_off")
    with _job_lock:
        if _job["running"]:
            return status()
        if _public() and _path(body.h, True).exists():  # дані й зерно ті самі, тож повтор дав би ті самі числа
            return dict(status(), reused=True)
        _job.update(running=True, log=[dict(code="ml_start")], error=None)
    threading.Thread(target=_work, args=(body.h, body.quick), daemon=True).start()
    return status()


def _work(h: int, quick: bool) -> None:
    cmd = [sys.executable, "-W", "ignore", "-m", "twin.engine.ml_lab", str(h), "--json", *(["--quick"] if quick else [])]
    if os.name == "posix":
        cmd = ["nice", "-n", "15", *cmd]
    try:
        pipe = dict(stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, encoding="utf-8")
        with subprocess.Popen(cmd, cwd=BACKEND, **pipe) as p:
            tail = ""
            for line in p.stdout:
                try:
                    _job["log"].append(json.loads(line))
                except ValueError:  # не крок, а повідомлення бібліотеки чи помилка
                    tail = line.strip() or tail
        if p.returncode:
            _job["error"] = (tail or f"код {p.returncode}")[:300]
    except OSError as e:
        _job["error"] = str(e)[:300]
    finally:
        _job["running"] = False
