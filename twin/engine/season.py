"""Сезонний прогін двійника: та сама фізика HydroBrain (FAO-56, два шари, сніг, солі), але від сівби до кінця
сезону за один раз і з записом погодинних рядів.

Навіщо окремо від HydroBrain.recommend: рекомендація рахує лише «зараз + 72 год» і зберігає стан. Двійнику ж
потрібна вся історія (рослина, карта зі слайдером часу, «машина часу», сценарії, перевірка калібрування на
відкладених даних). Тут нічого не зберігається у файл поля — це чисті обчислення над копією параметрів.

Відповідність HydroBrain: прогін повторює історичну частину recommend() — ті самі prepare/run, фільтр Калмана
з тими самими похибками, полив циклами, калібрування датчика θ = a + b·показ − зсув.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone

import numpy as np

from hydrobrain import crop as cropm
from hydrobrain.assimilation import SoilMoistureKalman
from hydrobrain.balance import WaterBalanceEngine
from hydrobrain.brain import _fill_weather_gaps, _hour_index, _initial_depletion, _sensor_layer, _soil_temp, _utc


def utc(x) -> datetime:
    return _utc(x)


@dataclass
class Events:
    """Події сезону з журналу (уже в «модельних» одиницях)."""

    irrigation: list = field(default_factory=list)  # (час, мм брутто, цикли: bool)
    sensors: list = field(default_factory=list)  # (час, θ показ, глибина см, id запису)
    fertilizer: list = field(default_factory=list)  # dict(time, dose_kg_ha, type)
    rain: list = field(default_factory=list)  # (час, мм за 24 год до часу)


def apply_rain_gauge(W: dict, times: list, rain_obs: list) -> int:
    """Дощомір замінює модельні опади за 24 год до запису: масштабує годинний розподіл або, якщо модель дощу
    не бачила, кладе виміряну суму на 3 години перед записом. Повертає кількість застосованих записів."""
    if not rain_obs:
        return 0
    pr = np.nan_to_num(np.asarray(W["precipitation"], float)).copy()
    used = 0
    for t, mm in sorted(rain_obs):
        j1 = _hour_index(times, t)
        if j1 <= 0 or times[0] > t:
            continue
        j0 = max(0, j1 - 23)
        model = float(pr[j0 : j1 + 1].sum())
        if model > 0.05:
            pr[j0 : j1 + 1] *= mm / model
        else:
            pr[j0 : j1 + 1] = 0.0
            k0 = max(j0, j1 - 2)
            pr[k0 : j1 + 1] = mm / (j1 + 1 - k0)
        used += 1
    W["precipitation"] = pr
    return used


def replay(
    P: dict,
    wx: dict,
    sowing,
    end,
    ev: Events,
    assimilate=True,
    assim_until=None,
    kc_ratio=None,
    dvs_speed=1.0,
    dr0=None,
    k0=1.0,
    controller=None,
) -> dict:
    """
    Прогін сезону [сівба − 1 доба, end].
    P          — параметри поля (HydroBrain), можна з поправками (калібрування);
    wx         — погодинна погода, що покриває інтервал;
    assimilate — фільтр Калмана за показами датчика (лише покази з часом ≤ assim_until);
    kc_ratio   — погодинний множник (Kcb − Kmin): так динамічна рослина повертає свій розвиток у водний баланс;
    dvs_speed  — множник швидкості розвитку (калібрування фенології);
    k0         — стартова поправка транспірації поля (калібрування; далі її веде фільтр Калмана);
    controller — необов'язково, f(i, times, dr, raw, taw, irr) після кожної години: може записати полив у irr[i+1…]
                 (так моделюються стратегії «за порадою» / «за порогом» у сценаріях);
    Повертає погодинні ряди та метадані.
    """
    sowing, end = utc(sowing), utc(end)
    eng = WaterBalanceEngine(P)
    crop = eng.crop
    start = sowing - timedelta(days=1)
    tt = wx["times"]
    i_a = next((i for i, t in enumerate(tt) if t > start), None)
    if i_a is None or tt[-1] < start + timedelta(days=2):
        raise ValueError("Погода не покриває сезон від сівби")
    i_b = next((i for i, t in enumerate(tt) if t > end), len(tt))
    times = tt[i_a:i_b]
    T = len(times)
    W = {
        k: (np.asarray(v, float)[i_a:i_b] if isinstance(v, (list, np.ndarray)) and len(v) == len(tt) else v)
        for k, v in wx.items()
        if k not in ("times",) and not k.startswith("_")
    }
    _fill_weather_gaps(W)
    n_gauge = apply_rain_gauge(W, times, ev.rain)
    tz = P.get("tz_offset_h") if P.get("tz_offset_h") is not None else 2.0
    dvs = cropm.development_series(times, W["temperature_2m"], sowing, crop, P.get("dev_mode", "thermal"))
    if dvs_speed != 1.0:
        dvs = np.clip(dvs * float(dvs_speed), 0.0, 1.2)
    fert = [dict(e, time=utc(e["time"])) for e in ev.fertilizer if e.get("time")]
    S = eng.prepare(times, W, dvs, _soil_temp(W), fert, tz)
    if kc_ratio is not None:
        r = np.clip(np.asarray(kc_ratio, float)[:T], 0.2, 1.6)
        S.kcb = cropm.KC_MIN + (S.kcb - cropm.KC_MIN) * r
        S.kcb = np.minimum(S.kcb, S.kcmax - 0.01)
    rain = np.nan_to_num(np.asarray(W["precipitation"], float))
    irr = np.zeros(T)
    irr_infil = np.full(T, eng.infiltration_fraction())
    for t, mm, cycles in ev.irrigation:
        t = utc(t)
        if t < times[0] - timedelta(hours=1) or t > times[-1]:
            continue
        j = _hour_index(times, t)
        irr[j] += float(mm)
        if cycles:
            irr_infil[j] = 1.0
    taw0 = eng.taw(S.zr[0])
    if dr0 is None:
        dr0, sig0, init_note = _initial_depletion(eng, S, W, start, taw0)
    else:
        sig0, init_note = max(0.25 * taw0, 5.0), "Стартова вологість задана"
    state = eng.init_state(1, dr0, zr0=S.zr[0])
    kal = SoilMoistureKalman(
        dr0, sig0, sigma_bias0=0.008 if P.get("sensor_calibrated") else 0.02, du0=float(state["du"][0]), k0=float(k0)
    )
    obs = {}
    lim = utc(assim_until) if assim_until is not None else None
    if assimilate:
        for t, th, depth, jid in ev.sensors:
            t = utc(t)
            if lim is not None and t > lim:
                continue
            if t < times[0] or t > times[-1]:
                continue
            obs.setdefault(_hour_index(times, t), []).append(dict(theta=th, depth_cm=depth, jid=jid, time=t))
    sens_off = float(P.get("sensor_offset", 0.0))
    cal = P.get("sensor_calib") or [0.0, 1.0]
    cal_a, cal_b = float(cal[0]), float(cal[1])
    logs = []
    lk = [kal.k_field]

    def cb(i, stt, flux):
        if obs:
            kal.predict(stt["dr"][0], flux, du_model=float(stt["du"][0]))
        if controller is not None:
            controller(i, times, float(stt["dr"][0]), float(flux["raw"][0]), float(flux["taw"][0]), irr)
        if i in obs:
            for e in obs[i]:
                sat_cap = eng.sat_unit * S.zr[i]
                th = sensor_theta(e["theta"], cal_a, cal_b, sens_off)
                layer = _sensor_layer(e.get("depth_cm"), flux, S.zr[i])
                info = kal.update(
                    th,
                    S.zr[i],
                    eng.hyd["theta_fc"],
                    P.get("sigma_sens", 0.01),
                    P.get("sigma_spat", 0.015),
                    e.get("depth_cm"),
                    dr_bounds=(-sat_cap, float(flux["taw"][0])),
                    t=times[i],
                    layer=layer,
                )
                info = dict(info, jid=e["jid"])
                logs.append(info)
                if info["accepted"]:
                    lk[0] = kal.k_field
            stt["dr"][0] = kal.dr
            stt["du"][0] = kal.du

    state, rec = eng.run(
        S, state, rain, irr, learn_k=lk, i0=0, i1=T, irr_infil=irr_infil, callback=cb if (obs or controller is not None) else None
    )
    g = {k: v[0] for k, v in rec.items()}
    ks = g["ks"]
    tpot = np.where(ks > 0.05, g["t"] / np.maximum(ks, 0.05), S.kcb * S.eto * S.kx)
    return dict(
        times=times,
        theta=g["theta"],
        theta_up=g["theta_up"],
        dr=g["dr"],
        du=g["du"],
        taw=g["taw"],
        raw=g["raw"],
        ks=ks,
        t=g["t"],
        tpot=np.maximum(tpot, g["t"]),
        et=g["et"],
        e=g["e"],
        dp=g["dp"],
        ro=g["ro"],
        eto=S.eto,
        kcb=S.kcb,
        fc=S.fc,
        zr=S.zr,
        dvs=dvs,
        t_air=S.t_air,
        rain=rain,
        irr=irr,
        ece=g["ece"],
        swe=g["swe"],
        theta_fc=float(eng.hyd["theta_fc"]),
        theta_wp=float(eng.hyd["theta_wp"]),
        sensor_cal=(cal_a, cal_b, sens_off),
        kalman_logs=logs,
        k_field=float(kal.k_field),
        init_note=init_note,
        gauge_used=n_gauge,
        crop=crop,
        tz=tz,
        zu=0.3,
    )


def sensor_theta(raw, a=0.0, b=1.0, off=0.0) -> float:
    th = float(raw)
    th = th / 100.0 if th > 1.0 else th
    return a + b * th - off


def predicted_sensor(run: dict, t, depth_cm=None) -> float:
    """Модельна θ на глибині датчика в момент t (верхній шар 0–0.3 м або нижній), м³/м³."""
    j = _hour_index(run["times"], utc(t))
    zr = float(run["zr"][j])
    zu = min(0.3, zr)
    depth = 20.0 if depth_cm is None else float(depth_cm)
    if zr <= zu + 1e-6 or depth <= zu * 100:
        return float(run["theta_up"][j]) if zr > zu + 1e-6 else float(run["theta"][j])
    dl = max(float(run["dr"][j]) - float(run["du"][j]), 0.0)
    return float(run["theta_fc"] - dl / (1000.0 * max(zr - zu, 1e-3)))


def daily(run: dict) -> dict:
    """Добові підсумки (місцева доба) для рослини, карти й графіків."""
    tz = float(run["tz"])
    loc = np.array([(t + timedelta(hours=tz)).date().toordinal() for t in run["times"]])
    days = np.unique(loc)
    out = {
        k: []
        for k in (
            "date",
            "theta",
            "theta_up",
            "dr",
            "taw",
            "raw",
            "ks",
            "ks_min",
            "t",
            "tpot",
            "et",
            "eto",
            "rain",
            "irr",
            "dp",
            "ro",
            "dvs",
            "tmean",
            "tmax",
            "tmin",
            "kcb",
            "fc",
            "zr",
            "aw_pct",
        )
    }
    from datetime import date as _d

    for d in days:
        m = loc == d
        last = np.nonzero(m)[0][-1]
        out["date"].append(_d.fromordinal(int(d)).isoformat())
        for k in ("theta", "theta_up", "dr", "taw", "raw", "dvs", "kcb", "fc", "zr"):
            out[k].append(float(run[k][last]))
        for k in ("t", "tpot", "et", "eto", "rain", "irr", "dp", "ro"):
            out[k].append(float(np.sum(run[k][m])))
        out["ks"].append(float(np.mean(run["ks"][m])))
        out["ks_min"].append(float(np.min(run["ks"][m])))
        out["tmean"].append(float(np.mean(run["t_air"][m])))
        out["tmax"].append(float(np.max(run["t_air"][m])))
        out["tmin"].append(float(np.min(run["t_air"][m])))
        out["aw_pct"].append(float(100 * max(0.0, 1 - run["dr"][last] / max(run["taw"][last], 1e-6))))
    return {k: (np.round(np.asarray(v), 4).tolist() if k != "date" else v) for k, v in out.items()}


def now_utc():
    return datetime.now(timezone.utc)
