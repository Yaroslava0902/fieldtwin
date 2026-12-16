/* Вкладка «Калібрування»: експеримент A/B/C/D на відкладених показах датчика, застосування θFC/θWP, історія. */
"use strict";
(function () {
  const { $, el, t, api, post, state, fmt } = T;
  T.L({
    "k.title": ["Калібрування води з вимірюваним ефектом", "Water calibration with a measured effect"],
    "k.about": ["Покази датчика ділимо за часом: перші ~70 % — навчання, решта — перевірка. Порівнюємо чотири варіанти на тих самих відкладених показах — так видно, чи дані поля справді роблять двійник точнішим.",
      "Sensor readings are split in time: the first ~70 % train, the rest test. Four variants are compared on the same held-out readings — this shows whether the field data really make the twin more accurate."],
    "k.run": ["Запустити експеримент", "Run the experiment"], "busy.exp": ["Експеримент: ~20 прогонів сезону (до хвилини)…", "Experiment: ~20 season replays (up to a minute)…"],
    "var.A": ["Лише фізика", "Physics only"], "var.B": ["Фізика + асиміляція датчика", "Physics + sensor assimilation"], "var.C": ["+ калібрування параметрів", "+ parameter calibration"], "var.D": ["+ ML-поправка залишків", "+ ML residual correction"],
    "k.split": ["Навчання: {a} показів, перевірка: {b} (з {d}).", "Training: {a} readings, test: {b} (from {d})."],
    "k.variant": ["Варіант", "Variant"], "k.next": ["Наступний вимір: RMSE", "Next reading: RMSE"], "k.mae": ["MAE", "MAE"], "k.bias": ["зсув", "bias"], "k.open": ["Без нових вимірів: RMSE", "No new readings: RMSE"],
    "k.units": ["Похибки в м³/м³ (0.01 = 1 % об'ємної вологості). «Наступний вимір» — як двійник працює щодня; «без нових вимірів» — прогноз усього перевірочного періоду лише з навчальних даних.",
      "Errors in m³/m³ (0.01 = 1 % volumetric moisture). “Next reading” is how the twin works day to day; “no new readings” forecasts the whole test period from training data only."],
    "k.gain": ["Найкращий варіант ({v}) точніший за «лише фізику» на {p} %.", "The best variant ({v}) is {p} % more accurate than physics only."],
    "k.params": ["Підібрані параметри (варіант C)", "Fitted parameters (variant C)"], "k.ref": ["Довідник", "Reference"], "k.fit": ["Підібрано", "Fitted"],
    "k.fc": ["θFC, польова вологоємність", "θFC, field capacity"], "k.wp": ["θWP, в'янення", "θWP, wilting point"], "k.kt": ["Поправка транспірації", "Transpiration factor"],
    "k.replays": ["Підбір: {n} прогонів сезону; похибка на навчальній частині {a} → {b}.", "Fitting: {n} season replays; training error {a} → {b}."],
    "k.ml_on": ["ML-поправка: увімкнено — ", "ML correction: on — "], "k.ml_off": ["ML-поправка: вимкнено — ", "ML correction: off — "],
    "msg.ml_helps_cv": ["зменшує похибку на перехресній перевірці навчальної частини", "reduces the error in cross-validation on the training part"],
    "msg.ml_no_gain_cv": ["не зменшує похибку на перехресній перевірці (лишається варіант C)", "does not reduce the cross-validated error (variant C stays)"],
    "msg.ml_too_few": ["замало навчальних показів для ML (потрібно щонайменше 9)", "too few training readings for ML (at least 9 needed)"],
    "msg.calibration_better": ["Калібровані параметри точніші на відкладених даних — їх варто застосувати до поля.", "The calibrated parameters are more accurate on held-out data — worth applying to the field."],
    "msg.calibration_not_better": ["Калібровані параметри НЕ кращі за просту асиміляцію на відкладених даних (перенавчання або параметри не визначаються з цих даних) — лишаємо довідникові, фільтр Калмана впорається сам.",
      "The calibrated parameters are NOT better than plain assimilation on held-out data (overfitting or the data do not identify them) — keep the reference values; the Kalman filter copes."],
    "k.apply": ["Застосувати θFC/θWP до поля", "Apply θFC/θWP to the field"], "k.apply_off": ["Вимкнено: калібрування не покращило перевірку", "Disabled: calibration did not improve the test"],
    "k.applied": ["θFC/θWP оновлено; стан перераховано з журналу.", "θFC/θWP updated; the state is recomputed from the journal."], "busy.apply": ["Застосовую…", "Applying…"],
    "k.sA": ["A. Лише фізика", "A. Physics only"], "k.sB": ["B. + асиміляція (лише навчальні покази)", "B. + assimilation (training readings only)"], "k.sC": ["C. + калібрування", "C. + calibration"],
    "k.otr": ["Покази: навчання", "Readings: training"], "k.ote": ["Покази: перевірка", "Readings: test"], "k.axis": ["θ на глибині {d} см, м³/м³", "θ at {d} cm, m³/m³"],
    "k.hist": ["Історія калібрувань", "Calibration history"], "k.none": ["Ще не було калібрувань.", "No calibrations yet."], "k.when": ["Коли", "When"], "k.what": ["Що", "What"], "k.res": ["Результат", "Result"],
    "k.active": ["Діє", "Active"], "k.plant": ["рослина", "plant"], "k.water": ["вода (експеримент)", "water (experiment)"], "k.yes": ["так", "yes"],
  });
  function build(main) {
    main.append(el("section", { class: "full" }, el("h2", {}, t("k.title")), el("p", {}, t("k.about")),
      el("button", { class: "primary", onclick: run }, t("k.run")), el("p", { class: "source", id: "kSrc", hidden: true }), el("div", { id: "kOut" }),
      el("div", { class: "chart-box tall", id: "kBox", hidden: true }, el("canvas", { id: "expChart" }))),
      el("section", { class: "full" }, el("h2", {}, t("k.hist")), el("div", { id: "kHist" })));
  }
  async function run() {
    try { render(await T.busy("busy.exp", () => post(`/seasons/${state.fid}/experiment`))); await history(); } catch (e) { T.fail(e); }
  }
  function render(r) {
    T.sourceBox($("kSrc"), r.weather_source, t("k.split", { a: r.n_train, b: r.n_test, d: T.date(r.split) }));
    const c = r.calibrated;
    T.fill($("kOut"), el("div", { class: "tbl-wrap" }, el("table", {}, el("tr", {}, ["k.variant", "k.next", "k.mae", "k.bias", "k.open", "k.bias"].map((k, i) => el("th", { class: i ? "num" : null }, t(k)))),
      ["A", "B", "C", "D"].map((v) => { const n = r.variants[v].next || {}, o = r.variants[v].open || {};
        return el("tr", { class: v === r.best ? "best" : null }, el("td", {}, `${v}. ${t("var." + v)}` + (v === r.best ? " ★" : "")), el("td", { class: "num" }, fmt(n.rmse, 4)),
          el("td", { class: "num" }, fmt(n.mae, 4)), el("td", { class: "num" }, fmt(n.bias, 4)), el("td", { class: "num" }, fmt(o.rmse, 4)), el("td", { class: "num" }, fmt(o.bias, 4))); }))),
      el("p", { class: "hint" }, t("k.units")),
      r.improvement_vs_physics != null ? el("p", {}, el("b", {}, t("k.gain", { v: r.best, p: fmt(100 * r.improvement_vs_physics, 0) }))) : null,
      el("h3", {}, t("k.params")), el("table", {}, el("tr", {}, el("th"), el("th", { class: "num" }, t("k.ref")), el("th", { class: "num" }, t("k.fit"))),
        el("tr", {}, el("td", {}, t("k.fc")), el("td", { class: "num" }, c.base_theta_fc), el("td", { class: "num" }, c.theta_fc)),
        el("tr", {}, el("td", {}, t("k.wp")), el("td", { class: "num" }, c.base_theta_wp), el("td", { class: "num" }, c.theta_wp)),
        el("tr", {}, el("td", {}, t("k.kt")), el("td", { class: "num" }, 1), el("td", { class: "num" }, c.k_transp))),
      el("p", { class: "hint" }, t("k.replays", { n: c.replays, a: c.train_rmse_base, b: c.train_rmse })),
      el("p", {}, t(r.ml.enabled ? "k.ml_on" : "k.ml_off") + T.msg(r.ml.reason) + (r.ml.cv_rmse != null ? ` (CV: ${r.ml.cv_rmse_without} → ${r.ml.cv_rmse})` : "")),
      el("p", { class: r.apply_recommended ? "ok-note" : "warn-list" }, T.msg(r.verdict)),
      el("button", { class: "primary", disabled: !r.apply_recommended, title: r.apply_recommended ? null : t("k.apply_off"), onclick: async () => {
        try { await T.busy("busy.apply", () => post(`/seasons/${state.fid}/calibrations/${r.saved_id}/apply`)); T.invalidate(); state.advice = null; T.say(t("k.applied"), true); await history(); } catch (e) { T.fail(e); }
      } }, t("k.apply")));
    $("kBox").hidden = false;
    const s = r.series, col = T.css, labels = s.time.map(T.date), idx = new Map(s.time.map((x, i) => [x.slice(0, 10), i]));
    const tr = new Array(labels.length).fill(null), te = new Array(labels.length).fill(null), d0 = s.obs.length ? s.obs[0].depth : null;
    for (const o of s.obs) { if (o.depth !== d0) continue; const i = idx.get(o.time.slice(0, 10)); if (i != null) (o.train ? tr : te)[i] = o.theta; }
    T.chart("expChart", { type: "line", data: { labels, datasets: [
      { label: t("k.sA"), data: s.A, borderColor: col("--muted"), borderWidth: 1.5, pointRadius: 0 }, { label: t("k.sB"), data: s.B, borderColor: col("--water"), borderWidth: 2, pointRadius: 0 },
      { label: t("k.sC"), data: s.C, borderColor: col("--pump"), borderWidth: 2, borderDash: [5, 4], pointRadius: 0 },
      { label: t("k.otr"), data: tr, showLine: false, pointRadius: 3, backgroundColor: col("--soil"), borderColor: col("--soil") },
      { label: t("k.ote"), data: te, showLine: false, pointRadius: 4, pointStyle: "triangle", backgroundColor: col("--warn"), borderColor: col("--warn") }] },
      options: { scales: { x: { ticks: { maxTicksLimit: 12 }, grid: { display: false } }, y: { title: { display: true, text: t("k.axis", { d: d0 ?? "?" }) } } } } });
  }
  async function history() {
    const list = await api(`/seasons/${state.fid}/calibrations`);
    T.fill($("kHist"), !list.length ? el("p", { class: "hint" }, t("k.none")) : el("table", {}, el("tr", {}, ["k.when", "k.what", "k.res", "k.active"].map((k) => el("th", {}, t(k)))),
      list.map((c) => el("tr", {}, el("td", {}, T.dateTime(c.created_at)), el("td", {}, t(c.kind === "plant" ? "k.plant" : "k.water")),
        el("td", {}, c.kind === "plant" ? `×${c.data.speed} / ×${c.data.ccx_mult} / WP ×${c.data.wp_mult}` : `${c.data.best}; θFC ${c.data.calibrated.theta_fc}, θWP ${c.data.calibrated.theta_wp}`),
        el("td", {}, c.active ? t("k.yes") : "—")))));
  }
  T.tab("calib", { build, show: history });
})();
