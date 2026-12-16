"""Схема мережі з блоків (як ChemCAD) і параметри без «за замовчуванням»."""

import json

import pytest

from agrozone.errors import UserError
from twin.engine import cad
from twin.engine import flowsheet as fsm
from twin.engine import hydraulics as hyd


@pytest.mark.parametrize("key", [t["id"] for t in cad.templates()])
def test_blocks_give_the_same_hydraulics_as_the_drawing(key):
    """Шаблон → блоки → креслення: витрати й тиски ті самі, що в оригінальному кресленні."""
    d = cad.template(key)
    fs = fsm.from_drawing(d)
    assert all("x" in b and "y" in b for b in fs["blocks"])
    r0, r1 = hyd.solve(cad.to_tree(d)), hyd.solve(cad.to_tree(fsm.compile(json.loads(json.dumps(fs)))))
    assert r1["q_total"] == pytest.approx(r0["q_total"], abs=1e-9)
    for gid, g in r0["groups"].items():
        assert r1["groups"][gid]["p_in_bar"] == pytest.approx(g["p_in_bar"], abs=1e-9)


def _simple():
    return dict(
        blocks=[
            dict(id="w", type="source_mains", x=0, y=0, params=dict(pressure_bar=3, max_m3_h=3, z=0)),
            dict(id="f", type="filter", x=200, y=0, params=dict(dp_bar=0.2, q_nom=3, clog=1)),
            dict(id="d", type="drip_tape", x=400, y=0,
                 params=dict(lines=4, length=10, spacing=0.3, q_nom=1.0, h_nom_bar=1.0, x=0.5, d_mm=16)),
            dict(id="z", type="zone", x=600, y=0, params=dict(area_m2=40)),
        ],
        streams=[
            dict(id="s1", **{"from": "w"}, to="f", kind="direct", params={}),
            dict(id="s2", **{"from": "f"}, to="d", kind="pipe", params=dict(length=15, d_mm=20)),
        ],
        settings=dict(price_uah_kwh=4.32),
    )


def test_compile_assigns_single_zone_and_keeps_ids():
    d = fsm.compile(_simple())
    assert d["emitters"][0]["zone"] == "z" and d["zones"][0]["area_m2"] == 40
    res = hyd.solve(cad.to_tree(d))
    assert "s2" in res["nodes"] and "f" in res["nodes"] and "d" in res["groups"]
    assert res["nodes"]["s2"]["loss_m"] > 0


@pytest.mark.parametrize(
    "change, code",
    [
        (lambda fs: fs["blocks"].append(dict(id="w2", type="source_tank", x=0, y=0, params={})), "net_one_source"),
        (lambda fs: fs["streams"].append(dict(id="bad", **{"from": "d"}, to="f", kind="pipe", params={})), "stream_ports"),
        (lambda fs: fs["blocks"].append(dict(id="z2", type="zone", x=0, y=0, params=dict(area_m2=5))), "emitter_without_zone"),
    ],
)
def test_compile_rejects_invalid_flowsheets(change, code):
    fs = _simple()
    change(fs)
    with pytest.raises(UserError) as e:
        fsm.compile(fs)
    assert e.value.code == code


def test_network_api_saves_blocks_and_opens_old_drawings_as_blocks(client, twin):
    r = client.post("/api/twin/networks", json=dict(name="blocks", drawing=_simple()))
    assert r.status_code == 200
    got = client.get(f"/api/twin/networks/{r.json()['id']}").json()["data"]
    assert {b["id"] for b in got["blocks"]} == {"w", "f", "d", "z"} and got["zones"][0]["id"] == "z"
    assert client.post("/api/twin/network/analyze", json=_simple()).json()["q_total"] > 0
    # креслення до 2.0.5 (геометрія) відкривається як блоки
    old = twin.store.save_network("old1", "old", cad.template("dacha_barrel_drip"))
    data = client.get(f"/api/twin/networks/{old['id']}").json()["data"]
    assert data["blocks"] and data["streams"]
    lay = client.post("/api/twin/network/layout", json=data).json()
    assert all("x" in b for b in lay["blocks"])
    assert client.post("/api/twin/network/dxf", json=dict(name="b", drawing=_simple())).status_code == 200


def test_parameters_have_no_default_category(client, season):
    rows = {p["key"]: p for p in client.get(f"/api/twin/seasons/{season['field_id']}/params").json()["params"]}
    assert {p["category"] for p in rows.values()} <= {"user", "map", "calc", "ask", "optional", "model"}
    for key in ("theta_fc", "theta_wp", "ksat_mm_h"):
        assert rows[key]["value"] is not None and rows[key]["category"] == "calc"
    assert rows["sigma_sens"]["category"] == "model" and rows["ec_iw"]["category"] == "ask"
    assert rows["kc_mid_override"]["value"] is not None


def test_mode_switch_and_expert_season(client, season):
    fid = season["field_id"]
    assert client.patch(f"/api/twin/seasons/{fid}/params", json=dict(mode="expert")).json()["mode"] == "expert"
    # зміна значення не скидає режим
    r = client.patch(f"/api/twin/seasons/{fid}/params", json=dict(values=dict(ec_iw=0.7)))
    assert r.json()["mode"] == "expert"
    assert client.patch(f"/api/twin/seasons/{fid}/params", json=dict(mode="beginner")).json()["mode"] == "beginner"
    r = client.patch(f"/api/twin/seasons/{fid}/params", json=dict(values=dict(ec_iw=0.9)))
    assert r.json()["mode"] == "beginner"
    schema = client.get("/api/twin/param-schema").json()
    assert any(p["key"] == "sigma_geo" and p["category"] == "model" for p in schema["params"])
    made = client.post(f"/api/twin/plots/{season['plot_id']}/seasons",
                       json=dict(crop="maize", sowing_date="2025-04-28", mode="expert", inputs=dict(ec_iw=0.8, sigma_sens=0.02)))
    assert made.status_code == 200
    rows = {p["key"]: p for p in client.get(f"/api/twin/seasons/{made.json()['field_id']}/params").json()["params"]}
    assert rows["ec_iw"]["value"] == 0.8 and rows["ec_iw"]["category"] == "user"
