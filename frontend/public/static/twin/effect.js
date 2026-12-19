/* «Що ця схема дає полю»: панель над редактором схеми. Порівнює той самий сезон із поливом за порадою — з параметрами,
   які поле має зараз, і з параметрами накресленої схеми. Якщо схему вже передано полю, порівнює з типовою мережею того ж способу. */
"use strict";
(function () {
  const { $, el, t, post, state, fmt } = T;
  T.L({
    "fx.title": ["Що ця схема дає полю", "What this network does for the field"],
    "fx.lead": ["Погоду й потребу рослини у воді схема не змінює. Від неї залежить, скільки води подати, скільки хвилин поливати і скільки це коштує.",
      "The network does not change the weather or how much water the plant needs. It sets how much water to apply, for how many minutes and at what cost."],
    "fx.none": ["Спершу оберіть або створіть сезон: тоді тут буде видно, що схема змінює у воді, часі й грошах.", "Pick or create a season first: then you will see what the network changes in water, time and money."],
    "fx.unlinked": ["Схему ще не прив'язано до сезону «{s}», тому на розрахунок поля вона не впливає.", "The network is not linked to the season “{s}” yet, so it does not affect the field calculation."],
    "fx.link": ["Прив'язати зону «{z}»", "Link the zone “{z}”"], "fx.link_all": ["Прив'язати всі зони ({n})", "Link all zones ({n})"],
    "fx.wait": ["Рахую сезон із цією схемою…", "Computing the season with this network…"],
    "fx.broken": ["Схема поки не рахується, тому ефекту не видно: {e}", "The network cannot be computed yet, so there is no effect to show: {e}"],
    "fx.pending": ["Поле поки рахується без цієї схеми. Передайте її, і порада, план на тиждень та вода за сезон зміняться так:", "The field is still computed without this network. Send it, and the advice, the weekly plan and the season water will change like this:"],
    "fx.applied": ["Схему передано полю: порада, план і вода за сезон уже пораховані з нею. Порівняння з типовою мережею того ж способу:",
      "The network is in use: the advice, the plan and the season water already include it. Compared with a typical network of the same method:"],
    "fx.apply": ["Передати полю", "Use for this field"], "fx.see": ["Подивитися пораду", "See the advice"],
    "fx.k.min": ["щоб подати 10 мм (10 л на м²)", "to apply 10 mm (10 l per m²)"], "fx.k.need": ["подати, щоб до коренів дійшло 10 мм", "to apply so that 10 mm reaches the roots"],
    "fx.k.du": ["води отримує найсухіша чверть площі відносно середнього", "of the average water goes to the driest quarter"], "fx.k.hours": ["роботи за сезон", "of running per season"], "fx.k.cost": ["за електроенергію за сезон", "for electricity per season"],
    "fx.row": ["За сезон, якщо поливати за порадою", "Per season, following the advice"], "fx.now": ["Зараз", "Now"], "fx.typical": ["Типова мережа", "Typical network"], "fx.with": ["Із цією схемою", "With this network"],
    "fx.r.method": ["Спосіб поливу", "Method"], "fx.r.area": ["Площа поливу, м²", "Irrigated area, m²"], "fx.r.need": ["Подати, щоб до коренів дійшло 10 мм, мм", "Apply so that 10 mm reaches the roots, mm"],
    "fx.r.mm": ["Полив, мм", "Irrigation, mm"], "fx.r.m3": ["Вода, м³", "Water, m³"], "fx.r.n": ["Кількість поливів", "Number of irrigations"], "fx.r.stress": ["Дні нестачі води", "Water-stress days"], "fx.r.yield": ["Можливий урожай, т/га", "Possible yield, t/ha"],
    "fx.same_yield": ["Урожай однаковий, бо за порадою рослина в обох випадках отримує потрібну воду. Різниця — у воді, часі й грошах.", "The yield is the same because the advice gives the plant the water it needs in both cases. The difference is in water, time and money."],
    "fx.area": ["Зони разом покривають {a} м², а ділянка має {b} м². Якщо передати схему, поле рахуватиметься на {a} м².", "The zones cover {a} m² while the plot is {b} m². If you send the network, the field will be computed for {a} m²."],
    "fx.method.drip": ["крапельний", "drip"], "fx.method.sprinkler": ["дощування", "sprinkler"], "fx.method.micro_sprinkler": ["мікродощування", "micro-sprinkler"], "fx.method.center_pivot": ["кругова машина", "centre pivot"],
    "fx.method.hose": ["шланг", "hose"], "fx.method.furrow": ["борозни", "furrow"], "fx.method.mixed": ["змішаний", "mixed"],
    "msg.zone_no_flow": ["у зону не надходить вода", "no water reaches the zone"],
  });
  let seq = 0;
  const zones = () => T.cad.F().blocks.filter((b) => b.type === "zone");
  const seasonName = () => { const p = state.tree.find((x) => x.id === state.plotId), s = p && p.seasons.find((x) => x.field_id === state.fid); return s ? `${p.name} · ${T.seasonLabel(s)}` : ""; };
  const draw = (...kids) => T.fill($("fxPanel"), el("h2", {}, t("fx.title")), el("p", { class: "hint" }, t("fx.lead")), kids);

  function table(r) {
    const rows = [["method", (x) => t("fx.method." + x.method)], ["area", (x) => fmt(x.area_m2, 0)], ["need", (x) => fmt(x.per_10mm_net, 1)], ["mm", (x) => fmt(x.gross_mm, 0)],
      ["m3", (x) => fmt(x.volume_m3, 1)], ["n", (x) => fmt(x.events, 0)], ["stress", (x) => fmt(x.stress_days, 0)], ["yield", (x) => fmt(x.yield_fresh, 1)]];
    return el("div", { class: "tbl-wrap" }, el("table", { class: "tbl fx-table" },
      el("thead", {}, el("tr", {}, [t("fx.row"), t("fx." + r.compare), t("fx.with")].map((x, i) => el("th", { class: i ? "num" : "" }, x)))),
      el("tbody", {}, rows.map(([k, f]) => { const a = f(r.before), b = f(r.after); return el("tr", { class: a === b ? "" : "diff" }, el("td", {}, t("fx.r." + k)), el("td", { class: "num" }, a), el("td", { class: "num" }, b)); }))));
  }
  function result(r) {
    const z = r.zones, many = z.length > 1;
    const kpis = [...z.map((x) => T.kpi(x.min_per_10mm ? `${fmt(x.min_per_10mm, 0)} ${t("unit.min")}` : "—", (many ? x.name + ": " : "") + t("fx.k.min"))),
      T.kpi(`${fmt(r.after.per_10mm_net, 1)} ${t("unit.mm")}`, t("fx.k.need")),
      T.kpi(`${fmt(100 * Math.min(...z.map((x) => x.du)), 0)} %`, t("fx.k.du")),
      T.kpi(`${fmt(r.hours, 0)} ${t("unit.h")}`, t("fx.k.hours")), r.cost ? T.kpi(`${fmt(r.cost, 0)} ${t("unit.uah")}`, t("fx.k.cost")) : null];
    const off = r.plot_area_m2 && Math.abs(r.area_m2 - r.plot_area_m2) > 0.1 * r.plot_area_m2;
    draw(el("div", { class: "kpis fx-kpis" }, kpis),
      el("div", { class: "fx-act" }, el("p", {}, t(r.applied ? "fx.applied" : "fx.pending")),
        r.applied ? el("button", { onclick: () => T.openTab("irrigation") }, t("fx.see")) : el("button", { class: "primary", onclick: async () => { await T.cad.apply(); refresh(); } }, t("fx.apply"))),
      table(r),
      r.before.yield_fresh === r.after.yield_fresh ? el("p", { class: "hint" }, t("fx.same_yield")) : null,
      off ? el("p", { class: "hint warn" }, t("fx.area", { a: fmt(r.area_m2, 0), b: fmt(r.plot_area_m2, 0) })) : null,
      el("p", { class: "source" }, T.sourceText(r.weather_source)));
  }
  async function refresh() {
    if (!$("fxPanel")) return;
    const my = ++seq;
    if (!state.fid) return draw(el("p", {}, t("fx.none")));
    if (!zones().some((z) => z.params.field_id === state.fid)) {
      return draw(el("div", { class: "fx-act" }, el("p", {}, t("fx.unlinked", { s: seasonName() })), linkButtons()));
    }
    if (!$("fxPanel").querySelector(".fx-table")) draw(el("p", { class: "hint" }, t("fx.wait")));
    try { const r = await post("/network/effect", { drawing: T.cad.payload(), field_id: state.fid }); if (my === seq) result(r); }
    catch (e) { if (my === seq) draw(el("p", {}, t("fx.broken", { e: T.errText(e) }))); }
  }
  /* типово — найбільша вільна зона; усі разом — якщо одну ділянку поливають кілька зон */
  function linkButtons() {
    const free = zones().filter((z) => !z.params.field_id).sort((a, b) => (b.params.area_m2 || 0) - (a.params.area_m2 || 0)), pick = free.length ? free : zones();
    const link = (list) => () => { T.cad.commit(); for (const z of list) z.params.field_id = state.fid; T.cad.changed(); };
    if (!pick.length) return null;
    return el("div", { class: "btns" }, el("button", { class: "primary", onclick: link(pick.slice(0, 1)) }, t("fx.link", { z: pick[0].name || t("el.zone") })),
      free.length > 1 ? el("button", { onclick: link(free) }, t("fx.link_all", { n: String(free.length) })) : null);
  }
  T.effect = { refresh };
})();
