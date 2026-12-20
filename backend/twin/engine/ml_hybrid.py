"""Фізика + дані: як їх поєднати, щоб прогноз вологи був і точним, і фізично можливим.

Задача та сама, що в ml_lab.py: зміна вологості кореневої зони 0–100 см за h діб, 14 точок України, 2016–2025.
Фізика — водний баланс HydroBrain (FAO-56), колонка phys. Бустинг скрізь однаковий, відрізняється лише роль фізики:

  physics      — лише фізика;
  physics_cal  — фізика + лінійне калібрування (дані виправляють два числа);
  data         — лише дані: стан ґрунту, минула погода, погода на горизонт, сезон;
  feature      — дані + прогноз фізики як ознака;
  residual     — калібрована фізика + бустинг на її залишках (поправка обмежена HYBRID_CAP);
  guided       — feature, у якому напрям впливу задано фізикою: більше дощу чи вищий прогноз фізики — не сухіше,
                 більше випаровування — не вологіше; і води не може прибути більше, ніж випало (збереження маси);
  fusion       — guided у звичайні дні й residual у сильний дощ: дерева рішень не вміють виходити за межі бачених злив,
                 а водний баланс уміє. Перехід плавний, від RAMP до 2·RAMP мм; RAMP підібрано на роках навчання.

Протокол. Гіперпараметри — за часом усередині 2016–2021 (навчання до року v, перевірка на v = 2019, 2020, 2021);
2022 — лише для інтервалів довіри й порогу класифікації; 2023–2025 — тест, який ніде раніше не використано.

Зміна фізики у перевірках «а якби» (+дощ, +ETo) — не повний перезапуск балансу, а його перше наближення: додана вода
лишається в метровому шарі, доки він не наситився; додаткова ETo забирає воду в тій самій частці, що того дня.

Запуск: python -m twin.engine.ml_hybrid → twin/data/ml_hybrid.json (сторінка /ml).
"""

from __future__ import annotations

import itertools
import json
import time
from math import factorial
from pathlib import Path

import numpy as np
import pandas as pd

try:
    from sklearn.ensemble import HistGradientBoostingClassifier, HistGradientBoostingRegressor
    from sklearn.metrics import average_precision_score, confusion_matrix, f1_score, roc_auc_score, roc_curve
    from sklearn.model_selection import GroupKFold
except ImportError:  # сторінка показує збережені результати й без scikit-learn
    pass

from . import ml_data as md

OUT = Path(__file__).resolve().parents[1] / "data" / "ml_hybrid.json"
SEED = 0
TRAIN, CAL, TEST = list(range(2016, 2022)), [2022], [2023, 2024, 2025]
LEARNED = ("data", "feature", "residual", "guided")
MODELS = ("physics", "physics_cal", *LEARNED, "fusion")
RAMPS = (3, 5, 8, 12, 20, 1000)  # 1000 — фактично без переходу до residual
GRID = [dict(max_iter=i, max_leaf_nodes=n, loss=q) for i, n, q in
        itertools.product((150, 400), (15, 31), ("squared_error", "absolute_error"))]
DEFAULT = dict(max_iter=400, max_leaf_nodes=31, loss="squared_error")
SOUTH = ["kherson", "mykolaiv", "odesa", "zaporizhzhia"]
DRY = 0.35  # межа «сухо»: відносна вологість, 0 — найсухіше за сезони, 1 — найвологіше
NEAR = 0.10  # поріг класифікації має сенс, коли до межі лишилося небагато
LAYER_MM = 1000.0  # товщина шару 0–100 см


def mm(df: pd.DataFrame) -> np.ndarray:
    """Скільки мм води в одиниці відносної вологості цієї точки."""
    return df["theta_range"].to_numpy() * LAYER_MM


def columns(kind: str, h: int) -> list[str]:
    return md.features(h, False) + ([] if kind == "data" else ["phys"])


def directions(cols: list[str]) -> list[int]:
    return [1 if c == "phys" else m for c, m in zip(cols, md.monotone(cols), strict=True)]


