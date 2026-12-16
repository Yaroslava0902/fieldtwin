/* Вкладка «Сівозміна»: історія сезонів ділянки → базова сівозміна для аналізу FieldTwin, урожаї з журналу →
   спостереження, обраний план → наступний сезон. Повний майстер аналізу — на сторінці /rotation. */
"use strict";
(function () {
  const { $, el, t, api, post, state, fmt } = T;
  const CRIT = ["water", "income", "soc", "erosion", "nitrogen", "risk"];
  const HIGHER = { water: false, income: true, soc: true, erosion: false, nitrogen: true, risk: false };
  let rotCrops = null, soils = [];
  T.L({
    "r.title": ["Сівозміна ділянки", "Plot crop rotation"], "r.base": ["Історія сезонів — базова сівозміна", "Season history — the baseline rotation"],
    "r.base_hint": ["Культури ваших сезонів за роками стають «поточною сівозміною» для FieldTwin; урожаї з журналу калібрують модель. Газон, сад і виноград у сівозміну не входять.",
      "The crops of your seasons by year become the “current rotation” for FieldTwin; journal yields calibrate the model. Lawn, orchards and vineyards are not part of a rotation."],
    "r.obs": ["Урожаї з журналу: {list}", "Yields from the journal: {list}"], "r.no_obs": ["Урожаїв у журналі ще немає — модель не калібрується за вашим полем.", "No yields in the journal yet — the model is not calibrated to your field."],
    "r.options": ["Умови аналізу", "Analysis settings"], "r.irr": ["Полив", "Irrigation"], "irr.rainfed": ["без поливу", "rainfed"], "irr.limited": ["обмежений", "limited"], "irr.full": ["повний", "full"],
    "r.soil": ["Ґрунт", "Soil"], "r.soil_auto": ["автоматично (SoilGrids)", "automatic (SoilGrids)"], "r.slope": ["Ухил, % (порожньо — з рельєфу)", "Slope, % (empty — from terrain)"],
    "r.priority": ["Що найважливіше", "Top priority"], "r.run": ["Підібрати сівозміну", "Find a rotation"], "busy.rot": ["Моделюю сівозміни на роках погоди NASA POWER…", "Simulating rotations on NASA POWER weather years…"],
    "r.full": ["Повний майстер аналізу (техніка, ціни, експертні параметри) →", "Full analysis wizard (equipment, prices, expert parameters) →"],
    "crit.water": ["водний дефіцит + полив", "water deficit + irrigation"], "crit.income": ["маржа", "gross margin"], "crit.soc": ["вуглець ґрунту за 10 років", "soil carbon over 10 years"],
    "crit.erosion": ["ерозія", "erosion"], "crit.nitrogen": ["баланс азоту", "nitrogen balance"], "crit.risk": ["втрати врожаю", "yield loss"],
    "cu.water": ["мм/рік", "mm/yr"], "cu.income": ["грн/га", "UAH/ha"], "cu.soc": ["т C/га", "t C/ha"], "cu.erosion": ["т/га/рік", "t/ha/yr"], "cu.nitrogen": ["кг N/га/рік", "kg N/ha/yr"], "cu.risk": ["%", "%"],
    "r.results": ["Варіанти (найкращий угорі)", "Options (best first)"], "r.score": ["бал {s}", "score {s}"], "r.typical": ["типовий рік", "typical year"], "r.vs": ["до поточної", "vs current"],
    "r.save": ["Зберегти як план", "Save as the plan"], "r.saved": ["План збережено — тепер можна створити наступний сезон.", "Plan saved — you can now create the next season."],
    "r.plan": ["Збережений план", "Saved plan"], "r.no_plan": ["Плану ще немає — підберіть сівозміну і збережіть варіант.", "No plan yet — find a rotation and save an option."],
    "r.next": ["Наступний сезон за планом", "Next season from the plan"], "r.next_crop": ["{year}: {crop}", "{year}: {crop}"],
    "r.next_btn": ["Створити сезон", "Create the season"], "r.next_done": ["Сезон {year} ({crop}) створено.", "Season {year} ({crop}) created."],
    "r.calib": ["Калібрування за вашими урожаями: {n} спостережень.", "Calibrated to your yields: {n} observations."],
    "r.cover": ["+ {c}", "+ {c}"], "r.why": ["Чому", "Why"], "r.risks": ["Ризики", "Risks"],
    "arch.baseline": ["Поточна сівозміна", "Current rotation"], "arch.water_smart": ["Ощадлива до води", "Water-smart"], "arch.soil_builder": ["Будівник ґрунту", "Soil builder"],
    "arch.balanced": ["Збалансована", "Balanced"], "arch.income": ["Дохідна", "Income"], "arch.low_risk": ["Найменший ризик", "Lowest risk"],
  });

  async function ensureCrops() {
    if (rotCrops) return;
    const [db, so] = await Promise.all([fetch("/api/rotation/crops").then((r) => r.json()), fetch("/api/rotation/soils").then((r) => r.json())]);
    rotCrops = db.crops; soils = so;
    for (const c of rotCrops) T.L({ ["rcrop." + c.crop_id]: [c.name_uk, c.name_en] });
  }
  const rname = (id) => t("rcrop." + id);
  const chip = (text, cls = "", sub = null) => el("span", { class: "rot-chip " + cls }, text, sub ? el("small", {}, sub) : null);

  function build(main) {
    main.append(
      el("div", { class: "stack" },
        el("section", {}, el("h2", {}, t("r.base")), el("p", { class: "hint" }, t("r.base_hint")), el("div", { id: "rBase" })),
        el("section", {}, el("h2", {}, t("r.plan")), el("div", { id: "rPlan" })),
        el("section", {}, el("h2", {}, t("r.options")),
          el("div", { class: "row" },
            T.field("rIrr", t("r.irr"), T.select("rIrr", ["rainfed", "limited", "full"].map((k) => [k, t("irr." + k)]), "full")),
            T.field("rSoil", t("r.soil"), el("select", { id: "rSoil" })),
            T.field("rSlope", t("r.slope"), el("input", { id: "rSlope", type: "number", step: "0.1", min: 0, max: 40 })),
            T.field("rPrio", t("r.priority"), T.select("rPrio", CRIT.map((k) => [k, t("crit." + k)]), "income"))),
          el("div", { class: "btns end" }, el("a", { href: `/rotation?plot=${encodeURIComponent(state.plotId || "")}`, class: "hint" }, t("r.full")), el("button", { class: "primary", onclick: analyze }, t("r.run"))))),
      el("section", {}, el("h2", {}, t("r.results")), el("p", { class: "source", id: "rSrc", hidden: true }), el("div", { id: "rOut" })));
  }

  async function show() {
    await ensureCrops();
    T.fill($("rSoil"), el("option", { value: "" }, t("r.soil_auto")), soils.map((s) => el("option", { value: s.key }, T.lang() === "en" ? s.name_en : s.name_uk)));
    const b = await api(`/plots/${state.plotId}/rotation`);
    T.fill($("rBase"), el("div", { class: "rot-line" }, b.slots.map((s) => chip(rname(s.crop), "", String(s.year))), b.skipped.map((s) => chip(T.cropName(s.crop), "skip", String(s.year)))),
      el("p", { class: "hint" }, b.observations.length ? t("r.obs", { list: b.observations.map((o) => `${o.year} ${rname(o.crop)} ${fmt(o.yield_t_ha, 1)} ${t("unit.tha")}`).join("; ") }) : t("r.no_obs")));
    plan(b.plan);
  }

  function plan(p) {
    if (!p) return T.fill($("rPlan"), el("p", { class: "hint" }, t("r.no_plan")));
    const start = p.summary.start_year, year = start + 0;
    const next = p.plan[0];
    T.fill($("rPlan"), el("div", { class: "rot-line" }, p.plan.map((s, i) => chip(rname(s.crop) + (s.cover ? " " + t("r.cover", { c: rname(s.cover) }) : ""), i === 0 ? "next" : "", String(start + i)))),
      el("h3", {}, t("r.next")), el("p", {}, t("r.next_crop", { year: String(year), crop: rname(next.crop) })),
      el("div", { class: "row" }, T.field("rSow", t("season.sowing"), el("input", { id: "rSow", type: "date", value: `${year}-04-25` })),
        T.field("rMethod", t("season.method"), T.select("rMethod", T.METHODS.map((m) => [m, t("method." + m)]), "drip")),
        el("div", { class: "btns" }, el("button", { class: "primary", onclick: async () => {
          try {
            const r = await post(`/plots/${state.plotId}/rotation/next-season`, { sowing_date: $("rSow").value, irrigation_method: $("rMethod").value });
            T.say(t("r.next_done", { year: String(r.year), crop: T.cropName(r.crop) }), true);
            await T.reloadTree(r.field_id); T.invalidate(); for (const tab of Object.values(T.tabs)) tab.built = false; T.openTab("rotation");
          } catch (e) { T.fail(e); }
        } }, t("r.next_btn")))));
  }

  async function analyze() {
    const constraints = { irrigation: $("rIrr").value }, options = { constraints, ranking: [$("rPrio").value, ...CRIT.filter((k) => k !== $("rPrio").value)] };
    if ($("rSoil").value) options.soil = { mode: "preset", key: $("rSoil").value };
    if ($("rSlope").value !== "") options.slope = { mode: "manual", pct: +$("rSlope").value };
    try {
      const r = await T.busy("busy.rot", () => post(`/plots/${state.plotId}/rotation/analyze`, { options }));
      render(r);
    } catch (e) { T.fail(e); }
  }

  function render(r) {
    const lang = T.lang(), base = r.strategies.find((s) => s.archetype === "baseline");
    const climate = r.field && r.field.climate;
    $("rSrc").hidden = false; $("rSrc").className = "source";
    $("rSrc").textContent = (climate ? `NASA POWER ${climate.years.join("–")}. ` : "") + (r.calibration ? t("r.calib", { n: r.calibration.n ?? r.baseline.observations.length }) : t("r.no_obs"));
    T.fill($("rOut"), r.strategies.slice(0, 6).map((s) => {
      const ex = s.explain[lang] || s.explain.uk;
      const row = (k) => {
        const v = s.metrics[k].p50, d = base ? v - base.metrics[k].p50 : 0, good = (d > 0) === HIGHER[k];
        const scale = k === "risk" ? 100 : 1;
        return el("tr", {}, el("td", {}, t("crit." + k)), el("td", { class: "num" }, `${fmt(v * scale, k === "soc" ? 2 : 0)} ${t("cu." + k)}`),
          el("td", { class: "num " + (s === base || Math.abs(d) < 1e-9 ? "" : good ? "best" : "diffv") }, s === base ? "—" : (d > 0 ? "+" : "") + fmt(d * scale, k === "soc" ? 2 : 0)));
      };
      return el("div", { class: "strategy" },
        el("header", {}, el("b", {}, `${s.rank}. ${t("arch." + s.archetype) === "arch." + s.archetype ? ex.title : t("arch." + s.archetype)}`), el("span", { class: "hint" }, t("r.score", { s: fmt(s.score, 0) }))),
        el("div", { class: "rot-line" }, s.slots.map((x) => chip(rname(x.crop) + (x.cover ? " " + t("r.cover", { c: rname(x.cover) }) : "")))),
        el("table", {}, el("tr", {}, el("th", {}), el("th", { class: "num" }, t("r.typical")), el("th", { class: "num" }, t("r.vs"))), CRIT.map(row)),
        el("details", { class: "more" }, el("summary", {}, t("r.why")), el("p", {}, ex.why), (ex.risks || []).length ? [el("h4", {}, t("r.risks")), el("ul", {}, ex.risks.map((x) => el("li", {}, x)))] : null),
        s.archetype === "baseline" ? null : el("div", { class: "btns end" }, el("button", { class: "primary", onclick: async () => {
          try { const p = await api(`/plots/${state.plotId}/rotation/plan`, { method: "PUT", body: { strategy: s } }); T.say(t("r.saved"), true); plan(p); } catch (e) { T.fail(e); }
        } }, t("r.save"))));
    }));
  }

  T.tab("rotation", { build, show, needs: "plot" });
})();
