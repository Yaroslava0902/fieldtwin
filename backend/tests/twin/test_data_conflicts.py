"""Суперечливі дані користувача: значення, яке можна і ввести, і розрахувати з інших.

Правило: введене користувачем має пріоритет, але розбіжність не ховається — або попередження з обома числами
(ґрунт), або відмова з поясненням, коли незрозуміло, яке з двох чисел правильне (урожай).
"""

import pytest

from agrozone.errors import UserError
from hydrobrain.params import SOIL_THETA_TOLERANCE, Resolver
from hydrobrain.soil import saxton_rawls
from twin.services import validation

BASE = dict(
    lat=49.1, lon=28.7, crop="maize", sowing_date="2026-05-01", irrigation_method="drip", soil_type_ua="chornozem_typical"
)


def _resolve(**kw):
    return Resolver(None).resolve({**BASE, **kw}, "expert")


def _soil_warnings(warnings):
    return [w for w in warnings if isinstance(w, dict) and w["code"] == "theta_vs_texture"]


def test_manual_theta_far_from_texture_is_used_but_flagged():
    P, prov, warnings = _resolve(sand=90, clay=5, om=1.0, theta_fc=0.40)
    sandy = saxton_rawls(P["sand"], P["clay"], P["om"], P["bd"])
    assert P["theta_fc"] == pytest.approx(0.40)  # пріоритет у користувача
    assert prov["theta_fc"]["source"] == "user"
    found = _soil_warnings(warnings)
    assert len(found) == 1 and found[0]["name"] == "θFC"
    assert found[0]["value"] == pytest.approx(0.40)
    assert found[0]["texture"] == pytest.approx(round(sandy["theta_fc"], 2))  # друге число теж показано


def test_manual_theta_close_to_texture_gives_no_warning():
    P, _, _ = _resolve(sand=40, clay=20, om=2.5)
    loam = saxton_rawls(P["sand"], P["clay"], P["om"], P["bd"])
    close = round(loam["theta_fc"] + SOIL_THETA_TOLERANCE / 2, 3)
    _, _, warnings = _resolve(sand=40, clay=20, om=2.5, theta_fc=close)
    assert not _soil_warnings(warnings)


def test_texture_alone_gives_no_warning():
    _, prov, warnings = _resolve(sand=90, clay=5, om=1.0)
    assert prov["theta_fc"]["source"] != "user"
    assert not _soil_warnings(warnings)


def test_both_theta_mismatched_give_two_warnings():
    _, _, warnings = _resolve(sand=90, clay=5, om=1.0, theta_fc=0.42, theta_wp=0.25)
    assert len(_soil_warnings(warnings)) == 2


def test_yield_in_t_ha_and_matching_kg_is_accepted():
    # 4 000 кг з 1 000 м² = 40 т/га; 1 % розбіжності — округлення
    assert validation.yield_entry(dict(t_ha=40.4, kg=4000), area_m2=1000)["t_ha"] == pytest.approx(40.4)


def test_yield_in_t_ha_and_kg_that_disagree_is_rejected_with_both_numbers():
    with pytest.raises(UserError) as e:
        validation.yield_entry(dict(t_ha=40, kg=2000), area_m2=1000)
    assert e.value.code == "yield_conflict"
    assert e.value.params == dict(t_ha=40.0, from_kg=20.0)


@pytest.mark.parametrize("payload, expected", [(dict(t_ha=12.5), 12.5), (dict(kg=1250), 12.5)])
def test_yield_given_one_way_still_works(payload, expected):
    assert validation.yield_entry(payload, area_m2=1000)["t_ha"] == pytest.approx(expected)


def test_irrigation_in_mm_and_m3_at_once_is_rejected():
    with pytest.raises(UserError) as e:
        validation.irrigation(dict(amount_mm=20, volume_m3=20), area_m2=1000)
    assert e.value.code == "irrigation_amount_or_volume"


def test_season_params_show_the_soil_warning(client, season):
    url = f"/api/twin/seasons/{season['field_id']}/params"
    r = client.patch(url, json=dict(values=dict(sand=90, clay=5, theta_fc=0.40)))
    assert r.status_code == 200, r.text
    warnings = client.get(url).json()["warnings"]
    assert _soil_warnings(warnings)
    r = client.patch(url, json=dict(reset=["theta_fc"]))  # повернули автоматичне значення — попередження зникає
    assert r.status_code == 200, r.text
    assert not _soil_warnings(client.get(url).json()["warnings"])
