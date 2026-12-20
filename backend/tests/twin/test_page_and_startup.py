"""Сторінка «Мої дані поливу» і стійкість запуску."""

import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]


def test_data_page_is_served(client):
    r = client.get("/data")
    assert r.status_code == 200
    assert "/static/twin/data.js" in r.text and 'id="page"' in r.text
    assert client.get("/static/twin/data.js").status_code == 200


def test_journal_links_to_data_page(client):
    assert '"/data"' in client.get("/static/twin/journal.js").text


def test_three_projects_are_separate_and_credited(client):
    for page in ("/", "/twin", "/agrozone", "/hydrobrain", "/fields", "/data", "/greenhouse", "/ml"):
        html = client.get(page).text
        assert all(f'href="{u}"' in html for u in ("/twin", "/greenhouse", "/agrozone", "/hydrobrain")), page
    agrozone = client.get("/agrozone").text
    assert "Mykhailo Ivantsov" in agrozone and "NASA Space Apps" in agrozone
    assert "Mykhailo Ivantsov" not in client.get("/hydrobrain").text
    assert client.get("/rotation").text == agrozone  # старі посилання працюють


def test_app_starts_without_scikit_learn():
    """scikit-learn необов'язковий: без нього сервер піднімається, а ML-ядро й ML-лабораторія вимикаються."""
    code = ("import sys; sys.modules['sklearn'] = None\n"
            "import app, tempfile\n"
            "from twin.container import build\n"
            "t = build(tempfile.mkdtemp(), offline=True)\n"
            "assert t.brain.ml_core is None\n"
            "print('OK')")
    out = subprocess.run([sys.executable, "-c", code], cwd=ROOT, capture_output=True, text=True, timeout=120)
    assert out.returncode == 0 and "OK" in out.stdout, out.stderr


def test_ml_run_reports_missing_scikit_learn(client, monkeypatch):
    from twin.engine import ml_lab

    monkeypatch.setattr(ml_lab, "SKLEARN_ERROR", "No module named 'sklearn'")
    r = client.post("/api/twin/ml/run", json={})
    assert r.status_code == 400 and r.json()["code"] == "ml_unavailable"


def test_irrigation_entry_from_data_page_payloads(client, season):
    """Ті самі тіла запитів, що надсилає сторінка: норма в мм і обсяг у м³ (площа 250 м²)."""
    base = f"/api/twin/seasons/{season['field_id']}/journal"
    a = client.post(base, json=dict(kind="irrigation", time="2025-06-10T06:00:00+00:00", payload=dict(amount_mm=12)))
    payload = dict(volume_m3=2.5, note="30 хв × 5 м³/год")
    b = client.post(base, json=dict(kind="irrigation", time="2025-06-11T06:00:00+00:00", payload=payload))
    assert a.status_code == 200 and b.status_code == 200
    assert abs(b.json()["entry"]["payload"]["amount_mm"] - 10.0) < 1e-9
    eid = a.json()["entry"]["id"]
    assert client.post(f"/api/twin/journal/{eid}/void", json=dict(reason="помилка")).status_code == 200
    active = [e for e in client.get(base).json() if e["status"] == "active"]
    assert len(active) == 1


def test_rotation_page_calls_mounted_api(client):
    """Сторінка сівозміни звертається до API за тим самим префіксом, під яким його змонтовано (/api/rotation)."""
    import re

    js = client.get("/static/app.js").text
    prefix = re.search(r'const API = "([^"]+)"', js).group(1)
    for path in ("/crops", "/soils", "/params"):
        assert client.get(prefix + path).status_code == 200, prefix + path


def test_all_pages_share_template(client):
    """Шаблон (банер із фото, спільний підвал) — на всіх сторінках, а його стилі — у спільному base.css."""
    for page in ("/", "/twin", "/data", "/agrozone"):
        html = client.get(page).text
        assert 'class="hero' in html and 'class="footer"' in html, page
        assert "/static/css/base.css" in html, page
    css = client.get("/static/css/base.css").text
    assert ".hero {" in css and ".footer {" in css


def test_page_and_server_versions_match(client):
    from agrozone import __version__

    core = client.get("/static/twin/core.js").text
    assert f'T.VERSION = "{__version__}"' in core  # інакше кожен відвідувач бачив би «Сайт оновився»
    assert client.get("/api/twin/session").headers["X-FieldTwin"] == __version__


def test_public_server_runs_quick_ml_only(client, monkeypatch, tmp_path):
    import time

    from twin.api import ml
    from twin.engine import ml_lab

    if ml_lab.SKLEARN_ERROR:
        pytest.skip("немає scikit-learn")
    monkeypatch.setenv("FIELDTWIN_PUBLIC", "1")
    monkeypatch.setattr(ml_lab, "OUT", tmp_path)
    monkeypatch.setattr(ml, "BACKEND", tmp_path)  # замість справжнього навчання — короткий модуль із тими самими рядками
    (tmp_path / "twin" / "engine").mkdir(parents=True)
    (tmp_path / "twin" / "engine" / "ml_lab.py").write_text(
        "import json, pathlib, sys\n"
        "assert sys.argv[1:] == ['1', '--json', '--quick']\n"
        "print(json.dumps(dict(code='ml_spatial')))\n"
        "pathlib.Path('ml_results_h1_quick.json').write_text('{}')\n",
        encoding="utf-8",
    )
    r = client.post("/api/twin/ml/run", json=dict(h=1, quick=False))
    assert r.status_code == 400 and r.json()["code"] == "ml_public_off"
    assert client.post("/api/twin/ml/run", json=dict(h=1, quick=True)).status_code == 200
    for _ in range(100):
        s = client.get("/api/twin/ml/status").json()
        if not s["running"]:
            break
        time.sleep(0.1)
    assert s["error"] is None and s["log"][-1] == dict(code="ml_spatial") and not s["full"]
    assert client.post("/api/twin/ml/run", json=dict(h=1, quick=True)).json()["reused"]
