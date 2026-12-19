/* «Мікроклімат» — двійник теплиці на погоді ділянки. Тиждень перераховується в браузері, поки рухається повзунок (gh_model.js);
   рік — на сервері (twin/engine/greenhouse.py). «Зберегти» передає налаштування в сезон: полив та ріст рахуються за цим кліматом. */
"use strict";
(function () {
  const { $, el, t, api, post, state, fmt } = T, G = T.gh;
  const S = { plot: null, saved: null, cfg: null, base: null, view: "week", start: null, timer: null, seq: 0, wx: null, v: null };
  T.L({
    "gh.draft": ["Налаштування перенесено з пробної теплиці. Перевірте й збережіть.", "Settings copied from the trial greenhouse. Check and save them."],
    "gh.unsaved2": ["Зміни видно одразу, але порада й сезон зміняться лише після збереження.", "Changes show at once, but the advice and the season change only after you save."],
  });
  const iso = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10);

  function build(main) {
    main.className = "tab gh";
    if (S.v) S.v.dispose();
    S.v = G.viewer((i) => { G.point("ghT", i); G.point("ghRh", i); });
    main.append(el("section", { class: "gh-form" }, el("h2", {}, t("gh.set")), el("p", { class: "hint", id: "ghNote" }), el("form", { id: "ghForm", novalidate: true, onsubmit: (e) => { e.preventDefault(); save(); } })),
      el("div", { class: "stack" },
        el("section", { id: "ghLive" }, S.v.node),
        el("section", {}, el("div", { class: "gh-top" }, el("h2", {}, t("gh.inside")),
          el("div", { class: "gh-when" }, el("div", { class: "seg seg-sm", id: "ghView" }, ["week", "year"].map((v) => el("button", { type: "button", "data-v": v, onclick: () => { S.view = v; run(); } }, t("gh.v." + v)))),
            el("div", { id: "ghFromBox" }, T.field("ghFrom", t("gh.from"), el("input", { id: "ghFrom", type: "date", onchange: (e) => { S.start = e.target.value; run(); } }))))),
          el("p", { class: "source", id: "ghSrc", hidden: true }), el("div", { class: "kpis", id: "ghKpi" }),
          el("h3", {}, t("gh.ch.t")), el("div", { class: "chart-box tall" }, el("canvas", { id: "ghT", role: "img", "aria-label": t("gh.ch.t") })),
          el("h3", { id: "ghRhTitle" }, t("gh.ch.rh")), el("div", { class: "chart-box" }, el("canvas", { id: "ghRh", role: "img", "aria-label": t("gh.ch.rh") }))),
        el("section", {}, el("h2", {}, t("gh.advice")), el("ul", { class: "ov-alerts", id: "ghAdvice" })),
        el("section", {}, el("details", {}, el("summary", {}, t("gh.method")), t("gh.method.p").split("\n").map((p) => el("p", {}, p))))));
  }
  function form() {
    const ui = G.controls(["size", "cover", "vent", "heat", "fog"], () => S.cfg, () => { note(); if (S.view === "week" && S.wx) live(); else { clearTimeout(S.timer); S.timer = setTimeout(run, 450); } });
    T.fill($("ghForm"), ui.nodes, el("p", { class: "hint", id: "ghGeo" }), el("button", { class: "primary", id: "ghSave", type: "submit" }, t("gh.save")));
  }
  const sorted = (c) => JSON.stringify(Object.entries(c).sort()), same = () => sorted(S.cfg) === sorted(S.saved);
  function note() { $("ghNote").textContent = S.draft ? t("gh.draft") : !same() ? t("gh.unsaved2") : S.isSaved ? "" : t("gh.first"); }
  function take(r) { S.cfg = { ...r.config }; S.saved = { ...r.config }; S.isSaved = r.saved; }

  async function save() {
    clearTimeout(S.timer);
    try {
      const r = await T.busy("busy.gh", () => api(`/plots/${S.plot}/greenhouse`, { method: "PUT", body: S.cfg }));
      take(r); S.base = null; S.draft = false; T.invalidate(); state.advice = null;
      for (const [n, tab] of Object.entries(T.tabs)) if (n !== "climate") tab.built = false;
      await T.reloadTree(state.fid || "plot:" + S.plot); form(); note(); await run(); T.say(t("gh.saved"), true);
    } catch (e) { T.fail(e); }
  }
  /* сервер дає погоду ділянки й рік; тиждень далі рахує браузер */
  async function run() {
    const seq = ++S.seq, year = S.view === "year";
    document.querySelectorAll("#ghView button").forEach((b) => b.classList.toggle("on", b.dataset.v === S.view));
    $("ghFromBox").hidden = $("ghLive").hidden = year;
    const body = { config: S.cfg, start: year ? `${new Date().getFullYear()}-01-01` : S.start, days: year ? 365 : 7, field_id: state.fid || null };
    try {
      const r = await T.busy("busy.gh", () => post(`/plots/${S.plot}/greenhouse/simulate`, body));
      if (seq !== S.seq) return;
      S.last = r; T.sourceBox($("ghSrc"), r.weather_source); if (S.err) { S.err = false; T.say(""); }
      const key = body.start + body.days; if (!S.base || S.base.key !== key) S.base = { key, s: year ? r.summary : null };
      if (year) return yearView(r);
      S.wx = r.outdoor; S.times = r.hourly.time.map((x) => new Date(x)); S.labels = S.times.map((d) => d.toLocaleString(T.locale(), { weekday: "short", hour: "2-digit", minute: "2-digit" }));
      week();
    } catch (e) { if (seq === S.seq) { S.err = true; T.fail(e); } }
  }
  function geo(g) { $("ghGeo").textContent = t("gh.geo", { f: fmt(g.floor_m2, 0), v: fmt(g.volume_m3, 0), c: fmt(g.cover_m2, 0) }); }
  function week() {
    if (!S.wx || S.view !== "week" || !$("ghT")) return;
    const c = { ...S.cfg }, r = GH.simulate(S.wx, c), s = GH.summary(r, c), kc = S.wx.kc.reduce((a, b) => a + b, 0) / S.wx.kc.length;
    if (!S.base.t) { const b = GH.simulate(S.wx, S.saved); S.base.s = GH.summary(b, S.saved); S.base.t = b.t; }   // «було» — збережена теплиця
    geo(r.geometry); G.kpis($("ghKpi"), s, S.base.s, c); G.advice($("ghAdvice"), GH.advice(s, c)); $("ghRhTitle").textContent = t("gh.ch.rh");
    S.v.show({ cfg: c, r, labels: S.labels, hours: S.times.map((d) => d.getHours()), growth: Math.max(0.05, Math.min(1, (kc - 0.2) / 0.95)), start: S.times.findIndex((d) => d.getHours() === 14) });
    G.hourCharts(["ghT", "ghRh"], r, S.labels, c, S.v.hour(), (i) => S.v.go(i), same() ? null : S.base.t);
  }
  const live = G.perFrame(week);
  function yearView(r) {
    const c = T.css, D = r.daily, labels = D.map((x) => T.date(x.date)), heat = r.config.heating;
    geo(r.geometry); G.kpis($("ghKpi"), r.summary, S.base.s, r.config); G.advice($("ghAdvice"), r.advice); $("ghRhTitle").textContent = t(heat ? "gh.ch.heatd" : "gh.ch.rh");
    G.chart("ghT", { type: "line", data: { labels, datasets: [...G.band(labels.length), G.line(t("gh.ch.max"), D.map((x) => x.t_max), c("--warn"), { borderWidth: 1.4 }), G.line(t("gh.ch.min"), D.map((x) => x.t_min), c("--water"), { borderWidth: 1.4 }), G.line(t("gh.ch.out"), D.map((x) => x.t_out), c("--void"), { borderWidth: 1, borderDash: [4, 3] })] }, options: G.opts() });
    G.chart("ghRh", { type: "line", data: { labels, datasets: heat ? [G.line(t("gh.ch.heatd"), D.map((x) => x.heat_kwh_m2), c("--warn"), { fill: true, backgroundColor: c("--warn") + "33" })] : [G.line(t("gh.ch.rhin"), D.map((x) => x.rh), c("--water"))] }, options: G.opts(heat ? { min: 0 } : { min: 0, max: 100 }) });
  }

  async function show() {
    if (S.plot !== state.plotId || !S.cfg) { S.plot = state.plotId; S.base = null; S.wx = null; S.draft = false; take(await api(`/plots/${S.plot}/greenhouse`)); }
    const d = G.draft.get(); if (d) { for (const k of Object.keys(S.cfg)) if (k in d) S.cfg[k] = d[k]; S.draft = true; G.draft.set(null); }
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
