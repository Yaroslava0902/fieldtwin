"""ML поряд із фізикою — на даних конкретного поля. Фізика (FAO-56 + AquaCrop-подібна рослина) лишається основою
рішень; машинне навчання тут уточнює і пояснює, але не замінює її.

1. residual_model — ML-поправка до фізики. Фізика рахує вологу без підтягування до датчика (open-loop); гребенева
   регресія вчиться на її похибці (показ датчика − фізика) за ознаками, що мають агрономічний сенс: модельна θ, опади,
   ETo і поливи за 72 год, стадія розвитку, глибина датчика. Перевірка чесна: розбиття за часом (перші ~70 % показів —
   навчання, решта — перевірка, як у справжньому прогнозі). Поправка вмикається лише якщо на перевірці вона зменшує
   похибку щонайменше на 5 %. Реалізація — numpy (без scikit-learn), тож працює на будь-якому встановленні.

2. anomalies — пошук аномалій у даних журналу: статистика (робастний z за медіаною й MAD) плюс фізичні межі
   водного балансу. Знаходить застиглий датчик, стрибки вологи без поливу чи дощу (забутий запис?), надто швидке
   висихання, викиди відносно фізики, дрейф датчика, незвичні норми поливу (помилка вводу ×10?) і поливи на вологий ґрунт.

3. yield_forecast — прогноз урожаю «фізика + навчання на ваших урожаях»: дві фізичні оцінки (біомаса × індекс урожаю
   і FAO-33 Ky), а поправка поля — емпірично-байєсове стиснення відношень «факт / модель» з минулих сезонів до 1
   (мало даних — поправка обережна). Інтервал ≈ 90 %: розкид фізичних оцінок + невизначеність поправки.
"""

from __future__ import annotations

import math
from datetime import timedelta

import numpy as np

from . import season as se

FEATURES = ("theta_phys", "rain_72h", "eto_72h", "irr_72h", "dvs", "depth")
MIN_READINGS = 8
ROBUST_Z = 3.5


# ------------------------------------------------------------------------------ спільне
def _feature_rows(run, items):
    """items: [(час, глибина см)] → матриця ознак (див. FEATURES)."""
    rows = []
    for t, d in items:
        j = se._hour_index(run["times"], se.utc(t))
        j0 = max(0, j - 72)
        rows.append([
            se.predicted_sensor(run, t, d),
            float(run["rain"][j0 : j + 1].sum()),
            float(run["eto"][j0 : j + 1].sum()),
            float(run["irr"][j0 : j + 1].sum()),
            float(run["dvs"][j]),
            (d or 20.0) / 100.0,
        ])
    return np.array(rows, float)


def ridge_fit(X, y, alpha=3.0):
    """Гребенева регресія в замкненій формі на стандартизованих ознаках: β = (XᵀX + αI)⁻¹ Xᵀ(y − ȳ)."""
    mu, sd = X.mean(0), X.std(0)
    sd = np.where(sd < 1e-9, 1.0, sd)
    Z = (X - mu) / sd
    y0 = float(y.mean())
    beta = np.linalg.solve(Z.T @ Z + alpha * np.eye(Z.shape[1]), Z.T @ (y - y0))
    return dict(mu=mu, sd=sd, beta=beta, b0=y0)


def ridge_predict(m, X):
    return m["b0"] + ((X - m["mu"]) / m["sd"]) @ m["beta"]


def _robust_z(x, floor=1e-9):
    """Робастний z за медіаною й MAD; floor — найменший розкид, щоб однакові значення не робили аномалією будь-яке відхилення."""
    x = np.asarray(x, float)
    med = float(np.median(x))
    mad = float(np.median(np.abs(x - med))) * 1.4826
    return (x - med) / max(mad, floor), med, mad


def _sensors(run, events):
    a, b, off = run["sensor_cal"]
    obs = sorted(events.sensors, key=lambda o: se.utc(o[0]))
    return [(se.utc(t), se.sensor_theta(th, a, b, off), d, jid) for t, th, d, jid in obs]


