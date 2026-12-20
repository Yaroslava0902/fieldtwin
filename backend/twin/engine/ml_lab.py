"""ML-лабораторія двійника: чи допомагає машинне навчання прогнозувати вологу в ґрунті — і де саме.

Задача (регресія): передбачити зміну відносної вологості кореневої зони 0–100 см за h діб (1 або 2):
    y = w(d + h) − w(d),
де w — вологість ERA5-Land у відносних одиницях (0 — найсухіше за сезони, 1 — найвологіше). Похибки показуємо
у % об'ємної вологості (множимо на діапазон θ точки), щоб їх можна було уявити.

Дані: набір HydroBrain (twin/data/hydro_daily.csv.gz) — 14 агроточок України, вегетаційні сезони 2016–2025,
≈ 32 тис. діб. Фізика ТА САМА, що в двійнику: колонки phys/ph_* — це прогін водного балансу HydroBrain (FAO-56)
від спостереженого стану на ті самі доби (research/stage2/build_dataset.py). Ознаки й поділ — спільні
з дослідженнями HydroBrain (twin/engine/ml_data.py),
щоб результати можна було порівнювати.

Що порівнюється:
  * еталони: M0 «нічого не зміниться» (персистентність); M1 лише фізика; M1c фізика + лінійне калібрування на точку;
  * п'ять родин ML (k-найближчих сусідів, гребенева регресія, випадковий ліс, градієнтний бустинг, нейромережа):
      «лише дані» — стан ґрунту, минула погода, погода на горизонт, сезон;
      «+ фізика»   — ті самі ознаки + прогноз фізичної моделі та її потоки (фізично-інформоване ML);
  * гібрид: фізика (калібрована) + бустинг на її залишках.
Перевірки:
  1) за часом: навчання 2016–2021, тест 2023–2025 (майбутнє не «підглядається»);
  2) за простором: GroupKFold за точками — модель не бачила цієї точки взагалі (як нове поле);
  3) реальний прогноз погоди 2024–2025 замість фактичної погоди (як у роботі);
  4) крива навчання: скільки діб даних треба, щоб ML обігнало фізику (важливо для нового поля);
  5) важливість ознак (перестановкова): що модель насправді використовує.

Запуск: python -m twin.engine.ml_lab  (≈ 2–4 хв) → twin/data/ml_results_h1.json (його показує вкладка «ML»).
"""

from __future__ import annotations

import json
import sys
import time
import warnings
from pathlib import Path

import numpy as np

try:  # scikit-learn потрібен лише для запуску лабораторії; без нього сервер працює, а вкладка ML показує збережені результати
    from sklearn.ensemble import HistGradientBoostingRegressor, RandomForestRegressor
    from sklearn.impute import SimpleImputer
    from sklearn.inspection import permutation_importance
    from sklearn.linear_model import Ridge
    from sklearn.model_selection import GroupKFold
    from sklearn.neighbors import KNeighborsRegressor
    from sklearn.neural_network import MLPRegressor
    from sklearn.pipeline import make_pipeline
    from sklearn.preprocessing import StandardScaler

    SKLEARN_ERROR = None
except ImportError as exc:  # noqa: BLE001
    SKLEARN_ERROR = str(exc)

from . import ml_data as md

