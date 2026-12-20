"""Сховище двійника (SQLite): журнал подій — джерело правди, а також ділянки, сезони, схеми поливу, каталоги
обладнання, версії калібрувань і плани сівозміни.

Ділянка (plot) — місце на землі: координати, контур, площа. Сезон — одна культура на ділянці в одному році;
технічно це поле HydroBrain (його файл стану) з тим самим ідентифікатором. Записи журналу належать сезону.
Запис журналу ніколи не видаляється фізично: «void» ставить статус voided (його можна відновити), «edit» зберігає
попередні версії в history.
"""

from __future__ import annotations

import json
import sqlite3
import threading
import uuid
from datetime import datetime, timezone
from pathlib import Path

# тип запису → яка частина двійника його використовує: water — водний баланс, plant — рослина, None — лише журнал
ENTRY_KINDS = {
    "sensor": "water",
    "irrigation": "water",
    "fertilizer": "water",
    "rain": "water",
    "ndvi": "plant",
    "cover": "plant",
    "phenology": "plant",
    "height": "plant",
    "yield": "plant",
    "frost": "plant",
    "health": "water",
    "note": None,
}

_SCHEMA = """
CREATE TABLE IF NOT EXISTS entries(
  id TEXT PRIMARY KEY, field_id TEXT NOT NULL, kind TEXT NOT NULL, time TEXT NOT NULL,
  payload TEXT NOT NULL, source TEXT NOT NULL DEFAULT 'manual', status TEXT NOT NULL DEFAULT 'active',
  void_reason TEXT, voided_at TEXT, created_at TEXT NOT NULL, rev INTEGER NOT NULL DEFAULT 1,
  history TEXT NOT NULL DEFAULT '[]');
CREATE INDEX IF NOT EXISTS ix_entries_field ON entries(field_id, time);
CREATE TABLE IF NOT EXISTS plots(
  id TEXT PRIMARY KEY, name TEXT NOT NULL, lat REAL NOT NULL, lon REAL NOT NULL, polygon TEXT,
  area_m2 REAL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS seasons(
  field_id TEXT PRIMARY KEY, plot_id TEXT NOT NULL, year INTEGER NOT NULL, crop TEXT NOT NULL,
  created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS ix_seasons_plot ON seasons(plot_id, year);
CREATE TABLE IF NOT EXISTS rotation_plans(
  plot_id TEXT PRIMARY KEY, plan TEXT NOT NULL, summary TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS custom_crops(
  id TEXT PRIMARY KEY, name_uk TEXT NOT NULL, base TEXT NOT NULL, params TEXT NOT NULL,
  changed TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS networks(
  id TEXT PRIMARY KEY, name TEXT NOT NULL, data TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS catalog(
  id TEXT PRIMARY KEY, kind TEXT NOT NULL, name TEXT NOT NULL, data TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS calibrations(
  id TEXT PRIMARY KEY, field_id TEXT NOT NULL, kind TEXT NOT NULL, created_at TEXT NOT NULL,
  data TEXT NOT NULL, accepted INTEGER NOT NULL, active INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS ix_cal_field ON calibrations(field_id, kind, created_at);
CREATE TABLE IF NOT EXISTS farms(
  id TEXT PRIMARY KEY, name TEXT NOT NULL, data TEXT NOT NULL DEFAULT '{}', created_at TEXT NOT NULL);
"""
# нові колонки старих таблиць (бази попередніх версій оновлюються на місці)
_MIGRATIONS = {
    "plots": [("kind", "TEXT NOT NULL DEFAULT 'field'"), ("farm_id", "TEXT"), ("greenhouse", "TEXT")],
    "seasons": [("meta", "TEXT NOT NULL DEFAULT '{}'")],
}
PLOT_KINDS = ("field", "orchard", "greenhouse")


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def to_utc_iso(value) -> str:
    """ISO 8601 → UTC. Час без зони вважаємо UTC (інтерфейс надсилає зі зоною)."""
    if value in (None, ""):
        return now_iso()
    dt = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc).isoformat()


def _new_id(n=12) -> str:
    return uuid.uuid4().hex[:n]


