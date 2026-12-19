"""Модель теплиці в браузері (gh_model.js) дає ті самі числа, що й серверна (engine/greenhouse.py)."""

import json
import shutil
import subprocess
from datetime import datetime, timedelta, timezone
from pathlib import Path

import numpy as np
import pytest

from twin.engine import greenhouse as gh

MODEL = Path(__file__).resolve().parents[3] / "frontend" / "public" / "static" / "twin" / "gh_model.js"
RUN = """
const fs = require("fs"); (0, eval)(fs.readFileSync(process.argv[1], "utf8"));
const jobs = JSON.parse(fs.readFileSync(0, "utf8"));
console.log(JSON.stringify({ covers: GH.COVERS, fields: GH.FIELDS, flags: GH.FLAGS, months: GH.MONTHS,
  days: GH.MONTHS.map((m, i) => GH.dayWeather({ ...m, month: i + 1, wind: 2, rh: 70 })),
  runs: jobs.map(({ wx, cfg }) => {
    const r = GH.simulate(wx, cfg), s = GH.summary(r, cfg);
    return { r, s, a: GH.advice(s, cfg) }; }) }));
"""
CASES = [
    dict(),
    dict(cover="glass2", shade_pct=40, vent_pct=30, fog=True, vent_c=24),
    dict(heating=True, screen=True, heat_night_c=18, heat_day_c=20, heat_w_m2=250, vent_pct=5),
    dict(heating=True, heat_w_m2=40, cover="poly", length_m=40, width_m=9, gutter_m=3, ridge_m=5, leak_ach=3),
    dict(auto_vent=False, vent_pct=0),
]


@pytest.mark.skipif(not shutil.which("node"), reason="потрібен Node.js")
def test_browser_model_equals_server_model():
    n = 24 * 6
    t0 = datetime(2025, 4, 1, tzinfo=timezone.utc)
    jobs, expected = [], []
    for base, kc in ((-8.0, 0.3), (8.0, 0.9), (24.0, 1.15)):
        h = np.arange(n)
        wx = dict(t=base + 7 * np.sin((h - 9) / 24 * 2 * np.pi), rh=70 - 25 * np.sin((h - 9) / 24 * 2 * np.pi), wind=1 + h % 5,
                  g=np.maximum(0, 850 * np.sin((h % 24 - 5) / 15 * np.pi)) * (h % 24 < 20) * (0.4 + 0.1 * (h // 24)))
        om = dict(times=[t0 + timedelta(hours=int(i)) for i in h], temperature_2m=wx["t"], relative_humidity_2m=wx["rh"],
                  wind_speed_10m=wx["wind"], shortwave_radiation=wx["g"])
        for raw in CASES:
            cfg = gh.normalize(raw)
            r = gh.simulate(om, cfg, kc)
            s = gh.summary(r, cfg)
            expected.append((r, s, gh.advice(s, cfg)))
            jobs.append(dict(wx=dict({k: [float(x) for x in v] for k, v in wx.items()}, kc=kc), cfg=cfg))
    p = subprocess.run(["node", "-e", RUN, str(MODEL)], input=json.dumps(jobs), capture_output=True, text=True, check=True)
    js = json.loads(p.stdout)
    assert js["covers"] == {k: dict(u=v["u"], tau=v["tau"]) for k, v in gh.COVERS.items()}
    assert {k: tuple(v) for k, v in js["fields"].items()} == gh.FIELDS and js["flags"] == gh.FLAGS
    for (r, s, adv), got in zip(expected, js["runs"], strict=True):
        for k in ("t", "rh", "vpd", "g_in", "eto", "etc", "vent", "ach", "heat", "fog", "cond", "t_soil"):
            # розміри в Python округлено до 0,1 м², звідси допуск
            np.testing.assert_allclose(got["r"][k], r[k], atol=max(0.02, 0.003 * float(np.abs(r[k]).max())), err_msg=k)
        for k, v in s.items():
            assert got["s"][k] == pytest.approx(v, rel=0.02, abs=0.6), k
        assert [a["code"] for a in got["a"]] == [a["code"] for a in adv]
    for m, day in zip(js["months"], js["days"], strict=True):
        assert max(day["t"]) == pytest.approx(m["tmax"]) and max(day["rh"]) <= 100 and min(day["g"]) == 0
    june, december = sum(js["days"][5]["g"]) * 0.0036, sum(js["days"][11]["g"]) * 0.0036
    assert 20 < june < 31 and 1 < december < 4  # МДж/м² за добу на широті 49°
