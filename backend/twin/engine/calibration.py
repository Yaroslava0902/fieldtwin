"""Калібрування з вимірюваним ефектом: чи справді дані поля роблять двійник точнішим.

Порівнюються чотири варіанти на тих самих показах датчика, розділених за часом (перші ~70 % — навчання,
решта — перевірка; майбутнє ніколи не «підглядається»):

  A. Лише фізика     — HydroBrain із довідниковими параметрами, датчик не використовується взагалі;
  B. + асиміляція    — фільтр Калмана підправляє СТАН (вологу) за кожним показом;
  C. + калібрування  — ще й ПАРАМЕТРИ поля (θFC, θWP, поправка транспірації) підібрано на навчальній частині;
  D. + ML-поправка   — ще й гребенева регресія на залишках (вмикається лише якщо зменшує похибку на перехресній
                       перевірці всередині навчальної частини — так само, як у HydroBrain).

Дві метрики на перевірочній частині (м³/м³):
  * «наступний вимір» — похибка прогнозу кожного показу з усіх попередніх (так двійник працює щодня);
  * «без нових вимірів» — прогноз усього перевірочного періоду лише з даних навчальної частини.

Параметри підбираються за похибкою прогнозу на 2–6 діб уперед усередині навчальної частини (фільтр бачить кожен
3-й показ, оцінка — на решті): це стійко до невідомої стартової вологості й чутливо до параметрів ґрунту.
"""

from __future__ import annotations

from datetime import timedelta

import numpy as np

from agrozone.errors import UserError
from hydrobrain.balance import WaterBalanceEngine

from . import season as se

VARIANTS = ("A", "B", "C", "D")  # підписи варіантів — у словниках інтерфейсу


def _metrics(err):
    e = np.asarray([x for x in err if x is not None and np.isfinite(x)], float)
    if not e.size:
        return None
    return dict(
        rmse=round(float(np.sqrt(np.mean(e**2))), 4),
        mae=round(float(np.mean(np.abs(e))), 4),
        bias=round(float(np.mean(e)), 4),
        n=int(e.size),
    )


def _open_loop_pred(run, obs):
    """Прогноз показу без нових вимірів: модельна θ на глибині датчика + зсув датчика, оцінений фільтром."""
    acc = [log for log in run["kalman_logs"] if log.get("accepted")]
    bias = float(acc[-1]["bias"]) if acc else 0.0
    return [se.predicted_sensor(run, t, d) + bias for t, _, d, _ in obs]


def _obs_theta(run, obs):
    a, b, off = run["sensor_cal"]
    return [se.sensor_theta(th, a, b, off) for _, th, _, _ in obs]


def _innov(run, ids):
    """Похибка прогнозу кожного показу (до його врахування) з журналу фільтра Калмана."""
    by = {log["jid"]: log for log in run["kalman_logs"]}
    return [(-by[i]["innovation"] if i in by else None) for i in ids]  # прогноз − показ


def _features(run, obs):
    rows = []
    for t, _, d, _ in obs:
        j = se._hour_index(run["times"], se.utc(t))
        j0 = max(0, j - 72)
        rows.append(
            [
                se.predicted_sensor(run, t, d),
                float(run["rain"][j0 : j + 1].sum()),
                float(run["eto"][j0 : j + 1].sum()),
                float(run["irr"][j0 : j + 1].sum()),
                float(run["dvs"][j]),
                (d or 20.0) / 100.0,
            ]
        )
    return np.array(rows)