class Model:
    def __init__(self, kind: str, h: int, params: dict | None = None, **extra):
        self.kind, self.h, self.params, self.extra = kind, h, params or DEFAULT, extra

    def fit(self, tr: pd.DataFrame) -> Model:
        tr = tr.dropna(subset=["y", "phys"])
        self.cal = md.fit_physics_calibration(tr, 30)
        if self.kind in LEARNED:
            cols = columns(self.kind, self.h)
            kw = dict(learning_rate=0.05, min_samples_leaf=40, l2_regularization=1.0, random_state=SEED)
            kw |= self.params | self.extra
            if self.kind == "guided":
                kw["monotonic_cst"] = directions(cols)
            y = tr["y"] - md.apply_physics_calibration(tr, self.cal) if self.kind == "residual" else tr["y"]
            self.gb = HistGradientBoostingRegressor(**kw).fit(tr[cols], y)
        return self

    def predict(self, d: pd.DataFrame) -> np.ndarray:
        if self.kind == "physics":
            return d["phys"].to_numpy()
        if self.kind == "physics_cal":
            return md.apply_physics_calibration(d, self.cal)
        p = self.gb.predict(d[columns(self.kind, self.h)])
        if self.kind == "residual":
            return md.apply_physics_calibration(d, self.cal) + np.clip(p, -md.HYBRID_CAP, md.HYBRID_CAP)
        if self.kind == "guided":
            return np.minimum(p, d["P_h"].to_numpy() / mm(d))
        return p


class Fusion:
    """Зважене поєднання двох навчених моделей; вага residual зростає з дощем, закон збереження маси діє завжди."""

    def __init__(self, guided: Model, residual: Model, ramp: float):
        self.guided, self.residual, self.ramp = guided, residual, ramp

    def predict(self, d: pd.DataFrame) -> np.ndarray:
        rain = d["P_h"].to_numpy()
        w = np.clip((rain - self.ramp) / self.ramp, 0, 1)
        return np.minimum((1 - w) * self.guided.predict(d) + w * self.residual.predict(d), rain / mm(d))


def fit_all(tr: pd.DataFrame, h: int, best: dict, **extra) -> dict:
    m = {k: Model(k, h, best.get(k), **(extra if k in LEARNED else {})).fit(tr) for k in MODELS if k != "fusion"}
    return m | dict(fusion=Fusion(m["guided"], m["residual"], best["ramp"]))


def score(d: pd.DataFrame, p: np.ndarray) -> dict:
    """Похибки в мм води в метровому шарі: 1 мм = 1 л на м², стільки ж, скільки в порадах поливу."""
    e, y = (p - d["y"].to_numpy()) * mm(d), d["y"].to_numpy() * mm(d)
    return dict(mae=_r(np.abs(e).mean()), rmse=_r(np.sqrt((e**2).mean())), r2=_r(1 - (e**2).sum() / ((y - y.mean()) ** 2).sum()),
                bias=_r(e.mean()), n=len(d))


def _r(x, n=3):
    return None if x is None or not np.isfinite(x) else round(float(x), n)


def tune(train: pd.DataFrame, h: int, progress) -> tuple[dict, dict]:
    """Перевірка лише на майбутніх роках: навчання до v, оцінка на v."""
    best, table = {}, {}
    for kind in LEARNED:
        rows = []
        for params in GRID:
            e = []
            for v in (2019, 2020, 2021):
                va = train[train["year"] == v]
                e.append(score(va, Model(kind, h, params).fit(train[train["year"] < v]).predict(va))["mae"])
            rows.append(dict(params, mae=_r(np.mean(e), 4), folds=e))
        rows.sort(key=lambda r: r["mae"])
        best[kind], table[kind] = {k: rows[0][k] for k in DEFAULT}, rows
        progress(dict(code="mh_tune", model=kind))
    err = {x: [] for x in RAMPS}
    for v in (2019, 2020, 2021):
        past, va = train[train["year"] < v], train[train["year"] == v]
        g, q = (Model(k, h, best[k]).fit(past) for k in ("guided", "residual"))
        for x in RAMPS:
            err[x].append(score(va, Fusion(g, q, x).predict(va))["mae"])
    table["fusion"] = [dict(ramp=x, mae=_r(np.mean(e), 4), folds=e) for x, e in err.items()]
    best["ramp"] = min(RAMPS, key=lambda x: np.mean(err[x]))
    return best, table


