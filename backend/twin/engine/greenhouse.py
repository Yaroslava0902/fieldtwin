"""Двійник теплиці: мікроклімат із погоди надворі, конструкції та керування, погодинно.

Баланси на 1 м² підлоги (квазістаціонарно за годину, з пам'яттю ґрунту й повітря):

  тепло:  (1−f)·S + hs·(Ts − Ti) + Qобігр = [U·Aп/Aпідл + ρcp·gv]·(Ti − To) + λE + λ·туман + C·ΔTi/Δt
  ґрунт:  Cs·ΔTs/Δt = f·S − hs·(Ts − Ti) − kd·(Ts − Tглиб)
  волога: H·ΔXi/Δt = E + туман − gv·(Xi − Xo) − конденсат на покритті

Звідки методика й числа:
  * витрата тепла Hg = U·A·(Ti − To) і межі U для покриттів — FAO Plant Production and Protection Paper 217 (2013),
    розд. 4, рівн. 2 і табл. 1; у COVERS узято середини діапазонів;
  * площа кватирок 15–30 % підлоги, вологість 60–90 % (вище 95 % — ризик сірої гнилі) — там само;
    середня температура 17–27 °C, межі ≈10 і 35 °C — FAO Paper 230 (2017);
  * ETo всередині — FAO-56 Пенман–Монтейт зі сталим аеродинамічним опором 295 с/м (Fernández et al., 2010, з поправкою
    авторів 2011), ETc = Kc·ETo;
  * природна вентиляція — рівняння Boulard & Baille (тепловий напір + вітер), Cd і Cw типові.
Евристика команди: пропускання світла покриттям, теплоємність ґрунту, частка сонця в ґрунт, температура покриття.
Модель не відкалібрована на вашій теплиці: це інженерна оцінка, термометр-гігрометр усередині її перевірить.

Та сама модель є в браузері (frontend/public/static/twin/gh_model.js), щоб повзунки відгукувалися одразу; рівність двох
версій перевіряє tests/twin/test_greenhouse_js.py.
"""

from __future__ import annotations

import math
from datetime import timedelta

import numpy as np

from agrozone.errors import UserError
from hydrobrain import crop as cropm

RA, RS_DAY, RS_NIGHT = 295.0, 70.0, 200.0  # опори, с/м
RHO_CP, LAMBDA, RV = 1206.0, 2.45e6, 461.5  # Дж/(м³·K), Дж/кг, Дж/(кг·K)
CD, CW, MAX_ACH = 0.64, 0.09, 60.0
HS, CS, KD, HI = 6.0, 3.0e5, 0.8, 10.0  # обмін повітря–ґрунт, теплоємність 15 см, втрата вглиб, внутр. тепловіддача покриття
ALBEDO, PAR_MOL = 0.23, 2.06  # моль фотонів PAR на МДж сумарної радіації
T_AVG, T_MIN, T_MAX, T_HOT = (17.0, 27.0), 10.0, 35.0, 30.0
RH_OK, RH_ROT, VENT_OK, RAD_MIN = (60.0, 90.0), 95.0, (15.0, 30.0), 8.5
WIND10 = 208.0 / RA / 0.748  # вітер на 10 м, за якого FAO-56 дає саме ra = 295 с/м

COVERS = {  # U, Вт/(м²·K): середина діапазону FAO; tau — типове пропускання разом із каркасом (евристика)
    "film1": dict(u=7.0, u_range=(6.0, 8.0), tau=0.72),
    "film2": dict(u=5.1, u_range=(4.2, 6.0), tau=0.64),
    "poly": dict(u=4.6, u_range=(4.2, 5.0), tau=0.68),
    "glass1": dict(u=7.4, u_range=(6.0, 8.8), tau=0.76),
    "glass2": dict(u=4.7, u_range=(4.2, 5.2), tau=0.66),
}
SCREEN_U = 4.1 / 7.4  # екран + одинарне скло проти самого скла, FAO табл. 1
FIELDS = {  # ключ: (типове, мінімум, максимум)
    "length_m": (12.0, 2, 300), "width_m": (6.0, 2, 100), "gutter_m": (2.0, 0.5, 8), "ridge_m": (3.0, 1.2, 12),
    "shade_pct": (0.0, 0, 80), "vent_pct": (15.0, 0, 60), "vent_c": (25.0, 10, 40), "rh_max": (85.0, 60, 100),
    "leak_ach": (1.0, 0.1, 6), "heat_night_c": (16.0, 2, 25), "heat_day_c": (18.0, 2, 28), "heat_w_m2": (150.0, 0, 500),
    "fog_g_m2_h": (300.0, 0, 800),
}
FLAGS = {"heating": False, "screen": False, "fog": False, "auto_vent": True}


