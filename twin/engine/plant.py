"""Динамічна рослина двійника (у стилі AquaCrop, спрощено) поверх водного балансу HydroBrain.

Що моделюється щодня:
  * покриття ґрунту листям CC (0…1): потенційна крива за стадією розвитку DVS (та сама фенологія, що в HydroBrain:
    сума ефективних температур) і фактична — ріст гальмує водний стрес розтягнення, сильний стрес прискорює старіння;
  * LAI з CC (закон Бера, k = 0.6), висота, глибина коренів (з HydroBrain);
  * біомаса B += WP* · Tr / ETo — «нормована водопродуктивність»: скільки сухої речовини дає 1 мм транспірації
    з поправкою на сухість повітря (через ETo). Tr — фактична транспірація з водного балансу HydroBrain;
  * урожай Y = HI · B, де індекс урожаю HI зменшують водний стрес і спека в чутливу фазу (цвітіння);
  * для перевірки — оцінка FAO-33 через Ky: 1 − Ya/Yref = Ky · (1 − ΣTr/ΣTпот);
  * NDVI, якого слід очікувати при такому покритті (для порівняння зі супутником).

Зв'язок у обидва боки (це і є двійник): вода → рослина через Tr і стрес; рослина → вода через поправку Kcb
(kc_ratio: якщо рослина відстає від типової кривої, транспірація в HydroBrain теж менша).

Чесно: параметри CC0/CCx/WP*/HI0 — орієнтовні значення з довідника AquaCrop (FAO) або евристика (позначено).
Без власних спостережень (NDVI, покрив, фази, урожай) це модельна оцінка, а не вимір.
"""

from __future__ import annotations

import math
from datetime import date

import numpy as np

from hydrobrain import crop as cropm

from . import calendar as cal

AQ = "aquacrop"  # стандартні файли культур AquaCrop (FAO) — орієнтовно
HEU = "heuristic"  # евристика команди (немає в AquaCrop або значення підібране)

# CC0 — початкове покриття після сходів; CCx — максимальне; WP — г/м² сухої речовини на 1 мм Tr/ETo; HI0 — індекс урожаю
PLANT = {
    "maize": dict(cc0=0.005, ccx=0.96, wp=33.7, hi0=0.48, src=AQ),
    "winter_wheat": dict(cc0=0.015, ccx=0.96, wp=15.0, hi0=0.48, src=AQ),
    "sunflower": dict(cc0=0.008, ccx=0.98, wp=18.0, hi0=0.35, src=AQ),
    "potato": dict(cc0=0.016, ccx=0.92, wp=18.0, hi0=0.75, src=AQ),
    "tomato": dict(cc0=0.010, ccx=0.75, wp=18.0, hi0=0.63, src=AQ),
    "cucumber": dict(cc0=0.010, ccx=0.80, wp=15.0, hi0=0.50, src=HEU),
    "lawn": dict(cc0=0.900, ccx=0.95, wp=15.0, hi0=0.0, src=HEU, perennial=True),
    # сад і виноградник: листя щороку з нуля (листопадні), дерев'яний каркас лишається (form="tree"/"vine" для 3D).
    # AquaCrop для дерев не калібрований — значення евристичні, урожай — свіжа маса з референтом нижче.
    "apple": dict(cc0=0.030, ccx=0.70, wp=15.0, hi0=0.45, src=HEU, ref=30.0, dry=0.15, t_heat=35.0),
    "cherry": dict(cc0=0.030, ccx=0.65, wp=15.0, hi0=0.30, src=HEU, ref=8.0, dry=0.18, t_heat=35.0),
    "grape": dict(cc0=0.020, ccx=0.55, wp=15.0, hi0=0.35, src=HEU, ref=8.0, dry=0.20, t_heat=38.0),
}
REF_SRC = "orchard_typical"  # типовий урожай саду/виноградника в Україні (перевірте для свого сорту)
DEFAULT_PLANT = dict(cc0=0.010, ccx=0.90, wp=18.0, hi0=0.45, src=HEU)
NDVI_SOIL, NDVI_FULL = 0.15, 0.88  # евристика: NDVI голого ґрунту / повного покриву
K_LAI = 0.6
# фази, які користувач може позначити в журналі (порядок сезону); підписи — у словниках інтерфейсу
PHENO = ("sowing", "emergence", "leaves", "flowering", "full", "ripening", "harvest")