OUT = Path(__file__).resolve().parents[1] / "data"
TRAIN_YEARS, TEST_YEARS = list(range(2016, 2022)), [2023, 2024, 2025]
SEED = 0
FAMILIES = {  # назви моделей і ознак — у словниках інтерфейсу (UA/EN)
    "knn": (
        lambda: make_pipeline(
            SimpleImputer(strategy="median"), StandardScaler(), KNeighborsRegressor(n_neighbors=15, weights="distance")
        )
    ),
    "ridge": (lambda: make_pipeline(SimpleImputer(strategy="median"), StandardScaler(), Ridge(alpha=1.0))),
    "rf": (
        lambda: make_pipeline(
            SimpleImputer(strategy="median"),
            RandomForestRegressor(
                n_estimators=200, max_depth=16, min_samples_leaf=5, max_features=0.5, n_jobs=-1, random_state=SEED
            ),
        )
    ),
    "gb": (
        lambda: HistGradientBoostingRegressor(
            learning_rate=0.05, max_iter=500, max_leaf_nodes=31, min_samples_leaf=40, l2_regularization=1.0, random_state=SEED
        )
    ),
    "mlp": (
        lambda: make_pipeline(
            SimpleImputer(strategy="median"),
            StandardScaler(),
            MLPRegressor(
                hidden_layer_sizes=(64, 32),
                alpha=1e-3,
                learning_rate_init=1e-3,
                max_iter=200,
                early_stopping=True,
                random_state=SEED,
            ),
        )
    ),
}


def load():
    df = md.load()
    return df[df["site"].isin(md.UA_SITES)].reset_index(drop=True)


def _metrics(y, p, rng_theta):
    """MAE/RMSE у % об. вологості, R² і «вміння» відносно персистентності (1 − MAE/MAE₀)."""
    e = (np.asarray(p) - np.asarray(y)) * rng_theta * 100
    y_ = np.asarray(y)
    r2 = 1 - np.sum((np.asarray(p) - y_) ** 2) / max(np.sum((y_ - y_.mean()) ** 2), 1e-12)
    mae0 = float(np.mean(np.abs(y_ * rng_theta * 100)))
    mae = float(np.mean(np.abs(e)))
    return dict(
        mae=round(mae, 4),
        rmse=round(float(np.sqrt(np.mean(e**2))), 4),
        r2=round(float(r2), 4),
        bias=round(float(np.mean(e)), 4),
        skill=round(1 - mae / max(mae0, 1e-9), 3),
        n=int(len(y_)),
    )


def _fit_predict(tr, te, h, progress=None):
    """Усі моделі, навчання на tr (погода «ideal»), прогноз на te. Повертає {id: прогноз}, словник моделей."""
    P, M = {}, {}
    P["persistence"] = np.zeros(len(te))
    P["physics"] = te["phys"].to_numpy()
    cal = md.fit_physics_calibration(tr)
    P["physics_cal"] = md.apply_physics_calibration(te, cal)
    for fam, make in FAMILIES.items():
        for phys in (False, True):
            cols = md.features(h, phys)
            m = make().fit(tr[cols], tr["y"])
            key = f"{fam}{'_phys' if phys else ''}"
            P[key], M[key] = m.predict(te[cols]), (m, cols)
            if progress:
                progress(dict(code="ml_model", model=key))
    cols = md.features(h, True)
    base_tr = md.apply_physics_calibration(tr, cal)
    hm = FAMILIES["gb"]().fit(tr[cols], tr["y"] - base_tr)
    P["hybrid"] = P["physics_cal"] + np.clip(hm.predict(te[cols]), -md.HYBRID_CAP, md.HYBRID_CAP)
    M["hybrid"] = (hm, cols, cal)
    return P, M


def fit_cal_safe(tr, min_days=30):
    """Калібрування фізики на точку лише там, де ≥ min_days діб; інакше — спільне для всіх точок (_pooled).
    Без цього при малих даних нахил на 3–5 точках «розлітається» — це вада постановки, а не фізики."""
    cal = md.fit_physics_calibration(tr)
    counts = tr.dropna(subset=["phys", "y"]).groupby("site").size()
    for s_, n in counts.items():
        if n < min_days:
            cal.pop(s_, None)
    return cal


MODELS = ["persistence", "physics", "physics_cal", "hybrid"] + [f + sfx for f in FAMILIES for sfx in ("", "_phys")]