def normalize(raw: dict | None, area_m2: float | None = None) -> dict:
    raw = dict(raw or {})
    out = {}
    cover = raw.get("cover") or "film1"
    if cover not in COVERS:
        raise UserError("gh_cover_unknown", cover=cover)
    out["cover"] = cover
    for k, (dflt, lo, hi) in FIELDS.items():
        v = raw.get(k)
        if v in (None, ""):
            v = dflt
            if area_m2 and k in ("length_m", "width_m") and not (raw.get("length_m") or raw.get("width_m")):
                side = min(10.0, max(3.0, math.sqrt(area_m2 / 2)))
                v = round(side, 1) if k == "width_m" else round(min(300.0, max(2.0, area_m2 / round(side, 1))), 1)
        try:
            v = float(v)
        except (TypeError, ValueError):
            raise UserError("number_required", field=k) from None
        if not (math.isfinite(v) and lo <= v <= hi):
            raise UserError("number_range", field=k, lo=lo, hi=hi)
        out[k] = v
    if out["ridge_m"] < out["gutter_m"]:
        raise UserError("gh_ridge")
    if out["heat_night_c"] > out["vent_c"] - 1 or out["heat_day_c"] > out["vent_c"] - 1:
        raise UserError("gh_setpoints")
    for k, dflt in FLAGS.items():
        out[k] = bool(raw.get(k, dflt))
    return out


def geometry(c: dict) -> dict:
    L, W, h, r = c["length_m"], c["width_m"], c["gutter_m"], c["ridge_m"]
    floor = L * W
    roof = 2 * L * math.hypot(W / 2, r - h)
    cover = roof + 2 * L * h + 2 * (W * h + W * (r - h) / 2)
    return dict(floor_m2=round(floor, 1), cover_m2=round(cover, 1), volume_m3=round(floor * (h + r) / 2, 1),
                mean_height_m=round((h + r) / 2, 2), vent_m2=round(floor * c["vent_pct"] / 100, 2))


def es(t):
    return 0.6108 * math.exp(17.27 * t / (t + 237.3))


def x_sat(t):
    """Абсолютна вологість насиченого повітря, кг/м³."""
    return es(t) * 1000.0 / (RV * (t + 273.15))


def eto_hour(t, rh, g_in, pressure_kpa=99.0) -> float:
    """ETo теплиці за годину, мм: FAO-56 Пенман–Монтейт, ra = 295 с/м."""
    slope = 4098.0 * es(t) / (t + 237.3) ** 2
    gamma = 0.000665 * pressure_kpa
    day = g_in > 5.0
    rn = (1 - ALBEDO) * g_in * (0.9 if day else 0.5)  # мінус потік у ґрунт
    vpd = es(t) * (1 - rh / 100.0)
    num = slope * rn + RHO_CP * vpd / RA
    return max(0.0, num / (slope + gamma * (1 + (RS_DAY if day else RS_NIGHT) / RA))) * 3600.0 / LAMBDA


def ventilation(ratio, opening, dt, to_c, wind, height) -> float:
    """Природна вентиляція, м³/с на м² підлоги."""
    head = 2 * 9.81 * max(dt, 0.0) / (to_c + 273.15) * height / 4.0 + CW * wind * wind
    return ratio * opening / 2.0 * CD * math.sqrt(max(head, 0.0))


