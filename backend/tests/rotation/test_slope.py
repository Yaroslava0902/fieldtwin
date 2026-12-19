"""Ухил, який принесла сторінка (Copernicus DEM через Open-Meteo з адреси користувача), сервер бере як є, у межах 0–100 %."""

from rotation.field_data import NasaClient


def test_slope_from_the_browser_is_used_without_network():
    data = NasaClient.__new__(NasaClient)  # джерел не потрібно: мережі в цьому режимі немає
    pct, label, source = data.slope(49.2, 28.5, dict(mode="dem", pct=3.4))
    assert pct == 3.4 and "Copernicus" in label and "error" not in source
    assert data.slope(49.2, 28.5, dict(mode="dem", pct=900))[0] == 100
