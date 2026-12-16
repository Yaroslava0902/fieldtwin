/* Вкладка «Параметри»: усі параметри сезону HydroBrain (71) — ґрунт, рельєф, рослина, полив, мікроклімат, датчик,
   невизначеності. Кожне значення можна задати вручну або повернути автоматичне (API / довідник / за замовчуванням).
   Поряд показано, звідки взято значення. Зберігаються лише змінені поля; сервер перераховує сезон із журналу. */
"use strict";
(function () {
  const { $, el, t, api, state } = T;

  T.L({
    "pr.title": ["Усі параметри сезону", "All season parameters"],
    "pr.about": ["Кожен параметр або ваш, або визначений за координатами ділянки (з карти: SoilGrids, рельєф, геологія), або розрахований (з ґрунту, культури, датчика). Де джерела немає, стоїть «уточніть»: модель поки бере типове значення, а ви можете вписати своє.",
      "Each parameter is either yours, found from the plot coordinates (from the map: SoilGrids, terrain, geology), or calculated (from the soil, crop, sensor). Where there is no source it says “please specify”: the model uses a typical value for now and you can enter your own."],
    "pr.search": ["Пошук параметра", "Find a parameter"], "pr.only_user": ["лише задані вручну", "only set by me"],
    "pr.save": ["Зберегти зміни", "Save changes"], "pr.discard": ["Скасувати зміни", "Discard changes"],
    "pr.dirty": ["Змінено полів: {n}", "Fields changed: {n}"], "pr.clean": ["Змін немає", "No changes"],
    "pr.saved": ["Параметри збережено, сезон перераховано.", "Parameters saved, the season is recomputed."], "busy.params": ["Зберігаю параметри і перераховую сезон…", "Saving parameters and recomputing the season…"],
    "pr.reset": ["авто", "auto"], "pr.reset_title": ["Повернути автоматичне значення", "Return to the automatic value"],
    "pr.locked.plot": ["Координати ділянки — спільні для всіх її сезонів (кнопка «+ Ділянка» або вкладка «Карта»).", "Plot coordinates are shared by all its seasons (“+ Plot” button or the Map tab)."],
    "pr.locked.journal": ["Добрива записуються в журнал (вкладка «Журнал», запис «Добрива»).", "Fertiliser is recorded in the journal (Journal tab, “Fertiliser” entry)."],
    "pr.warnings": ["Зауваження моделі", "Model notes"], "pr.empty_auto": ["порожньо = автоматично", "empty = automatic"],
    "pr.list_hours": ["через кому, напр. 5, 6, 20", "comma-separated, e.g. 5, 6, 20"], "pr.list_calib": ["a, b", "a, b"],
    "pr.yes": ["так", "yes"], "pr.no": ["ні", "no"], "pr.unset": ["— авто —", "— auto —"],
    "pr.hyd": ["Ґрунтова вода (із поточних параметрів)", "Soil water (from the current parameters)"],
    "pr.range": ["«{name}»: значення поза межами {min} … {max}.", "“{name}”: value outside {min} … {max}."],
    "pr.nan": ["«{name}»: потрібне число.", "“{name}”: a number is needed."],
    "msg.param_locked": ["Параметр «{key}» тут не змінюється.", "Parameter “{key}” cannot be changed here."],
    "msg.param_required": ["Параметр «{key}» обов'язковий — його можна змінити, але не прибрати.", "Parameter “{key}” is required — you can change it but not remove it."],
    "src.p.user": ["ви", "you"], "src.p.map": ["з карти", "from the map"], "src.p.calc": ["розраховано", "calculated"], "src.p.ask": ["уточніть", "please specify"],
    "src.p.optional": ["необов'язково", "optional"], "src.p.model": ["налаштування моделі", "model setting"],
    "pr.mode.beginner": ["Режим: Новачок — показано основні параметри.", "Mode: Beginner — the main parameters are shown."],
    "pr.mode.expert": ["Режим: Експерт — усі параметри, разом із налаштуваннями моделі.", "Mode: Expert — all parameters, including model settings."],
    "pr.to_expert": ["Перейти в режим Експерт", "Switch to Expert"], "pr.to_beginner": ["Повернутися в режим Новачок", "Back to Beginner"],
    "pr.ask_n": ["Уточніть {n} параметр(ів): модель поки бере типові значення.", "Please specify {n} parameter(s): the model uses typical values for now."],
    "pr.ask_hint": ["значення, яке модель бере зараз", "value the model uses now"],
    "pg.0": ["Геологія та локація", "Geology & location"], "pg.1": ["Ґрунт", "Soil"], "pg.2": ["Клімат і прогноз", "Climate & forecast"],
    "pg.3": ["Рослина", "Plant"], "pg.4": ["Полив, техніка, добрива", "Irrigation, equipment, fertiliser"], "pg.5": ["Поле і мікроклімат", "Field & microclimate"],
    "pg.6": ["Час і горизонт", "Time & horizon"], "pg.7": ["Невизначеності", "Uncertainties"], "pg.8": ["Датчики", "Sensors"],
  });

  /* Англійські назви параметрів (українські приходять із каталогу HydroBrain). */
  const EN = {
    lat: "Field latitude", lon: "Field longitude", alt: "Elevation above sea level", geo: "Parent rock type", drainage_class: "Drainage class",
    ds_max: "Max soil depth to bedrock", soil_type_ua: "Soil type (Ukrainian reference)", sand: "Sand content", clay: "Clay content",
    om: "Organic matter (humus)", bd: "Bulk density", structure: "Structure (aggregation)", ds: "Effective soil depth",
    theta_fc: "Field capacity θFC", theta_wp: "Wilting point θWP", ksat_mm_h: "Saturated conductivity Ksat", ece_soil: "Soil salinity ECe (baseline)",
    ph: "Soil pH", gw_depth: "Groundwater depth", hydrophobicity: "Soil water repellency", cn_lambda: "Initial-abstraction ratio in the CN method (Ia = λ·S)",
    surface_storage_mm: "Surface storage between irrigation cycles", application_rate_mm_h: "Sprinkler application rate", hsg: "Hydrologic soil group",
    albedo: "Surface albedo", co2_ppm: "CO₂ concentration (stomatal resistance correction)", weather_model: "Open-Meteo forecast model",
    use_ensemble: "Use the ensemble for rain uncertainty", pstress_calibration: "Calibrate the stress probability", forecast_core: "Core for the natural moisture change forecast",
    crop: "Crop", sowing_date: "Sowing / regrowth date", dev_mode: "Stage counting method", kc_mid_override: "Custom mid-season Kcb",
    zr_max_override: "Max rooting depth", lai_measured: "Leaf area index (measured)", plant_health: "Plant condition", plant_density: "Plant density",
    plant_density_opt: "Recommended density", gs: "Stomatal conductance (measured)", gs_ref: "Reference stomatal conductance",
    irrigation_method: "Irrigation method", ei_mult: "System efficiency factor", water_temp: "Irrigation water temperature", ec_iw: "Water quality: ECiw",
    fertilizers: "Fertiliser applications", allow_leaching: "Add a salt-leaching fraction", prev_crop: "Previous crop (rotation history)",
    automation: "Irrigation automation", mulch_type: "Mulch", mulch_cover: "Fraction of surface under mulch", area_m2: "Field / plot area",
    flow_rate_m3_h: "Irrigation system flow", max_single_mm: "Max single application", preferred_hours: "Allowed irrigation hours (local time)",
    stones: "Stoniness (volume fraction)", shade: "Shading of direct sun", vent: "Ventilation / wind shelter", slope_deg: "Slope", aspect_deg: "Slope aspect (azimuth)",
    horizon_h: "Planning horizon", tz_offset_h: "Local time offset from UTC", sigma_sens: "Random error of the moisture sensor",
    sigma_spat: "Spatial variability of the field", sigma_meas: "Error of input weather data (relative)", sigma_geo: "Uncertainty of total available water TAW (relative)",
    mc_samples: "Number of Monte-Carlo scenarios", sensor_depth_cm: "Sensor installation depth", sensor_calibrated: "Sensor calibrated for this soil (gravimetric)",
    sensor_calib: "Sensor calibration θ = a + b·reading ([a, b])", sensor_offset: "Known sensor calibration offset",
  };
  const UNIT_EN = { "м": "m", "мм": "mm", "мм/год": "mm/h", "год": "h", "см": "cm", "м²": "m²", "м³/год": "m³/h", "г/см³": "g/cm³", "дСм/м": "dS/m",
    "росл./м²": "plants/m²", "ммоль/м²/с": "mmol/m²/s" };
  const en = () => T.lang() === "en";
  const pname = (p) => (en() && EN[p.key]) || p.name_uk;
  const punit = (u) => (en() && UNIT_EN[u]) || u;
  const optLabel = (p, k, v) => (en() ? String(k).replace(/_/g, " ") : v);

  const REQUIRED = ["crop", "sowing_date"];
  const S = { data: null, dirty: {}, reset: new Set(), filter: "", onlyUser: false };

  function build(main) {
    main.append(el("section", { class: "full" }, el("h2", {}, t("pr.title")), el("p", {}, t("pr.about")),
      el("div", { class: "pr-tools" },
        el("input", { id: "prSearch", type: "search", placeholder: t("pr.search"), oninput: (e) => { S.filter = e.target.value.trim().toLowerCase(); render(); } }),
        el("label", { class: "pr-check" }, el("input", { type: "checkbox", id: "prOnly", onchange: (e) => { S.onlyUser = e.target.checked; render(); } }), t("pr.only_user")),
        el("span", { class: "pr-legend" }, ["user", "map", "calc", "ask", "optional", "model"].map((s) => el("span", { class: "pr-src " + s }, t("src.p." + s))))),
      el("div", { id: "prMode", class: "pr-mode" }), el("div", { id: "prWarn" }), el("div", { id: "prGroups" }),
      el("div", { class: "pr-bar" }, el("span", { id: "prDirty", class: "hint" }),
        el("button", { id: "prDiscard", onclick: () => { S.dirty = {}; S.reset.clear(); render(); } }, t("pr.discard")),
        el("button", { class: "primary", id: "prSave", onclick: save }, t("pr.save")))));
  }

  async function show() {
    S.data = await api(`/seasons/${state.fid}/params`);
    S.dirty = {}; S.reset.clear();
    render();
  }

  /* значення поля → текст для input і назад */
  function toText(p, v) {
    if (v == null) return "";
    if (p.kind === "list") return Array.isArray(v) ? v.join(", ") : "";
    return String(v);
  }
  function parse(p, raw) {
    if (p.kind === "bool") return raw === "true";
    if (p.kind === "list") return raw.split(/[;,\s]+/).filter(Boolean).map((x) => (p.key === "preferred_hours" ? parseInt(x, 10) : Number(x.replace(",", "."))));
    if (p.kind === "float" || p.kind === "int") return Number(String(raw).replace(",", "."));
    return raw;
  }

  /* поле вводу параметра за його описом зі схеми (і для вкладки, і для форми нового сезону) */
  function input(p, id, cur, onchange, disabled) {
    if (p.key === "crop") return el("select", { id, onchange, disabled }, T.cropOptions(cur));
    if (p.key === "plant_health") {  // шкала 1–5 словами замість числа 0…1
      const lv = cur == null ? "" : String(T.HEALTH[T.healthLevel(Number(cur))]);
      return el("select", { id, onchange, disabled }, el("option", { value: "", selected: lv === "" }, t("pr.unset")),
        [5, 4, 3, 2, 1].map((l) => el("option", { value: String(T.HEALTH[l]), selected: lv === String(T.HEALTH[l]) }, T.healthLabel(l))));
    }
    if (p.kind === "select" || p.kind === "bool") {
      const opts = p.kind === "bool" ? [["true", t("pr.yes")], ["false", t("pr.no")]] : Object.entries(p.options).map(([k, v]) => [k, optLabel(p, k, v)]);
      if (!REQUIRED.includes(p.key)) opts.unshift(["", t("pr.unset")]);
      return el("select", { id, onchange, disabled }, opts.map(([k, v]) => el("option", { value: k, selected: cur == null ? k === "" : String(cur) === String(k) }, v)));
    }
    const attrs = { id, onchange, disabled, value: toText(p, cur), placeholder: t("pr.empty_auto") };
    if (p.kind === "date") return el("input", { ...attrs, type: "date" });
    if (p.kind === "list") return el("input", { ...attrs, type: "text", placeholder: p.key === "sensor_calib" ? t("pr.list_calib") : t("pr.list_hours") });
    if (p.kind === "text") return el("input", { ...attrs, type: "text" });
    return el("input", { ...attrs, type: "number", step: p.kind === "int" ? "1" : "any", min: p.min, max: p.max, inputmode: "decimal" });
  }

  function control(p) {
    const id = "pp_" + p.key, cur = p.key in S.dirty ? S.dirty[p.key] : p.value;
    const onchange = (e) => {
      const raw = e.target.value;
      S.reset.delete(p.key);
      if (raw === "") { if (p.user) S.reset.add(p.key); delete S.dirty[p.key]; }
      else S.dirty[p.key] = parse(p, raw);
      updateBar(); e.target.closest(".pr-row").classList.toggle("changed", p.key in S.dirty || S.reset.has(p.key));
    };
    return input(p, id, cur, onchange, !!p.locked);
  }

  /* Форма параметрів для нового сезону — як у HydroBrain: «Новачок» — основні поля, «Експерт» — усі групи.
     Порожнє поле = автоматично (з карти, розрахунку або типового значення з позначкою «уточніть»). */
  T.paramForm = function (schema, mode, skip) {
    const vals = {}, groups = {};
    const shown = schema.params.filter((p) => !p.locked && !skip.includes(p.key) && (mode === "expert" || (p.beginner && p.category !== "model")));
    for (const p of shown) (groups[p.category === "model" ? "model" : p.group] = groups[p.category === "model" ? "model" : p.group] || []).push(p);
    const field = (p) => el("div", { class: "pf-field" }, el("label", { for: "nf_" + p.key }, pname(p), p.unit ? el("small", {}, ", " + punit(p.unit)) : null),
      input(p, "nf_" + p.key, null, (e) => { const raw = e.target.value; if (raw === "") delete vals[p.key]; else vals[p.key] = parse(p, raw); }, false));
    const keys = Object.keys(groups).sort((a, b) => (a === "model") - (b === "model") || a - b);
    const node = mode === "expert"
      ? el("div", {}, keys.map((g, i) => el("details", { class: "pr-group", open: i < 2 }, el("summary", {}, g === "model" ? t("src.p.model") : t("pg." + g), el("small", {}, String(groups[g].length))),
        el("div", { class: "pf-grid" }, groups[g].map(field)))))
      : el("div", { class: "pf-grid" }, shown.map(field));
    return { node, values: () => ({ ...vals }) };
  };
  T.paramName = pname;

  function row(p) {
    const changed = p.key in S.dirty || S.reset.has(p.key);
    const src = p.key in S.dirty ? "user" : S.reset.has(p.key) ? "calc" : p.category;
    const help = [p.symbol, en() ? null : p.effect_uk, p.note && !en() ? p.note : null].filter(Boolean).join(" · ");
    return el("div", { class: "pr-row" + (changed ? " changed" : "") + (p.locked ? " locked" : "") + (src === "ask" && !changed ? " ask" : "") },
      el("label", { for: "pp_" + p.key }, el("b", {}, pname(p)), p.unit ? el("small", {}, ", " + punit(p.unit)) : null,
        help ? el("span", { class: "pr-help" }, help) : null,
        p.locked ? el("span", { class: "pr-help" }, t("pr.locked." + p.locked)) : null),
      el("div", { class: "pr-ctl" }, control(p),
        el("span", { class: "pr-src " + src, title: p.note || null }, t("src.p." + src)),
        p.user && !p.locked && !S.reset.has(p.key) && !REQUIRED.includes(p.key)
          ? el("button", { class: "link", title: t("pr.reset_title"), onclick: () => { delete S.dirty[p.key]; S.reset.add(p.key); render(); } }, t("pr.reset")) : el("span")));
  }

  function render() {
    if (!S.data) return;
    const f = S.filter;
    const expert = S.data.mode === "expert";
    const visible = (p) => expert || (p.beginner && p.category !== "model");
    const match = (p) => visible(p) && (!f || [p.key, p.name_uk, EN[p.key] || "", p.symbol].some((s) => String(s).toLowerCase().includes(f))) && (!S.onlyUser || p.user || p.key in S.dirty);
    const nAsk = S.data.params.filter((p) => visible(p) && p.category === "ask").length;
    T.fill($("prMode"), el("span", {}, t("pr.mode." + (expert ? "expert" : "beginner"))),
      el("button", { onclick: () => switchMode(expert ? "beginner" : "expert") }, t(expert ? "pr.to_beginner" : "pr.to_expert")),
      nAsk ? el("span", { class: "pr-src ask" }, t("pr.ask_n", { n: String(nAsk) })) : null);
    const groups = {};
    for (const p of S.data.params) if (match(p)) (groups[p.group] = groups[p.group] || []).push(p);
    const open = new Set([...document.querySelectorAll("#prGroups details[open]")].map((d) => d.dataset.g));
    T.fill($("prGroups"), Object.keys(groups).sort((a, b) => a - b).map((g) => {
      const items = groups[g], nUser = items.filter((p) => p.user).length;
      return el("details", { class: "pr-group", "data-g": g, open: f || S.onlyUser || open.has(g) || (!open.size && g === "1") },
        el("summary", {}, t("pg." + g), el("small", {}, `${items.length}` + (nUser ? ` · ${t("src.p.user")}: ${nUser}` : ""))),
        el("div", { class: "pr-list" }, items.map(row)));
    }));
    const w = S.data.warnings || [];
    T.fill($("prWarn"), w.length ? el("details", { class: "more" }, el("summary", {}, `${t("pr.warnings")} (${w.length})`), el("ul", { class: "warn-list" }, w.map((x) => el("li", {}, x)))) : null);
    updateBar();
  }

  function updateBar() {
    const n = Object.keys(S.dirty).length + S.reset.size;
    $("prDirty").textContent = n ? t("pr.dirty", { n: String(n) }) : t("pr.clean");
    $("prSave").disabled = !n; $("prDiscard").disabled = !n;
  }

  function check() {
    for (const p of S.data.params) {
      if (!(p.key in S.dirty) || !["float", "int"].includes(p.kind)) continue;
      const v = S.dirty[p.key], name = pname(p);
      if (!Number.isFinite(v) || (p.kind === "int" && !Number.isInteger(v))) return t("pr.nan", { name });
      if ((p.min != null && v < p.min) || (p.max != null && v > p.max)) return t("pr.range", { name, min: String(p.min ?? "−∞"), max: String(p.max ?? "∞") });
    }
    return null;
  }

  async function switchMode(mode) {
    try {
      S.data = await T.busy("busy.params", () => api(`/seasons/${state.fid}/params`, { method: "PATCH", body: { mode } }));
      for (const [n, tab] of Object.entries(T.tabs)) if (n !== "params") tab.built = false;
      render();
    } catch (e) { T.fail(e); }
  }

  async function save() {
    const bad = check();
    if (bad) return T.say(bad);
    const body = { values: S.dirty, reset: [...S.reset] };
    try {
      S.data = await T.busy("busy.params", () => api(`/seasons/${state.fid}/params`, { method: "PATCH", body }));
      S.dirty = {}; S.reset.clear(); render();
      T.invalidate(); state.advice = null;
      for (const [n, tab] of Object.entries(T.tabs)) if (n !== "params") tab.built = false;
      if (T.reloadTree) await T.reloadTree(state.fid);      // культура чи рік сезону могли змінитися
      T.say(t("pr.saved"), true);
    } catch (e) { T.fail(e); }
  }

  T.tab("params", { layout: "one", build, show });
})();