def plant_params(crop_id: str, base: str | None = None) -> dict:
    """Параметри рослини; для культур користувача — від базової культури."""
    key = crop_id if crop_id in PLANT else (base if base in PLANT else None)
    p = dict(PLANT.get(key, DEFAULT_PLANT))
    p.setdefault("perennial", False)
    p["based_on"] = key or "середні значення"
    return p


def agro_extras(crop_id: str, agro_db: dict) -> dict:
    """Референтний урожай, частка сухої речовини, поріг спеки з бази сівозмін FieldTwin (з їхнім походженням).
    Для садових культур (їх у базі сівозмін немає) — евристичні значення з PLANT."""
    a = agro_db.get(crop_id) or {}
    p = PLANT.get(crop_id) or {}
    if not a and "ref" in p:
        return dict(ref_yield_t_ha=p["ref"], dry_fraction=p["dry"], t_heat=p["t_heat"], source=REF_SRC)
    eco = a.get("economics") or {}
    car = a.get("carbon_residue") or {}
    th = a.get("thermal_thresholds") or {}
    return dict(
        ref_yield_t_ha=eco.get("ref_yield_t_ha"),
        dry_fraction=car.get("dry_matter_fraction"),
        t_heat=th.get("t_heat_stress_c"),
        source="agrozone" if a else None,
    )


def stage_code(dvs: float, crop: dict) -> str:
    """Код фази для інтерфейсу: pre — до сходів, ini/dev/mid/late — фази FAO-56, post — після збирання."""
    b1, b2, b3 = cropm.stage_bounds(crop)
    if dvs <= 0:
        return "pre"
    if dvs > 1.0:
        return "post"
    return "ini" if dvs < b1 else "dev" if dvs < b2 else "mid" if dvs < b3 else "late"


def stage_dvs(code: str, crop: dict) -> float:
    b1, b2, b3 = cropm.stage_bounds(crop)
    return {
        "sowing": 0.0,
        "emergence": min(0.04, b1 * 0.5),
        "leaves": (b1 + b2) / 2,
        "flowering": b2,
        "full": (b2 + b3) / 2,
        "ripening": b3,
        "harvest": 1.0,
    }[code]


def ndvi_to_cc(ndvi: float) -> float:
    return float(np.clip((ndvi - NDVI_SOIL) / (NDVI_FULL - NDVI_SOIL), 0.0, 1.0))


def cc_to_ndvi(cc):
    return NDVI_SOIL + (NDVI_FULL - NDVI_SOIL) * np.asarray(cc)


def cc_potential(dvs: np.ndarray, crop: dict, pp: dict, ccx_mult=1.0) -> np.ndarray:
    """Потенційне покриття (без стресу) за стадією розвитку."""
    ccx = float(np.clip(pp["ccx"] * ccx_mult, 0.05, 0.99))
    dvs = np.asarray(dvs, float)
    if pp.get("perennial"):
        return np.full_like(dvs, ccx)
    b1, b2, b3 = cropm.stage_bounds(crop)
    e = min(0.04, b1 * 0.5)
    cc0 = min(pp["cc0"], ccx * 0.5)
    r = math.log(max((ccx / cc0 - 1.0) / (1 / 0.98 - 1.0), 1.0001))
    x = np.clip((dvs - e) / max(b2 - e, 1e-3), 0, 1)
    grow = ccx / (1.0 + (ccx / cc0 - 1.0) * np.exp(-r * x))
    kmid, kend = float(crop.get("kcb_mid", 1.0)), float(crop.get("kcb_end", 0.5))
    cc_end = ccx * float(np.clip((kend - cropm.KC_MIN) / max(kmid - cropm.KC_MIN, 0.05), 0.05, 1.0))
    late = ccx - (ccx - cc_end) * np.clip((dvs - b3) / max(1 - b3, 1e-3), 0, 1) ** 1.3
    out = np.where(dvs < e, 0.0, np.where(dvs < b2, grow, np.where(dvs < b3, ccx, late)))
    return np.where(dvs > 1.0, cc_end * np.clip(1 - (dvs - 1.0) / 0.1, 0, 1), out)


