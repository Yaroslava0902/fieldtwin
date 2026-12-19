/* «Мікроклімат» — двійник теплиці: ліворуч конструкція й керування, праворуч — що від цього стає всередині.
   Розрахунок — на сервері (twin/engine/greenhouse.py), форма перераховує його одразу; «Зберегти» передає
   налаштування в сезон, і полив та ріст рахуються вже за цим кліматом. */
"use strict";
(function () {
  const { $, el, t, api, post, state, fmt } = T;
  const S = { plot: null, saved: null, cfg: null, base: null, view: "week", start: null, timer: null, seq: 0 };
  T.L({
    "gh.set": ["Ваша теплиця", "Your greenhouse"], "gh.g.size": ["Розміри", "Size"], "gh.g.cover": ["Покриття й тінь", "Cover and shade"], "gh.g.vent": ["Провітрювання", "Ventilation"],
    "gh.g.heat": ["Обігрів", "Heating"], "gh.g.fog": ["Зволоження туманом", "Fogging"],
    "gh.length_m": ["Довжина, м", "Length, m"], "gh.width_m": ["Ширина, м", "Width, m"], "gh.gutter_m": ["Висота стін, м", "Wall height, m"], "gh.ridge_m": ["Висота по гребеню, м", "Ridge height, m"],
    "gh.cover": ["Чим укрита", "Cover"], "gh.c.film1": ["плівка, один шар", "film, single"], "gh.c.film2": ["плівка, два шари", "film, double"], "gh.c.poly": ["полікарбонат / подвійний акрил", "polycarbonate / double acrylic"],
    "gh.c.glass1": ["скло, одинарне", "glass, single"], "gh.c.glass2": ["скло, подвійне", "glass, double"],
    "gh.shade_pct": ["Притінення або побілка, %", "Shade or whitening, %"], "gh.auto_vent": ["Кватирки відчиняються, коли жарко або волого", "Vents open when hot or humid"],
    "gh.vent_pct": ["Площа кватирок, % підлоги", "Vent area, % of floor"], "gh.vent_c": ["Провітрювати вище, °C", "Ventilate above, °C"], "gh.rh_max": ["або вологості вище, %", "or humidity above, %"], "gh.leak_ach": ["Щілини, обмінів повітря/год", "Leakage, air changes/h"],
    "gh.heating": ["Є обігрів", "Heated"], "gh.heat_night_c": ["Уночі не нижче, °C", "Night minimum, °C"], "gh.heat_day_c": ["Удень не нижче, °C", "Day minimum, °C"], "gh.heat_w_m2": ["Потужність, Вт/м²", "Power, W/m²"],
    "gh.screen": ["Нічний енергоекран", "Night energy screen"], "gh.fog": ["Є туманоутворення", "Fogging installed"], "gh.fog_g_m2_h": ["Подача, г/м² за годину", "Output, g/m² per hour"],
    "gh.save": ["Зберегти й перерахувати сезон", "Save and recompute the season"], "gh.saved": ["Збережено. Полив і ріст тепер рахуються за цим мікрокліматом.", "Saved. Irrigation and growth now use this microclimate."],
    "gh.unsaved": ["Зміни показано праворуч, але ще не збережено.", "Changes are shown on the right but not saved yet."],
    "gh.first": ["Це типова теплиця за площею вашої ділянки. Вкажіть свої розміри й покриття.", "This is a typical greenhouse for your plot area. Enter your own size and cover."],
    "gh.geo": ["Підлога {f} м² · повітря {v} м³ · покриття {c} м²", "Floor {f} m² · air {v} m³ · cover {c} m²"],
    "gh.v.week": ["Тиждень", "Week"], "gh.v.year": ["Рік", "Year"], "gh.from": ["Починаючи з", "Starting from"],
    "gh.inside": ["Що всередині", "Inside"], "gh.advice": ["Що змінити насамперед", "What to change first"], "gh.k.day": ["удень", "by day"], "gh.k.night": ["уночі", "at night"], "gh.k.range": ["від найхолоднішої до найтеплішої години", "from the coldest to the warmest hour"],
    "gh.k.rh": ["вологість повітря", "air humidity"], "gh.k.vpd": ["дефіцит тиску пари вдень, кПа", "daytime vapour pressure deficit, kPa"], "gh.k.water": ["води рослинам за добу", "water for plants per day"], "gh.k.heat": ["тепла за період", "heat over the period"],
    "gh.k.light": ["світла, моль/м² за добу", "light, mol/m² per day"], "gh.was": ["було {v}", "was {v}"],
    "gh.ch.t": ["Температура, °C", "Temperature, °C"], "gh.ch.in": ["усередині", "inside"], "gh.ch.out": ["надворі", "outside"], "gh.ch.band": ["комфорт 17–27 °C", "comfort 17–27 °C"],
    "gh.ch.rh": ["Вологість і провітрювання, %", "Humidity and ventilation, %"], "gh.ch.rhin": ["вологість усередині", "humidity inside"], "gh.ch.vent": ["кватирки відчинено", "vents open"], "gh.ch.heat": ["Обігрів, Вт/м²", "Heating, W/m²"],
    "gh.ch.heatd": ["Тепло, кВт·год/м² за добу", "Heat, kWh/m² per day"], "gh.ch.min": ["нічний мінімум", "night minimum"], "gh.ch.max": ["денний максимум", "daytime maximum"],
    "gh.a.frost": ["Усередині було до {t} °C: теплолюбна культура загине. Потрібен обігрів або пізніша висадка.", "It drops to {t} °C inside: a warm-season crop would die. Heat or plant later."],
    "gh.a.cold": ["{pct}% часу холодніше за {limit} °C. Теплолюбні рослини майже не ростуть: додайте тепла, другий шар плівки або висадіть пізніше.", "Below {limit} °C for {pct}% of the time. Warm-season plants barely grow: add heat, a second film layer or plant later."],
    "gh.a.heater_small": ["Обігрівача {have} кВт не вистачить: за {t} °C надворі треба близько {need} кВт.", "A {have} kW heater is not enough: at {t} °C outside about {need} kW is needed."],
    "gh.a.extreme": ["До {t} °C усередині. Вище 35 °C рослини пошкоджуються: більше кватирок, притінення, туман.", "Up to {t} °C inside. Above 35 °C plants are damaged: more vents, shade, fog."],
    "gh.a.hot": ["{pct}% часу спекотніше за 30 °C. Допоможуть притінення 20–40% або більші кватирки.", "Above 30 °C for {pct}% of the time. Shade of 20–40% or larger vents would help."],
    "gh.a.vent_small": ["Кватирок {have}% від підлоги. ФАО радить 15–30%.", "Vents are {have}% of the floor. FAO recommends 15–30%."], "gh.a.vent_large": ["Кватирок понад 30% уже майже не дають користі.", "Vents above 30% bring almost no extra benefit."],
    "gh.a.humid": ["{pct}% часу вологість вища за 95%: ризик сірої гнилі. Провітрюйте зранку, поливайте під корінь.", "Humidity is above 95% for {pct}% of the time: grey mould risk. Ventilate in the morning, water at the roots."],
    "gh.a.dry": ["Удень {pct}% часу сухіше за 60%. Додайте туман або притінення.", "Below 60% humidity for {pct}% of the time by day. Add fog or shade."],
    "gh.a.dark": ["Світла {have} МДж/м² за добу надворі, а плодовим овочам треба щонайменше {need}. Без досвічування врожаю не буде.", "Light is {have} MJ/m² per day outside; fruiting vegetables need at least {need}. Without lamps there will be no yield."],
    "gh.a.screen": ["Нічний екран зменшив би втрати тепла крізь покриття приблизно на {save}%.", "A night screen would cut heat loss through the cover by about {save}%."], "gh.a.none": ["Клімат у межах рекомендацій. Змін не потрібно.", "The climate is within recommendations. No changes needed."],
    "gh.method": ["Як це рахується і чого модель не знає", "How it is computed and what the model does not know"],
    "gh.method.p": [["Щогодини зводяться три баланси: тепла, водяної пари й тепла ґрунту. Сонце гріє й випаровує воду з листя; тепло йде крізь покриття та з повітрям.",
      "Втрати тепла: Hg = U·A·(Ti − To), U для покриттів узято з таблиці ФАО (Plant Production and Protection Paper 217, розд. 4). Межі температури, вологості й площі кватирок — звідти ж і з Paper 230.",
      "Потреба у воді: FAO-56 Пенман–Монтейт зі сталим аеродинамічним опором 295 с/м, визначеним для плівкових теплиць, помножена на Kc культури.",
      "Пропускання світла, теплоємність ґрунту й частка сонця, що йде в ґрунт, — типові оцінки. Модель не калібрована на вашій теплиці: повісьте всередині термометр-гігрометр і порівняйте. Урожай у теплиці вона не прогнозує точно."].join("\n"),
      ["Every hour three balances are solved: heat, water vapour and soil heat. The sun heats the air and evaporates water from leaves; heat leaves through the cover and with the air.",
      "Heat loss: Hg = U·A·(Ti − To), with U for covers from the FAO table (Plant Production and Protection Paper 217, ch. 4). Temperature, humidity and vent limits come from the same paper and Paper 230.",
      "Water demand: FAO-56 Penman–Monteith with a fixed aerodynamic resistance of 295 s/m determined for plastic greenhouses, times the crop Kc.",
      "Light transmission, soil heat capacity and the share of sunlight reaching the soil are typical estimates. The model is not calibrated on your greenhouse: hang a thermo-hygrometer inside and compare. It does not predict greenhouse yield accurately."].join("\n")],
    "busy.gh": ["Рахую мікроклімат…", "Computing the microclimate…"],
    "msg.gh_ridge": ["Гребінь не може бути нижчим за стіни.", "The ridge cannot be lower than the walls."], "msg.gh_setpoints": ["Температура обігріву має бути щонайменше на 1 °C нижчою за температуру провітрювання, інакше вони працюватимуть одне проти одного.", "Heating must be at least 1 °C below the ventilation temperature, otherwise they fight each other."],
    "msg.gh_not_greenhouse": ["Ця ділянка не теплиця.", "This plot is not a greenhouse."], "msg.gh_cover_unknown": ["Невідоме покриття.", "Unknown cover."],
  });
  const LAYOUT = [["size", ["length_m", "width_m", "gutter_m", "ridge_m"]], ["cover", ["cover", "shade_pct"]], ["vent", ["auto_vent", "vent_pct", "vent_c", "rh_max", "leak_ach"]],
    ["heat", ["heating", "heat_night_c", "heat_day_c", "heat_w_m2", "screen"]], ["fog", ["fog", "fog_g_m2_h"]]];
  const NEEDS = { vent_pct: "auto_vent", vent_c: "auto_vent", rh_max: "auto_vent", heat_night_c: "heating", heat_day_c: "heating", heat_w_m2: "heating", screen: "heating", fog_g_m2_h: "fog" };
  const STEP = { length_m: 0.5, width_m: 0.5, gutter_m: 0.1, ridge_m: 0.1, shade_pct: 5, vent_pct: 1, vent_c: 1, rh_max: 1, leak_ach: 0.1, heat_night_c: 1, heat_day_c: 1, heat_w_m2: 10, fog_g_m2_h: 50 };
  const CHECKS = ["auto_vent", "heating", "screen", "fog"];

  const iso = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10);

  function build(main) {
    main.className = "tab gh";
    main.append(el("section", { class: "gh-form" }, el("h2", {}, t("gh.set")), el("p", { class: "hint", id: "ghNote" }), el("form", { id: "ghForm", onsubmit: (e) => { e.preventDefault(); save(); } })),
      el("div", { class: "stack" },
        el("section", {}, el("div", { class: "gh-top" }, el("h2", {}, t("gh.inside")),
          el("div", { class: "gh-when" }, el("div", { class: "seg seg-sm", id: "ghView" }, ["week", "year"].map((v) => el("button", { type: "button", "data-v": v, onclick: () => { S.view = v; run(); } }, t("gh.v." + v)))),
            el("div", { id: "ghFromBox" }, T.field("ghFrom", t("gh.from"), el("input", { id: "ghFrom", type: "date", onchange: (e) => { S.start = e.target.value; run(); } }))))),
          el("p", { class: "source", id: "ghSrc", hidden: true }), el("div", { class: "kpis", id: "ghKpi", "aria-live": "polite" }),
          el("h3", {}, t("gh.ch.t")), el("div", { class: "chart-box tall" }, el("canvas", { id: "ghT", role: "img", "aria-label": t("gh.ch.t") })),
          el("h3", { id: "ghRhTitle" }, t("gh.ch.rh")), el("div", { class: "chart-box" }, el("canvas", { id: "ghRh", role: "img", "aria-label": t("gh.ch.rh") }))),
        el("section", {}, el("h2", {}, t("gh.advice")), el("ul", { class: "ov-alerts", id: "ghAdvice" })),
        el("section", {}, el("details", {}, el("summary", {}, t("gh.method")), t("gh.method.p").split("\n").map((p) => el("p", {}, p))))));
  }

  function form() {
    T.fill($("ghForm"), LAYOUT.map(([g, keys]) => el("fieldset", {}, el("legend", {}, t("gh.g." + g)), el("div", { class: "gh-grid" }, keys.map((k) => {
      if (k === "cover") return T.field("gh_cover", t("gh.cover"), el("select", { id: "gh_cover", onchange: edit }, Object.keys(S.covers).map((c) => el("option", { value: c, selected: c === S.cfg.cover }, `${t("gh.c." + c)} · U ${fmt(S.covers[c].u, 1)}`))));
      if (CHECKS.includes(k)) { const i = el("input", { type: "checkbox", id: "gh_" + k, onchange: edit }); i.checked = S.cfg[k]; return el("label", { class: "gh-check", "data-k": k }, i, t("gh." + k)); }
      const n = T.field("gh_" + k, t("gh." + k), el("input", { id: "gh_" + k, type: "number", min: S.limits[k][0], max: S.limits[k][1], step: "any", "data-step": STEP[k], value: S.cfg[k], inputmode: "decimal", oninput: edit })); n.dataset.k = k; return n;
    })))), el("p", { class: "hint", id: "ghGeo" }), el("button", { class: "primary", id: "ghSave", type: "submit" }, t("gh.save")));
    toggles();
  }
  function toggles() { document.querySelectorAll("#ghForm [data-k]").forEach((n) => { const need = NEEDS[n.dataset.k]; if (need) n.hidden = !$("gh_" + need).checked; }); }
  function read() {
    const c = { cover: $("gh_cover").value };
    for (const k of CHECKS) c[k] = $("gh_" + k).checked;
    for (const k of Object.keys(S.limits)) { const i = $("gh_" + k); c[k] = i.value === "" ? null : +i.value; }
    return c;
  }
  function edit() {
    toggles(); S.cfg = read(); note(); clearTimeout(S.timer);
    const bad = [...document.querySelectorAll("#ghForm input[type=number]")].find((i) => i.value === "" || !i.checkValidity());
    if (!bad) S.timer = setTimeout(run, 450);
  }
  function note() { const same = JSON.stringify(Object.entries(S.cfg).sort()) === JSON.stringify(Object.entries(S.saved).sort()); $("ghNote").textContent = !same ? t("gh.unsaved") : S.isSaved ? "" : t("gh.first"); }

  async function save() {
    clearTimeout(S.timer); S.cfg = read();
    try {
      const r = await T.busy("busy.gh", () => api(`/plots/${S.plot}/greenhouse`, { method: "PUT", body: S.cfg }));
      take(r); S.base = null; T.invalidate(); state.advice = null;
      for (const [n, tab] of Object.entries(T.tabs)) if (n !== "climate") tab.built = false;
      await T.reloadTree(state.fid || "plot:" + S.plot); form(); note(); await run(); T.say(t("gh.saved"), true);
    } catch (e) { T.fail(e); }
  }
  function take(r) { S.cfg = { ...r.config }; S.saved = { ...r.config }; S.covers = r.covers; S.limits = r.limits; S.isSaved = r.saved; }

  async function run() {
    const seq = ++S.seq, year = S.view === "year";
    document.querySelectorAll("#ghView button").forEach((b) => b.classList.toggle("on", b.dataset.v === S.view));
    $("ghFromBox").hidden = year;
    const body = { config: S.cfg, start: year ? `${new Date().getFullYear()}-01-01` : S.start, days: year ? 365 : 7, field_id: state.fid || null };
    try {
      const r = await T.busy("busy.gh", () => post(`/plots/${S.plot}/greenhouse/simulate`, body));
      if (seq !== S.seq) return;
      const key = body.start + body.days; if (!S.base || S.base.key !== key) S.base = { key, s: r.summary };
      S.last = r; render(r); if (S.err) { S.err = false; T.say(""); }
    } catch (e) { if (seq === S.seq) { S.err = true; T.fail(e); } }
  }

  function render(r) {
    const s = r.summary, b = S.base.s, g = r.geometry, c = T.css;
    $("ghGeo").textContent = t("gh.geo", { f: fmt(g.floor_m2, 0), v: fmt(g.volume_m3, 0), c: fmt(g.cover_m2, 0) });
    T.sourceBox($("ghSrc"), r.weather_source);
    const k = (v, old, label, d, u = "") => el("div", { class: "kpi" }, el("b", {}, (v == null ? "—" : fmt(v, d)) + u), el("span", {}, label), old != null && v != null && Math.abs(v - old) >= 0.6 * 10 ** -d ? el("small", {}, t("gh.was", { v: fmt(old, d) + u })) : null);
    T.fill($("ghKpi"), k(s.t_day, b.t_day, t("gh.k.day"), 0, " °C"), k(s.t_night, b.t_night, t("gh.k.night"), 0, " °C"), el("div", { class: "kpi" }, el("b", {}, `${fmt(s.t_min, 0)}…${fmt(s.t_max, 0)} °C`), el("span", {}, t("gh.k.range"))),
      k(s.rh_mean, b.rh_mean, t("gh.k.rh"), 0, "%"), k(s.vpd_day, b.vpd_day, t("gh.k.vpd"), 2), k(s.dli_mol, b.dli_mol, t("gh.k.light"), 0), k(s.water_l_day, b.water_l_day, t("gh.k.water"), 0, " " + t("unit.l")),
      r.config.heating ? k(s.heat_kwh, b.heat_kwh, t("gh.k.heat"), 0, " " + t("unit.kwh")) : null);
    T.fill($("ghAdvice"), r.advice.length ? r.advice.map((a) => el("li", { class: a.level }, t("gh.a." + a.code, Object.fromEntries(Object.entries(a).map(([x, v]) => [x, typeof v === "number" ? fmt(v, x === "pct" || x === "save" ? 0 : 1) : v]))))) : el("li", { class: "ok" }, t("gh.a.none")));
    const year = !r.hourly, D = r.daily, h = r.hourly;
    const labels = year ? D.map((x) => T.date(x.date)) : h.time.map((x) => new Date(x).toLocaleString(T.locale(), { weekday: "short", hour: "2-digit", minute: "2-digit" }));
    const n = labels.length, band = [{ label: "", data: Array(n).fill(17), borderWidth: 0, pointRadius: 0, fill: false }, { label: t("gh.ch.band"), data: Array(n).fill(27), borderWidth: 0, pointRadius: 0, backgroundColor: c("--leaf") + "22", fill: "-1" }];
    const line = (label, data, color, extra = {}) => ({ label, data, borderColor: color, backgroundColor: color, borderWidth: 2, pointRadius: 0, ...extra });
    const opts = (extra = {}) => ({ plugins: { legend: { position: "bottom", labels: { color: c("--text"), boxWidth: 14, filter: (i) => i.text } } }, scales: { x: { ticks: { maxTicksLimit: 8, maxRotation: 0 }, grid: { display: false } }, y: { ...extra } } });
    T.chart("ghT", { type: "line", data: { labels, datasets: [...band, ...(year ? [line(t("gh.ch.max"), D.map((x) => x.t_max), c("--warn"), { borderWidth: 1.4 }), line(t("gh.ch.min"), D.map((x) => x.t_min), c("--water"), { borderWidth: 1.4 }), line(t("gh.ch.out"), D.map((x) => x.t_out), c("--void"), { borderWidth: 1, borderDash: [4, 3] })]
      : [line(t("gh.ch.in"), h.t, c("--warn")), line(t("gh.ch.out"), h.t_out, c("--void"), { borderDash: [5, 4], borderWidth: 1.4 })])] }, options: opts() });
    const heat = r.config.heating;
    $("ghRhTitle").textContent = year && heat ? t("gh.ch.heatd") : t("gh.ch.rh");
    T.chart("ghRh", { type: "line", data: { labels, datasets: year ? (heat ? [line(t("gh.ch.heatd"), D.map((x) => x.heat_kwh_m2), c("--warn"), { fill: true, backgroundColor: c("--warn") + "33" })] : [line(t("gh.ch.rhin"), D.map((x) => x.rh), c("--water"))])
      : [line(t("gh.ch.rhin"), h.rh, c("--water")), line(t("gh.ch.vent"), h.vent, c("--leaf"), { stepped: true, borderWidth: 1.4, fill: true, backgroundColor: c("--leaf") + "22" }), ...(heat ? [line(t("gh.ch.heat"), h.heat, c("--gold"), { borderWidth: 1.4, yAxisID: "y2" })] : [])] },
      options: (() => { const o = opts(year && heat ? { min: 0 } : { min: 0, max: 100 }); if (!year && heat) o.scales.y2 = { position: "right", min: 0, grid: { display: false } }; return o; })() });
  }

  async function show() {
    if (S.plot !== state.plotId || !S.cfg) { S.plot = state.plotId; S.base = null; take(await api(`/plots/${S.plot}/greenhouse`)); }
    if (!S.start || S.fid !== state.fid) {
      S.fid = state.fid;
      const sim = state.fid ? await T.season() : null, today = iso(new Date());
      // завершений або майбутній сезон: тиждень із його середини, а не порожня зима
      S.start = sim && sim.status !== "running" ? sim.water.date[Math.floor(sim.water.date.length / 2)] : today;
    }
    $("ghFrom").value = S.start;
    form(); note(); await run();
  }
  T.climateReport = () => S.last;
  T.tab("climate", { build, show, needs: "plot" });
})();
