/* Сторінка «Теплиця наживо»: пробна теплиця без ділянки й без сервера. Погоду однієї доби задають повзунки або готові приклади,
   модель (gh_model.js) рахує чотири однакові доби поспіль і показує останню, усталену. */
"use strict";
(function () {
  const { $, el, t } = T, G = T.gh;
  T.L({
    "g.title": ["Теплиця наживо", "Live greenhouse"], "g.lead": ["Крутіть повзунки й дивіться, що стане всередині. Спробуйте втримати рослини без холоду й спеки всі 24 години.", "Move the sliders and watch what happens inside. Try to keep the plants out of cold and heat for all 24 hours."],
    "g.pick": ["Яка погода надворі", "Weather outside"], "g.p.hot": ["Липнева спека", "July heat"], "g.p.frost": ["Квітневий приморозок", "April frost"], "g.p.may": ["Тепла травнева доба", "Warm May day"], "g.p.grey": ["Похмурий листопад", "Grey November"], "g.p.winter": ["Січневий мороз", "January frost"],
    "g.tab.out": ["Погода", "Weather"], "g.tab.house": ["Теплиця", "Greenhouse"], "g.tab.ctl": ["Керування", "Controls"],
    "g.w.month": ["Місяць", "Month"], "g.w.tmax": ["Найтепліше вдень, °C", "Daytime high, °C"], "g.w.tmin": ["Найхолодніше вночі, °C", "Night low, °C"], "g.w.cloud": ["Хмарність, %", "Cloud cover, %"], "g.w.wind": ["Вітер, м/с", "Wind, m/s"], "g.w.rh": ["Вологість надворі, %", "Outside humidity, %"],
    "g.w.note": ["Місяць задає висоту сонця, довжину дня, прогрітість ґрунту й приблизну погоду середньої України. Далі можна міняти будь-що.", "The month sets the sun height, day length, soil warmth and approximate weather of central Ukraine. Change anything after that."],
    "g.plants": ["Рослини", "Plants"], "g.growth": ["Наскільки розрослися, %", "How grown they are, %"], "g.growth.p": ["Дорослі рослини випаровують воду: охолоджують повітря і зволожують його.", "Mature plants evaporate water, which cools and humidifies the air."],
    "g.inside": ["Що вийшло за добу", "The result over a day"], "g.base": ["Порівнювати з теперішнім станом", "Compare with the current state"], "g.reset": ["Почати спочатку", "Start over"],
    "g.use": ["Перенести у свою теплицю", "Use for my greenhouse"], "g.use.p": ["Тут погода вигадана. У двійнику та сама теплиця рахується на справжній погоді вашого місця, разом із поливом і ростом.", "The weather here is made up. In the twin the same greenhouse runs on the real weather of your place, together with irrigation and growth."],
  });
  const PRESETS = {
    hot: { month: 7, tmax: 33, tmin: 20, cloud: 10, wind: 2, rh: 50 }, may: { month: 5, tmax: 21, tmin: 10, cloud: 30, wind: 2, rh: 60 }, frost: { month: 4, tmax: 9, tmin: -4, cloud: 20, wind: 1, rh: 65 },
    grey: { month: 11, tmax: 5, tmin: 1, cloud: 95, wind: 3, rh: 90 }, winter: { month: 1, tmax: -4, tmin: -12, cloud: 70, wind: 3, rh: 80 },
  };
  const W = { tmax: [-20, 42, 1], tmin: [-30, 30, 1], cloud: [0, 100, 5], wind: [0, 12, 0.5], rh: [20, 100, 5] };
  const fresh = () => ({ cfg: GH.defaults(), w: { ...PRESETS.hot }, preset: "hot", growth: 70, tab: "ctl" });
  let S = fresh(), base = null, view = null, parts = {};
  try {
    const s = JSON.parse(localStorage.getItem("gh-live") || "null");
    if (s && s.cfg && s.cfg.cover in GH.COVERS && s.w && GH.MONTHS[s.w.month - 1]) S = { ...S, ...s, cfg: { ...S.cfg, ...s.cfg }, w: { ...S.w, ...s.w } };
  } catch (_) { /* без сховища */ }
  const keep = () => { try { localStorage.setItem("gh-live", JSON.stringify(S)); } catch (_) { /* ok */ } };
  const hours = Array.from({ length: 24 }, (_, h) => h), labels = hours.map((h) => `${String(h).padStart(2, "0")}:00`);

  function update() {
    const wx = GH.repeat({ ...GH.dayWeather(S.w), kc: 0.2 + 0.95 * S.growth / 100 }, 4), r = GH.tail(GH.simulate(wx, S.cfg)), s = GH.summary(r, S.cfg);
    if (!base) base = { s, t: r.t };
    view.show({ cfg: { ...S.cfg }, r, labels, hours, growth: Math.max(0.03, S.growth / 100), cloud: S.w.cloud / 100, start: 14 });
    G.kpis($("gKpi"), s, base.s, S.cfg, true); G.advice($("gAdvice"), GH.advice(s, S.cfg));
    const moved = base.t.some((v, i) => Math.abs(v - r.t[i]) > 0.15);
    G.hourCharts(["gT", "gRh"], r, labels, S.cfg, view.hour(), (i) => view.go(i), moved ? base.t : null);
    document.querySelectorAll("#gPresets button").forEach((b) => { b.classList.toggle("on", b.dataset.p === S.preset); b.setAttribute("aria-pressed", String(b.dataset.p === S.preset)); }); keep();
  }
  const live = G.perFrame(update), syncWeather = () => { for (const [k, p] of Object.entries(parts)) p.set(S.w[k]); };
  function weather(k, v) {
    S.w[k] = v; S.preset = null;
    if (k === "month") { const m = GH.MONTHS[v - 1]; Object.assign(S.w, { tmax: m.tmax, tmin: m.tmin, cloud: m.cloud }); }
    if (S.w.tmin > S.w.tmax) { if (k === "tmin") S.w.tmax = v; else S.w.tmin = v; }
    syncWeather(); live();
  }
  function panel() {
    parts = {};
    const month = el("select", { id: "g_month", onchange: (e) => weather("month", +e.target.value) }, GH.MONTHS.map((_, i) => el("option", { value: i + 1 }, new Date(2025, i, 15).toLocaleString(T.locale(), { month: "long" })))); parts.month = { set: (v) => { month.value = v; } };
    const out = Object.keys(W).map((k) => { parts[k] = G.slider("g_" + k, t("g.w." + k), W[k], S.w[k], (v) => weather(k, v)); return parts[k].node; });
    const get = () => S.cfg, body = {
      out: [T.field("g_month", t("g.w.month"), month), out, el("p", { class: "hint" }, t("g.w.note"))],
      house: [G.controls(["size", "cover"], get, live).nodes, el("fieldset", {}, el("legend", {}, t("g.plants")), G.slider("g_growth", t("g.growth"), [0, 100, 5], S.growth, (v) => { S.growth = v; live(); }).node, el("p", { class: "hint" }, t("g.growth.p")))],
      ctl: G.controls(["vent", "heat", "fog"], get, live).nodes,
    };
    syncWeather();
    const panes = Object.entries(body).map(([k, b]) => el("div", { id: "gPane-" + k, role: "tabpanel", class: "g-pane" }, b));
    const tabs = el("div", { class: "seg g-tabs", role: "tablist" }, Object.keys(body).map((k) => el("button", { type: "button", role: "tab", "data-k": k, "aria-controls": "gPane-" + k, onclick: () => pick(k) }, t("g.tab." + k))));
    const pick = (k) => { S.tab = k; for (const p of panes) p.hidden = p.id !== "gPane-" + k; tabs.querySelectorAll("button").forEach((b) => { b.classList.toggle("on", b.dataset.k === k); b.setAttribute("aria-selected", String(b.dataset.k === k)); }); keep(); };
    T.fill($("gPanel"), tabs, panes); pick(S.tab in body ? S.tab : "ctl");
  }
  async function use(btn) {
    G.draft.set(S.cfg); btn.disabled = true;
    try {
      const mine = (await T.api("/plots")).find((p) => p.kind === "greenhouse");
      if (mine) { localStorage.setItem("twin-season", mine.seasons.length ? mine.seasons[mine.seasons.length - 1].field_id : "plot:" + mine.id); localStorage.setItem("twin-tab", "climate"); }
      else localStorage.setItem("twin-intent", "plot:greenhouse");
      location.href = "/twin";
    } catch (e) { btn.disabled = false; T.fail(e); }
  }
  function render() {
    document.documentElement.lang = T.lang(); document.title = t("g.title") + " — FieldTwin";
    document.querySelectorAll("[data-t]").forEach((n) => { n.textContent = t(n.dataset.t); });
    document.querySelectorAll("[data-t-title]").forEach((n) => { n.title = t(n.dataset.tTitle); });
    document.querySelectorAll("#langSeg button").forEach((b) => b.classList.toggle("on", b.dataset.lang === T.lang()));
    const at = view ? view.hour() : null; if (view) view.dispose();
    view = G.viewer((i) => { G.point("gT", i); G.point("gRh", i); }); T.fill($("gView"), view.node);
    T.fill($("gPresets"), Object.keys(PRESETS).map((k) => el("button", { type: "button", "data-p": k, onclick: () => { S.preset = k; S.w = { ...PRESETS[k] }; base = null; syncWeather(); update(); } }, t("g.p." + k))));
    const box = (id, title) => el("div", {}, el("h3", {}, title), el("div", { class: "chart-box" }, el("canvas", { id, role: "img", "aria-label": title })));
    T.fill($("gResult"), el("div", { class: "gh-top" }, el("h2", {}, t("g.inside")), el("div", { class: "btns" },
      el("button", { type: "button", id: "gBase", onclick: () => { base = null; update(); } }, t("g.base")), el("button", { type: "button", id: "gReset", onclick: () => { S = fresh(); base = null; panel(); update(); } }, t("g.reset")))),
      el("div", { class: "kpis", id: "gKpi" }), el("div", { class: "g-charts" }, box("gT", t("gh.ch.t")), box("gRh", t("gh.ch.rh"))));
    T.fill($("gTips"), el("h2", {}, t("gh.advice")), el("ul", { class: "ov-alerts", id: "gAdvice" }));
    T.fill($("gUse"), el("p", {}, t("g.use.p")), el("button", { class: "primary", type: "button", onclick: (e) => use(e.target) }, t("g.use")));
    T.fill($("gMethod"), el("details", {}, el("summary", {}, t("gh.method")), t("gh.method.p").split("\n").map((p) => el("p", {}, p))));
    panel(); update(); if (at != null) view.go(at);
  }
  try { const l = localStorage.getItem("agz-lang"); if (l) T.useLang(l); } catch (_) { /* без сховища */ }
  document.querySelectorAll("#langSeg button").forEach((b) => b.addEventListener("click", () => { T.useLang(b.dataset.lang); try { localStorage.setItem("agz-lang", b.dataset.lang); } catch (_) { /* ok */ } render(); }));
  $("themeBtn").addEventListener("click", () => {
    const next = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark"; document.documentElement.setAttribute("data-theme", next);
    try { localStorage.setItem("agz-theme", next); } catch (_) { /* ok */ } update();
  });
  render();
})();
