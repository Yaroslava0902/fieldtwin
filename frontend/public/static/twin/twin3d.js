/* 3D-двійник поля (three.js). Рослини генеруються з моделі на обраний день: висота, покриття/LAI, водний стрес,
   фаза розвитку, плоди за накопиченим урожаєм. Ґрунт у розрізі — шари за вологістю, корені до глибини з моделі.
   Полив — з конструктора (якщо зона прив'язана до поля) або за способом поливу поля. Два вигляди: «природний»
   і «хмара точок» (як скан LiDAR: точки вибираються з поверхонь тієї самої сцени). Опційно — скан PLY поруч. */
import * as THREE from "three";
import { OrbitControls } from "/vendor/three/addons/OrbitControls.js";
import { PLYLoader } from "/vendor/three/addons/PLYLoader.js";
import { MeshSurfaceSampler } from "/vendor/three/addons/MeshSurfaceSampler.js";

const T = window.T;
const { $, el, api, state, fmt } = T;
const tr = T.t;           // переклад (ім'я t зайняте параметрами часу/інтерполяції нижче)
T.L({
  "v.mode": ["Вигляд", "View"], "v.natural": ["Природний", "Natural"], "v.points": ["Хмара точок (як LiDAR)", "Point cloud (LiDAR-like)"],
  "v.color": ["Колір точок", "Point colour"], "v.c_true": ["справжні кольори", "true colours"], "v.c_height": ["висота (палітра LiDAR)", "height (LiDAR palette)"],
  "v.c_state": ["стан: стрес листя, волога ґрунту", "state: leaf stress, soil moisture"], "v.day": ["День сезону", "Season day"], "v.play": ["▶ Сезон", "▶ Season"], "v.pause": ["⏸ Пауза", "⏸ Pause"],
  "v.reset": ["Перебудувати сцену і камеру", "Rebuild the scene and camera"], "v.shot": ["Знімок PNG", "PNG snapshot"],
  "v.hint": ["Миша: обертати — ліва кнопка, зсув — права, масштаб — коліщатко. Рослини згенеровано з моделі на обраний день (висота, покриття, LAI, стрес — колір листя, фаза, плоди за урожаєм); передня стінка — ґрунт у розрізі з коренями. Полив — зі схеми креслення, прив'язаної до сезону, або за способом поливу. Це візуалізація моделі, а не скан.",
    "Mouse: rotate — left button, pan — right, zoom — wheel. Plants are generated from the model for the chosen day (height, cover, LAI, stress as leaf colour, stage, fruit by yield); the front wall is a soil section with roots. Irrigation comes from the linked network drawing or the irrigation method. This visualises the model; it is not a scan."],
  "v.scan": ["Скан ділянки (PLY) — фізичний двійник поруч із цифровим", "Plot scan (PLY) — the physical twin next to the digital one"],
  "v.scan_hint": ["Файл .ply з LiDAR-застосунку телефона (Polycam, 3d Scanner App, Scaniverse) або з фотограметрії (Meshroom, COLMAP). Великі хмари проріджуються до 600 тис. точок.",
    "A .ply file from a phone LiDAR app (Polycam, 3d Scanner App, Scaniverse) or photogrammetry (Meshroom, COLMAP). Large clouds are thinned to 600 k points."],
  "v.file": ["Файл PLY", "PLY file"], "v.up": ["Вісь «вгору»", "Up axis"], "v.auto": ["визначити", "detect"], "v.unit": ["Одиниці", "Units"], "v.m": ["метри", "metres"], "v.cm": ["сантиметри", "centimetres"],
  "v.mm": ["міліметри", "millimetres"], "v.place": ["Розміщення", "Placement"], "v.side": ["поруч із моделлю", "next to the model"], "v.overlay": ["накласти на модель", "overlay the model"],
  "v.points_n": ["{n} тис. точок", "{n} k points"], "v.label": ["Цифровий двійник: {c}", "Digital twin: {c}"], "v.scan_label": ["Фізичний двійник (скан)", "Physical twin (scan)"],
  "v.h1": ["Доступна вода {aw}% · Ks {ks} · корені {zr} м", "Available water {aw}% · Ks {ks} · roots {zr} m"],
  "v.h2": ["Покриття {cc}% · LAI {lai} · висота {h} см · урожай {y} т/га (сух.)", "Cover {cc}% · LAI {lai} · height {h} cm · yield {y} t/ha (dry)"],
  "v.h3": ["Дощ {r} мм · полив {i} мм · {tmin}…{tmax} °C", "Rain {r} mm · irrigation {i} mm · {tmin}…{tmax} °C"],
  "v.irr_net": ["Полив: креслення «{n}»", "Irrigation: drawing “{n}”"], "v.irr_method": ["Полив: {m} (за способом поливу сезону)", "Irrigation: {m} (from the season’s method)"],
  "v.irr.drip_tape": ["крапельний", "drip"], "v.irr.pivot": ["кругова машина", "centre pivot"], "v.irr.nozzle": ["шланг", "hose"], "v.irr.sprinkler": ["дощування", "sprinkler"], "v.demo": [" · демо-клімат", " · demo climate"],
  "v.scans_none": ["Збережених сканів немає.", "No saved scans."], "v.show": ["показати", "show"], "v.del": ["видалити", "delete"], "busy.scan_up": ["Завантажую скан…", "Uploading the scan…"],
  "busy.scan_read": ["Читаю хмару точок…", "Reading the point cloud…"], "v.ply_fail": ["Не вдалося прочитати PLY: {e}", "Could not read the PLY: {e}"],
  "v.scan_info": ["{n} тис. точок{thin}; вісь «вгору» — {up}; висота рослин зі скану ≈ {h} см (98-й − 2-й перцентиль), у моделі на цей день — {m} см.", "{n} k points{thin}; up axis — {up}; plant height from the scan ≈ {h} cm (98th − 2nd percentile), the model on this day — {m} cm."],
  "v.thin": [" (проріджено ×{k})", " (thinned ×{k})"], "v.save_h": ["Записати цю висоту в журнал", "Record this height in the journal"], "v.saved_h": ["Висоту зі скану записано в журнал (джерело: скан).", "The scan height is recorded in the journal (source: scan)."],
  "v.scan_warn": ["Висота зі скану — грубо: перевірте, що в скані лише ділянка з рослинами (без дерев за межею, людей, стін).", "Height from a scan is rough: make sure the scan holds only the plot with plants (no trees beyond, people or walls)."],
});
const V = { inited: false, S: null, L: null, day: 0, mode: "natural", cmode: "true", play: false, built: null,
  scan: null, scanMeta: null, fxT: 0, layoutFid: null };

/* ------------------------------------------------------------------ допоміжне */
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const UP = new THREE.Vector3(0, 1, 0);
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const lerp = (a, b, t) => a + (b - a) * t;
const C = (h) => new THREE.Color(h);
function mix(c1, c2, t) { return c1.clone().lerp(c2, clamp(t, 0, 1)); }
function turbo(t) { // наближення палітри Turbo (як у сканах LiDAR)
  t = clamp(t, 0, 1);
  const r = 0.1357 + t * (4.5974 - t * (42.3277 - t * (130.5887 - t * (150.5666 - t * 58.1375))));
  const g = 0.0914 + t * (2.1856 + t * (4.8052 - t * (14.0195 - t * (4.2109 + t * 2.7747))));
  const b = 0.1067 + t * (12.5925 - t * (60.1097 - t * (109.0745 - t * (88.5066 - t * 26.8183))));
  return new THREE.Color(clamp(r, 0, 1), clamp(g, 0, 1), clamp(b, 0, 1));
}
function quatTo(dir) { return new THREE.Quaternion().setFromUnitVectors(UP, dir.clone().normalize()); }

