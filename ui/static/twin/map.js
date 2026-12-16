/* Вкладка «Карта»: ділянки (контури або точки) за станом сезону на обрану дату; малювання контуру ділянки. */
"use strict";
(function () {
  const { $, el, t, api, state, fmt } = T;
  const M = { map: null, layer: null, draw: null, pts: [], drawing: false, data: null, dates: [] };
  const LAYERS = {
    aw_pct: { v: (f, i) => f.aw_pct && f.aw_pct[i], k: (x) => x / 100, f: (x) => fmt(x, 0) + "%" },
    ks: { v: (f, i) => f.ks && f.ks[i], k: (x) => (x - 0.3) / 0.7, f: (x) => fmt(x, 2) },
    ndvi: { v: (f, i) => f.ndvi && f.ndvi[i], k: (x) => (x - 0.15) / 0.73, f: (x) => fmt(x, 2) },
  };
  T.L({
    "m.title": ["Карта ділянок", "Plots map"], "m.layer": ["Показник", "Layer"], "m.date": ["Дата", "Date"], "layer.aw_pct": ["Доступна вода", "Available water"],
    "layer.ks": ["Водний стрес Ks", "Water stress Ks"], "layer.ndvi": ["NDVI (модель)", "NDVI (model)"], "m.draw": ["Намалювати контур ділянки", "Draw the plot outline"],
    "m.done": ["Готово", "Done"], "m.cancel": ["Скасувати", "Cancel"], "m.use_area": ["взяти площу з контуру", "use the area of the outline"],
    "m.draw_hint": ["Клацайте по межі ділянки по черзі; «Готово» — замкнути контур (щонайменше 3 точки).", "Click along the plot boundary; “Done” closes the outline (at least 3 points)."],
    "m.saved": ["Контур збережено: {a} м².", "Outline saved: {a} m²."], "m.nodata": ["немає даних на цю дату", "no data for this date"],
    "m.legend": ["{l}: низько → високо", "{l}: low → high"], "m.legend2": ["сірий — немає даних; клік по ділянці — обрати її сезон", "grey — no data; click a plot to select its season"],
    "busy.map": ["Рахую стан усіх сезонів для карти…", "Computing all seasons for the map…"],
  });

  function build(main) {
    main.className = "tab one";
    main.append(el("section", {}, el("h2", {}, t("m.title")),
      el("div", { class: "map-top" }, T.field("mapLayer", t("m.layer"), T.select("mapLayer", Object.keys(LAYERS).map((k) => [k, t("layer." + k)]), "aw_pct")),
        T.field("mapSlider", t("m.date"), el("input", { id: "mapSlider", type: "range", min: 0, max: 0, value: 0 })),
        el("div", { class: "btns" }, el("b", { id: "mapDate" }), el("button", { id: "drawBtn", onclick: startDraw }, t("m.draw")),
          el("label", { class: "hint", id: "useAreaBox", hidden: true }, el("input", { type: "checkbox", id: "useArea" }), " ", t("m.use_area")),
          el("button", { id: "drawDone", class: "primary", hidden: true, onclick: saveDraw }, t("m.done")), el("button", { id: "drawCancel", hidden: true, onclick: stopDraw }, t("m.cancel")))),
      el("p", { class: "hint", id: "mapHint" }), el("div", { id: "map" }), el("div", { class: "legend", id: "mapLegend" })));
    $("mapLayer").addEventListener("change", () => render(false));
    $("mapSlider").addEventListener("input", (e) => { e.target.dataset.touched = "1"; render(false); });
    M.map = null;
  }
  function ensureMap() {
    if (M.map || !window.L) return;
    M.map = L.map("map").setView([49.0, 31.0], 6);
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "© OpenStreetMap" }).addTo(M.map);
    M.layer = L.layerGroup().addTo(M.map); M.draw = L.layerGroup().addTo(M.map);
    M.map.on("click", (e) => { if (M.drawing) { M.pts.push([e.latlng.lat, e.latlng.lng]); preview(); } });
  }
  async function show() {
    ensureMap(); setTimeout(() => M.map && M.map.invalidateSize(), 50);
    M.data = await T.busy("busy.map", () => api("/map"));
    M.dates = [...new Set(M.data.fields.flatMap((f) => f.dates || []))].sort();
    const sl = $("mapSlider"); sl.max = Math.max(0, M.dates.length - 1); if (!sl.dataset.touched) sl.value = sl.max;
    render(true);
  }
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  function render(fit) {
    if (!M.map) return;
    const key = $("mapLayer").value, lay = LAYERS[key], day = M.dates[+$("mapSlider").value];
    $("mapDate").textContent = day ? T.date(day) + "." + day.slice(0, 4) : "—";
    M.layer.clearLayers();
    const bounds = [], dark = T.css("--heading");
    for (const f of M.data.fields) {
      const i = f.dates ? f.dates.indexOf(day) : -1, v = i >= 0 ? lay.v(f, i) : null, col = v == null ? "#999" : T.ramp(lay.k(v)), cur = f.field_id === state.fid;
      const tip = `<b>${esc(f.name)}</b> · ${f.year}<br>${esc(T.cropName(f.crop))}<br>${esc(t("layer." + key))}: ${v == null ? esc(t("m.nodata")) : lay.f(v)}` +
        (f.weather_source && f.weather_source.kind === "demo" ? "<br><i>demo</i>" : "") + (f.error ? "<br>" + esc(T.msg(f.error)) : "");
      let shape;
      if (f.polygon && f.polygon.length >= 3) { shape = L.polygon(f.polygon, { color: cur ? dark : col, weight: cur ? 3 : 1, fillColor: col, fillOpacity: 0.65 }); bounds.push(...f.polygon); }
      else { shape = L.circleMarker([f.lat, f.lon], { radius: cur ? 12 : 9, color: dark, weight: cur ? 3 : 1, fillColor: col, fillOpacity: 0.85 }); bounds.push([f.lat, f.lon]); }
      shape.bindTooltip(tip); shape.on("click", () => { if (!M.drawing) { $("seasonSel").value = f.field_id; $("seasonSel").dispatchEvent(new Event("change")); } }); shape.addTo(M.layer);
    }
    if (fit && bounds.length) M.map.fitBounds(bounds, { padding: [40, 40], maxZoom: 16 });
    T.fill($("mapLegend"), el("span", {}, el("i", { style: `background:linear-gradient(90deg,${[0, 0.25, 0.5, 0.75, 1].map((x) => T.ramp(x)).join(",")})` }), t("m.legend", { l: t("layer." + key) })), el("span", {}, t("m.legend2")));
  }
  function preview() { M.draw.clearLayers(); if (M.pts.length) L.polyline(M.pts.concat(M.pts.length > 2 ? [M.pts[0]] : []), { color: "#b5412f", dashArray: "4 4" }).addTo(M.draw); M.pts.forEach((p) => L.circleMarker(p, { radius: 4, color: "#b5412f" }).addTo(M.draw)); }
  function toggle(on) { $("drawBtn").hidden = on; $("drawDone").hidden = !on; $("drawCancel").hidden = !on; $("useAreaBox").hidden = !on; $("mapHint").textContent = on ? t("m.draw_hint") : ""; }
  function startDraw() { M.drawing = true; M.pts = []; preview(); toggle(true); }
  function stopDraw() { M.drawing = false; M.pts = []; preview(); toggle(false); }
  async function saveDraw() {
    try {
      const r = await api(`/plots/${state.plotId}/outline`, { method: "PUT", body: { polygon: M.pts, use_area: $("useArea").checked } });
      T.say(t("m.saved", { a: fmt(r.outline_area_m2, 0) }), true); stopDraw(); await T.reloadTree(state.fid); await show();
    } catch (e) { T.fail(e); }
  }
  T.tab("map", { build, show, needs: "plot" });
})();
