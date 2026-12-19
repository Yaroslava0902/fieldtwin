"""Господарство — кілька ділянок разом зі спільним джерелом води (свердловина, насос, водогін).

Черговість поливу на сьогодні: для поточного сезону кожної ділянки береться порада HydroBrain (фізика, як завжди);
ділянки, яким треба поливати, сортуються за терміновістю (спершу «поливати зараз», далі — більший ризик стресу)
і ставляться в чергу послідовно, бо джерело одне: тривалість = обсяг / подача джерела. Час розкладається
по дозволених годинах господарства; що не вмістилося — показується як нестача годин.
"""

from __future__ import annotations

import math
from datetime import datetime, timezone

from agrozone.errors import UserError
from hydrobrain.sources import SourceError

from ..engine.weather_sources import NeedBrowser

URGENCY = {"irrigate_now": 0, "postpone": 1, "measure": 2, "no_irrigation": 3}


def parse_hours(text: str) -> list[tuple[float, float]]:
    """«5-10, 18-22» → [(5, 10), (18, 22)] (години доби)."""
    out = []
    for part in str(text or "").replace(";", ",").split(","):
        part = part.strip()
        if not part:
            continue
        try:
            a, b = [float(x.replace(":30", ".5").strip()) for x in part.split("-")]
        except ValueError:
            raise UserError("hours_invalid", value=part) from None
        if not (0 <= a < b <= 24):
            raise UserError("hours_invalid", value=part)
        out.append((a, b))
    return sorted(out) or [(0.0, 24.0)]


def _hhmm(h: float) -> str:
    h = h % 24
    return f"{int(h):02d}:{int(round((h - int(h)) * 60)) % 60:02d}"


def _risk(adv: dict) -> float:
    r = adv.get("risk")
    if isinstance(r, (int, float)):
        return float(r)
    if isinstance(r, dict):
        vals = [float(v) for v in r.values() if isinstance(v, (int, float))]
        return max(vals) if vals else 0.0
    return 0.0


class FarmService:
    def __init__(self, store, fields, irrigation):
        self.store, self.fields, self.irrigation = store, fields, irrigation

    def current_season(self, plot_id):
        seasons = self.store.seasons(plot_id)
        if not seasons:
            return None
        year = datetime.now(timezone.utc).year
        same = [s for s in seasons if s["year"] == year]
        return (same or seasons)[-1]

    def schedule(self, farm_id) -> dict:
        farm = self.fields.farm(farm_id)
        cap = float((farm.get("data") or {}).get("capacity_m3_h") or 3.0)
        windows = parse_hours((farm.get("data") or {}).get("hours") or "5-10, 18-22")
        rows = []
        for plot in self.store.plots():
            if plot.get("farm_id") != farm_id:
                continue
            s = self.current_season(plot["id"])
            if s is None:
                continue
            row = dict(plot=plot["name"], plot_id=plot["id"], field_id=s["field_id"], season=s, area_m2=plot.get("area_m2"))
            try:
                adv = self.irrigation.advice(s["field_id"])
                gross = float((adv.get("amount") or {}).get("gross_mm") or 0.0) if adv["action"] == "irrigate_now" else 0.0
                row.update(action=adv["action"], gross_mm=round(gross, 1), risk=round(_risk(adv), 3),
                           volume_m3=round(gross * float(plot.get("area_m2") or 0) / 1000.0, 3))
            except NeedBrowser:
                raise
            except (SourceError, UserError, KeyError, ValueError) as e:
                row.update(action="measure", gross_mm=0.0, risk=0.0, volume_m3=0.0,
                           error=dict(code=getattr(e, "code", "source_unavailable")))
            rows.append(row)
        rows.sort(key=lambda r: (URGENCY.get(r["action"], 9), -r["risk"]))
        # послідовно по дозволених годинах
        slots = [list(w) for w in windows]
        k, cursor, busy, short = 0, slots[0][0], 0.0, 0.0
        for r in rows:
            need = r["volume_m3"] / cap if cap > 0 else 0.0
            if need <= 0:
                continue
            busy += need
            start = None
            while need > 1e-9 and k < len(slots):
                free = slots[k][1] - cursor
                if free <= 1e-9:
                    k += 1
                    cursor = slots[k][0] if k < len(slots) else cursor
                    continue
                take = min(free, need)
                start = cursor if start is None else start
                cursor += take
                need -= take
            if need > 1e-9:
                short += need
            r.update(start=_hhmm(start) if start is not None else None, end=_hhmm(cursor) if start is not None else None,
                     hours=round(r["volume_m3"] / cap, 2))
        total = sum(r["volume_m3"] for r in rows)
        return dict(farm=farm, capacity_m3_h=cap, windows=windows, rows=rows, total_m3=round(total, 3),
                    busy_h=round(busy, 2), short_h=round(short, 2), allowed_h=round(sum(b - a for a, b in windows), 2),
                    computed_at=datetime.now(timezone.utc).isoformat(), ceil_h=math.ceil(busy) if busy else 0)
