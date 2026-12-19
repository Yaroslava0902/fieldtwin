/* Вкладка «ML»: результати twin/engine/ml_lab.py — моделі «лише дані» проти «+ фізика HydroBrain», нові точки,
   крива навчання, важливість ознак, справжній прогноз погоди. Висновки приходять кодами з числами. */
"use strict";
(function () {
  const { $, el, t, api, post, fmt } = T;
  let R = null, following = false;
  const FAM = { knn: ["k-найближчих сусідів (k=15)", "k-nearest neighbours (k=15)"], ridge: ["Гребенева регресія", "Ridge regression"], rf: ["Випадковий ліс (200 дерев)", "Random forest (200 trees)"],
    gb: ["Градієнтний бустинг", "Gradient boosting"], mlp: ["Нейромережа (64-32, ReLU)", "Neural network (64-32, ReLU)"] };
  for (const [k, [uk, en]] of Object.entries(FAM)) T.L({ ["fam." + k]: [uk, en], ["model." + k]: [uk + " — лише дані", en + " — data only"], ["model." + k + "_phys"]: [uk + " + фізика", en + " + physics"] });
  const FEAT = { w_rz: ["вологість кореневої зони зараз", "root-zone moisture now"], w__0_7: ["вологість 0–7 см", "moisture 0–7 cm"], w_7_28: ["вологість 7–28 см", "moisture 7–28 cm"],
    w__100: ["вологість 28–100 см", "moisture 28–100 cm"], dw_past1: ["зміна вологості за добу", "moisture change over 1 day"], dw_past3: ["зміна за 3 доби", "change over 3 days"],
    P_past1: ["опади вчора", "rain yesterday"], P_past3: ["опади за 3 доби", "rain over 3 days"], P_past7: ["опади за 7 діб", "rain over 7 days"], ET0_past1: ["ETo вчора", "ETo yesterday"],
    ET0_past3: ["ETo за 3 доби", "ETo over 3 days"], ET0_past7: ["ETo за 7 діб", "ETo over 7 days"], T_past3: ["температура за 3 доби", "temperature over 3 days"],
    doy_sin: ["сезон (sin)", "season (sin)"], doy_cos: ["сезон (cos)", "season (cos)"], theta_range: ["діапазон θ ґрунту", "soil θ range"], elevation: ["висота точки", "elevation"],
    P_h: ["опади на горизонт", "rain over the horizon"], ET0_h: ["ETo на горизонт", "ETo over the horizon"], phys: ["ПРОГНОЗ ФІЗИКИ (HydroBrain)", "PHYSICS FORECAST (HydroBrain)"],
    ph_et: ["фізика: випаровування", "physics: ET"], ph_e: ["фізика: випаровування з ґрунту", "physics: soil evaporation"], ph_t: ["фізика: транспірація", "physics: transpiration"],
    ph_pe: ["фізика: ефективні опади", "physics: effective rain"], ph_dp: ["фізика: дренаж", "physics: drainage"], ph_ro: ["фізика: стік", "physics: runoff"] };
  const DAILY = { P: ["опади", "rain"], ET0: ["ETo", "ETo"], Tmax: ["Tmax", "Tmax"], RH: ["вологість повітря", "air humidity"], SW: ["радіація", "radiation"], U: ["вітер", "wind"] };
  const feat = (k) => { if (FEAT[k]) return FEAT[k][T.lang() === "en" ? 1 : 0]; const m = k.match(/^([A-Za-z0-9]+)_(\d)$/); return m && DAILY[m[1]] ? `${DAILY[m[1]][T.lang() === "en" ? 1 : 0]}, ${t("ml.day")} ${m[2]}` : k; };
  const name = (k) => t("model." + k);
  T.L({
    "model.persistence": ["M0 Персистентність («нічого не зміниться»)", "M0 Persistence (“nothing changes”)"], "model.physics": ["M1 Лише фізика HydroBrain", "M1 HydroBrain physics only"],
    "model.physics_cal": ["M1c Фізика + калібрування на точку", "M1c Physics + per-site calibration"], "model.hybrid": ["Гібрид: фізика + бустинг на залишках", "Hybrid: physics + boosting on residuals"],
    "ml.day": ["доба", "day"], "ml.title": ["Машинне навчання на тій самій фізиці: що прогнозує вологу краще?", "Machine learning on the same physics: what forecasts moisture better?"],
    "ml.task": ["Задача: передбачити зміну вологості кореневої зони (0–100 см) за наступну добу або дві. Дані: 14 агроточок України, сезони 2016–2025, ≈32 тис. діб (набір HydroBrain, реаналіз ERA5-Land). Фізика — той самий водний баланс HydroBrain, що й у двійнику: її прогноз — і окрема модель, і ознака для ML.",
      "Task: forecast the change of root-zone moisture (0–100 cm) over the next day or two. Data: 14 Ukrainian agro sites, seasons 2016–2025, ≈32 k days (HydroBrain set, ERA5-Land reanalysis). Physics is the same HydroBrain water balance as in the twin: its forecast is both a model and an ML feature."],
    "ml.h": ["Горизонт", "Horizon"], "ml.h1": ["1 доба", "1 day"], "ml.h2": ["2 доби", "2 days"], "ml.quick": ["Швидкий перерахунок", "Quick rerun"], "ml.full": ["Повний перерахунок", "Full rerun"],
    "ml.time": ["Швидкий — близько хвилини, повний — 3–7 хвилин. Можна піти в інший розділ: розрахунок не зупиниться.", "Quick takes about a minute, full takes 3–7 minutes. You can open another section: the run will continue."],
    "ml.time_pub": ["Швидкий перерахунок на сайті триває кілька хвилин, можна піти в інший розділ. Повний тут вимкнено: він зайняв би спільний сервер приблизно на пів години. Його результати вже показано нижче, а перерахувати можна на своєму комп'ютері (python run.py).",
      "The quick rerun takes a few minutes on the website; you can open another section. The full one is off here: it would occupy the shared server for about half an hour. Its results are already shown below, and you can rerun it on your own computer (python run.py)."],
    "ml.reused": ["Швидкий перерахунок на цих даних уже зроблено, ось його результат.", "The quick rerun on this data has already been done; here is its result."],
    "ml.label": ["{n} діб, {s} точок.", "{n} days, {s} sites."], "ml.label_quick": [" ШВИДКИЙ прогін на підвибірці — цифри орієнтовні.", " QUICK run on a subsample — figures are indicative."], "ml.label_full": [" Повний прогін ({s} с).", " Full run ({s} s)."],
    "ml.k_pers": ["M0 «нічого не зміниться»", "M0 “nothing changes”"], "ml.k_phys": ["лише фізика", "physics only"], "ml.k_cal": ["фізика + калібрування", "physics + calibration"],
    "ml.k_best": ["найкраща: {m}", "best: {m}"], "ml.k_gain": ["менша похибка, ніж у фізики", "lower error than physics"],
    "ml.s1": ["1. Перевірка за часом (навчання 2016–2021, тест 2023–2025)", "1. Temporal check (train 2016–2021, test 2023–2025)"],
    "ml.only": ["лише дані (погода, стан ґрунту)", "data only (weather, soil state)"], "ml.plus": ["+ фізика HydroBrain", "+ HydroBrain physics"], "ml.ref": ["еталони без ML", "baselines without ML"],
    "ml.hyb": ["фізика + ML на залишках", "physics + ML on residuals"], "ml.phys": ["Фізика", "Physics"], "ml.physcal": ["Фізика+кал.", "Physics+cal."], "ml.hybrid": ["Гібрид", "Hybrid"],
    "ml.mae_axis": ["MAE, % об. вологості (менше — краще)", "MAE, % vol. moisture (lower is better)"],
    "ml.c_model": ["Модель", "Model"], "ml.c_skill": ["Вміння*", "Skill*"], "ml.c_rain": ["MAE у дощ", "MAE in rain"],
    "ml.tbl_hint": ["Похибки в % об'ємної вологості. *Вміння = 1 − MAE/MAE персистентності. «У дощ» — доби з опадами ≥ 5 мм на горизонті.", "Errors in % volumetric moisture. *Skill = 1 − MAE/MAE of persistence. “In rain” — days with ≥ 5 mm of rain over the horizon."],
    "ml.s2": ["2. Нові точки (модель їх не бачила)", "2. New sites (unseen by the model)"], "ml.s2_hint": ["GroupKFold за точками: кожна точка по черзі вилучається з навчання — як нове поле.", "GroupKFold by site: each site is left out in turn — like a new field."],
    "ml.c_new": ["Модель (нові точки)", "Model (new sites)"], "ml.c_time": ["MAE за часом", "Temporal MAE"],
    "ml.s3": ["3. Скільки даних треба (крива навчання)", "3. How much data is needed (learning curve)"], "ml.lc_x": ["діб у навчанні (логарифмічна шкала)", "training days (log scale)"], "ml.lc_y": ["MAE на тесті, % об.", "Test MAE, % vol."],
    "ml.s3_hint": ["Для двійника важливо: на новому полі даних мало, і ознаки фізики допомагають ML саме тоді.", "Important for the twin: a new field has little data, and physics features help ML exactly then."],
    "ml.s4": ["4. Що модель насправді використовує", "4. What the model actually uses"], "ml.imp_x": ["зростання MAE при перемішуванні, % об.", "MAE increase when shuffled, % vol."],
    "ml.s4_hint": ["Перестановкова важливість: на скільки зросте похибка, якщо випадково перемішати ознаку.", "Permutation importance: how much the error grows if the feature is shuffled."],
    "ml.s5": ["5. Факт погоди проти справжнього прогнозу (2024–2025)", "5. Actual weather vs a real forecast (2024–2025)"], "ml.c_ideal": ["Факт погоди", "Actual weather"], "ml.c_fcst": ["Справжній прогноз", "Real forecast"], "ml.c_ratio": ["Зростання", "Increase"],
    "ml.fc_hint": ["Моделі навчені на фактичній погоді; на вхід подано архівний прогноз Open-Meteo, виданий за добу — як було б у роботі.", "Models are trained on actual weather; the input is the archived Open-Meteo forecast issued a day ahead — as in operation."],
    "ml.ex": ["Приклад сезону", "Example season"], "ml.truth": ["правда (ERA5-Land)", "truth (ERA5-Land)"], "ml.ex_y": ["зміна вологості за {h} доб., % об. ({s}, {y})", "moisture change over {h} d, % vol. ({s}, {y})"],
    "busy.mlq": ["Навчаю моделі на підвибірці…", "Training models on a subsample…"], "busy.mlf": ["Навчаю всі моделі (кілька хвилин)…", "Training all models (a few minutes)…"], "ml.done": ["Перераховано.", "Recomputed."],
    "msg.ml_best_temporal": [(p) => `За часом (2023–2025) найменша похибка в «${name(p.model)}»: MAE ${fmt(p.mae, 3)} % об. проти ${fmt(p.physics, 3)} у чистої фізики і ${fmt(p.persistence, 3)} у персистентності.`,
      (p) => `Over time (2023–2025) the lowest error is “${name(p.model)}”: MAE ${fmt(p.mae, 3)} % vol. vs ${fmt(p.physics, 3)} for plain physics and ${fmt(p.persistence, 3)} for persistence.`],
    "msg.ml_physics_helped": [(p) => "Ознаки фізики покращили: " + p.items.map((x) => `${t("fam." + x.family)} (${fmt(x.before, 3)}→${fmt(x.after, 3)})`).join(", ") + ".",
      (p) => "Physics features improved: " + p.items.map((x) => `${t("fam." + x.family)} (${fmt(x.before, 3)}→${fmt(x.after, 3)})`).join(", ") + "."],
    "msg.ml_physics_no_gain": ["Ознаки фізики майже не покращили моделі на тих самих точках — даних для навчання тут досить.", "Physics features barely helped on the same sites — there is enough training data here."],
    "msg.ml_best_spatial": [(p) => `На нових точках найкраща «${name(p.model)}»: MAE ${fmt(p.mae, 3)}.`, (p) => `On new sites the best is “${name(p.model)}”: MAE ${fmt(p.mae, 3)}.`],
    "msg.ml_learning_curve": [(p) => `Крива навчання: при ${p.n} добах MAE каліброваної фізики ${fmt(p.physics_cal, 3)}, бустингу ${fmt(p.gb, 3)}, бустингу з фізикою ${fmt(p.gb_phys, 3)}. ` + (p.cross ? `Чисте ML обганяє калібровану фізику від ≈${p.cross} діб.` : "Чисте ML не обігнало калібровану фізику на жодному розмірі."),
      (p) => `Learning curve: with ${p.n} days, calibrated physics MAE ${fmt(p.physics_cal, 3)}, boosting ${fmt(p.gb, 3)}, boosting with physics ${fmt(p.gb_phys, 3)}. ` + (p.cross ? `Pure ML beats calibrated physics from ≈${p.cross} days.` : "Pure ML never beat calibrated physics.")],
    "msg.ml_small_data": [(p) => `Коли даних мало (${p.n} діб), найточніша — «${name(p.best)}» (${fmt(p.best_mae, 3)}); серед ML — «${name(p.best_ml)}» (${fmt(p.best_ml_mae, 3)}). Тому для нового поля двійник спирається на фізику, а ML вмикається, коли накопичиться історія.`,
      (p) => `With little data (${p.n} days) the most accurate is “${name(p.best)}” (${fmt(p.best_mae, 3)}); among ML — “${name(p.best_ml)}” (${fmt(p.best_ml_mae, 3)}). So for a new field the twin relies on physics and enables ML once history builds up.`],
    "msg.ml_forecast_weather": ["Зі справжнім прогнозом погоди похибка зростає {ideal} → {fcst} (помилки прогнозу опадів — головне джерело похибки в роботі).", "With a real weather forecast the error grows {ideal} → {fcst} (rain forecast errors are the main source of error in operation)."],
    "msg.ml_limits": ["Межі: «правда» тут — реаналіз ERA5-Land, а не датчики в полі; для реального поля потрібні ваші виміри (вкладка «Калібрування»).", "Limits: the “truth” here is ERA5-Land reanalysis, not field sensors; a real field needs your measurements (Calibration tab)."],
    "msg.ml_start": ["старт", "start"], "msg.ml_split": ["навчання: {train} діб, тест: {test}", "train: {train} days, test: {test}"], "msg.ml_model": [(p) => name(p.model), (p) => name(p.model)],
    "ml.no_lab": ["Перерахунок тут недоступний: не встановлено scikit-learn (потрібен Python 3.11+ і python -m pip install -r requirements-ml.txt). Нижче — збережені результати, отримані на тих самих даних.",
      "Recalculation is not available here: scikit-learn is not installed (needs Python 3.11+ and python -m pip install -r requirements-ml.txt). Below are the saved results computed on the same data."],
    "ml.no_lab_short": ["Потрібен scikit-learn", "Needs scikit-learn"],
    "ml.no_saved": ["Для цього горизонту ще немає збережених результатів — запустіть перерахунок.", "No saved results for this horizon yet — run the recalculation."],
    "msg.ml_spatial": ["перевірка на нових точках…", "checking on new sites…"], "msg.ml_fold": ["блок {fold}/{of}", "fold {fold}/{of}"], "msg.ml_learning_curve_step": ["крива навчання…", "learning curve…"],
    "msg.ml_size": ["{n} діб", "{n} days"], "msg.ml_importance": ["важливість ознак…", "feature importance…"],
  });

  function build(main) {
    main.append(
      el("section", { class: "full" }, el("h2", {}, t("ml.title")), el("p", {}, t("ml.task")),
        el("div", { class: "ml-top" }, T.field("mlH", t("ml.h"), T.select("mlH", [["1", t("ml.h1")], ["2", t("ml.h2")]], "1")),
          el("div", { class: "btns" }, el("button", { id: "mlQuick", onclick: () => rerun(true) }, t("ml.quick")), el("button", { id: "mlFull", onclick: () => rerun(false) }, t("ml.full")))),
        el("p", { class: "hint", id: "mlTime" }), el("p", { class: "hb-warn", id: "mlNote", hidden: true }), el("p", { class: "source", id: "mlLabel", hidden: true }), el("div", { class: "cards", id: "mlCards" }), el("ul", { class: "concl", id: "mlConcl" })),
      el("section", {}, el("h2", {}, t("ml.s1")), el("div", { class: "chart-box tall" }, el("canvas", { id: "mlBar" })), el("div", { class: "tbl-wrap", id: "mlTable" })),
      el("section", {}, el("h2", {}, t("ml.s2")), el("p", { class: "hint" }, t("ml.s2_hint")), el("div", { class: "tbl-wrap", id: "mlSpatial" }),
        el("h2", { style: "margin-top:1rem" }, t("ml.s3")), el("div", { class: "chart-box" }, el("canvas", { id: "mlLC" })), el("p", { class: "hint" }, t("ml.s3_hint"))),
      el("section", {}, el("h2", {}, t("ml.s4")), el("div", { class: "chart-box tall" }, el("canvas", { id: "mlImp" })), el("p", { class: "hint" }, t("ml.s4_hint"))),
      el("section", {}, el("h2", {}, t("ml.s5")), el("div", { class: "tbl-wrap", id: "mlFc" }), el("h2", { style: "margin-top:1rem" }, t("ml.ex")), el("div", { class: "chart-box" }, el("canvas", { id: "mlEx" }))));
    $("mlH").addEventListener("change", () => show());
  }
  /* Без scikit-learn лабораторія не рахує, але збережені результати показуються: замість червоної помилки —
     примітка в розділі, кнопки перерахунку вимкнені, у списку горизонтів — лише ті, для яких є результати. */
  async function show(quick = false) {
    try {
      const st = await api("/ml/status");
      const note = $("mlNote");
      note.hidden = st.available; note.textContent = st.available ? "" : t("ml.no_lab");
$("mlQuick").disabled = !st.available || st.running; $("mlFull").disabled = !st.full || st.running;
      for (const id of ["mlQuick", "mlFull"]) $(id).title = st.available ? "" : t("ml.no_lab_short");
      $("mlTime").textContent = t(st.full ? "ml.time" : "ml.time_pub"); $("mlTime").hidden = !st.available;
      if (st.running && !following) follow(true).catch(T.fail);   // розрахунок почато раніше або в іншій вкладці
      [...$("mlH").options].forEach((o) => { o.disabled = !st.available && !st.saved.includes(+o.value); });
      if ($("mlH").selectedOptions[0] && $("mlH").selectedOptions[0].disabled && st.saved.length) $("mlH").value = String(st.saved[0]);
    } catch (_) { /* статус необов'язковий */ }
    try { R = await api(`/ml/results?h=${$("mlH").value}${quick ? "&quick=true" : ""}`); render(); }
    catch (e) { $("mlLabel").hidden = false; $("mlLabel").className = "source"; $("mlLabel").textContent = e.status === 404 ? t("ml.no_saved") : T.errText(e); }
  }
  function render() {
    const r = R, tm = r.temporal, c = T.css, th = (k, num) => el("th", { class: num ? "num" : null }, t(k));
    $("mlLabel").hidden = false; $("mlLabel").className = "source" + (r.quick ? " demo" : "");
    $("mlLabel").textContent = t("ml.label", { n: r.n_days, s: r.sites.length }) + (r.quick ? t("ml.label_quick") : t("ml.label_full", { s: r.seconds }));
    const best = Object.keys(tm).filter((k) => k !== "persistence").reduce((a, b) => (tm[b].mae < tm[a].mae ? b : a));
    T.fill($("mlCards"), T.kpi(fmt(tm.persistence.mae, 3) + " %", t("ml.k_pers")), T.kpi(fmt(tm.physics.mae, 3) + " %", t("ml.k_phys")), T.kpi(fmt(tm.physics_cal.mae, 3) + " %", t("ml.k_cal")),
      T.kpi(fmt(tm[best].mae, 3) + " %", t("ml.k_best", { m: name(best) })), T.kpi(fmt(100 * (1 - tm[best].mae / tm.physics.mae), 0) + " %", t("ml.k_gain")));
    T.fill($("mlConcl"), r.conclusions.map((x) => el("li", {}, T.msg(x))));
    const fam = r.families;
    T.chart("mlBar", { type: "bar", data: { labels: [t("ml.phys"), t("ml.physcal"), ...fam.map((f) => t("fam." + f).replace(/ \(.*\)/, "")), t("ml.hybrid")], datasets: [
      { label: t("ml.only"), data: [null, null, ...fam.map((f) => tm[f].mae), null], backgroundColor: c("--muted") },
      { label: t("ml.plus"), data: [null, null, ...fam.map((f) => tm[f + "_phys"].mae), null], backgroundColor: c("--water") },
      { label: t("ml.ref"), data: [tm.physics.mae, tm.physics_cal.mae, ...fam.map(() => null), null], backgroundColor: c("--soil") },
      { label: t("ml.hyb"), data: [null, null, ...fam.map(() => null), tm.hybrid.mae], backgroundColor: c("--ok") }] },
      options: { interaction: { mode: "nearest" }, scales: { x: { grid: { display: false } }, y: { min: 0, title: { display: true, text: t("ml.mae_axis") } } } } });
    const rain = r.temporal_rain || {};
    T.fill($("mlTable"), el("table", {}, el("tr", {}, th("ml.c_model"), el("th", { class: "num" }, "MAE"), el("th", { class: "num" }, "RMSE"), el("th", { class: "num" }, "R²"), th("ml.c_skill", 1), th("ml.c_rain", 1)),
      Object.keys(tm).sort((a, b) => tm[a].mae - tm[b].mae).map((k) => el("tr", {}, el("td", { class: k === best ? "best" : null }, name(k)), el("td", { class: "num" }, fmt(tm[k].mae, 3)),
        el("td", { class: "num" }, fmt(tm[k].rmse, 3)), el("td", { class: "num" }, fmt(tm[k].r2, 3)), el("td", { class: "num" }, fmt(tm[k].skill, 2)), el("td", { class: "num" }, rain[k] ? fmt(rain[k].mae, 3) : "—")))),
      el("p", { class: "hint" }, t("ml.tbl_hint")));
    const S = r.spatial || {};
    T.fill($("mlSpatial"), el("table", {}, el("tr", {}, th("ml.c_new"), el("th", { class: "num" }, "MAE"), el("th", { class: "num" }, "R²"), th("ml.c_time", 1)),
      Object.keys(S).sort((a, b) => S[a].mae - S[b].mae).map((k) => el("tr", {}, el("td", {}, name(k)), el("td", { class: "num" }, fmt(S[k].mae, 3)), el("td", { class: "num" }, fmt(S[k].r2, 3)), el("td", { class: "num" }, tm[k] ? fmt(tm[k].mae, 3) : "—")))));
    const lc = r.learning_curve, cols = { physics: "#c9a47c", physics_cal: c("--soil"), gb: c("--muted"), gb_phys: c("--water"), ridge_phys: c("--pump") };
    T.chart("mlLC", { type: "line", data: { labels: lc.sizes, datasets: Object.entries(lc.mae).map(([k, v]) => ({ label: name(k), data: v, borderColor: cols[k], backgroundColor: cols[k], borderWidth: 2, pointRadius: 3 })) },
      options: { scales: { x: { type: "logarithmic", title: { display: true, text: t("ml.lc_x") } }, y: { min: 0, title: { display: true, text: t("ml.lc_y") } } } } });
    const ia = r.importance.gb_phys;
    T.chart("mlImp", { type: "bar", data: { labels: ia.map((x) => feat(x.feature)), datasets: [{ label: name("gb_phys"), data: ia.map((x) => x.value), backgroundColor: ia.map((x) => (x.feature.startsWith("ph") ? c("--water") : c("--muted"))) }] },
      options: { indexAxis: "y", interaction: { mode: "nearest" }, scales: { x: { title: { display: true, text: t("ml.imp_x") } }, y: { grid: { display: false } } }, plugins: { legend: { display: false } } } });
    const F = r.forecast || {};
    T.fill($("mlFc"), el("table", {}, el("tr", {}, th("ml.c_model"), th("ml.c_ideal", 1), th("ml.c_fcst", 1), th("ml.c_ratio", 1)),
      Object.entries(F).map(([k, v]) => el("tr", {}, el("td", {}, name(k)), el("td", { class: "num" }, fmt(v.ideal.mae, 3)), el("td", { class: "num" }, fmt(v.fcst.mae, 3)), el("td", { class: "num" }, "×" + fmt(v.fcst.mae / v.ideal.mae, 1))))),
      el("p", { class: "hint" }, t("ml.fc_hint")));
    if (r.example) {
      const e = r.example, ec = { physics: c("--soil"), physics_cal: "#c9a47c", gb: c("--muted"), gb_phys: c("--water"), hybrid: c("--ok") };
      T.chart("mlEx", { type: "line", data: { labels: e.dates.map(T.date), datasets: [{ label: t("ml.truth"), data: e.truth, borderColor: c("--text"), borderWidth: 2.2, pointRadius: 0 },
        ...Object.entries(e.pred).map(([k, v]) => ({ label: name(k), data: v, borderColor: ec[k], borderWidth: 1.2, pointRadius: 0 }))] },
        options: { scales: { x: { ticks: { maxTicksLimit: 10 }, grid: { display: false } }, y: { title: { display: true, text: t("ml.ex_y", { h: r.h, s: t("site." + e.site), y: e.year }) } } } } });
    }
  }
  async function follow(quick) {
    following = true;
    try {
      await T.busy(quick ? "busy.mlq" : "busy.mlf", async () => {
        for (;;) {
          const s = await api("/ml/status"); if (!s.running) { if (s.error) throw new Error(s.error); break; }
          $("busyText").textContent = "ML: " + T.msg(s.log.slice(-1)[0] || { code: "ml_start" });
          await new Promise((ok) => setTimeout(ok, 2500));
        }
      });
    } finally { following = false; if ($("mlQuick")) { $("mlQuick").disabled = false; } }
    if (T.state.tab === "ml") await show(quick);
    T.say(t("ml.done"), true);
  }
  async function rerun(quick) {
    $("mlQuick").disabled = $("mlFull").disabled = true;
    try {
      const r = await post("/ml/run", { h: +$("mlH").value, quick });
      if (r.reused) { await show(true); T.say(t("ml.reused"), true); } else await follow(quick);
    } catch (e) { T.fail(e); if ($("mlQuick")) await show(); }
  }
  T.tab("ml", { build, show: () => show(), needs: null });
})();