/* ------------------------------------------------------------------ геометрії (одна на тип, далі інстансинг) */
function bentPlane(w, l, segs, bend, taper, shape) {
  const g = new THREE.PlaneGeometry(w, l, 2, segs); g.translate(0, l / 2, 0);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i) / l, x = p.getX(i);
    const wf = shape === "ellipse" ? Math.sin(Math.PI * Math.min(0.999, y * 0.92 + 0.04)) : (1 - taper * y);
    p.setX(i, x * wf); p.setZ(i, -bend * y * y * l);
  }
  g.computeVertexNormals(); return g;
}
function lobedLeaf() {
  const s = new THREE.Shape(); const n = 5, pts = [];
  for (let k = 0; k <= 60; k++) {
    const a = Math.PI * (k / 60) * 2 - Math.PI / 2, lobes = 0.78 + 0.22 * Math.abs(Math.cos(a * n / 2));
    const r = 0.5 * lobes * (a > Math.PI * 1.35 && a < Math.PI * 1.65 ? 0.6 : 1);
    pts.push(new THREE.Vector2(Math.cos(a) * r, 0.5 + Math.sin(a) * r));
  }
  s.setFromPoints(pts); const g = new THREE.ShapeGeometry(s, 2);
  const p = g.attributes.position; for (let i = 0; i < p.count; i++) { const y = p.getY(i); p.setZ(i, -0.12 * y * y); }
  g.computeVertexNormals(); return g;
}
const GEO = {
  stem: (() => { const g = new THREE.CylinderGeometry(0.75, 1, 1, 7, 1); g.translate(0, 0.5, 0); return g; })(),
  strap: bentPlane(0.09, 1, 8, 0.45, 0.6),
  blade: bentPlane(0.03, 1, 4, 0.25, 0.85),
  broad: bentPlane(0.55, 1, 6, 0.18, 0, "ellipse"),
  lobed: lobedLeaf(),
  petal: bentPlane(0.35, 1, 2, 0.1, 0, "ellipse"),
  sphere: new THREE.SphereGeometry(1, 10, 8),
  disc: (() => { const g = new THREE.CylinderGeometry(1, 1, 0.25, 18, 1); return g; })(),
};

/* Колектор інстансів: кожен тип → масив {m, c}. */
function Bag() { this.items = {}; }
const BASE_W = { strap: 0.09, blade: 0.03, broad: 0.55, lobed: 1.0, petal: 0.35 };
Bag.prototype.add = function (kind, pos, quat, scale, color) {
  // площа поверхні (м²) — щоб у режимі хмари точок щільність точок була однаковою на всіх поверхнях
  let area;
  if (kind === "stem") area = 2 * Math.PI * scale.x * scale.y;
  else if (kind === "sphere") area = 4 * Math.PI * scale.x * Math.max(scale.x, scale.y) * 0.8;
  else if (kind === "disc") area = 2 * Math.PI * scale.x * scale.x;
  else area = scale.x * scale.y * (BASE_W[kind] || 0.5) * 0.75;
  (this.items[kind] ||= []).push({ m: new THREE.Matrix4().compose(pos, quat, scale), c: color, a: Math.max(area, 1e-5) });
};
Bag.prototype.stem = function (p0, p1, r, color) {
  const d = p1.clone().sub(p0), L = d.length(); if (L < 1e-4) return;
  this.add("stem", p0, quatTo(d), new THREE.Vector3(r, L, r), color);
};
Bag.prototype.leaf = function (kind, p, dir, roll, size, color, wscale = 1) {
  const q = quatTo(dir); q.multiply(new THREE.Quaternion().setFromAxisAngle(UP, roll));
  this.add(kind, p, q, new THREE.Vector3(size * wscale, size, size), color);
};
Bag.prototype.ball = function (p, r, color, stretch = 1, dir) {
  this.add("sphere", p, dir ? quatTo(dir) : new THREE.Quaternion(), new THREE.Vector3(r, r * stretch, r), color);
};

/* ------------------------------------------------------------------ стан рослини на день */
function plantState(i) {
  const S = V.S, w = S.water, p = S.plant.daily, sb = S.stage_bounds, pr = S.plant.params;
  const k0 = Math.max(0, i - 6); let ks = 0; for (let k = k0; k <= i; k++) ks += w.ks[k]; ks /= (i - k0 + 1);
  const yEnd = Math.max(...p.yield_g_m2, 1e-6);
  return { dvs: w.dvs[i], b1: sb[0], b2: sb[1], b3: sb[2], cc: p.cc[i], ccx: Math.max(...p.cc_pot, 0.05), lai: p.lai[i],
    h: p.height_m[i], hmax: Math.max(...p.height_m, 0.05), ks, yrel: p.yield_g_m2[i] / yEnd, yEnd,
    fill: clamp((w.dvs[i] - sb[1]) / Math.max(1 - sb[1], 1e-3), 0, 1), zr: w.zr[i], aw: w.aw_pct[i],
    perennial: !!pr.perennial, crop: S.crop };
}
function leafColor(st, rnd, autumn = 0) {
  const green = C(0x3f8f3a), stress = C(0xb7a24a), dead = C(0x9c7a3c);
  let c = mix(green, stress, (1 - st.ks) * 1.4);
  const sen = st.perennial ? 0 : clamp((st.dvs - st.b3) / Math.max(1 - st.b3, 1e-3), 0, 1);
  c = mix(c, dead, Math.max(sen * 0.9, autumn));
  c.offsetHSL((rnd() - 0.5) * 0.03, (rnd() - 0.5) * 0.1, (rnd() - 0.5) * 0.08);
  return c;
}

/* ------------------------------------------------------------------ архетипи рослин */
const ARCH = { maize: "maize", sweet_corn: "maize", winter_wheat: "cereal", spring_barley: "cereal", sunflower: "sunflower",
  tomato: "tomato", pepper: "tomato", cucumber: "cucumber", watermelon: "cucumber", lawn: "lawn", apple: "tree", cherry: "tree",
  grape: "vine", strawberry: "herb", potato: "herb", soybean: "herb", peas: "herb", green_beans: "herb", sugar_beet: "herb",
  onion: "herb", cabbage: "herb", carrot: "herb", winter_rapeseed: "herb" };
const LAYOUT = { // ширина міжрядь, крок у ряду (м), розмір фрагмента (м)
  maize: [0.7, 0.25, 10, 9], cereal: [0.15, 0.15, 6, 6], sunflower: [0.7, 0.35, 10, 9], tomato: [1.2, 0.5, 9, 7],
  cucumber: [1.5, 0.4, 9, 7], herb: [0.75, 0.3, 8, 7], lawn: [0, 0, 7, 6], tree: [3.5, 1.4, 14, 11], vine: [2.5, 1.2, 12, 10] };