def run(h=1, quick=False, progress=print):
    if SKLEARN_ERROR:
        raise RuntimeError(f"scikit-learn: {SKLEARN_ERROR}")
    t0 = time.time()
    df = load()
    ideal = md.view(df, h, "ideal").dropna(subset=["y"])
    fcst = md.view(df, h, "fcst")
    res = dict(h=h, n_days=int(len(ideal)), sites=sorted(ideal["site"].unique().tolist()), models=MODELS, families=list(FAMILIES))
    # пропуски (початок сезону: немає «минулої» погоди) — медіаною навчальної вибірки всередині конвеєра моделі;
    # бустинг працює з пропусками сам
    # ---------------------------------------------------------------- 1. перевірка за часом
    tr = ideal[ideal["year"].isin(TRAIN_YEARS)]
    te = ideal[ideal["year"].isin(TEST_YEARS)]
    if quick:
        tr = tr.sample(min(len(tr), 4000), random_state=SEED)
        te = te.sample(min(len(te), 2000), random_state=SEED)
    progress(dict(code="ml_split", train=len(tr), test=len(te)))
    P, M = _fit_predict(tr, te, h, progress)
    rt = te["theta_range"].to_numpy()
    res["temporal"] = {k: _metrics(te["y"], p, rt) for k, p in P.items()}
    # окремо — доби з дощем ≥ 5 мм на горизонті (найважчі для прогнозу)
    wet = (te["P_act"] >= 5).to_numpy()
    res["temporal_rain"] = {k: _metrics(te["y"].to_numpy()[wet], p[wet], rt[wet]) for k, p in P.items()} if wet.any() else {}
    # ---------------------------------------------------------------- 2. реальний прогноз погоди (2024–2025)
    fy = fcst[fcst["year"].isin([2024, 2025])].dropna(subset=["y", "P_1", "phys"])
    if quick:
        fy = fy.sample(min(len(fy), 1500), random_state=SEED)
    if len(fy):
        idl = ideal.loc[fy.index]
        out = {}
        for k in ("physics_cal", "gb", "gb_phys", "rf_phys", "hybrid"):
            for mode, d in (("ideal", idl), ("fcst", fy)):
                if k == "physics_cal":
                    p = md.apply_physics_calibration(d, md.fit_physics_calibration(tr))
                elif k == "hybrid":
                    hm, cols, cal = M["hybrid"]
                    p = md.apply_physics_calibration(d, cal) + np.clip(hm.predict(d[cols]), -md.HYBRID_CAP, md.HYBRID_CAP)
                else:
                    m, cols = M[k]
                    p = m.predict(d[cols])
                out.setdefault(k, {})[mode] = _metrics(d["y"], p, d["theta_range"].to_numpy())
        res["forecast"] = out
    # ---------------------------------------------------------------- 3. перевірка за простором (нові точки)
    progress(dict(code="ml_spatial"))
    sp_models = ["physics_cal", "ridge", "ridge_phys", "rf", "rf_phys", "gb", "gb_phys", "hybrid"]
    if quick:
        sp_models = ["physics_cal", "ridge", "ridge_phys", "gb", "gb_phys"]
    data = ideal if not quick else ideal.sample(min(len(ideal), 6000), random_state=SEED)
    gkf = GroupKFold(n_splits=5)
    acc = {k: [] for k in sp_models}
    by_site = {}
    for fold, (a, b) in enumerate(gkf.split(data, groups=data["site"])):
        tr_s, te_s = data.iloc[a], data.iloc[b]
        cal = md.fit_physics_calibration(tr_s)
        for k in sp_models:
            if k == "physics_cal":
                p = md.apply_physics_calibration(te_s, cal)  # нова точка → спільне калібрування (_pooled)
            elif k == "hybrid":
                cols = md.features(h, True)
                hm = FAMILIES["gb"]().fit(tr_s[cols], tr_s["y"] - md.apply_physics_calibration(tr_s, cal))
                p = md.apply_physics_calibration(te_s, cal) + np.clip(hm.predict(te_s[cols]), -md.HYBRID_CAP, md.HYBRID_CAP)
            else:
                fam, phys = k.replace("_phys", ""), k.endswith("_phys")
                cols = md.features(h, phys)
                p = FAMILIES[fam]().fit(tr_s[cols], tr_s["y"]).predict(te_s[cols])
            acc[k].append((te_s["y"].to_numpy(), p, te_s["theta_range"].to_numpy(), te_s["site"].to_numpy()))
        progress(dict(code="ml_fold", fold=fold + 1, of=5))
    res["spatial"] = {}
    for k, parts in acc.items():
        y = np.concatenate([x[0] for x in parts])
        p = np.concatenate([x[1] for x in parts])
        r = np.concatenate([x[2] for x in parts])
        s = np.concatenate([x[3] for x in parts])
        res["spatial"][k] = _metrics(y, p, r)
        by_site[k] = {site: _metrics(y[s == site], p[s == site], r[s == site])["mae"] for site in np.unique(s)}
    res["spatial_by_site"] = by_site
    # ---------------------------------------------------------------- 4. крива навчання (нове поле — мало даних)
    progress(dict(code="ml_learning_curve_step"))
    sizes = [60, 150, 400, 1000, 3000, len(tr)] if not quick else [60, 300, 1500]
    lc = {k: [] for k in ("physics", "physics_cal", "gb", "gb_phys", "ridge_phys")}
    rng = np.random.default_rng(SEED)
    for n in sizes:
        vals = {k: [] for k in lc}
        for _ in range(3 if n < 1000 else 1):
            sub = tr.iloc[rng.choice(len(tr), size=min(n, len(tr)), replace=False)]
            vals["physics"].append(_metrics(te["y"], te["phys"], rt)["mae"])
            vals["physics_cal"].append(_metrics(te["y"], md.apply_physics_calibration(te, fit_cal_safe(sub)), rt)["mae"])
            for k in ("gb", "gb_phys", "ridge_phys"):
                fam, phys = k.replace("_phys", ""), k.endswith("_phys")
                cols = md.features(h, phys)
                mdl = FAMILIES[fam]()
                if fam == "gb" and n < 400:
                    mdl.set_params(min_samples_leaf=5, max_iter=200)
                vals[k].append(_metrics(te["y"], mdl.fit(sub[cols], sub["y"]).predict(te[cols]), rt)["mae"])
        for k in lc:
            lc[k].append(round(float(np.mean(vals[k])), 4))
        progress(dict(code="ml_size", n=int(n)))
    res["learning_curve"] = dict(sizes=[int(min(n, len(tr))) for n in sizes], mae=lc)
    # ---------------------------------------------------------------- 5. важливість ознак
    progress(dict(code="ml_importance"))
    imp = {}
    for k in ("gb", "gb_phys"):
        m, cols = M[k]
        smp = te.sample(min(len(te), 3000), random_state=SEED)
        pi = permutation_importance(
            m, smp[cols], smp["y"], n_repeats=3, random_state=SEED, scoring="neg_mean_absolute_error", n_jobs=1
        )
        order = np.argsort(-pi.importances_mean)[:12]
        imp[k] = [
            dict(feature=cols[i], value=round(float(pi.importances_mean[i] * float(np.mean(smp["theta_range"])) * 100), 5))
            for i in order
        ]
    res["importance"] = imp
    # ---------------------------------------------------------------- приклад сезону (графік)
    site = "vinnytsia" if "vinnytsia" in te["site"].values else te["site"].iloc[0]
    ex_ = te[(te["site"] == site) & (te["year"] == TEST_YEARS[-1])].sort_values("time")
    if len(ex_):
        idx = [te.index.get_loc(i) for i in ex_.index]
        res["example"] = dict(
            site=site,
            year=TEST_YEARS[-1],
            dates=ex_["time"].dt.strftime("%Y-%m-%d").tolist(),
            truth=(ex_["y"] * ex_["theta_range"] * 100).round(3).tolist(),
            pred={
                k: (P[k][idx] * ex_["theta_range"].to_numpy() * 100).round(3).tolist()
                for k in ("physics", "physics_cal", "gb", "gb_phys", "hybrid")
            },
        )
    res["conclusions"] = conclusions(res)
    res["seconds"] = round(time.time() - t0, 1)
    res["quick"] = quick
    return res