class Store:
    def __init__(self, path):
        self.path = Path(path)
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self._lock = threading.RLock()
        self._db = sqlite3.connect(str(self.path), check_same_thread=False)
        self._db.row_factory = sqlite3.Row
        with self._lock:
            self._db.executescript(_SCHEMA)
            for table, cols in _MIGRATIONS.items():
                have = {r[1] for r in self._db.execute(f"PRAGMA table_info({table})")}
                for name, decl in cols:
                    if name not in have:
                        self._db.execute(f"ALTER TABLE {table} ADD COLUMN {name} {decl}")
            self._db.commit()

    # ---------------------------------------------------------------- низький рівень
    def _exec(self, sql, args=()):
        with self._lock:
            self._db.execute(sql, args)
            self._db.commit()

    def _one(self, sql, args=()):
        with self._lock:
            return self._db.execute(sql, args).fetchone()

    def _all(self, sql, args=()):
        with self._lock:
            return self._db.execute(sql, args).fetchall()

    # ---------------------------------------------------------------- журнал
    @staticmethod
    def _entry(row) -> dict:
        d = dict(row)
        d["payload"] = json.loads(d["payload"])
        d["history"] = json.loads(d["history"])
        d["model"] = ENTRY_KINDS.get(d["kind"])
        d["used_by_model"] = d["model"] is not None
        return d

    def add_entry(self, field_id, kind, time, payload, source="manual") -> dict:
        if kind not in ENTRY_KINDS:
            raise ValueError(f"Невідомий тип запису: {kind!r}")
        eid = _new_id()
        self._exec(
            "INSERT INTO entries(id,field_id,kind,time,payload,source,created_at) VALUES(?,?,?,?,?,?,?)",
            (eid, field_id, kind, to_utc_iso(time), json.dumps(payload, ensure_ascii=False), source, now_iso()),
        )
        return self.entry(eid)

    def entry(self, eid) -> dict:
        row = self._one("SELECT * FROM entries WHERE id=?", (eid,))
        if row is None:
            raise KeyError(eid)
        return self._entry(row)

    def entries(self, field_id, include_voided=True, kind=None) -> list[dict]:
        sql, args = "SELECT * FROM entries WHERE field_id=?", [field_id]
        if not include_voided:
            sql += " AND status='active'"
        if kind:
            sql += " AND kind=?"
            args.append(kind)
        rows = [self._entry(r) for r in self._all(sql + " ORDER BY time, created_at", args)]
        season = self._one("SELECT * FROM seasons WHERE field_id=?", (field_id,))
        as_of = season and (self._season(season).get("meta") or {}).get("as_of")  # ділянка-приклад: пізніших записів ще «не було»
        return [e for e in rows if to_utc_iso(e["time"]) <= to_utc_iso(as_of)] if as_of else rows

    def active_entries(self, field_id) -> list[dict]:
        return self.entries(field_id, include_voided=False)

    def void_entry(self, eid, reason=None) -> dict:
        if self.entry(eid)["status"] != "voided":
            self._exec("UPDATE entries SET status='voided', void_reason=?, voided_at=? WHERE id=?", (reason, now_iso(), eid))
        return self.entry(eid)

    def restore_entry(self, eid) -> dict:
        self.entry(eid)
        self._exec("UPDATE entries SET status='active', void_reason=NULL, voided_at=NULL WHERE id=?", (eid,))
        return self.entry(eid)

    def edit_entry(self, eid, time=None, payload=None) -> dict:
        """Нова ревізія запису: попередня версія лишається в history; payload замінюється повністю."""
        e = self.entry(eid)
        snapshot = dict(rev=e["rev"], time=e["time"], payload=e["payload"], at=now_iso())
        self._exec(
            "UPDATE entries SET time=?, payload=?, rev=rev+1, history=? WHERE id=?",
            (
                to_utc_iso(time) if time else e["time"],
                json.dumps(payload or {}, ensure_ascii=False),
                json.dumps(e["history"] + [snapshot], ensure_ascii=False),
                eid,
            ),
        )
        return self.entry(eid)

    def set_hidden(self, eid, key, value) -> None:
        """Службові дані моделі (напр. _learn) — не показуються користувачу й не створюють ревізію."""
        payload = dict(self.entry(eid)["payload"], **{key: value})
        self._exec("UPDATE entries SET payload=? WHERE id=?", (json.dumps(payload, ensure_ascii=False), eid))

    def fingerprint(self, field_id) -> str:
        """Відбиток журналу й активних калібрувань сезону (ключ кешу розрахунків)."""
        rows = self._all("SELECT id,rev,status,time FROM entries WHERE field_id=? ORDER BY id", (field_id,))
        cal = self._all("SELECT id FROM calibrations WHERE field_id=? AND active=1 ORDER BY id", (field_id,))
        return json.dumps([list(r) for r in rows] + [list(c) for c in cal])

    # ---------------------------------------------------------------- ділянки й сезони
    @staticmethod
    def _plot(row) -> dict:
        d = dict(row)
        d["polygon"] = json.loads(d["polygon"]) if d["polygon"] else None
        d["greenhouse"] = json.loads(d["greenhouse"]) if d.get("greenhouse") else None
        return d

    def add_plot(self, name, lat, lon, area_m2=None, polygon=None, kind="field", farm_id=None) -> dict:
        pid = _new_id(10)
        self._exec(
            "INSERT INTO plots(id,name,lat,lon,polygon,area_m2,created_at,kind,farm_id) VALUES(?,?,?,?,?,?,?,?,?)",
            (pid, name, lat, lon, json.dumps(polygon) if polygon else None, area_m2, now_iso(), kind or "field", farm_id),
        )
        return self.plot(pid)

    def delete_plot(self, pid) -> None:
        self._exec("DELETE FROM seasons WHERE plot_id=?", (pid,))
        self._exec("DELETE FROM rotation_plans WHERE plot_id=?", (pid,))
        self._exec("DELETE FROM plots WHERE id=?", (pid,))

    def delete_season(self, field_id) -> None:
        self._exec("DELETE FROM seasons WHERE field_id=?", (field_id,))
        self._exec("DELETE FROM entries WHERE field_id=?", (field_id,))
        self._exec("DELETE FROM calibrations WHERE field_id=?", (field_id,))

    # ---------------------------------------------------------------- господарства (кілька ділянок разом)
    def add_farm(self, name, data=None) -> dict:
        fid = _new_id(10)
        self._exec("INSERT INTO farms(id,name,data,created_at) VALUES(?,?,?,?)", (fid, name, json.dumps(data or {}), now_iso()))
        return self.farm(fid)

    def farm(self, fid) -> dict:
        row = self._one("SELECT * FROM farms WHERE id=?", (fid,))
        if row is None:
            raise KeyError(fid)
        d = dict(row)
        d["data"] = json.loads(d["data"] or "{}")
        return d

    def farms(self) -> list[dict]:
        return [self.farm(r["id"]) for r in self._all("SELECT id FROM farms ORDER BY created_at")]

    def update_farm(self, fid, name=None, data=None) -> dict:
        if name is not None:
            self._exec("UPDATE farms SET name=? WHERE id=?", (name, fid))
        if data is not None:
            self._exec("UPDATE farms SET data=? WHERE id=?", (json.dumps(data), fid))
        return self.farm(fid)

    def delete_farm(self, fid) -> None:
        self._exec("UPDATE plots SET farm_id=NULL WHERE farm_id=?", (fid,))
        self._exec("DELETE FROM farms WHERE id=?", (fid,))

    def plot(self, pid) -> dict:
        row = self._one("SELECT * FROM plots WHERE id=?", (pid,))
        if row is None:
            raise KeyError(pid)
        return self._plot(row)

    def plots(self) -> list[dict]:
        return [self._plot(r) for r in self._all("SELECT * FROM plots ORDER BY created_at")]

    def update_plot(self, pid, **fields) -> dict:
        allowed = {"name", "lat", "lon", "polygon", "area_m2", "kind", "farm_id", "greenhouse"}
        for key, value in fields.items():
            if key not in allowed:
                raise ValueError(f"Поле ділянки {key!r} не змінюється")
            self._exec(f"UPDATE plots SET {key}=? WHERE id=?", (json.dumps(value) if key == "polygon" else value, pid))
        return self.plot(pid)

    def add_season(self, field_id, plot_id, year, crop, meta=None) -> dict:
        self._exec(
            "INSERT OR REPLACE INTO seasons(field_id,plot_id,year,crop,created_at,meta) VALUES(?,?,?,?,?,?)",
            (field_id, plot_id, int(year), crop, now_iso(), json.dumps(meta or {}, ensure_ascii=False)),
        )
        return self.season(field_id)

    def update_season_meta(self, field_id, **changes) -> dict:
        meta = self.season(field_id)["meta"]
        for k, v in changes.items():
            if v is None:
                meta.pop(k, None)
            else:
                meta[k] = v
        self._exec("UPDATE seasons SET meta=? WHERE field_id=?", (json.dumps(meta, ensure_ascii=False), field_id))
        return self.season(field_id)

    def update_season(self, field_id, year=None, crop=None) -> dict:
        if year is not None:
            self._exec("UPDATE seasons SET year=? WHERE field_id=?", (int(year), field_id))
        if crop is not None:
            self._exec("UPDATE seasons SET crop=? WHERE field_id=?", (crop, field_id))
        return self.season(field_id)

    @staticmethod
    def _season(row) -> dict:
        d = dict(row)
        try:
            d["meta"] = json.loads(d.get("meta") or "{}")
        except ValueError:
            d["meta"] = {}
        return d

    def season(self, field_id) -> dict:
        row = self._one("SELECT * FROM seasons WHERE field_id=?", (field_id,))
        if row is None:
            raise KeyError(field_id)
        return self._season(row)

    def seasons(self, plot_id=None) -> list[dict]:
        if plot_id:
            return [self._season(r) for r in self._all("SELECT * FROM seasons WHERE plot_id=? ORDER BY year", (plot_id,))]
        return [self._season(r) for r in self._all("SELECT * FROM seasons ORDER BY plot_id, year")]

    # ---------------------------------------------------------------- план сівозміни
    def save_rotation_plan(self, plot_id, plan, summary) -> dict:
        self._exec(
            "INSERT OR REPLACE INTO rotation_plans(plot_id,plan,summary,created_at) VALUES(?,?,?,?)",
            (plot_id, json.dumps(plan, ensure_ascii=False), json.dumps(summary, ensure_ascii=False), now_iso()),
        )
        return self.rotation_plan(plot_id)

    def rotation_plan(self, plot_id):
        row = self._one("SELECT * FROM rotation_plans WHERE plot_id=?", (plot_id,))
        if row is None:
            return None
        return dict(
            plot_id=row["plot_id"], plan=json.loads(row["plan"]), summary=json.loads(row["summary"]), created_at=row["created_at"]
        )

    # ---------------------------------------------------------------- культури користувача
    def save_crop(self, cid, name_uk, base, params, changed) -> None:
        self._exec(
            "INSERT OR REPLACE INTO custom_crops(id,name_uk,base,params,changed,created_at) VALUES(?,?,?,?,?,?)",
            (cid, name_uk, base, json.dumps(params), json.dumps(changed), now_iso()),
        )

    def custom_crops(self) -> list[dict]:
        return [
            dict(
                id=r["id"], name_uk=r["name_uk"], base=r["base"], params=json.loads(r["params"]), changed=json.loads(r["changed"])
            )
            for r in self._all("SELECT * FROM custom_crops ORDER BY created_at")
        ]

    # ---------------------------------------------------------------- схеми поливу
    def save_network(self, nid, name, data) -> dict:
        nid = nid or _new_id(10)
        old = self._one("SELECT created_at FROM networks WHERE id=?", (nid,))
        self._exec(
            "INSERT OR REPLACE INTO networks(id,name,data,created_at,updated_at) VALUES(?,?,?,?,?)",
            (nid, name, json.dumps(data, ensure_ascii=False), old[0] if old else now_iso(), now_iso()),
        )
        return self.network(nid)

    def network(self, nid) -> dict:
        row = self._one("SELECT * FROM networks WHERE id=?", (nid,))
        if row is None:
            raise KeyError(nid)
        return dict(
            id=row["id"],
            name=row["name"],
            data=json.loads(row["data"]),
            created_at=row["created_at"],
            updated_at=row["updated_at"],
        )

    def networks(self) -> list[dict]:
        return [dict(r) for r in self._all("SELECT id,name,updated_at FROM networks ORDER BY updated_at DESC")]

    def delete_network(self, nid) -> None:
        self.network(nid)
        self._exec("DELETE FROM networks WHERE id=?", (nid,))

    # ---------------------------------------------------------------- каталог обладнання користувача
    def save_catalog_item(self, item_id, kind, name, data) -> dict:
        item_id = item_id or _new_id(10)
        self._exec(
            "INSERT OR REPLACE INTO catalog(id,kind,name,data,created_at) VALUES(?,?,?,?,?)",
            (item_id, kind, name, json.dumps(data, ensure_ascii=False), now_iso()),
        )
        return self.catalog_item(item_id)

    def catalog_item(self, item_id) -> dict:
        row = self._one("SELECT * FROM catalog WHERE id=?", (item_id,))
        if row is None:
            raise KeyError(item_id)
        return dict(id=row["id"], kind=row["kind"], name=row["name"], data=json.loads(row["data"]), custom=True)

    def catalog_items(self, kind=None) -> list[dict]:
        sql, args = "SELECT id FROM catalog", ()
        if kind:
            sql, args = sql + " WHERE kind=?", (kind,)
        return [self.catalog_item(r[0]) for r in self._all(sql + " ORDER BY created_at", args)]

    def delete_catalog_item(self, item_id) -> None:
        self.catalog_item(item_id)
        self._exec("DELETE FROM catalog WHERE id=?", (item_id,))

    # ---------------------------------------------------------------- калібрування
    def add_calibration(self, field_id, kind, data, accepted) -> dict:
        cid = _new_id(10)
        with self._lock:
            if accepted:
                self._db.execute("UPDATE calibrations SET active=0 WHERE field_id=? AND kind=?", (field_id, kind))
            self._db.execute(
                "INSERT INTO calibrations(id,field_id,kind,created_at,data,accepted,active) VALUES(?,?,?,?,?,?,?)",
                (cid, field_id, kind, now_iso(), json.dumps(data, ensure_ascii=False), int(accepted), int(accepted)),
            )
            self._db.commit()
        return self.calibration(cid)

    def calibration(self, cid) -> dict:
        row = self._one("SELECT * FROM calibrations WHERE id=?", (cid,))
        if row is None:
            raise KeyError(cid)
        return dict(
            id=row["id"],
            field_id=row["field_id"],
            kind=row["kind"],
            created_at=row["created_at"],
            data=json.loads(row["data"]),
            accepted=bool(row["accepted"]),
            active=bool(row["active"]),
        )

    def calibrations(self, field_id, kind=None) -> list[dict]:
        sql, args = "SELECT id FROM calibrations WHERE field_id=?", [field_id]
        if kind:
            sql += " AND kind=?"
            args.append(kind)
        return [self.calibration(r[0]) for r in self._all(sql + " ORDER BY created_at DESC", args)]

    def active_calibration(self, field_id, kind):
        row = self._one(
            "SELECT id FROM calibrations WHERE field_id=? AND kind=? AND active=1 ORDER BY created_at DESC LIMIT 1",
            (field_id, kind),
        )
        return self.calibration(row[0]) if row else None

    def set_calibration_active(self, cid, active: bool) -> dict:
        c = self.calibration(cid)
        with self._lock:
            if active:
                self._db.execute("UPDATE calibrations SET active=0 WHERE field_id=? AND kind=?", (c["field_id"], c["kind"]))
            self._db.execute("UPDATE calibrations SET active=? WHERE id=?", (int(active), cid))
            self._db.commit()
        return self.calibration(cid)