function buildMaize(bag, x, z, st, R) {
  const H = Math.max(0.05, st.h), n = 14, shown = Math.max(2, Math.round(n * clamp(st.dvs / st.b2, 0.12, 1)));
  const stemC = mix(C(0x6f9e3a), C(0xb59a58), clamp((st.dvs - st.b3) * 3, 0, 1));
  bag.stem(new THREE.Vector3(x, 0, z), new THREE.Vector3(x, H, z), 0.012 + 0.008 * clamp(st.dvs * 2, 0, 1), stemC);
  const az0 = R() * Math.PI * 2;
  for (let k = 0; k < shown; k++) {
    const y = H * (0.08 + 0.82 * k / n), az = az0 + (k % 2) * Math.PI + (R() - 0.5) * 0.5;
    const len = (0.45 + 0.5 * Math.sin(Math.PI * (k + 1) / (n + 1))) * clamp(H / 1.6, 0.3, 1.2) * Math.sqrt(st.cc / st.ccx + 0.05);
    const dir = new THREE.Vector3(Math.cos(az), 1.4 - 0.05 * k, Math.sin(az));
    bag.leaf("strap", new THREE.Vector3(x, y, z), dir, az + Math.PI / 2, len, leafColor(st, R), 1.2);
  }
  if (st.dvs > st.b2 - 0.05) for (let k = 0; k < 6; k++) {
    const a = k / 6 * Math.PI * 2; bag.stem(new THREE.Vector3(x, H, z), new THREE.Vector3(x + 0.08 * Math.cos(a), H + 0.18, z + 0.08 * Math.sin(a)), 0.003, C(0xd6c48a));
  }
  if (st.dvs > st.b2) {
    const sz = 0.03 + 0.05 * st.fill, y = H * 0.55, a = az0 + 0.6;
    bag.ball(new THREE.Vector3(x + 0.05 * Math.cos(a), y, z + 0.05 * Math.sin(a)), sz, mix(C(0x8fb35a), C(0xcdb36a), st.fill), 2.6, new THREE.Vector3(Math.cos(a), 2.5, Math.sin(a)));
  }
}
function buildCereal(bag, x, z, st, R) {
  const H = Math.max(0.03, st.h), tillers = 3 + Math.floor(R() * 3), ripe = clamp((st.dvs - st.b3) / Math.max(1 - st.b3, 1e-3) * 1.3, 0, 1);
  const col = () => mix(leafColor(st, R), C(0xd8b75a), ripe);
  for (let k = 0; k < 5; k++) {
    const a = R() * Math.PI * 2; bag.leaf("blade", new THREE.Vector3(x, 0, z), new THREE.Vector3(Math.cos(a) * 0.5, 1.5, Math.sin(a) * 0.5), a, Math.min(0.35, H * 0.7 + 0.05), col());
  }
  if (st.dvs > st.b1) for (let k = 0; k < tillers; k++) {
    const a = R() * Math.PI * 2, top = new THREE.Vector3(x + 0.04 * Math.cos(a), H, z + 0.04 * Math.sin(a));
    bag.stem(new THREE.Vector3(x, 0, z), top, 0.0025, col());
    if (st.dvs > st.b2 - 0.08) bag.ball(top.clone().add(new THREE.Vector3(0, 0.04, 0)), 0.012, mix(C(0x9dbb5a), C(0xe0c06a), ripe), 4);
  }
}
function buildSunflower(bag, x, z, st, R) {
  const H = Math.max(0.05, st.h), n = 16, shown = Math.max(2, Math.round(n * clamp(st.dvs / st.b2, 0.12, 1)));
  bag.stem(new THREE.Vector3(x, 0, z), new THREE.Vector3(x, H, z), 0.018, mix(C(0x5f8f35), C(0x8a7244), clamp((st.dvs - st.b3) * 3, 0, 1)));
  for (let k = 0; k < shown; k++) {
    const y = H * (0.1 + 0.75 * k / n), az = k * 2.4 + R() * 0.3;
    const size = (0.22 + 0.12 * Math.sin(Math.PI * k / n)) * Math.sqrt(st.cc / st.ccx + 0.05);
    bag.leaf("broad", new THREE.Vector3(x, y, z), new THREE.Vector3(Math.cos(az), 0.5, Math.sin(az)), az, size, leafColor(st, R), 1.3);
  }
  if (st.dvs > st.b2 - 0.1) {
    const r = 0.05 + 0.1 * clamp((st.dvs - st.b2 + 0.1) * 4, 0, 1), droop = st.dvs > st.b2 + 0.1 ? 0.9 : 0.1;
    const dir = new THREE.Vector3(1, 1 - droop, 0).normalize(), c = new THREE.Vector3(x, H + 0.02, z);
    bag.add("disc", c, quatTo(dir), new THREE.Vector3(r, r, r), st.dvs > st.b3 ? C(0x5a4026) : C(0x6b4a22));
    if (st.dvs < st.b3 + 0.05) for (let k = 0; k < 18; k++) {
      const a = k / 18 * Math.PI * 2, perp = new THREE.Vector3(0, Math.cos(a), Math.sin(a)).applyQuaternion(quatTo(dir)).normalize();
      bag.leaf("petal", c.clone().add(perp.clone().multiplyScalar(r)), perp, 0, r * 0.7, C(0xf2c12e));
    }
  }
}
function buildTomato(bag, x, z, st, R, cucumber = false) {
  const H = Math.max(0.05, st.h), base = new THREE.Vector3(x, 0, z);
  if (st.dvs > 0.02) bag.stem(new THREE.Vector3(x + 0.08, 0, z), new THREE.Vector3(x + 0.08, cucumber ? 0 : Math.max(H, 1.0) + 0.1, z), 0.008, C(0x8a6a44));
  const stems = cucumber ? 1 : 4, leaves = Math.round(6 + 22 * clamp(st.cc / st.ccx, 0, 1));
  for (let s = 0; s < stems; s++) {
    const a = R() * 6.28, top = new THREE.Vector3(x + (cucumber ? 0.05 : 0.18) * Math.cos(a), H, z + (cucumber ? 0.05 : 0.18) * Math.sin(a));
    bag.stem(base, top, 0.008, C(0x5e8a3a));
    for (let k = 0; k < leaves / stems; k++) {
      const t = (k + 1) / (leaves / stems + 1), p = base.clone().lerp(top, t), az = R() * 6.28;
      bag.leaf(cucumber ? "lobed" : "broad", p, new THREE.Vector3(Math.cos(az), cucumber ? 0.2 : 0.7, Math.sin(az)), az,
        (cucumber ? 0.16 : 0.09) * (0.7 + 0.6 * R()), leafColor(st, R), cucumber ? 1 : 0.8);
    }
  }
  if (st.dvs > st.b2 - 0.08 && st.dvs < st.b3 + 0.1) for (let k = 0; k < 4; k++) {
    const p = new THREE.Vector3(x + (R() - 0.5) * 0.3, H * (0.3 + 0.6 * R()), z + (R() - 0.5) * 0.3);
    bag.ball(p, 0.012, C(0xf3d23a));
  }
  if (st.dvs > st.b2) {
    const n = Math.round((cucumber ? 4 : 10) * clamp(st.yrel * 1.3, 0.15, 1));
    for (let k = 0; k < n; k++) {
      const p = new THREE.Vector3(x + (R() - 0.5) * 0.35, H * (0.15 + 0.55 * R()), z + (R() - 0.5) * 0.35);
      const ripe = clamp((st.dvs - (st.b2 + (st.b3 - st.b2) * 0.6)) * 5 + R() * 0.3, 0, 1);
      if (cucumber) bag.ball(p, 0.018 + 0.012 * st.fill, C(0x3d6b2a), 4.5);
      else bag.ball(p, 0.022 + 0.018 * st.fill, mix(C(0x5f9a3a), C(0xd8331f), ripe));
    }
  }
}
function buildHerb(bag, x, z, st, R) {
  const H = Math.max(0.03, st.h), base = new THREE.Vector3(x, 0, z), stems = 6, leaves = Math.round(4 + 30 * clamp(st.cc / st.ccx, 0, 1));
  for (let s = 0; s < stems; s++) {
    const a = s / stems * 6.28 + R(), top = new THREE.Vector3(x + 0.16 * Math.cos(a), H, z + 0.16 * Math.sin(a));
    bag.stem(base, top, 0.006, C(0x5e8a3a));
    for (let k = 0; k < leaves / stems; k++) {
      const p = base.clone().lerp(top, 0.25 + 0.75 * R()), az = a + (R() - 0.5) * 1.5;
      bag.leaf("broad", p, new THREE.Vector3(Math.cos(az), 0.6, Math.sin(az)), az, 0.08 + 0.05 * R(), leafColor(st, R), 0.9);
    }
    if (st.dvs > st.b2 - 0.05 && st.dvs < st.b3) bag.ball(top.clone().add(new THREE.Vector3(0, 0.02, 0)), 0.014, st.crop === "potato" ? C(0xe8e0f0) : C(0xf5f0d0));
  }
}
function buildLawn(bag, x, z, st, R) {
  for (let k = 0; k < 9; k++) {
    const a = R() * 6.28, p = new THREE.Vector3(x + (R() - 0.5) * 0.12, 0, z + (R() - 0.5) * 0.12);
    bag.leaf("blade", p, new THREE.Vector3(Math.cos(a) * 0.3, 1.6, Math.sin(a) * 0.3), a, Math.max(0.03, st.h) * (0.6 + 0.8 * R()), leafColor(st, R));
  }
}
function buildTree(bag, x, z, st, R, cherry) {
  // яблуня — «веретено»: центральний провідник і майже горизонтальні скелетні гілки, що коротшають догори;
  // вишня — нижчий стовбур, ширша округла крона з гілками під кутом угору
  const Hm = cherry ? 3.4 : 3.1, trunkH = cherry ? 0.75 : 0.55, trunkC = C(0x5e4532), barkC = C(0x74583e);
  const leafAmt = clamp(st.cc / st.ccx, 0, 1) * clamp(st.lai / 2.2 + 0.35, 0.35, 1.25);
  const autumn = clamp((st.dvs - 1.0) * 8, 0, 1);
  const lean = new THREE.Vector3((R() - 0.5) * 0.12, 1, (R() - 0.5) * 0.12).normalize();
  const base = new THREE.Vector3(x, 0, z), t0 = new THREE.Vector3(x, trunkH, z), top = t0.clone().add(lean.clone().multiplyScalar(Hm - trunkH));
  bag.stem(base, t0, cherry ? 0.085 : 0.07, trunkC);
  bag.stem(t0, top, 0.05, barkC);
  const segs = [[t0.clone().lerp(top, 0.55), top, 0.02]];               // верхівка провідника теж з листям
  const nS = cherry ? 7 : 10;
  for (let k = 0; k < nS; k++) {
    const f = (k + 0.5) / nS, at = t0.clone().lerp(top, cherry ? 0.05 + 0.6 * f : 0.08 + 0.82 * f), a = k * 2.399 + R() * 0.4;
    const len = (cherry ? 1.35 : 1.0) * (1 - (cherry ? 0.45 : 0.72) * f) * (0.85 + 0.3 * R());
    const up = cherry ? 0.55 + 0.25 * R() : 0.12 + 0.15 * R();
    const d = new THREE.Vector3(Math.cos(a), up, Math.sin(a)).normalize(), end = at.clone().add(d.clone().multiplyScalar(len));
    if (!cherry) end.y -= 0.12 * len;                                    // кінці гілок яблуні трохи провисають під плодами
    bag.stem(at, end, 0.028 * (1 - 0.5 * f) + 0.008, barkC);
    segs.push([at, end, 0.02]);
    for (const tt of [0.4, 0.75]) {                                       // бічні гілки
      const p0 = at.clone().lerp(end, tt), b = a + (R() < 0.5 ? 1 : -1) * (0.6 + 0.5 * R());
      const e2 = p0.clone().add(new THREE.Vector3(Math.cos(b), up + 0.35, Math.sin(b)).normalize().multiplyScalar(len * 0.38));
      bag.stem(p0, e2, 0.01, barkC); segs.push([p0, e2, 0.01]);
    }
  }
  // листя вздовж гілок (як справжні розетки на плодушках), квіти навесні, плоди
  for (const [p0, p1] of segs) {
    const L = p0.distanceTo(p1), n = Math.round(70 * L * leafAmt);
    for (let k = 0; k < n; k++) {
      const p = p0.clone().lerp(p1, 0.15 + 0.85 * R()).add(new THREE.Vector3((R() - 0.5) * 0.26, (R() - 0.35) * 0.2, (R() - 0.5) * 0.26)), az = R() * 6.28;
      bag.leaf("broad", p, new THREE.Vector3(Math.cos(az), 0.5 + R(), Math.sin(az)), az, cherry ? 0.13 : 0.15, leafColor(st, R, autumn), 0.75);
    }
    if (st.dvs > 0.0 && st.dvs < st.b1 * 0.9) for (let k = 0; k < Math.round(10 * L); k++)
      bag.ball(p0.clone().lerp(p1, R()).add(new THREE.Vector3((R() - 0.5) * 0.2, R() * 0.1, (R() - 0.5) * 0.2)), 0.02, C(0xf8e9f0));
    if (st.dvs > st.b2 - 0.12 && st.dvs < 1.06) {
      const n2 = Math.round((cherry ? 14 : 4.5) * L * clamp(st.yrel * 1.2 + 0.25, 0, 1.2));
      for (let k = 0; k < n2; k++) {
        const ripe = clamp((st.dvs - st.b2) / Math.max(st.b3 - st.b2, 1e-3) + (R() - 0.5) * 0.3, 0, 1);
        const p = p0.clone().lerp(p1, 0.2 + 0.8 * R()).add(new THREE.Vector3((R() - 0.5) * 0.18, -0.06 - R() * 0.08, (R() - 0.5) * 0.18));
        if (cherry) bag.ball(p, 0.010 + 0.005 * st.fill, mix(C(0xb5c94a), C(0x7d0a18), ripe));
        else bag.ball(p, 0.028 + 0.024 * st.fill, mix(C(0x9cc24a), C(0xc8302b), ripe).offsetHSL(0, 0, (R() - 0.5) * 0.08), 0.92);
      }
    }
  }
}
function buildVine(bag, x, z, st, R) {
  const wire = 0.9, trunkC = C(0x6e5136), leafAmt = clamp(st.cc / st.ccx, 0, 1);
  bag.stem(new THREE.Vector3(x, 0, z), new THREE.Vector3(x, wire, z), 0.03, trunkC);
  for (const s of [-1, 1]) {
    const end = new THREE.Vector3(x + s * 0.58, wire, z); bag.stem(new THREE.Vector3(x, wire, z), end, 0.018, trunkC);
    for (let k = 1; k <= 4; k++) {
      const p = new THREE.Vector3(x + s * 0.14 * k, wire, z), H = 0.25 + 0.9 * clamp(st.dvs / st.b2, 0.05, 1);
      const top = p.clone().add(new THREE.Vector3((R() - 0.5) * 0.1, H, (R() - 0.5) * 0.15));
      if (st.dvs > 0.02) bag.stem(p, top, 0.006, C(0x7d8a3a));
      const nl = Math.round(7 * leafAmt);
      for (let j = 0; j < nl; j++) {
        const q = p.clone().lerp(top, (j + 1) / (nl + 1)), az = (j % 2 ? 1 : -1) * Math.PI / 2 + (R() - 0.5);
        bag.leaf("lobed", q, new THREE.Vector3(Math.sin(az) * 0.3, 0.4, Math.cos(az)), az, 0.15, leafColor(st, R, clamp((st.dvs - 1) * 8, 0, 1)));
      }
      if (st.dvs > st.b2 - 0.05 && st.dvs < 1.05 && k % 2 === 0) {
        const ripe = clamp((st.dvs - st.b3 + 0.05) * 6, 0, 1), c0 = p.clone().add(new THREE.Vector3(0, -0.06, 0.05)), n = Math.round(14 * clamp(st.yrel + 0.3, 0.3, 1));
        for (let j = 0; j < n; j++) bag.ball(c0.clone().add(new THREE.Vector3((R() - 0.5) * 0.07, -j * 0.012, (R() - 0.5) * 0.07)), 0.009 + 0.005 * st.fill, mix(C(0x9fc25a), C(0x3e1f4a), ripe));
      }
    }
  }
}

