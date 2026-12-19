"""HydroBrain без реєстрації поля: одна форма — одна порада. Нічого не зберігається."""

from __future__ import annotations

import tempfile
from datetime import datetime, timedelta, timezone

from agrozone.errors import UserError
from hydrobrain import HydroBrain
from hydrobrain.sources import SourceError

from ..engine import crops, phenology
from ..engine.weather import demo_hourly
from ..engine.weather_sources import NeedBrowser


def advise(main: HydroBrain, inputs: dict, theta=None, depth_cm=20.0, as_of=None) -> dict:
    if inputs.get("crop") not in crops.databases.CROPS:
        raise UserError("crop_unknown", crop=inputs.get("crop"))
    with tempfile.TemporaryDirectory(prefix="hb-quick-") as tmp:
        brain = HydroBrain(tmp, sources=main.sources)
        brain._ml_core, brain._ml_core_note, brain._ml_loaded = main.ml_core, main._ml_core_note, True
        made = brain.create_field({k: v for k, v in inputs.items() if v not in (None, "")}, mode="beginner", name="quick")
        fid = made["field_id"]
        with brain.lock(fid):
            f = brain.load_field(fid)
            f["params"]["dvs_speed"] = phenology.field_speed(f["params"])
            brain._save(f)
        now = (as_of or datetime.now(timezone.utc) + timedelta(hours=1)).replace(minute=0, second=0, microsecond=0)
        P = brain.load_field(fid)["params"]
        if theta is not None:
            if not 1 <= float(theta) <= 70:
                raise UserError("number_range", field="theta", lo=1, hi=70)
            brain.add_sensor_reading(fid, float(theta), depth_cm=float(depth_cm), time=(now - timedelta(hours=1)).isoformat())
        demo = None
        try:
            weather = brain._weather(P, now - timedelta(days=61), int(P.get("horizon_h", 72))) if as_of is None else None
            if weather is None:
                raise SourceError("as_of")
            out = brain.recommend(fid, now=now, weather=weather)
        except NeedBrowser:
            raise
        except SourceError:
            wx = demo_hourly(float(P["lat"]), float(P["lon"]), now - timedelta(days=60), now + timedelta(hours=96),
                             float(P.get("alt") or 150.0))
            demo = wx.pop("_demo")
            out = brain.recommend(fid, now=now, weather=wx)
        out.pop("field_id", None)
        out["weather_source"] = demo or dict(kind="live", provider=getattr(main.sources, "last_provider", "open-meteo"))
        return out
