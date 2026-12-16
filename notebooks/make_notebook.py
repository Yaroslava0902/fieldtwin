"""Генерує notebooks/ML_двійник_поля.ipynb (код + пояснення). Запуск: python notebooks/make_notebook.py"""
from pathlib import Path

import nbformat as nbf

nb = nbf.v4.new_notebook()
M, C = nbf.v4.new_markdown_cell, nbf.v4.new_code_cell
cells = [
M("""# Машинне навчання в цифровому двійнику поля
**Проєкт:** FieldTwin + HydroBrain — цифровий двійник поля для керування поливом.
**Питання роботи:** чи прогнозує машинне навчання вологу в ґрунті краще за фізичну модель — і за яких умов
(багато даних / нове поле / справжній прогноз погоди)?

Схема роботи:
```
дані 14 точок ──► ознаки (стан ґрунту, погода, сезон) ──┬──► ML «лише дані»
                │                                     └──► ML «+ фізика» (прогноз FAO-56 як ознака)
                └──► фізика HydroBrain (FAO-56) ───────────► еталон M1 / M1c
                                       │
      перевірка: за часом ─┬─ нові точки ─┬─ мало даних ─┬─ справжній прогноз погоди
                           ▼              ▼              ▼
                        таблиці, графіки, висновки → що вбудувати в двійник
```"""),
M("""## 1. Дані
Набір HydroBrain: 14 агроточок України, вегетаційні сезони 2016–2025, ≈32 тис. діб. «Правда» — вологість
кореневої зони 0–100 см з реаналізу ERA5-Land у **відносних** одиницях (0 — найсухіше за сезони, 1 — найвологіше).

**Ціль (регресія):** `y = w(d+1) − w(d)` — зміна вологості за добу. Похибки переводимо в % об'ємної вологості
(множимо на діапазон θ точки), щоб їх можна було уявити: 0.1 % об. — дуже мало, 1 % — помітно."""),
C("""import sys, json, warnings
from pathlib import Path
warnings.filterwarnings("ignore")
ROOT = Path.cwd().parent if Path.cwd().name == "notebooks" else Path.cwd()
sys.path.insert(0, str(ROOT))
import numpy as np, pandas as pd, matplotlib.pyplot as plt
from twin.engine import ml_data as md           # ті самі ознаки й поділ, що в дослідженнях HydroBrain
from twin.engine import ml_lab                   # модуль цієї роботи (його ж показує вкладка «ML»)
NAMES = {"persistence": "M0 персистентність", "physics": "M1 фізика", "physics_cal": "M1c фізика + калібрування",
         "hybrid": "гібрид: фізика + бустинг на залишках",
         **{f: n for f, n in [("knn", "k-сусідів"), ("ridge", "гребенева регресія"), ("rf", "випадковий ліс"),
                              ("gb", "градієнтний бустинг"), ("mlp", "нейромережа")]}}
NAMES.update({f + "_phys": NAMES[f] + " + фізика" for f in ml_lab.FAMILIES})
df = ml_lab.load()
data = md.view(df, 1, "ideal").dropna(subset=["y"])
print(data.shape, "діб;", data.site.nunique(), "точок;", data.year.min(), "–", data.year.max())
data[["site", "time", "w_rz", "P_1", "ET0_1", "phys", "y"]].head()"""),
C("""fig, ax = plt.subplots(1, 2, figsize=(11, 3.4))
(data.y * data.theta_range * 100).hist(bins=80, ax=ax[0]); ax[0].set_title("Зміна вологості за добу, % об."); ax[0].set_yscale("log")
ax[1].scatter(data.P_1, data.y * data.theta_range * 100, s=2, alpha=.3); ax[1].set_xlabel("опади за добу, мм"); ax[1].set_ylabel("зміна, % об.")
plt.tight_layout()"""),
M("""Більшість діб — мале висихання (від'ємні значення), рідкісні великі стрибки — дощі. Тому похибку
окремо дивимось на днях із дощем: саме там прогноз найважчий."""),
M("""## 2. Фізика як модель і як ознака
Колонка `phys` — прогноз водного балансу HydroBrain (FAO-56, той самий, що в двійнику) від спостереженого стану.
Його можна використати двічі:
* як **окрему модель** (M1, і M1c — з лінійним калібруванням масштабу на кожну точку);
* як **ознаку** для ML («фізично-інформоване машинне навчання»)."""),
C("""plt.figure(figsize=(4.5, 4.2))
plt.scatter(data.phys * data.theta_range * 100, data.y * data.theta_range * 100, s=2, alpha=.25)
lim = [-1.5, 3]; plt.plot(lim, lim, "k--", lw=1); plt.xlim(lim); plt.ylim(lim)
plt.xlabel("прогноз фізики, % об."); plt.ylabel("правда, % об."); plt.title("Фізика проти правди")
print("кореляція:", round(np.corrcoef(data.phys, data.y)[0, 1], 3))"""),
M("""## 3. Поділ на навчання і тест — за часом, а не випадково
Якщо змішати доби випадково, модель «бачитиме» сусідні дні тесту (вологість день у день схожа) і похибка буде
нечесно малою. Тому: навчання 2016–2021, тест 2023–2025."""),
C("""tr = data[data.year.isin(ml_lab.TRAIN_YEARS)]; te = data[data.year.isin(ml_lab.TEST_YEARS)]
print(len(tr), "діб навчання;", len(te), "діб тесту")
cols_data = md.features(1, False); cols_phys = md.features(1, True)
print("ознак «лише дані»:", len(cols_data), "| «+ фізика»:", len(cols_phys))"""),
M("""## 4. П'ять родин моделей × два набори ознак
k-найближчих сусідів, гребенева регресія, випадковий ліс, градієнтний бустинг, нейромережа. Пропуски (початок
сезону без «минулої» погоди) заповнюються медіаною навчальної вибірки всередині конвеєра моделі."""),
C("""rows = []
rt = te.theta_range.to_numpy()
rows.append(("M0 персистентність", ml_lab._metrics(te.y, np.zeros(len(te)), rt)))
rows.append(("M1 фізика", ml_lab._metrics(te.y, te.phys, rt)))
rows.append(("M1c фізика + калібрування", ml_lab._metrics(te.y, md.apply_physics_calibration(te, md.fit_physics_calibration(tr)), rt)))
for fam, make in ml_lab.FAMILIES.items():
    for phys, cols in ((False, cols_data), (True, cols_phys)):
        m = make().fit(tr[cols], tr.y)
        rows.append((NAMES[fam + ("_phys" if phys else "")], ml_lab._metrics(te.y, m.predict(te[cols]), rt)))
res = pd.DataFrame({k: v for k, v in rows}).T[["mae", "rmse", "r2", "skill"]].sort_values("mae")
res"""),
C("""ax = res["mae"].plot.barh(figsize=(8, 5), color=["#1f6e8c" if "фізика" in i and "M1" not in i else "#999" for i in res.index])
ax.invert_yaxis(); ax.set_xlabel("MAE, % об. (менше — краще)"); plt.tight_layout()"""),
M("""**Як читати:** «вміння» (skill) = 1 − MAE/MAE персистентності. Порівняйте кожну родину «лише дані» і «+ фізика»:
лінійні та прості моделі виграють від фізики найбільше — вона дає їм нелінійне знання про ґрунт, яке самі вони
не вивчають."""),
M("""## 5. Нові точки, 6. Крива навчання, 7. Важливість ознак, 8. Справжній прогноз погоди
Ці частини довші (≈ кілька хвилин), тому їх рахує `twin/engine/ml_lab.py` (той самий код, що й вкладка «ML» у двійнику).
Тут завантажуємо збережений результат; щоб перерахувати — `RUN = True`."""),
C("""RUN = False
path = ROOT / "twin" / "data" / "ml_results_h1.json"
R = ml_lab.run(1) if RUN or not path.exists() else json.loads(path.read_text(encoding="utf-8"))
sp = pd.DataFrame(R["spatial"]).T[["mae", "r2"]].sort_values("mae")
sp.index = [NAMES[k] for k in sp.index]; sp"""),
C("""lc = R["learning_curve"]
plt.figure(figsize=(6.5, 3.8))
for k, v in lc["mae"].items(): plt.plot(lc["sizes"], v, "o-", label=NAMES[k])
plt.xscale("log"); plt.xlabel("діб у навчанні"); plt.ylabel("MAE на тесті, % об."); plt.legend(fontsize=8); plt.title("Крива навчання")"""),
C("""imp = pd.DataFrame(R["importance"]["gb_phys"]).set_index("feature")["value"]
imp.sort_values().plot.barh(figsize=(7, 4), color="#1f6e8c"); plt.xlabel("зростання MAE при перемішуванні ознаки, % об."); plt.tight_layout()"""),
C("""pd.DataFrame({NAMES[k]: {"факт погоди": v["ideal"]["mae"], "справжній прогноз": v["fcst"]["mae"]} for k, v in R["forecast"].items()}).T"""),
M("""## 9. Висновки (з чисел вище)"""),
C("""# висновки збережено кодами з числами (інтерфейс перекладає їх UA/EN); тут — як є
for c in R["conclusions"]: print("•", c)"""),
M("""## 10. Як це використано в двійнику і межі
* Двійник працює на фізиці HydroBrain + фільтр Калмана; **ML вмикається лише там, де доведено покращує**
  (у HydroBrain — ML-ядро прогнозу на 24–48 год; у двійнику — поправка залишків з перехресною перевіркою).
* «Правда» тут — реаналіз ERA5-Land, а не датчики. Реаналіз гладкий і «вчиться» легше за реальне поле,
  тож перевага ML тут — верхня оцінка. Справжня перевірка — на вимірах ваших полів (вкладка «Калібрування»).
* Нове поле = мало даних: див. криву навчання — ознаки фізики роблять ML корисним раніше.
* Відкриті питання: квантильні моделі для невизначеності; перенесення на датчики (transfer learning);
  оптимізація розкладу поливу з двійником як симулятором."""),
]
nb["cells"] = cells
nb["metadata"]["kernelspec"] = dict(name="python3", display_name="Python 3", language="python")
out = Path(__file__).resolve().parent / "ML_двійник_поля.ipynb"
nbf.write(nb, out)
print(out)