/* ------------------------------------------------------------------ сцена */
let renderer, scene, camera, controls, sun, groups = {};
let resizeObserver = null;
function init3d() {
  const box = $("v3d");
  if (V.inited) {                                        // вкладку перебудовано (мова, тема) — переносимо полотно
    if (renderer.domElement.parentElement !== box) { box.prepend(renderer.domElement); resizeObserver.disconnect(); resizeObserver.observe(box); }
    return;
  }
  renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  box.prepend(renderer.domElement);
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(45, 1, 0.05, 400);
  controls = new OrbitControls(camera, renderer.domElement); controls.enableDamping = true; controls.maxPolarAngle = Math.PI * 0.495;
  scene.add(new THREE.HemisphereLight(0xdfeeff, 0x5a4a35, 1.1));
  sun = new THREE.DirectionalLight(0xfff3dd, 2.2); sun.position.set(-12, 22, 10); sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048); Object.assign(sun.shadow.camera, { left: -22, right: 22, top: 22, bottom: -22, near: 1, far: 90 });
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03;
  scene.add(sun);
  for (const k of ["static", "plants", "water", "fx", "points", "scan"]) { groups[k] = new THREE.Group(); scene.add(groups[k]); }
  resizeObserver = new ResizeObserver(resize); resizeObserver.observe(box); resize();
  renderer.setAnimationLoop(tick);
  V.inited = true;
}
function resize() {
  const box = $("v3d"), w = box.clientWidth, h = box.clientHeight; if (!w || !h) return;
  renderer.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix();
}
function clear(g) { for (const o of [...g.children]) { g.remove(o); o.traverse((x) => { if (x.geometry && !Object.values(GEO).includes(x.geometry)) x.geometry.dispose(); if (x.material) [].concat(x.material).forEach((m) => { if (m.map) m.map.dispose(); m.dispose(); }); }); } }

function groundTexture(base, rows, pitch, size) {
  const cv = document.createElement("canvas"); cv.width = cv.height = 512; const g = cv.getContext("2d");
  g.fillStyle = base; g.fillRect(0, 0, 512, 512);
  const R = rng(7);
  for (let i = 0; i < 9000; i++) { const v = R(); g.fillStyle = `rgba(${v < 0.5 ? "40,28,15" : "190,165,120"},${0.08 + 0.12 * R()})`; g.fillRect(R() * 512, R() * 512, 1 + R() * 3, 1 + R() * 3); }
  if (rows) { g.fillStyle = "rgba(85,120,60,0.55)"; for (let x = 0; x <= size + 1e-6; x += pitch) { const px = x / size * 512; g.fillRect(px - 512 * (pitch * 0.32) / size, 0, 512 * (pitch * 0.64) / size, 512); } }
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function textSprite(txt, color = "#ffffff") {
  const cv = document.createElement("canvas"), g0 = cv.getContext("2d"); g0.font = "bold 40px 'Alegreya Sans', sans-serif";
  const w = Math.ceil(g0.measureText(txt).width) + 30; cv.width = w; cv.height = 96; const g = cv.getContext("2d");
  g.font = "bold 40px 'Alegreya Sans', sans-serif"; g.fillStyle = "rgba(0,0,0,0.45)"; g.fillRect(0, 10, w, 70);
  g.fillStyle = color; g.fillText(txt, 14, 60);
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(cv), depthTest: false }));
  sp.scale.set(w / 96 * 0.75, 0.75, 1); sp.center.set(0, 0); return sp;
}