# ------------------------------------------------------------------------------ 1. ML-поправка до фізики
def residual_model(run, events, now=None, train_frac=0.7, alpha=3.0) -> dict:
    obs = [o for o in _sensors(run, events) if run["times"][0] <= o[0] <= run["times"][-1]]
    out = dict(n=len(obs), need=MIN_READINGS, features=list(FEATURES), enabled=False, status="few")
    if len(obs) < MIN_READINGS:
        return out
    X = _feature_rows(run, [(t, d) for t, _, d, _ in obs])
    y_obs = np.array([th for _, th, _, _ in obs])
    r = y_obs - X[:, 0]  # показ − фізика
    k = max(5, min(len(obs) - 3, int(round(len(obs) * train_frac))))
    m = ridge_fit(X[:k], r[:k], alpha)
    pred = ridge_predict(m, X[k:])
    bias_only = float(r[:k].mean())
    mae_phys = float(np.mean(np.abs(r[k:])))
    mae_bias = float(np.mean(np.abs(r[k:] - bias_only)))
    mae_hyb = float(np.mean(np.abs(r[k:] - pred)))
    enabled = mae_hyb < 0.95 * mae_phys
    full = ridge_fit(X, r, alpha)
    resid = r - ridge_predict(full, X)
    sigma = float(np.std(r[k:] - pred)) if len(r) - k > 1 else float(np.std(resid))
    t_now = min(se.utc(now), run["times"][-1]) if now else run["times"][-1]
    depth = obs[-1][2]
    x_now = _feature_rows(run, [(t_now, depth)])
    corr_now = float(ridge_predict(full, x_now)[0])
    imp = sorted(zip(FEATURES, (full["beta"]).tolist()), key=lambda kv: -abs(kv[1]))
    # ряди для графіка: щодня о 06:00 місцевого часу від першого показу
    tz = float(run["tz"])
    pick = [t for t in run["times"] if (t + timedelta(hours=tz)).hour == 6 and t >= obs[0][0] - timedelta(days=2)]
    Xs = _feature_rows(run, [(t, depth) for t in pick]) if pick else np.zeros((0, len(FEATURES)))
    hyb = Xs[:, 0] + (ridge_predict(full, Xs) if enabled else 0.0) if len(pick) else np.array([])
    out.update(
        status="ok" if enabled else "no_gain",
        enabled=bool(enabled),
        n_train=k,
        n_test=len(obs) - k,
        mae_physics=round(mae_phys, 4),
        mae_bias_only=round(mae_bias, 4),
        mae_hybrid=round(mae_hyb, 4),
        gain=round(1 - mae_hyb / max(mae_phys, 1e-9), 3),
        mean_residual=round(float(r.mean()), 4),
        now=dict(
            time=t_now.isoformat(),
            depth_cm=depth,
            theta_physics=round(float(x_now[0, 0]), 4),
            correction=round(corr_now if enabled else 0.0, 4),
            theta_hybrid=round(float(x_now[0, 0]) + (corr_now if enabled else 0.0), 4),
            sigma=round(sigma, 4),
        ),
        importance=[dict(feature=f, weight=round(w, 4)) for f, w in imp],
        series=dict(
            time=[t.isoformat() for t in pick],
            physics=[round(float(v), 4) for v in Xs[:, 0]] if len(pick) else [],
            hybrid=[round(float(v), 4) for v in hyb],
            obs=[dict(time=t.isoformat(), theta=round(th, 4), train=i < k) for i, (t, th, _, _) in enumerate(obs)],
        ),
    )
    return out