def what_if(d: pd.DataFrame, rain: float = 0.0, eto: float = 0.0) -> pd.DataFrame:
    """Той самий день, але дощу на rain мм і ETo на eto мм більше (h = 1)."""
    x, k = d.copy(), mm(d)
    for c in ("P_1", "P_h"):
        x[c] = x[c] + rain
    for c in ("ET0_1", "ET0_h"):
        x[c] = x[c] + eto
    frac = (d["ph_et"] / d["ET0_h"].clip(lower=0.3)).clip(0, 1.2)
    room = np.maximum(d["phys"], 1 - d["w_rz"])
    x["phys"] = np.maximum(np.minimum(d["phys"] + rain / k, room) - eto * frac / k, -d["w_rz"])
    return x


def consistency(models: dict, te: pd.DataFrame) -> dict:
    """Чи поводиться модель як ґрунт: дощ не сушить, спека не зволожує, вода не береться нізвідки."""
    out, tol = {}, 0.05  # мм
    truth = te["y"].to_numpy() * mm(te)
    rain0 = te["P_h"].to_numpy()
    for name, m in models.items():
        base = m.predict(te)
        dry = [((m.predict(what_if(te, rain=x)) - base) * mm(te) < -tol).mean() for x in (5, 15, 30)]
        wet = [((m.predict(what_if(te, eto=x)) - base) * mm(te) > tol).mean() for x in (1, 2)]
        out[name] = dict(rain_dries=_r(100 * np.mean(dry), 1), heat_wets=_r(100 * np.mean(wet), 1),
                         from_nowhere=_r(100 * (base * mm(te) > rain0 + tol).mean(), 1))
    out["truth"] = dict(from_nowhere=_r(100 * (truth > rain0 + tol).mean(), 1))
    return out


def bootstrap(te: pd.DataFrame, pa: np.ndarray, pb: np.ndarray, n: int = 2000) -> dict:
    """Різниця MAE (a − b), 95 % інтервал: перевибірка цілих сезонів точки, бо сусідні доби залежні."""
    y = te["y"].to_numpy()
    d = (np.abs(pa - y) - np.abs(pb - y)) * mm(te)
    key = te["site"].to_numpy() + te["year"].astype(str).to_numpy()
    g = pd.DataFrame(dict(d=d, k=key)).groupby("k")["d"].agg(["sum", "count"])
    s, c = g["sum"].to_numpy(), g["count"].to_numpy()
    pick = np.random.default_rng(SEED).integers(0, len(g), (n, len(g)))
    b = s[pick].sum(1) / c[pick].sum(1)
    return dict(diff=_r(d.mean()), lo=_r(np.quantile(b, 0.025)), hi=_r(np.quantile(b, 0.975)), blocks=len(g))


RAIN_BINS = [(-1, 1, "dry"), (1, 5, "light"), (5, 1e9, "wet")]


def intervals(m: Model, cal: pd.DataFrame, te: pd.DataFrame, level: float = 0.9) -> dict:
    """Конформні інтервали окремо для сухих, трохи дощових і мокрих діб: у дощ похибка більша."""
    ec, et = (np.abs(m.predict(x) - x["y"].to_numpy()) * mm(x) for x in (cal, te))
    out, hit = {}, np.zeros(len(te), bool)
    for lo, hi, name in RAIN_BINS:
        a, b = (((x["P_h"] > lo) & (x["P_h"] <= hi)).to_numpy() for x in (cal, te))
        s = np.sort(ec[a])
        q = s[min(len(s) - 1, int(np.ceil((len(s) + 1) * level)) - 1)]
        hit[b] = et[b] <= q
        out[name] = dict(half_mm=_r(q, 2), coverage=_r(100 * (et[b] <= q).mean(), 1), n=int(b.sum()), n_cal=int(a.sum()))
    return dict(level=100 * level, coverage=_r(100 * hit.mean(), 1), bins=out)