/* Статична частина (не залежить від дня): ряди, опори, шпалери, джерело води, труби. */
function buildStatic() {
  clear(groups.static);
  const L = V.L, arch = ARCH[L.base] || ARCH[L.crop] || "herb", [rowW, step, W, D] = LAYOUT[arch];
  V.arch = arch; V.W = W; V.D = D; V.rowW = rowW; V.step = step;
  // позиції рослин
  const R = rng(11), pos = [];
  if (arch === "lawn") for (let k = 0; k < 1600; k++) pos.push([(R() - 0.5) * W, (R() - 0.5) * D]);
  else for (let x = -W / 2 + rowW / 2; x < W / 2; x += rowW) for (let z = -D / 2 + step / 2; z < D / 2; z += step) pos.push([x + (R() - 0.5) * 0.04, z + (R() - 0.5) * step * 0.2]);
  V.pos = pos;
  // ґрунт: поверхня з текстурою + брила в розрізі (шари оновлюються щодня)
  const tex = groundTexture("#7a5c3e", arch === "tree" || arch === "vine", rowW, W);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  const top = new THREE.Mesh(new THREE.PlaneGeometry(W, D), new THREE.MeshStandardMaterial({ map: tex, roughness: 1 }));
  top.rotation.x = -Math.PI / 2; top.position.y = 0.004; top.receiveShadow = true; top.userData.kind = "ground"; groups.static.add(top); V.ground = top;
  V.depth = Math.max(1.6, (V.S.plant.params && V.S.water.zr ? Math.max(...V.S.water.zr) : 1.2) + 0.3);
  V.layers = [];
  for (let k = 0; k < 3; k++) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(W, 1, D), new THREE.MeshStandardMaterial({ color: 0x6b5038, roughness: 1 }));
    m.userData.kind = "soil"; groups.static.add(m); V.layers.push(m);
  }
  // шпалери саду / винограду / огірків
  const postC = new THREE.MeshStandardMaterial({ color: 0x9a8f7a, roughness: 0.9 }), wireM = new THREE.LineBasicMaterial({ color: 0x777777 });
  if (["tree", "vine", "cucumber"].includes(arch)) {
    const hPost = arch === "tree" ? 3.2 : arch === "vine" ? 1.9 : 1.8, wires = arch === "tree" ? [0.9, 1.8, 2.7] : arch === "vine" ? [0.9, 1.35, 1.8] : [0.6, 1.2, 1.7];
    for (let x = -W / 2 + rowW / 2; x < W / 2; x += rowW) {
      for (let z = -D / 2; z <= D / 2 + 1e-6; z += Math.min(5, D / 2)) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, hPost, 8), postC); post.position.set(x, hPost / 2, z); post.castShadow = true; post.userData.kind = "post"; groups.static.add(post);
      }
      for (const y of wires) { const g = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(x, y, -D / 2), new THREE.Vector3(x, y, D / 2)]); groups.static.add(new THREE.Line(g, wireM)); }
    }
  }
  buildIrrigation();
  // підписи
  const lab = textSprite(tr("v.label", { c: T.cropName(V.S.crop) }), "#e8f4d8"); lab.position.set(-W / 2, (arch === "tree" ? 4.2 : 2.6), -D / 2); groups.static.add(lab);
  // камера
  const r = Math.max(W, D);
  camera.position.set(-r * 0.75, r * 0.5, r * 0.95); controls.target.set(0, arch === "tree" ? 1.2 : 0.3, 0); controls.update();
}

function frame(gs) {
  const box = new THREE.Box3(); for (const g of gs) g.traverse((o) => { if ((o.isMesh || o.isPoints) && !o.isSprite) box.expandByObject(o); });
  if (box.isEmpty()) return;
  const c = box.getCenter(new THREE.Vector3()), sz = box.getSize(new THREE.Vector3()), r = Math.max(sz.x, sz.z) * 0.75 + 2;
  controls.target.set(c.x, Math.min(c.y, 1.2), c.z); camera.position.set(c.x - r * 0.55, r * 0.55, c.z + r * 0.95); controls.update();
}

/* Полив: з конструктора (якщо зона прив'язана до поля) або за способом поливу поля. */
function buildIrrigation() {
  const L = V.L, W = V.W, D = V.D, net = L.network;
  const g = net && net.groups.length ? net.groups[0] : null;
  const type = g ? g.type : ({ drip: "drip_tape", subsurface_drip: "drip_tape", micro_sprinkler: "sprinkler", sprinkler: "sprinkler", center_pivot: "pivot", hose: "nozzle" }[L.method] || "drip_tape");
  V.irrType = type; V.emitters = [];
  const tubeM = new THREE.MeshStandardMaterial({ color: 0x1d2a33, roughness: 0.6 }), pipeM = new THREE.MeshStandardMaterial({ color: 0x2f5f9a, roughness: 0.5 });
  const tube = (a, b, r, m) => { const d = b.clone().sub(a), mesh = new THREE.Mesh(new THREE.CylinderGeometry(r, r, d.length(), 8), m); mesh.position.copy(a).add(b).multiplyScalar(0.5); mesh.quaternion.copy(quatTo(d)); mesh.castShadow = true; mesh.userData.kind = "pipe"; groups.static.add(mesh); return mesh; };
  const header = new THREE.Vector3(-W / 2 - 0.4, 0.05, -D / 2 - 0.3);
  // джерело
  const src = net ? net.source : (L.area_m2 && L.area_m2 > 5000 ? "source_well" : "source_tank");
  const S0 = new THREE.Vector3(-W / 2 - 2.5, 0, -D / 2 - 2.2);
  if (src === "source_tank") { const m = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 0.9, 20), new THREE.MeshStandardMaterial({ color: 0x2a6fb0, roughness: 0.4 })); m.position.copy(S0).add(new THREE.Vector3(0, 0.95, 0)); m.castShadow = true; m.userData.kind = "src"; groups.static.add(m);
    const st = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.5, 0.8), new THREE.MeshStandardMaterial({ color: 0x8a7a60 })); st.position.copy(S0).add(new THREE.Vector3(0, 0.25, 0)); st.userData.kind = "src"; groups.static.add(st); }
  else if (src === "source_pond") { const m = new THREE.Mesh(new THREE.CircleGeometry(1.6, 32), new THREE.MeshStandardMaterial({ color: 0x3a7da8, roughness: 0.15, metalness: 0.1 })); m.rotation.x = -Math.PI / 2; m.position.copy(S0).add(new THREE.Vector3(-0.8, 0.02, -0.5)); m.userData.kind = "src"; groups.static.add(m); }
  else if (src === "source_mains") { const m = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.9, 8), new THREE.MeshStandardMaterial({ color: 0x777777 })); m.position.copy(S0).add(new THREE.Vector3(0, 0.45, 0)); m.userData.kind = "src"; groups.static.add(m); }
  else { const m = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 0.35, 20, 1, true), new THREE.MeshStandardMaterial({ color: 0xb0aca2, side: THREE.DoubleSide })); m.position.copy(S0).add(new THREE.Vector3(0, 0.17, 0)); m.userData.kind = "src"; groups.static.add(m); }
  if (!net || net.has_pump) { const p = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.3, 0.3), new THREE.MeshStandardMaterial({ color: 0x7a4fa0, roughness: 0.4 })); p.position.copy(S0).add(new THREE.Vector3(0.8, 0.15, 0.4)); p.castShadow = true; p.userData.kind = "src"; groups.static.add(p); }
  tube(S0.clone().add(new THREE.Vector3(0.8, 0.05, 0.4)), header, 0.03, pipeM);
  tube(header, new THREE.Vector3(W / 2, 0.05, -D / 2 - 0.3), 0.025, pipeM);
  const rows = []; for (let x = -W / 2 + Math.max(V.rowW, 0.6) / 2; x < W / 2; x += Math.max(V.rowW, 0.6)) rows.push(x);
  if (type === "drip_tape") {
    const sp = g ? g.params.spacing : 0.3;
    for (const x of rows) { tube(new THREE.Vector3(x + 0.08, 0.02, -D / 2 - 0.3), new THREE.Vector3(x + 0.08, 0.02, D / 2), 0.008, tubeM);
      for (let z = -D / 2 + sp / 2; z < D / 2; z += sp) V.emitters.push(new THREE.Vector3(x + 0.08, 0.03, z)); }
  } else if (type === "sprinkler" || type === "nozzle") {
    const sp = g && g.type === "sprinkler" ? clamp(g.params.spacing, 2, 20) : (type === "nozzle" ? 99 : 6);
    const hR = V.arch === "tree" ? 0.4 : (V.arch === "maize" || V.arch === "sunflower" ? 2.8 : 0.6);
    if (type === "nozzle") { V.emitters.push(new THREE.Vector3(-W / 2 - 0.3, 1.0, 0)); tube(header, new THREE.Vector3(-W / 2 - 0.3, 0.05, 0), 0.012, tubeM); }
    else for (let x = -W / 2 + sp / 2; x < W / 2; x += sp) for (let z = -D / 2 + sp / 2; z < D / 2; z += sp) {
      tube(new THREE.Vector3(x, 0, z), new THREE.Vector3(x, hR, z), 0.022, pipeM);
      const head = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.04, 0.1, 10), new THREE.MeshStandardMaterial({ color: 0x222222 })); head.position.set(x, hR + 0.05, z); head.userData.kind = "pipe"; groups.static.add(head);
      V.emitters.push(new THREE.Vector3(x, hR + 0.1, z)); }
  } else if (type === "pivot") {
    const y = 3.2, a = new THREE.Vector3(-W / 2 - 1, y, D / 2 + 1), b = new THREE.Vector3(W / 2 + 1, y, -D / 2 - 1);
    tube(a, b, 0.09, new THREE.MeshStandardMaterial({ color: 0xb9c0c5, metalness: 0.5, roughness: 0.4 }));
    for (const t of [0.1, 0.5, 0.9]) { const p = a.clone().lerp(b, t); for (const s of [-1, 1]) tube(p, new THREE.Vector3(p.x + s * 0.8, 0, p.z + s * 0.8), 0.03, new THREE.MeshStandardMaterial({ color: 0x9aa3a8 })); }
    for (let t = 0.04; t < 1; t += 0.06) { const p = a.clone().lerp(b, t); tube(p, p.clone().setY(1.4), 0.006, tubeM); V.emitters.push(p.clone().setY(1.35)); }
  }
}

