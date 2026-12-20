"""Генерує notebooks/Фізика_і_дані.ipynb (код + пояснення). Запуск: python notebooks/make_hybrid_notebook.py"""
from pathlib import Path

import nbformat as nbf

M, C = nbf.v4.new_markdown_cell, nbf.v4.new_code_cell
cells = [
M("""# Фізика + дані: гібридний прогноз вологості ґрунту
**FieldTwin**, цифровий двійник поля. Авторка: Yaroslava Stetsenko. Дані й водний баланс: проєкт HydroBrain.

**Питання.** Водний баланс ФАО-56 знає закони, але має похибку. Машинне навчання точне там, де багато даних, але не знає
законів. Як поєднати їх, щоб прогноз був і точним, і фізично можливим, і **де саме** фізика допомагає?

**Гіпотеза.** У звичних умовах із багатьма даними фізика додасть мало. Вона має бути важливою там, де даних бракує:
на новому полі й у рідкісну зливу."""),
M("""## 1. Дані й ціль
14 агроточок України, сезони 2016–2025, реаналіз ERA5-Land. Ціль: зміна вологості шару 0–100 см за добу,
`y = w(d+1) − w(d)`. Похибки показуємо в **мм води** (1 мм = 1 л на м²)."""),
C("""import sys, warnings
from pathlib import Path
warnings.filterwarnings("ignore")
ROOT = Path.cwd().parent if Path.cwd().name == "notebooks" else Path.cwd()
sys.path.insert(0, str(ROOT))
import numpy as np, pandas as pd, matplotlib.pyplot as plt
from twin.engine import ml_data as md, ml_hybrid as mh
NAMES = dict(physics="Лише фізика", physics_cal="Фізика + калібрування", data="Лише дані", feature="Дані + фізика як ознака",
             residual="Фізика + ML-поправка", guided="ML з фізичними обмеженнями", fusion="Об'єднана модель")
COLOR = dict(physics="#8a5a33", physics_cal="#8a5a33", data="#777777", feature="#1f6e8c", residual="#1f6e8c", guided="#1f6e8c", fusion="#1d7a46")
df = md.load(); df = df[df.site.isin(md.UA_SITES)]
d = md.view(df, 1, "ideal").dropna(subset=["y", "phys", "P_h"])
tr, cal, te = (d[d.year.isin(y)] for y in (mh.TRAIN, mh.CAL, mh.TEST))
print(f"навчання {len(tr)}, калібрування {len(cal)}, тест {len(te)} діб; точок {d.site.nunique()}")
d[["site", "time", "w_rz", "P_h", "ET0_h", "phys", "y"]].head()"""),
C("""fig, ax = plt.subplots(1, 2, figsize=(11, 3.6))
ax[0].hist(d.y * mh.mm(d), bins=80, color="#1f6e8c"); ax[0].set_yscale("log"); ax[0].set_xlabel("зміна води за добу, мм"); ax[0].set_ylabel("діб")
ax[1].hist(d.P_h[d.P_h > 0.1], bins=60, color="#8a5a33"); ax[1].set_yscale("log"); ax[1].set_xlabel("дощ за добу, мм"); ax[1].set_ylabel("діб")
print(f"діб із дощем понад 15 мм у навчанні: {(tr.P_h > 15).sum()} із {len(tr)}"); plt.tight_layout()"""),
M("""Зливи рідкісні, але саме вони найбільше змінюють запас води. Це підказує, де модель «лише на даних» може схибити."""),
M("""## 2. Шість способів поєднати фізику й дані та підсумкова модель
| Модель | Роль фізики | Роль даних |
|---|---|---|
| Лише фізика | усе | — |
| Фізика + калібрування | основа | масштаб і зсув для точки |
| Лише дані | — | усе |
| Дані + фізика як ознака | одна з ознак | усе інше |
| Фізика + ML-поправка | основа | бустинг на залишках $r = y - \\\\hat y_{phys}$ |
| ML з фізичними обмеженнями | ознака + закони | бустинг |
| Об'єднана | основа в сильний дощ | основа у звичайні дні |

**Обмеження.** Монотонність: $\\\\partial \\\\hat y/\\\\partial P \\\\ge 0$, $\\\\partial \\\\hat y/\\\\partial ET_0 \\\\le 0$. Збереження маси: $\\\\hat y \\\\le P$.

**Об'єднана модель:** $\\\\hat y = (1-w)\\\\,\\\\hat y_{guided} + w\\\\,\\\\hat y_{residual}$, де $w = \\\\mathrm{clip}((P - a)/a, 0, 1)$."""),
M("""## 3. Протокол без підглядання
* Параметри: навчання завжди на роках **до** перевірного (до 2019, 2020, 2021).
* 2022 рік: лише інтервали довіри й поріг класифікації.
* 2023–2025: тест, у підборі не брав участі."""),
C("""best, table = mh.tune(tr, 1, lambda *_: None)
print("найкращі параметри:"); print(pd.DataFrame({NAMES[k]: best[k] for k in mh.LEARNED}).T)
print("\\\\nмежа дощу a =", best["ramp"], "мм")
pd.DataFrame(table["fusion"])[["ramp", "mae"]].rename(columns=dict(ramp="a, мм", mae="похибка, мм"))"""),
M("""## 4. Майбутні роки: 2023–2025

Числа на сторінці `/ml` і тут можуть трохи відрізнятися (зазвичай у третьому знаку, на зливах — у другому): бустинг залежить від збірки бібліотек
і кількості потоків процесора. Висновки від цього не міняються."""),
C("""models = mh.fit_all(tr, 1, best); pred = {k: m.predict(te) for k, m in models.items()}
res = pd.DataFrame({NAMES[k]: mh.score(te, p) for k, p in pred.items()}).T[["mae", "rmse", "r2", "bias"]]; print(res)
ax = res.mae.plot.barh(color=[COLOR[k] for k in pred], figsize=(8, 3.4)); ax.invert_yaxis(); ax.set_xlabel("MAE, мм води"); plt.tight_layout()"""),
C("""for a, b in (("physics_cal", "fusion"), ("data", "fusion"), ("data", "feature")):
    q = mh.bootstrap(te, pred[a], pred[b]); print(f"{NAMES[a]} − {NAMES[b]}: {q['diff']:+.3f} мм, 95% інтервал {q['lo']:+.3f}…{q['hi']:+.3f}")"""),
M("""Інтервал рахуємо перевибіркою **цілих сезонів точки**, бо сусідні доби залежні. Якщо інтервал не містить нуля, різниця стабільна.
Просто додати фізику як ознаку нічого не дає: бустинг і сам вивчив звичну поведінку ґрунту."""),
M("""## 5. Небачені зливи
З навчання прибираємо всі доби з дощем понад 15 мм і перевіряємо лише на них."""),
C("""a, b = tr[tr.P_h <= 15], te[te.P_h > 15]
blind = {k: m.predict(b) for k, m in mh.fit_all(a, 1, best).items()}
print(pd.DataFrame({NAMES[k]: mh.score(b, p) for k, p in blind.items()}).T[["mae", "rmse", "r2", "n"]])
fig, ax = plt.subplots(figsize=(6, 4.4)); y = b.y * mh.mm(b)
for k in ("data", "fusion"): ax.scatter(y, blind[k] * mh.mm(b), s=14, alpha=.6, color=COLOR[k], label=NAMES[k])
ax.plot([0, 60], [0, 60], "k--", lw=1); ax.set_xlabel("насправді, мм"); ax.set_ylabel("прогноз, мм"); ax.legend(); plt.tight_layout()"""),
M("""**Чому так.** Дерево рішень відповідає середнім значенням листка, тож не може дати більше, ніж бачило в навчанні.
Водний баланс додає стільки води, скільки випало, і виходить за межі даних без проблем."""),
M("""## 6. Скільки даних треба
Навчаємося на 1, 2, 4… випадкових сезонах, по 20 повторів (≈ 2 хв)."""),
C("""sm = mh.small_data(tr, te, 1, best["ramp"])
fig, ax = plt.subplots(figsize=(7, 4))
for k in ("physics_cal", "data", "guided", "fusion"):
    v = sm["mae"][k]; ax.plot(sm["seasons"], [x["mae"] for x in v], "o-", color=COLOR[k], lw=3 if k == "fusion" else 1.8, label=NAMES[k])
    ax.fill_between(sm["seasons"], [x["lo"] for x in v], [x["hi"] for x in v], color=COLOR[k], alpha=.1)
ax.set_xscale("log"); ax.set_xticks(sm["seasons"], sm["seasons"]); ax.set_xlabel("сезонів у навчанні"); ax.set_ylabel("MAE, мм (смуга: від найменшої до найбільшої)"); ax.legend(); plt.tight_layout()
print("«об'єднана» точніша за «лише дані», разів із 20:", sm["wins"])"""),
M("""## 7. Чи поводиться модель як ґрунт
До кожної доби тесту додаємо дощ або ETo. Частка діб, де відповідь суперечить фізиці, %."""),
C("""pd.DataFrame({NAMES.get(k, "Самі дані ERA5-Land"): v for k, v in mh.consistency(models, te).items()}).T.rename(
    columns=dict(rain_dries="дощ сушить", heat_wets="спека зволожує", from_nowhere="води більше, ніж випало"))"""),
M("""## 8. Класифікація: чи стане ґрунт сухим за 1 добу
Беремо доби, коли до межі «сухо» (35 % відносної вологості) лишилося менше 10 %. Погода тут **прогнозна**, як у роботі."""),
C("""fc = md.view(df, 1, "fcst").dropna(subset=["y", "phys", "P_h"]); fc = fc[fc.year.isin([2024, 2025])]
cl = mh.classify(models, tr, cal, fc, 1, best["feature"]); print(cl["n"], "діб, сухими стали", cl["events"])
cn = NAMES | dict(now="Лише вологість зараз", classifier="Окремий класифікатор")
pd.DataFrame({cn[k]: {x: v[x] for x in ("auc", "ap", "f1", "precision", "recall", "tp", "fn", "fp", "tn")} for k, v in cl["models"].items()}).T"""),
M("""Навіть сама фізика тут майже не поступається складним моделям: коли дощу немає, висихання добре описує баланс."""),
M("""## 9. Інтервали довіри
Конформний метод: ширина — квантиль похибок 2022 року, окремо для сухих і дощових діб."""),
C("""q = mh.intervals(models["fusion"], cal, te); print("обіцяли 90 %, справдилося", q["coverage"], "%")
pd.DataFrame(q["bins"]).T.rename(index=dict(dry="без дощу", light="1–5 мм", wet="понад 5 мм"), columns=dict(half_mm="± мм", coverage="справдилося, %"))"""),
M("""## 10. Де модель помиляється"""),
C("""e = mh.errors(te, {k: pred[k] for k in ("physics_cal", "data", "fusion")})
print(f"доби з дощем понад 5 мм: {e['share_wet_days']} % тесту, {e['share_wet_error']} % похибки")
pd.DataFrame(e["worst"])"""),
M("""## 11. Що вплинуло на прогноз
**Внески Шеплі.** Ознаки зібрано в п'ять груп: дощ, спека й вітер, вологість ґрунту, погода попередніх днів, місце і пора року.
Перебираємо всі $2^5 = 32$ комбінації «група з цього дня чи зі звичайного» й усереднюємо, скільки додає кожна група:

$$\\varphi_i = \\sum_{S \\not\\ni i} \\frac{|S|!\\,(5-|S|-1)!}{5!}\\,[v(S \\cup i) - v(S)]$$

Прогноз фізики не є окремою групою: його щоразу складено заново з дощу, випаровування та втрат. Внесок показує, що вплинуло
**на модель**, а не доводить причину в природі."""),
C("""ex = mh.explain(models, tr, te)
G = dict(rain="дощ", heat="спека й вітер", soil="вологість ґрунту", past="минулі дні", place="місце і пора")
rows = {}
for d in ex["days"]:
    for m in ("data", "fusion"):
        q = d["models"][m]
        rows[(f"{d['site']} {d['date']}, дощ {d['rain']} мм", NAMES[m])] = {"початок": q["base"]} | {G[g]: v for g, v in q["phi"].items()} | {"прогноз": q["pred"], "насправді": d["truth"]}
pd.DataFrame(rows).T"""),
C("""fig, ax = plt.subplots(1, 2, figsize=(11, 3.4))
s = ex["days"][0]
pd.DataFrame({NAMES[m]: s["models"][m]["phi"] for m in ("data", "fusion")}).rename(index=G).plot.barh(ax=ax[0], color=[COLOR["data"], COLOR["fusion"]]); ax[0].invert_yaxis()
ax[0].set_title(f"злива {s['rain']:.0f} мм, насправді +{s['truth']:.0f} мм"); ax[0].set_xlabel("внесок, мм")
pd.DataFrame({"без дощу": ex["mean"]["fusion"]["dry"], "дощ понад 5 мм": ex["mean"]["fusion"]["wet"]}).rename(index=G).plot.barh(ax=ax[1], color=["#c98a1b", "#1f6f8b"]); ax[1].invert_yaxis()
ax[1].set_title("об'єднана модель, у середньому"); ax[1].set_xlabel("середній вплив, мм"); plt.tight_layout()"""),
M("""У зливу обидві моделі бачать, що головне — дощ, але «лише дані» зараховує йому приблизно половину води. У суху добу від'ємний
внесок дощу означає, що його не було, а в середню добу трохи падає."""),
M("""## 12. Висновки
1. У звичних умовах чисте ML вже близьке до межі точності. Об'єднана модель краща за нього небагато, але стабільно.
2. Фізика вирішує там, де даних бракує: на небачених зливах і на новому полі з одним-двома сезонами.
3. Важливо, **як** додати фізику. Як ознака вона майже не допомагає, як основа для поправки — допомагає виходити за межі даних.
4. Обмеження вбудовують закони без втрати точності.

**Межі.** «Правда» — реаналіз, а не датчики. Злив понад 15 мм у тесті небагато, а ідея перемикання на фізику з'явилася після погляду
на тест, тому її варто підтвердити на нових роках. Зі справжнім прогнозом погоди похибка більш ніж подвоюється, і об'єднана модель
там не краща за «лише дані»."""),
]
nb = nbf.v4.new_notebook(cells=[c for c in cells])
for c in nb.cells:
    c.source = c.source.replace("\\\\", "\\")
nb.metadata["kernelspec"] = dict(name="python3", display_name="Python 3", language="python")
out = Path(__file__).resolve().parent / "Фізика_і_дані.ipynb"
nbf.write(nb, out)
print(out)