def simulate(d: dict, crop: dict, pp: dict, extras: dict, calib: dict | None = None, obs_cc=None, dvs_scale=1.0) -> dict:
    """
    d       — добові ряди сезону (season.daily);
    calib   — dict(ccx_mult, wp_mult, hi_mult) — відкалібровані множники;
    obs_cc  — {індекс доби: (CC, σ)} — спостереження покриву для «підтягування» стану (асиміляція);
    dvs_scale — множник фенології (лише для швидкого підбору; у фінальному прогоні фенологію вже змінено у воді).
    """
    c = {**dict(ccx_mult=1.0, wp_mult=1.0, hi_mult=1.0), **(calib or {})}
    dvs = np.clip(np.asarray(d["dvs"], float) * dvs_scale, 0, 1.2)
    n = len(dvs)
    pot = cc_potential(dvs, crop, pp, c["ccx_mult"])
    pot_default = cc_potential(np.asarray(d["dvs"], float), crop, pp, 1.0)
    taw = np.maximum(np.asarray(d["taw"], float), 1e-6)
    fd = np.asarray(d["dr"], float) / taw  # частка вичерпання запасу вологи
    # стрес розтягнення листя (AquaCrop: опукла крива між p_upper і p_lower, коефіцієнт форми 2.9)
    srel = np.clip((fd - 0.15) / (0.72 - 0.15), 0.0, 1.0)
    ks_exp = np.clip(1.0 - (np.exp(srel * 2.9) - 1.0) / (math.exp(2.9) - 1.0), 0.0, 1.0)
    ks = np.asarray(d["ks"], float)
    ccx = float(pot.max()) if pot.max() > 0 else 0.0
    b1, b2, b3 = cropm.stage_bounds(crop)
    e = min(0.04, b1 * 0.5)
    cc0 = min(pp["cc0"], max(ccx, 1e-3) * 0.5)
    r = math.log(max((max(ccx, 1e-3) / cc0 - 1.0) / (1 / 0.98 - 1.0), 1.0001))  # та сама швидкість, що в cc_potential
    cc = np.zeros(n)
    nudged, cc_b3 = 0, None
    # мороз: добовий мінімум сезону + заморозки, записані в журналі; у теплиці — температура всередині
    crop_key = extras.get("crop_key")
    kind = cal.info(crop_key)["kind"] if crop_key else None
    indoor = extras.get("env") == "greenhouse"  # tmin уже зсередини (двійник мікроклімату)
    frost_on = bool(crop_key)
    tmin = np.asarray(d.get("tmin") or np.asarray(d["tmean"], float) - 6.0, float)
    fobs = {} if indoor else (extras.get("frost_obs") or {})  # записи про заморозок стосуються повітря надворі
    dates = d.get("date") or [None] * n
    tmin = np.array([min(float(tmin[i]), float(fobs.get(dates[i], 99.0))) for i in range(n)])
    frost_events, killed, spring_loss, leaf_fall = [], None, 0.0, None
    for i in range(n):
        prev = cc[i - 1] if i else (pot[0] if pp.get("perennial") else 0.0)
        if pp.get("perennial"):
            v = prev + 0.05 * (pot[i] - prev) * ks_exp[i]  # газон: відростає до CCx
        elif dvs[i] < e:
            v = 0.0
        elif dvs[i] < b3:
            if prev <= 0.0:
                v = cc0  # сходи
            else:  # логістичний ріст, гальмує стрес
                dx = max(dvs[i] - (dvs[i - 1] if i else 0.0), 0.0) / max(b2 - e, 1e-3)
                v = prev + r * dx * prev * (1.0 - prev / max(ccx, 1e-3)) * ks_exp[i]
            cc_b3 = None
        else:  # пізня фаза: лише згасання
            if cc_b3 is None:
                cc_b3 = prev
            v = min(prev, cc_b3 * pot[i] / max(ccx, 1e-3))
        if ks[i] < 0.5 and e < dvs[i] < 1.0:  # сильний стрес → передчасне старіння листя
            v -= v * 0.03 * (0.5 - ks[i]) / 0.5
        v = float(np.clip(v, 0.0, max(ccx, 1e-3)))
        if killed is not None and kind != "perennial":
            v = 0.0  # рослини загинули від морозу
        elif frost_on and e < dvs[i] < 1.0:
            f = cal.frost_damage(float(tmin[i]), crop_key)
            autumn = kind == "perennial" and dates[i] and str(dates[i]) >= f"{str(dates[0])[:4]}-08-01"  # і зима після нього
            if f > 0 and autumn:  # осінній заморозок у саду/винограднику — природний листопад, а не втрата
                v *= 1.0 - f
                leaf_fall = leaf_fall or dates[i]
                f = 0.0
            if f > 0:
                v *= 1.0 - f
                frost_events.append(dict(date=dates[i], tmin=round(float(tmin[i]), 1), damage=round(f, 2)))
                if kind == "perennial" and dvs[i] < b2 + 0.05:  # весняний заморозок б'є квіти й молоді пагони
                    spring_loss = max(spring_loss, 0.8 * f)
                elif f >= 0.95 and kind != "perennial":
                    killed = i
        if obs_cc and i in obs_cc:  # асиміляція спостереження (скалярний фільтр)
            o, so = obs_cc[i]
            sm = 0.10
            g = sm**2 / (sm**2 + so**2)
            v = float(np.clip(v + g * (o - v), 0, 0.99))
            nudged += 1
        cc[i] = v
    lai = -np.log(1.0 - np.minimum(cc, 0.97)) / K_LAI
    h = float(crop.get("h", 1.0)) * np.sqrt(np.clip(cc / max(pot.max(), 1e-3), 0, 1))
    tr, eto = np.asarray(d["t"], float), np.maximum(np.asarray(d["eto"], float), 0.3)
    tmean = np.asarray(d["tmean"], float)
    tb = float(crop.get("t_card", (5.0,))[0])
    cold = np.clip((tmean - tb) / 5.0, 0.0, 1.0)  # холод гальмує утворення біомаси
    db = pp["wp"] * c["wp_mult"] * tr / eto * cold
    db = np.where(dvs > 0, db, 0.0)
    if killed is not None:
        db[killed:] = 0.0  # загинула рослина не росте
    bio = np.cumsum(db)  # г/м² сухої речовини
    # індекс урожаю: стрес і спека в чутливу фазу
    s0, s1 = crop.get("sensitive", (0.40, 0.65))
    sens = (dvs >= s0) & (dvs <= s1)
    ks_sens = float(np.mean(ks[sens])) if sens.any() else None
    t_heat = extras.get("t_heat")
    heat_days = int(np.sum(sens & (np.asarray(d["tmax"]) > t_heat))) if t_heat and sens.any() else 0
    hi = pp["hi0"] * c["hi_mult"]
    if ks_sens is not None:
        hi *= 1.0 - 0.6 * (1.0 - ks_sens)
    hi *= max(0.7, 1.0 - 0.02 * heat_days)
    # багаторічні: вік насаджень, зимовий мороз (бруньки) і весняний заморозок (квіти)
    bearing = cal.bearing_share(crop_key, extras.get("age_years")) if kind == "perennial" else 1.0
    winter_loss = cal.winter_damage(extras.get("winter_tmin"), crop_key) if kind == "perennial" and frost_on else 0.0
    hi *= bearing * (1.0 - winter_loss) * (1.0 - spring_loss)
    filling = np.clip((dvs - b2) / max(1.0 - b2, 1e-3), 0, 1)
    if killed is not None:
        filling[killed:] = filling[killed] if dvs[killed] >= b2 else 0.0  # до цвітіння загибель = без урожаю
        if dvs[killed] < b2:
            filling[:] = np.where(np.arange(n) < killed, filling, 0.0)
    yld = hi * bio * filling  # г/м² сухої продукції на кожну добу
    sum_t, sum_tp = float(np.sum(tr)), float(np.sum(np.asarray(d["tpot"], float)))
    ky = float(crop.get("ky") or 1.0)
    ref = extras.get("ref_yield_t_ha")
    ky_yield = ref * max(0.0, 1 - ky * (1 - sum_t / max(sum_tp, 1e-6))) if ref else None
    if ky_yield is not None:  # ті самі втрати від віку й морозу, що й у HI
        ky_yield *= bearing * (1.0 - winter_loss) * (1.0 - spring_loss)
        if killed is not None:
            ky_yield *= float(filling[killed]) if dvs[killed] >= b2 else 0.0
    dry = extras.get("dry_fraction")
    y_dry = float(yld[-1]) * 0.01  # т/га сухої
    ratio = np.where(pot_default > 0.05, cc / np.maximum(pot_default, 1e-3), 1.0)
    stage = [stage_code(float(x), crop) for x in dvs]
    return dict(
        cc=np.round(cc, 4).tolist(),
        cc_pot=np.round(pot, 4).tolist(),
        lai=np.round(lai, 3).tolist(),
        height_m=np.round(h, 3).tolist(),
        biomass_g_m2=np.round(bio, 1).tolist(),
        yield_g_m2=np.round(yld, 1).tolist(),
        ndvi=np.round(cc_to_ndvi(cc), 3).tolist(),
        ks_exp=np.round(ks_exp, 3).tolist(),
        stage=stage,
        kc_ratio_daily=np.round(np.clip(ratio, 0.2, 1.6), 3).tolist(),
        summary=dict(
            stage=stage[-1],
            dvs=round(float(dvs[-1]), 3),
            cc=round(float(cc[-1]), 3),
            lai=round(float(lai[-1]), 2),
            biomass_t_ha=round(float(bio[-1]) * 0.01, 2),
            hi=round(hi, 3),
            yield_dry_t_ha=round(y_dry, 2),
            yield_fresh_t_ha=round(y_dry / dry, 1) if dry and not pp.get("perennial") else None,
            ky_yield_t_ha=round(ky_yield, 2) if ky_yield is not None else None,
            ref_yield_t_ha=ref,
            t_ratio=round(sum_t / max(sum_tp, 1e-6), 3),
            heat_days_flowering=heat_days,
            ks_flowering=round(ks_sens, 3) if ks_sens is not None else None,
            stress_days=int(np.sum(ks < 0.8)),
            nudged=nudged,
            perennial=bool(pp.get("perennial")),  # без урожаю (газон)
            multiyear=kind == "perennial",  # багаторічна з урожаєм (сад, виноградник, полуниця)
            frost=dict(
                days=len(frost_events),
                events=frost_events[:12],
                killed_on=dates[killed] if killed is not None else None,
                leaf_fall=leaf_fall,
                spring_loss=round(spring_loss, 2),
                winter_loss=round(winter_loss, 2),
                winter_tmin=extras.get("winter_tmin"),
                thresholds=list(cal.info(crop_key)["frost"]) if crop_key else None,
                env=extras.get("env") or "field",
            ),
            bearing_share=round(bearing, 2),
            age_years=extras.get("age_years"),
        ),
    )