/* Залежна від дня частина: рослини, шари ґрунту, корені, ефекти. */
function buildDay() {
  const i = V.day, st = plantState(i), w = V.S.water, arch = V.arch;
  clear(groups.plants);
  const bag = new Bag();
  V.pos.forEach(([x, z], k) => {
    const R = rng(1000 + k);
    if (st.dvs <= 0 && !["tree", "vine", "lawn"].includes(arch)) return;
    ({ maize: buildMaize, cereal: buildCereal, sunflower: buildSunflower, tomato: buildTomato, herb: buildHerb, lawn: buildLawn,
      cucumber: (b, x, z, s, r) => buildTomato(b, x, z, s, r, true), tree: (b, x, z, s, r) => buildTree(b, x, z, s, r, V.S.crop === "cherry"), vine: buildVine })[arch](bag, x, z, st, R);
  });
  V.bag = bag;
  const mats = { stem: { roughness: 0.85 }, strap: { side: THREE.DoubleSide, roughness: 0.7 }, blade: { side: THREE.DoubleSide, roughness: 0.7 },
    broad: { side: THREE.DoubleSide, roughness: 0.65 }, lobed: { side: THREE.DoubleSide, roughness: 0.65 }, petal: { side: THREE.DoubleSide, roughness: 0.6 },
    sphere: { roughness: 0.35 }, disc: { roughness: 0.8 } };
  for (const [kind, items] of Object.entries(bag.items)) {
    const im = new THREE.InstancedMesh(GEO[kind], new THREE.MeshStandardMaterial(Object.assign({ color: 0xffffff }, mats[kind])), items.length);
    items.forEach((it, j) => { im.setMatrixAt(j, it.m); im.setColorAt(j, it.c); });
    im.castShadow = kind !== "blade"; im.receiveShadow = true; im.userData.kind = kind; im.userData.items = items;
    groups.plants.add(im);
  }
  // ґрунт у розрізі: верхній шар 0–0.3 м, нижній до коренів, глибше — материнська порода
  const fc = V.S.theta_fc, wp = V.S.theta_wp, rel = (th) => clamp((th - wp) / (fc - wp), 0, 1);
  const zr = Math.max(w.zr[i], 0.05), zu = Math.min(0.3, zr), thU = w.theta_up[i], thL = zr > 0.3 ? (w.theta[i] * zr - thU * 0.3) / (zr - 0.3) : thU;
  const soilC = (r) => mix(C(0xb89a6c), C(0x2f2418), r);
  const spec = [[0, zu, soilC(rel(thU))], [zu, zr, soilC(rel(thL))], [zr, V.depth, C(0x9a8466)]];
  spec.forEach(([a, b, c], k) => { const m = V.layers[k]; const h = Math.max(b - a, 0.001); m.scale.set(1, h, 1); m.position.set(0, -a - h / 2, 0); m.material.color.copy(c); m.visible = b > a + 1e-3; m.userData.rel = k === 0 ? rel(thU) : k === 1 ? rel(thL) : 0.3; });
  V.ground.material.color.copy(mix(C(0xffffff), C(0x9a8a80), rel(thU) * 0.7));
  // корені на передній стінці розрізу
  const lines = [], R = rng(5), front = V.D / 2 + 0.005;
  const rootX = [...new Set(V.pos.map(([x]) => +x.toFixed(2)))].slice(0, 40);
  const draw = (x, y, len, ang, d) => { if (d > 4 || len < 0.03) return; const x2 = x + Math.sin(ang) * len, y2 = Math.max(-zr, y - Math.cos(ang) * len); lines.push(x, y, front, x2, y2, front); draw(x2, y2, len * 0.7, ang - 0.5 + R() * 0.2, d + 1); draw(x2, y2, len * 0.7, ang + 0.45 + R() * 0.2, d + 1); };
  if (st.dvs > 0 || ["tree", "vine", "lawn"].includes(arch)) for (const x of rootX) draw(x, 0, zr * 0.42, (R() - 0.5) * 0.2, 0);
  const rg = new THREE.BufferGeometry(); rg.setAttribute("position", new THREE.Float32BufferAttribute(lines, 3));
  const roots = new THREE.LineSegments(rg, new THREE.LineBasicMaterial({ color: 0xeadcc0 })); roots.userData.kind = "roots"; groups.plants.add(roots);
  buildFx();
  hud(st);
  if (V.mode === "points") buildPoints();
}