def simulate(wx: dict, cfg: dict, kc=None) -> dict:
    """wx — погодинний ряд надворі (формат Open-Meteo); cfg — normalize(); kc — число або погодинний ряд."""
    g = geometry(cfg)
    n = len(wx["times"])
    To = np.asarray(wx["temperature_2m"], float)
    RHo = np.clip(np.asarray(wx["relative_humidity_2m"], float), 5, 100)
    U10 = np.asarray(wx["wind_speed_10m"], float)
    G = np.maximum(np.asarray(wx["shortwave_radiation"], float), 0.0)
    for a in (To, RHo, U10, G):
        bad = ~np.isfinite(a)
        if bad.any():
            a[bad] = np.interp(np.nonzero(bad)[0], np.nonzero(~bad)[0], a[~bad]) if (~bad).any() else 0.0
    kc = np.full(n, 1.0 if kc is None else float(kc)) if np.isscalar(kc) or kc is None else np.asarray(kc, float)
    cov = COVERS[cfg["cover"]]
    tau = cov["tau"] * (1 - cfg["shade_pct"] / 100.0)
    ratio_c = g["cover_m2"] / g["floor_m2"]
    H = g["mean_height_m"]
    g_leak = cfg["leak_ach"] * H / 3600.0
    g_max = MAX_ACH * H / 3600.0
    cair = (RHO_CP * H + 15e3) / 3600.0
    vent_ratio = cfg["vent_pct"] / 100.0
    deep = float(np.mean(To[: min(n, 24 * 30)]))
    ts = deep + 4.0
    ti, x = float(To[0]) + 2.0, x_sat(float(To[0])) * float(RHo[0]) / 100.0
    out = {k: np.zeros(n) for k in ("t", "rh", "vpd", "g_in", "eto", "etc", "vent", "ach", "heat", "fog", "cond", "t_soil")}

    def balance(i, opening, heat, fog):
        """Температура й волога повітря за даного керування: проста ітерація нелінійних членів."""
        night = G[i] < 5.0
        u = cov["u"] * (SCREEN_U if cfg["screen"] and night else 1.0)
        s = (1 - ALBEDO) * tau * G[i]
        f = 0.35 - 0.20 * min(1.0, kc[i])  # під густим покривом у ґрунт іде менше сонця
        xo = x_sat(To[i]) * RHo[i] / 100.0
        t, xi, q_cond, q_mist = ti, x, 0.0, 0.0
        back = 1.0 - min(0.95, u / HI)  # частка тепла конденсації, що повертається в повітря, а не йде крізь покриття
        for _ in range(16):
            gv = min(g_max, g_leak + ventilation(vent_ratio, opening, t - To[i], To[i], U10[i], H))
            rh = min(100.0, 100.0 * xi / x_sat(t))
            eto = eto_hour(t, rh, tau * G[i])
            e = kc[i] * eto / 3600.0  # кг/(м²·с)
            room = max(0.0, (x_sat(t) * 0.9 - xi)) * (gv + H / 3600.0)
            fg = min(fog, room)
            tc = t - min(0.95, u / HI) * (t - To[i]) + q_cond / ratio_c * back / HI  # конденсат гріє покриття
            tc = min(tc, t)
            xc = x_sat(tc)
            gc = 0.003 * ratio_c if xi > xc else 0.0
            xn = (H / 3600.0 * x + e + fg + gv * xo + gc * xc) / (H / 3600.0 + gv + gc)
            num = (1 - f) * s + HS * ts + heat + (u * ratio_c + RHO_CP * gv) * To[i] + cair * ti - LAMBDA * (e + fg)
            q_cond = 0.5 * (q_cond + LAMBDA * gc * max(0.0, xi - xc))
            # повітря не тримає більше за насичення: надлишок випадає росою й віддає тепло назад
            q_mist = 0.6 * q_mist + 0.4 * LAMBDA * max(0.0, xn - x_sat(t)) * (H / 3600.0 + gv + gc)
            tn = (num + back * q_cond + q_mist) / (HS + u * ratio_c + RHO_CP * gv + cair)
            t, xi = 0.5 * (t + tn), min(0.5 * (xi + xn), x_sat(max(tn, -40.0)))
        need = max(0.0, u * ratio_c + RHO_CP * gv + HS + cair)
        return t, xi, dict(gv=gv, eto=eto, fog=fg, cond=gc * max(0.0, xi - xc), s=s, f=f, k=need)

    for i in range(n):
        day = G[i] >= 5.0
        hset = cfg["heat_day_c"] if day else cfg["heat_night_c"]
        opening, heat = 0.0, 0.0
        t, xi, r = balance(i, 0.0, 0.0, 0.0)
        if cfg["auto_vent"] and vent_ratio > 0 and t > cfg["vent_c"]:
            t1, x1, r1 = balance(i, 1.0, 0.0, 0.0)
            if t1 >= cfg["vent_c"]:
                opening, t, xi, r = 1.0, t1, x1, r1
            else:  # прочинити рівно настільки, щоб утримати задану температуру
                lo, hi = 0.0, 1.0
                for _ in range(6):
                    mid = (lo + hi) / 2
                    t, xi, r = balance(i, mid, 0.0, 0.0)
                    lo, hi = (mid, hi) if t > cfg["vent_c"] else (lo, mid)
                opening = mid
        elif cfg["auto_vent"] and vent_ratio > 0 and 100 * xi / x_sat(t) > cfg["rh_max"] and t > max(T_MIN + 2, hset):
            opening = 0.1  # мінімальне провітрювання проти вологи
            t, xi, r = balance(i, opening, 0.0, 0.0)
        if cfg["fog"] and t > cfg["vent_c"] + 1 and day:
            t, xi, r = balance(i, opening, 0.0, cfg["fog_g_m2_h"] / 3.6e6)
        if cfg["heating"] and t < hset:
            for _ in range(4):
                heat = min(cfg["heat_w_m2"], max(0.0, heat + (hset - t) * r["k"]))
                t, xi, r = balance(i, opening, heat, 0.0)
        ts += 3600.0 / CS * (r["f"] * r["s"] - HS * (ts - t) - KD * (ts - deep))
        ti, x = t, xi
        rh = min(100.0, 100.0 * xi / x_sat(t))
        for k, v in (("t", t), ("rh", rh), ("vpd", es(t) * (1 - rh / 100)), ("g_in", tau * G[i]), ("eto", r["eto"]),
                     ("etc", r["eto"] * kc[i]), ("vent", 100 * opening), ("ach", r["gv"] * 3600 / H), ("heat", heat),
                     ("fog", r["fog"] * 3600), ("cond", r["cond"] * 3600), ("t_soil", ts)):
            out[k][i] = v
    return dict(out, times=wx["times"], t_out=To, rh_out=RHo, g_out=G, geometry=g)


