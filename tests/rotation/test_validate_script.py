"""The validation script finds a known weather signal in synthetic 'real' yields (no network)."""

import importlib.util
import math
from pathlib import Path

import numpy as np

from rotation import physics as ap
from tests.rotation.synthetic_climate import synthetic_power

spec = importlib.util.spec_from_file_location("validate_yields", Path(__file__).parents[2] / "scripts" / "validate_yields.py")
vy = importlib.util.module_from_spec(spec)
spec.loader.exec_module(vy)


class FakeClient:
    cl = ap.climate_from_power(synthetic_power(), 49.4, 120)

    def climate(self, lat, lon):
        return self.cl, {}

    def soil(self, lat, lon, spec):
        return ap.Soil(sand=20, clay=30, om=3.5), {}


def test_validation_detects_weather_signal(tmp_path):
    c = FakeClient()
    ry, raw = vy.model_series(c, 49.4, 32.0, "maize", {"mode": "auto"}, "rainfed")
    rng = np.random.default_rng(0)
    group = [
        dict(crop="maize", year=y, y=(4 + 0.08 * (y - 1990)) * ry[y] / np.mean(list(ry.values())) * math.exp(rng.normal(0, 0.05)))
        for y in sorted(ry)
        if y >= 1990
    ]
    res = vy.analyse(group, ry, raw)
    assert res["r"] > 0.7 and res["p"] < 0.001
    assert res["trend_t_ha_per_yr"] > 0.02
    assert res["bad_hits"] >= res["bad_n"] // 2
    noise = [dict(g, y=4 * math.exp(rng.normal(0, 0.2))) for g in group]
    assert abs(vy.analyse(noise, ry, raw)["r"]) < 0.5