def classify(models: dict, tr, cal, te, h: int, params: dict) -> dict:  # te — з фактичною або прогнозною погодою
    """«Чи стане сухо за h діб», коли межа близько. Поріг рішення — з 2022 року за найбільшим F1."""
    near = lambda d: d[(d["w_rz"] >= DRY) & (d["w_rz"] < DRY + NEAR)]  # noqa: E731
    event = lambda d: (d["w_rz"] + d["y"] < DRY).to_numpy().astype(int)  # noqa: E731
    tr, cal, te = near(tr), near(cal), near(te)
    cols = columns("feature", h)
    kw = {k: v for k, v in params.items() if k != "loss"} | dict(max_iter=150)
    clf = HistGradientBoostingClassifier(learning_rate=0.05, min_samples_leaf=40, l2_regularization=1.0, random_state=SEED, **kw)
    clf.fit(tr[cols], event(tr))
    scores = {"now": lambda d: -d["w_rz"].to_numpy(), "classifier": lambda d: clf.predict_proba(d[cols])[:, 1]}
    for k, m in models.items():
        scores[k] = lambda d, m=m: -(d["w_rz"].to_numpy() + m.predict(d))
    y, yc, out = event(te), event(cal), {}
    for k, f in scores.items():
        s, sc = f(te), f(cal)
        grid = np.unique(np.quantile(sc, np.linspace(0.02, 0.98, 97)))
        cut = grid[np.argmax([f1_score(yc, sc >= g) for g in grid])]
        tn, fp, fn, tp = confusion_matrix(y, s >= cut).ravel()
        fpr, tpr, _ = roc_curve(y, s)
        grid_x = np.linspace(0, 1, 41)
        out[k] = dict(auc=_r(roc_auc_score(y, s)), ap=_r(average_precision_score(y, s)), f1=_r(f1_score(y, s >= cut)),
                      precision=_r(tp / max(tp + fp, 1)), recall=_r(tp / max(tp + fn, 1)),
                      tn=int(tn), fp=int(fp), fn=int(fn), tp=int(tp), roc=[_r(v) for v in np.interp(grid_x, fpr, tpr)])
    return dict(h=h, n=len(te), events=int(y.sum()), dry=DRY, near=NEAR, models=out)


def errors(te: pd.DataFrame, P: dict) -> dict:
    """Де саме помилка: точка, місяць, дощ, вологість ґрунту."""
    cut = lambda x, edges, names: pd.cut(x, edges, labels=names).astype(str)  # noqa: E731
    d = te.assign(month=te["time"].dt.month, rain=cut(te["P_h"], [-1, 1, 5, 15, 1e9], ["0–1", "1–5", "5–15", "15+"]),
                  state=cut(te["w_rz"], [-1, 0.25, 0.5, 0.75, 2], ["0–25", "25–50", "50–75", "75–100"]))
    e = {k: np.abs(p - te["y"].to_numpy()) * mm(te) for k, p in P.items()}
    out = {}
    for by in ("site", "month", "rain", "state"):
        out[by] = [dict(key=str(v), n=int(i.sum()), **{k: _r(x[i].mean()) for k, x in e.items()})
                   for v in sorted(d[by].unique(), key=str) for i in [(d[by] == v).to_numpy()]]
    worst, k_mm = np.argsort(-e["fusion"])[:8], mm(te)
    out["worst"] = [dict(site=te["site"].iloc[i], date=str(te["time"].iloc[i].date()), rain=_r(te["P_h"].iloc[i], 1),
                         truth=_r(te["y"].iloc[i] * k_mm[i], 1), **{k: _r(p[i] * k_mm[i], 1) for k, p in P.items()})
                    for i in worst]
    total = e["fusion"].sum()
    out["share_wet_days"] = _r(100 * (te["P_h"] > 5).mean(), 1)
    out["share_wet_error"] = _r(100 * e["fusion"][(te["P_h"] > 5).to_numpy()].sum() / total, 1)
    return out