def experiment(P: dict, wx: dict, sowing, ev: se.Events, end=None, train_frac=0.7, progress=None) -> dict:
    obs = sorted(ev.sensors, key=lambda o: se.utc(o[0]))
    if len(obs) < 6:
        raise UserError("experiment_few_sensors", need=6)
    span = (se.utc(obs[-1][0]) - se.utc(obs[0][0])).days
    if span < 7:
        raise UserError("experiment_short_span", need_days=7)
    k = max(3, min(len(obs) - 2, int(round(len(obs) * train_frac))))
    train, test = obs[:k], obs[k:]
    split = se.utc(train[-1][0]) + (se.utc(test[0][0]) - se.utc(train[-1][0])) / 2
    end = end or se.utc(obs[-1][0]) + timedelta(hours=2)
    test_ids = [o[3] for o in test]
    out = dict(n_train=len(train), n_test=len(test), split=split.isoformat(), variants={}, notes=[])

    def run(Pv, assimilate, until=None, k0=1.0):
        return se.replay(Pv, wx, sowing, end, ev, assimilate=assimilate, assim_until=until, k0=k0)

    # A — лише фізика
    rA = run(P, False)
    yt = _obs_theta(rA, test)
    pA = _open_loop_pred(rA, test)
    errA = [p - y for p, y in zip(pA, yt)]
    out["variants"]["A"] = dict(next=_metrics(errA), open=_metrics(errA))
    # B — асиміляція
    rB1 = run(P, True)  # усі покази: похибка «наступного виміру»
    rB2 = run(P, True, split)  # лише навчальні: прогноз без нових вимірів
    out["variants"]["B"] = dict(
        next=_metrics(_innov(rB1, test_ids)), open=_metrics([p - y for p, y in zip(_open_loop_pred(rB2, test), yt)])
    )
    # C — калібрування параметрів (координатний спуск за похибкою наступного виміру на навчальній частині)
    hyd = WaterBalanceEngine(P).hyd
    base = dict(theta_fc=float(hyd["theta_fc"]), theta_wp=float(hyd["theta_wp"]), k0=1.0)
    train_ids = [o[3] for o in train]

    # асимілюємо кожен 3-й навчальний показ, а похибку рахуємо на решті (прогноз на 2–6 діб уперед):
    # так параметри впливають на оцінку сильніше, ніж при прогнозі лише наступного виміру
    anchor = {o[3] for j, o in enumerate(train) if j % 3 == 0}
    held = [o for o in train if o[3] not in anchor]

    def score(c):
        Pc = dict(P, theta_fc=c["theta_fc"], theta_wp=c["theta_wp"])
        evc = se.Events(
            irrigation=ev.irrigation, sensors=[o for o in train if o[3] in anchor], fertilizer=ev.fertilizer, rain=ev.rain
        )
        r = se.replay(Pc, wx, sowing, split, evc, assimilate=True, k0=c["k0"])
        held_ok = [o for o in held if se.utc(o[0]) > se.utc(train[0][0])]
        if not held_ok:
            return 9.0
        e = [p - y for p, y in zip(_open_loop_pred(r, held_ok), _obs_theta(r, held_ok))]
        return float(np.sqrt(np.mean(np.square(e))))

    best, best_s = dict(base), score(base)
    grid = dict(
        theta_fc=[base["theta_fc"] + d for d in (-0.06, -0.04, -0.02, 0.02, 0.04, 0.06)],
        theta_wp=[base["theta_wp"] + d for d in (-0.04, -0.02, 0.02, 0.04)],
        k0=[0.75, 0.9, 1.1, 1.25],
    )
    tried = 1
    for key in ("theta_fc", "theta_wp", "k0"):
        for v in grid[key]:
            c = dict(best, **{key: v})
            if c["theta_fc"] - c["theta_wp"] < 0.05 or c["theta_wp"] < 0.02:
                continue
            s = score(c)
            tried += 1
            if s < best_s - 1e-5:
                best, best_s = c, s
        if progress:
            progress(key)
    Pc = dict(P, theta_fc=best["theta_fc"], theta_wp=best["theta_wp"])
    rC1 = run(Pc, True, k0=best["k0"])
    rC2 = run(Pc, True, split, k0=best["k0"])
    innC = _innov(rC1, test_ids)
    openC = [p - y for p, y in zip(_open_loop_pred(rC2, test), yt)]
    out["variants"]["C"] = dict(next=_metrics(innC), open=_metrics(openC))
    out["calibrated"] = dict(
        theta_fc=round(best["theta_fc"], 4),
        theta_wp=round(best["theta_wp"], 4),
        k_transp=round(best["k0"], 3),
        base_theta_fc=round(base["theta_fc"], 4),
        base_theta_wp=round(base["theta_wp"], 4),
        train_rmse=round(best_s, 4),
        train_rmse_base=round(score(base), 4),
        replays=tried,
    )
    # D — ML-поправка залишків (гребенева регресія), лише якщо допомагає на перехресній перевірці
    rCt = se.replay(Pc, wx, sowing, end, ev, assimilate=True, assim_until=split, k0=best["k0"])
    y_tr = np.array([x if x is not None else np.nan for x in _innov(rCt, train_ids)], float)
    X_tr = _features(rCt, train)
    ok = np.isfinite(y_tr)
    ok[0] = False
    ml = dict(enabled=False, reason=None)
    corr_next, corr_open = innC, openC
    if ok.sum() >= 8:
        from sklearn.linear_model import Ridge
        from sklearn.model_selection import KFold, cross_val_predict

        Xs, ys = X_tr[ok], y_tr[ok]
        mu, sd = Xs.mean(0), Xs.std(0) + 1e-9
        cv = KFold(n_splits=min(5, int(ok.sum()) // 2))
        pred = cross_val_predict(Ridge(alpha=3.0), (Xs - mu) / sd, ys, cv=cv)
        rm_ml = float(np.sqrt(np.mean((ys - pred) ** 2)))
        rm_0 = float(np.sqrt(np.mean(ys**2)))
        ml.update(cv_rmse=round(rm_ml, 4), cv_rmse_without=round(rm_0, 4))
        if rm_ml < 0.95 * rm_0:
            mdl = Ridge(alpha=3.0).fit((Xs - mu) / sd, ys)
            fx_next = mdl.predict((_features(rC1, test) - mu) / sd)
            fx_open = mdl.predict((_features(rC2, test) - mu) / sd)
            corr_next = [(e - f) if e is not None else None for e, f in zip(innC, fx_next)]
            corr_open = [e - f for e, f in zip(openC, fx_open)]
            ml.update(enabled=True, reason="ml_helps_cv")
        else:
            ml["reason"] = "ml_no_gain_cv"
    else:
        ml["reason"] = "ml_too_few"
    out["ml"] = ml
    out["variants"]["D"] = dict(next=_metrics(corr_next), open=_metrics(corr_open))
    # ряди для графіка: модельна θ на глибині першого датчика + покази
    depth = obs[0][2]
    days = sorted({(t.date()) for t in rA["times"] if t >= se.utc(obs[0][0]) - timedelta(days=3)})
    pick = [t for t in rA["times"] if t.hour == 6 and t.date() in days]
    out["series"] = dict(
        time=[t.isoformat() for t in pick],
        A=[round(se.predicted_sensor(rA, t, depth), 4) for t in pick],
        B=[round(se.predicted_sensor(rB2, t, depth), 4) for t in pick],
        C=[round(se.predicted_sensor(rC2, t, depth), 4) for t in pick],
        obs=[
            dict(time=se.utc(o[0]).isoformat(), theta=round(y, 4), train=o in train, depth=o[2])
            for o, y in zip(obs, _obs_theta(rA, obs))
        ],
    )
    best_v = min(VARIANTS, key=lambda v: (out["variants"][v]["next"] or {"rmse": 9})["rmse"])
    out["best"] = best_v
    gain = None
    if out["variants"]["A"]["open"] and out["variants"][best_v]["next"]:
        gain = 1 - out["variants"][best_v]["next"]["rmse"] / max(out["variants"]["A"]["open"]["rmse"], 1e-9)
    out["improvement_vs_physics"] = round(gain, 3) if gain is not None else None
    vb, vc = out["variants"]["B"], out["variants"]["C"]
    better = bool(
        vc["next"]
        and vb["next"]
        and vc["open"]
        and vb["open"]
        and vc["next"]["rmse"] < 0.97 * vb["next"]["rmse"]
        and vc["open"]["rmse"] <= vb["open"]["rmse"]
    )
    out["apply_recommended"] = better
    out["verdict"] = "calibration_better" if better else "calibration_not_better"
    return out