def inside_weather(wx: dict, cfg: dict, kc=None) -> dict:
    """Погода всередині у форматі, який приймає водний баланс HydroBrain (дощу немає, ra = 295 с/м)."""
    r = simulate(wx, cfg, kc)
    outdoor = ("et0_fao_evapotranspiration", "vapour_pressure_deficit", "dew_point_2m", "cloud_cover")
    out = {k: v for k, v in wx.items() if not k.startswith("soil_") and k not in outdoor}
    n = len(wx["times"])
    out.update(temperature_2m=r["t"], relative_humidity_2m=r["rh"], shortwave_radiation=r["g_in"], precipitation=np.zeros(n),
               precipitation_probability=np.zeros(n), wind_speed_10m=np.full(n, WIND10), soil_temperature_18cm=r["t_soil"])
    return out


def kc_series(times, sowing, crop: dict) -> np.ndarray:
    """Kc за днями від висадки (FAO-56, тривалість фаз); до висадки й після циклу — лише випаровування з ґрунту."""
    total = float(sum(crop["stages"]))
    dvs = np.array([(t - sowing).total_seconds() / 86400.0 / total for t in times])
    return np.where((dvs <= 0) | (dvs > 1), 0.2, cropm.kcb_curve(dvs, crop, key="kc"))


