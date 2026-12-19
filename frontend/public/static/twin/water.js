/* Вкладка «Вода і сценарії»: водний баланс за сезон (HydroBrain + рослина) і стратегії поливу «що якщо». */
"use strict";
(function () {
  const { $, el, t, post, state, fmt } = T;
  T.L({
    "w.title": ["Вода за сезон", "Water over the season"], "w.running": ["Сезон триває.", "The season is running."], "w.finished": ["Сезон завершено.", "The season is over."],
    "w.projection": ["Сезон ще не почався — показано очікуваний хід на кліматі.", "The season has not started — the expected course on climate is shown."],
    "w.rain": ["опади", "rain"], "w.gauge": ["опади (дощомір: {n})", "rain (gauge: {n})"], "w.irr": ["полив за журналом", "irrigation (journal)"],
    "w.et": ["сумарне випаровування", "evapotranspiration"], "w.tratio": ["транспірація від можливої", "transpiration of potential"],
    "w.stress": ["зі стресом (Ks < 0.8)", "with stress (Ks < 0.8)"], "w.losses": ["втрати: дренаж + стік", "losses: drainage + runoff"], "w.aw_now": ["доступної води наприкінці", "available water at the end"],
    "w.aw": ["Доступна вода, %", "Available water, %"], "w.thr": ["Межа стресу", "Stress threshold"], "w.sensor": ["Показ датчика (≈ % доступної)", "Sensor reading (≈ % available)"],
    "w.rain_mm": ["Дощ, мм", "Rain, mm"], "w.irr_mm": ["Полив, мм", "Irrigation, mm"], "w.aw_axis": ["% доступної води", "% available water"], "w.mm_day": ["мм за добу", "mm per day"],
    "w.theta_obs": ["Показ датчика θ, м³/м³", "Sensor θ, m³/m³"], "w.theta_pred": ["Прогноз моделі до цього показу", "Model forecast before the reading"],
    "w.sc": ["Сценарії поливу «що якщо»", "“What if” irrigation scenarios"],
    "w.sc_hint": ["Ті самі фізика й рослина, різні стратегії: за порадою, за розкладом, без поливу (і фактичний полив для завершеного сезону). Майбутнє — кілька років клімату.", "Same physics and plant, different strategies: follow advice, fixed schedule, no irrigation (and the actual irrigation for a finished season). The future uses several climate years."],
    "w.horizon": ["Горизонт, діб (порожньо — до кінця)", "Horizon, days (empty — to the end)"], "w.sched_mm": ["Розклад: мм за раз", "Schedule: mm each time"],
    "w.sched_every": ["кожні … діб", "every … days"], "w.run": ["Порівняти стратегії", "Compare strategies"], "busy.sc": ["Прокручую стратегії на кількох погодах (до хвилини)…", "Running strategies on several weathers (up to a minute)…"],
    "w.retro": ["РЕТРОСПЕКТИВА завершеного сезону на фактичній погоді.", "RETROSPECTIVE of the finished season on the actual weather."],
    "w.forecast": ["Прогноз {a}–{b}.", "Forecast {a}–{b}."],
    "strat.actual": ["Як було (журнал)", "As it was (journal)"], "strat.advice": ["За порадою", "Follow advice"], "strat.schedule": ["За розкладом", "Fixed schedule"], "strat.nothing": ["Без поливу", "No irrigation"],
    "w.c_strat": ["Стратегія", "Strategy"], "w.c_irr": ["Полив, мм", "Irrigation, mm"], "w.c_n": ["Поливів", "Irrigations"], "w.c_stress": ["Діб стресу", "Stress days"],
    "w.c_loss": ["Втрати, мм", "Losses, mm"], "w.c_yield": ["Урожай, т/га (сирий)", "Yield, t/ha (fresh)"], "w.c_bio": ["Біомаса, т/га", "Biomass, t/ha"],
    "w.sc_note": ["★ — найбільший урожай (за рівного — менше води). У дужках — розкид між роками погоди. Урожай — модельна оцінка: це порівняння стратегій, а не обіцянка.",
      "★ — the highest yield (if equal — less water). In brackets — spread between weather years. Yield is a model estimate: a comparison of strategies, not a promise."],
  });

  function build(main) {
    main.className = "tab one";
    main.append(
      el("section", {}, el("h2", {}, t("w.title")), el("p", { class: "source", id: "wSrc", hidden: true }), el("div", { class: "cards", id: "wCards" }),
        el("div", { class: "chart-box tall" }, el("canvas", { id: "wChart" })), el("div", { class: "chart-box", id: "thetaBox", hidden: true }, el("canvas", { id: "thetaChart" }))),
      el("section", {}, el("h2", {}, t("w.sc")), el("p", { class: "hint" }, t("w.sc_hint")),
        el("div", { class: "row" }, T.field("scH", t("w.horizon"), el("input", { id: "scH", type: "number", min: 1, max: 240 })),
          T.field("scMm", t("w.sched_mm"), el("input", { id: "scMm", type: "number", value: 20, min: 1 })),
          T.field("scEvery", t("w.sched_every"), el("input", { id: "scEvery", type: "number", value: 5, min: 1 })),
          el("div", { class: "btns" }, el("button", { class: "primary", onclick: scenarios }, t("w.run")))),
        el("p", { class: "source", id: "scSrc", hidden: true }), el("div", { id: "scTable" }), el("div", { class: "chart-box tall", id: "scBox", hidden: true }, el("canvas", { id: "scChart" }))));
  }

  async function show() {
    const s = await T.season(); if (!s) return;
    const w = s.water, c = T.css, tot = s.totals;
    const status = { running: "w.running", finished: "w.finished", projection: "w.projection" }[s.status];
    T.sourceBox($("wSrc"), s.weather_source, t(status));
    T.fill($("wCards"),
      T.kpi(`${fmt(tot.rain, 0)} ${t("unit.mm")}`, s.gauge_used ? t("w.gauge", { n: s.gauge_used }) : t("w.rain")),
      T.kpi(`${fmt(tot.irr, 0)} ${t("unit.mm")}`, t("w.irr")), T.kpi(`${fmt(tot.et, 0)} ${t("unit.mm")}`, t("w.et")),
      T.kpi(`${fmt(100 * tot.t / Math.max(tot.tpot, 1e-6), 0)}%`, t("w.tratio")),
      T.kpi(T.days(w.ks.filter((k) => k < 0.8).length), t("w.stress")),
      T.kpi(`${fmt(tot.dp + tot.ro, 0)} ${t("unit.mm")}`, t("w.losses")), T.kpi(`${fmt(w.aw_pct[w.aw_pct.length - 1], 0)}%`, t("w.aw_now")));
    const thr = w.raw.map((r, i) => 100 * (1 - r / Math.max(w.taw[i], 1e-6)));
    const idx = new Map(w.date.map((d, i) => [d, i])), pts = new Array(w.date.length).fill(null);
    for (const x of s.sensors) { const i = idx.get(x.time.slice(0, 10)); if (i != null && x.theta_obs != null) pts[i] = Math.max(-10, Math.min(120, 100 * (x.theta_obs - s.theta_wp) / (s.theta_fc - s.theta_wp))); }
    T.chart("wChart", { data: { labels: w.date.map(T.date), datasets: [
      { type: "line", label: t("w.aw"), data: w.aw_pct, borderColor: c("--water"), borderWidth: 2.2, pointRadius: 0, yAxisID: "y" },
      { type: "line", label: t("w.thr"), data: thr, borderColor: c("--warn"), borderDash: [6, 4], borderWidth: 1.2, pointRadius: 0, yAxisID: "y" },
      { type: "line", label: t("w.sensor"), data: pts, showLine: false, pointRadius: 3.5, pointBackgroundColor: c("--soil"), borderColor: c("--soil"), yAxisID: "y" },
      { type: "bar", label: t("w.rain_mm"), data: w.rain, backgroundColor: c("--water") + "66", yAxisID: "y2" },
      { type: "bar", label: t("w.irr_mm"), data: w.irr, backgroundColor: c("--ok") + "aa", yAxisID: "y2" }] },
      options: { scales: { x: { ticks: { maxTicksLimit: 12 }, grid: { display: false } }, y: { min: 0, suggestedMax: 100, title: { display: true, text: t("w.aw_axis") } },
        y2: { position: "right", min: 0, suggestedMax: 60, grid: { display: false }, title: { display: true, text: t("w.mm_day") } } } } });
    const sens = s.sensors.filter((x) => x.theta_obs != null);
    $("thetaBox").hidden = !sens.length;
    if (sens.length) T.chart("thetaChart", { type: "line", data: { labels: sens.map((x) => T.date(x.time) + (x.depth_cm ? ` ${x.depth_cm}cm` : "")), datasets: [
      { label: t("w.theta_obs"), data: sens.map((x) => x.theta_obs), borderColor: c("--soil"), showLine: false, pointRadius: 3 },
      { label: t("w.theta_pred"), data: sens.map((x) => x.theta_pred), borderColor: c("--water"), borderWidth: 1.5, pointRadius: 0 }] },
      options: { scales: { x: { ticks: { maxTicksLimit: 10 }, grid: { display: false } }, y: { title: { display: true, text: "θ, m³/m³" } } } } });
  }

  const rng = (x, d = 0) => (!x ? "—" : x.lo === x.hi ? fmt(x.med, d) : `${fmt(x.med, d)} (${fmt(x.lo, d)}–${fmt(x.hi, d)})`);
  async function scenarios() {
    try {
      const body = { horizon_days: $("scH").value ? +$("scH").value : null, schedule_mm: +$("scMm").value, schedule_every_days: +$("scEvery").value };
      const r = await T.busy("busy.sc", () => post(`/seasons/${state.fid}/scenarios`, body));
      T.sourceBox($("scSrc"), r.weather_source, r.mode === "retrospective" ? t("w.retro") : t("w.forecast", { a: T.date(r.t0), b: T.date(r.t1) }));
      const best = r.strategies.filter((s) => s.id !== "actual").reduce((a, b) => {
        const ya = (a.yield_dry || {}).med ?? 0, yb = (b.yield_dry || {}).med ?? 0;
        return yb > ya * 1.02 || (Math.abs(yb - ya) <= ya * 0.02 && (b.irr_mm || {}).med < (a.irr_mm || {}).med) ? b : a;
      });
      T.fill($("scTable"), el("div", { class: "tbl-wrap" }, el("table", {},
        el("tr", {}, ["w.c_strat", "w.c_irr", "w.c_n", "w.c_stress", "w.c_loss", r.yield_reaches_end ? "w.c_yield" : "w.c_bio"].map((k, i) => el("th", { class: i ? "num" : null }, t(k)))),
        r.strategies.map((s) => el("tr", { class: s === best ? "best" : null }, el("td", {}, t("strat." + s.id) + (s === best ? " ★" : "")),
          el("td", { class: "num" }, rng(s.irr_mm)), el("td", { class: "num" }, rng(s.n_irr)), el("td", { class: "num" }, rng(s.stress_days)),
          el("td", { class: "num" }, rng(s.losses_mm)), el("td", { class: "num" }, r.yield_reaches_end ? rng(s.yield_fresh || s.yield_dry, 1) : rng(s.biomass, 1)))))),
        el("p", { class: "hint" }, t("w.sc_note")));
      $("scBox").hidden = false;
      const c = T.css, cols = [c("--ok"), c("--water"), c("--pump"), c("--warn")];
      T.chart("scChart", { type: "line", data: { labels: r.strategies[0].aw_series.dates.map(T.date), datasets: r.strategies.flatMap((s, k) => {
        const col = cols[k % cols.length], a = s.aw_series;
        return [{ label: t("strat." + s.id), data: a.med, borderColor: col, borderWidth: 2, pointRadius: 0 },
          ...(a.lo.join() !== a.hi.join() ? [{ label: "_lo" + k, data: a.lo, borderWidth: 0, pointRadius: 0, fill: false },
            { label: "_hi" + k, data: a.hi, borderWidth: 0, pointRadius: 0, backgroundColor: col + "22", fill: "-1" }] : [])];
      }) }, options: { scales: { x: { ticks: { maxTicksLimit: 10 }, grid: { display: false } }, y: { min: 0, suggestedMax: 100, title: { display: true, text: t("w.aw_axis") } } },
        plugins: { legend: { labels: { color: c("--text"), filter: (i) => !i.text.startsWith("_") } } } } });
    } catch (e) { T.fail(e); }
  }

  T.tab("water", { build, show });
})();
