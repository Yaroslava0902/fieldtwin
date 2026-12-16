/* Вкладка «Огляд» — головна сторінка поля: стан зараз, що робити сьогодні, швидкі записи, на що звернути увагу.
   Деталі — на інших вкладках; тут лише те, що потрібно щодня, і кнопки, що ведуть далі. */
"use strict";
(function () {
  const { $, el, t, api, post, state, fmt } = T;
  T.L({
    "ov.water": ["Вода в ґрунті зараз", "Soil water now"], "ov.aw": ["доступної води в кореневій зоні", "of available water in the root zone"],
    "ov.aw_hint": ["Нижче {p}% рослина починає страждати від нестачі води.", "Below {p}% the plant starts to suffer from water shortage."],
    "ov.today": ["Що робити сьогодні", "What to do today"], "ov.get": ["Отримати пораду поливу", "Get irrigation advice"],
    "ov.adv_more": ["Детально — вкладка «Полив»", "Details — Irrigation tab"],
    "ov.act.irrigate_now": ["Поливати зараз", "Irrigate now"], "ov.act.postpone": ["Відкласти полив", "Postpone irrigation"],
    "ov.act.no_irrigation": ["Не поливати", "Do not irrigate"], "ov.act.measure": ["Спершу виміряйте вологість", "Measure moisture first"],
    "ov.mm": ["{mm} мм (= л/м²) · {m3} м³ на ділянку", "{mm} mm (= l/m²) · {m3} m³ for the plot"],
    "ov.quick": ["Швидкий запис", "Quick record"],
    "ov.plant": ["Рослина", "Plant"], "ov.stage": ["Фаза", "Stage"], "ov.day": ["{d}-й день сезону", "day {d} of the season"],
    "ov.yield": ["Очікуваний урожай", "Expected yield"], "ov.cover": ["Покрив листям", "Leaf cover"],
    "ov.alerts": ["На що звернути увагу", "Worth your attention"], "ov.all_ok": ["Усе гаразд — нічого термінового.", "All good — nothing urgent."],
    "ov.al.frost_killed": ["Рослини загинули від морозу {d}.", "The plants were killed by frost on {d}."],
    "ov.al.frost": ["Заморозки пошкодили листя ({n} діб).", "Frosts damaged the leaves ({n} days)."],
    "ov.al.anoms": ["ML помітив підозрілі місця в даних: {n}.", "ML spotted suspicious data points: {n}."],
    "ov.al.ask": ["Параметрів, які варто уточнити: {n}.", "Parameters worth refining: {n}."],
    "ov.al.stress": ["Днів водного стресу в сезоні: {n}.", "Water-stress days this season: {n}."],
    "ov.al.calendar": ["Дата сівби поза типовим вікном — перевірте календар.", "The sowing date is outside the typical window — check the calendar."],
    "ov.al.no_sensor": ["Немає показів датчика: порада спирається лише на модель. Один показ на тиждень помітно її уточнює.",
      "No sensor readings: the advice relies on the model only. One reading a week improves it noticeably."],
    "ov.recent": ["Останні записи", "Recent records"], "ov.no_recent": ["Ще немає записів — почніть зі швидкого запису вище.", "No records yet — start with a quick record above."],
    "ov.status.projection": ["прогноз (сезон ще не почався)", "projection (season not started)"], "ov.status.running": ["сезон триває", "season in progress"],
    "ov.status.finished": ["сезон завершено", "season finished"],
    "ov.go": ["Відкрити", "Open"], "ov.details": ["Детальніше", "Details"],
  });

  function build(main) {
    main.className = "tab ov";
    main.append(
      el("section", { class: "full ov-head" },
        el("div", {}, el("h2", { id: "ovTitle" }), el("p", { class: "hint", id: "ovSub" })),
        el("div", { class: "ov-quick" }, el("b", {}, t("ov.quick")),
          el("div", { class: "btns" },
            el("button", { onclick: () => quickIrr() }, "💧 " + t("kind.irrigation")),
            el("button", { onclick: () => T.quickEntry("sensor", { depth_cm: 20 }) }, "📏 " + t("kind.sensor")),
            el("button", { onclick: () => T.quickEntry("rain") }, "🌧 " + t("kind.rain")),
            el("button", { onclick: () => T.quickEntry("health") }, "🩺 " + t("kind.health")),
            el("button", { onclick: () => T.quickEntry("frost") }, "❄ " + t("kind.frost")),
            el("button", { onclick: () => T.quickEntry("note") }, "📝 " + t("kind.note"))))),
      el("section", { class: "ov-water" }, el("h2", {}, t("ov.water")), el("div", { id: "ovWater" }),
        el("div", { class: "chart-box sm" }, el("canvas", { id: "ovChart" }))),
      el("section", {}, el("h2", {}, t("ov.today")), el("div", { id: "ovAdvice" },
        el("button", { class: "primary", id: "ovGet", onclick: advice }, t("ov.get")))),
      el("section", {}, el("h2", {}, t("ov.plant")), el("div", { id: "ovPlant" }),
        el("button", { class: "link", onclick: () => T.openTab("plant") }, t("ov.details") + " →")),
      el("section", {}, el("h2", {}, t("ov.alerts")), el("ul", { class: "ov-alerts", id: "ovAlerts" })),
      el("section", { class: "full" }, el("h2", {}, t("ov.recent")), el("ul", { class: "ov-recent", id: "ovRecent" }),
        el("button", { class: "link", onclick: () => T.openTab("journal") }, t("hb.j.all"))));
  }

  function quickIrr() {
    const a = state.advice && state.advice.field_id === state.fid && state.advice.amount;
    const mm = a && (state.adviceMm ?? a.gross_mm);
    return T.quickEntry("irrigation", mm ? { amount_mm: Math.round(mm * 2) / 2 } : {}, a && a.gross_mm ? { recommended_mm: a.gross_mm } : {});
  }

  async function advice() {
    const btn = $("ovGet"); if (btn) btn.disabled = true;
    try {
      state.advice = await T.busy("busy.advice", () => post(`/seasons/${state.fid}/advice`, {}));
      renderAdvice(state.advice);
    } catch (e) { T.fill($("ovAdvice"), el("p", { class: "err" }, T.errText(e))); }
  }
  function renderAdvice(r) {
    const am = r.amount || {};
    const cls = { irrigate_now: "now", postpone: "later", no_irrigation: "ok", measure: "measure" }[r.action] || "";
    const area = (state.ovInfo && state.ovInfo.area_m2) || 0;
    T.fill($("ovAdvice"),
      el("div", { class: "ov-verdict " + cls }, el("b", {}, t("ov.act." + r.action)),
        am.gross_mm ? el("span", {}, t("ov.mm", { mm: fmt(am.gross_mm, 1), m3: fmt(am.gross_mm * area / 1000, 2) })) : null,
        r.when_local && r.action === "postpone" ? el("span", {}, t("hb.when.at", { t: r.when_local })) : null),
      el("p", { class: "hint" }, T.lang() === "en" ? "" : String(r.summary || r.headline || "").slice(0, 260)),
      el("div", { class: "btns" }, am.gross_mm ? el("button", { class: "primary", onclick: quickIrr }, "💧 " + t("hb.i.rec")) : null,
        el("button", { class: "link", onclick: () => T.openTab("irrigation") }, t("ov.adv_more") + " →")));
  }

  async function show() {
    const [S, info, entries] = await Promise.all([T.season(), api(`/seasons/${state.fid}`), api(`/seasons/${state.fid}/journal`)]);
    state.ovInfo = info;
    const plot = info.plot || {}, icon = T.KIND_ICON[plot.kind || "field"] || "";
    $("ovTitle").textContent = `${icon} ${plot.name} · ${T.cropName(info.crop)} · ${info.year}` + (info.meta && info.meta.name ? ` · ${info.meta.name}` : "");
    const days = Math.max(0, Math.round((Date.now() - new Date(S.sowing)) / 864e5));
    $("ovSub").textContent = [t("ov.status." + S.status), S.status === "running" ? t("ov.day", { d: String(days) }) : null,
      info.area_m2 ? `${fmt(info.area_m2, 0)} м²` : null].filter(Boolean).join(" · ");
    // вода зараз
    const w = S.water, n = w.date.length, aw = w.aw_pct[n - 1], raw = w.raw[n - 1], taw = w.taw[n - 1];
    const thr = taw > 0 ? 100 * (1 - raw / taw) : 50;
    const col = aw >= thr + 15 ? "good" : aw >= thr ? "mid" : "bad";
    T.fill($("ovWater"), el("div", { class: "ov-big " + col }, el("b", {}, fmt(aw, 0) + "%"), el("span", {}, t("ov.aw"))),
      el("div", { class: "ov-bar" }, el("i", { style: `width:${Math.max(0, Math.min(100, aw))}%` }), el("u", { style: `left:${thr}%` })),
      el("p", { class: "hint" }, t("ov.aw_hint", { p: fmt(thr, 0) })));
    const k = Math.max(0, n - 21), c = T.css;
    T.chart("ovChart", { type: "bar", data: { labels: w.date.slice(k).map(T.date), datasets: [
      { type: "line", label: t("ov.aw"), data: w.aw_pct.slice(k), borderColor: c("--water"), borderWidth: 2, pointRadius: 0, yAxisID: "y" },
      { label: t("kind.rain"), data: w.rain.slice(k), backgroundColor: c("--water") + "66", yAxisID: "y2" },
      { label: t("kind.irrigation"), data: w.irr.slice(k), backgroundColor: c("--leaf") + "99", yAxisID: "y2" }] },
      options: { plugins: { legend: { display: false } }, scales: { x: { ticks: { maxTicksLimit: 7 }, grid: { display: false } },
        y: { min: 0, max: 100, title: { display: true, text: "%" } }, y2: { position: "right", min: 0, grid: { display: false }, title: { display: true, text: t("unit.mm") } } } } });
    // рослина
    const sm = S.plant.summary, y = sm.yield_fresh_t_ha ?? sm.yield_dry_t_ha;
    T.fill($("ovPlant"), el("div", { class: "kpis" },
      T.kpi(t("stage." + sm.stage), t("ov.stage")), T.kpi(fmt(100 * sm.cc, 0) + "%", t("ov.cover")),
      sm.perennial ? null : T.kpi(`${fmt(y, 1)} ${t("unit.tha")}`, t("ov.yield"))));
    // увага
    const al = [];
    const fr = sm.frost || {};
    if (fr.killed_on) al.push(["bad", t("ov.al.frost_killed", { d: T.dateFull(fr.killed_on) }), "plant"]);
    else if (fr.days) al.push(["warn", t("ov.al.frost", { n: String(fr.days) }), "plant"]);
    if (!entries.some((e) => e.kind === "sensor" && e.status === "active")) al.push(["info", t("ov.al.no_sensor"), null, () => T.quickEntry("sensor", { depth_cm: 20 })]);
    if (sm.stress_days > 5) al.push(["warn", t("ov.al.stress", { n: String(sm.stress_days) }), "water"]);
    if (info.meta && info.meta.calendar && info.meta.calendar.level === "warn") al.push(["warn", t("ov.al.calendar"), "params"]);
    try {
      const [ins, pr] = await Promise.all([state.insights ? Promise.resolve(state.insights) : api(`/seasons/${state.fid}/insights`), api(`/seasons/${state.fid}/progress`)]);
      state.insights = ins;
      if (ins.anomalies && ins.anomalies.length) al.push(["warn", t("ov.al.anoms", { n: String(ins.anomalies.length) }), "journal"]);
      const ask = (pr.steps || []).find((s) => s.key === "params");
      if (ask && ask.ask) al.push(["info", t("ov.al.ask", { n: String(ask.ask) }), "params"]);
    } catch (_) { /* ML-блок необов'язковий */ }
    T.fill($("ovAlerts"), al.length ? al.map(([lv, txt, tab, fn]) => el("li", { class: lv }, txt, " ",
      tab ? el("button", { class: "link", onclick: () => T.openTab(tab) }, t("ov.go") + " →") : fn ? el("button", { class: "link", onclick: fn }, t("ov.go") + " →") : null))
      : el("li", { class: "ok" }, t("ov.all_ok")));
    // останні записи
    const recent = entries.filter((e) => e.status === "active").slice(-6).reverse();
    T.fill($("ovRecent"), recent.length ? recent.map((e) => el("li", {}, el("time", {}, T.dateTime(e.time)), el("b", {}, t("kind." + e.kind)), " ", T.describeEntry ? T.describeEntry(e) : ""))
      : el("li", { class: "hint" }, t("ov.no_recent")));
    if (state.advice && state.advice.field_id === state.fid) renderAdvice(state.advice);
  }

  T.tab("overview", { build, show });
})();