# ------------------------------------------------------------------------------ 2. пошук аномалій
def anomalies(run, events, state_run=None) -> list[dict]:
    """run — фізика без датчика (для викидів і дрейфу відносно фізики); state_run — стан, уточнений датчиком
    (фільтр Калмана), за ним перевіряємо «полив на вологий ґрунт» — так само, як його бачить порада поливу."""
    out = []
    st = state_run or run
    obs = [o for o in _sensors(run, events) if run["times"][0] <= o[0] <= run["times"][-1]]
    fc = float(run["theta_fc"])

    def water_between(t0, t1):
        irr = sum(mm for t, mm, _ in events.irrigation if t0 < se.utc(t) <= t1)
        j0, j1 = se._hour_index(run["times"], t0), se._hour_index(run["times"], t1)
        rain = float(run["rain"][j0 + 1 : j1 + 1].sum())
        eto = float(run["eto"][j0 + 1 : j1 + 1].sum())
        return irr, rain, eto

    # застиглий датчик: ≥5 однакових показів поспіль
    run_len, start = 1, 0
    for i in range(1, len(obs) + 1):
        if i < len(obs) and abs(obs[i][1] - obs[i - 1][1]) < 1e-4:
            run_len += 1
            continue
        if run_len >= 5:
            out.append(dict(code="sensor_flat", severity="warn", time=obs[i - 1][0].isoformat(),
                            entries=[o[3] for o in obs[start:i]], n=run_len, theta=round(obs[i - 1][1], 3)))
        run_len, start = 1, i
    # стрибки й надто швидке висихання між сусідніми показами (фізичні межі водного балансу)
    for a, b in zip(obs, obs[1:]):
        if (b[0] - a[0]) > timedelta(days=10):
            continue
        layer_mm = 1000.0 * min(0.3, max(0.1, (b[2] or 20) / 100 + 0.1))
        need_mm = (b[1] - a[1]) * layer_mm
        irr, rain, eto = water_between(a[0], b[0])
        if b[1] - a[1] > 0.03 and irr + rain < 0.4 * need_mm:
            out.append(dict(code="sensor_jump_no_water", severity="warn", time=b[0].isoformat(), entries=[a[3], b[3]],
                            d_theta=round(b[1] - a[1], 3), need_mm=round(need_mm, 1), water_mm=round(irr + rain, 1)))
        drop_mm = -need_mm
        if a[1] - b[1] > 0.03 and a[1] < fc and drop_mm > 1.6 * eto + 5:
            out.append(dict(code="sensor_drop_fast", severity="info", time=b[0].isoformat(), entries=[a[3], b[3]],
                            d_theta=round(b[1] - a[1], 3), drop_mm=round(drop_mm, 1), eto_mm=round(eto, 1)))
    # викиди й дрейф відносно фізики (без підтягування до датчика)
    if len(obs) >= 6:
        phys = np.array([se.predicted_sensor(run, t, d) for t, _, d, _ in obs])
        r = np.array([th for _, th, _, _ in obs]) - phys
        z, med, mad = _robust_z(r)
        for o, zi, ri in zip(obs, z, r):
            if abs(zi) > ROBUST_Z and abs(ri - med) > 0.03:
                out.append(dict(code="sensor_outlier", severity="info", time=o[0].isoformat(), entries=[o[3]],
                                z=round(float(zi), 1), residual=round(float(ri), 3)))
        days = np.array([(o[0] - obs[0][0]).total_seconds() / 86400 for o in obs])
        if len(obs) >= 8 and days[-1] >= 14:
            slope, _ = np.polyfit(days, r, 1)
            rho = float(np.corrcoef(days, r)[0, 1]) if np.std(r) > 1e-9 else 0.0
            if abs(slope * days[-1]) > 0.03 and abs(rho) > 0.6:
                out.append(dict(code="sensor_drift", severity="warn", time=obs[-1][0].isoformat(), entries=[],
                                per_week=round(float(slope) * 7, 4), total=round(float(slope * days[-1]), 3)))
    # поливи: незвична норма (робастний z за логарифмом) і полив на вологий ґрунт
    irr = sorted(events.irrigation, key=lambda e: se.utc(e[0]))
    if len(irr) >= 6:
        z, med, _ = _robust_z(np.log([max(mm, 0.1) for _, mm, _ in irr]), floor=0.25)  # ±25 % норми — звичайний розкид
        for (t, mm, _), zi in zip(irr, z):
            if zi > ROBUST_Z or mm > 150:
                out.append(dict(code="irrigation_unusual", severity="warn", time=se.utc(t).isoformat(), entries=[],
                                mm=round(mm, 1), typical_mm=round(float(np.exp(med)), 1)))
    for t, mm, _ in irr:
        t = se.utc(t)
        if not st["times"][0] <= t <= st["times"][-1]:
            continue
        j = max(0, se._hour_index(st["times"], t) - 1)
        raw = float(st["raw"][j])
        if raw > 1 and float(st["dr"][j]) < 0.15 * raw and mm >= 5:
            out.append(dict(code="irrigation_wet_soil", severity="info", time=t.isoformat(), entries=[], mm=round(mm, 1),
                            depletion_mm=round(float(st["dr"][j]), 1), raw_mm=round(raw, 1)))
    return _group(out)