def small_data(tr: pd.DataFrame, te: pd.DataFrame, h: int, ramp: float, repeats: int = 20) -> dict:
    """Скільки сезонів треба: беремо цілі сезони точок, а не окремі доби, — як справжнє нове поле."""
    blocks = tr[["site", "year"]].drop_duplicates().to_numpy()
    rng, sizes, kinds = np.random.default_rng(SEED), [1, 2, 4, 8, 20, 50], MODELS
    key = tr["site"] + tr["year"].astype(str)
    out, wins = {k: [] for k in kinds}, {}
    for n in sizes:
        acc = {k: [] for k in kinds}
        for _ in range(repeats):
            pick = blocks[rng.choice(len(blocks), n, replace=False)]
            sub = tr[key.isin([s + str(y) for s, y in pick])]
            small = dict(DEFAULT, max_iter=150)
            extra = dict(min_samples_leaf=10) if n <= 4 else {}
            fitted = fit_all(sub, h, dict.fromkeys(LEARNED, small) | dict(ramp=ramp), **extra)
            for k, m in fitted.items():
                acc[k].append(score(te, m.predict(te))["mae"])
        wins[str(n)] = int(np.sum(np.array(acc["fusion"]) < np.array(acc["data"])))
        for k in kinds:
            out[k].append(dict(mae=_r(np.mean(acc[k])), lo=_r(np.min(acc[k])), hi=_r(np.max(acc[k]))))
    return dict(seasons=sizes, repeats=repeats, mae=out, wins=wins)


def playground(models: dict, te: pd.DataFrame) -> dict:
    """Сітка відповідей моделей для повзунків: дощ × випаровування × вологість зараз, типова липнева доба."""
    july = te[(te["time"].dt.month == 7) & (te["P_h"] < 1) & (te["P_past3"] < 2)]
    base = july.select_dtypes("number").median()
    site = "vinnytsia"
    base["theta_range"], base["elevation"] = (te.loc[te["site"] == site, c].iloc[0] for c in ("theta_range", "elevation"))
    rain, eto, wet = [0, 2, 5, 10, 15, 20, 30, 40, 50], [1, 2, 3, 4, 5, 6, 7], [0.1, 0.3, 0.5, 0.7, 0.9]
    rows = []
    for w, e, p in itertools.product(wet, eto, rain):
        r = base.copy()
        shift = w - base["w_rz"]
        for c in ("w_rz", "w__0_7", "w_7_28", "w__100"):
            r[c] = np.clip(base[c] + shift, 0, 1)
        r["P_1"] = r["P_h"] = float(p)
        r["ET0_1"] = r["ET0_h"] = float(e)
        # баланс на добу: дощ − частка ETo, яку ґрунт цієї вологості здатен віддати (FAO-56, p ≈ 0,5)
        k = r["theta_range"] * LAYER_MM
        et = 0.9 * e * min(1.0, w / 0.5)
        r["phys"] = np.clip((p - et) / k, -w, 1 - w)
        rows.append(r)
    d = pd.DataFrame(rows)
    d["site"] = site
    return dict(rain=rain, eto=eto, wet=wet, layer_mm=_r(mm(d)[0], 1),
                pred={k: [_r(v, 2) for v in m.predict(d) * mm(d)] for k, m in models.items()})


GROUPS = dict(
    rain=["P_1", "P_h"],
    heat=["ET0_1", "ET0_h", "Tmax_1", "RH_1", "SW_1", "U_1"],
    soil=md.STATE,
    past=md.PAST,
    place=[*md.SEASON, *md.STATIC, "site"],
)


def simple_et(d: pd.DataFrame) -> np.ndarray:
    """Витрата води за добу, мм: частка ETo, яку ґрунт такої вологості здатен віддати (FAO-56, p ≈ 0,5)."""
    return 0.9 * d["ET0_h"].to_numpy() * np.minimum(1.0, d["w_rz"].to_numpy() / 0.5)


