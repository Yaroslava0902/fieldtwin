/* 3D-теплиця (three.js) для сторінки /greenhouse і розділу «Мікроклімат». Сцена нічого не рахує: показує розміри, покриття
   й стан обраної години з моделі (кватирки, обігрів, туман, екран, роса на покритті, сонце, температура кольором). */
import * as THREE from "three";
import { OrbitControls } from "/vendor/three/addons/OrbitControls.js";

const clamp = (x, a, b) => Math.max(a, Math.min(b, x)), C = (h) => new THREE.Color(h), mix = (a, b, k) => a.clone().lerp(b, clamp(k, 0, 1));
const LOOK = { film1: { c: 0xeaf6f4, o: 0.2 }, film2: { c: 0xe6f1ee, o: 0.32 }, poly: { c: 0xd8ebe6, o: 0.4 }, glass1: { c: 0xcfe9f5, o: 0.15 }, glass2: { c: 0xc4e2f0, o: 0.25 } };
const COLD = C(0x3f8fd0), HOT = C(0xe2502c), LEAF = C(0x4f9a3d), PALE = C(0xb9b45c), FROZEN = C(0x8fa3a0);

export function create(box) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  box.prepend(renderer.domElement);
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(40, 1, 0.1, 2000), controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true; controls.maxPolarAngle = Math.PI * 0.49; controls.enablePan = false;
  renderer.domElement.style.touchAction = "pan-y";           // на телефоні вертикальний рух гортає сторінку, горизонтальний крутить теплицю
  const hemi = new THREE.HemisphereLight(0xdfeeff, 0x5a4a35, 1), sun = new THREE.DirectionalLight(0xfff3dd, 2);
  sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024); sun.shadow.bias = -0.0005; sun.shadow.normalBias = 0.04;
  const house = new THREE.Group(), plants = new THREE.Group(), live = new THREE.Group();
  const ground = new THREE.Mesh(new THREE.CircleGeometry(1, 48), new THREE.MeshStandardMaterial({ color: 0x86a35f, roughness: 1 }));
  ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true;
  scene.add(hemi, sun, sun.target, ground, house, plants, live);
  let P = {}, size = 0, key = "", plantKey = "", cfg = null, hour = null, fogOn = 0, dirty = true, raf = 0;

  const wipe = (g) => { for (const o of [...g.children]) { g.remove(o); o.traverse((x) => { if (x.geometry) x.geometry.dispose(); if (x.material) x.material.dispose(); }); } };
  const quad = (a, b, c, d) => { const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute([a, b, c, a, c, d].flat(), 3)); g.computeVertexNormals(); return g; };
  const bar = (a, b, r, mat) => { const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = B.clone().sub(A), m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, d.length(), 6), mat); m.position.copy(A).addScaledVector(d, 0.5); m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()); m.castShadow = true; return m; };

  /* x — ширина, y — висота, z — довжина */
  function buildHouse() {
    wipe(house); wipe(live); P = { leaf: P.leaf };   // рослини перебудовуються окремо
    const L = cfg.length_m, W = cfg.width_m, h = cfg.gutter_m, r = Math.max(cfg.ridge_m, h + 0.02), x = W / 2, z = L / 2, look = LOOK[cfg.cover];
    P.cover = new THREE.MeshPhysicalMaterial({ color: look.c, transparent: true, opacity: look.o, side: THREE.DoubleSide, roughness: cfg.cover.startsWith("glass") ? 0.08 : 0.4, depthWrite: false }); P.baseOpacity = look.o;
    const frame = new THREE.MeshStandardMaterial({ color: 0xd9dcd8, metalness: 0.4, roughness: 0.5 });
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(W, L), new THREE.MeshStandardMaterial({ color: 0x8a6a4a, roughness: 1 })); floor.rotation.x = -Math.PI / 2; floor.position.y = 0.02; floor.receiveShadow = true; house.add(floor);
    const add = (g, m = P.cover, to = house) => { const q = new THREE.Mesh(g, m); to.add(q); return q; };
    for (const s of [-1, 1]) {
      add(quad([s * x, 0, -z], [s * x, 0, z], [s * x, h, z], [s * x, h, -z]));
      add(quad([s * x, h, -z], [s * x, h, z], [0, r, z], [0, r, -z]));
      const gable = new THREE.BufferGeometry(); gable.setAttribute("position", new THREE.Float32BufferAttribute([-x, 0, s * z, x, 0, s * z, x, h, s * z, -x, 0, s * z, x, h, s * z, -x, h, s * z, -x, h, s * z, x, h, s * z, 0, r, s * z], 3)); gable.computeVertexNormals(); add(gable);
    }
    const n = clamp(Math.round(L / 2), 2, 40), t = clamp(size * 0.0028, 0.02, 0.09);
    for (let i = 0; i <= n; i++) { const q = -z + L * i / n; for (const s of [-1, 1]) house.add(bar([s * x, 0, q], [s * x, h, q], t, frame), bar([s * x, h, q], [0, r, q], t, frame)); }
    house.add(bar([0, r, -z], [0, r, z], t * 1.2, frame), bar([x, h, -z], [x, h, z], t, frame), bar([-x, h, -z], [-x, h, z], t, frame));
    const dw = Math.min(0.9, W * 0.3), dh = Math.min(1.9, h * 0.95);
    add(quad([-dw / 2, 0, z + 0.02], [dw / 2, 0, z + 0.02], [dw / 2, dh, z + 0.02], [-dw / 2, dh, z + 0.02]), new THREE.MeshStandardMaterial({ color: 0x9fb8ad, transparent: true, opacity: 0.55, side: THREE.DoubleSide }));
    /* притінення: сітка на даху */
    P.shade = new THREE.MeshStandardMaterial({ color: 0x2f5d3c, transparent: true, side: THREE.DoubleSide, depthWrite: false, roughness: 1 });
    for (const s of [-1, 1]) add(quad([s * x, h + 0.04, -z], [s * x, h + 0.04, z], [0, r + 0.04, z], [0, r + 0.04, -z]), P.shade);
    /* кватирки вздовж гребеня: площа — з налаштувань, кут — з години */
    const slope = Math.hypot(x, r - h), a = Math.atan2(r - h, x), vw = Math.min(slope * 0.95, cfg.vent_pct / 100 * W / 2); P.vents = [];
    if (vw > 0.02) for (const s of [-1, 1]) {
      const pivot = new THREE.Group(); pivot.position.set(0, r + 0.05, 0);
      const flap = add(quad([0, 0, -z * 0.96], [0, 0, z * 0.96], [vw, 0, z * 0.96], [vw, 0, -z * 0.96]), new THREE.MeshStandardMaterial({ color: 0x3f9ec4, transparent: true, opacity: 0.62, side: THREE.DoubleSide }), pivot); flap.castShadow = true;
      if (s < 0) pivot.rotation.y = Math.PI;
      const tilt = new THREE.Group(); tilt.add(flap); pivot.add(tilt); live.add(pivot); P.vents.push({ tilt, closed: -a });
    }
    /* труби обігріву */
    P.pipe = new THREE.MeshStandardMaterial({ color: 0x8d8f8c, emissive: 0xff4a12, emissiveIntensity: 0, roughness: 0.5 });
    if (cfg.heating) for (const s of [-1, 1]) for (const y of [0.15, 0.32]) live.add(bar([s * (x - 0.15), y, -z + 0.2], [s * (x - 0.15), y, z - 0.2], Math.max(0.035, t * 1.3), P.pipe));
    /* нічний екран */
    P.screen = add(quad([-x, h * 0.98, -z], [x, h * 0.98, -z], [x, h * 0.98, z], [-x, h * 0.98, z]), new THREE.MeshStandardMaterial({ color: 0xe9e6da, transparent: true, opacity: 0.72, side: THREE.DoubleSide }), live);
    /* повітря: ледь помітний колір температури */
    P.air = new THREE.Mesh(new THREE.BoxGeometry(W * 0.97, h * 0.97, L * 0.97), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false })); P.air.position.y = h / 2; live.add(P.air);
    const count = Math.min(900, Math.round(cfg.length_m * cfg.width_m * 5)), pos = new Float32Array(count * 3); for (let i = 0; i < count; i++) { pos[3 * i] = (Math.random() - 0.5) * W * 0.95; pos[3 * i + 1] = Math.random() * h; pos[3 * i + 2] = (Math.random() - 0.5) * L * 0.95; }
    const fg = new THREE.BufferGeometry(); fg.setAttribute("position", new THREE.BufferAttribute(pos, 3)); P.fog = new THREE.Points(fg, new THREE.PointsMaterial({ color: 0xffffff, size: 0.09, transparent: true, opacity: 0.75, depthWrite: false })); P.fogTop = h; live.add(P.fog);
    /* людина 1,7 м для масштабу */
    const man = new THREE.Group(), cloth = new THREE.MeshStandardMaterial({ color: 0x2c5f7c }), body = new THREE.Mesh(new THREE.CapsuleGeometry(0.19, 1.0, 4, 10), cloth), face = new THREE.Mesh(new THREE.SphereGeometry(0.13, 14, 10), new THREE.MeshStandardMaterial({ color: 0xd9a982 }));
    body.position.y = 0.7; face.position.y = 1.55; man.add(body, face); man.position.set(x + Math.max(0.8, W * 0.1), 0, z * 0.55); man.traverse((o) => { o.castShadow = true; }); house.add(man);
  }
  function buildPlants(growth) {
    wipe(plants);
    const W = cfg.width_m, L = cfg.length_m, step = Math.max(0.6, Math.sqrt(W * L / 260)), nx = Math.max(1, Math.floor((W - 0.8) / Math.max(1, step)) + 1), nz = Math.max(2, Math.floor((L - 0.8) / (step * 0.7)));
    const H = clamp(0.12 + growth * 1.7, 0.1, cfg.gutter_m * 0.92), per = 8, leaf = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshStandardMaterial({ roughness: 0.9, flatShading: true }), nx * nz * per), M = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
    let k = 0, seed = 5; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, wide = Math.min(0.34, step * 0.4) * (0.35 + 0.65 * growth);
    for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
      const px = nx === 1 ? 0 : -W / 2 + 0.5 + (W - 1) * i / (nx - 1), pz = -L / 2 + 0.5 + (L - 1) * j / (nz - 1);
      for (let l = 0; l < per; l++) { const y = H * (l + 0.5) / per, w = wide * (0.95 - 0.4 * l / per) * (0.7 + 0.5 * rnd()); q.setFromEuler(e.set(rnd(), rnd() * 6, rnd())); M.compose(new THREE.Vector3(px + (rnd() - 0.5) * wide * 1.3, y, pz + (rnd() - 0.5) * wide * 1.3), q, new THREE.Vector3(w, H / per * 0.75, w)); leaf.setMatrixAt(k++, M); }
    }
    leaf.castShadow = leaf.receiveShadow = true; P.leaf = leaf; plants.add(leaf);
  }
  function paint() {
    const s = hour, day = s.g > 5, light = clamp(s.g / 700, 0, 1), dark = document.documentElement.getAttribute("data-theme") === "dark";
    const dusk = clamp(s.g / 120, 0, 1);
    scene.background = mix(C(dark ? 0x0b1420 : 0x24364d), mix(C(0xb9c6cc), C(0xa9d3ea), 1 - s.cloud), dusk); ground.material.color.copy(mix(C(0x86a35f), C(0xe6ebee), s.t_out < -1 ? 0.8 : 0));
    hemi.intensity = 0.55 + 1.2 * dusk; sun.intensity = day ? 0.3 + 2.6 * light : 0.25; sun.color.set(day ? 0xfff0d2 : 0x9fb8e6);
    const ang = (s.hour - 12) / 12 * Math.PI, up = Math.max(0.25, Math.cos(ang) * 0.9 + 0.15); sun.position.set(-Math.sin(ang) * size * 1.4, up * size * 1.3, size * 0.7);
    P.cover.opacity = Math.min(0.75, P.baseOpacity + (s.rh > 92 ? 0.25 * clamp((s.rh - 92) / 8, 0, 1) : 0));   // роса: покриття мутніє
    P.shade.opacity = cfg.shade_pct / 100 * 0.85; P.shade.visible = cfg.shade_pct > 0;
    for (const v of P.vents) v.tilt.rotation.z = v.closed + s.vent / 100 * 0.95;
    P.pipe.emissiveIntensity = cfg.heat_w_m2 ? 1.6 * clamp(s.heat / cfg.heat_w_m2, 0, 1) : 0; P.screen.visible = cfg.screen && !day;
    const hot = clamp((s.t - 27) / 12, 0, 1), cold = clamp((14 - s.t) / 14, 0, 1); P.air.material.color.copy(hot > 0 ? HOT : COLD); P.air.material.opacity = 0.26 * Math.max(hot, cold); P.air.visible = P.air.material.opacity > 0.005;
    fogOn = s.fog > 1 ? 1 : 0; P.fog.visible = !!fogOn; P.fog.material.opacity = 0.35 + 0.5 * clamp(s.fog / 400, 0, 1);
    const leaf = s.t < 0 ? FROZEN : s.t > 30 ? mix(LEAF, PALE, (s.t - 30) / 12) : s.t < 10 ? mix(LEAF, C(0x4b7a6a), (10 - s.t) / 10) : LEAF; P.leaf.material.color.copy(leaf);
  }
  function frameCamera(keep) {
    const d = size * (camera.aspect < 1 ? 2.1 : 1.45), dir = keep ? camera.position.clone().sub(controls.target).normalize() : new THREE.Vector3(0.75, 0.42, 0.8).normalize();
    controls.target.set(0, cfg.ridge_m * 0.4, 0); camera.position.copy(controls.target).addScaledVector(dir, d); controls.minDistance = size * 0.5; controls.maxDistance = size * 4; controls.update();
  }
  function resize() { const w = box.clientWidth, h = box.clientHeight; if (!w || !h) return; renderer.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix(); if (cfg) frameCamera(true); dirty = true; }
  const ro = new ResizeObserver(resize); ro.observe(box); resize();
  controls.addEventListener("change", () => { dirty = true; });
  function tick() {
    raf = requestAnimationFrame(tick); if (!box.isConnected || !box.clientWidth) return;
    controls.update();
    if (fogOn) { const a = P.fog.geometry.attributes.position; for (let i = 0; i < a.count; i++) { const y = a.getY(i) - 0.012; a.setY(i, y < 0.05 ? P.fogTop : y); } a.needsUpdate = true; dirty = true; }
    if (dirty && hour) { renderer.render(scene, camera); dirty = false; }
  }
  tick();
  return {
    /* growth 0…1; s — стан години: hour, t, t_out, rh, g, cloud 0…1, vent %, heat, fog */
    update(c, s, growth) {
      const first = !cfg, was = size; cfg = c; hour = s; size = Math.hypot(c.length_m, c.width_m, c.ridge_m);
      const k = ["length_m", "width_m", "gutter_m", "ridge_m", "cover", "vent_pct", "heating"].map((x) => c[x]).join(), pk = [c.length_m, c.width_m, c.gutter_m, Math.round(growth * 20)].join();
      if (k !== key) { key = k; buildHouse(); ground.scale.setScalar(size * 6); const q = size * 0.8; Object.assign(sun.shadow.camera, { left: -q, right: q, top: q, bottom: -q, near: 0.1, far: size * 5 }); sun.shadow.camera.updateProjectionMatrix(); }
      if (pk !== plantKey) { plantKey = pk; buildPlants(growth); }
      if (first || Math.abs(was - size) > 1e-6) frameCamera(!first);
      paint(); dirty = true;
    },
    reset() { frameCamera(false); dirty = true; },
    move(next) { box = next; box.prepend(renderer.domElement); ro.disconnect(); ro.observe(box); resize(); },
    dispose() { cancelAnimationFrame(raf); ro.disconnect(); controls.dispose(); wipe(house); wipe(plants); wipe(live); renderer.dispose(); renderer.domElement.remove(); },
  };
}
window.GHScene = { create };
window.dispatchEvent(new Event("ghscene"));
