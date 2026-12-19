"""Анонімні приватні сесії: у кожного відвідувача свої ділянки, журнал і кеш погоди.

Ключ сесії — випадкові 128 біт у cookie (HttpOnly, SameSite=Lax). Каталог даних названо хешем ключа, тож із назв тек на диску
ключ не відновити. Облікових записів немає: хто очистить cookie, втратить доступ, якщо не збереже копію.

Диск сервера може бути тимчасовим, тому сторінка тримає копію сесії у своєму браузері (dump/load нижче) і відновлює її,
якщо сервер перезапустився. Копія — лише JSON: ані SQLite-файлів, ані моделей joblib від користувача сервер не відкриває.
"""

from __future__ import annotations

import hashlib
import json
import os
import re
import secrets
import shutil
import threading
import time
from collections import OrderedDict
from contextvars import ContextVar
from pathlib import Path

from agrozone.errors import UserError

from .container import Twin, build
from .engine import crops

COOKIE = "ft_session"
_KEY = re.compile(r"[0-9a-f]{32}")
_ID = re.compile(r"[A-Za-z0-9_-]{1,64}")
MAX_OPEN = 48  # стільки сесій тримаємо в пам'яті одночасно; решта — на диску
KEEP_DAYS = 90
MAX_ROWS = 20000
TABLES = {  # таблиця → дозволені колонки копії
    "plots": ("id", "name", "lat", "lon", "polygon", "area_m2", "created_at", "kind", "farm_id", "greenhouse"),
    "seasons": ("field_id", "plot_id", "year", "crop", "created_at", "meta"),
    "entries": ("id", "field_id", "kind", "time", "payload", "source", "status", "void_reason", "voided_at", "created_at", "rev",
                "history"),
    "farms": ("id", "name", "data", "created_at"),
    "networks": ("id", "name", "data", "created_at", "updated_at"),
    "catalog": ("id", "kind", "name", "data", "created_at"),
    "custom_crops": ("id", "name_uk", "base", "params", "changed", "created_at"),
    "calibrations": ("id", "field_id", "kind", "created_at", "data", "accepted", "active"),
    "rotation_plans": ("plot_id", "plan", "summary", "created_at"),
}
NUMBERS = {"lat", "lon", "area_m2", "year", "rev", "accepted", "active"}
JSON_COLUMNS = {"polygon", "greenhouse", "meta", "payload", "history", "data", "params", "changed", "plan", "summary"}

current: ContextVar[dict | None] = ContextVar("fieldtwin_session", default=None)


def new_key() -> str:
    return secrets.token_hex(16)


def valid_key(key) -> bool:
    return isinstance(key, str) and _KEY.fullmatch(key) is not None


class Sessions:
    def __init__(self, data_dir, offline=False, adopt=False):
        self.root, self.offline, self.adopt = Path(data_dir), offline, adopt
        self._open: OrderedDict[str, Twin] = OrderedDict()
        self._lock = threading.Lock()
        self._sweep()

    def _dir(self, key: str) -> Path:
        return self.root / "sessions" / hashlib.sha256(key.encode()).hexdigest()[:40]

    def get(self, key: str) -> Twin:
        with self._lock:
            if key in self._open:
                self._open.move_to_end(key)
                return self._open[key]
            folder = self._dir(key)
            if not folder.exists():
                folder.mkdir(parents=True)
                self._adopt_legacy(folder)
            os.utime(folder)
            twin = build(folder, offline=self.offline, shared_cache=self.root / "cache")
            self._open[key] = twin
            while len(self._open) > MAX_OPEN:
                self._open.popitem(last=False)
            return twin

    def _adopt_legacy(self, folder: Path) -> None:
        """Локальний запуск (run.py): ділянки з версій до 2.3 переходять до першої сесії на цьому комп'ютері."""
        old = self.root / "twin.sqlite"
        if not self.adopt or not old.exists():
            return
        for name in ("twin.sqlite", "twin.sqlite-wal", "twin.sqlite-shm", "fields"):
            if (self.root / name).exists():
                shutil.move(str(self.root / name), str(folder / name))

    def _sweep(self) -> None:
        base = self.root / "sessions"
        if not base.is_dir():
            return
        for folder in base.iterdir():
            if folder.is_dir() and time.time() - folder.stat().st_mtime > KEEP_DAYS * 86400:
                shutil.rmtree(folder, ignore_errors=True)