def shapley(models: dict, days: pd.DataFrame, background: pd.DataFrame) -> dict:
    """Точні внески Шеплі п'яти груп ознак, мм (h = 1): прогноз = середній прогноз на background + сума внесків.

    Для кожної з 2⁵ комбінацій групи беруться з самого дня, решта — зі звичайних діб. Прогноз фізики — не окремий чинник:
    його щоразу складено з дощу, випаровування і втрат (стік, дренаж), тож вплив дощу через фізику зараховано дощу.
    Випаровування рахує simple_et; його відхилення від повного балансу ділять спека й вологість, втрати — дощ і вологість.
    """
    names = list(GROUPS)
    n, m, g = len(days), len(background), len(names)
    a = days.iloc[np.repeat(np.arange(n), m)].reset_index(drop=True)
    b = pd.concat([background] * n, ignore_index=True)
    et = [x["ph_et"].to_numpy() - simple_et(x) for x in (b, a)]
    loss = [x["P_h"].to_numpy() - x["ph_et"].to_numpy() - x["phys"].to_numpy() * mm(x) for x in (b, a)]
    value = {k: np.zeros((2**g, n)) for k in models}
    for bits in range(2**g):
        x, inside = b.copy(), [i for i in range(g) if bits >> i & 1]
        for i in inside:
            for c in GROUPS[names[i]]:
                x[c] = a[c].to_numpy()
        on = {names[i] for i in inside}
        change = x["P_h"].to_numpy() - simple_et(x)
        for (usual, today), who in ((et, {"heat", "soil"}), (loss, {"rain", "soil"})):
            change -= usual + (today - usual) * len(on & who) / len(who)
        x["phys"] = np.clip(change / mm(x), -x["w_rz"], None)
        for k, model in models.items():
            value[k][bits] = (model.predict(x) * mm(x)).reshape(n, m).mean(1)
    out = {}
    for k, v in value.items():
        phi = np.zeros((g, n))
        for i in range(g):
            for bits in range(2**g):
                if not bits >> i & 1:
                    size = bits.bit_count()
                    phi[i] += factorial(size) * factorial(g - size - 1) / factorial(g) * (v[bits | 1 << i] - v[bits])
        out[k] = dict(base=v[0], phi=phi, pred=v[-1])
    return out


def explain(models: dict, tr: pd.DataFrame, te: pd.DataFrame, n_days: int = 600, n_back: int = 100) -> dict:
    """Що вплинуло на прогноз: у середньому для сухих і дощових діб та для кількох справжніх діб тесту."""
    shown = {k: models[k] for k in ("data", "fusion")}
    back = tr.sample(n_back, random_state=SEED)
    sample = te.sample(min(n_days, len(te)), random_state=SEED)
    res, wet = shapley(shown, sample, back), (sample["P_h"] > 5).to_numpy()
    dry = (sample["P_h"] <= 1).to_numpy()
    mean = {k: {part: {g: _r(np.abs(r["phi"][i][mask]).mean(), 2) for i, g in enumerate(GROUPS)}
                for part, mask in dict(dry=dry, wet=wet).items()} for k, r in res.items()}
    # справжні доби обрано за погодою й ґрунтом, а не за точністю моделі; остання — найбільший промах
    dry_day, w = te["P_h"] < 0.5, te["w_rz"]
    miss = np.abs(models["fusion"].predict(te) - te["y"].to_numpy()) * mm(te)
    pick = dict(
        storm=te["P_h"].idxmax(),
        hot=te.loc[dry_day & w.between(0.5, 0.8), "ET0_h"].idxmax(),
        hot_dry=te.loc[dry_day & (w < 0.15), "ET0_h"].idxmax(),
        rain=(te.loc[w < 0.4, "P_h"] - 8).abs().idxmin(),
        cool=te.loc[dry_day & (te["P_past3"] < 1), "ET0_h"].idxmin(),
        miss=te.index[int(np.argmax(miss))],
    )
    d = te.loc[list(pick.values())]
    r, weight = shapley(shown, d, back), np.clip((d["P_h"].to_numpy() - models["fusion"].ramp) / models["fusion"].ramp, 0, 1)
    cal = models["physics_cal"].predict(d) * mm(d)
    days = [dict(key=k, site=row["site"], date=str(row["time"].date()), rain=_r(row["P_h"], 1), eto=_r(row["ET0_h"], 1),
                 wet=_r(100 * row["w_rz"], 0), truth=_r(row["y"] * mm(d)[j], 1), physics=_r(cal[j], 1),
                 phys_share=_r(100 * weight[j], 0),
                 models={m: dict(base=_r(q["base"][j], 2), pred=_r(q["pred"][j], 2),
                                 phi={g: _r(q["phi"][i][j], 2) for i, g in enumerate(GROUPS)}) for m, q in r.items()})
            for j, (k, (_, row)) in enumerate(zip(pick, d.iterrows(), strict=True))]
    return dict(n_days=len(sample), n_dry=int(dry.sum()), n_wet=int(wet.sum()), n_back=n_back, mean=mean, days=days)


