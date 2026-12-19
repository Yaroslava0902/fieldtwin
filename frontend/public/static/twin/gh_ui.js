/* Спільне для сторінки /greenhouse і розділу «Мікроклімат»: тексти, повзунки, 3D-вигляд з годинами, показники, графіки.
   Рахує gh_model.js прямо тут, тому все оновлюється, поки повзунок рухається. */
"use strict";
(function () {
  const { $, el, t, fmt } = T;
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
  T.L({
    "ghx.play": ["Прокрутити добу", "Play the day"], "ghx.pause": ["Пауза", "Pause"], "ghx.hour": ["Година", "Hour"],
    "ghx.in": ["усередині · вологість {rh}%", "inside · humidity {rh}%"], "ghx.k.max": ["найтепліше всередині", "warmest inside"], "ghx.k.min": ["найхолодніше всередині", "coldest inside"], "ghx.outside": ["надворі {t} °C · вологість {rh}%", "outside {t} °C · humidity {rh}%"],
    "ghx.s.frost": ["Мороз усередині, рослини гинуть", "Frost inside, plants die"], "ghx.s.cold": ["Рослинам холодно, вони майже не ростуть", "Too cold, plants barely grow"],
    "ghx.s.ok": ["Рослинам добре", "Plants are comfortable"], "ghx.s.hot": ["Рослинам спекотно", "Too hot for the plants"], "ghx.s.extreme": ["Небезпечна спека", "Dangerous heat"], "ghx.s.wet": ["Температура добра, але повітря мокре: ризик гнилі", "Temperature is fine but the air is wet: rot risk"],
    "ghx.c.vent": ["кватирки відчинено на {v}%", "vents {v}% open"], "ghx.c.heat": ["обігрів {v} Вт/м²", "heating {v} W/m²"], "ghx.c.fog": ["працює туман", "fogging"], "ghx.c.screen": ["екран закрито", "screen closed"], "ghx.c.dew": ["роса на покритті", "dew on the cover"],
    "ghx.no3d": ["3D-вигляд недоступний у цьому браузері. Повзунки й графіки працюють.", "3D is not available in this browser. The sliders and charts still work."], "ghx.reset3d": ["Вигляд спочатку", "Reset view"],
    "ghx.hint3d": ["Теплицю можна крутити: потягніть мишею або пальцем.", "Drag to rotate the greenhouse."],
    "ghx.k.ok": ["годин без холоду й спеки (10–30 °C)", "hours without cold or heat (10–30 °C)"], "ghx.k.heat": ["тепла за добу", "heat per day"], "ghx.k.wet": ["годин вологість понад 95%", "hours above 95% humidity"], "ghx.ch.was": ["усередині, було", "inside, before"],
  });
  const LAYOUT = {
    size: ["length_m", "width_m", "gutter_m", "ridge_m"], cover: ["cover", "shade_pct"], vent: ["auto_vent", "vent_pct", "vent_c", "rh_max", "leak_ach"],
    heat: ["heating", "heat_night_c", "heat_day_c", "heat_w_m2", "screen"], fog: ["fog", "fog_g_m2_h"],
  };
  const NEEDS = { vent_c: "auto_vent", rh_max: "auto_vent", vent_pct: "auto_vent", heat_night_c: "heating", heat_day_c: "heating", heat_w_m2: "heating", screen: "heating", fog_g_m2_h: "fog" };
  /* зручні межі повзунка [від, до, крок]; у поле поруч можна вписати й більше — до меж моделі */
  const RANGE = { length_m: [3, 60, 0.5], width_m: [2, 20, 0.5], gutter_m: [0.5, 5, 0.1], ridge_m: [1.2, 7, 0.1], shade_pct: [0, 80, 5], vent_pct: [0, 45, 1], vent_c: [15, 35, 1], rh_max: [60, 100, 1], leak_ach: [0.1, 6, 0.1],
    heat_night_c: [2, 25, 1], heat_day_c: [2, 28, 1], heat_w_m2: [0, 400, 10], fog_g_m2_h: [0, 800, 50] };

  /* повзунок із полем для точного числа; onChange(value) на кожен рух */
  function slider(id, label, [lo, hi, step], value, onChange, limits = [lo, hi]) {
    const range = el("input", { type: "range", id, "aria-label": label }), num = el("input", { type: "number", id: id + "_n", min: limits[0], max: limits[1], step: "any", inputmode: "decimal" });
    const place = (v) => { range.step = "any"; range.min = Math.min(lo, v); range.max = Math.max(hi, v); range.value = v; };   // крок — під час руху, а вписане число показуємо точно
    const set = (v) => { place(v); if (document.activeElement !== num) num.value = +(+v).toFixed(2); num.setAttribute("aria-invalid", "false"); };
    range.addEventListener("input", () => { const v = +Math.min(+range.max, Math.max(+range.min, Math.round(range.value / step) * step)).toFixed(2); num.value = v; onChange(v); });
    range.addEventListener("keydown", (e) => { const d = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key]; if (!d) return; e.preventDefault(); range.value = +range.value + d * step; range.dispatchEvent(new Event("input")); });
    num.addEventListener("input", () => { const ok = num.value !== "" && +num.value >= limits[0] && +num.value <= limits[1]; num.setAttribute("aria-invalid", String(!ok)); if (ok) { place(+num.value); onChange(+num.value); } });
    num.addEventListener("blur", () => set(+range.value));
    const node = el("div", { class: "sl" }, el("label", { for: id + "_n" }, label), num, range); set(value);
    return { node, set };
  }
  /* що фізично не сумісне — посуваємо разом: гребінь не нижчий за стіни, обігрів нижче за провітрювання */
  function settle(c, key) {
    if (c.ridge_m < c.gutter_m) { if (key === "ridge_m") c.gutter_m = c.ridge_m; else c.ridge_m = c.gutter_m; }
    for (const h of ["heat_night_c", "heat_day_c"]) if (c[h] > c.vent_c - 1) { if (key === "vent_c") c[h] = c.vent_c - 1; else c.vent_c = c[h] + 1; }
    return c;
  }
  /* форма налаштувань: groups — ключі LAYOUT; get() → налаштування; change() після кожної зміни */
  function controls(groups, get, change) {
    const parts = {}, sync = () => { const c = get(); for (const [k, p] of Object.entries(parts)) { p.set(c[k]); const need = NEEDS[k]; if (need) p.node.hidden = !c[need]; } };
    const put = (k, v) => { const c = get(); c[k] = v; settle(c, k); sync(); change(k); };
    const nodes = groups.map((g) => el("fieldset", {}, el("legend", {}, t("gh.g." + g)), LAYOUT[g].map((k) => {
      const label = t("gh." + k);
      if (k === "cover") { const s = el("select", { id: "gh_cover", onchange: (e) => put(k, e.target.value) }, Object.keys(GH.COVERS).map((x) => el("option", { value: x }, `${t("gh.c." + x)} · U ${fmt(GH.COVERS[x].u, 1)}`))); parts[k] = { node: T.field("gh_cover", label, s), set: (v) => { s.value = v; } }; }
      else if (k in GH.FLAGS) { const i = el("input", { type: "checkbox", role: "switch", id: "gh_" + k, onchange: (e) => put(k, e.target.checked) }); parts[k] = { node: el("label", { class: "gh-check" }, i, label), set: (v) => { i.checked = v; } }; }
      else parts[k] = slider("gh_" + k, label, RANGE[k], get()[k], (v) => put(k, v), GH.FIELDS[k].slice(1));
      return parts[k].node;
    })));
    sync(); return { nodes, sync };
  }

  /* 3D-вигляд із повзунком часу. show({cfg, r, labels, hours, growth, cloud, start}) — ряд годин із моделі */
  function viewer(onHour) {
    const box = el("div", { class: "ghv-3d" }), now = el("div", { class: "ghv-now" }), chips = el("div", { class: "ghv-chips" }), range = el("input", { type: "range", min: 0, max: 23, step: 1, id: "ghvHour", "aria-label": t("ghx.hour") }), out = el("output", { for: "ghvHour" });
    const play = el("button", { type: "button", class: "ghv-play", onclick: () => toggle() }), reset = el("button", { type: "button", class: "link ghv-reset", onclick: () => scene && scene.reset() }, t("ghx.reset3d"));
    const node = el("div", { class: "ghv" }, el("div", { class: "ghv-stage" }, box, now, reset), chips, el("div", { class: "ghv-time" }, play, range, out));
    let scene = null, D = null, i = null, timer = null, failed = false;
    const label = () => { const s = t(timer ? "ghx.pause" : "ghx.play"); play.textContent = timer ? "❚❚" : "▶"; play.setAttribute("aria-label", s); play.title = s; };
    const stop = () => { clearInterval(timer); timer = null; label(); };
    const toggle = () => { if (timer) return stop(); timer = setInterval(() => { if (!D || !node.isConnected || !node.offsetParent) return stop(); go((i + 1) % D.r.t.length); }, 350); label(); };
    const start = () => { if (scene || failed || !window.GHScene || !node.isConnected) return; try { scene = window.GHScene.create(box); } catch (_) { failed = true; box.append(el("p", { class: "hint" }, t("ghx.no3d"))); reset.hidden = true; } };
    const status = (x, rh) => { const L = GH.LIMITS; return x < 0 ? "frost" : x < L.T_MIN ? "cold" : x > L.T_MAX ? "extreme" : x > L.T_HOT ? "hot" : rh > L.RH_ROT ? "wet" : "ok"; };
    function draw() {
      if (!D) return; start();
      const { r, cfg } = D, s = status(r.t[i], r.rh[i]), screen = cfg.heating && cfg.screen; range.max = r.t.length - 1; range.value = i; out.textContent = D.labels[i];
      now.className = "ghv-now " + s; T.fill(now, el("b", {}, `${fmt(r.t[i], 0)} °C`), el("span", {}, t("ghx.in", { rh: fmt(r.rh[i], 0) })), el("span", {}, t("ghx.outside", { t: fmt(r.t_out[i], 0), rh: fmt(r.rh_out[i], 0) })), el("strong", {}, t("ghx.s." + s)));
      const on = [r.vent[i] > 1 && t("ghx.c.vent", { v: fmt(r.vent[i], 0) }), r.heat[i] > 1 && t("ghx.c.heat", { v: fmt(r.heat[i], 0) }), r.fog[i] > 1 && t("ghx.c.fog"), screen && r.g_out[i] < 5 && t("ghx.c.screen"), r.cond[i] > 1 && t("ghx.c.dew")].filter(Boolean);
      T.fill(chips, on.length ? on.map((x) => el("span", {}, x)) : el("span", { class: "quiet" }, t("ghx.hint3d")));
      if (scene) scene.update({ ...cfg, screen }, { hour: D.hours[i], t: r.t[i], t_out: r.t_out[i], rh: r.rh[i], g: r.g_out[i], cloud: D.cloud || 0, vent: r.vent[i], heat: r.heat[i], fog: r.fog[i] }, D.growth);
    }
    function go(k) { i = k; draw(); if (onHour) onHour(i); }
    const late = () => draw(); window.addEventListener("ghscene", late);        // модуль сцени завантажується після сторінки
    range.addEventListener("input", () => { if (timer) stop(); go(+range.value); });
    label();
    return { node, go, hour: () => i, show(d) { D = d; if (i == null || i >= d.r.t.length) i = Math.max(0, d.start == null ? 14 : d.start); draw(); }, dispose() { stop(); window.removeEventListener("ghscene", late); if (scene) scene.dispose(); scene = null; D = null; } };
  }

  function kpis(node, s, b, cfg, day) {
    b = b || {};
    const k = (v, old, label, d, u = "") => el("div", { class: "kpi" }, el("b", {}, (v == null ? "—" : fmt(v, d)) + u), el("span", {}, label), old != null && v != null && fmt(v, d) !== fmt(old, d) ? el("small", {}, t("gh.was", { v: fmt(old, d) + u })) : null);
    const wet = (x) => (x.rh_high_pct == null ? null : x.rh_high_pct * x.hours / 100);
    const rest = [k(s.water_l_day, b.water_l_day, t("gh.k.water"), 0, " " + t("unit.l")), cfg.heating ? k(s.heat_kwh, b.heat_kwh, t(day ? "ghx.k.heat" : "gh.k.heat"), 0, " " + t("unit.kwh")) : null];
    T.fill(node, day ? [el("div", { class: "kpi goal" + (s.ok_h >= s.hours ? " done" : "") }, el("b", {}, `${s.ok_h} / ${s.hours}`), el("span", {}, t("ghx.k.ok")), b.ok_h != null && b.ok_h !== s.ok_h ? el("small", {}, t("gh.was", { v: String(b.ok_h) })) : null),
      k(s.t_max, b.t_max, t("ghx.k.max"), 0, " °C"), k(s.t_min, b.t_min, t("ghx.k.min"), 0, " °C"), k(wet(s), wet(b), t("ghx.k.wet"), 0), rest]
      : [k(s.t_day, b.t_day, t("gh.k.day"), 0, " °C"), k(s.t_night, b.t_night, t("gh.k.night"), 0, " °C"), el("div", { class: "kpi" }, el("b", {}, `${fmt(s.t_min, 0)}…${fmt(s.t_max, 0)} °C`), el("span", {}, t("gh.k.range"))),
        k(s.rh_mean, b.rh_mean, t("gh.k.rh"), 0, "%"), k(s.vpd_day, b.vpd_day, t("gh.k.vpd"), 2), k(s.dli_mol, b.dli_mol, t("gh.k.light"), 0), rest]);
  }
  const advice = (node, list) => T.fill(node, list.length ? list.map((a) => el("li", { class: a.level }, t("gh.a." + a.code, Object.fromEntries(Object.entries(a).map(([x, v]) => [x, typeof v === "number" ? fmt(v, x === "pct" || x === "save" ? 0 : 1) : v]))))) : el("li", { class: "ok" }, t("gh.a.none")));

  /* ---- графіки: поки рухається повзунок, міняємо дані, а не перебудовуємо полотно ---- */
  const cursor = { id: "ghCursor", afterDraw(ch) { const i = ch.$hour, x = ch.scales.x; if (i == null || !x) return; const p = x.getPixelForValue(i), c = ch.ctx; c.save(); c.strokeStyle = T.css("--text"); c.globalAlpha = 0.55; c.lineWidth = 1.5; c.beginPath(); c.moveTo(p, ch.chartArea.top); c.lineTo(p, ch.chartArea.bottom); c.stroke(); c.restore(); } };
  function chart(id, cfg, hour, onPick) {
    const old = T.state.charts[id], sig = cfg.data.datasets.map((d) => d.label + (d.yAxisID || "")).join("|") + cfg.data.labels.length + T.css("--text");
    if (old && old.$sig === sig && old.canvas === $(id)) { cfg.data.datasets.forEach((d, i) => { old.data.datasets[i].data = d.data; }); old.data.labels = cfg.data.labels; old.$hour = hour; old.update("none"); return old; }
    cfg.plugins = [cursor]; if (onPick) cfg.options.onClick = (e, _, ch) => { const i = Math.round(ch.scales.x.getValueForPixel(e.x)); if (i >= 0 && i < ch.data.labels.length) onPick(i); };
    const ch = T.chart(id, cfg); if (ch) { ch.$sig = sig; ch.$hour = hour; ch.draw(); } return ch;
  }
  const line = (label, data, color, extra = {}) => ({ label, data, borderColor: color, backgroundColor: color, borderWidth: 2, pointRadius: 0, ...extra });
  const band = (n) => [{ label: "", data: Array(n).fill(17), borderWidth: 0, pointRadius: 0, fill: false }, { label: t("gh.ch.band"), data: Array(n).fill(27), borderWidth: 0, pointRadius: 0, backgroundColor: T.css("--leaf") + "22", fill: "-1" }];
  const opts = (y = {}) => ({ plugins: { legend: { position: "bottom", labels: { color: T.css("--text"), boxWidth: 14, filter: (i) => i.text } } }, scales: { x: { ticks: { maxTicksLimit: 8, maxRotation: 0 }, grid: { display: false } }, y } });
  function hourCharts([a, b], r, labels, cfg, hour, onPick, was) {
    const c = T.css, o = opts({ min: 0, max: 100 }); if (cfg.heating) o.scales.y2 = { position: "right", min: 0, suggestedMax: 50, grid: { display: false } };
    chart(a, { type: "line", data: { labels, datasets: [...band(labels.length), line(t("gh.ch.in"), r.t, c("--warn"), { borderWidth: 2.6 }), ...(was ? [line(t("ghx.ch.was"), was, c("--gold"), { borderWidth: 1.6, borderDash: [2, 3] })] : []), line(t("gh.ch.out"), r.t_out, c("--void"), { borderDash: [5, 4], borderWidth: 1.4 })] }, options: opts() }, hour, onPick);
    chart(b, { type: "line", data: { labels, datasets: [line(t("gh.ch.rhin"), r.rh, c("--water")), line(t("gh.ch.vent"), r.vent, c("--leaf"), { stepped: true, borderWidth: 1.4, fill: true, backgroundColor: c("--leaf") + "22" }), ...(cfg.heating ? [line(t("gh.ch.heat"), r.heat, c("--gold"), { borderWidth: 1.6, yAxisID: "y2" })] : [])] }, options: o }, hour, onPick);
  }
  const point = (id, i) => { const ch = T.state.charts[id]; if (ch) { ch.$hour = i; ch.draw(); } };
  /* не частіше ніж раз на кадр, скільки б подій не дав повзунок */
  const perFrame = (fn) => { let on = false; return () => { if (on) return; on = true; requestAnimationFrame(() => { on = false; fn(); }); }; };
  /* налаштування з пробної теплиці, які чекають на двійник */
  const draft = {
    get() { try { const d = JSON.parse(localStorage.getItem("gh-draft") || "null"); return d && d.cover in GH.COVERS ? d : null; } catch (_) { return null; } },
    set(v) { try { if (v) localStorage.setItem("gh-draft", JSON.stringify(v)); else localStorage.removeItem("gh-draft"); } catch (_) { /* без сховища */ } },
  };
  T.gh = { slider, controls, viewer, kpis, advice, chart, hourCharts, point, line, opts, band, perFrame, draft };
})();