/* Дощ і полив цього дня — анімовані частинки. */
function buildFx() {
  clear(groups.fx); clear(groups.water);
  const i = V.day, w = V.S.water, rain = w.rain[i], irr = w.irr[i];
  scene.background = V.mode === "points" ? C(0x050608) : (rain > 1 ? C(0x9aa7b0) : C(0xbcd7ea));
  scene.fog = V.mode === "points" ? null : new THREE.Fog(scene.background, 30, 90);
  V.fx = [];
  if (rain > 0.5) {
    const n = Math.min(6000, Math.round(400 + rain * 250)), p = new Float32Array(n * 3);
    for (let k = 0; k < n; k++) { p[3 * k] = (Math.random() - 0.5) * (V.W + 6); p[3 * k + 1] = Math.random() * 8; p[3 * k + 2] = (Math.random() - 0.5) * (V.D + 6); }
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(p, 3));
    const pts = new THREE.Points(g, new THREE.PointsMaterial({ color: 0xcfe6ff, size: 0.04, transparent: true, opacity: 0.8 }));
    pts.userData = { kind: "rain", speed: 7 }; groups.fx.add(pts); V.fx.push(pts);
  }
  if (irr > 0 && V.emitters.length) {
    const spray = V.irrType === "sprinkler" || V.irrType === "pivot" || V.irrType === "nozzle";
    const per = spray ? Math.max(60, Math.round(2400 / V.emitters.length)) : 2, n = Math.min(30000, V.emitters.length * per), p = new Float32Array(n * 3), meta = new Float32Array(n * 4);
    for (let k = 0; k < n; k++) { const e = V.emitters[k % V.emitters.length]; p.set([e.x, e.y, e.z], 3 * k); const a = Math.random() * 6.28, v = spray ? 1.5 + Math.random() * 4 : 0; meta.set([Math.cos(a) * v, spray ? 2 + Math.random() * 2 : -0.3, Math.sin(a) * v, Math.random()], 4 * k); }
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(p, 3));
    const pts = new THREE.Points(g, new THREE.PointsMaterial({ color: 0x5ab8ff, size: spray ? 0.06 : 0.05, transparent: true, opacity: 0.9 }));
    pts.userData = { kind: "irr", meta, origin: p.slice(), spray }; groups.fx.add(pts); V.fx.push(pts);
    if (!spray) { // мокрі плями біля крапельниць
      const disk = new THREE.CircleGeometry(0.12, 12); disk.rotateX(-Math.PI / 2);
      const im = new THREE.InstancedMesh(disk, new THREE.MeshStandardMaterial({ color: 0x3b2a1c, roughness: 0.3, transparent: true, opacity: 0.75 }), V.emitters.length);
      V.emitters.forEach((e, k) => im.setMatrixAt(k, new THREE.Matrix4().makeTranslation(e.x, 0.006, e.z))); groups.water.add(im);
    }
  }
}
function tick(t) {
  // сцену малюємо лише коли її видно: інакше WebGL з тінями безперервно вантажив процесор/відеокарту
  // і на інших вкладках застосунок «гальмував»
  if (state.tab !== "twin3d" || document.hidden) { V.fxT = t; return; }
  const dt = Math.min(0.05, (t - (V.fxT || t)) / 1000); V.fxT = t;
  for (const pts of V.fx || []) {
    const pa = pts.geometry.attributes.position, a = pa.array;
    if (pts.userData.kind === "rain") for (let k = 1; k < a.length; k += 3) { a[k] -= 7 * dt; if (a[k] < 0) a[k] += 8; }
    else { const m = pts.userData.meta, o = pts.userData.origin;
      for (let k = 0; k < a.length / 3; k++) { m[4 * k + 3] += dt * (pts.userData.spray ? 0.6 : 0.9); let s = m[4 * k + 3] % 1; const tt = s * (pts.userData.spray ? 1.2 : 0.4);
        a[3 * k] = o[3 * k] + m[4 * k] * tt; a[3 * k + 2] = o[3 * k + 2] + m[4 * k + 2] * tt; a[3 * k + 1] = Math.max(0.01, o[3 * k + 1] + m[4 * k + 1] * tt - 4.9 * tt * tt); } }
    pa.needsUpdate = true;
  }
  if (V.play && t - (V.lastStep || 0) > 140) { V.lastStep = t; const sl = $("v3dDay"); if (+sl.value >= +sl.max) { V.play = false; $("v3dPlay").textContent = tr("v.play"); } else { sl.value = +sl.value + 1; setDay(+sl.value); } }
  controls && controls.update(); renderer && renderer.render(scene, camera);
}

/* ------------------------------------------------------------------ хмара точок (як LiDAR) */
const samplerCache = new Map();
function sampler(geo) { if (!samplerCache.has(geo)) { const m = new THREE.Mesh(geo); samplerCache.set(geo, new MeshSurfaceSampler(m).build()); } return samplerCache.get(geo); }
function buildPoints() {
  clear(groups.points);
  const budget = V.play ? 120000 : 380000, pos = [], col = [], tmp = new THREE.Vector3(), tc = new THREE.Color();
  const hmax = (V.arch === "tree" ? 3.6 : Math.max(0.5, plantState(V.day).hmax)) + 0.2, st = plantState(V.day);
  const colorFor = (p, base, kind, extra) => {
    if (V.cmode === "height") return turbo((p.y + V.depth) / (hmax + V.depth));
    if (V.cmode === "state") {
      if (kind === "soil" || kind === "ground") return T3ramp(extra ?? 0.5);
      if (["strap", "blade", "broad", "lobed"].includes(kind)) return turbo(0.2 + 0.6 * st.ks);
      return base.clone().multiplyScalar(0.7);
    }
    return base.clone().offsetHSL(0, 0, (Math.random() - 0.5) * 0.08);
  };
  const jobs = [];
  for (const g of [groups.plants, groups.static, groups.water]) g.traverse((o) => {
    if (o.isInstancedMesh && o.userData.items) for (const it of o.userData.items) jobs.push({ geo: o.geometry, m: it.m, c: it.c, kind: o.userData.kind, w: it.a });
    else if (o.isMesh && !o.isInstancedMesh && o.visible && o.geometry) { o.updateMatrixWorld(); const bb = new THREE.Box3().setFromObject(o).getSize(new THREE.Vector3()); const area = Math.max(bb.x * bb.z, bb.x * bb.y, bb.y * bb.z, 0.01);
      jobs.push({ geo: o.geometry, m: o.matrixWorld.clone(), c: o.material.color ? o.material.color.clone() : C(0x888888), kind: o.userData.kind || "obj", w: area * (o.userData.kind === "ground" ? 0.6 : 1), extra: o.userData.rel }); }
  });
  const total = jobs.reduce((a, j) => a + j.w, 0) || 1, k = budget / total;
  for (const j of jobs) {
    const want = j.w * k, n = want >= 1 ? Math.min(6000, Math.round(want)) : (Math.random() < want ? 1 : 0), s = sampler(j.geo);
    if (!n) continue;
    for (let q = 0; q < n; q++) { s.sample(tmp); tmp.applyMatrix4(j.m); pos.push(tmp.x, tmp.y, tmp.z); tc.copy(colorFor(tmp, j.c, j.kind, j.extra)); col.push(tc.r, tc.g, tc.b); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  groups.points.add(new THREE.Points(g, new THREE.PointsMaterial({ size: 0.028, vertexColors: true })));
  $("v3dCount").textContent = tr("v.points_n", { n: (pos.length / 3 / 1000).toFixed(0) });
}
function T3ramp(t) { const c = T.ramp(t).match(/\d+/g).map(Number); return new THREE.Color(c[0] / 255, c[1] / 255, c[2] / 255); }
function applyMode() {
  const pts = V.mode === "points";
  groups.static.visible = groups.plants.visible = groups.water.visible = !pts; groups.points.visible = pts;
  if (pts) buildPoints(); else $("v3dCount").textContent = "";
  buildFx();
  $("v3dColorWrap").hidden = !pts;
}

/* ------------------------------------------------------------------ HUD і керування */
function hud(st) {
  const i = V.day, w = V.S.water;
  $("v3dHud").replaceChildren(
    el("b", {}, T.dateLong(w.date[i]) + " " + w.date[i].slice(0, 4) + " · " + tr("stage." + V.S.plant.daily.stage[i])),
    el("div", {}, tr("v.h1", { aw: fmt(w.aw_pct[i], 0), ks: fmt(w.ks[i], 2), zr: fmt(w.zr[i], 2) })),
    el("div", {}, tr("v.h2", { cc: fmt(100 * st.cc, 0), lai: fmt(st.lai, 1), h: fmt(100 * st.h, 0), y: fmt(V.S.plant.daily.yield_g_m2[i] / 100, 1) })),
    el("div", {}, tr("v.h3", { r: fmt(w.rain[i], 1), i: fmt(w.irr[i], 1), tmin: fmt(w.tmin[i], 0), tmax: fmt(w.tmax[i], 0) })),
    el("div", { class: "hint" }, (V.L.network ? tr("v.irr_net", { n: V.L.network.name }) : tr("v.irr_method", { m: tr("v.irr." + (V.irrType || "sprinkler")) })) + (V.S.weather_source.kind === "demo" ? tr("v.demo") : "")));
}
let dayTimer = null;
function setDay(i) { V.day = i; clearTimeout(dayTimer); if (V.play) buildDay(); else dayTimer = setTimeout(buildDay, 60); }

async function show() {
  init3d();
  const S = await T.season(); if (!S) return;
  if (V.S !== S || V.layoutFid !== state.fid) {
    V.S = S; V.L = await api(`/seasons/${state.fid}/layout`); V.layoutFid = state.fid;
    const sl = $("v3dDay"); sl.max = S.water.date.length - 1;
    if (!sl.dataset.touched || +sl.value > +sl.max) { const b2 = S.stage_bounds[1]; const i = S.water.dvs.findIndex((x) => x >= (b2 + S.stage_bounds[2]) / 2); sl.value = i >= 0 ? i : sl.max; }
    V.day = +sl.value; clear(groups.scan); V.scan = null;
    buildStatic(); buildDay(); applyMode(); await listScans();
  }
  resize();
}


/* ------------------------------------------------------------------ скани PLY (фізичний двійник) */
async function listScans() {
  const list = await api(`/seasons/${state.fid}/scans`);
  T.fill($("scanList"), list.length ? el("ul", {}, list.map((m) => el("li", {}, `${m.name} (${(m.bytes / 1e6).toFixed(1)} MB) `,
    el("button", { class: "link", onclick: () => loadScan(m) }, tr("v.show")), el("button", { class: "link", onclick: async () => { await api(`/seasons/${state.fid}/scans/${m.id}`, { method: "DELETE" }); if (V.scanMeta && V.scanMeta.id === m.id) { clear(groups.scan); V.scanRaw = null; T.fill($("scanInfo")); } listScans(); } }, tr("v.del")))))
    : el("p", { class: "hint" }, tr("v.scans_none")));
}
async function uploadScan() {
  const f = $("scanFile").files[0]; if (!f) return;
  try {
    const r = await T.busy("busy.scan_up", async () => {
      const res = await fetch(`${T.API}/seasons/${state.fid}/scans?name=${encodeURIComponent(f.name)}`, { method: "POST", body: await f.arrayBuffer() });
      const d = await res.json(); if (!res.ok) throw Object.assign(new Error(d.detail || "HTTP " + res.status), { code: d.code, params: d.params }); return d;
    });
    await listScans(); await loadScan(r);
  } catch (e) { T.fail(e); }
}
async function loadScan(meta) {
  try {
    const buf = await T.busy("busy.scan_read", async () => (await T.ready(), await fetch(`${T.API}/seasons/${state.fid}/scans/${meta.id}`)).arrayBuffer());
    const geo = new PLYLoader().parse(buf);
    V.scanRaw = geo; V.scanMeta = meta; placeScan();
  } catch (e) { T.say(tr("v.ply_fail", { e: e.message })); }
}
function placeScan() {
  clear(groups.scan); if (!V.scanRaw) return;
  const src = V.scanRaw.attributes.position, n = src.count, stepN = Math.max(1, Math.ceil(n / 600000));
  const unit = +$("scanUnit").value; let up = $("scanUp").value;
  const bb = new THREE.Box3().setFromBufferAttribute(src).getSize(new THREE.Vector3());
  if (up === "auto") up = bb.z < Math.max(bb.x, bb.y) * 0.9 && bb.z < bb.y ? "z" : "y";
  const P = [], Cc = [], col = V.scanRaw.attributes.color;
  for (let k = 0; k < n; k += stepN) { const x = src.getX(k) * unit, y = src.getY(k) * unit, z = src.getZ(k) * unit; if (up === "z") P.push(x, z, -y); else P.push(x, y, z); if (col) Cc.push(col.getX(k), col.getY(k), col.getZ(k)); }
  const m = P.length / 3, ys = []; for (let k = 1; k < P.length; k += 3) ys.push(P[k]); ys.sort((a, b) => a - b);
  const q = (f) => ys[Math.min(ys.length - 1, Math.floor(f * ys.length))], ground = q(0.02), topY = q(0.98);
  let cx = 0, cz = 0; for (let k = 0; k < P.length; k += 3) { cx += P[k]; cz += P[k + 2]; } cx /= m; cz /= m;
  let w = 0; for (let k = 0; k < P.length; k += 3) w = Math.max(w, Math.abs(P[k] - cx));
  const overlay = $("scanPlace").value === "overlay", dx = overlay ? 0 : -(V.W / 2 + w + 4.5);
  for (let k = 0; k < P.length; k += 3) { P[k] += dx - cx; P[k + 1] -= ground; P[k + 2] -= cz; }
  if (!col) for (let k = 1; k < P.length; k += 3) { const c = turbo(P[k] / Math.max(topY - ground, 0.1)); Cc.push(c.r, c.g, c.b); }
  const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3)); g.setAttribute("color", new THREE.Float32BufferAttribute(Cc, 3));
  groups.scan.add(new THREE.Points(g, new THREE.PointsMaterial({ size: 0.02, vertexColors: true })));
  if (!overlay) { const lab = textSprite(tr("v.scan_label"), "#ffe3b0"); lab.position.set(dx - w, Math.max(topY - ground, 1) + 0.6, 0); groups.scan.add(lab); }
  frame([groups.static, groups.scan]);
  const H = topY - ground, model = plantState(V.day).h;
  V.scanH = H;
  T.fill($("scanInfo"), el("p", {}, tr("v.scan_info", { n: (m / 1000).toFixed(0), thin: stepN > 1 ? tr("v.thin", { k: stepN }) : "", up: up.toUpperCase(), h: fmt(100 * H, 0), m: fmt(100 * model, 0) })),
    el("button", { onclick: async () => {
      try { await T.post(`/seasons/${state.fid}/journal`, { kind: "height", time: new Date(V.S.water.date[V.day] + "T12:00:00").toISOString(), payload: { height_cm: Math.round(100 * H) }, source: "scan" });
        T.invalidate(); T.say(tr("v.saved_h"), true); } catch (e) { T.fail(e); }
    } }, tr("v.save_h")),
    el("p", { class: "hint" }, tr("v.scan_warn")));
}