def _group(items, limit=2):
    """Однакові повторювані аномалії (≥ 3) — одним записом із кількістю, періодом і сумою, щоб не було шуму."""
    by = {}
    for a in items:
        by.setdefault(a["code"], []).append(a)
    out = []
    for code, xs in by.items():
        if len(xs) <= limit:
            out += xs
            continue
        xs.sort(key=lambda a: a["time"])
        g = dict(code=code + "_many", severity=max((a["severity"] for a in xs), key=lambda v: v == "warn"), time=xs[-1]["time"],
                 entries=[e for a in xs for e in a.get("entries", [])], n=len(xs), first=xs[0]["time"], last=xs[-1]["time"])
        if "mm" in xs[0]:
            g["mm"] = round(sum(a["mm"] for a in xs), 1)
        out.append(g)
    out.sort(key=lambda a: a["time"], reverse=True)
    return out


# ------------------------------------------------------------------------------ 3. прогноз урожаю
def yield_forecast(summary: dict, history: list[dict], crop_id: str) -> dict:
    """history: [dict(crop, ratio, season, observed_t_ha, model_t_ha, basis)] — минулі сезони з записаним урожаєм."""
    dry = summary.get("yield_dry_t_ha")
    fresh = summary.get("yield_fresh_t_ha")
    ky = summary.get("ky_yield_t_ha")
    if dry is None or dry <= 0:
        return dict(status="no_model")
    to_fresh = (fresh / dry) if fresh and dry else None
    # FAO-33 рахує від довідкової товарної (сирої) врожайності — у суху масу через частку сухої речовини
    ky_dry = (ky / to_fresh) if (ky and to_fresh) else None
    # Це не два вимірювання одного числа, а дві межі: FAO-33 від середньої врожайності — «як зазвичай у нас»,
    # біомаса × HI — «якби заважали лише вода й погода». Тому середина — геометрична, а розбіжність методів і є діапазоном.
    # Верхню межу обрізано на 2,5 довідкової врожайності (евристика): вище в полі без інтенсивної технології не буває.
    ref = summary.get("ref_yield_t_ha")
    cap = 2.5 * ref / to_fresh if ref and to_fresh else None
    top = min(dry, cap) if cap else dry
    methods = [m for m in (top, ky_dry) if m is not None and m > 0]
    base = float(np.exp(np.mean(np.log(methods))))
    w = np.array([1.0 if h["crop"] == crop_id else 0.5 for h in history])
    rr = np.array([h["ratio"] for h in history], float)
    n0 = 2.0  # «уявні» сезони з відношенням 1: мало даних — поправка обережна
    k = float((np.sum(w * rr) + n0) / (np.sum(w) + n0)) if len(rr) else 1.0
    sd_r = float(np.std(rr, ddof=1)) if len(rr) >= 2 else 0.2
    se_k = sd_r / np.sqrt(np.sum(w) + n0)
    # розбіжність методів важить дедалі менше, що більше власних урожаїв записано; 10 % — похибка самої моделі
    gap = (math.log(max(methods)) - math.log(min(methods))) / 2 * n0 / (n0 + float(np.sum(w)))
    half = float(np.sqrt(gap**2 + 0.10**2 + (1.645 * se_k / max(k, 0.2)) ** 2 * (len(rr) > 0)))
    hyb, low, high = base * k, base * k * math.exp(-half), base * k * math.exp(half)
    conv = (lambda v: round(v * to_fresh, 1)) if to_fresh else (lambda v: None)
    return dict(
        status="ok",
        physics=dict(dry_t_ha=round(base, 2), biomass_hi=dry, ky_dry=round(ky_dry, 2) if ky_dry else None, ky_fresh=ky,
                     fresh_t_ha=conv(base)),
        field_factor=round(k, 3),
        n_seasons=len(history),
        history=history,
        hybrid=dict(dry_t_ha=round(hyb, 2), low=round(low, 2), high=round(high, 2),
                    fresh_t_ha=conv(hyb), fresh_low=conv(low), fresh_high=conv(high)),
        stress_days=summary.get("stress_days"),
        t_ratio=summary.get("t_ratio"),
    )
