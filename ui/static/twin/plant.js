/* Вкладка «Рослина»: фази, покриття, біомаса й урожай, профіль ґрунту з коренями, калібрування рослини,
   параметри культури і власна культура. */
"use strict";
(function () {
  const { $, el, t, api, post, state, fmt } = T;
  let S = null;
  T.L({
    "p.title": ["Рослина за сезон", "The plant over the season"], "p.cal_on": ["Діє калібрування від {d}.", "Calibration from {d} is active."],
    "p.cal_off": ["Параметри типові (без калібрування).", "Default parameters (no calibration)."],
    "stage.pre": ["до сходів", "before emergence"], "stage.ini": ["початкова", "initial"], "stage.dev": ["розвиток", "development"],
    "stage.mid": ["середина", "mid-season"], "stage.late": ["пізня", "late"], "stage.post": ["після збирання", "after harvest"],
    "p.stage": ["фаза (DVS {d})", "stage (DVS {d})"], "p.cc": ["покриття листям", "leaf cover"], "p.lai": ["LAI, м²/м²", "LAI, m²/m²"], "p.bio": ["суха біомаса", "dry biomass"],
    "p.yield_fresh": ["урожай, сира маса (модель)", "yield, fresh mass (model)"], "p.yield_dry": ["урожай, суха маса", "yield, dry mass"],
    "p.perennial": ["урожаю немає (багаторічна)", "no yield (perennial)"], "p.ky": ["FAO-33 через Ky (референт {r} т/га)", "FAO-33 via Ky (reference {r} t/ha)"],
    "p.tratio": ["транспірація від можливої", "transpiration of potential"], "p.stress": ["водного стресу", "of water stress"], "p.heat": ["спеки в цвітіння", "of heat at flowering"],
    "p.pheno_hint": ["Риска — де рослина зараз за моделлю; трикутники — фази з журналу (наведіть, щоб порівняти).", "The bar marks the modelled stage now; triangles are stages from the journal (hover to compare)."],
    "p.cc_model": ["Покриття (модель)", "Cover (model)"], "p.cc_pot": ["Потенційне (без стресу)", "Potential (no stress)"], "p.cc_obs": ["Спостереження (NDVI / фото)", "Observations (NDVI / photo)"],
    "p.ks_exp": ["Стрес розтягнення листя (1 = нема)", "Leaf expansion stress (1 = none)"], "p.cc_axis": ["частка ґрунту під листям", "ground share under leaves"],
    "p.bio_line": ["Суха біомаса, т/га", "Dry biomass, t/ha"], "p.yield_line": ["Урожай (суха маса), т/га", "Yield (dry mass), t/ha"],
    "p.profile": ["Профіль ґрунту і рослина на обраний день", "Soil profile and plant on the chosen day"], "p.day": ["День сезону", "Season day"],
    "p.before": ["ще до сходів", "before emergence"], "p.top": ["верх {v}%", "top {v}%"], "p.bottom": ["низ {v}%", "bottom {v}%"], "p.roots": ["корені {v} м", "roots {v} m"],
    "p.line1": ["Доступна вода {aw}% · Ks {ks} · LAI {lai} · висота {h} см", "Available water {aw}% · Ks {ks} · LAI {lai} · height {h} cm"],
    "p.line2": ["опади {r} мм, полив {i} мм, ETo {e} мм за добу", "rain {r} mm, irrigation {i} mm, ETo {e} mm per day"],
    "p.cal": ["Калібрування рослини", "Plant calibration"], "p.cal_btn": ["Калібрувати за журналом", "Calibrate from the journal"],
    "p.cal_hint": ["Покрив/NDVI і фази з журналу підбирають швидкість розвитку й максимальне покриття; урожай — водопродуктивність. Перевірка — на відкладених точках.", "Cover/NDVI and stages from the journal fit development speed and maximum cover; yield fits water productivity. Checked on held-out points."],
    "p.cal_yes": ["Калібрування прийнято і діє.", "Calibration accepted and active."], "p.cal_no": ["Калібрування НЕ прийнято — лишаються типові параметри.", "Calibration NOT accepted — default parameters stay."],
    "p.cal_obs": ["Спостережень: покрив/NDVI {cc}, фази {ph}. Розвиток ×{s}, покриття ×{c}, водопродуктивність ×{w}.", "Observations: cover/NDVI {cc}, stages {ph}. Development ×{s}, cover ×{c}, water productivity ×{w}."],
    "p.cal_loo": ["Похибка на відкладених точках: {a} (типові) → {b} (калібровані).", "Held-out error: {a} (default) → {b} (calibrated)."],
    "msg.plant_cal_too_few": ["Замало спостережень (потрібно щонайменше {need}: NDVI, покрив або фази).", "Too few observations (at least {need} needed: NDVI, cover or stages)."],
    "msg.plant_cal_not_better": ["Калібрування не покращило перевірку на відкладених точках.", "Calibration did not improve the held-out check."],
    "msg.plant_cal_yield_scale": [(p) => "Водопродуктивність підібрано за урожаєм з журналу" + (p.clipped ? " (обмежено межами)." : "."), (p) => "Water productivity fitted to the journal yield" + (p.clipped ? " (clipped to limits)." : ".")],
    "p.versions": ["Версії калібрування", "Calibration versions"], "p.v_when": ["Коли", "When"], "p.v_vals": ["Розвиток × / покрив × / WP ×", "Development × / cover × / WP ×"],
    "p.v_active": ["Діє", "Active"], "p.v_rejected": [" (не прийнято)", " (rejected)"], "busy.pcal": ["Калібрую рослину…", "Calibrating the plant…"],
    "p.params": ["Параметри рослини", "Plant parameters"], "pp.cc0": ["Початкове покриття CC0", "Initial cover CC0"], "pp.ccx": ["Максимальне покриття CCx", "Maximum cover CCx"],
    "pp.wp": ["Водопродуктивність WP*, г/м² на мм Tr/ETo", "Water productivity WP*, g/m² per mm Tr/ETo"], "pp.hi0": ["Індекс урожаю HI0", "Harvest index HI0"],
    "pp.ref_yield_t_ha": ["Референтний урожай, т/га", "Reference yield, t/ha"], "pp.dry_fraction": ["Частка сухої речовини", "Dry matter fraction"], "pp.t_heat": ["Поріг спеки, °C", "Heat threshold, °C"],
    "psrc.aquacrop": ["AquaCrop (FAO), стандартні файли культур — орієнтовно", "AquaCrop (FAO) standard crop files — indicative"],
    "psrc.heuristic": ["евристика команди (немає в AquaCrop)", "team heuristic (not in AquaCrop)"], "psrc.agrozone": ["база FieldTwin", "FieldTwin database"],
    "psrc.orchard_typical": ["евристика: типовий урожай саду/виноградника в Україні", "heuristic: typical orchard/vineyard yield in Ukraine"],
    "psrc.fao56": ["HydroBrain databases.CROPS (FAO-56)", "HydroBrain databases.CROPS (FAO-56)"], "psrc.fao56_pome_group": ["FAO-56 табл. 11/12/17/22, група «яблуні, вишні, груші»", "FAO-56 tables 11/12/17/22, “apples, cherries, pears” group"],
    "psrc.template": ["шаблон: медіана вбудованих культур", "template: median of built-in crops"], "psrc.custom": ["ваші зміни поверх базової культури", "your changes on top of the base crop"],
    "p.src_line": ["Джерело CC0/CCx/WP*/HI0: {a}. Урожай і спека: {b}. NDVI → покриття: лінійно між 0.15 і 0.88 — евристика.", "Source of CC0/CCx/WP*/HI0: {a}. Yield and heat: {b}. NDVI → cover: linear between 0.15 and 0.88 — heuristic."],
    "p.crop": ["Культура для поливу", "Crop for irrigation"], "p.crop_src": ["Джерело: {s}", "Source: {s}"], "p.not_in_agz": [" У базі сівозмін цієї культури немає.", " This crop is not in the rotation database."],
    "p.c_param": ["Параметр", "Parameter"], "p.c_used": ["Для поливу", "For irrigation"], "p.c_agz": ["У сівозмінах", "In rotations"],
    "cp.kc_ini": ["Kc на старті", "Kc initial"], "cp.kc_mid": ["Kc у розпал", "Kc mid"], "cp.kc_end": ["Kc наприкінці", "Kc end"], "cp.p": ["Частка води до стресу", "Depletion fraction"], "cp.stages": ["Фази, діб", "Stages, days"],
    "p.diff_hint": ["Підсвічені значення різняться в двох базах. Для поливу діє колонка «Для поливу».", "Highlighted values differ between the two databases. Irrigation uses the “For irrigation” column."],
    "p.custom": ["Моя культура (на основі цієї)", "My crop (based on this one)"], "p.c_name": ["Назва", "Name"], "p.c_zr": ["Глибина коренів, м", "Root depth, m"],
    "p.custom_saved": ["Культуру збережено — її можна вибрати для нового сезону.", "Crop saved — you can pick it for a new season."],
  });

  function build(main) {
    main.append(
      el("div", { class: "stack" },
        el("section", {}, el("h2", {}, t("p.title")), el("p", { class: "source", id: "pSrc", hidden: true }), el("div", { class: "cards", id: "pCards" }), el("div", { id: "phenoBar" }),
          el("div", { id: "pFrost" }),
          el("div", { class: "chart-box" }, el("canvas", { id: "ccChart" })), el("div", { class: "chart-box" }, el("canvas", { id: "bioChart" }))),
        el("section", {}, el("h2", {}, t("p.cal")), el("p", { class: "hint" }, t("p.cal_hint")), el("button", { class: "primary", onclick: calibrate }, t("p.cal_btn")),
          el("div", { id: "pCalOut" }), el("div", { id: "pCalHist" }))),
      el("div", { class: "stack" },
        el("section", {}, el("h2", {}, t("p.profile")), T.field("daySlider", t("p.day"), el("input", { id: "daySlider", type: "range", min: 0, max: 0, value: 0, oninput: (e) => { e.target.dataset.touched = "1"; profile(+e.target.value); } })),
          el("p", { class: "hint", id: "dayLabel" }), el("div", { class: "profile-wrap" }, el("svg", { id: "profileSvg", viewBox: "0 0 360 380", role: "img", "aria-label": t("p.profile") }))),
        el("section", {}, el("h2", {}, t("p.params")), el("div", { id: "pParams" })),
        el("section", {}, el("h2", {}, t("p.crop")), el("div", { id: "cropInfo" }))));
  }

  async function show() {
    S = await T.season(); if (!S) return;
    const p = S.plant, sm = p.summary, c = T.css, d = S.water.date;
    T.sourceBox($("pSrc"), S.weather_source, p.calibration ? t("p.cal_on", { d: T.date(p.calibration.created_at) }) : t("p.cal_off"));
    T.fill($("pCards"), T.kpi(t("stage." + sm.stage), t("p.stage", { d: fmt(sm.dvs, 2) })), T.kpi(fmt(100 * sm.cc, 0) + "%", t("p.cc")), T.kpi(fmt(sm.lai, 1), t("p.lai")),
      T.kpi(`${fmt(sm.biomass_t_ha, 1)} ${t("unit.tha")}`, t("p.bio")),
      sm.perennial ? T.kpi("—", t("p.perennial")) : T.kpi(`${fmt(sm.yield_fresh_t_ha ?? sm.yield_dry_t_ha, 1)} ${t("unit.tha")}`, t(sm.yield_fresh_t_ha != null ? "p.yield_fresh" : "p.yield_dry")),
      sm.ky_yield_t_ha != null ? T.kpi(`${fmt(sm.ky_yield_t_ha, 1)} ${t("unit.tha")}`, t("p.ky", { r: sm.ref_yield_t_ha })) : null,
      T.kpi(fmt(100 * sm.t_ratio, 0) + "%", t("p.tratio")), T.kpi(`${sm.stress_days} ${t("unit.days")}`, t("p.stress")),
      sm.heat_days_flowering ? T.kpi(`${sm.heat_days_flowering} ${t("unit.days")}`, t("p.heat")) : null);
    phenoBar(); frostBox(sm);
    const obs = new Array(d.length).fill(null), idx = new Map(d.map((x, i) => [x, i]));
    for (const o of p.obs.cc) { const i = idx.get(o.date); if (i != null) obs[i] = o.cc; }
    T.chart("ccChart", { type: "line", data: { labels: d.map(T.date), datasets: [
      { label: t("p.cc_model"), data: p.daily.cc, borderColor: c("--leaf"), borderWidth: 2.4, pointRadius: 0 },
      { label: t("p.cc_pot"), data: p.daily.cc_pot, borderColor: c("--leaf"), borderDash: [5, 5], borderWidth: 1.2, pointRadius: 0 },
      { label: t("p.cc_obs"), data: obs, showLine: false, pointRadius: 4, pointBackgroundColor: c("--warn"), borderColor: c("--warn") },
      { label: t("p.ks_exp"), data: p.daily.ks_exp, borderColor: c("--water") + "88", borderWidth: 1, pointRadius: 0 }] },
      options: { scales: { x: { ticks: { maxTicksLimit: 10 }, grid: { display: false } }, y: { min: 0, max: 1.05, title: { display: true, text: t("p.cc_axis") } } } } });
    T.chart("bioChart", { type: "line", data: { labels: d.map(T.date), datasets: [
      { label: t("p.bio_line"), data: p.daily.biomass_g_m2.map((x) => x / 100), borderColor: c("--leaf"), borderWidth: 2, pointRadius: 0 },
      { label: t("p.yield_line"), data: p.daily.yield_g_m2.map((x) => x / 100), borderColor: c("--soil"), borderWidth: 2, pointRadius: 0 }] },
      options: { scales: { x: { ticks: { maxTicksLimit: 10 }, grid: { display: false } }, y: { min: 0, title: { display: true, text: t("unit.tha") } } } } });
    const sl = $("daySlider"); sl.max = d.length - 1; if (!sl.dataset.touched || +sl.value > d.length - 1) sl.value = d.length - 1;
    profile(+sl.value); params(); crop(); history();
  }

  /* мороз і вік насаджень: що з'їло урожай і чому */
  function frostBox(sm) {
    const fr = sm.frost || {}, box = $("pFrost");
    const rows = [];
    if (fr.env === "greenhouse") rows.push(el("li", {}, t("p.fr.greenhouse")));
    else if (fr.thresholds) rows.push(el("li", {}, t("p.fr.thr", { a: fmt(fr.thresholds[0], 1), b: fmt(fr.thresholds[1], 1) })));
    if (fr.killed_on) rows.push(el("li", { class: "bad" }, t("p.fr.killed", { d: T.dateFull(fr.killed_on) })));
    if (fr.days) rows.push(el("li", {}, t("p.fr.days", { n: String(fr.days) }), " ",
      el("small", {}, fr.events.slice(0, 5).map((e) => `${T.date(e.date)}: ${fmt(e.tmin, 1)} °C → −${fmt(100 * e.damage, 0)}%`).join(" · "))));
    else if (fr.env !== "greenhouse") rows.push(el("li", {}, t("p.fr.none")));
    if (fr.leaf_fall) rows.push(el("li", {}, t("p.fr.leaf_fall", { d: T.dateFull(fr.leaf_fall) })));
    if (fr.spring_loss) rows.push(el("li", { class: "bad" }, t("p.fr.spring", { p: fmt(100 * fr.spring_loss, 0) })));
    if (fr.winter_loss) rows.push(el("li", { class: "bad" }, t("p.fr.winter", { p: fmt(100 * fr.winter_loss, 0), t: fmt(fr.winter_tmin, 0) })));
    if (sm.multiyear) rows.push(el("li", {}, sm.age_years ? t("p.fr.age", { a: String(sm.age_years), p: fmt(100 * sm.bearing_share, 0) }) : t("p.fr.age_unknown")));
    T.fill(box, rows.length ? el("div", { class: "frost-box" }, el("b", {}, t(sm.multiyear ? "p.fr.title_multi" : "p.fr.title")), el("ul", {}, rows)) : null);
  }
  T.L({
    "p.fr.title": ["Мороз", "Frost"], "p.fr.title_multi": ["Мороз, зима і вік насаджень", "Frost, winter and plantation age"],
    "p.fr.thr": ["Листя пошкоджується нижче {a} °C, рослина гине нижче {b} °C.", "Leaves are damaged below {a} °C, the plant dies below {b} °C."],
    "p.fr.greenhouse": ["Теплиця: зовнішні заморозки на рослини не діють.", "Greenhouse: outdoor frosts do not reach the plants."],
    "p.fr.none": ["Заморозків, що шкодять культурі, у сезоні не було.", "No damaging frosts in this season."],
    "p.fr.days": ["Діб із пошкодженням морозом: {n}.", "Days with frost damage: {n}."],
    "p.fr.killed": ["Рослини загинули від морозу {d} — далі сезон без росту й урожаю.", "The plants were killed by frost on {d} — no further growth or yield."],
    "p.fr.leaf_fall": ["Перший осінній заморозок {d} — листопад, рослина йде в зимовий спокій (урожаю не шкодить).", "First autumn frost on {d} — leaf fall, the plant goes dormant (no yield loss)."],
    "p.fr.spring": ["Весняний заморозок у цвітіння: −{p}% урожаю.", "Spring frost at flowering: −{p}% yield."],
    "p.fr.winter": ["Зимовий мороз {t} °C пошкодив бруньки: −{p}% урожаю.", "Winter frost of {t} °C damaged the buds: −{p}% yield."],
    "p.fr.age": ["Вік насаджень: {a}-й рік — {p}% повного урожаю.", "Plantation age: year {a} — {p}% of full yield."],
    "p.fr.age_unknown": ["Вкажіть рік посадки («Мої поля» → сезон), щоб урахувати вік насаджень.", "Set the planting year (My fields → season) to account for plantation age."],
  });
  function phenoBar() {
    const b = S.stage_bounds, c = T.css;
    const seg = [[0, b[0], "ini", "#9aa98a"], [b[0], b[1], "dev", "#6c9b5a"], [b[1], b[2], "mid", c("--leaf")], [b[2], 1, "late", "#b39a4f"]];
    const box = el("div", { class: "pheno", role: "img" }, seg.map(([a, z, n, col]) => el("div", { style: `width:${100 * (z - a)}%;background:${col}` }, t("stage." + n))),
      el("div", { class: "now", style: `left:${Math.min(99.5, 100 * S.plant.summary.dvs)}%` }));
    for (const o of S.plant.obs.pheno) box.append(el("div", { class: "obs", style: `left:${100 * o.dvs_obs}%`, title: `${T.date(o.date)}: DVS ${o.dvs_obs} / ${o.dvs_model}` }, t("pheno." + o.code).split(" ")[0]));
    T.fill($("phenoBar"), box, el("p", { class: "hint" }, t("p.pheno_hint")));
  }

  function profile(i) {
    if (!S) return;
    const w = S.water, p = S.plant.daily, c = T.css;
    $("dayLabel").textContent = `${T.dateLong(w.date[i])} · ${t("stage." + p.stage[i])}`;
    const fc = S.theta_fc, wp = S.theta_wp, zr = Math.max(w.zr[i], 0.05), zmax = Math.max(1.2, Math.max(...w.zr) + 0.2);
    const top = 150, px = 215 / zmax, rel = (th) => Math.max(0, Math.min(1, (th - wp) / (fc - wp)));
    const zu = Math.min(0.3, zr), thU = w.theta_up[i], thL = zr > 0.3 ? (w.theta[i] * zr - thU * 0.3) / (zr - 0.3) : thU;
    const k = [el("rect", { x: 0, y: 0, width: 360, height: top, fill: c("--bg") }),
      el("rect", { x: 60, y: top, width: 240, height: zu * px, fill: T.ramp(rel(thU)) }),
      zr > 0.3 ? el("rect", { x: 60, y: top + zu * px, width: 240, height: (zr - zu) * px, fill: T.ramp(rel(thL)) }) : null,
      el("rect", { x: 60, y: top + zr * px, width: 240, height: (zmax - zr) * px, fill: c("--soil"), opacity: 0.35 }),
      el("line", { x1: 50, y1: top, x2: 310, y2: top, stroke: c("--soil"), "stroke-width": 3 })];
    for (let z = 0; z <= zmax + 1e-6; z += 0.2) k.push(el("line", { x1: 52, y1: top + z * px, x2: 60, y2: top + z * px, stroke: c("--muted") }),
      el("text", { x: 48, y: top + z * px + 4, "text-anchor": "end", "font-size": 10, fill: c("--muted") }, z.toFixed(1) + " m"));
    const branch = (x, y, len, ang, depth) => {
      if (depth > 4 || len < 6) return;
      const x2 = x + Math.sin(ang) * len, y2 = Math.min(top + zr * px, y + Math.cos(ang) * len);
      k.push(el("line", { x1: x, y1: y, x2, y2, stroke: "#e8dcc4", "stroke-width": Math.max(0.6, 2.4 - depth * 0.5), "stroke-linecap": "round" }));
      branch(x2, y2, len * 0.72, ang - 0.45, depth + 1); branch(x2, y2, len * 0.72, ang + 0.4, depth + 1);
    };
    branch(180, top, zr * px * 0.42, 0, 0);
    const ks = w.ks[i], hpx = Math.max(2, 130 * p.height_m[i] / Math.max(0.3, ...p.height_m));
    const leaf = T.ramp(ks, [[0, [176, 120, 50]], [0.6, [190, 170, 60]], [1, [61, 139, 74]]]);
    if (S.plant.summary.perennial) for (let j = 0; j < 18; j++) k.push(el("path", { d: `M${70 + j * 13} ${top} q 3 -${10 + hpx * 0.3} ${(j % 3) - 2} -${12 + hpx * 0.35}`, stroke: leaf, "stroke-width": 2, fill: "none" }));
    else if (p.cc[i] > 0.001) {
      k.push(el("line", { x1: 180, y1: top, x2: 180, y2: top - hpx, stroke: "#5b7d3a", "stroke-width": 3 }));
      const n = Math.max(2, Math.min(14, Math.round(p.lai[i] * 3)));
      for (let j = 0; j < n; j++) {
        const y = top - hpx * (0.15 + 0.8 * j / n), side = j % 2 ? 1 : -1, L = 18 + 14 * Math.min(1, p.cc[i] * 1.3);
        k.push(el("path", { d: `M180 ${y} q ${side * L * 0.6} ${-L * 0.45} ${side * L} ${-L * 0.1} q ${-side * L * 0.4} ${L * 0.35} ${-side * L} ${L * 0.1}`, fill: leaf }));
      }
    } else k.push(el("text", { x: 180, y: top - 10, "text-anchor": "middle", "font-size": 11, fill: c("--muted") }, t("p.before")));
    k.push(el("text", { x: 306, y: top + zu * px / 2 + 4, "font-size": 10, fill: c("--text") }, t("p.top", { v: (100 * thU).toFixed(0) })),
      zr > 0.3 ? el("text", { x: 306, y: top + (zu + (zr - zu) / 2) * px + 4, "font-size": 10, fill: c("--text") }, t("p.bottom", { v: (100 * thL).toFixed(0) })) : null,
      el("text", { x: 306, y: top + zr * px + 4, "font-size": 10, fill: c("--muted") }, t("p.roots", { v: zr.toFixed(2) })),
      el("text", { x: 8, y: 18, "font-size": 12, fill: c("--text") }, t("p.line1", { aw: w.aw_pct[i].toFixed(0), ks: ks.toFixed(2), lai: p.lai[i].toFixed(1), h: (100 * p.height_m[i]).toFixed(0) })),
      el("text", { x: 8, y: 36, "font-size": 11, fill: c("--muted") }, t("p.line2", { r: w.rain[i].toFixed(1), i: w.irr[i].toFixed(1), e: w.eto[i].toFixed(1) })));
    T.fill($("profileSvg"), k);
  }

  function params() {
    const pr = S.plant.params;
    T.fill($("pParams"), el("table", {}, ["cc0", "ccx", "wp", "hi0", "ref_yield_t_ha", "dry_fraction", "t_heat"].map((key) => el("tr", {}, el("td", {}, t("pp." + key)), el("td", { class: "num" }, pr[key] ?? "—")))),
      el("p", { class: "hint" }, t("p.src_line", { a: t("psrc." + pr.src), b: pr.source ? t("psrc." + pr.source) : "—" })));
  }

  async function crop() {
    const c = await api(`/crops/${S.crop}`);
    const diffs = new Map((c.differences || []).map((d) => [d.param, d]));
    const val = (v) => (v == null ? "—" : [].concat(v).join(" / "));
    const name = el("input", { id: "cName", value: `${T.cropName(c.id)} (2)` });
    const kcMid = el("input", { id: "cKcMid", type: "number", step: "0.01", value: c.params.kc_mid }), kcEnd = el("input", { id: "cKcEnd", type: "number", step: "0.01", value: c.params.kc_end });
    const pp = el("input", { id: "cP", type: "number", step: "0.01", value: c.params.p }), zr = el("input", { id: "cZr", type: "number", step: "0.05", value: c.params.zr[1] });
    T.fill($("cropInfo"), el("p", { class: "hint" }, T.cropName(c.id) + " · " + t("p.crop_src", { s: t("psrc." + c.source) }) + (c.in_agrozone ? "" : t("p.not_in_agz"))),
      el("table", {}, el("tr", {}, el("th", {}, t("p.c_param")), el("th", {}, t("p.c_used")), c.in_agrozone ? el("th", {}, t("p.c_agz")) : null),
        ["kc_ini", "kc_mid", "kc_end", "p", "stages"].map((key) => el("tr", {}, el("td", {}, t("cp." + key)), el("td", { class: diffs.has(key) ? "diffv" : null }, val(c.params[key])),
          c.in_agrozone ? el("td", { class: diffs.has(key) ? "diffv" : null }, val(c.agrozone && c.agrozone[key])) : null))),
      diffs.size ? el("p", { class: "hint" }, t("p.diff_hint")) : null,
      el("details", { class: "more" }, el("summary", {}, t("p.custom")),
        el("div", { class: "row" }, T.field("cName", t("p.c_name"), name), T.field("cKcMid", t("cp.kc_mid"), kcMid), T.field("cKcEnd", t("cp.kc_end"), kcEnd),
          T.field("cP", t("cp.p"), pp), T.field("cZr", t("p.c_zr"), zr)),
        el("div", { class: "btns end" }, el("button", { class: "primary", onclick: async () => {
          try {
            const base = c.id.startsWith("custom_") ? c.base : c.id, z = c.params.zr;
            await post("/crops/custom", { name_uk: name.value, base, params: { kc_mid: +kcMid.value, kc_end: +kcEnd.value, p: +pp.value, zr: [z[0], Math.max(z[0], +zr.value)] } });
            await T.loadCrops(); T.say(t("p.custom_saved"), true);
          } catch (e) { T.fail(e); }
        } }, t("save")))));
  }

  async function calibrate() {
    try {
      const r = await T.busy("busy.pcal", () => post(`/seasons/${state.fid}/plant/calibrate`));
      const d = r.data;
      T.fill($("pCalOut"), el("div", { class: d.accepted ? "ok-note" : "warn-list" }, el("p", {}, t(d.accepted ? "p.cal_yes" : "p.cal_no")),
        el("p", {}, t("p.cal_obs", { cc: d.n_cc, ph: d.n_pheno, s: d.speed, c: d.ccx_mult, w: d.wp_mult })),
        d.loo_err != null ? el("p", {}, t("p.cal_loo", { a: d.loo_default_err, b: d.loo_err })) : null, (d.notes || []).map((n) => el("p", { class: "hint" }, T.msg(n)))));
      T.invalidate(); await show();
    } catch (e) { T.fail(e); }
  }
  async function history() {
    const list = await api(`/seasons/${state.fid}/calibrations?kind=plant`);
    T.fill($("pCalHist"), list.length ? [el("h3", {}, t("p.versions")), el("table", {}, el("tr", {}, el("th", {}, t("p.v_when")), el("th", {}, t("p.v_vals")), el("th", {}, t("p.v_active"))),
      list.map((c) => el("tr", {}, el("td", {}, T.dateTime(c.created_at)), el("td", {}, `${c.data.speed} / ${c.data.ccx_mult} / ${c.data.wp_mult}` + (c.accepted ? "" : t("p.v_rejected"))),
        el("td", {}, el("input", { type: "checkbox", checked: c.active, disabled: !c.accepted, "aria-label": t("p.v_active"), onchange: async (e) => {
          try { await post(`/calibrations/${c.id}/active`, { active: e.target.checked }); T.invalidate(); await show(); } catch (err) { T.fail(err); }
        } })))))] : []);
  }

  T.tab("plant", { build, show });
})();