/* ------------------------------------------------------------------ розмітка вкладки */
function build(main) {
  main.className = "tab one";
  const sel = (id, opts, value) => T.select(id, opts.map(([v, k]) => [v, tr(k)]), value);
  main.append(el("section", {},
    el("div", { class: "v3d-top" },
      T.field("v3dMode", tr("v.mode"), sel("v3dMode", [["natural", "v.natural"], ["points", "v.points"]], V.mode)),
      el("div", { id: "v3dColorWrap", hidden: V.mode !== "points" }, T.field("v3dColor", tr("v.color"), sel("v3dColor", [["true", "v.c_true"], ["height", "v.c_height"], ["state", "v.c_state"]], V.cmode))),
      T.field("v3dDay", tr("v.day"), el("input", { type: "range", id: "v3dDay", min: 0, max: 0, value: 0 })),
      el("div", { class: "btns" }, el("button", { id: "v3dPlay" }, tr("v.play")), el("button", { id: "v3dReset", title: tr("v.reset") }, "⟲"), el("button", { id: "v3dShot" }, tr("v.shot")))),
    el("div", { id: "v3d" }, el("div", { id: "v3dHud" }), el("div", { id: "v3dCount" })),
    el("p", { class: "hint" }, tr("v.hint")),
    el("details", { class: "more" }, el("summary", {}, tr("v.scan")), el("p", { class: "hint" }, tr("v.scan_hint")),
      el("div", { class: "row" }, T.field("scanFile", tr("v.file"), T.fileInput("scanFile", ".ply")),
        T.field("scanUp", tr("v.up"), sel("scanUp", [["auto", "v.auto"], ["z", "Z"], ["y", "Y"]], "auto")),
        T.field("scanUnit", tr("v.unit"), sel("scanUnit", [["1", "v.m"], ["0.01", "v.cm"], ["0.001", "v.mm"]], "1")),
        T.field("scanPlace", tr("v.place"), sel("scanPlace", [["side", "v.side"], ["overlay", "v.overlay"]], "side"))),
      el("div", { id: "scanList" }), el("div", { id: "scanInfo" }))));
  $("v3dDay").addEventListener("input", (e) => { e.target.dataset.touched = "1"; setDay(+e.target.value); });
  $("v3dPlay").addEventListener("click", () => { V.play = !V.play; $("v3dPlay").textContent = tr(V.play ? "v.pause" : "v.play"); if (V.play && +$("v3dDay").value >= +$("v3dDay").max) $("v3dDay").value = 0; if (!V.play) buildDay(); });
  $("v3dMode").addEventListener("change", (e) => { V.mode = e.target.value; applyMode(); });
  $("v3dColor").addEventListener("change", (e) => { V.cmode = e.target.value; if (V.mode === "points") buildPoints(); });
  $("v3dReset").addEventListener("click", () => { if (V.S) { buildStatic(); buildDay(); applyMode(); placeScan(); } });
  $("v3dShot").addEventListener("click", () => { const a = el("a", { href: renderer.domElement.toDataURL("image/png"), download: `digital_twin_${state.fid}_${V.S.water.date[V.day]}.png` }); a.click(); });
  $("scanFile").addEventListener("change", uploadScan);
  ["scanUp", "scanUnit", "scanPlace"].forEach((id) => $(id).addEventListener("change", placeScan));
  V.S = null;                                         // нова розмітка — сцену наповнюємо заново
}

T.tab("twin3d", { build, show });
if (T._ready && state.tab === "twin3d") T.openTab("twin3d");
