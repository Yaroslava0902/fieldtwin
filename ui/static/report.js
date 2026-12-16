/* Browser-only report. Uses the completed analysis snapshot, never the live form. */
(function () {
  "use strict";
  let assets;
  const script = (src) => new Promise((resolve, reject) => {
    const el = document.createElement("script");
    const timer = setTimeout(() => { el.remove(); reject(new Error("PDF asset timeout")); }, 30000);
    el.src = src;
    el.onload = () => { clearTimeout(timer); resolve(); };
    el.onerror = () => { clearTimeout(timer); el.remove(); reject(new Error("PDF asset unavailable")); };
    document.head.appendChild(el);
  });
  async function load() {
    if (!assets) assets = (async () => {
      if (!window.pdfMake) await script("/vendor/pdfmake/pdfmake.min.js");
      await script("/vendor/pdfmake/vfs_fonts.js");
    })().catch((e) => { assets = null; throw e; });
    return assets;
  }
  function build(snapshot, result, catalog, locale, charts = []) {
    const uk = locale === "uk", tr = (a, b) => uk ? a : b;
    const t = (key) => catalog.text[key] ?? key;
    const num = (v, d = 1) => v == null || !Number.isFinite(v) ? "—" : new Intl.NumberFormat(uk ? "uk-UA" : "en-US", { maximumFractionDigits: d }).format(v);
    const name = (id) => catalog.crops[id]?.[uk ? "name_uk" : "name_en"] || id;
    const yes = (v) => v ? tr("Так", "Yes") : tr("Ні", "No");
    const p = snapshot.request, c = p.constraints, garden = p.mode === "garden";
    // Optional API fields may be absent from the browser's request snapshot.
    const observations = p.observations || [];
    const areaUnit = garden ? tr("соток", "ares") : tr("га", "ha");
    const none = tr("Немає", "None"), unchanged = tr("Стандартні", "Defaults");
    const join = (items) => items?.length ? items.map(name).join(", ") : none;
    const heading = (text, pageBreak) => ({ text, style: "heading", ...(pageBreak ? { pageBreak: "before" } : {}) });
    const table = (headers, rows, widths) => ({
      margin: [0, 3, 0, 12],
      table: { headerRows: 1, dontBreakRows: true, widths: widths || headers.map(() => "*"),
        body: [headers.map((text) => ({ text, bold: true, color: "#ffffff", fillColor: "#17653a" })),
          ...(rows.length ? rows : [[none, ...headers.slice(1).map(() => "—")]]).map((row) => row.map((value) => String(value ?? "—")))] },
      layout: { hLineWidth: () => 0.4, vLineWidth: () => 0, hLineColor: () => "#dbe5dd",
        fillColor: (i) => i > 0 && i % 2 === 0 ? "#f1f5ef" : null,
        paddingTop: () => 4, paddingBottom: () => 4, paddingLeft: () => 7, paddingRight: () => 7 },
    });
    const pair = (rows) => table([t("x.name"), t("x.value")], rows, [155, "*"]);
    const soil = p.soil.mode === "manual" ? `${t("s1.sand")}: ${num(p.soil.sand)}; ${t("s1.clay")}: ${num(p.soil.clay)}; ${t("s1.om")}: ${num(p.soil.om)}`
      : p.soil.mode === "preset" ? (catalog.soils.find((s) => s.key === p.soil.key)?.[uk ? "name_uk" : "name_en"] || p.soil.key) : t("s1.soilAuto");
    const eq = { tractor: "eqTractor", grain: "eqGrain", row: "eqRow", root: "eqRoot", forage: "eqForage", veg: "eqVeg", hand: "eqHand" };
    const customCount = Object.keys(p.params || {}).length + Object.values(p.crop_overrides || {}).reduce((n, v) => n + Object.keys(v).length, 0);
    const econCount = Object.values(p.econ_overrides || {}).reduce((n, v) => n + Object.values(v).filter((x) => x != null).length, 0);
    const scenario = result.scenario || {};
    const inputRows = [
      [tr("Ділянка", "Site"), `${tr("Широта / довгота", "Latitude / longitude")}: ${snapshot.point.map((v) => num(v, 5)).join(", ")}; ${snapshot.area ? num(snapshot.area * (garden ? 100 : 1)) + " " + areaUnit : tr("площу не вказано", "area not supplied")}`],
      [tr("Режим", "Mode"), `${t(garden ? "s1.scaleGarden" : "s1.scaleField")} · ${t(snapshot.ux === "expert" ? "ux.expert" : "ux.novice")}`],
      [t("s1.soil"), soil],
      [t("s1.slope"), `${p.slope.mode === "manual" ? num(p.slope.pct) + "%" : t(p.slope.mode === "class" ? "s1." + p.slope.class : "s1.slopeAuto")}; ${tr("довжина", "length")}: ${num(c.slope_length_m)} ${tr("м", "m")}`],
      [t("s3.strategy"), p.ranking ? (p.ranking.length ? p.ranking.map((k) => t("c." + k)).join(" → ") : t("w.preset.bal")) : Object.entries(p.weights).map(([k, v]) => `${t("c." + k)}: ${num(v)}`).join("; ")],
      [tr("Обмеження", "Limits"), `${tr("Мін. маржа", "Min. margin")}: ${c.min_income_ratio == null ? t("s3.incAny") : num(c.min_income_ratio * 100) + "%"}; ${tr("ризик не вищий за поточний", "risk no worse than current")}: ${yes(c.risk_not_worse)}`],
      [t("s4.irr"), `${t("s4." + c.irrigation)}${c.irrigation === "limited" ? "; " + num(c.quota_mm) + tr(" мм/рік", " mm/year") : ""}${c.irrigation !== "rainfed" ? "; " + t("s4." + ({ surface: "mSurface", sprinkler: "mSprinkler", drip: "mDrip" }[c.irrigation_method])) : ""}`],
      [t("s4.till"), t(`till.${p.mode}.${c.tillage}`)],
      [tr("Покрив і добрива", "Cover and manure"), `${t("s4." + ({ none: "mNone", organic: "mOrganic", plastic: "mPlastic" }[c.mulch]))}; ${tr("рештки", "residues")}: ${yes(c.residues_retained)}; ${tr("гній", "manure")}: ${num(c.manure_t_ha)} ${tr("т/га", "t/ha")}`],
      [t("s4.equip"), c.equipment.map((k) => t("s4." + eq[k])).join(", ") || none],
      [tr("Дозволені культури", "Allowed crops"), `${tr("Бобові", "Legumes")}: ${yes(c.allow_legumes)}; ${tr("багаторічні", "perennials")}: ${yes(c.allow_perennials)}; ${t("s3." + ({ none: "covNone", slopes: "covSlopes", gap: "covGap" }[c.cover_policy]))}`],
      [tr("Обов'язкові / виключені", "Required / excluded"), `${join(c.must_include)} / ${c.excluded.length ? c.excluded.length + tr(" (перелік у додатку)", " (listed in appendix)") : none}`],
      [tr("Власні значення", "Custom values"), `${tr("Параметри", "Parameters")}: ${customCount}; ${tr("ціни й урожайність", "economics")}: ${econCount}; ${tr("фактичні врожаї", "observed yields")}: ${observations.length}`],
      [tr("Кліматичний сценарій", "Climate scenario"), `${tr("Опади", "Rainfall")}: ${num(scenario.precip_delta_pct || 0)}%; ${tr("температура", "temperature")}: +${num(scenario.temp_delta_c || 0)} °C`],
    ];
    const content = [
      { text: "FieldTwin", fontSize: 23, bold: true, color: "#17653a", margin: [0, 0, 0, 5] },
      { text: tr("Звіт про сівозміни", "Crop rotation report"), fontSize: 15, margin: [0, 0, 0, 5] },
      { text: new Date(snapshot.createdAt).toLocaleString(uk ? "uk-UA" : "en-GB"), style: "muted" },
      heading(tr("Введені дані", "Your inputs")), pair(inputRows),
      heading(t("s2.tab")), table([t("s2.year"), t("s2.crop"), t("s2.cover")], p.rotation.map((s, i) => [i + 1, name(s.crop), s.cover ? name(s.cover) : none]), [35, "*", "*"]),
      { text: tr("Збережено дані виконаного розрахунку. Детальні зміни — у додатку.", "Inputs from the completed calculation. Detailed overrides are in the appendix."), style: "muted" },
      heading(tr("Умови розрахунку", "Analysis context"), true),
      pair([
        [t("fs.climate"), `${result.field.climate.years.join("–")} · ${result.sources?.climate?.name || result.field.climate.source || "NASA POWER"}`],
        [t("fs.soil"), `${result.field.soil.source}; ${t("s1.sand")}: ${num(result.field.soil.sand)}; ${t("s1.clay")}: ${num(result.field.soil.clay)}; ${t("s1.om")}: ${num(result.field.soil.om)}`],
        [t("fs.slope"), `${num(result.field.slope_pct)}% · ${result.field.slope_source}`],
      ]),
      { text: t("r.scoreHelp"), margin: [0, 0, 0, 8] },
      { text: t("f.disclaimer"), style: "muted" },
    ];
    const crit = ["water", "income", "soc", "erosion", "nitrogen", "risk", "bare_days"];
    const factors = garden ? { income: .01, soc: 10, erosion: 10, nitrogen: 10 } : {};
    const units = garden ? (uk ? { income: "грн/сотку", soc: "кг C/сотку", erosion: "кг/сотку/рік", nitrogen: "г N/сотку" } : { income: "UAH/are", soc: "kg C/are", erosion: "kg/are/yr", nitrogen: "g N/are" }) : {};
    const metric = (k, v) => num(v == null ? null : v * (k === "risk" ? 100 : factors[k] || 1), ["soc", "erosion"].includes(k) ? (garden ? 1 : 2) : 0);
    const base = result.strategies.find((s) => s.archetype === "baseline") || result.strategies[0];
    for (const s of result.strategies) {
      const ex = s.explain[locale];
      const rankLabel = s.rank === 1 ? `#1 · ${t("best")}` : `#${s.rank} · ${ex.title}`;
      content.push(heading(rankLabel, s !== result.strategies[0]), { text: `${t("r.index")}: ${num(s.score, 0)}/100`, style: "muted" },
        { text: s.slots.map((slot) => name(slot.crop) + (slot.cover ? " + " + name(slot.cover) : "")).join(" → "), margin: [0, 8, 0, 10] });
      content.push(table([t("t.metric"), t("t.p50"), t("t.bad"), t("t.delta")], crit.map((k) => {
        const m = k === "bare_days" ? s.extra.bare_days : s.metrics[k], b = k === "bare_days" ? base.extra.bare_days : base.metrics[k];
        const delta = m.p50 == null || b.p50 == null || s === base ? "—" : (m.p50 > b.p50 ? "+" : "") + metric(k, m.p50 - b.p50);
        return [`${t("cl." + k)}, ${units[k] || t("u." + k)}`, metric(k, m.p50), metric(k, m.bad), delta];
      }), ["*", 75, 75, 75]));
      // Every tab is exported, regardless of which tab is currently selected.
      for (const key of ["why", "evidence", "benefits", "gaps", "risks"]) {
        const values = Array.isArray(ex[key]) ? ex[key] : [ex[key]];
        content.push(table([t("tab." + key)], values.filter(Boolean).map((v) => [v])));
      }
      content.push(heading(t("crops.title")), table([t("s4.cropCol"), t("crops.ry"), t("crops.def"), t("crops.irr"), t("crops.frost")],
        s.crops.map((v) => [name(v.crop), `${num(v.ry_p50 * 100, 0)}% / ${num(v.ry_p10 * 100, 0)}%`, num(v.deficit_p50, 0), num(v.irr_p50, 0), num(v.frost_share * 100, 0) + "%"]), ["*", 90, 70, 70, 65]));
    }
    if (charts.length) content.push(heading(tr("Графіки", "Charts"), true));
    for (let i = 0; i < charts.length; i++) {
      const chart = charts[i];
      content.push({ stack: [heading(chart.title), { image: chart.image, width: 515, margin: [0, 0, 0, 6] },
        ...(chart.note ? [{ text: chart.note, style: "muted" }] : [])], unbreakable: true,
        ...(i > 0 && i % 2 === 0 ? { pageBreak: "before" } : {}) });
    }
    const details = [];
    for (const [key, v] of Object.entries(p.params || {})) {
      const def = catalog.params[key];
      details.push([def?.[uk ? "uk" : "en"] || key, `${num(v, 5)} ${def?.unit || ""}`]);
    }
    for (const [id, values] of Object.entries(p.crop_overrides || {})) for (const [key, v] of Object.entries(values)) details.push([`${name(id)} · ${t("cp." + key)}`, num(v, 5)]);
    for (const [id, values] of Object.entries(p.econ_overrides || {})) for (const [key, v] of Object.entries(values)) if (v != null) details.push([`${name(id)} · ${t("cp.economics." + key)}`, num(v, 5)]);
    content.push(heading(tr("Додаток · Введені дані", "Appendix · Inputs"), true), pair([
      [t("s4.exclude"), join(c.excluded)], [t("s3.must"), join(c.must_include)],
      [tr("Змінені параметри", "Changed parameters"), details.length ? String(details.length) : unchanged],
    ]));
    if (details.length) content.push(pair(details));
    if (p.polygon) content.push(heading(t("s1.polygon")), table(["#", t("s1.lat"), t("s1.lon")], p.polygon.map((pt, i) => [i + 1, num(pt[0], 6), num(pt[1], 6)])));
    if (observations.length) content.push(heading(t("o.title")), table([t("o.crop"), t("o.year"), t(garden ? "o.unitGarden" : "o.unitField")], observations.map((v) => [name(v.crop), v.year, num(v.yield_t_ha * (garden ? 100 : 1), 2)])));
    if (result.calibration?.status === "ok") content.push(heading(tr("Звірка врожаїв", "Yield calibration")), table([t("o.crop"), t("o.year"), t("o.yield"), t("o.model"), t("o.corr")], result.calibration.rows.map((v) => [name(v.crop), v.year, ...[v.actual, v.model, v.corrected].map((x) => num(x * (garden ? 100 : 1), 2))])), { text: t(garden ? "o.unitGarden" : "o.unitField"), style: "muted" });
    // The bundled Roboto subset has Cyrillic but no arrow/checkmark glyphs.
    // Use readable text equivalents instead of silently printing empty squares.
    const safeText = (value) => typeof value === "string" ? value.replace(/→/g, "->").replace(/✓/g, "[+]")
      : Array.isArray(value) ? value.map(safeText)
      : value && typeof value === "object" ? Object.fromEntries(Object.entries(value).map(([k, v]) => [k, safeText(v)])) : value;
    return { pageSize: "A4", pageMargins: [36, 36, 36, 38], info: { title: tr("FieldTwin · Звіт про сівозміни", "FieldTwin · Crop rotation report"), author: "FieldTwin" },
      defaultStyle: { font: "Roboto", fontSize: 9, color: "#24352a", lineHeight: 1.15 },
      styles: { heading: { fontSize: 13, bold: true, color: "#17653a", margin: [0, 10, 0, 8] }, muted: { fontSize: 8, color: "#67746b" } },
      footer: (page, pages) => ({ text: `FieldTwin  ·  ${page} / ${pages}`, alignment: "right", margin: [36, 10, 36, 0], fontSize: 8, color: "#67746b" }),
      pageBreakBefore: (node, following) => node.style === "heading" && !following.length,
      content: safeText(content) };
  }
  async function download(definition, filename) {
    await load();
    // Keep failures observable so the UI can recover and offer a retry.
    const pdf = window.pdfMake.createPdf(definition);
    const blob = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("PDF generation timeout")), 60000);
      try {
        pdf.getBlob((value) => { clearTimeout(timer); resolve(value); });
      } catch (e) { clearTimeout(timer); reject(e); }
    });
    const url = URL.createObjectURL(blob), a = document.createElement("a");
    a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
  function captureCharts(charts) {
    // Render fresh light-theme charts, without changing the visible UI or
    // capturing an unfinished animation. All data comes from completed results.
    const copy = (v) => Array.isArray(v) ? v.map(copy) : v && typeof v === "object"
      ? Object.fromEntries(Object.entries(v).map(([k, value]) => [k, copy(value)])) : v;
    return charts.map(({ chart, title, note }) => {
      const canvas = document.createElement("canvas"); canvas.width = 1200; canvas.height = 600;
      const options = copy(chart.config.options);
      Object.assign(options, { responsive: false, animation: false, maintainAspectRatio: false, devicePixelRatio: 1, color: "#425547" });
      options.plugins = { ...options.plugins, tooltip: { enabled: false } };
      if (options.plugins.legend !== false) options.plugins.legend = { ...options.plugins.legend,
        labels: { ...options.plugins.legend?.labels, color: "#425547", font: { size: 18 } } };
      for (const axis of Object.values(options.scales || {})) {
        axis.ticks = { ...axis.ticks, color: "#425547", font: { size: 17 } };
        axis.title = { ...axis.title, color: "#425547", font: { size: 18 } };
        axis.grid = { ...axis.grid, color: "#dbe5dd" };
        if (axis.pointLabels) axis.pointLabels = { ...axis.pointLabels, color: "#425547", font: { size: 18 } };
        if (axis.angleLines) axis.angleLines = { ...axis.angleLines, color: "#dbe5dd" };
      }
      let rendered;
      try {
        rendered = new window.Chart(canvas, { type: chart.config.type, data: copy(chart.config.data), options });
        const ctx = canvas.getContext("2d"); ctx.save(); ctx.globalCompositeOperation = "destination-over";
        ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, canvas.width, canvas.height); ctx.restore();
        return { title, note, image: canvas.toDataURL("image/png") };
      } finally { rendered?.destroy(); }
    });
  }
  window.AgroReport = { build, download, captureCharts };
})();
