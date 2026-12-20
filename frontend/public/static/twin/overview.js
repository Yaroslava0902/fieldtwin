/* «Сьогодні» — головний екран двійника. Зміст залежить від пори: сезон триває — що робити зараз; завершений — підсумок і
   наступний крок; ще не почався — чого чекати. Без ділянок — вибір, з чого почати, і приклад. */
"use strict";
(function () {
  const { $, el, t, api, post, state, fmt } = T;
  T.L({
    "ov.water": ["Вода в ґрунті", "Soil water"], "ov.aw": ["доступної води біля коренів", "of available water at the roots"],
    "ov.aw_ok": ["Води достатньо. Рослина почне потерпати нижче {p}%.", "Enough water. The plant starts to suffer below {p}%."],
    "ov.aw_low": ["Це нижче межі {p}%: рослині вже бракує води.", "Below the {p}% limit: the plant is already short of water."],
    "ov.today": ["Що робити", "What to do"], "ov.wait": ["Рахую пораду за погодою на 72 години…", "Working out the advice from the 72-hour weather…"],
    "ov.adv_more": ["Чому так і план на тиждень", "Why, and the weekly plan"],
    "ov.act.irrigate_now": ["Полийте зараз", "Irrigate now"], "ov.act.postpone": ["Полив можна відкласти", "Irrigation can wait"],
    "ov.act.skip": ["Поливати не треба", "No irrigation needed"], "ov.act.measure": ["Спершу виміряйте вологість ґрунту", "Measure soil moisture first"],
    "ov.mm": ["{mm} мм, тобто {l} на всю ділянку", "{mm} mm, i.e. {l} for the whole plot"], "ov.litres": ["{n} л", "{n} l"], "ov.m3": ["{n} м³", "{n} m³"],
    "ov.quick": ["Записати", "Record"], "ov.more": ["Інше…", "Other…"],
    "ov.plant": ["Рослина", "Plant"], "ov.day": ["{d}-й день сезону", "day {d} of the season"],
    "ov.yield": ["очікуваний урожай", "expected yield"], "ov.yield_done": ["урожай за моделлю", "modelled yield"], "ov.yield_fact": ["записаний урожай", "recorded yield"],
    "ov.cover": ["землі вкрито листям", "ground covered by leaves"], "ov.stage": ["фаза", "stage"], "ov.harvest": ["збирання за моделлю", "modelled harvest"],
    "ov.alerts": ["Зверніть увагу", "Worth your attention"], "ov.all_ok": ["Нічого термінового.", "Nothing urgent."],
    "ov.al.frost_killed": ["Рослини загинули від морозу {d}.", "The plants were killed by frost on {d}."],
    "ov.al.frost": ["Заморозки пошкодили листя: {n} діб.", "Frost damaged the leaves on {n} days."],
    "ov.al.anoms": ["Підозрілі місця в даних: {n}.", "Suspicious data points: {n}."],
    "ov.al.ask": ["Модель узяла типові значення для {n} параметрів. Уточніть їх.", "The model used typical values for {n} parameters. Please refine them."],
    "ov.al.stress": ["Днів, коли рослині бракувало води: {n}.", "Days when the plant was short of water: {n}."],
    "ov.al.calendar": ["Дата сівби поза типовим вікном для вашої широти.", "The sowing date is outside the typical window for your latitude."],
    "ov.al.no_sensor": ["Вологість ґрунту жодного разу не виміряна, тому порада приблизна.", "Soil moisture has never been measured, so the advice is approximate."],
    "ov.al.demo": ["Сервіси погоди не відповіли. Розрахунок іде на типовому кліматі, а не на вашому прогнозі.", "Weather services did not respond. The calculation uses a typical climate, not your forecast."],
    "ov.recent": ["Останні записи", "Recent records"], "ov.no_recent": ["Записів ще немає. Поливи, дощ і покази датчика роблять пораду точнішою.", "No records yet. Irrigation, rain and sensor readings make the advice more accurate."],
    "ov.st.projection": ["сезон ще не почався", "season not started"], "ov.st.running": ["сезон триває", "season in progress"], "ov.st.finished": ["сезон завершено", "season finished"],
    "ov.fix": ["Уточнити", "Refine"], "ov.see": ["Подивитися", "View"], "ov.measure": ["Записати показ", "Add a reading"], "ov.details": ["Детальніше", "Details"],
    "ov.sum": ["Підсумок сезону", "Season summary"], "ov.sum.rain": ["дощ", "rain"], "ov.sum.irr": ["полив", "irrigation"], "ov.sum.et": ["випарувалося", "evaporated"], "ov.sum.loss": ["втрачено зі стоком і дренажем", "lost to runoff and drainage"],
    "ov.sum.days": ["днів браку води", "days short of water"],
    "ov.les.dry": ["Урожай обмежувала вода: рослина отримала {p}% того, що могла випарувати. Перевірте, що дав би полив за порадою.", "Water limited the yield: the plant got {p}% of what it could use. Check what irrigating on advice would have given."],
    "ov.les.ok": ["Води вистачало: рослина отримала {p}% можливого. Урожай більше залежав від тепла, живлення й захисту.", "Water was sufficient: the plant got {p}% of its potential. Yield depended more on warmth, nutrition and protection."],
    "ov.les.frost": ["Сезон обірвав мороз {d}.", "Frost ended the season on {d}."],
    "ov.next": ["Що далі", "What next"], "ov.next.p": ["Записаний урожай уточнює модель, а історія культур підказує, що сіяти далі.", "A recorded yield refines the model, and the crop history suggests what to plant next."],
    "ov.next.yield": ["Записати врожай", "Record the yield"], "ov.next.crop": ["Підібрати наступну культуру", "Choose the next crop"], "ov.next.season": ["Новий сезон", "New season"], "ov.next.sc": ["Порівняти режими поливу", "Compare irrigation regimes"],
    "ov.pro": ["Чого чекати", "What to expect"], "ov.pro.p": ["Розрахунок на майбутній сезон, без поливу. Щойно сезон почнеться, тут з'явиться порада на сьогодні.", "Calculated for the coming season, without irrigation. Once the season starts, today's advice appears here."],
    "ov.pro.sow": ["сівба або висадка", "sowing or planting"], "ov.pro.prep": ["Підготуватися", "Prepare"],
    "ov.pro.prep.p": ["До початку сезону варто уточнити ґрунт, зібрати схему поливу й перевірити, чи вистачить тиску.", "Before the season, refine the soil, build the irrigation layout and check the pressure."],
    "ov.start": ["З чого почнемо?", "Where do we start?"],
    "ov.start.p": ["Двійник повторює ваше поле в розрахунку: день за днем рахує воду в ґрунті, ріст рослини й погоду. Опишіть ділянку, і він скаже, чи поливати сьогодні та якого врожаю чекати.",
      "The twin mirrors your field in calculation: day by day it tracks soil water, plant growth and weather. Describe the plot, and it tells you whether to irrigate today and what yield to expect."],
    "ov.k.field": ["Поле або город", "Field or garden"], "ov.k.field.p": ["Овочі, зернові, картопля: від грядки до гектарів", "Vegetables, grain, potatoes: from a bed to hectares"],
    "ov.k.orchard": ["Сад або виноградник", "Orchard or vineyard"], "ov.k.orchard.p": ["Вік насаджень, зимовий мороз, заморозки в цвітіння", "Plant age, winter frost, frost at flowering"],
    "ov.k.greenhouse": ["Теплиця", "Greenhouse"], "ov.k.greenhouse.p": ["Температура, вологість, провітрювання, обігрів і полив", "Temperature, humidity, ventilation, heating and irrigation"],
    "ov.demo": ["Подивитися на прикладі", "See an example"], "ov.demo.p": ["Город із томатами й теплиця посеред літа. Дату можна пересувати.", "A tomato garden and a greenhouse in mid-summer. You can move the date."],
    "busy.demo": ["Готую приклад: погода, сезон, журнал…", "Preparing the example: weather, season, journal…"],
    "demo.b": ["Приклад.", "Example."], "demo.p": ["Поливи тут вигадані. Двійник рахує так, ніби сьогодні:", "The irrigation here is invented. The twin works as if today were:"],
    "demo.back": ["← тиждень", "← week"], "demo.fwd": ["тиждень →", "week →"], "demo.day": ["Дата прикладу", "Example date"], "demo.del": ["Прибрати приклад", "Remove the example"],
    "demo.del_p": ["Видалити обидві ділянки-приклади? Ваші ділянки лишаться.", "Delete both example plots? Your own plots stay."], "demo.del_ok": ["Видалити", "Delete"],
    "ov.demo.name": ["Город (приклад)", "Garden (example)"], "ov.demo.gh": ["Теплиця (приклад)", "Greenhouse (example)"],
    "ov.noseason": ["Що росте на ділянці «{p}»?", "What grows on “{p}”?"], "ov.noseason.p": ["Додайте сезон: культуру й дату сівби.", "Add a season: the crop and the sowing date."],
  });

  const KIND_ART = {
    field: "M4 40h56M10 40c0-12 4-18 8-18s8 6 8 18M18 22v18M28 40c0-12 4-18 8-18s8 6 8 18M36 22v18M44 40c0-9 3-14 7-14s7 5 7 14M51 26v14",
    orchard: "M4 40h56M20 40V28M20 28a10 10 0 1 1 .1 0M44 40V30M44 30a9 9 0 1 1 .1 0",
    greenhouse: "M8 40V22L32 8l24 14v18ZM8 22h48M20 15v25M32 8v32M44 15v25",
  };
  const art = (k) => el("svg", { viewBox: "0 0 64 46", "aria-hidden": "true", class: "kind-art" }, el("path", { d: KIND_ART[k] }));

  /* ------------------------------------------------ порожній стан: ділянок або сезонів ще немає */
  T.emptyState = function () {
    const plot = T.currentPlot();
    if (plot) return el("section", { class: "full empty-state" }, el("h2", {}, t("ov.noseason", { p: plot.name })), el("p", { class: "hint" }, t("ov.noseason.p")),
      el("button", { class: "primary", onclick: () => T.newSeason() }, t("season.new")));
    return el("section", { class: "full start" }, el("h2", {}, t("ov.start")), el("p", {}, t("ov.start.p")),
      el("div", { class: "start-grid" }, ["field", "orchard", "greenhouse"].map((k) => el("button", { type: "button", class: "start-card", onclick: () => T.newPlot(k) }, art(k), el("b", {}, t("ov.k." + k)), el("span", {}, t(`ov.k.${k}.p`))))),
      el("div", { class: "start-demo" }, el("button", { type: "button", id: "demoBtn", onclick: () => T.demo() }, t("ov.demo")), el("span", { class: "hint" }, t("ov.demo.p"))));
  };

  /* Приклад: город і теплиця, для яких «сьогодні» 20 липня. Дату можна пересувати смугою над вкладками. */
  const demoSeasons = () => state.tree.flatMap((p) => p.seasons.filter((x) => (x.meta || {}).as_of).map((x) => ({ ...x, plot: p })));
  T.demo = async function () {
    const have = demoSeasons()[0], btn = $("demoBtn"); if (btn) btn.disabled = true;
    try {
      await T.busy("busy.demo", async () => {
        if (have) return T.reloadTree(have.field_id);
        const now = new Date(), year = now.getFullYear() - (now < new Date(now.getFullYear(), 6, 21) ? 1 : 0);
        const at = (md, h = 7) => new Date(`${year}-${md}T${String(h).padStart(2, "0")}:00:00`).toISOString(), today = { as_of: at("07-20", 9) };
        const put = (fid) => api(`/seasons/${fid}/as-of`, { method: "PUT", body: today });
        const a = await post("/plots", { name: t("ov.demo.name"), lat: 49.23, lon: 28.47, area_m2: 200, kind: "field" });
        const s = await post(`/plots/${a.id}/seasons`, { crop: "tomato", sowing_date: `${year}-05-15`, irrigation_method: "drip", mode: "beginner", inputs: {} });
        // записи йдуть до кінця літа: пізніші за «сьогодні» з'являються, коли дату пересувають уперед
        const rows = [["irrigation", "06-12", { amount_mm: 18 }], ["sensor", "06-20", { theta: 33, depth_cm: 20 }], ["irrigation", "07-02", { amount_mm: 22 }], ["irrigation", "07-11", { amount_mm: 25 }], ["phenology", "07-18", { code: "flowering" }],
          ["irrigation", "07-22", { amount_mm: 25 }], ["sensor", "07-28", { theta: 31, depth_cm: 20 }], ["irrigation", "08-04", { amount_mm: 25 }], ["irrigation", "08-16", { amount_mm: 25 }], ["irrigation", "08-28", { amount_mm: 20 }]];
        for (const [kind, md, payload] of rows) await post(`/seasons/${s.field_id}/journal`, { kind, time: at(md), payload });
        await put(s.field_id);
        const g = await post("/plots", { name: t("ov.demo.gh"), lat: 49.23, lon: 28.47, area_m2: 72, kind: "greenhouse" });
        const gs = await post(`/plots/${g.id}/seasons`, { crop: "cucumber", sowing_date: `${year}-05-01`, irrigation_method: "drip", mode: "beginner", inputs: {} });
        for (const md of ["05-10", "05-20", "05-30", "06-08", "06-16", "06-24", "07-02", "07-10", "07-18", "07-26", "08-03", "08-11", "08-19"]) await post(`/seasons/${gs.field_id}/journal`, { kind: "irrigation", time: at(md), payload: { amount_mm: md < "06-10" ? 12 : 22 } });
        await put(gs.field_id);
        await T.reloadTree(s.field_id);
      });
      refresh(); await T.openTab("overview");
    } catch (e) { T.fail(e); if ($("demoBtn")) $("demoBtn").disabled = false; }
  };
  function refresh() { T.invalidate(); state.advice = null; for (const tab of Object.values(T.tabs)) tab.built = false; }

  /* смуга прикладу: чому тут літо, перехід у часі, прибрати приклад */
  T.demoBar = function () {
    const bar = $("demoBar"), now = T.asOf(); bar.hidden = !now; if (!now) return;
    const row = demoSeasons().find((x) => x.field_id === state.fid), day = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`, cur = new Date(now);
    const lo = new Date(`${row.sowing_date || row.year + "-05-15"}T09:00:00`); lo.setDate(lo.getDate() + 4);
    const hi = new Date(Math.min(Date.now(), new Date(`${row.year}-09-30T09:00:00`)));
    const go = async (d) => {
      const x = new Date(Math.min(hi, Math.max(lo, d)));
      try { await T.busy("busy.season", async () => { await api(`/seasons/${state.fid}/as-of`, { method: "PUT", body: { as_of: x.toISOString() } }); await T.reloadTree(state.fid); }); refresh(); await T.openTab(state.tab); } catch (e) { T.fail(e); T.demoBar(); }
    };
    const step = (n) => el("button", { type: "button", class: "btn btn-ghost", disabled: n < 0 ? cur <= lo : cur >= hi, onclick: () => { const d = new Date(cur); d.setDate(d.getDate() + n); go(d); } }, t(n < 0 ? "demo.back" : "demo.fwd"));
    T.fill(bar, el("span", {}, el("b", {}, t("demo.b")), " ", t("demo.p")), el("span", { class: "demo-go" }, step(-7),
      el("input", { type: "date", id: "demoDay", "aria-label": t("demo.day"), value: day(cur), min: day(lo), max: day(hi), onchange: (e) => { if (e.target.value) go(new Date(e.target.value + "T09:00:00")); } }), step(7)),
      el("button", { type: "button", class: "link", onclick: remove }, t("demo.del")));
  };
  async function remove() {
    if (!(await T.dialog(t("demo.del"), el("p", {}, t("demo.del_p")), "demo.del_ok"))) return;
    try { for (const id of new Set(demoSeasons().map((x) => x.plot.id))) await api(`/plots/${id}`, { method: "DELETE" }); await T.reloadTree(); refresh(); await T.openTab("overview"); } catch (e) { T.fail(e); }
  }

  /* ------------------------------------------------ сезон */
  function build(main) {
    main.className = "tab ov";
    main.append(el("section", { class: "full ov-head" }, el("div", {}, el("h2", { id: "ovTitle" }), el("p", { class: "hint", id: "ovSub" })), el("div", { id: "ovQuick" })),
      el("section", { id: "ovMain" }), el("section", { id: "ovSide" }), el("section", { id: "ovPlantBox" }, el("h2", {}, t("ov.plant")), el("div", { id: "ovPlant" })),
      el("section", {}, el("h2", {}, t("ov.alerts")), el("ul", { class: "ov-alerts", id: "ovAlerts" })),
      el("section", { class: "full", id: "ovRecentBox" }, el("h2", {}, t("ov.recent")), el("ul", { class: "ov-recent", id: "ovRecent" })));
  }

  function quickIrr() {
    const a = state.advice && state.advice.field_id === state.fid && state.advice.amount, mm = a && (state.adviceMm ?? a.gross_mm);
    return T.quickEntry("irrigation", mm ? { amount_mm: Math.round(mm * 2) / 2 } : {}, a && a.gross_mm ? { recommended_mm: a.gross_mm } : {});
  }
  T.litres = (mm, area) => { const l = mm * area; return l < 1000 ? t("ov.litres", { n: fmt(l, 0) }) : t("ov.m3", { n: fmt(l / 1000, 1) }); };

  function renderAdvice(r, area) {
    const box = $("ovAdvice"); if (!box) return;
    const am = r.amount || {}, cls = { irrigate_now: "now", postpone: "later", skip: "ok", measure: "measure" }[r.action] || "";
    const why = (r.reasons || []).map((x) => T.reasonText && T.reasonText(x)).filter(Boolean)[0];
    T.fill(box, el("div", { class: "ov-verdict " + cls }, el("b", {}, t("ov.act." + r.action)), am.gross_mm ? el("span", {}, t("ov.mm", { mm: fmt(am.gross_mm, 0), l: T.litres(am.gross_mm, area) })) : null),
      why ? el("p", {}, why) : null,
      el("div", { class: "btns" }, am.gross_mm ? el("button", { class: "primary", onclick: quickIrr }, t("hb.i.rec")) : null, el("button", { class: "link", onclick: () => T.openTab("irrigation") }, t("ov.adv_more"))));
  }

  function waterBlock(S) {
    const w = S.water, n = w.date.length, aw = Math.min(100, w.aw_pct[n - 1]), thr = w.taw[n - 1] > 0 ? 100 * (1 - w.raw[n - 1] / w.taw[n - 1]) : 50, low = aw < thr;
    return [el("h2", {}, t("ov.water")), el("div", { class: "ov-big " + (aw >= thr + 15 ? "good" : low ? "bad" : "mid") }, el("b", {}, fmt(aw, 0) + "%"), el("span", {}, t("ov.aw"))),
      el("div", { class: "ov-bar" }, el("i", { style: `width:${Math.max(0, aw)}%` }), el("u", { style: `left:${thr}%` })), el("p", { class: "hint" }, t(low ? "ov.aw_low" : "ov.aw_ok", { p: fmt(thr, 0) })),
      el("div", { class: "chart-box sm" }, el("canvas", { id: "ovChart", role: "img", "aria-label": t("ov.water") }))];
  }
  function waterChart(S, k0) {
    const w = S.water, k = k0, c = T.css;
    T.chart("ovChart", { type: "bar", data: { labels: w.date.slice(k).map(T.date), datasets: [
      { type: "line", label: t("ov.water") + ", %", data: w.aw_pct.slice(k).map((v) => Math.min(v, 100)), borderColor: c("--water"), borderWidth: 2, pointRadius: 0, yAxisID: "y" },
      { label: t("rp.rain") + ", " + t("unit.mm"), data: w.rain.slice(k), backgroundColor: c("--water") + "66", yAxisID: "y2" },
      { label: t("kind.irrigation") + ", " + t("unit.mm"), data: w.irr.slice(k), backgroundColor: c("--leaf"), yAxisID: "y2" }] },
      options: { plugins: { legend: { position: "bottom" } }, scales: { x: { ticks: { maxTicksLimit: 7 }, grid: { display: false } }, y: { min: 0, max: 100, ticks: { callback: (v) => v + "%" } }, y2: { position: "right", min: 0, grid: { display: false }, title: { display: true, text: t("unit.mm") } } } } });
  }

  async function show() {
    const [S, info, entries] = await Promise.all([T.season(), api(`/seasons/${state.fid}`), api(`/seasons/${state.fid}/journal`)]);
    const plot = info.plot || {}, st = S.status, area = info.area_m2 || plot.area_m2 || 0, sm = S.plant.summary, active = entries.filter((e) => e.status === "active");
    let ins = null; try { ins = state.insights || await api(`/seasons/${state.fid}/insights`); state.insights = ins; } catch (_) { /* необов'язково */ }
    const y = ins && ins.yield && ins.yield.status === "ok" ? ins.yield.hybrid : null;
    $("ovTitle").textContent = `${plot.name}: ${T.cropName(info.crop).toLowerCase()}` + (info.meta && info.meta.name ? ` · ${info.meta.name}` : "");
    const days = Math.max(1, Math.round((T.now() - new Date(S.sowing)) / 864e5));
    $("ovSub").textContent = [String(info.year), t("ov.st." + st), st === "running" ? t("ov.day", { d: String(days) }) : null, area ? `${fmt(area, 0)} м²` : null].filter(Boolean).join(" · ");
    T.fill($("ovQuick"), st === "running" ? el("div", { class: "btns" }, el("b", {}, t("ov.quick")), el("button", { onclick: quickIrr }, t("kind.irrigation")), el("button", { onclick: () => T.quickEntry("sensor", { depth_cm: 20 }) }, t("kind.sensor")),
      T.isGreenhouse() ? null : el("button", { onclick: () => T.quickEntry("rain") }, t("kind.rain")), el("button", { class: "link", onclick: () => T.openTab("journal") }, t("ov.more"))) : null);

    const yieldKpi = (label) => (sm.perennial || !y ? null : T.kpi(y.fresh_t_ha != null ? `${fmt(y.fresh_low, 0)}–${fmt(y.fresh_high, 0)} ${t("unit.tha")}` : `${fmt(y.low, 1)}–${fmt(y.high, 1)} ${t("unit.tha")}`, t(label)));
    const tot = S.totals;
    if (st === "running") {
      T.fill($("ovMain"), el("h2", {}, t("ov.today")), el("div", { id: "ovAdvice" }, el("p", { class: "hint" }, t("ov.wait"))));
      T.fill($("ovSide"), waterBlock(S)); waterChart(S, Math.max(0, S.water.date.length - 30));
      T.fill($("ovPlant"), el("div", { class: "kpis" }, T.kpi(t("stage." + sm.stage), t("ov.stage")), T.kpi(fmt(100 * sm.cc, 0) + "%", t("ov.cover")), yieldKpi("ov.yield")), el("button", { class: "link", onclick: () => T.openTab("plant") }, t("ov.details")));
    } else if (st === "finished") {
      const lesson = sm.frost && sm.frost.killed_on ? t("ov.les.frost", { d: T.dateFull(sm.frost.killed_on) }) : t(sm.t_ratio < 0.85 ? "ov.les.dry" : "ov.les.ok", { p: fmt(100 * sm.t_ratio, 0) });
      T.fill($("ovMain"), el("h2", {}, t("ov.sum")), el("p", {}, lesson), el("div", { class: "kpis" }, T.kpi(`${fmt(tot.rain, 0)} ${t("unit.mm")}`, t("ov.sum.rain")), T.kpi(`${fmt(tot.irr, 0)} ${t("unit.mm")}`, t("ov.sum.irr")),
        T.kpi(`${fmt(tot.et, 0)} ${t("unit.mm")}`, t("ov.sum.et")), T.kpi(`${fmt(tot.dp + tot.ro, 0)} ${t("unit.mm")}`, t("ov.sum.loss"))), el("div", { class: "chart-box" }, el("canvas", { id: "ovChart", role: "img", "aria-label": t("ov.water") })));
      waterChart(S, 0);
      T.fill($("ovSide"), el("h2", {}, t("ov.next")), el("p", {}, t("ov.next.p")), el("div", { class: "btns col" },
        active.some((e) => e.kind === "yield") ? null : el("button", { class: "primary", onclick: () => T.quickEntry("yield") }, t("ov.next.yield")),
        el("button", { onclick: () => T.openTab("rotation") }, t("ov.next.crop")), el("button", { onclick: () => T.openTab("water") }, t("ov.next.sc")), el("button", { onclick: () => T.newSeason() }, t("ov.next.season"))));
      const fact = active.filter((e) => e.kind === "yield").slice(-1)[0];
      T.fill($("ovPlant"), el("div", { class: "kpis" }, S.harvest_date ? T.kpi(T.dateFull(S.harvest_date), t("ov.harvest")) : null, yieldKpi("ov.yield_done"), fact ? T.kpi(`${fmt(fact.payload.t_ha, 1)} ${t("unit.tha")}`, t("ov.yield_fact")) : null,
        T.kpi(String(sm.stress_days), t("ov.sum.days"))), el("button", { class: "link", onclick: () => T.openTab("plant") }, t("ov.details")));
    } else {
      T.fill($("ovMain"), el("h2", {}, t("ov.pro")), el("p", {}, t("ov.pro.p")), el("div", { class: "kpis" }, T.kpi(T.dateFull(info.sowing_date), t("ov.pro.sow")), S.harvest_date ? T.kpi(T.dateFull(S.harvest_date), t("ov.harvest")) : null,
        yieldKpi("ov.yield"), T.kpi(String(sm.stress_days), t("ov.sum.days"))), el("div", { class: "chart-box" }, el("canvas", { id: "ovChart", role: "img", "aria-label": t("ov.water") })));
      waterChart(S, 0);
      T.fill($("ovSide"), el("h2", {}, t("ov.pro.prep")), el("p", {}, t("ov.pro.prep.p")), el("div", { class: "btns col" }, T.isGreenhouse() ? el("button", { class: "primary", onclick: () => T.openTab("climate") }, t("tab.climate")) : null,
        el("button", { onclick: () => T.openTab("params") }, t("sub.params")), el("button", { onclick: () => T.openTab("network") }, t("sub.network")), el("button", { onclick: () => T.openTab("water") }, t("ov.next.sc")), el("button", { class: "link", onclick: () => T.demo() }, t("ov.demo"))));
    }
    $("ovPlantBox").hidden = st === "projection"; $("ovRecentBox").hidden = st === "projection";

    const al = [], fr = sm.frost || {}, src = S.weather_source || {};
    if (src.kind === "demo" && st === "running") al.push(["warn", t("ov.al.demo")]);
    if (fr.killed_on) al.push(["bad", t("ov.al.frost_killed", { d: T.dateFull(fr.killed_on) }), "plant", "ov.see"]); else if (fr.days) al.push(["warn", t("ov.al.frost", { n: String(fr.days) }), "plant", "ov.see"]);
    if (st === "running" && !active.some((e) => e.kind === "sensor")) al.push(["info", t("ov.al.no_sensor"), () => T.quickEntry("sensor", { depth_cm: 20 }), "ov.measure"]);
    if (st === "running" && sm.stress_days > 5) al.push(["warn", t("ov.al.stress", { n: String(sm.stress_days) }), "water", "ov.see"]);
    if (info.meta && info.meta.calendar && info.meta.calendar.level === "warn") al.push(["warn", t("ov.al.calendar"), "params", "ov.see"]);
    if (ins && ins.anomalies && ins.anomalies.length) al.push(["warn", t("ov.al.anoms", { n: String(ins.anomalies.length) }), "journal", "ov.see"]);
    try { const ask = ((await api(`/seasons/${state.fid}/progress`)).steps || []).find((s) => s.key === "params"); if (ask && ask.ask) al.push(["info", t("ov.al.ask", { n: String(ask.ask) }), "params", "ov.fix"]); } catch (_) { /* ok */ }
    T.fill($("ovAlerts"), al.length ? al.map(([lv, txt, go, label]) => el("li", { class: lv }, txt, go ? el("button", { class: "link", onclick: () => (typeof go === "string" ? T.openTab(go) : go()) }, t(label)) : null)) : el("li", { class: "ok" }, t("ov.all_ok")));
    const recent = active.slice(-5).reverse();
    T.fill($("ovRecent"), recent.length ? recent.map((e) => el("li", {}, el("time", {}, T.dateTime(e.time)), el("b", {}, t("kind." + e.kind)), " ", T.describeEntry ? T.describeEntry(e) : "")) : el("li", { class: "hint" }, t("ov.no_recent")));

    if (st === "running") {
      const fid = state.fid;
      if (state.advice && state.advice.field_id === fid) renderAdvice(state.advice, area);
      else post(`/seasons/${fid}/advice`, {}).then((r) => { if (state.fid !== fid) return; state.advice = r; renderAdvice(r, area); }).catch((e) => { if ($("ovAdvice")) T.fill($("ovAdvice"), el("p", { class: "err" }, T.errText(e))); });
    }
  }

  T.tab("overview", { build, show });
})();