def hourly_ratio(run_times, dates: list, ratio_daily: list, tz: float):
    """Добовий kc_ratio → погодинний для replay."""
    from datetime import timedelta

    m = {date.fromisoformat(x).toordinal(): r for x, r in zip(dates, ratio_daily)}
    return np.array([m.get((t + timedelta(hours=tz)).date().toordinal(), 1.0) for t in run_times])


# ---------------------------------------------------------------------- спостереження і калібрування
def observations(entries, dates: list, crop: dict, area_m2=None):
    """З журналу: покриття (NDVI, фото), фази (→DVS), висота, урожай. Повертає dict зі списками."""
    idx = {x: i for i, x in enumerate(dates)}
    out = dict(cc=[], pheno=[], height=[], yield_=[])
    for e in entries:
        day = e["local_date"]
        i = idx.get(day)
        p = e["payload"]
        if e["kind"] == "ndvi" and i is not None:
            out["cc"].append(
                dict(
                    i=i,
                    date=day,
                    cc=ndvi_to_cc(p["ndvi"]),
                    sigma=0.10 if e["source"] == "modis" else 0.08,
                    source=dict(kind="ndvi", value=p["ndvi"], origin=e["source"]),
                    jid=e["id"],
                )
            )
        elif e["kind"] == "cover" and i is not None:
            out["cc"].append(
                dict(
                    i=i,
                    date=day,
                    cc=p["cover_pct"] / 100.0,
                    sigma=0.06,
                    source=dict(kind="cover", value=p["cover_pct"], origin=e["source"]),
                    jid=e["id"],
                )
            )
        elif e["kind"] == "phenology" and i is not None and p.get("code") in PHENO:
            out["pheno"].append(dict(i=i, date=day, dvs=stage_dvs(p["code"], crop), code=p["code"], jid=e["id"]))
        elif e["kind"] == "height" and i is not None:
            out["height"].append(dict(i=i, date=day, h=p["height_cm"] / 100.0, jid=e["id"]))
        elif e["kind"] == "yield":
            out["yield_"].append(dict(date=day, t_ha=p["t_ha"], basis=p.get("basis", "fresh"), jid=e["id"]))
    return out


