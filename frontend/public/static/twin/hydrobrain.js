/* Сторінка «HydroBrain»: що це за ядро поливу, як воно працює у FieldTwin, точність ML-ядра і команда. */
"use strict";
(function () {
  const { el, t } = T;
  const $ = (id) => document.getElementById(id);
  T.L({
    "hb.lead": ["Ядро поливу, на якому працює FieldTwin: погодинна фізика ґрунту й рослини, фільтр Калмана за датчиком і ML, що вчиться лише там, де перевірено краще за фізику.",
      "The irrigation core behind FieldTwin: hourly soil-and-plant physics, a Kalman filter on the sensor, and ML that learns only where it is proven better than physics."],
    "hb.what": ["Що таке HydroBrain", "What HydroBrain is"],
    "hb.what1": ["HydroBrain щогодини рахує, скільки води в кореневій зоні, скільки її забере рослина й погода в найближчі 72 години, і вирішує: поливати зараз, відкласти чи спершу виміряти. Відповідь — норма в міліметрах (= л/м²), обсяг на всю площу, тривалість і ризик водного стресу.",
      "Every hour HydroBrain estimates how much water is in the root zone, how much the plant and the weather will take over the next 72 hours, and decides: irrigate now, postpone, or measure first. The answer is a depth in millimetres (= l/m²), the volume for the whole area, the run time and the water-stress risk."],
    "hb.what2": ["Ядро створила команда на Lviv Data Science Summer School 2026. У FieldTwin воно стало «мотором» цифрового двійника поля: журнал поля, параметри, порада поливу, план на тиждень і мережа поливу — усе рахується через нього.",
      "The core was built by a team at the Lviv Data Science Summer School 2026. In FieldTwin it became the engine of the digital field twin: the field journal, parameters, irrigation advice, the weekly plan and the irrigation network all run through it."],
    "hb.how": ["З чого складається", "What it is made of"],
    "hb.ml": ["Точність ML-ядра", "ML core accuracy"],
    "hb.ml1": ["Прогноз зміни вологості кореневої зони (0–100 см) без поливу. Дані: 14 агроточок України, сезони 2016–2025, ~32 тис. діб реаналізу ERA5-Land; перевірка на пізніших роках (за часом).",
      "Forecast of the root-zone (0–100 cm) moisture change without irrigation. Data: 14 Ukrainian agro sites, seasons 2016–2025, ~32 k days of ERA5-Land reanalysis; tested on later years (temporal split)."],
    "hb.ml2": ["MAE — середня абсолютна похибка зміни вологості, процентних пунктів. Обмеження: ціль — реаналіз, а не польові датчики, тому на полі ядро донавчається на ваших вимірах.",
      "MAE — mean absolute error of the moisture change, percentage points. Limitation: the target is reanalysis, not field sensors, so on a field the core is fine-tuned on your readings."],
    "hb.c.model": ["Модель", "Model"], "hb.c.h1": ["1 доба", "1 day"], "hb.c.h2": ["2 доби", "2 days"],
    "hb.team": ["Команда HydroBrain", "The HydroBrain team"],
    "hb.team1": ["HydroBrain розробили учасники Lviv Data Science Summer School 2026:", "HydroBrain was developed by participants of the Lviv Data Science Summer School 2026:"],
    "hb.in": ["HydroBrain у FieldTwin", "HydroBrain in FieldTwin"],
    "hb.in1": ["Відкрийте двійник поля → вкладка «Полив» → «Отримати рекомендацію»: це і є відповідь HydroBrain для вашої ділянки. Параметри ядра — на вкладці «Параметри», точність ML — на вкладці «ML».",
      "Open the field twin → the Irrigation tab → Get recommendation: that is HydroBrain's answer for your plot. Its parameters are on the Parameters tab, ML accuracy on the ML tab."],
    "hb.open": ["Відкрити двійник поля", "Open the field twin"],
  });

  T.L({
    "hq.title": ["Чи поливати зараз?", "Should I irrigate now?"], "hq.p": ["Заповніть форму, і HydroBrain порахує пораду на найближчі 72 години. Нічого не зберігається.", "Fill in the form and HydroBrain works out advice for the next 72 hours. Nothing is saved."],
    "hq.crop": ["Культура", "Crop"], "hq.sow": ["Посіяно / висаджено", "Sown / planted"], "hq.lat": ["Широта", "Latitude"], "hq.lon": ["Довгота", "Longitude"], "hq.area": ["Площа, м²", "Area, m²"], "hq.method": ["Чим поливаєте", "Irrigation method"],
    "hq.theta": ["Вологість ґрунту, % (якщо міряли)", "Soil moisture, % (if measured)"], "hq.asof": ["На дату (порожньо: сьогодні)", "For date (empty: today)"], "hq.go": ["Отримати пораду", "Get advice"], "busy.hq": ["Рахую пораду…", "Working out the advice…"],
    "hq.irrigate_now": ["Полийте зараз", "Irrigate now"], "hq.postpone": ["Полив можна відкласти", "Irrigation can wait"], "hq.skip": ["Поливати не треба", "No irrigation needed"], "hq.measure": ["Спершу виміряйте вологість ґрунту", "Measure soil moisture first"],
    "hq.dose": ["{mm} мм, тобто {l} л на {a} м²", "{mm} mm, i.e. {l} l for {a} m²"], "hq.off": ["На цю дату культура ще не росте або вже зібрана. Змініть дату сівби чи дату поради.", "On this date the crop is not growing yet or is already harvested. Change the sowing date or the advice date."],
    "hq.twin": ["Щоб вести журнал і бачити весь сезон, створіть ділянку в цифровому двійнику.", "To keep a journal and see the whole season, create a plot in the digital twin."],
    "method.drip": ["крапельний", "drip"], "method.sprinkler": ["дощування", "sprinkler"], "method.micro_sprinkler": ["мікродощування", "micro-sprinkler"], "method.hose": ["шланг", "hose"], "method.furrow": ["борозни", "furrow"],
  });
  /* розширений режим: усі параметри моделі; введене живе, доки відкрита сторінка */
  const extra = {}; let last = null, mf = null;
  function askForm() {
    const y = new Date().getFullYear(), v = (id, d) => (document.getElementById(id) || { value: d }).value;
    const keep = { crop: v("qCrop", "tomato"), sow: v("qSow", `${y}-05-15`), lat: v("qLat", 49.23), lon: v("qLon", 28.47), area: v("qArea", 100), m: v("qM", "drip"), th: v("qTh", ""), at: v("qAt", "") };
    mf = T.modeForm({ skip: ["crop", "sowing_date", "irrigation_method", "area_m2", "lat", "lon"], vals: extra });
    T.fill($("ask"), el("div", { class: "pf-head hq-head" }, el("h2", {}, t("hq.title")), mf.seg), el("p", {}, t("hq.p")),
      el("form", { class: "hq-form", onsubmit: ask }, T.field("qCrop", t("hq.crop"), el("select", { id: "qCrop" }, T.state.crops.filter((c) => !c.id.startsWith("custom_") && c.group !== "template").map((c) => el("option", { value: c.id, selected: c.id === keep.crop }, T.cropName(c.id))))),
        T.field("qSow", t("hq.sow"), el("input", { id: "qSow", type: "date", required: true, value: keep.sow })), T.field("qLat", t("hq.lat"), el("input", { id: "qLat", type: "number", step: "any", min: -60, max: 75, required: true, value: keep.lat })),
        T.field("qLon", t("hq.lon"), el("input", { id: "qLon", type: "number", step: "any", min: -180, max: 180, required: true, value: keep.lon })), T.field("qArea", t("hq.area"), el("input", { id: "qArea", type: "number", step: "any", min: 1, required: true, value: keep.area })),
        T.field("qM", t("hq.method"), T.select("qM", ["drip", "sprinkler", "micro_sprinkler", "hose", "furrow"].map((m) => [m, t("method." + m)]), keep.m)), T.field("qTh", t("hq.theta"), el("input", { id: "qTh", type: "number", step: "any", min: 1, max: 70, value: keep.th })),
        T.field("qAt", t("hq.asof"), el("input", { id: "qAt", type: "date", value: keep.at })), el("div", { class: "hq-more" }, mf.hint, mf.box), el("button", { class: "btn btn-primary", id: "qGo" }, t("hq.go"))), el("div", { id: "qOut", "aria-live": "polite" }));
    mf.start(); if (last) answer(last);
  }
  async function ask(e) {
    e.preventDefault(); $("qGo").disabled = true;
    const body = { crop: $("qCrop").value, sowing_date: $("qSow").value, lat: +$("qLat").value, lon: +$("qLon").value, area_m2: +$("qArea").value, irrigation_method: $("qM").value, theta: $("qTh").value === "" ? null : +$("qTh").value, as_of: $("qAt").value ? $("qAt").value + "T06:00:00Z" : null, mode: mf.mode(), inputs: mf.values() };
    try {
      last = { r: await T.busy("busy.hq", () => T.post("/quick-advice", body)), area: body.area_m2, full: body.mode === "expert" };
      answer(last);
    } catch (err) { last = null; T.fill($("qOut"), el("p", { class: "err" }, T.errText(err))); }
    $("qGo").disabled = false;
  }
  function answer({ r, area, full }) {
    if (full) return T.fill($("qOut"), el("div", { class: "hq-full" }, T.adviceView(r, true)), el("p", { class: "hint" }, T.sourceText(r.weather_source)), el("p", { class: "hint" }, t("hq.twin")));
    const off = (r.reasons || []).some((x) => x.code === "off_season"), am = r.amount || {};
    T.fill($("qOut"), el("div", { class: "hq-out " + (off ? "measure" : r.action) }, el("b", {}, t("hq." + r.action)), off ? el("p", {}, t("hq.off")) : am.gross_mm ? el("p", {}, t("hq.dose", { mm: T.fmt(am.gross_mm, 0), l: T.fmt(am.gross_mm * area, 0), a: T.fmt(area, 0) })) : null,
      !off && T.lang() !== "en" ? el("ul", {}, (r.details || []).slice(0, 4).map((d) => el("li", {}, d))) : null, el("p", { class: "hint" }, T.sourceText(r.weather_source)), el("p", { class: "hint" }, t("hq.twin"))));
  }

  const FLOW = [["Погода (Open-Meteo, ERA5)", "Weather (Open-Meteo, ERA5)"], ["Ґрунт і рельєф (SoilGrids)", "Soil & terrain (SoilGrids)"], ["Датчик вологості", "Moisture sensor"],
      ["Водний баланс FAO-56", "FAO-56 water balance"], ["Фільтр Калмана", "Kalman filter"], ["Ансамбль 72 год", "72 h ensemble"], ["Рішення про полив", "Irrigation decision"]];
  const PARTS = [
      [["Водний баланс FAO-56", "FAO-56 water balance"], ["Пенман–Монтейт для ETo, подвійний коефіцієнт культури Kcb + Ke, ґрунт за Saxton & Rawls, стік SCS-CN, дренаж, засолення.", "Penman–Monteith ETo, dual crop coefficient Kcb + Ke, Saxton & Rawls soil, SCS-CN runoff, drainage, salinity."]],
      [["Фільтр Калмана", "Kalman filter"], ["Поєднує модель і покази датчика з урахуванням похибок обох; оцінює ще й зсув датчика.", "Blends the model and sensor readings according to the errors of both; also estimates sensor bias."]],
      [["Ансамбль погоди", "Weather ensemble"], ["Десятки сценаріїв прогнозу → медіана і 10–90 % дефіциту води, ризик стресу за 48 год.", "Dozens of forecast scenarios → median and 10–90 % water deficit, 48-hour stress risk."]],
      [["Рішення й навчання", "Decision & learning"], ["Поливати / відкласти / не поливати / виміряти; цикли «полив–пауза», дозволені години. Запам'ятовує, коли ви поливаєте більше чи менше за пораду.", "Irrigate / postpone / skip / measure; pulse cycles, allowed hours. Remembers when you water more or less than advised."]],
      [["ML-ядро", "ML core"], ["Прогнозує природну зміну вологи на 1–2 доби; вмикається лише там, де на перевірці точніше за фізику, і донавчається на вашому датчику.", "Forecasts the natural moisture change 1–2 days ahead; switched on only where it beats physics in validation, and fine-tuned on your sensor."]],
      [["71 параметр", "71 parameters"], ["Ґрунт, клімат, рослина, техніка поливу, мікроклімат, датчики, невизначеності — кожен з позначкою, звідки він: ви, карта чи розрахунок.", "Soil, climate, plant, equipment, microclimate, sensors, uncertainties — each labelled with its origin: you, a map or a calculation."]],
    ];
  const ML = [[["Без змін (persistence)", "No change (persistence)"], "0,233", "0,412"], [["Фізика FAO-56", "FAO-56 physics"], "0,136", "0,225"],
      [["Фізика, відкалібрована", "Physics, calibrated"], "0,085", "0,137"], [["Ridge + фізичні ознаки", "Ridge + physics features"], "0,052", "0,081"],
      [["Random Forest + фізичні ознаки", "Random Forest + physics features"], "0,048", "0,071"], [["MLP (нейромережа)", "MLP (neural net)"], "0,048", "0,069"]];
  const TEAM = ["Alina Shevchenko", "Yaroslava Stetsenko", "Maksym Klymenko", "Yaroslav Dzuibenko", "Ruslan Korytich", "Maryna Bondarenko"];
  const L = (pair) => pair[T.lang() === "en" ? 1 : 0];

  function render() {
    document.documentElement.lang = T.lang();
    document.title = "HydroBrain — FieldTwin";
    document.querySelectorAll("[data-t]").forEach((n) => { n.textContent = t(n.dataset.t); });
    document.querySelectorAll("[data-t-title]").forEach((n) => { n.title = t(n.dataset.tTitle); });
    document.querySelectorAll("#langSeg button").forEach((b) => b.classList.toggle("on", b.dataset.lang === T.lang()));
    if (T.state.crops.length) askForm();
    T.fill($("hbFlow"), FLOW.flatMap((p, i) => (i ? [el("i", {}, "→"), el("span", {}, L(p))] : [el("span", {}, L(p))])));
    T.fill($("hbParts"), PARTS.map(([h, p]) => el("div", {}, el("h3", {}, L(h)), el("p", {}, L(p)))));
    T.fill($("hbMl"), el("thead", {}, el("tr", {}, ["model", "h1", "h2"].map((k) => el("th", {}, t("hb.c." + k))))),
      el("tbody", {}, ML.map(([n, a, b]) => el("tr", {}, el("td", {}, L(n)), el("td", {}, a), el("td", {}, b)))));
    T.fill($("hbTeam"), TEAM.map((n) => el("div", {}, el("span", { class: "av", "aria-hidden": "true" }, n.split(" ").map((w) => w[0]).join("")), el("b", {}, n))));
  }
  try { const l = localStorage.getItem("agz-lang"); if (l) T.useLang(l); } catch (_) { /* без сховища */ }
  document.querySelectorAll("#langSeg button").forEach((b) => b.addEventListener("click", () => {
    T.useLang(b.dataset.lang); try { localStorage.setItem("agz-lang", b.dataset.lang); } catch (_) { /* ok */ }
    render();
  }));
  $("themeBtn").addEventListener("click", () => {
    const next = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", next);
    try { localStorage.setItem("agz-theme", next); } catch (_) { /* ok */ }
  });
  render();
  T.loadCrops().then(askForm).catch((e) => T.fail(e));
})();
