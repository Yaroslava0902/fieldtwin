/* Модель мікроклімату теплиці в браузері: той самий розрахунок, що backend/twin/engine/greenhouse.py, рядок у рядок.
   Потрібна, щоб повзунки відгукувалися одразу, без запиту на сервер. Рівність двох версій перевіряє
   backend/tests/twin/test_greenhouse_js.py: змінюєте одну — змініть і другу. Формули й джерела описано в greenhouse.py. */
"use strict";
(function () {
  const RA = 295, RS_DAY = 70, RS_NIGHT = 200, RHO_CP = 1206, LAMBDA = 2.45e6, RV = 461.5, CD = 0.64, CW = 0.09, MAX_ACH = 60;
  const HS = 6, CS = 3e5, KD = 0.8, HI = 10, ALBEDO = 0.23, PAR_MOL = 2.06, SCREEN_U = 4.1 / 7.4;
  const T_MIN = 10, T_HOT = 30, T_MAX = 35, RH_OK = [60, 90], RH_ROT = 95, VENT_OK = [15, 30], RAD_MIN = 8.5;
  const COVERS = { film1: { u: 7, tau: 0.72 }, film2: { u: 5.1, tau: 0.64 }, poly: { u: 4.6, tau: 0.68 }, glass1: { u: 7.4, tau: 0.76 }, glass2: { u: 4.7, tau: 0.66 } };
  const FIELDS = { length_m: [12, 2, 300], width_m: [6, 2, 100], gutter_m: [2, 0.5, 8], ridge_m: [3, 1.2, 12], shade_pct: [0, 0, 80], vent_pct: [15, 0, 60], vent_c: [25, 10, 40],
    rh_max: [85, 60, 100], leak_ach: [1, 0.1, 6], heat_night_c: [16, 2, 25], heat_day_c: [18, 2, 28], heat_w_m2: [150, 0, 500], fog_g_m2_h: [300, 0, 800] };
  const FLAGS = { heating: false, screen: false, fog: false, auto_vent: true };
  const { min, max, exp, sqrt, hypot } = Math;
  const defaults = () => ({ cover: "film1", ...Object.fromEntries(Object.entries(FIELDS).map(([k, v]) => [k, v[0]])), ...FLAGS });

  function geometry(c) {
    const L = c.length_m, W = c.width_m, h = c.gutter_m, r = c.ridge_m, floor = L * W;
    return { floor_m2: floor, cover_m2: 2 * L * hypot(W / 2, r - h) + 2 * L * h + 2 * (W * h + W * (r - h) / 2), volume_m3: floor * (h + r) / 2, mean_height_m: (h + r) / 2, vent_m2: floor * c.vent_pct / 100 };
  }
  const es = (t) => 0.6108 * exp(17.27 * t / (t + 237.3));
  const xSat = (t) => es(t) * 1000 / (RV * (t + 273.15));
  function etoHour(t, rh, g, p = 99) {
    const slope = 4098 * es(t) / (t + 237.3) ** 2, gamma = 0.000665 * p, day = g > 5, rn = (1 - ALBEDO) * g * (day ? 0.9 : 0.5), vpd = es(t) * (1 - rh / 100);
    return max(0, (slope * rn + RHO_CP * vpd / RA) / (slope + gamma * (1 + (day ? RS_DAY : RS_NIGHT) / RA))) * 3600 / LAMBDA;
  }
  function ventilation(ratio, opening, dt, to, wind, height) {
    const head = 2 * 9.81 * max(dt, 0) / (to + 273.15) * height / 4 + CW * wind * wind;
    return ratio * opening / 2 * CD * sqrt(max(head, 0));
  }

  /* wx: { t, rh, wind, g, kc, deep } — погодинні масиви надворі, kc — число або масив, deep — температура глибокого ґрунту */
  function simulate(wx, cfg) {
    const geo = geometry(cfg), n = wx.t.length, To = wx.t, RHo = wx.rh.map((v) => min(100, max(5, v))), U = wx.wind, G = wx.g.map((v) => max(v, 0));
    const kc = Array.isArray(wx.kc) ? wx.kc : Array(n).fill(wx.kc == null ? 1 : wx.kc);
    const cov = COVERS[cfg.cover], tau = cov.tau * (1 - cfg.shade_pct / 100), ratioC = geo.cover_m2 / geo.floor_m2, H = geo.mean_height_m;
    const gLeak = cfg.leak_ach * H / 3600, gMax = MAX_ACH * H / 3600, cair = (RHO_CP * H + 15e3) / 3600, vr = cfg.vent_pct / 100;
    const head = To.slice(0, 720), deep = wx.deep != null ? wx.deep : head.reduce((a, b) => a + b, 0) / head.length;
    let ts = deep + 4, ti = To[0] + 2, x = xSat(To[0]) * RHo[0] / 100;
    const out = Object.fromEntries(["t", "rh", "vpd", "g_in", "eto", "etc", "vent", "ach", "heat", "fog", "cond", "t_soil"].map((k) => [k, new Array(n)]));

    function balance(i, opening, heat, fog) {
      const u = cov.u * (cfg.screen && G[i] < 5 ? SCREEN_U : 1), s = (1 - ALBEDO) * tau * G[i], f = 0.35 - 0.2 * min(1, kc[i]), xo = xSat(To[i]) * RHo[i] / 100, hu = min(0.95, u / HI), back = 1 - hu;
      let t = ti, xi = x, qCond = 0, qMist = 0, gv, eto, fg, gc, xc;
      for (let j = 0; j < 16; j++) {
        gv = min(gMax, gLeak + ventilation(vr, opening, t - To[i], To[i], U[i], H));
        const rh = min(100, 100 * xi / xSat(t));
        eto = etoHour(t, rh, tau * G[i]);
        const e = kc[i] * eto / 3600;
        fg = min(fog, max(0, xSat(t) * 0.9 - xi) * (gv + H / 3600));
        const tc = min(t - hu * (t - To[i]) + qCond / ratioC * back / HI, t);
        xc = xSat(tc); gc = xi > xc ? 0.003 * ratioC : 0;
        const xn = (H / 3600 * x + e + fg + gv * xo + gc * xc) / (H / 3600 + gv + gc);
        const num = (1 - f) * s + HS * ts + heat + (u * ratioC + RHO_CP * gv) * To[i] + cair * ti - LAMBDA * (e + fg);
        qCond = 0.5 * (qCond + LAMBDA * gc * max(0, xi - xc));
        qMist = 0.6 * qMist + 0.4 * LAMBDA * max(0, xn - xSat(t)) * (H / 3600 + gv + gc);
        const tn = (num + back * qCond + qMist) / (HS + u * ratioC + RHO_CP * gv + cair);
        t = 0.5 * (t + tn); xi = min(0.5 * (xi + xn), xSat(max(tn, -40)));
      }
      return { t, x: xi, gv, eto, fog: fg, cond: gc * max(0, xi - xc), s, f, k: max(0, u * ratioC + RHO_CP * gv + HS + cair) };
    }
    for (let i = 0; i < n; i++) {
      const day = G[i] >= 5, hset = day ? cfg.heat_day_c : cfg.heat_night_c;
      let opening = 0, heat = 0, r = balance(i, 0, 0, 0);
      if (cfg.auto_vent && vr > 0 && r.t > cfg.vent_c) {
        const full = balance(i, 1, 0, 0);
        if (full.t >= cfg.vent_c) { opening = 1; r = full; } else {
          let lo = 0, hi = 1, mid;
          for (let j = 0; j < 6; j++) { mid = (lo + hi) / 2; r = balance(i, mid, 0, 0); if (r.t > cfg.vent_c) lo = mid; else hi = mid; }
          opening = mid;
        }
      } else if (cfg.auto_vent && vr > 0 && 100 * r.x / xSat(r.t) > cfg.rh_max && r.t > max(T_MIN + 2, hset)) { opening = 0.1; r = balance(i, opening, 0, 0); }
      if (cfg.fog && r.t > cfg.vent_c + 1 && day) r = balance(i, opening, 0, cfg.fog_g_m2_h / 3.6e6);
      if (cfg.heating && r.t < hset) for (let j = 0; j < 4; j++) { heat = min(cfg.heat_w_m2, max(0, heat + (hset - r.t) * r.k)); r = balance(i, opening, heat, 0); }
      ts += 3600 / CS * (r.f * r.s - HS * (ts - r.t) - KD * (ts - deep)); ti = r.t; x = r.x;
      const rh = min(100, 100 * x / xSat(ti));
      out.t[i] = ti; out.rh[i] = rh; out.vpd[i] = es(ti) * (1 - rh / 100); out.g_in[i] = tau * G[i]; out.eto[i] = r.eto; out.etc[i] = r.eto * kc[i]; out.vent[i] = 100 * opening;
      out.ach[i] = r.gv * 3600 / H; out.heat[i] = heat; out.fog[i] = r.fog * 3600; out.cond[i] = r.cond * 3600; out.t_soil[i] = ts;
    }
    return { ...out, t_out: To, rh_out: RHo, g_out: G, geometry: geo };
  }
  /* останні 24 години з ряду: усталена доба після кількох однакових */
  const tail = (r, n = 24) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, Array.isArray(v) ? v.slice(-n) : v]));

  const mean = (a) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : null), sum = (a) => a.reduce((s, v) => s + v, 0);
  function summary(r, cfg) {
    const g = r.geometry, n = r.t.length, days = max(n / 24, 1e-6), light = r.g_out.map((v) => v >= 5), by = (a, want) => mean(a.filter((_, i) => light[i] === want));
    const pct = (f) => 100 * r.t.filter((_, i) => f(i)).length / n, heat = sum(r.heat) / 1000, toMin = min(...r.t_out), u = COVERS[cfg.cover].u * (cfg.screen ? SCREEN_U : 1);
    const need = max(0, (u * g.cover_m2 / g.floor_m2 + RHO_CP * cfg.leak_ach * g.mean_height_m / 3600) * (cfg.heat_night_c - toMin));
    return { t_mean: mean(r.t), t_day: by(r.t, true), t_night: by(r.t, false), t_min: min(...r.t), t_max: max(...r.t), t_out_mean: mean(r.t_out), t_out_min: toMin, rh_mean: mean(r.rh), vpd_day: by(r.vpd, true),
      cold_pct: pct((i) => r.t[i] < T_MIN), hot_pct: pct((i) => r.t[i] > T_HOT), extreme_pct: pct((i) => r.t[i] > T_MAX), frost_h: r.t.filter((v) => v < 0).length,
      rh_low_pct: pct((i) => r.rh[i] < RH_OK[0] && light[i]), rh_high_pct: pct((i) => r.rh[i] > RH_ROT), cond_l_m2: sum(r.cond) / days, ach_max: max(...r.ach), rad_out_mj: sum(r.g_out) * 0.0036 / days,
      dli_mol: sum(r.g_in) * 0.0036 / days * PAR_MOL, eto_mm_day: sum(r.eto) / days, water_l_day: sum(r.etc) / days * g.floor_m2, heat_kwh_m2: heat, heat_kwh: heat * g.floor_m2,
      heat_need_kw: need * g.floor_m2 / 1000, heat_have_kw: cfg.heating ? cfg.heat_w_m2 * g.floor_m2 / 1000 : 0, days, ok_h: r.t.filter((v) => v >= T_MIN && v <= T_HOT).length, hours: n };
  }
  function advice(s, cfg) {
    const out = [], add = (level, code, p = {}) => out.push({ level, code, ...p });
    if (s.frost_h) add("bad", "frost", { h: s.frost_h, t: s.t_min }); else if (s.cold_pct > 5) add("bad", "cold", { pct: s.cold_pct, limit: T_MIN });
    if (cfg.heating && s.heat_have_kw + 0.05 < s.heat_need_kw) add("bad", "heater_small", { have: s.heat_have_kw, need: s.heat_need_kw, t: s.t_out_min });
    if (s.extreme_pct > 1) add("bad", "extreme", { pct: s.extreme_pct, t: s.t_max }); else if (s.hot_pct > 5) add("warn", "hot", { pct: s.hot_pct, t: s.t_max });
    if (cfg.vent_pct < VENT_OK[0]) add("warn", "vent_small", { have: cfg.vent_pct }); else if (cfg.vent_pct > VENT_OK[1]) add("info", "vent_large", { have: cfg.vent_pct });
    if (s.rh_high_pct > 15) add("warn", "humid", { pct: s.rh_high_pct });
    if (s.rh_low_pct > 15) add("warn", "dry", { pct: s.rh_low_pct });
    if (s.rad_out_mj < RAD_MIN) add("warn", "dark", { have: s.rad_out_mj, need: RAD_MIN });
    if (cfg.heating && !cfg.screen && s.heat_kwh_m2 > 1) add("info", "screen", { save: 100 * (1 - SCREEN_U) });
    return out;
  }

  /* ---- погода «на пробу»: одна доба з повзунків ----
     Сонце — ясне небо за Haurwitz (1945) на широті 49°, хмари — множник Kasten & Czeplak (1980); температура — косинус із
     максимумом о 15:00; вологість рахується зі сталої точки роси. Норми місяців — округлені для середньої України. */
  const MONTHS = [[-1, -6, 80, 4], [1, -5, 75, 3], [7, -1, 65, 5], [15, 5, 55, 8], [21, 11, 45, 12], [25, 15, 40, 15], [27, 17, 35, 17], [26, 16, 30, 18], [20, 11, 40, 16], [13, 5, 55, 13], [5, 0, 80, 9], [0, -4, 85, 6]]
    .map(([tmax, tmin, cloud, deep]) => ({ tmax, tmin, cloud, deep }));
  function dayWeather(w, lat = 49) {
    const rad = Math.PI / 180, doy = 30.4 * (w.month - 1) + 15, dec = 23.45 * Math.sin(2 * Math.PI * (284 + doy) / 365) * rad, f = lat * rad, t = [], rh = [], g = [];
    const tm = (w.tmax + w.tmin) / 2, td = es(tm) * w.rh / 100, cloud = 1 - 0.75 * (w.cloud / 100) ** 3.4;
    for (let h = 0; h < 24; h++) {
      const cosz = Math.sin(f) * Math.sin(dec) + Math.cos(f) * Math.cos(dec) * Math.cos((h - 12) * 15 * rad), v = tm + (w.tmax - w.tmin) / 2 * Math.cos((h - 15) * 15 * rad);
      t.push(v); rh.push(min(100, 100 * td / es(v))); g.push(cosz > 0.01 ? 1098 * cosz * exp(-0.057 / cosz) * cloud : 0);
    }
    return { t, rh, g, wind: Array(24).fill(w.wind), deep: MONTHS[w.month - 1].deep };
  }
  const repeat = (wx, n) => Object.fromEntries(Object.entries(wx).map(([k, v]) => [k, Array.isArray(v) ? Array.from({ length: n }, () => v).flat() : v]));

  globalThis.GH = { COVERS, FIELDS, FLAGS, MONTHS, defaults, geometry, simulate, summary, advice, tail, dayWeather, repeat, LIMITS: { T_MIN, T_HOT, T_MAX, RH_ROT } };
})();