def _err(sim_dvs, sim_cc, ob, skip=None):
    terms = []
    for k, o in enumerate(ob["cc"]):
        if skip == ("cc", k):
            continue
        terms.append(((sim_cc[o["i"]] - o["cc"]) / o["sigma"]) ** 2)
    for k, o in enumerate(ob["pheno"]):
        if skip == ("pheno", k):
            continue
        terms.append(((sim_dvs[o["i"]] - o["dvs"]) / 0.05) ** 2)
    return float(np.mean(terms)) if terms else 0.0


def calibrate(d: dict, crop: dict, pp: dict, extras: dict, ob: dict) -> dict:
    """
    Підбір швидкості розвитку (фенологія) і максимального покриття за спостереженнями.
    Перевірка «залиш-одне» (leave-one-out): калібрування приймається, лише якщо похибка на відкладених точках менша,
    ніж у типових параметрів. Мало даних → калібруємо менше параметрів (інакше модель підганяється під шум).
    """
    n_cc, n_ph = len(ob["cc"]), len(ob["pheno"])
    res = dict(n_cc=n_cc, n_pheno=n_ph, speed=1.0, ccx_mult=1.0, accepted=False, notes=[])
    if n_cc + n_ph < 2:
        res["notes"].append(dict(code="plant_cal_too_few", need=2))
        return res
    speeds = np.round(np.arange(0.75, 1.2501, 0.05), 3) if n_ph or n_cc >= 3 else [1.0]
    ccxs = np.round(np.arange(0.6, 1.1501, 0.05), 3) if n_cc >= 2 else [1.0]
    dvs0 = np.asarray(d["dvs"], float)

    def run(sp, cx):
        s = simulate(d, crop, pp, extras, dict(ccx_mult=cx), dvs_scale=sp)
        return np.clip(dvs0 * sp, 0, 1.2), np.asarray(s["cc"])

    cache = {(sp, cx): run(sp, cx) for sp in speeds for cx in ccxs}

    def best(skip=None):
        return min(cache, key=lambda k: _err(*cache[k], ob, skip))

    sp, cx = best()
    base_err = _err(*cache.get((1.0, 1.0), run(1.0, 1.0)), ob)
    # leave-one-out: перепідбір без однієї точки, похибка саме на ній
    loo_cal, loo_def = [], []
    dflt = cache.get((1.0, 1.0)) or run(1.0, 1.0)
    for kind, lst in (("cc", ob["cc"]), ("pheno", ob["pheno"])):
        for k in range(len(lst)):
            b = best(skip=(kind, k))
            one = dict(cc=[lst[k]] if kind == "cc" else [], pheno=[lst[k]] if kind == "pheno" else [])
            loo_cal.append(_err(*cache[b], one))
            loo_def.append(_err(*dflt, one))
    lc, ld = float(np.mean(loo_cal)), float(np.mean(loo_def))
    res.update(
        speed=float(sp),
        ccx_mult=float(cx),
        fit_err=round(_err(*cache[(sp, cx)], ob), 3),
        default_err=round(base_err, 3),
        loo_err=round(lc, 3),
        loo_default_err=round(ld, 3),
    )
    if lc < ld * 0.95:
        res["accepted"] = True
    else:
        res.update(speed=1.0, ccx_mult=1.0)
        res["notes"].append(dict(code="plant_cal_not_better"))
    return res


def yield_factor(pred_t_ha_dry, ob, extras):
    """Множник WP* за фактичним урожаєм (одна точка → лише масштаб, без перевірки)."""
    if not ob["yield_"] or not pred_t_ha_dry:
        return None
    y = ob["yield_"][-1]
    dry = extras.get("dry_fraction") or 1.0
    obs_dry = y["t_ha"] * (dry if y["basis"] == "fresh" else 1.0)
    f = float(np.clip(obs_dry / pred_t_ha_dry, 0.4, 1.6))
    return dict(
        wp_mult=round(f, 3),
        obs_dry_t_ha=round(obs_dry, 2),
        pred_dry_t_ha=round(pred_t_ha_dry, 2),
        clipped=not (0.4 < obs_dry / pred_t_ha_dry < 1.6),
    )
