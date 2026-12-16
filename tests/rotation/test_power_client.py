"""
Тести клієнта NASA POWER (на зразку відповіді, без мережі). Запуск:  python -m pytest -q tests/test_nasa_power.py
Форму відповіді (properties.parameter → {ПАРАМЕТР: {YYYYMMDD: значення}}, fill −999) треба звірити
з реальним запитом: python scripts/check_sources.py
"""

from datetime import date

import numpy as np
import pytest

from rotation.sources import DataSources, SourceError  # noqa: E402


def _fake_response(start, end, params):
    days = (date(int(end[:4]), int(end[4:6]), int(end[6:])) - date(int(start[:4]), int(start[4:6]), int(start[6:]))).days + 1
    keys = [
        date.fromordinal(date(int(start[:4]), int(start[4:6]), int(start[6:])).toordinal() + i).strftime("%Y%m%d")
        for i in range(days)
    ]
    block = {p: {k: (-999.0 if (p == "GWETROOT" and i == 1) else 0.5 + i) for i, k in enumerate(keys)} for p in params}
    return {
        "properties": {"parameter": block},
        "parameters": {p: {"units": "fraction" if p.startswith("GWET") else "x"} for p in params},
    }


@pytest.fixture
def ds(tmp_path, monkeypatch):
    d = DataSources(str(tmp_path))
    calls = []

    def fake_get(url, params, ttl_s=3600, **kw):
        calls.append(params)
        return _fake_response(params["start"], params["end"], params["parameters"].split(","))

    monkeypatch.setattr(d, "_get", fake_get)
    d.calls = calls
    return d


def test_series_parses_and_masks_fill(ds):
    out = ds.nasa_power_series(49.23, 28.47, date(2024, 6, 1), date(2024, 6, 4), ["T2M", "GWETROOT"])
    assert len(out["dates"]) == 4 and out["dates"][0] == date(2024, 6, 1)
    assert np.isnan(out["GWETROOT"][1]) and np.isfinite(out["GWETROOT"][0])
    assert out["T2M"].tolist() == [0.5, 1.5, 2.5, 3.5]
    assert out["units"]["GWETROOT"] == "fraction"


def test_series_chunks_long_period_without_gaps(ds):
    out = ds.nasa_power_series(49.23, 28.47, date(2015, 1, 1), date(2024, 12, 31), ["T2M"], chunk_years=5)
    assert len(ds.calls) == 2  # 2015–2019 і 2020–2024
    assert len(out["dates"]) == 3653  # 10 років + 3 високосні дні (2016, 2020, 2024)
    assert out["dates"] == sorted(set(out["dates"]))


def test_series_error_on_empty_response(ds, monkeypatch):
    monkeypatch.setattr(ds, "_get", lambda *a, **k: {"messages": ["bad request"]})
    with pytest.raises(SourceError):
        ds.nasa_power_series(49.23, 28.47, date(2024, 6, 1), date(2024, 6, 4), ["T2M"])


def test_series_error_when_end_before_start(ds):
    with pytest.raises(SourceError):
        ds.nasa_power_series(49.23, 28.47, date(2024, 6, 4), date(2024, 6, 1))