def summary(r: dict, cfg: dict, tz=2.0) -> dict:
    """Показники періоду: температура, вологість, світло, вода, тепло, години поза межами."""
    g = r["geometry"]
    n = len(r["t"])
    days = max(n / 24.0, 1e-6)
    light = r["g_out"] >= 5.0
    heat_kwh_m2 = float(r["heat"].sum()) / 1000.0
    rad_out = float(r["g_out"].sum()) * 0.0036 / days
    to_min = float(r["t_out"].min())
    u = COVERS[cfg["cover"]]["u"] * (SCREEN_U if cfg["screen"] else 1.0)
    need_w = max(0.0, (u * g["cover_m2"] / g["floor_m2"] + RHO_CP * cfg["leak_ach"] * g["mean_height_m"] / 3600.0)
                 * (cfg["heat_night_c"] - to_min))
    pct = lambda m: round(100.0 * float(np.mean(m)), 1)  # noqa: E731
    return dict(
        t_mean=round(float(r["t"].mean()), 1),
        t_day=round(float(r["t"][light].mean()), 1) if light.any() else None,
        t_night=round(float(r["t"][~light].mean()), 1) if (~light).any() else None,
        t_min=round(float(r["t"].min()), 1),
        t_max=round(float(r["t"].max()), 1),
        t_out_mean=round(float(r["t_out"].mean()), 1),
        t_out_min=round(to_min, 1),
        rh_mean=round(float(r["rh"].mean()), 0),
        vpd_day=round(float(r["vpd"][light].mean()), 2) if light.any() else None,
        cold_pct=pct(r["t"] < T_MIN),
        hot_pct=pct(r["t"] > T_HOT),
        extreme_pct=pct(r["t"] > T_MAX),
        frost_h=int(np.sum(r["t"] < 0)),
        rh_low_pct=pct((r["rh"] < RH_OK[0]) & light),
        rh_high_pct=pct(r["rh"] > RH_ROT),
        cond_l_m2=round(float(r["cond"].sum()) / days, 2),
        ach_max=round(float(r["ach"].max()), 1),
        rad_out_mj=round(rad_out, 1),
        dli_mol=round(float(r["g_in"].sum()) * 0.0036 / days * PAR_MOL, 1),
        eto_mm_day=round(float(r["eto"].sum()) / days, 2),
        water_l_day=round(float(r["etc"].sum()) / days * g["floor_m2"], 0),
        heat_kwh_m2=round(heat_kwh_m2, 1),
        heat_kwh=round(heat_kwh_m2 * g["floor_m2"], 0),
        heat_need_kw=round(need_w * g["floor_m2"] / 1000.0, 1),
        heat_have_kw=round(cfg["heat_w_m2"] * g["floor_m2"] / 1000.0, 1) if cfg["heating"] else 0.0,
        days=round(days, 1),
    )


def advice(s: dict, cfg: dict) -> list[dict]:
    """Що змінити насамперед: коди для інтерфейсу, від найнебезпечнішого."""
    out = []
    if s["frost_h"]:
        out.append(dict(level="bad", code="frost", h=s["frost_h"], t=s["t_min"]))
    elif s["cold_pct"] > 5:
        out.append(dict(level="bad", code="cold", pct=s["cold_pct"], limit=T_MIN))
    if cfg["heating"] and s["heat_have_kw"] + 0.05 < s["heat_need_kw"]:
        out.append(dict(level="bad", code="heater_small", have=s["heat_have_kw"], need=s["heat_need_kw"], t=s["t_out_min"]))
    if s["extreme_pct"] > 1:
        out.append(dict(level="bad", code="extreme", pct=s["extreme_pct"], t=s["t_max"]))
    elif s["hot_pct"] > 5:
        out.append(dict(level="warn", code="hot", pct=s["hot_pct"], t=s["t_max"]))
    if cfg["vent_pct"] < VENT_OK[0]:
        out.append(dict(level="warn", code="vent_small", have=cfg["vent_pct"]))
    elif cfg["vent_pct"] > VENT_OK[1]:
        out.append(dict(level="info", code="vent_large", have=cfg["vent_pct"]))
    if s["rh_high_pct"] > 15:
        out.append(dict(level="warn", code="humid", pct=s["rh_high_pct"]))
    if s["rh_low_pct"] > 15:
        out.append(dict(level="warn", code="dry", pct=s["rh_low_pct"]))
    if s["rad_out_mj"] < RAD_MIN:
        out.append(dict(level="warn", code="dark", have=s["rad_out_mj"], need=RAD_MIN))
    if cfg["heating"] and not cfg["screen"] and s["heat_kwh_m2"] > 1:
        out.append(dict(level="info", code="screen", save=round(100 * (1 - SCREEN_U))))
    return out


def daily(r: dict, tz=2.0) -> list[dict]:
    """Добові середні/крайні значення (для графіка за сезон чи рік)."""
    loc = np.array([(t - timedelta(minutes=1) + timedelta(hours=tz)).date().toordinal() for t in r["times"]])
    from datetime import date

    rows = []
    for d in np.unique(loc):
        m = loc == d
        if m.sum() < 12:
            continue
        rows.append(dict(date=date.fromordinal(int(d)).isoformat(), t_min=round(float(r["t"][m].min()), 1),
                         t_mean=round(float(r["t"][m].mean()), 1), t_max=round(float(r["t"][m].max()), 1),
                         t_out=round(float(r["t_out"][m].mean()), 1), rh=round(float(r["rh"][m].mean())),
                         heat_kwh_m2=round(float(r["heat"][m].sum()) / 1000, 2), eto=round(float(r["eto"][m].sum()), 2),
                         rad_out=round(float(r["g_out"][m].sum()) * 0.0036, 1)))
    return rows
