/* «Мережа на карті поля»: та сама схема з блоків, але розкладена на супутниковому знімку ділянки.
   - блок ставиться на карту (клік) і перетягується; труба між двома розміщеними блоками отримує довжину з карти;
   - трасу труби можна прокласти точками (обхід доріжок, грядок) — довжина = довжина траси;
   - зону можна обвести на карті — її площа йде в розрахунок;
   - «Висоти з карти» беруть рельєф (Copernicus DEM, 90 м) і ставлять перепади висот блоків (z) відносно джерела.
   Знімок — Esri World Imagery (безкоштовно, з атрибуцією; у багатьох місцях ~0,3–0,5 м/піксель); підкладка — OpenStreetMap.
   Довжини — геодезичні (Leaflet distance), площі — у локальній проєкції. Схема й карта — одна модель: зміна в одному видно в іншому. */
"use strict";
(function () {
  const { el, t, post, fmt, state } = T;
  const $ = (id) => document.getElementById(id);
  T.L({
    "nm.unplaced": ["Ще не на карті:", "Not on the map yet:"], "nm.all_placed": ["Усі блоки на карті.", "All blocks are on the map."],
    "nm.place_hint": ["Клацніть блок у списку, потім — місце на карті.", "Click a block in the list, then a spot on the map."],
    "nm.placing": ["Клацніть на карті, де стоїть «{b}». Esc — скасувати.", "Click on the map where «{b}» stands. Esc — cancel."],
    "nm.place": ["📍 Поставити на карту", "📍 Place on the map"], "nm.move": ["📍 Переставити на карті", "📍 Move on the map"],
    "nm.unplace": ["Прибрати з карти", "Remove from the map"],
    "nm.route": ["✏ Прокласти трасу по карті", "✏ Draw the route on the map"], "nm.route_clear": ["Пряма лінія", "Straight line"],
    "nm.routing": ["Клацайте точки траси «{s}» від «{a}» до «{b}». Подвійний клік або «Готово» — завершити, Esc — скасувати.",
      "Click the route points of «{s}» from «{a}» to «{b}». Double-click or «Done» to finish, Esc to cancel."],
    "nm.done": ["Готово", "Done"], "nm.cancel": ["Скасувати", "Cancel"],
    "nm.len_map": ["Довжина з карти: {m} м", "Length from the map: {m} m"], "nm.len_manual": ["Довжину введено вручну — карта її не змінює.", "The length was entered manually — the map does not change it."],
    "nm.len_sync": ["Брати довжину з карти", "Take the length from the map"],
    "nm.need_ends": ["Спершу поставте на карту обидва блоки цієї труби.", "Place both blocks of this pipe on the map first."],
    "nm.outline": ["▭ Обвести зону на карті", "▭ Outline the zone on the map"], "nm.outlining": ["Клацайте кути зони «{z}». Подвійний клік або «Готово» — завершити.", "Click the corners of zone «{z}». Double-click or «Done» to finish."],
    "nm.zone_area": ["Площа з карти: {a} м² (іде в розрахунок)", "Area from the map: {a} m² (used in the computation)"],
    "nm.elev": ["⛰ Висоти з карти", "⛰ Elevations from the map"], "nm.elev_done": ["Висоти взято з рельєфу (Copernicus DEM 90 м): перепад {d} м.", "Elevations taken from terrain (Copernicus DEM 90 m): drop {d} m."],
    "nm.elev_need": ["Поставте на карту хоча б два блоки.", "Place at least two blocks on the map."],
    "nm.fit": ["⌖ До ділянки", "⌖ To the plot"], "nm.plot": ["Межа ділянки", "Plot boundary"],
    "nm.no_plot": ["Оберіть сезон або ділянку — карта відкриється на ній.", "Select a season or plot — the map will open on it."],
    "nm.sat": ["Супутник (Esri)", "Satellite (Esri)"], "nm.osm": ["Карта (OSM)", "Map (OSM)"],
    "nm.total": ["Труби на карті: {n}, разом {m} м", "Pipes on the map: {n}, total {m} m"],
    "nm.help": ["Блоки — клацніть у списку й поставте на знімок; тягніть, щоб пересунути. Труба між розміщеними блоками бере довжину з карти. Оберіть трубу → «Прокласти трасу», зону → «Обвести».",
      "Blocks — click in the list and place them on the image; drag to move. A pipe between placed blocks takes its length from the map. Select a pipe → «Draw the route», a zone → «Outline»."],
  });
  const M = { map: null, on: false, layers: null, placing: null, drawing: null, temp: null };
  const C = () => T.cad;
  const geoOf = (b) => (b && Array.isArray(b.geo) ? b.geo : null);
  const distance = (pts) => { let d = 0; for (let i = 1; i < pts.length; i++) d += L.latLng(pts[i - 1]).distanceTo(L.latLng(pts[i])); return d; };
  function areaM2(poly) {
    const lat0 = poly.reduce((a, p) => a + p[0], 0) / poly.length;
    const xy = poly.map(([a, b]) => [b * 111320 * Math.cos((lat0 * Math.PI) / 180), a * 110540]);
    let s = 0; for (let i = 0; i < xy.length; i++) { const [x1, y1] = xy[i], [x2, y2] = xy[(i + 1) % xy.length]; s += x1 * y2 - x2 * y1; }
    return Math.abs(s) / 2;
  }
  const routeOf = (s) => {
    const a = geoOf(C().block(s.from)), b = geoOf(C().block(s.to));
    if (!a || !b) return null;
    return [a, ...((s.route || []).filter((p) => Array.isArray(p))), b];
  };
  /* довжини труб з карти (якщо їх не задано вручну) */
  function syncLengths() {
    let n = 0;
    for (const s of C().F().streams) {
      if (s.kind === "direct" || s.lenFromMap === false) continue;
      const r = routeOf(s); if (!r) continue;
      const m = Math.max(0.1, Math.round(distance(r) * 10) / 10);
      if (!s.params) s.params = {};
      if (s.params.length !== m) { s.params.length = m; n++; }
      s.lenFromMap = true;
    }
    for (const b of C().F().blocks) if (b.type === "zone" && Array.isArray(b.geoPoly) && b.geoPoly.length >= 3) {
      const a = Math.round(areaM2(b.geoPoly));
      if (b.params.area_m2 !== a) { b.params.area_m2 = a; n++; }
    }
    return n;
  }

  function plot() { return (state.tree || []).find((p) => p.id === state.plotId); }
  function ensureMap() {
    if (M.map) return;
    const box = $("fsMap");
    M.map = L.map(box, { zoomControl: false, maxZoom: 21, doubleClickZoom: false, zoomAnimation: true });
    L.control.zoom({ position: "bottomright" }).addTo(M.map);
    const sat = L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
      { maxZoom: 21, maxNativeZoom: 19, attribution: "Imagery © Esri, Maxar, Earthstar Geographics" });
    const osm = L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 21, maxNativeZoom: 19, attribution: "© OpenStreetMap" });
    sat.addTo(M.map);
    L.control.layers({ [t("nm.sat")]: sat, [t("nm.osm")]: osm }, {}, { position: "bottomleft" }).addTo(M.map);
    L.control.scale({ imperial: false }).addTo(M.map);
    M.layers = L.layerGroup().addTo(M.map);
    M.map.on("click", onClick);
    M.map.on("dblclick", () => finish());
    document.addEventListener("keydown", (e) => { if (M.on && e.key === "Escape") cancel(); });
  }
  function toPlot() {
    const p = plot(); if (!M.map) return;
    const pts = C().F().blocks.map(geoOf).filter(Boolean);
    const o = { animate: false };
    if (p && p.polygon && p.polygon.length >= 3) M.map.fitBounds(L.latLngBounds(p.polygon), { padding: [30, 30], maxZoom: 20, ...o });
    else if (pts.length) M.map.fitBounds(L.latLngBounds(pts), { padding: [60, 60], maxZoom: 20, ...o });
    else if (p) M.map.setView([p.lat, p.lon], 18, o);
    else M.map.setView([49.0, 31.4], 6, o);
  }

  function icon(b) {
    const cat = C().CAT(b.type), d = b.glyph || C().GLYPH[b.type] || "";
    const html = `<div class="nm-pin ${cat}${(C().sel() || {}).id === b.id ? " on" : ""}"><svg viewBox="0 0 24 24"><path d="${d}"/></svg><span>${String(b.name || "").replace(/[<>&]/g, "")}</span></div>`;
    return L.divIcon({ className: "nm-icon", html, iconSize: [34, 34], iconAnchor: [17, 17] });
  }
  function redraw() {
    if (!M.on || !M.map) return;
    syncLengths();
    M.layers.clearLayers();
    const p = plot();
    if (p && p.polygon && p.polygon.length >= 3) L.polygon(p.polygon, { color: "#ffd166", weight: 2, dashArray: "6 6", fill: false, interactive: false }).addTo(M.layers).bindTooltip(t("nm.plot"));
    const sel = C().sel() || {};
    for (const b of C().F().blocks) if (b.type === "zone" && Array.isArray(b.geoPoly) && b.geoPoly.length >= 3) {
      L.polygon(b.geoPoly, { color: "#5fd08a", weight: sel.id === b.id ? 3 : 2, fillOpacity: 0.18 }).addTo(M.layers)
        .bindTooltip(`${b.name} · ${fmt(b.params.area_m2, 0)} м²`, { sticky: true }).on("click", (e) => { L.DomEvent.stop(e); C().select({ kind: "block", id: b.id }); });
    }
    let total = 0, n = 0;
    for (const s of C().F().streams) {
      const r = routeOf(s); if (!r) continue;
      const on = sel.kind === "stream" && sel.id === s.id;
      const len = s.kind === "direct" ? 0 : (s.params && s.params.length) || distance(r);
      if (s.kind !== "direct") { total += len; n++; }
      L.polyline(r, { color: on ? "#ffffff" : "#3fa7ff", weight: on ? 6 : 4, opacity: 0.95, dashArray: s.kind === "direct" ? "4 6" : null }).addTo(M.layers)
        .bindTooltip(s.kind === "direct" ? (s.name || "") : `${s.name || ""} · ${fmt(len, 1)} м · Ø${fmt((s.params || {}).d_mm, 0)}`, { sticky: true })
        .on("click", (e) => { L.DomEvent.stop(e); C().select({ kind: "stream", id: s.id }); });
    }
    for (const b of C().F().blocks) {
      const g = geoOf(b); if (!g || b.type === "zone") continue;
      const m = L.marker(g, { icon: icon(b), draggable: true, riseOnHover: true }).addTo(M.layers);
      m.on("click", (e) => { L.DomEvent.stop(e); C().select({ kind: "block", id: b.id }); });
      m.on("dragstart", () => C().commit());
      m.on("dragend", () => { const ll = m.getLatLng(); b.geo = [+ll.lat.toFixed(7), +ll.lng.toFixed(7)]; C().changed(); });
    }
    if (M.drawing && M.drawing.pts.length) L.polyline(M.drawing.pts, { color: "#ffd166", weight: 3, dashArray: "5 5" }).addTo(M.layers);
    side(total, n);
  }
  function side(total, n) {
    const box = $("nmSide"); if (!box) return;
    const un = C().F().blocks.filter((b) => b.type !== "zone" && !geoOf(b));
    T.fill(box, el("b", {}, t("nm.unplaced")), " ",
      un.length ? un.map((b) => el("button", { class: "chip" + (M.placing === b.id ? " on" : ""), onclick: () => startPlace(b.id) }, b.name || b.id)) : el("span", { class: "hint" }, t("nm.all_placed")),
      el("span", { class: "sp" }), n ? el("span", { class: "hint" }, t("nm.total", { n: String(n), m: fmt(total, 1) })) : null,
      el("button", { onclick: elevations }, t("nm.elev")), el("button", { onclick: toPlot }, t("nm.fit")));
  }
  function banner(text, withDone) {
    const box = $("nmBanner"); if (!box) return;
    box.hidden = !text;
    T.fill(box, text || "", withDone ? [" ", el("button", { class: "primary", onclick: finish }, t("nm.done")), el("button", { onclick: cancel }, t("nm.cancel"))] : null);
  }
  function startPlace(id) {
    M.drawing = null; M.placing = id; M.armedAt = Date.now();
    setTimeout(() => { banner(t("nm.placing", { b: C().block(id).name || id })); redraw(); }, 0);  // не перемальовувати під час самого кліку
  }
  function onClick(e) {
    const tg = e.originalEvent && e.originalEvent.target;
    if ((tg && tg.closest && tg.closest(".nm-side, .nm-banner")) || (tg && !tg.isConnected) || Date.now() - (M.armedAt || 0) < 150) return;
    const ll = [+e.latlng.lat.toFixed(7), +e.latlng.lng.toFixed(7)];
    if (M.placing) {
      const b = C().block(M.placing); M.placing = null; banner("");
      if (b) { C().commit(); b.geo = ll; C().select({ kind: "block", id: b.id }); C().changed(); }
      return;
    }
    if (M.drawing) { M.drawing.pts.push(ll); redraw(); return; }
    C().select(null);
  }
  function startRoute(s) {
    const a = C().block(s.from), b = C().block(s.to);
    if (!geoOf(a) || !geoOf(b)) return T.say(t("nm.need_ends"));
    if (!M.on) toggle(true);
    M.placing = null; M.drawing = { kind: "route", id: s.id, pts: [geoOf(a)] };
    banner(t("nm.routing", { s: s.name || s.id, a: a.name || a.id, b: b.name || b.id }), true); redraw();
  }
  function startOutline(z) {
    if (!M.on) toggle(true);
    M.placing = null; M.drawing = { kind: "zone", id: z.id, pts: [] };
    banner(t("nm.outlining", { z: z.name || z.id }), true); redraw();
  }
  function finish() {
    const d = M.drawing; if (!d) return;
    M.drawing = null; banner("");
    C().commit();
    if (d.kind === "route") { const s = C().stream(d.id); if (s) { s.route = d.pts.slice(1); s.lenFromMap = true; } }
    else if (d.pts.length >= 3) { const z = C().block(d.id); if (z) z.geoPoly = d.pts; }
    C().changed();
  }
  function cancel() { M.placing = null; M.drawing = null; banner(""); redraw(); }

  async function elevations() {
    const bs = C().F().blocks.filter((b) => geoOf(b) && b.type !== "zone");
    if (bs.length < 2) return T.say(t("nm.elev_need"));
    try {
      const r = await T.busy("busy.cad", () => post("/network/elevation", { points: bs.map(geoOf) }));
      const src = bs.find((b) => C().SOURCES.includes(b.type)) || bs[0];
      const z0 = r.elevation[bs.indexOf(src)];
      C().commit();
      bs.forEach((b, i) => {
        b.ground_m = r.elevation[i];
        if (b.type === "source_well" || (b.type === "pump" && (b.params.z || 0) < -2)) return;  // глибина свердловини й насоса в ній — не з рельєфу
        b.params.z = Math.round((r.elevation[i] - z0) * 10) / 10;
      });
      const zs = r.elevation; T.say(t("nm.elev_done", { d: fmt(Math.max(...zs) - Math.min(...zs), 1) }), true);
      C().changed();
    } catch (e) { T.fail(e); }
  }

  function toggle(force) {
    M.on = force === undefined ? !M.on : !!force;
    const box = $("fsMap"), svg = $("cadSvg");
    if (!box) return;
    box.hidden = !M.on; svg.style.visibility = M.on ? "hidden" : "";
    $("fsMapBtn").textContent = t(M.on ? "f.on_scheme" : "f.on_map");
    $("fsHelp").textContent = t(M.on ? "nm.help" : "f.help");
    if (M.on) {
      if (!box.querySelector("#nmSide")) {
        const sideBox = el("div", { class: "nm-side", id: "nmSide" }), ban = el("div", { class: "nm-banner", id: "nmBanner", hidden: true });
        box.append(sideBox, ban);
        // кліки по панелях не мають доходити до карти (інакше блок «ставився» під кнопкою)
        for (const x of [sideBox, ban]) { L.DomEvent.disableClickPropagation(x); L.DomEvent.disableScrollPropagation(x); }
      }
      if (!plot() && !state.plotId) T.say(t("nm.no_plot"));
      const first = !M.map;
      ensureMap();
      requestAnimationFrame(() => { M.map.invalidateSize({ animate: false, pan: false }); if (first) toPlot(); redraw(); });
    } else { cancel(); C().fit(); }
  }

  /* кнопки у властивостях блока / труби / зони (схема і карта — одна модель) */
  function blockExtra(b) {
    if (b.type === "zone") {
      return el("div", { class: "nm-extra" }, Array.isArray(b.geoPoly) && b.geoPoly.length >= 3 ? el("p", { class: "hint" }, t("nm.zone_area", { a: fmt(b.params.area_m2, 0) })) : null,
        el("button", { onclick: () => startOutline(b) }, t("nm.outline")));
    }
    return el("div", { class: "nm-extra" }, el("button", { onclick: () => { if (!M.on) toggle(true); startPlace(b.id); } }, t(geoOf(b) ? "nm.move" : "nm.place")),
      geoOf(b) ? el("button", { class: "link", onclick: () => { C().commit(); delete b.geo; C().changed(); } }, t("nm.unplace")) : null,
      b.ground_m != null ? el("p", { class: "hint" }, `⛰ ${fmt(b.ground_m, 1)} м н. р. м.`) : null);
  }
  function streamExtra(s) {
    if (s.kind === "direct") return null;
    const r = routeOf(s);
    return el("div", { class: "nm-extra" },
      r ? el("p", { class: "hint" }, s.lenFromMap === false ? t("nm.len_manual") : t("nm.len_map", { m: fmt(distance(r), 1) })) : null,
      el("div", { class: "btns" }, el("button", { onclick: () => startRoute(s) }, t("nm.route")),
        s.route && s.route.length ? el("button", { class: "link", onclick: () => { C().commit(); delete s.route; C().changed(); } }, t("nm.route_clear")) : null,
        r && s.lenFromMap === false ? el("button", { class: "link", onclick: () => { C().commit(); s.lenFromMap = true; C().changed(); } }, t("nm.len_sync")) : null));
  }

  T.netmap = { toggle, redraw, blockExtra, streamExtra, syncLengths, isOn: () => M.on };
})();