def run(progress=print) -> dict:
    t0, df = time.time(), md.load()
    df = df[df["site"].isin(md.UA_SITES)].reset_index(drop=True)
    res = dict(models=MODELS, years=dict(train=TRAIN, cal=CAL, test=TEST), horizons={})
    for h in (1, 2):
        full = md.view(df, h, "ideal").dropna(subset=["y", "phys", "P_h"])
        fc = md.view(df, h, "fcst").dropna(subset=["y", "phys", "P_h"])
        tr, cal, te = (full[full["year"].isin(y)] for y in (TRAIN, CAL, TEST))
        best, table = tune(tr, h, progress)
        M = fit_all(tr, h, best)
        P = {k: m.predict(te) for k, m in M.items()}
        out = dict(n=dict(train=len(tr), cal=len(cal), test=len(te)), best=best, tuning=table,
                   still=score(te, np.zeros(len(te))), temporal={k: score(te, p) for k, p in P.items()})
        fc = fc[fc["year"].isin([2024, 2025])]
        same = te.loc[te.index.isin(fc.index)]
        mae = lambda d, m: score(d, m.predict(d))["mae"]  # noqa: E731
        out["forecast"] = {k: dict(ideal=mae(same, m), fcst=mae(fc, m)) for k, m in M.items()}
        pairs = [("physics_cal", "fusion"), *(("data", k) for k in ("fusion", "feature", "residual", "guided"))]
        out["diff"] = {f"{a}-{b}": bootstrap(te, P[a], P[b]) for a, b in pairs}
        out["intervals"] = intervals(M["fusion"], cal, te)
        out["classify"] = classify(M, tr, cal, te, h, best["feature"])
        out["classify_fcst"] = classify(M, tr, cal, fc, h, best["feature"])
        progress(dict(code="mh_test", h=h))
        # нові точки
        acc = {k: np.zeros(len(full)) for k in MODELS}
        for a, b in GroupKFold(5).split(full, groups=full["site"]):
            for k, m in fit_all(full.iloc[a], h, best).items():
                acc[k][b] = m.predict(full.iloc[b])
        out["new_sites"] = {k: score(full, p) for k, p in acc.items()}
        # інший клімат: навчання без півдня, перевірка на півдні
        a, b = tr[~tr["site"].isin(SOUTH)], te[te["site"].isin(SOUTH)]
        out["south"] = {k: score(b, m.predict(b)) for k, m in fit_all(a, h, best).items()}
        # небачені зливи: у навчанні немає жодної доби з опадами понад 15 мм
        a, b = tr[tr["P_h"] <= 15], te[te["P_h"] > 15]
        blind = {k: m.predict(b) for k, m in fit_all(a, h, best).items()}
        out["storms"] = {k: score(b, p) for k, p in blind.items()}
        out["storms_diff"] = bootstrap(b, blind["data"], blind["fusion"])
        out["storms_seen"] = {k: score(b, M[k].predict(b)) for k in MODELS}
        out["storms_seen_diff"] = bootstrap(b, M["data"].predict(b), M["fusion"].predict(b))
        if h == 1:
            progress(dict(code="mh_physics"))
            out["consistency"] = consistency(M, te)
            out["errors"] = errors(te, {k: P[k] for k in ("physics_cal", "data", "fusion")})
            out["small"] = small_data(tr, te, h, best["ramp"])
            res["play"] = playground(M, te)
            res["explain"] = explain(M, tr, te)
        res["horizons"][str(h)] = out
    res["seconds"] = round(time.time() - t0)
    return res


def main():
    res = run()
    OUT.write_text(json.dumps(res, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print("saved", OUT, res["seconds"], "s")


if __name__ == "__main__":
    main()
