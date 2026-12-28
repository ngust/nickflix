/* NickFlix 4.26.0 - ten new intro themes, drawn in code on a 1920x1080 canvas (nothing pre-rendered):
     lightning (Tesla Storm)   blackhole (Event Horizon)   liquid (Molten Chrome)   laser (Laser Etch)   aurora (Northern Lights)
     shatter (Glass Shatter)   cyber (Cyberpunk HUD)       vortex (Fire Vortex)    prism (Prism Split)   goldrush (Gold Rush)
   Each theme is a pure function of time t (seconds since the intro started), so the short pre-show sting (nf4242 playMini),
   which starts the same drawing at t = hit - 0.36, lands the logo on the "ta-dum" exactly like the full boot intro.
   Particle / geometry tables are pre-computed once with introRand. Glows are pre-rendered sprites (no per-particle shadowBlur).
   Registered into NFI_VARIANTS / NFI_META / INTRO_V, so Random rotation (launch + sting) and Settings > App & intro list all 21. */
"use strict";
(function () {
  var N26_RS = 0.5;
  var W = 1920, H = 1080, CX = 960, CY = 520, LX = 397, LY = 329, LW = 1127, LH = 383, TAU = Math.PI * 2;
  function cl(x) { return x < 0 ? 0 : x > 1 ? 1 : x; }
  function sm(a, b, t) { var u = cl((t - a) / (b - a)); return u * u * (3 - 2 * u); }
  function eo(u) { u = cl(u); return 1 - (1 - u) * (1 - u) * (1 - u); }
  function eio(u) { u = cl(u); return u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2; }
  function eob(u) { u = cl(u); var c = 1.9; return 1 + (c + 1) * Math.pow(u - 1, 3) + c * Math.pow(u - 1, 2); }
  function hs(n) { var x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); }
  function mkc(w, h) { var c = document.createElement("canvas"); c.width = w; c.height = h; return c; }

  /* ---------- shared assets, built once ---------- */
  var A = { img: new Image(), glow: new Image(), ok: false, pend: [] };
  A.img.src = "img/logo.png"; A.glow.src = "img/logo_glow.png";
  function tint(src, w, h, paint) {
    var c = mkc(w, h), g = c.getContext("2d"); g.drawImage(src, 0, 0, w, h);
    g.globalCompositeOperation = "source-in"; paint(g, w, h); return c;
  }
  function solid(src, w, h, col) { return tint(src, w, h, function (g) { g.fillStyle = col; g.fillRect(0, 0, w, h); }); }
  function vgrad(stops) { return function (g, w, h) { var l = g.createLinearGradient(0, 0, 0, h); stops.forEach(function (s) { l.addColorStop(s[0], s[1]); }); g.fillStyle = l; g.fillRect(0, 0, w, h); }; }
  function ready(fn) { if (A.ok) fn(); else A.pend.push(fn); }
  function buildAssets() {
    if (A.ok || !A.img.complete || !A.img.naturalWidth) return;
    var iw = A.img.naturalWidth, ih = A.img.naturalHeight;
    A.red = tint(A.img, iw, ih, vgrad([[0, "#ffc24a"], [0.42, "#ff5a1a"], [0.75, "#e50914"], [1, "#a3040c"]]));
    A.white = solid(A.img, iw, ih, "#ffffff");
    A.cyan = solid(A.img, iw, ih, "#c8fbff");
    A.cyanglow = solid(A.img, iw, ih, "#19d8ff");
    A.ice = tint(A.img, iw, ih, vgrad([[0, "#ffffff"], [0.45, "#c9f4ff"], [0.8, "#7fdcff"], [1, "#3fb0ff"]]));
    A.mag = tint(A.img, iw, ih, vgrad([[0, "#ff7ae0"], [0.5, "#ff2fb8"], [1, "#b3128a"]]));
    A.chrome = tint(A.img, iw, ih, vgrad([[0, "#ffffff"], [0.18, "#dfe6ee"], [0.42, "#7d8794"], [0.5, "#2b313a"], [0.54, "#f4f8fc"], [0.72, "#aab4c0"], [1, "#4a525c"]]));
    A.gold = tint(A.img, iw, ih, vgrad([[0, "#fff6c2"], [0.22, "#ffd75a"], [0.45, "#e0a020"], [0.52, "#fff0a0"], [0.62, "#c98a12"], [0.85, "#8a5a08"], [1, "#5a3804"]]));
    A.fire = tint(A.img, iw, ih, vgrad([[0, "#fff4b0"], [0.3, "#ffc23a"], [0.6, "#ff6a12"], [1, "#d81a08"]]));
    A.dark = solid(A.img, iw, ih, "#05060a");
    A.goldglow = A.glow.complete && A.glow.naturalWidth ? solid(A.glow, A.glow.naturalWidth, A.glow.naturalHeight, "#ffb830") : null;
    A.redglow = A.glow.complete && A.glow.naturalWidth ? A.glow : null;
    A.cyglow = A.glow.complete && A.glow.naturalWidth ? solid(A.glow, A.glow.naturalWidth, A.glow.naturalHeight, "#20c8ff") : null;
    A.magglow = A.glow.complete && A.glow.naturalWidth ? solid(A.glow, A.glow.naturalWidth, A.glow.naturalHeight, "#ff30c8") : null;
    A.grnglow = A.glow.complete && A.glow.naturalWidth ? solid(A.glow, A.glow.naturalWidth, A.glow.naturalHeight, "#30ffb0") : null;
    /* outline: logo alpha minus the logo eroded by ~5 px -> glowing edges for tracing / etching */
    try {
      var ow = LW, oh = LH, full = mkc(ow, oh), fg = full.getContext("2d"); fg.drawImage(A.img, 0, 0, ow, oh);
      var er = mkc(ow, oh), eg = er.getContext("2d"), R5 = 5;
      eg.drawImage(full, 0, 0); eg.globalCompositeOperation = "destination-in";
      for (var k = 0; k < 16; k++) { var a = k / 16 * TAU; eg.drawImage(full, Math.cos(a) * R5, Math.sin(a) * R5); }
      fg.globalCompositeOperation = "destination-out"; fg.drawImage(er, 0, 0);
      A.outCyan = solid(full, ow, oh, "#bff8ff"); A.outWhite = solid(full, ow, oh, "#ffffff");
      A.outGold = solid(full, ow, oh, "#ffe08a"); A.outHot = solid(full, ow, oh, "#ff8a2a"); A.outMag = solid(full, ow, oh, "#ff5ad0");
    } catch (e) {}
    A.MW = 282; A.MH = 96; var mc = mkc(A.MW, A.MH), mg = mc.getContext("2d"); mg.drawImage(A.img, 0, 0, A.MW, A.MH);
    try { A.mask = mg.getImageData(0, 0, A.MW, A.MH).data; } catch (e2) { A.mask = null; }
    A.ok = true; var p = A.pend; A.pend = []; p.forEach(function (f) { try { f(); } catch (e3) {} });
  }
  A.img.onload = buildAssets; A.glow.onload = buildAssets;
  if (A.img.complete && A.img.naturalWidth) buildAssets();
  window.nfiAssetsReady = function (cb) {
    if (A.ok) { cb(); return; }
    var done = false, go = function () { if (done) return; done = true; cb(); };
    A.pend.push(go);
    setTimeout(go, 600);
  };
  function onLogo(R) {
    if (!A.mask) return [LX + R() * LW, LY + R() * LH];
    for (var i = 0; i < 80; i++) { var x = Math.floor(R() * A.MW), y = Math.floor(R() * A.MH); if (A.mask[(y * A.MW + x) * 4 + 3] > 140) return [LX + (x + R()) * LW / A.MW, LY + (y + R()) * LH / A.MH]; }
    return [CX, CY];
  }
  function sprite(size, stops) {
    var c = mkc(size, size), g = c.getContext("2d"), r = size / 2, l = g.createRadialGradient(r, r, 0, r, r, r);
    stops.forEach(function (s) { l.addColorStop(s[0], s[1]); }); g.fillStyle = l; g.fillRect(0, 0, size, size); return c;
  }
  var SPR = {};
  function spr(name) {
    if (SPR[name]) return SPR[name];
    var S = {
      white: [[0, "rgba(255,255,255,1)"], [0.25, "rgba(255,255,255,.55)"], [1, "rgba(255,255,255,0)"]],
      cyan: [[0, "rgba(255,255,255,1)"], [0.2, "rgba(120,240,255,.8)"], [0.55, "rgba(0,150,255,.28)"], [1, "rgba(0,90,255,0)"]],
      gold: [[0, "rgba(255,250,220,1)"], [0.22, "rgba(255,210,90,.85)"], [0.6, "rgba(255,140,20,.3)"], [1, "rgba(255,90,0,0)"]],
      fire: [[0, "rgba(255,240,190,1)"], [0.2, "rgba(255,170,40,.8)"], [0.55, "rgba(240,70,10,.32)"], [1, "rgba(160,20,0,0)"]],
      red: [[0, "rgba(255,220,200,1)"], [0.25, "rgba(255,60,40,.75)"], [1, "rgba(180,0,0,0)"]],
      mag: [[0, "rgba(255,240,255,1)"], [0.25, "rgba(255,80,220,.75)"], [1, "rgba(160,0,140,0)"]],
      green: [[0, "rgba(230,255,240,1)"], [0.25, "rgba(60,255,160,.7)"], [1, "rgba(0,160,90,0)"]],
      violet: [[0, "rgba(245,235,255,1)"], [0.25, "rgba(160,90,255,.7)"], [1, "rgba(60,10,160,0)"]],
      silver: [[0, "rgba(255,255,255,1)"], [0.3, "rgba(200,210,225,.6)"], [1, "rgba(120,130,150,0)"]]
    };
    SPR[name] = sprite(64, S[name] || S.white); return SPR[name];
  }
  function dot(g, name, x, y, r, a) { if (a <= 0.01 || r <= 0) return; g.globalAlpha = a > 1 ? 1 : a; g.drawImage(spr(name), x - r, y - r, r * 2, r * 2); g.globalAlpha = 1; }
  function glowImg(g, kind, a, s) {
    var im = kind === "gold" ? (A.goldglow || A.redglow) : kind === "cyan" ? (A.cyglow || A.redglow) : kind === "mag" ? (A.magglow || A.redglow) : kind === "green" ? (A.grnglow || A.redglow) : A.redglow;
    if (!im || a <= 0.01) return;
    s = s || 1; var w = 1375 * s, h = 631 * s; g.globalAlpha = cl(a); g.drawImage(im, CX - w / 2, 520 - h / 2, w, h); g.globalAlpha = 1;
  }
  function logo(g, im, a, s, dx, dy) {
    if (!im || a <= 0.01) return; s = s || 1; var w = LW * s, h = LH * s;
    g.globalAlpha = cl(a); g.drawImage(im, CX - w / 2 + (dx || 0), 520.5 - h / 2 + (dy || 0), w, h); g.globalAlpha = 1;
  }
  function outline(g, im, a) { if (!im || a <= 0.01) return; g.globalAlpha = cl(a); g.drawImage(im, LX, LY, LW, LH); g.globalAlpha = 1; }
  function sheen(g, im, pos, a, wide, col) {
    if (!im || a <= 0.01 || pos < -0.05 || pos > 1.05) return;
    var c = A._sh || (A._sh = mkc(LW, LH)), s = c.getContext("2d");
    s.globalCompositeOperation = "source-over"; s.clearRect(0, 0, LW, LH); s.drawImage(im, 0, 0, LW, LH);
    s.globalCompositeOperation = "source-atop";
    var x = -300 + pos * (LW + 600), l = s.createLinearGradient(x - wide, 0, x + wide, LH * 0.6);
    l.addColorStop(0, "rgba(255,255,255,0)"); l.addColorStop(0.5, col || "rgba(255,255,255,.95)"); l.addColorStop(1, "rgba(255,255,255,0)");
    s.fillStyle = l; s.fillRect(0, 0, LW, LH);
    g.globalAlpha = cl(a); g.drawImage(c, LX, LY); g.globalAlpha = 1;
  }
  function bg(g, c0, c1) { var l = g.createRadialGradient(CX, CY, 80, CX, CY, 1150); l.addColorStop(0, c0); l.addColorStop(1, c1); g.fillStyle = l; g.fillRect(0, 0, W, H); }
  function flash(g, a, col) { if (a <= 0.01) return; g.globalAlpha = cl(a); g.fillStyle = col || "#fff"; g.fillRect(0, 0, W, H); g.globalAlpha = 1; }
  function hitFlash(t, HIT, d) { return t >= HIT - 0.03 && t < HIT + d ? Math.pow(1 - cl((t - HIT + 0.03) / (d + 0.03)), 2.2) : 0; }
  function stars(R, n) { var s = []; for (var i = 0; i < n; i++) s.push([R() * W, R() * H, 0.6 + R() * 1.8, R() * TAU, 0.3 + R() * 0.7]); return s; }
  function drawStars(g, S, t, a) {
    g.fillStyle = "#fff";
    for (var i = 0; i < S.length; i++) { var s = S[i]; g.globalAlpha = cl(a * s[4] * (0.6 + 0.4 * Math.sin(t * 3 + s[3]))); g.fillRect(s[0], s[1], s[2], s[2]); }
    g.globalAlpha = 1;
  }
  function ring(g, x, y, r, w, col, a, sy) { if (a <= 0.01 || r <= 0) return; g.save(); g.globalAlpha = cl(a); g.strokeStyle = col; g.lineWidth = w; g.beginPath(); g.ellipse(x, y, r, r * (sy || 1), 0, 0, TAU); g.stroke(); g.restore(); }
  function burst(g, P, t, HIT, dur, name, grav) {
    if (t < HIT) return; var u = t - HIT, d = eo(u / dur), fade = 1 - cl(u / (dur + 0.3));
    for (var i = 0; i < P.length; i++) { var b = P[i]; dot(g, name, CX + Math.cos(b[0]) * b[1] * d, CY + Math.sin(b[0]) * b[1] * d * 0.62 + (grav || 0) * u * u, b[2] * fade, fade); }
  }
  function mkBurst(R, n, v0, v1) { var P = []; for (var i = 0; i < n; i++) P.push([R() * TAU, v0 + R() * (v1 - v0), 5 + R() * 16]); return P; }

  function theme(name, build) {
    INTRO_V[name] = function (root) {
      /* 4.33: draw at half resolution (960x540 backing store, scaled up by CSS to 1920x1080). A 1920x1080 canvas is
         2.07 M pixels per frame; on the TV's canvas raster this was the main cost of these ten themes. All drawing stays
         in 1920x1080 coordinates through a 0.5 context scale, so every theme looks the same (soft glows / gradients). */
      var cv = niCanvas(root, Math.round(W * N26_RS), Math.round(H * N26_RS), "n26-cv"), g = cv.getContext("2d"), draw = build(root, g);
      cv.setAttribute("data-rs", String(N26_RS));
      if (N26_RS !== 1 && !g.setTransform) g.scale(N26_RS, N26_RS);   /* ancient engines: scale once */
      niLoop(root, function (t) { buildAssets(); if (N26_RS !== 1 && g.setTransform) g.setTransform(N26_RS, 0, 0, N26_RS, 0, 0); draw(t); });
    };
    if (NFI_VARIANTS.indexOf(name) < 0) NFI_VARIANTS.push(name);
  }

  /* ======================= 1. lightning - Tesla Storm ======================= */
  NFI_META.lightning = { n: "Tesla Storm", d: "Crackling electric arcs race in from both sides and collide in a plasma flash that etches NICKFLIX", len: 5.0, hit: 1.9 };
  function boltPath(R, x0, y0, x1, y1, depth, disp, out) {
    if (depth <= 0) { out.push([x1, y1]); return; }
    var mx = (x0 + x1) / 2 + (R() - 0.5) * disp, my = (y0 + y1) / 2 + (R() - 0.5) * disp * 0.8;
    boltPath(R, x0, y0, mx, my, depth - 1, disp * 0.55, out); boltPath(R, mx, my, x1, y1, depth - 1, disp * 0.55, out);
  }
  function boltTree(R, x0, y0, x1, y1, branches) {
    var main = [[x0, y0]]; boltPath(R, x0, y0, x1, y1, 6, 260, main);
    var br = [];
    for (var b = 0; b < branches; b++) {
      var k = 8 + Math.floor(R() * (main.length - 16)), p = main[k], len = 90 + R() * 230, ang = Math.atan2(y1 - y0, x1 - x0) + (R() < 0.5 ? -1 : 1) * (0.5 + R() * 0.6);
      var q = [[p[0], p[1]]]; boltPath(R, p[0], p[1], p[0] + Math.cos(ang) * len, p[1] + Math.sin(ang) * len, 4, 90, q); br.push({ p: q, k: k / main.length });
    }
    return { main: main, br: br };
  }
  function strokePath(g, p, frac, w, col, a) {
    if (frac <= 0 || a <= 0.01) return; var n = Math.max(2, Math.ceil(p.length * cl(frac)));
    g.globalAlpha = cl(a); g.strokeStyle = col; g.lineWidth = w; g.lineJoin = "round"; g.lineCap = "round";
    g.beginPath(); g.moveTo(p[0][0], p[0][1]); for (var i = 1; i < n; i++) g.lineTo(p[i][0], p[i][1]); g.stroke(); g.globalAlpha = 1;
  }
  function drawBolt(g, B, frac, a, jit) {
    if (a <= 0.01) return;
    g.save(); if (jit) g.translate(jit[0], jit[1]);
    strokePath(g, B.main, frac, 24, "rgba(20,120,255,.22)", a);
    strokePath(g, B.main, frac, 10, "rgba(60,200,255,.55)", a);
    strokePath(g, B.main, frac, 3, "#f2feff", a);
    B.br.forEach(function (b) { if (frac > b.k) { var f = cl((frac - b.k) * 4); strokePath(g, b.p, f, 5, "rgba(60,200,255,.45)", a * 0.8); strokePath(g, b.p, f, 1.6, "#dffcff", a * 0.8); } });
    g.restore();
  }
  theme("lightning", function (root, g) {
    var R = introRand(4261), HIT = 1.9, st = stars(R, 90), bolts = [], i;
    for (i = 0; i < 4; i++) { bolts.push(boltTree(R, -20, 120 + R() * 840, CX - 10, CY + (R() - 0.5) * 60, 5)); bolts.push(boltTree(R, W + 20, 120 + R() * 840, CX + 10, CY + (R() - 0.5) * 60, 5)); }
    var after = []; for (i = 0; i < 6; i++) { var sd = i % 2 ? 1 : -1; after.push(boltTree(R, CX + sd * 560, CY + (R() - 0.5) * 200, CX + sd * (980 + R() * 150), CY + (R() - 0.5) * 1000, 3)); }
    var sparks = mkBurst(R, 110, 500, 1700), LP = null;
    ready(function () { LP = []; for (var j = 0; j < 48; j++) LP.push(onLogo(introRand(700 + j))); });
    return function (t) {
      g.globalCompositeOperation = "source-over"; bg(g, "#070b18", "#010104");
      drawStars(g, st, t, 0.35 * (1 - sm(1.6, 1.9, t)) + 0.25 * sm(2.1, 2.6, t));
      g.globalCompositeOperation = "lighter";
      var fl = Math.floor(t * 24);
      dot(g, "cyan", 0, CY, 300 + 500 * sm(0, 1.8, t), 0.35 * sm(0, 1.5, t) * (1 - sm(1.9, 2.2, t)));
      dot(g, "cyan", W, CY, 300 + 500 * sm(0, 1.8, t), 0.35 * sm(0, 1.5, t) * (1 - sm(1.9, 2.2, t)));
      if (t < HIT + 0.05) {
        for (var b = 0; b < bolts.length; b++) {
          var t0 = 0.05 + (b >> 1) * 0.42, p = cl((t - t0) / 0.42); if (p <= 0) continue;
          var live = t > HIT - 0.12 ? 1 : (hs(fl * 7 + b) < 0.8 ? 1 : 0.25);
          drawBolt(g, bolts[b], eo(p), live * (0.55 + 0.45 * hs(fl * 3 + b * 5)), [(hs(fl + b) - 0.5) * 6, (hs(fl + b + 50) - 0.5) * 6]);
        }
        dot(g, "cyan", CX, CY, 60 + 260 * sm(1.2, HIT, t), 0.8 * sm(1.2, HIT, t));
      }
      if (t >= HIT) {
        var u = t - HIT;
        burst(g, sparks, t, HIT, 1.1, "cyan", 260);
        ring(g, CX, CY, 80 + eo(u / 0.9) * 1300, 10 * (1 - cl(u / 0.9)) + 1, "rgba(150,235,255,.9)", 1 - cl(u / 0.9));
        ring(g, CX, CY, 40 + eo(u / 1.2) * 1000, 4, "rgba(255,60,70,.8)", 0.8 * (1 - cl(u / 1.2)));
      }
      g.globalCompositeOperation = "source-over";
      if (A.ok && t >= HIT) {
        var v = sm(HIT, HIT + 0.12, t), sc = 1.12 - 0.12 * eob((t - HIT) / 0.45);
        glowImg(g, "cyan", 0.7 * v, sc * 1.02);
        g.save(); g.globalCompositeOperation = "lighter"; logo(g, A.cyanglow, 0.5 * v, sc * 1.015); g.restore();
        logo(g, A.red, v, sc);
        sheen(g, A.white, ((t - HIT - 0.5) % 1.6) / 0.7, 0.55 * v, 120, "rgba(220,250,255,.9)");
        outline(g, A.outCyan, v * (0.55 + 0.45 * hs(fl)));
        if (t > HIT + 0.3 && LP) {
          g.save(); g.globalCompositeOperation = "lighter";
          for (var c = 0; c < 5; c++) {
            if (hs(fl * 11 + c) < 0.45) continue;
            var q = LP[(fl + c * 7) % LP.length], q2 = LP[(fl * 3 + c * 5 + 1) % LP.length];
            var pp = [[q[0], q[1]]]; boltPath(introRand(fl * 13 + c + 1), q[0], q[1], q[0] + (q2[0] - q[0]) * 0.3, q[1] + (q2[1] - q[1]) * 0.5, 3, 50, pp);
            strokePath(g, pp, 1, 5, "rgba(80,210,255,.5)", 0.8); strokePath(g, pp, 1, 1.6, "#ffffff", 0.9);
          }
          for (var a2 = 0; a2 < after.length; a2++) if (hs(fl * 5 + a2 * 3) > 0.55) drawBolt(g, after[a2], 1, 0.5, null);
          g.restore();
        }
      }
      flash(g, hitFlash(t, HIT, 0.5) * 0.95, "#eafcff");
    };
  });

  /* ======================= 2. blackhole - Event Horizon ======================= */
  NFI_META.blackhole = { n: "Event Horizon", d: "A swirling accretion disk pulls starlight into a black hole until a supernova reveals NICKFLIX", len: 5.2, hit: 2.2 };
  theme("blackhole", function (root, g) {
    var R = introRand(4262), HIT = 2.2, st = stars(R, 300), disk = [], i;
    for (i = 0; i < 900; i++) disk.push([Math.pow(R(), 1.4), R() * TAU, R(), R()]);
    var bp = mkBurst(R, 150, 600, 1600);
    return function (t) {
      g.globalCompositeOperation = "source-over"; g.fillStyle = "#000"; g.fillRect(0, 0, W, H);
      var coll = sm(1.55, HIT, t), pull = 1 - 0.55 * coll, shown = sm(HIT, HIT + 0.15, t);
      for (i = 0; i < st.length; i++) {
        var s = st[i], dx = s[0] - CX, dy = s[1] - CY, r = Math.sqrt(dx * dx + dy * dy) || 1;
        var bend = 1 + 120 / (r * 0.3 + 60) * sm(0.2, 1.4, t), x = CX + dx * pull * bend * 0.92, y = CY + dy * pull * bend * 0.92;
        var a = s[4] * (0.6 + 0.4 * Math.sin(t * 3 + s[3])) * (1 - shown * 0.5);
        g.globalAlpha = cl(a);
        if (coll > 0.02 && coll < 1) { g.strokeStyle = "#cfe0ff"; g.lineWidth = Math.max(1, s[2] * 0.8); g.beginPath(); g.moveTo(x, y); g.lineTo(CX + (x - CX) * (1 + 0.3 * coll), CY + (y - CY) * (1 + 0.3 * coll)); g.stroke(); }
        else { g.fillStyle = i % 7 === 0 ? "#bcd4ff" : "#fff"; g.fillRect(x, y, s[2], s[2]); }
      }
      g.globalAlpha = 1;
      var holeR = (30 + 150 * sm(0.1, 1.5, t)) * (1 - coll), vis = 1 - sm(HIT - 0.05, HIT + 0.1, t);
      if (vis > 0.01) {
        g.save(); g.globalCompositeOperation = "lighter";
        var tilt = 0.2;
        g.save(); g.translate(CX, CY);
        for (var pass = 0; pass < 2; pass++) for (i = 0; i < disk.length; i++) {
          var d = disk[i], rr = (holeR * 1.25 + d[0] * 640) * (1 - 0.75 * coll), ang = d[1] + t * (0.9 + 2.4 / (0.3 + d[0] * 1.5)) * (1 + 1.5 * coll);
          var px = Math.cos(ang) * rr, py = Math.sin(ang) * rr * tilt, behind = Math.sin(ang) < 0;
          if ((pass === 0) !== behind) continue;
          if (behind) py = py - Math.abs(Math.sin(ang)) * rr * 0.45 * (1 - Math.abs(px) / (rr + 1)) - holeR * 0.15;
          else if (py < holeR * 0.9 && Math.abs(px) < holeR * 1.05) continue;
          var dop = 0.5 + 0.5 * Math.cos(ang + Math.PI), heat = 1 - d[0];
          g.fillStyle = dop > 0.55 ? "rgba(255," + Math.round(210 + 45 * heat) + "," + Math.round(160 + 90 * dop) + "," + (0.3 + 0.6 * heat).toFixed(2) + ")"
                                   : "rgba(255," + Math.round(110 + 80 * heat) + "," + Math.round(30 + 40 * heat) + "," + (0.25 + 0.55 * heat).toFixed(2) + ")";
          var sz = (2 + d[3] * 5) * (1 - 0.5 * coll) * (0.7 + dop * 0.6);
          g.globalAlpha = vis; g.fillRect(px, py, sz * 2.4, sz);
        }
        g.restore();
        dot(g, "gold", CX, CY, holeR * 3.2 + 80, 0.5 * vis);
        ring(g, CX, CY, holeR * 1.12, 7 + 6 * coll, "rgba(255,236,190,.95)", vis);
        ring(g, CX, CY, holeR * 1.3, 18, "rgba(255,140,40,.35)", vis);
        g.restore();
        g.globalAlpha = vis; g.fillStyle = "#000"; g.beginPath(); g.arc(CX, CY, holeR * 1.02, 0, TAU); g.fill(); g.globalAlpha = 1;
      }
      if (t >= HIT) {
        var u = t - HIT;
        g.save(); g.globalCompositeOperation = "lighter";
        dot(g, "gold", CX, CY, 900, 0.8 * Math.pow(1 - cl(u / 0.7), 1.5));
        ring(g, CX, CY, 30 + eo(u / 1.1) * 1400, 26 * (1 - cl(u / 1.1)) + 2, "rgba(255,190,90,.9)", 1 - cl(u / 1.1));
        ring(g, CX, CY, 10 + eo(u / 1.5) * 1100, 8 * (1 - cl(u / 1.5)) + 1, "rgba(255,70,30,.8)", 0.9 * (1 - cl(u / 1.5)));
        burst(g, bp, t, HIT, 1.4, "gold");
        for (i = 0; i < 240; i++) { var q = disk[i], r2 = 560 + q[0] * 520, an2 = q[1] + t * 0.6; dot(g, "gold", CX + Math.cos(an2) * r2, CY + Math.sin(an2) * r2 * 0.2 + 60, 4 + q[3] * 8, 0.3 * shown * (1 - q[0])); }
        g.restore();
        if (A.ok) {
          var sc = 1.25 - 0.25 * eob(u / 0.55);
          glowImg(g, "gold", 0.55 * shown, sc * 1.0); glowImg(g, "red", 0.3 * shown, sc * 1.03);
          for (var ex3 = 6; ex3 >= 1; ex3--) logo(g, A.dark, 0.75 * shown, sc, ex3 * 1.8, ex3 * 2.6);
          logo(g, A.gold, shown, sc);
          logo(g, A.red, 0.22 * shown * sm(HIT + 0.3, HIT + 0.9, t), sc);
          outline(g, A.outGold, 0.6 * shown);
          sheen(g, A.white, ((u - 0.6) % 1.8) / 0.7, 0.6 * shown, 130, "rgba(255,250,220,.95)");
        }
      }
      flash(g, hitFlash(t, HIT, 0.45) * 0.95, "#fff4dc");
    };
  });

  /* ======================= 3. liquid - Molten Chrome ======================= */
  NFI_META.liquid = { n: "Molten Chrome", d: "Liquid mercury ripples converge and harden into a gleaming beveled chrome NICKFLIX", len: 5.0, hit: 2.0 };
  theme("liquid", function (root, g) {
    var R = introRand(4263), HIT = 2.0, blobs = [], i, drops = [];
    for (i = 0; i < 26; i++) { var an = R() * TAU, dd = 700 + R() * 700; blobs.push([Math.cos(an) * dd, Math.sin(an) * dd * 0.6, 60 + R() * 150, R() * TAU, 0.6 + R() * 0.8, R()]); }
    for (i = 0; i < 70; i++) drops.push([R(), R(), 3 + R() * 9, R() * TAU]);
    var refl = null;
    ready(function () {   /* chrome with a horizon reflection band */
      refl = tint(A.img, A.img.naturalWidth, A.img.naturalHeight, vgrad([[0, "#fbfdff"], [0.2, "#c5ceda"], [0.4, "#6d7784"], [0.49, "#1d222a"], [0.515, "#0c0f14"], [0.53, "#ffffff"], [0.62, "#b9c3cf"], [0.8, "#5b6470"], [1, "#2a3038"]]));
    });
    return function (t) {
      g.globalCompositeOperation = "source-over"; bg(g, "#151a22", "#030406");
      var conv = eio(cl((t - 0.1) / (HIT - 0.25))), gone = sm(HIT - 0.1, HIT + 0.25, t);
      /* floor reflection haze */
      g.save(); g.globalCompositeOperation = "lighter";
      for (i = 0; i < blobs.length; i++) {
        var b = blobs[i], wob = 1 + 0.12 * Math.sin(t * 3 * b[4] + b[3]);
        var x = CX + b[0] * (1 - conv) + Math.sin(t * 1.7 + b[3]) * 40 * (1 - conv), y = CY + b[1] * (1 - conv) + Math.cos(t * 1.3 + b[3]) * 30 * (1 - conv);
        var r = b[2] * wob * (1 - 0.35 * conv) * (1 + 1.2 * sm(HIT - 0.3, HIT, t));
        if (gone < 1) {
          var ms = A._merc || (A._merc = (function () { var c = mkc(128, 128), q = c.getContext("2d"), l = q.createRadialGradient(44, 38, 4, 64, 64, 62);
            l.addColorStop(0, "#ffffff"); l.addColorStop(0.14, "#e6ecf3"); l.addColorStop(0.36, "#8e99a8"); l.addColorStop(0.5, "#3a424d"); l.addColorStop(0.56, "#c9d2dd"); l.addColorStop(0.8, "#6a7482"); l.addColorStop(0.95, "#1c2128"); l.addColorStop(1, "rgba(20,24,30,0)");
            q.fillStyle = l; q.fillRect(0, 0, 128, 128); return c; })());
          g.globalCompositeOperation = "source-over";
          g.globalAlpha = 0.97 * (1 - gone); g.drawImage(ms, x - r * 0.95, y - r * 0.8, r * 1.9, r * 1.6);
          g.globalAlpha = 1; g.globalCompositeOperation = "lighter";
        }
      }
      /* ripple rings spreading from the centre */
      for (var k = 0; k < 5; k++) { var ph = ((t * 0.55 + k / 5) % 1); ring(g, CX, CY, 60 + ph * 1000, 3 + 6 * (1 - ph), "rgba(200,215,235,.55)", (1 - ph) * 0.7 * (1 - sm(HIT, HIT + 0.6, t)) * sm(0.1, 0.5, t), 0.55); }
      g.restore();
      if (A.ok && t >= HIT - 0.05) {
        var v = sm(HIT - 0.05, HIT + 0.2, t), u = t - HIT, sc = 1.18 - 0.18 * eob(u / 0.5);
        /* chrome extrusion: dark stacked copies behind */
        for (var e = 7; e >= 1; e--) logo(g, A.dark, 0.9 * v, sc, e * 2.2 * sc, e * 3.2 * sc);
        logo(g, refl || A.chrome, v, sc);
        outline(g, A.outWhite, 0.35 * v);
        sheen(g, A.white, ((u - 0.7) % 1.5) / 0.55, 0.7 * v, 90);
        sheen(g, A.white, ((u - 0.9) % 2.3) / 0.8, 0.35 * v, 260, "rgba(190,220,255,.7)");
        /* droplets settling */
        g.save(); g.globalCompositeOperation = "lighter";
        for (i = 0; i < drops.length; i++) { var d = drops[i], yy = d[1] * H + ((u * 60 * (0.5 + d[0])) % 40); dot(g, "silver", d[0] * W, yy, d[2] * 2, 0.35 * v * (0.5 + 0.5 * Math.sin(t * 2 + d[3]))); }
        g.restore();
      }
      flash(g, hitFlash(t, HIT, 0.3) * 0.6, "#f4f8ff");
    };
  });

  /* ======================= 4. laser - Laser Etch ======================= */
  NFI_META.laser = { n: "Laser Etch", d: "Twin crimson and cyan lasers burn NICKFLIX onto brushed steel, showering sparks", len: 5.0, hit: 2.1 };
  theme("laser", function (root, g) {
    var R = introRand(4264), HIT = 2.1, lines = [], i, sparks = [], steel = mkc(W, H), sg = steel.getContext("2d");
    var lg = sg.createLinearGradient(0, 0, 0, H); lg.addColorStop(0, "#1c1f24"); lg.addColorStop(0.5, "#2a2e35"); lg.addColorStop(1, "#14161a"); sg.fillStyle = lg; sg.fillRect(0, 0, W, H);
    for (i = 0; i < 900; i++) { lines.push([R() * W, R() * H, 40 + R() * 420, R()]); }
    for (i = 0; i < lines.length; i++) { var L = lines[i]; sg.fillStyle = "rgba(" + (L[3] > 0.5 ? "255,255,255," : "0,0,0,") + (0.02 + L[3] * 0.06).toFixed(3) + ")"; sg.fillRect(L[0], L[1], L[2], 1 + (i % 3 === 0 ? 1 : 0)); }
    var vg = sg.createRadialGradient(CX, CY, 200, CX, CY, 1150); vg.addColorStop(0, "rgba(0,0,0,0)"); vg.addColorStop(1, "rgba(0,0,0,.7)"); sg.fillStyle = vg; sg.fillRect(0, 0, W, H);
    for (i = 0; i < 160; i++) sparks.push([R(), R() * TAU, 200 + R() * 900, 0.5 + R() * 0.9]);
    var TL = 0.35, TE = HIT - 0.05;  /* trace window */
    function beam(x, y, col, glowc, on) {
      if (!on) return;
      g.save(); g.globalCompositeOperation = "lighter";
      var l = g.createLinearGradient(x, 0, x, y); l.addColorStop(0, "rgba(255,255,255,0)"); l.addColorStop(1, col);
      g.strokeStyle = l; g.lineWidth = 10; g.globalAlpha = 0.35; g.beginPath(); g.moveTo(x + (x < CX ? -160 : 160), -10); g.lineTo(x, y); g.stroke();
      g.globalAlpha = 0.95; g.lineWidth = 3; g.strokeStyle = "#fff"; g.beginPath(); g.moveTo(x + (x < CX ? -160 : 160), -10); g.lineTo(x, y); g.stroke();
      dot(g, glowc, x, y, 70, 1); dot(g, "white", x, y, 16, 1);
      g.restore();
    }
    return function (t) {
      g.globalCompositeOperation = "source-over"; g.drawImage(steel, 0, 0);
      var p = cl((t - TL) / (TE - TL)), x1 = LX + p * LW, x2 = LX + LW - p * LW, tracing = t >= TL && t < TE + 0.05;
      if (A.ok && p > 0) {
        /* burned groove: dark offset + glowing edges revealed left/right toward the centre */
        var c = A._lz || (A._lz = mkc(LW, LH)), s = c.getContext("2d");
        s.globalCompositeOperation = "source-over"; s.clearRect(0, 0, LW, LH);
        var half = p * (LW / 2 + 6);
        s.save(); s.beginPath(); s.rect(0, 0, half, LH); s.rect(LW - half, 0, half, LH); s.clip();
        s.globalAlpha = 0.85; s.drawImage(A.dark, 0, 5, LW, LH); s.globalAlpha = 1;
        if (t < HIT + 0.6) { s.globalCompositeOperation = "lighter"; s.globalAlpha = 0.9 * (1 - sm(HIT + 0.1, HIT + 0.6, t)) + 0.1; s.drawImage(A.outHot || A.red, 0, 0, LW, LH); s.globalAlpha = 1; s.globalCompositeOperation = "source-over"; }
        s.restore();
        g.drawImage(c, LX, LY);
        if (t >= HIT) {
          var v = sm(HIT, HIT + 0.18, t);
          glowImg(g, "red", 0.75 * v, 1.0);
          logo(g, A.dark, 0.8 * v, 1, 0, 6);
          logo(g, A.red, v);
          sheen(g, A.white, ((t - HIT - 0.5) % 1.7) / 0.7, 0.5 * v, 120);
        } else if (p >= 1) { logo(g, A.red, 0.25); }
      }
      if (tracing && A.ok) {
        var yb = CY + Math.sin(p * Math.PI * 7) * 150;
        beam(x1, yb, "rgba(255,40,60,.9)", "red", p < 0.5 || true);
        beam(x2, CY - Math.sin(p * Math.PI * 7 + 1) * 150, "rgba(40,220,255,.9)", "cyan", true);
        g.save(); g.globalCompositeOperation = "lighter";
        for (i = 0; i < sparks.length; i++) {
          var sp = sparks[i], born = TL + sp[0] * (TE - TL), age = t - born; if (age < 0 || age > sp[3]) continue;
          var sx = sp[0] < 0.5 ? LX + (sp[0] * 2) * 0.5 * LW : LX + LW - ((sp[0] - 0.5) * 2) * 0.5 * LW;
          var vx = Math.cos(sp[1]) * sp[2] * (sp[0] < 0.5 ? -1 : 1) * 0.6, vy = -Math.abs(Math.sin(sp[1])) * sp[2];
          var f = 1 - age / sp[3];
          g.globalAlpha = f; g.strokeStyle = f > 0.5 ? "#fff1b0" : "#ff8a20"; g.lineWidth = 2.5;
          g.beginPath(); g.moveTo(sx + vx * age, CY + vy * age + 900 * age * age); g.lineTo(sx + vx * (age + 0.03), CY + vy * (age + 0.03) + 900 * (age + 0.03) * (age + 0.03)); g.stroke();
        }
        g.restore();
      }
      flash(g, hitFlash(t, HIT, 0.35) * 0.7, "#fff1e0");
    };
  });

  /* ======================= 5. aurora - Northern Lights ======================= */
  NFI_META.aurora = { n: "Northern Lights", d: "Emerald, violet and crimson aurora curtains shimmer over a starry sky while crystalline light forms NICKFLIX", len: 5.2, hit: 2.1 };
  theme("aurora", function (root, g) {
    var R = introRand(4265), HIT = 2.1, st = stars(R, 240), cur = [], i, shards = [], sky = mkc(W, H), kg = sky.getContext("2d");
    var sl = kg.createLinearGradient(0, 0, 0, H); sl.addColorStop(0, "#02030c"); sl.addColorStop(0.6, "#06122a"); sl.addColorStop(1, "#020610"); kg.fillStyle = sl; kg.fillRect(0, 0, W, H);
    var cols = [[60, 255, 160], [70, 230, 255], [170, 90, 255], [255, 60, 110], [60, 255, 160]];
    for (i = 0; i < 5; i++) cur.push({ c: cols[i], y: 250 + i * 70, amp: 60 + R() * 90, f1: 0.0025 + R() * 0.003, f2: 0.006 + R() * 0.006, ph: R() * TAU, sp: 0.25 + R() * 0.4, h: 300 + R() * 260, w: 0.35 + R() * 0.3 });
    for (i = 0; i < 90; i++) shards.push([R(), R(), R() * TAU, 8 + R() * 26, R()]);
    var mtn = []; for (i = 0; i <= 48; i++) mtn.push(880 - Math.abs(Math.sin(i * 0.7)) * 90 - R() * 60);
    return function (t) {
      g.globalCompositeOperation = "source-over"; g.drawImage(sky, 0, 0);
      var shown = sm(HIT, HIT + 0.2, t);
      drawStars(g, st, t, 0.9);
      g.save(); g.globalCompositeOperation = "lighter";
      var fadeIn = sm(0, 0.8, t);
      for (var c = 0; c < cur.length; c++) {
        var C = cur[c], step = 24;
        for (var x = -step; x < W + step; x += step) {
          var yb = C.y + Math.sin(x * C.f1 + t * C.sp + C.ph) * C.amp + Math.sin(x * C.f2 - t * C.sp * 1.7 + C.ph * 2) * C.amp * 0.35;
          var inten = 0.5 + 0.5 * Math.sin(x * 0.004 + t * 0.8 + c * 1.3);
          var hh = C.h * (0.7 + 0.3 * Math.sin(x * 0.003 - t * 0.5 + c));
          var l = g.createLinearGradient(0, yb - hh, 0, yb + 60);
          var cc = C.c;
          l.addColorStop(0, "rgba(" + cc[0] + "," + cc[1] + "," + cc[2] + ",0)");
          l.addColorStop(0.75, "rgba(" + cc[0] + "," + cc[1] + "," + cc[2] + "," + (0.16 * inten * C.w * fadeIn * (1 - 0.45 * shown)).toFixed(3) + ")");
          l.addColorStop(0.93, "rgba(" + cc[0] + "," + cc[1] + "," + cc[2] + "," + (0.42 * inten * fadeIn * (1 - 0.45 * shown)).toFixed(3) + ")");
          l.addColorStop(1, "rgba(" + cc[0] + "," + cc[1] + "," + cc[2] + ",0)");
          g.fillStyle = l; g.fillRect(x, yb - hh, step + 1, hh + 60);
        }
      }
      g.restore();
      /* mountains + snow line */
      g.fillStyle = "#020307"; g.beginPath(); g.moveTo(0, H); for (i = 0; i < mtn.length; i++) g.lineTo(i * W / 48, mtn[i]); g.lineTo(W, H); g.closePath(); g.fill();
      if (A.ok) {
        /* crystals converge onto the logo before the hit */
        g.save(); g.globalCompositeOperation = "lighter";
        for (i = 0; i < shards.length; i++) {
          var S = shards[i], t0 = 0.6 + S[4] * 0.9, p = cl((t - t0) / (HIT - t0)); if (p <= 0) continue;
          var tx = LX + S[0] * LW, ty = LY + S[1] * LH, sx = S[0] * W, sy = -80 - S[1] * 200, e = eo(p);
          var x = sx + (tx - sx) * e, y = sy + (ty - sy) * e, a = p < 1 ? 0.8 : Math.max(0, 1 - (t - HIT) / 0.5);
          if (a <= 0) continue;
          g.save(); g.translate(x, y); g.rotate(S[2] + t * 2); g.globalAlpha = a; g.fillStyle = i % 3 ? "rgba(200,245,255,.9)" : "rgba(255,255,255,.95)";
          g.beginPath(); g.moveTo(0, -S[3]); g.lineTo(S[3] * 0.45, 0); g.lineTo(0, S[3]); g.lineTo(-S[3] * 0.45, 0); g.closePath(); g.fill(); g.restore();
        }
        g.restore();
        if (t >= HIT) {
          var u = t - HIT, sc = 1.1 - 0.1 * eob(u / 0.5);
          glowImg(g, "green", 0.55 * shown, sc * 1.03); glowImg(g, "cyan", 0.5 * shown, sc);
          logo(g, A.ice, shown, sc);
          outline(g, A.outWhite, shown * 0.7);
          sheen(g, A.white, ((u - 0.4) % 1.7) / 0.7, 0.7 * shown, 110);
          /* sparkle glints on the letters */
          g.save(); g.globalCompositeOperation = "lighter";
          var fl = Math.floor(t * 8);
          for (i = 0; i < 14; i++) { var q = hs(fl * 17 + i), q2 = hs(fl * 29 + i * 3), gx = LX + q * LW, gy = LY + q2 * LH, ga = Math.max(0, Math.sin(((t * 8) % 1) * Math.PI)) * shown;
            if (!A.mask) continue; var mxp = Math.floor((gx - LX) / LW * A.MW), myp = Math.floor((gy - LY) / LH * A.MH); if (A.mask[(myp * A.MW + mxp) * 4 + 3] < 140) continue;
            var rr = 26 * ga; g.globalAlpha = ga; g.strokeStyle = "#fff"; g.lineWidth = 2.5; g.beginPath(); g.moveTo(gx - rr, gy); g.lineTo(gx + rr, gy); g.moveTo(gx, gy - rr); g.lineTo(gx, gy + rr); g.stroke(); dot(g, "white", gx, gy, rr * 0.7, ga); }
          g.restore();
        }
      }
      flash(g, hitFlash(t, HIT, 0.35) * 0.55, "#e8fff6");
    };
  });

  /* ======================= 6. shatter - Glass Shatter ======================= */
  NFI_META.shatter = { n: "Glass Shatter", d: "An obsidian pane cracks with spiderweb fractures, then explodes into tumbling shards revealing NICKFLIX", len: 5.0, hit: 1.9 };
  theme("shatter", function (root, g) {
    var R = introRand(4266), HIT = 1.9, TA = HIT - 0.42, i, j;
    var IX = CX + 40, IY = CY - 30;                       /* impact point */
    var NA = 22, NR = 7, nodes = [], angs = [], rads = [0];
    for (i = 0; i < NA; i++) angs.push(i / NA * TAU + (R() - 0.5) * 0.18);
    var rr = 0; for (j = 0; j < NR; j++) { rr += 40 + j * 38 + R() * 30; rads.push(rr); }
    for (j = 0; j <= NR; j++) { nodes.push([]); for (i = 0; i < NA; i++) { var q = rads[j] * (j ? 0.9 + R() * 0.2 : 1); nodes[j].push([IX + Math.cos(angs[i]) * q, IY + Math.sin(angs[i]) * q * 0.92]); } }
    /* shards between rings */
    var shards = [];
    for (j = 0; j < NR; j++) for (i = 0; i < NA; i++) {
      var i2 = (i + 1) % NA, poly = j === 0 ? [nodes[0][0], nodes[1][i], nodes[1][i2]] : [nodes[j][i], nodes[j + 1][i], nodes[j + 1][i2], nodes[j][i2]];
      var cx = 0, cy = 0; poly.forEach(function (p) { cx += p[0]; cy += p[1]; }); cx /= poly.length; cy /= poly.length;
      var dx = cx - IX, dy = cy - IY, d = Math.sqrt(dx * dx + dy * dy) || 1, sp = 1500 + R() * 1400 + 90000 / (d + 120);
      shards.push({ p: poly, cx: cx, cy: cy, vx: dx / d * sp + (R() - 0.5) * 200, vy: dy / d * sp * 0.8 - 250 - R() * 350, rz: (R() - 0.5) * 7, rx: (R() - 0.5) * 9, ry: (R() - 0.5) * 9, dl: d / 5000 + R() * 0.03, tone: R() });
    }
    /* outer pieces: big slabs covering the rest of the screen, split along the outer ring's rays */
    var outer = nodes[NR];
    function edgeHit(p) {  /* extend ray from impact through p to screen edge (with margin) */
      var dx = p[0] - IX, dy = p[1] - IY, best = 1e9;
      [[-200, "x"], [W + 200, "x"], [-200, "y"], [H + 200, "y"]].forEach(function (e) { var tt = e[1] === "x" ? (e[0] - IX) / (dx || 1e-6) : (e[0] - IY) / (dy || 1e-6); if (tt > 0 && tt < best) best = tt; });
      return [IX + dx * best, IY + dy * best];
    }
    for (i = 0; i < NA; i++) {
      var i3 = (i + 1) % NA, a1 = outer[i], a2 = outer[i3], e1 = edgeHit(a1), e2 = edgeHit(a2);
      var poly2 = [a1, e1, e2, a2], cx2 = 0, cy2 = 0; poly2.forEach(function (p) { cx2 += p[0]; cy2 += p[1]; }); cx2 /= 4; cy2 /= 4;
      var ddx = cx2 - IX, ddy = cy2 - IY, dd = Math.sqrt(ddx * ddx + ddy * ddy) || 1;
      shards.push({ p: poly2, cx: cx2, cy: cy2, vx: ddx / dd * (1100 + R() * 800), vy: ddy / dd * (800 + R() * 700) - 150, rz: (R() - 0.5) * 3, rx: (R() - 0.5) * 4, ry: (R() - 0.5) * 4, dl: 0.05 + R() * 0.05, tone: R() });
    }
    var pane = mkc(W, H), pg2 = pane.getContext("2d");
    var pgr = pg2.createLinearGradient(0, 0, W, H); pgr.addColorStop(0, "#1a1c26"); pgr.addColorStop(0.45, "#0b0c12"); pgr.addColorStop(0.55, "#151722"); pgr.addColorStop(1, "#06060a"); pg2.fillStyle = pgr; pg2.fillRect(-300, -300, W + 600, H + 600);
    pg2.fillStyle = "rgba(120,140,190,.06)"; pg2.beginPath(); pg2.moveTo(0, H); pg2.lineTo(W * 0.55, 0); pg2.lineTo(W * 0.75, 0); pg2.lineTo(W * 0.2, H); pg2.closePath(); pg2.fill();
    var glints = []; for (i = 0; i < 60; i++) glints.push([R(), R(), R()]);
    function polyPath(g2, P) { g2.beginPath(); g2.moveTo(P[0][0], P[0][1]); for (var k = 1; k < P.length; k++) g2.lineTo(P[k][0], P[k][1]); g2.closePath(); }
    return function (t) {
      g.globalCompositeOperation = "source-over"; bg(g, "#12060a", "#020203");
      var u = t - HIT, behind = t >= HIT - 0.02;
      if (behind && A.ok) {
        var v = sm(HIT, HIT + 0.1, t), sc = 1.0 + 0.06 * (1 - eo(u / 1.2));
        glowImg(g, "red", 0.9 * v, 1.05);
        g.save(); g.globalCompositeOperation = "lighter";
        for (i = 0; i < 18; i++) { var ra = i / 18 * TAU + 0.1, rl = 500 + eo(u / 0.8) * 900, al = 0.25 * (1 - cl(u / 1.6)) * v; if (al <= 0) continue;
          g.globalAlpha = al; g.fillStyle = i % 2 ? "#ff5a1a" : "#ffb040"; g.beginPath(); g.moveTo(CX, CY); g.lineTo(CX + Math.cos(ra - 0.05) * rl, CY + Math.sin(ra - 0.05) * rl); g.lineTo(CX + Math.cos(ra + 0.05) * rl, CY + Math.sin(ra + 0.05) * rl); g.closePath(); g.fill(); }
        g.restore();
        logo(g, A.red, v, sc);
        sheen(g, A.white, ((u - 0.5) % 1.7) / 0.7, 0.55 * v, 120);
      }
      if (t < HIT) {
        /* intact pane with a slow reflection sweep, impact dot at TA */
        g.drawImage(pane, 0, 0);
        var sw = ((t * 0.5) % 1); g.save(); g.globalAlpha = 0.08; g.fillStyle = "#bcd0ff"; g.beginPath(); g.moveTo(sw * W * 1.6 - 400, 0); g.lineTo(sw * W * 1.6 - 200, 0); g.lineTo(sw * W * 1.6 - 600, H); g.lineTo(sw * W * 1.6 - 800, H); g.closePath(); g.fill(); g.restore();
        if (t >= TA - 0.1) dot(g, "white", IX, IY, 30 + 40 * sm(TA - 0.1, TA, t), 0.8);
        var cp = cl((t - TA) / (HIT - TA));
        if (cp > 0) {
          var shake = (1 - cp) * 0 + 6 * Math.sin(t * 90) * (1 - cp) * sm(TA, TA + 0.05, t);
          g.save(); g.translate(shake, -shake * 0.6);
          g.lineCap = "round";
          /* radial cracks shoot out first, ring cracks follow */
          for (i = 0; i < NA; i++) {
            var f = cl(cp * 1.6), last = nodes[0][0];
            g.strokeStyle = "rgba(225,235,255,.9)"; g.lineWidth = 2.2; g.beginPath(); g.moveTo(IX, IY);
            for (j = 1; j <= NR; j++) { var fj = j / NR; if (fj > f) { var pf = (f - (j - 1) / NR) * NR; if (pf > 0) g.lineTo(last[0] + (nodes[j][i][0] - last[0]) * pf, last[1] + (nodes[j][i][1] - last[1]) * pf); break; } g.lineTo(nodes[j][i][0], nodes[j][i][1]); last = nodes[j][i]; }
            var ext = edgeHit(nodes[NR][i]); if (f >= 1) { var ef = cl((cp - 0.6) / 0.4); g.lineTo(nodes[NR][i][0] + (ext[0] - nodes[NR][i][0]) * ef, nodes[NR][i][1] + (ext[1] - nodes[NR][i][1]) * ef); }
            g.stroke();
          }
          for (j = 1; j <= NR; j++) {
            var rf = cl((cp - 0.12 - j * 0.06) / 0.25); if (rf <= 0) continue;
            g.strokeStyle = "rgba(210,225,255,.75)"; g.lineWidth = 1.6; g.beginPath();
            var cnt = Math.ceil(NA * rf); for (i = 0; i <= cnt; i++) { var P = nodes[j][i % NA]; if (i === 0) g.moveTo(P[0], P[1]); else g.lineTo(P[0], P[1]); } g.stroke();
          }
          g.restore();
          flash(g, hitFlash(t, TA, 0.18) * 0.35, "#dfe8ff");
        }
      } else {
        /* shards fly: painter order far -> near by tone */
        for (i = 0; i < shards.length; i++) {
          var S = shards[i], tt = u - S.dl; if (tt < 0) tt = 0;
          var x = S.cx + S.vx * tt, y = S.cy + S.vy * tt + 1100 * tt * tt, life = 1 - cl((tt - 0.55) / 0.6);
          if (life <= 0 || x < -1500 || x > W + 1500 || y > H + 1500) continue;
          var cz = Math.cos(S.ry * tt), cxr = Math.cos(S.rx * tt), scl = 1 + tt * 0.35;
          g.save(); g.translate(x, y); g.rotate(S.rz * tt); g.transform(Math.max(0.06, Math.abs(cz)) * (cz < 0 ? -1 : 1) * scl, 0.12 * Math.sin(S.rx * tt), 0.1 * Math.sin(S.ry * tt), Math.max(0.06, Math.abs(cxr)) * scl, 0, 0); g.translate(-S.cx, -S.cy);
          polyPath(g, S.p); g.save(); g.clip(); g.globalAlpha = life; g.drawImage(pane, 0, 0);
          var gl = 0.5 + 0.5 * Math.sin(S.rx * tt * 2 + S.tone * 6); g.globalAlpha = life * (cz < 0 ? 0.35 : 0.08 + 0.3 * gl); g.fillStyle = cz < 0 ? "#ff7a3a" : "#cfe0ff"; g.fillRect(-400, -400, W + 800, H + 800);
          g.restore();
          polyPath(g, S.p); g.globalAlpha = life * 0.85; g.strokeStyle = gl > 0.6 ? "#ffffff" : "#9fb4e0"; g.lineWidth = 2; g.stroke();
          g.restore();
        }
        g.globalAlpha = 1;
        g.save(); g.globalCompositeOperation = "lighter";
        for (i = 0; i < glints.length; i++) { var G = glints[i], gt = u - G[2] * 0.2; if (gt < 0) continue; var ga = G[0] * TAU, gd = (300 + G[1] * 1500) * eo(gt / 1.2); dot(g, "white", IX + Math.cos(ga) * gd, IY + Math.sin(ga) * gd * 0.7 + 500 * gt * gt, 5 + G[2] * 8, 0.8 * (1 - cl(gt / 1.3))); }
        g.restore();
      }
      flash(g, hitFlash(t, HIT, 0.3) * 0.75, "#fff3ea");
    };
  });

  /* ======================= 7. cyber - Cyberpunk HUD ======================= */
  NFI_META.cyber = { n: "Cyberpunk HUD", d: "Holographic targeting reticles, radar sweeps and telemetry lock on and materialize NICKFLIX in magenta and cyan", len: 5.0, hit: 2.0 };
  theme("cyber", function (root, g) {
    var R = introRand(4267), HIT = 2.0, i, tele = [];
    var hex = "0123456789ABCDEF";
    for (i = 0; i < 26; i++) { var s = ""; for (var k = 0; k < 8; k++) s += hex[Math.floor(R() * 16)]; tele.push(s); }
    var parts = []; for (i = 0; i < 120; i++) parts.push([R(), R(), R() * TAU, 2 + R() * 4]);
    var MONO = "bold 22px 'Courier New', monospace";
    function bracket(x, y, sx, sy, L, col, a) { g.globalAlpha = a; g.strokeStyle = col; g.lineWidth = 5; g.beginPath(); g.moveTo(x + sx * L, y); g.lineTo(x, y); g.lineTo(x, y + sy * L); g.stroke(); g.globalAlpha = 1; }
    return function (t) {
      g.globalCompositeOperation = "source-over"; bg(g, "#0b0418", "#02010a");
      var shown = sm(HIT, HIT + 0.15, t), lock = sm(0.2, HIT - 0.15, t);
      /* perspective grid floor */
      g.save(); g.strokeStyle = "rgba(255,40,200,.28)"; g.lineWidth = 1.5; var hz = 800;
      for (i = 0; i <= 12; i++) { var yy = hz + Math.pow(i / 12, 1.8) * (H - hz + 20); g.beginPath(); g.moveTo(0, yy); g.lineTo(W, yy); g.stroke(); }
      var off = (t * 0.25) % 1; for (i = -14; i <= 14; i++) { g.beginPath(); g.moveTo(CX + i * 70, hz); g.lineTo(CX + i * 330, H + 10); g.stroke(); }
      g.restore();
      g.save(); g.globalCompositeOperation = "lighter";
      /* radar rings + sweep */
      var rr0 = 420 - 250 * lock;
      ring(g, CX, CY, rr0, 2, "rgba(0,230,255,.7)", 0.8 * sm(0, 0.4, t));
      ring(g, CX, CY, rr0 * 0.72, 2, "rgba(255,50,210,.55)", 0.8 * sm(0, 0.4, t));
      for (i = 0; i < 72; i++) { var a0 = i / 72 * TAU, l1 = i % 6 === 0 ? 26 : 12; g.globalAlpha = 0.7; g.strokeStyle = "#00e6ff"; g.lineWidth = 2; g.beginPath(); g.moveTo(CX + Math.cos(a0 + t * 0.2) * rr0, CY + Math.sin(a0 + t * 0.2) * rr0); g.lineTo(CX + Math.cos(a0 + t * 0.2) * (rr0 + l1), CY + Math.sin(a0 + t * 0.2) * (rr0 + l1)); g.stroke(); }
      g.globalAlpha = 1;
      if (t < HIT + 0.3) {
        var sa = t * 3.2; for (i = 0; i < 26; i++) { var aa = sa - i * 0.035; g.globalAlpha = 0.22 * (1 - i / 26) * (1 - sm(HIT, HIT + 0.3, t)); g.fillStyle = "#00e6ff"; g.beginPath(); g.moveTo(CX, CY); g.arc(CX, CY, rr0, aa - 0.04, aa); g.closePath(); g.fill(); } g.globalAlpha = 1;
      }
      /* targeting brackets close in */
      var bx = 760 - 420 * eo(lock), by = 420 - 230 * eo(lock), L = 70;
      bracket(CX - bx, CY - by, 1, 1, L, "#ff3ad6", 0.95); bracket(CX + bx, CY - by, -1, 1, L, "#ff3ad6", 0.95);
      bracket(CX - bx, CY + by, 1, -1, L, "#ff3ad6", 0.95); bracket(CX + bx, CY + by, -1, -1, L, "#ff3ad6", 0.95);
      /* crosshair ticks */
      g.strokeStyle = "rgba(0,230,255,.8)"; g.lineWidth = 2; g.globalAlpha = 0.8 * (1 - shown);
      g.beginPath(); g.moveTo(CX - bx - 40, CY); g.lineTo(CX - bx + 60, CY); g.moveTo(CX + bx + 40, CY); g.lineTo(CX + bx - 60, CY); g.moveTo(CX, CY - by - 40); g.lineTo(CX, CY - by + 60); g.moveTo(CX, CY + by + 40); g.lineTo(CX, CY + by - 60); g.stroke(); g.globalAlpha = 1;
      /* telemetry columns */
      g.font = MONO; g.textBaseline = "top";
      var fl = Math.floor(t * 10);
      for (i = 0; i < 13; i++) {
        var on = t > 0.15 + i * 0.06; if (!on) continue;
        g.globalAlpha = 0.75 * (1 - 0.4 * shown); g.fillStyle = i % 3 ? "#00e6ff" : "#ff3ad6";
        g.fillText(tele[(i + fl) % tele.length], 60, 120 + i * 62); g.fillText(tele[(i * 3 + fl + 5) % tele.length], W - 170, 120 + i * 62);
      }
      g.globalAlpha = 1;
      for (i = 0; i < parts.length; i++) { var p = parts[i]; dot(g, i % 2 ? "cyan" : "mag", p[0] * W, (p[1] * H + t * 30 * (i % 3 + 1)) % H, p[3] * 2, 0.35 * (0.5 + 0.5 * Math.sin(t * 3 + p[2]))); }
      g.restore();
      if (A.ok && t >= HIT - 0.35) {
        var mat = sm(HIT - 0.35, HIT, t);
        if (t < HIT) {   /* wireframe scan builds the logo top-down */
          var c = A._cy || (A._cy = mkc(LW, LH)), s = c.getContext("2d"); s.globalCompositeOperation = "source-over"; s.clearRect(0, 0, LW, LH);
          s.drawImage(A.outCyan || A.cyan, 0, 0, LW, LH); s.globalCompositeOperation = "destination-in"; s.fillStyle = "#000"; s.fillRect(0, 0, LW, LH * mat); s.globalCompositeOperation = "source-over";
          g.drawImage(c, LX, LY);
          g.save(); g.globalCompositeOperation = "lighter"; g.globalAlpha = 0.8; g.fillStyle = "#ff3ad6"; g.fillRect(LX - 40, LY + LH * mat - 2, LW + 80, 4); dot(g, "mag", CX, LY + LH * mat, 120, 0.5); g.restore();
        } else {
          var u = t - HIT, sc = 1.08 - 0.08 * eob(u / 0.4);
          glowImg(g, "mag", 0.75 * shown, sc * 1.02);
          /* chromatic split settling */
          var split = 26 * (1 - eo(u / 0.35));
          g.save(); g.globalCompositeOperation = "lighter";
          logo(g, A.cyanglow, 0.75 * shown, sc, -split, 0); logo(g, A.mag, 0.6 * shown, sc, split, 0);
          g.restore();
          logo(g, A.mag, 0.9 * shown, sc);
          logo(g, A.white, 0.25 * shown, sc);
          /* hologram scanlines over the logo */
          var c2 = A._cy2 || (A._cy2 = mkc(LW, LH)), s2 = c2.getContext("2d"); s2.globalCompositeOperation = "source-over"; s2.clearRect(0, 0, LW, LH); s2.drawImage(A.white, 0, 0, LW, LH);
          s2.globalCompositeOperation = "destination-in"; s2.fillStyle = "#000"; var so = (t * 60) % 8; for (var y = -8 + so; y < LH; y += 8) s2.fillRect(0, y, LW, 3);
          g.globalAlpha = 0.28 * shown; g.drawImage(c2, LX, LY); g.globalAlpha = 1;
          outline(g, A.outCyan, shown * 0.8);
          sheen(g, A.white, ((u - 0.4) % 1.6) / 0.6, 0.5 * shown, 100, "rgba(160,255,255,.9)");
          g.font = "bold 26px 'Courier New', monospace"; g.fillStyle = "#00e6ff"; g.globalAlpha = 0.9 * shown; g.fillText("TARGET LOCKED  //  NICKFLIX ONLINE", CX - 230, LY + LH + 70); g.globalAlpha = 1;
        }
      }
      flash(g, hitFlash(t, HIT, 0.3) * 0.6, "#ffe6fb");
    };
  });

  /* ======================= 8. vortex - Fire Vortex ======================= */
  NFI_META.vortex = { n: "Fire Vortex", d: "A spiralling tornado of flames and rising cinders twists tight and erupts into fiery NICKFLIX", len: 5.1, hit: 2.1 };
  theme("vortex", function (root, g) {
    var R = introRand(4268), HIT = 2.1, P = [], i, E = [];
    for (i = 0; i < 340; i++) P.push([R(), R() * TAU, R(), 0.6 + R() * 0.9, R()]);   /* height, angle, radius jitter, speed, size */
    for (i = 0; i < 120; i++) E.push([R() * W, R(), 40 + R() * 160, 2 + R() * 5, R() * TAU]);
    var bp = mkBurst(R, 170, 500, 1700);
    return function (t) {
      g.globalCompositeOperation = "source-over"; bg(g, "#1a0703", "#030101");
      var shown = sm(HIT, HIT + 0.15, t), tight = sm(1.2, HIT, t), fade = 1 - sm(HIT, HIT + 0.35, t);
      g.save(); g.globalCompositeOperation = "lighter";
      /* ground glow */
      dot(g, "fire", CX, 1010, 700, 0.45 * sm(0, 0.6, t) * (1 - 0.5 * shown));
      var spin = t * 2.6;
      for (i = 0; i < P.length; i++) {
        var p = P[i], h = (p[0] + t * 0.22 * p[3]) % 1;          /* 0 bottom .. 1 top */
        var y = 1060 - h * 1000;
        var rad = (120 + 520 * Math.pow(h, 1.3)) * (p[2] * 0.5 + 0.6) * (1 - 0.82 * tight) + 20;
        var an = p[1] + spin * p[3] + h * 5.5;
        var x = CX + Math.cos(an) * rad, yy = y + Math.sin(an) * rad * 0.16, depth = 0.55 + 0.45 * Math.sin(an);
        var sz = (26 + p[4] * 60) * (0.6 + h * 0.6) * (1 - 0.4 * tight);
        dot(g, p[4] > 0.8 ? "gold" : "fire", x, yy, sz, fade * sm(0, 0.5, t) * (0.25 + 0.5 * depth) * (1 - h * 0.3));
      }
      /* rising cinders */
      for (i = 0; i < E.length; i++) { var e = E[i], ey = H - ((e[1] * H + t * e[2]) % (H + 40)), ex = e[0] + Math.sin(t * 1.5 + e[4]) * 30; dot(g, "gold", ex, ey, e[3] * 2.2, 0.7 * (0.5 + 0.5 * Math.sin(t * 6 + e[4]))); }
      if (t >= HIT) {
        var u = t - HIT;
        dot(g, "fire", CX, CY, 1000, 0.7 * Math.pow(1 - cl(u / 0.8), 1.5));
        ring(g, CX, CY, 40 + eo(u / 1.0) * 1300, 30 * (1 - cl(u / 1.0)) + 2, "rgba(255,150,40,.85)", 1 - cl(u / 1.0), 0.7);
        burst(g, bp, t, HIT, 1.3, "fire", 200);
      }
      g.restore();
      if (A.ok && t >= HIT) {
        var u2 = t - HIT, sc = 1.2 - 0.2 * eob(u2 / 0.5);
        glowImg(g, "red", 0.95 * shown, sc * 1.03);
        /* flames licking above the letters */
        g.save(); g.globalCompositeOperation = "lighter";
        for (i = 0; i < 70; i++) { var fx = LX + hs(i * 3.1) * LW, ph = (t * (0.8 + hs(i) * 0.8) + hs(i * 7)) % 1, fy = LY + 60 - ph * 190, fw = (30 + hs(i * 5) * 40) * (1 - ph);
          var mxp = Math.floor((fx - LX) / LW * A.MW); if (A.mask && A.mask[(Math.floor(A.MH * 0.25) * A.MW + mxp) * 4 + 3] < 100 && A.mask[(Math.floor(A.MH * 0.6) * A.MW + mxp) * 4 + 3] < 100) continue;
          dot(g, "fire", fx + Math.sin(t * 4 + i) * 12, fy, fw, shown * (1 - ph) * 0.55); }
        g.restore();
        logo(g, A.fire, shown, sc);
        outline(g, A.outGold, shown * (0.45 + 0.25 * Math.sin(t * 11)));
        sheen(g, A.white, ((u2 - 0.5) % 1.6) / 0.6, 0.45 * shown, 110, "rgba(255,240,190,.9)");
      }
      flash(g, hitFlash(t, HIT, 0.4) * 0.85, "#fff0d0");
    };
  });

  /* ======================= 9. prism - Prism Split ======================= */
  NFI_META.prism = { n: "Prism Split", d: "A white cinema beam hits a rotating glass prism and splits into a rainbow fan that converges into NICKFLIX", len: 5.0, hit: 2.0 };
  theme("prism", function (root, g) {
    var R = introRand(4269), HIT = 2.0, dust = [], i;
    for (i = 0; i < 120; i++) dust.push([R(), R(), 1 + R() * 3, R() * TAU]);
    var PX = 700, PY = CY, PS = 190;
    var RB = [[255, 40, 60], [255, 140, 30], [255, 230, 50], [60, 230, 90], [40, 170, 255], [90, 70, 255], [190, 60, 255]];
    function tri(cx, cy, s, rot) { var p = []; for (var k = 0; k < 3; k++) { var a = rot - Math.PI / 2 + k / 3 * TAU; p.push([cx + Math.cos(a) * s, cy + Math.sin(a) * s]); } return p; }
    return function (t) {
      g.globalCompositeOperation = "source-over"; bg(g, "#07070c", "#000000");
      var shown = sm(HIT, HIT + 0.18, t), beamIn = sm(0.05, 0.7, t), split = sm(0.8, 1.4, t) * (1 - sm(HIT - 0.3, HIT + 0.1, t));
      var rot = -0.15 + 0.35 * Math.sin(t * 0.9), T = tri(PX, PY, PS, rot);
      g.save(); g.globalCompositeOperation = "lighter";
      /* incoming white beam */
      var bl = g.createLinearGradient(0, 0, PX, 0); bl.addColorStop(0, "rgba(255,255,255,.0)"); bl.addColorStop(0.4, "rgba(255,255,255,.55)"); bl.addColorStop(1, "rgba(255,255,255,.95)");
      g.globalAlpha = beamIn * (1 - 0.7 * shown); g.fillStyle = bl; var bh = 9;
      g.beginPath(); g.moveTo(0, PY - 70 - bh * 2); g.lineTo(PX - 40, PY - bh); g.lineTo(PX - 40, PY + bh); g.lineTo(0, PY - 70 + bh * 2); g.closePath(); g.fill();
      g.globalAlpha = beamIn * 0.25 * (1 - 0.7 * shown); g.fillStyle = "#cfe0ff"; g.beginPath(); g.moveTo(0, PY - 110); g.lineTo(PX - 40, PY - 30); g.lineTo(PX - 40, PY + 30); g.lineTo(0, PY - 30); g.closePath(); g.fill();
      g.globalAlpha = 1;
      dot(g, "white", PX - 60, PY - 10, 90, 0.8 * beamIn * (1 - 0.6 * shown));
      /* rainbow fan -> converges onto the logo */
      var fanA = 0.62 * split + 0.0;
      for (i = 0; i < RB.length; i++) {
        var c = RB[i], f = (i - 3) / 3, a1 = f * fanA, a2 = (f + 0.34 / 3 * 3) * fanA * 0 + a1 + 0.0;
        var spread = (i - 3) * (90 * split) ;
        var ex = W + 100, ey1 = CY + spread * 2.2 - 60 * split, ey2 = CY + spread * 2.2 + 60 * split + 80 * split;
        var conv = sm(HIT - 0.45, HIT, t);
        var tx1 = LX - 20, ty1 = LY - 10 + (i / 6) * LH * 0.2, tx2 = LX + LW + 20;
        var x3 = ex + (CX + 200 - ex) * conv, ya = ey1 + (CY - 150 - ey1) * conv, yb = ey2 + (CY + 170 - ey2) * conv;
        var al = split * 0.55 * (1 - shown) + (t > HIT - 0.45 && t < HIT + 0.05 ? conv * 0.5 : 0);
        if (al <= 0.01 || split <= 0.01) continue;
        var grd = g.createLinearGradient(PX, PY, x3, CY); grd.addColorStop(0, "rgba(" + c[0] + "," + c[1] + "," + c[2] + ",.95)"); grd.addColorStop(1, "rgba(" + c[0] + "," + c[1] + "," + c[2] + ",.25)");
        g.globalAlpha = al; g.fillStyle = grd; g.beginPath(); g.moveTo(PX + 60, PY); g.lineTo(x3, ya); g.lineTo(x3, yb); g.closePath(); g.fill();
      }
      g.globalAlpha = 1;
      for (i = 0; i < dust.length; i++) { var d = dust[i]; dot(g, "white", d[0] * W + Math.sin(t * 0.4 + d[3]) * 20, d[1] * H, d[2] * 1.6, 0.35 * (0.5 + 0.5 * Math.sin(t * 2 + d[3]))); }
      g.restore();
      /* glass prism */
      var pa = beamIn * (1 - sm(HIT + 0.2, HIT + 0.8, t));
      if (pa > 0.01) {
        g.save(); g.globalAlpha = pa;
        g.beginPath(); g.moveTo(T[0][0], T[0][1]); g.lineTo(T[1][0], T[1][1]); g.lineTo(T[2][0], T[2][1]); g.closePath();
        var pg3 = g.createLinearGradient(PX - PS, PY - PS, PX + PS, PY + PS); pg3.addColorStop(0, "rgba(220,235,255,.38)"); pg3.addColorStop(0.5, "rgba(120,140,190,.12)"); pg3.addColorStop(1, "rgba(255,255,255,.3)");
        g.fillStyle = pg3; g.fill(); g.lineWidth = 4; g.strokeStyle = "rgba(235,245,255,.9)"; g.stroke();
        g.beginPath(); g.moveTo(T[0][0], T[0][1]); g.lineTo(PX, PY + 20); g.lineTo(T[1][0], T[1][1]); g.moveTo(PX, PY + 20); g.lineTo(T[2][0], T[2][1]); g.lineWidth = 1.5; g.strokeStyle = "rgba(255,255,255,.45)"; g.stroke();
        g.restore();
      }
      if (A.ok && t >= HIT) {
        var u = t - HIT, sc = 1.15 - 0.15 * eob(u / 0.5);
        glowImg(g, "red", 0.7 * shown, sc);
        var ca = 18 * (1 - eo(u / 0.4));
        g.save(); g.globalCompositeOperation = "lighter";
        for (i = 0; i < LW; i += 1) break;
        logo(g, A.white, 0.35 * shown, sc);
        g.restore();
        logo(g, A.red, shown, sc);
        /* rainbow sheen band across the logo */
        var c = A._pr || (A._pr = mkc(LW, LH)), s = c.getContext("2d");
        s.globalCompositeOperation = "source-over"; s.clearRect(0, 0, LW, LH); s.drawImage(A.white, 0, 0, LW, LH); s.globalCompositeOperation = "source-atop";
        var pos = ((u - 0.9) % 2.0) / 0.9, xx = -300 + pos * (LW + 600);
        if (pos >= 0 && pos < 1.1) { var rl = s.createLinearGradient(xx - 220, 0, xx + 220, LH * 0.5); RB.forEach(function (cc, k) { rl.addColorStop(k / 6, "rgba(" + cc[0] + "," + cc[1] + "," + cc[2] + ",.75)"); }); s.fillStyle = rl; s.fillRect(0, 0, LW, LH); g.globalAlpha = 0.45 * shown; g.globalCompositeOperation = "lighter"; g.drawImage(c, LX, LY); g.globalCompositeOperation = "source-over"; g.globalAlpha = 1; }
        sheen(g, A.white, pos, 0.5 * shown, 60);
        outline(g, A.outWhite, shown * 0.35);
        void ca;
      }
      flash(g, hitFlash(t, HIT, 0.35) * 0.8, "#ffffff");
    };
  });

  /* ======================= 10. goldrush - Gold Rush ======================= */
  NFI_META.goldrush = { n: "Gold Rush", d: "Gold nuggets and glittering placer dust swirl in a rushing stream of light and pan out into 24k gold NICKFLIX", len: 5.1, hit: 2.0 };
  theme("goldrush", function (root, g) {
    var R = introRand(4270), HIT = 2.0, N = [], D = [], i;
    for (i = 0; i < 46; i++) N.push([R(), R(), 14 + R() * 30, R() * TAU, 0.6 + R() * 0.9, R()]);  /* stream param, lane, size, rot, speed, shape */
    for (i = 0; i < 420; i++) D.push([R(), R(), 1.5 + R() * 4, R() * TAU, 0.5 + R()]);
    var nug = mkc(96, 96), ng = nug.getContext("2d");
    var ngrd = ng.createRadialGradient(34, 30, 4, 48, 48, 46); ngrd.addColorStop(0, "#fff8d0"); ngrd.addColorStop(0.35, "#ffd75a"); ngrd.addColorStop(0.75, "#c98a12"); ngrd.addColorStop(1, "#6e4406");
    ng.fillStyle = ngrd; ng.beginPath(); ng.moveTo(20, 30); ng.lineTo(48, 12); ng.lineTo(80, 26); ng.lineTo(88, 58); ng.lineTo(64, 86); ng.lineTo(30, 80); ng.lineTo(10, 52); ng.closePath(); ng.fill();
    ng.fillStyle = "rgba(255,255,240,.8)"; ng.beginPath(); ng.ellipse(38, 32, 12, 6, -0.5, 0, TAU); ng.fill();
    function streamY(x, lane, t) { return CY + 40 + Math.sin(x * 0.0022 + t * 1.2) * 150 + (lane - 0.5) * 520 * (0.7 + 0.3 * Math.sin(x * 0.001 + t)); }
    return function (t) {
      g.globalCompositeOperation = "source-over"; bg(g, "#1a1006", "#040201");
      var shown = sm(HIT, HIT + 0.15, t), flow = 1 - sm(HIT - 0.1, HIT + 0.5, t), gather = sm(0.9, HIT, t);
      g.save(); g.globalCompositeOperation = "lighter";
      /* rushing ribbons of light */
      for (var rb = 0; rb < 7; rb++) {
        g.beginPath();
        for (var x = -50; x <= W + 50; x += 40) { var y = streamY(x, rb / 6, t); if (x === -50) g.moveTo(x, y); else g.lineTo(x, y); }
        g.strokeStyle = rb % 2 ? "rgba(255,190,60,.16)" : "rgba(255,120,30,.12)"; g.lineWidth = 30 + rb * 6; g.globalAlpha = flow * sm(0, 0.6, t); g.stroke();
      }
      g.globalAlpha = 1;
      /* placer dust */
      for (i = 0; i < D.length; i++) {
        var d = D[i], xx = ((d[0] + t * 0.28 * d[4]) % 1.1) * (W + 100) - 50, yy = streamY(xx, d[1], t), tw = 0.4 + 0.6 * Math.pow(Math.max(0, Math.sin(t * 7 + d[3])), 3);
        if (gather > 0 && A.ok) { var tgx = LX + d[0] * LW, tgy = LY + d[1] * LH; xx += (CX + (d[0] - 0.5) * LW - xx) * gather * 0.0; }
        dot(g, "gold", xx, yy, d[2] * 3.2, tw * (0.35 + 0.65 * flow) * sm(0, 0.4, t) * (shown > 0 ? 0.6 : 1));
      }
      g.restore();
      /* nuggets tumbling along the stream, then sucked to the centre */
      for (i = 0; i < N.length; i++) {
        var n = N[i], px = ((n[0] + t * 0.22 * n[4]) % 1.15) * (W + 200) - 100, py = streamY(px, n[1], t);
        var gx = CX + (n[1] - 0.5) * 300, gy = CY + (n[5] - 0.5) * 160, e = eo(gather);
        px += (gx - px) * e; py += (gy - py) * e;
        var a = (1 - sm(HIT - 0.12, HIT + 0.08, t)) * sm(0, 0.3, t), s = n[2] * (1 - 0.5 * e) / 48;
        if (a <= 0.01) continue;
        g.save(); g.globalAlpha = a; g.translate(px, py); g.rotate(n[3] + t * (1.5 + n[4]) * (n[5] > 0.5 ? 1 : -1)); g.scale(s, s * (0.75 + 0.25 * Math.cos(t * 3 + n[3]))); g.drawImage(nug, -48, -48); g.restore();
      }
      g.globalAlpha = 1;
      if (A.ok && t >= HIT) {
        var u = t - HIT, sc = 1.22 - 0.22 * eob(u / 0.55);
        g.save(); g.globalCompositeOperation = "lighter";
        dot(g, "gold", CX, CY, 900, 0.6 * Math.pow(1 - cl(u / 0.7), 1.5));
        ring(g, CX, CY, 60 + eo(u / 1.0) * 1200, 18 * (1 - cl(u / 1.0)) + 1, "rgba(255,210,90,.85)", 1 - cl(u / 1.0), 0.6);
        var fl = t * 6;
        for (i = 0; i < 60; i++) { var q = hs(Math.floor(fl) * 13 + i), q2 = hs(Math.floor(fl) * 7 + i * 2.3), sx = LX - 60 + q * (LW + 120), sy = LY - 60 + q2 * (LH + 120), sa = Math.max(0, Math.sin(((fl + hs(i * 9)) % 1) * Math.PI)) * shown;
          var rr = 22 * sa; if (rr < 1) continue; g.globalAlpha = sa; g.strokeStyle = "#fff6cc"; g.lineWidth = 2.5; g.beginPath(); g.moveTo(sx - rr, sy); g.lineTo(sx + rr, sy); g.moveTo(sx, sy - rr * 1.4); g.lineTo(sx, sy + rr * 1.4); g.stroke(); }
        g.restore();
        glowImg(g, "gold", 0.9 * shown, sc * 1.02); glowImg(g, "red", 0.35 * shown, sc * 1.04);
        for (var ex2 = 6; ex2 >= 1; ex2--) logo(g, A.dark, 0.7 * shown, sc, ex2 * 1.8, ex2 * 2.6);
        logo(g, A.gold, shown, sc);
        sheen(g, A.white, ((u - 0.8) % 1.6) / 0.65, 0.6 * shown, 100, "rgba(255,250,215,.98)");
        outline(g, A.outGold, shown * 0.5);
      }
      flash(g, hitFlash(t, HIT, 0.35) * 0.7, "#fff4d0");
    };
  });
})();