# ---------------------------------------------------------------------- копія сесії
def is_empty(twin: Twin) -> bool:
    return not twin.store.plots() and not twin.store.networks()


def dump(twin: Twin) -> dict:
    tables = {}
    for table, cols in TABLES.items():
        rows = twin.store._all(f"SELECT {','.join(cols)} FROM {table}")  # noqa: S608 — назви з константи TABLES
        tables[table] = [dict(r) for r in rows]
    fields = {}
    for s in tables["seasons"]:
        try:
            f = twin.brain.load_field(s["field_id"])
        except (OSError, ValueError):
            continue
        f.pop("ml_local", None)  # донавчена модель — файл joblib, у копію він не входить
        fields[s["field_id"]] = f
    return dict(format="fieldtwin-session", version=1, tables=tables, fields=fields)


def load(twin: Twin, data: dict) -> dict:
    """Замінити вміст сесії копією. Усе перевіряється до першого запису; помилка не псує наявних даних."""
    try:
        clean, fields = _validated(data)
    except (AttributeError, KeyError, TypeError, ValueError, OverflowError) as e:
        raise UserError("backup_invalid") from e
    store, brain = twin.store, twin.brain
    for fid in brain.list_fields():
        os.remove(brain._path(fid))
    with store._lock:
        try:
            for table, cols in TABLES.items():
                store._db.execute(f"DELETE FROM {table}")  # noqa: S608
                marks = ",".join("?" * len(cols))
                store._db.executemany(f"INSERT INTO {table}({','.join(cols)}) VALUES({marks})",  # noqa: S608
                                      [tuple(r[c] for c in cols) for r in clean[table]])
            store._db.commit()
        except Exception:
            store._db.rollback()
            raise UserError("backup_invalid") from None
    crops.load_custom(store)
    for s in clean["seasons"]:
        f = dict(fields[s["field_id"]])
        f.pop("ml_local", None)
        brain._save(f)
    twin.seasons._cache.clear()
    return dict(plots=len(clean["plots"]), seasons=len(clean["seasons"]), entries=len(clean["entries"]))


def _validated(data) -> tuple[dict, dict]:
    if not isinstance(data, dict) or data.get("format") != "fieldtwin-session" or data.get("version") != 1:
        raise UserError("backup_invalid")
    tables, fields = data.get("tables"), data.get("fields")
    if not isinstance(tables, dict) or not isinstance(fields, dict) or sum(len(v) for v in tables.values()) > MAX_ROWS:
        raise UserError("backup_invalid")
    clean = {t: [_row(t, r) for r in tables.get(t) or []] for t in TABLES}
    for c in clean["custom_crops"]:
        if not c["id"].startswith("custom_") or c["base"] not in crops.databases.CROPS or c["base"].startswith("custom_"):
            raise UserError("backup_invalid")
        params = crops._clean(json.loads(c["params"]))
        c["params"] = json.dumps({k: list(v) if isinstance(v, tuple) else v for k, v in params.items()})
    own = {c["id"] for c in clean["custom_crops"]}
    known = {c for c in crops.databases.CROPS if not c.startswith("custom_")} | own
    for fid, f in fields.items():
        crop = (f.get("params") or {}).get("crop") if isinstance(f, dict) else None
        if not _ID.fullmatch(str(fid)) or crop not in known or f.get("field_id") != fid:
            raise UserError("backup_invalid")
    clean["seasons"] = [s for s in clean["seasons"] if s["field_id"] in fields]
    return clean, fields


def _row(table, raw) -> dict:
    if not isinstance(raw, dict):
        raise UserError("backup_invalid")
    out = {}
    for c in TABLES[table]:
        v = raw.get(c)
        if v is not None and not isinstance(v, (str, int, float)):
            raise UserError("backup_invalid")
        if (c == "id" or c.endswith("_id")) and v is not None and not _ID.fullmatch(str(v)):
            raise UserError("backup_invalid")
        if c in NUMBERS and v is not None and not isinstance(v, (int, float)):
            raise UserError("backup_invalid")
        if c in JSON_COLUMNS and v is not None:
            try:
                json.loads(v)
            except (TypeError, ValueError):
                raise UserError("backup_invalid") from None
        out[c] = v
    return out