def conclusions(r):
    """Висновки з чисел (а не заготовлені): коди з параметрами, текст складає інтерфейс мовою користувача."""
    T, S = r["temporal"], r.get("spatial", {})
    best_t = min((k for k in T if k != "persistence"), key=lambda k: T[k]["mae"])
    out = [
        dict(
            code="ml_best_temporal",
            model=best_t,
            mae=T[best_t]["mae"],
            physics=T["physics"]["mae"],
            persistence=T["persistence"]["mae"],
        )
    ]
    helped = [
        dict(family=f, before=T[f]["mae"], after=T[f + "_phys"]["mae"])
        for f in r["families"]
        if T.get(f) and T.get(f + "_phys") and T[f + "_phys"]["mae"] < T[f]["mae"] * 0.97
    ]
    out.append(dict(code="ml_physics_helped", items=helped) if helped else dict(code="ml_physics_no_gain"))
    if S:
        best_s = min(S, key=lambda k: S[k]["mae"])
        out.append(dict(code="ml_best_spatial", model=best_s, mae=S[best_s]["mae"]))
    lc = r.get("learning_curve")
    if lc:
        pc, gb, gp = lc["mae"]["physics_cal"], lc["mae"]["gb"], lc["mae"]["gb_phys"]
        cross = next((n for n, a, b in zip(lc["sizes"], gb, pc) if a < b), None)
        out.append(dict(code="ml_learning_curve", n=lc["sizes"][0], physics_cal=pc[0], gb=gb[0], gb_phys=gp[0], cross=cross))
        best0 = min(lc["mae"], key=lambda k: lc["mae"][k][0])
        ml0 = {k: v[0] for k, v in lc["mae"].items() if k not in ("physics", "physics_cal")}
        bml = min(ml0, key=ml0.get)
        out.append(
            dict(
                code="ml_small_data",
                n=lc["sizes"][0],
                best=best0,
                best_mae=lc["mae"][best0][0],
                best_ml=bml,
                best_ml_mae=ml0[bml],
            )
        )
    fc = r.get("forecast", {}).get("gb_phys")
    if fc:
        out.append(dict(code="ml_forecast_weather", ideal=fc["ideal"]["mae"], fcst=fc["fcst"]["mae"]))
    out.append(dict(code="ml_limits"))
    return out


def main():
    warnings.filterwarnings("ignore", message=".*Polyfit.*")
    warnings.filterwarnings("ignore", category=np.exceptions.RankWarning) if hasattr(np, "exceptions") else None
    h = int(sys.argv[1]) if len(sys.argv) > 1 else 1
    quick = "--quick" in sys.argv
    as_json = "--json" in sys.argv  # сервер читає кроки рядками JSON (twin/api/ml.py)
    res = run(h, quick, (lambda x: print(json.dumps(x), flush=True)) if as_json else print)
    OUT.mkdir(exist_ok=True)
    path = OUT / f"ml_results_h{h}{'_quick' if quick else ''}.json"
    tmp = path.with_suffix(".tmp")  # сторінка не має прочитати наполовину записаний файл
    tmp.write_text(json.dumps(res, ensure_ascii=False, indent=1), encoding="utf-8")
    tmp.replace(path)
    if as_json:
        return
    print("saved", path, f"({res['seconds']} s)")
    for c in res["conclusions"]:
        print("•", c)


if __name__ == "__main__":
    main()
