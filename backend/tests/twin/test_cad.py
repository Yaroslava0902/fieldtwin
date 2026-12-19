"""Креслення → гідравлічне дерево, каталоги (підгонка кривих), DXF."""

import math

import pytest

from agrozone.errors import UserError
from twin.engine import cad, catalog, dxf, hydraulics


@pytest.mark.parametrize("key", list(cad.TEMPLATES))
def test_every_template_solves(key):
    res = hydraulics.solve(cad.to_tree(cad.template(key)))
    assert res["ok"] and res["q_total"] > 0
    assert all(0 < z["du"] <= 1 for z in res["zones"].values())


def test_pipe_length_comes_from_geometry_and_elevation():
    d = cad.template("dacha_hose")
    d["nodes"][1].update(x=30, y=40, z=0)  # 3D-відстань 50 м
    d["zones"][0]["polygon"] = [[25, 35], [35, 35], [35, 45], [25, 45]]
    pipe = next(n for n in cad.to_tree(d)["nodes"] if n["id"] == "hose")
    assert pipe["params"]["length"] == pytest.approx(50.0)
    d["links"][0]["params"]["length"] = 12  # явна довжина має пріоритет
    pipe = next(n for n in cad.to_tree(d)["nodes"] if n["id"] == "hose")
    assert pipe["params"]["length"] == 12


def test_longer_pipe_gives_less_flow():
    short, long_ = cad.template("dacha_hose"), cad.template("dacha_hose")
    long_["nodes"][1]["x"] = 60
    long_["zones"][0]["polygon"] = [[55, -4], [65, -4], [65, 4], [55, 4]]
    q = [hydraulics.solve(cad.to_tree(d))["q_total"] for d in (short, long_)]
    assert q[1] < q[0]


def test_loop_is_reported_with_the_link():
    d = cad.template("farm_sprinkler")
    d["links"].append(dict(id="extra", kind="pipe", a="a", b="b", params=dict(d_mm=50)))
    with pytest.raises(UserError) as e:
        cad.to_tree(d)
    assert e.value.code == "net_loop"


def test_emitter_zone_is_assigned_by_polygon():
    d = cad.template("dacha_well_sprinkler")
    tree = cad.to_tree(d)
    zones = {n["id"]: n["zone"] for n in tree["nodes"] if n.get("zone")}
    assert zones == {"spr": "z1", "drip2": "z2"}
    d["zones"][1]["polygon"] = [[100, 100], [101, 100], [101, 101]]
    with pytest.raises(UserError) as e:
        cad.to_tree(d)
    assert e.value.code == "emitter_without_zone"


def test_sprinkler_count_follows_wing_length():
    d = cad.template("farm_sprinkler")
    wing = next(n for n in cad.to_tree(d)["nodes"] if n["id"] == "s1")
    assert wing["params"]["per_line"] == 270 // 18 + 1


def test_pump_curve_fit_is_exact_for_a_parabola():
    pts = [[q, 40 - 0.5 * q - 0.8 * q * q] for q in (0, 1, 2, 3, 4, 5)]
    fit = catalog.fit_pump(pts)
    assert (fit["a"], fit["b"], fit["c"]) == pytest.approx((40, -0.5, -0.8), abs=1e-4)
    assert fit["rmse_m"] < 1e-6
    assert hydraulics.pump_head(dict(a=fit["a"], b=fit["b"], c=fit["c"]), fit["qmax"]) == pytest.approx(0, abs=0.02)


def test_emitter_fit_recovers_power_law():
    pts = [[p, 1.3 * p**0.42] for p in (0.5, 1.0, 1.5, 2.5)]
    fit = catalog.fit_emitter(pts)
    assert fit["x"] == pytest.approx(0.42, abs=1e-3)
    assert fit["q_nom"] == pytest.approx(1.3 * fit["h_nom_bar"] ** 0.42, rel=1e-3)


def test_custom_catalog_item_drives_the_solver():
    d = cad.template("dacha_barrel_drip")
    weak = dict(kind="pump", name="weak", data=dict(points=[[0, 6], [2, 4], [4, 0.5]], eff_max=0.3))
    d["links"][0]["params"] = dict(catalog="weak")
    q_weak = hydraulics.solve(cad.to_tree(d, {"weak": weak}))["q_total"]
    q_std = hydraulics.solve(cad.to_tree(cad.template("dacha_barrel_drip")))["q_total"]
    assert q_weak < q_std


def test_catalog_rejects_rising_pump_curve():
    with pytest.raises(UserError):
        catalog.fit_pump([[0, 10], [1, 12], [2, 15]])


def test_dxf_is_readable_and_keeps_cyrillic(tmp_path):
    ezdxf = pytest.importorskip("ezdxf")
    d = cad.template("dacha_well_sprinkler")
    d["zones"][0]["name"] = "Газон"
    path = tmp_path / "net.dxf"
    path.write_bytes(dxf.export(d, cad.bounds(d), hydraulics.solve(cad.to_tree(d))))
    msp = ezdxf.readfile(path).modelspace()
    assert len(msp.query('LINE[layer=="PIPES"]')) == 3
    assert "Газон" in [t.dxf.text for t in msp.query("TEXT")]
    assert len(msp.query('*[layer=="RESULTS"]')) > 0


def test_polygon_helpers():
    square = [[0, 0], [10, 0], [10, 10], [0, 10]]
    assert cad.polygon_area(square) == 100
    assert cad.contains(square, (5, 5)) and not cad.contains(square, (15, 5))
    assert cad.polyline_length([[0, 0], [3, 4], [3, 10]]) == pytest.approx(11)
    assert math.isclose(cad.polygon_area(cad._circle(0, 0, 10, 360)), math.pi * 100, rel_tol=1e-3)
