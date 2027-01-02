/* NickFlix 4.8 intro: cinematic logo reveal.
   Timeline (s): 0.0 anamorphic streak ignites | 0.38 "TA" logo slams in from depth (extruded 3D)
   | 0.80 "DUM" punch, flash, shockwave, glow bloom, light sweep | 0.9-2.5 slow push-in while light ribbons
   rise behind the logo | 2.5-3.9 camera dives through the logo into a tunnel of light ribbons | 4.1-4.4 fade.
   All visuals are CSS animations (GPU transform/opacity only). Sound is synthesized at runtime with Web Audio
   (original two-hit "ta-dum" + chord bloom + ribbon whoosh); nothing is sampled. Any key skips.
   4.17: six styles share the same "ta-dum" timing (hit 0.38 s, boom 0.80 s, fade 4.1 s) and are shuffled on every
   launch, never the same one twice in a row (last one kept in localStorage nf_intro_v):
   4.24: five more themes drawn in code (canvas / CSS): matrix (green rain locks into the logo), synthwave (sunset + neon grid),
   film (projector countdown), boot (ASCII terminal boot, block letters), arcade (8-bit blocks stack into the logo). Each theme
   has its own length (4.4-5.2 s) and logo "hit"; Settings > App & intro picks Random / one theme / Off and previews each one.
     tunnel (the 4.8 dive)  stripes (light curtain)  neon (sign flickers on)  warp (hyperspace)  glitch (RGB split)
     embers (sparks gather into the logo, then burst). localStorage nf_intro_style = one name pins a style. */
"use strict";
var NFI = { on: false, ctx: null, t: [], el: null, LEN: 4.4 };
function introEnabled() { try { return localStorage.getItem("nf_intro") !== "0"; } catch (e) { return true; } }
function introLog(s) { try { console.log("NFINTRO " + s); localStorage.setItem("nf_intro_last", new Date().toISOString() + " " + s); } catch (e) {} }
var NFI_COLS = ["#e50914", "#ff3b1f", "#ff6a1a", "#ffb03a", "#ffd27a", "#ff2d6f", "#c21a7a", "#7a2cff", "#3d7bff", "#ff8a3d"];
function introRand(seed) { var s = seed; return function () { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; }; }
var NFI_VARIANTS = ["tunnel", "stripes", "neon", "warp", "glitch", "embers", "matrix", "synthwave", "film", "boot", "arcade"];
/* shuffle with no immediate repeat; rnd is injectable for tests */
function introPick(rnd) {
  rnd = rnd || Math.random;
  var pin = "", last = "";
  try { pin = localStorage.getItem("nf_intro_style") || ""; last = localStorage.getItem("nf_intro_v") || ""; } catch (e) {}
  if (NFI_VARIANTS.indexOf(pin) >= 0) return pin;
  var pool = NFI_VARIANTS.filter(function (v) { return v !== last; });
  var v = pool[Math.min(pool.length - 1, Math.floor(rnd() * pool.length))];
  try { localStorage.setItem("nf_intro_v", v); } catch (e2) {}
  return v;
}
function introBuild(variant) {
  variant = variant || "tunnel";
  if (variant !== "tunnel" && INTRO_V[variant]) { var r0 = document.createElement("div"); r0.id = "intro"; r0.className = "v-" + variant; INTRO_V[variant](r0); return r0; }
  var root = document.createElement("div"); root.id = "intro"; root.className = "v-tunnel";
  root.innerHTML =
    '<div class="ni-bgglow"></div>' +
    '<div class="ni-world"><div class="ni-tunnel"></div></div>' +
    '<div class="ni-streak"></div>' +
    '<div class="ni-cam"><div class="ni-rig">' +
      '<div class="ni-glowimg"></div><div class="ni-ext"></div>' +
      '<div class="ni-face"><div class="ni-sheen"><i></i></div></div>' +
    '</div></div>' +
    '<div class="ni-ring"></div><div class="ni-flare f1"></div><div class="ni-flare f2"></div>' +
    '<div class="ni-flash"></div><div class="ni-vig"></div>';
  // extrusion: stacked side-colour copies stepping back in Z = solid 3D letters
  var ext = root.querySelector(".ni-ext");
  for (var i = 1; i <= 9; i++) { var d = document.createElement("div"); d.className = "ni-side"; d.style.transform = "translateZ(" + (-i * 5) + "px)"; d.style.opacity = (1 - i * 0.06).toFixed(2); ext.appendChild(d); }
  // light ribbons: vertical glowing strips scattered through depth
  var tun = root.querySelector(".ni-tunnel"), R = introRand(4807);
  for (var k = 0; k < 56; k++) {
    var r = document.createElement("div"); r.className = "ni-rib";
    var side = k % 2 ? 1 : -1, x = side * (40 + Math.pow(R(), 1.3) * 1300), z = -500 - R() * 4600, w = 6 + Math.round(R() * 52);
    var c = NFI_COLS[Math.floor(R() * NFI_COLS.length)];
    r.style.width = w + "px"; r.style.marginLeft = (-w / 2) + "px";
    r.style.transform = "translate3d(" + Math.round(x) + "px," + Math.round((R() - 0.5) * 300) + "px," + Math.round(z) + "px)";
    r.style.background = "linear-gradient(180deg,rgba(0,0,0,0) 0%," + c + " 22%,#fff6e6 50%," + c + " 78%,rgba(0,0,0,0) 100%)";
    r.style.animationDelay = (0.85 + R() * 0.9).toFixed(2) + "s";
    tun.appendChild(r);
  }
  return root;
}
/* ---------- 4.17 extra styles (DOM only; all motion is CSS, see style.css "intro styles") ---------- */
function niDiv(cls, parent, css) { var d = document.createElement("div"); d.className = cls; if (css) d.style.cssText = css; if (parent) parent.appendChild(d); return d; }
var INTRO_V = {
  stripes: function (root) {
    var w = niDiv("st-wrap", root), R = introRand(1337), n = 30;
    for (var i = 0; i < n; i++) {
      var c = NFI_COLS[Math.floor(R() * NFI_COLS.length)], c2 = NFI_COLS[Math.floor(R() * NFI_COLS.length)];
      var b = niDiv("st-bar " + (i % 2 ? "up" : "dn"), w, "left:" + Math.round(i * 1920 / n) + "px;width:" + Math.ceil(1920 / n + 1) + "px;" +
        "background:linear-gradient(180deg," + c + "," + c2 + ");animation-delay:" + (i * 0.011).toFixed(3) + "s," + (0.8 + Math.abs(i - n / 2) * 0.012).toFixed(3) + "s");
    }
    niDiv("st-glow", root); niDiv("ni-logo st-logo", root); niDiv("st-line", root); niDiv("ni-flash", root); niDiv("ni-vig", root);
  },
  neon: function (root) {
    niDiv("ne-bg", root); niDiv("ne-floor", root); niDiv("ne-glow", root); niDiv("ni-logo ne-logo", root);
    var sh = niDiv("ni-logo ne-sheen", root); niDiv("", sh);
    niDiv("ni-logo ne-refl", root); niDiv("ne-scan", root); niDiv("ni-vig", root);
  },
  warp: function (root) {
    var f = niDiv("wa-field", root), R = introRand(2024);
    for (var i = 0; i < 130; i++) {
      var a = Math.round(R() * 360), o = niDiv("wa-o", f, "transform:rotate(" + a + "deg)");
      var c = R() < 0.25 ? NFI_COLS[Math.floor(R() * NFI_COLS.length)] : "#fff6e6";
      niDiv("wa-s", o, "background:linear-gradient(180deg,rgba(255,255,255,0)," + c + ");animation-delay:" + (R() * 0.9).toFixed(2) + "s;animation-duration:" + (0.55 + R() * 0.5).toFixed(2) + "s");
    }
    niDiv("wa-core", root); niDiv("ne-glow wa-glow", root); niDiv("ni-logo wa-logo", root); niDiv("ni-ring wa-ring", root); niDiv("ni-flash", root); niDiv("ni-vig", root);
  },
  glitch: function (root) {
    niDiv("gl-bg", root);
    niDiv("ni-logo gl-mask gl-c", root); niDiv("ni-logo gl-mask gl-r", root); niDiv("ni-logo gl-main", root);
    for (var i = 0; i < 6; i++) { var t = i * 64; niDiv("ni-logo gl-sl s" + i, root, "clip-path:inset(" + t + "px 0 " + Math.max(0, 383 - t - 64) + "px 0);-webkit-clip-path:inset(" + t + "px 0 " + Math.max(0, 383 - t - 64) + "px 0)"); }
    niDiv("gl-bar b1", root); niDiv("gl-bar b2", root); niDiv("ne-scan gl-scan", root); niDiv("ni-flash", root); niDiv("ni-vig", root);
  },
  embers: function (root) {
    var R = introRand(911), f = niDiv("em-field", root);
    niDiv("ne-glow em-glow", root); niDiv("ni-logo em-logo", root);
    for (var i = 0; i < 110; i++) {
      var a = R() * Math.PI * 2, d0 = 700 + R() * 600, tx = Math.round(R() * 1080 - 540), ty = Math.round(R() * 330 - 165);
      var x0 = Math.round(Math.cos(a) * d0), y0 = Math.round(Math.sin(a) * d0 * 0.6), d2 = 300 + R() * 900;
      var x2 = Math.round(tx + Math.cos(a + 3.1) * d2), y2 = Math.round(ty + Math.sin(a + 3.1) * d2 * 0.7), sz = 6 + Math.round(R() * 12);
      var c = NFI_COLS[Math.floor(R() * 6)];
      niDiv("em-p", f, "width:" + sz + "px;height:" + sz + "px;margin:" + (-sz / 2) + "px 0 0 " + (-sz / 2) + "px;background:radial-gradient(circle,#fff8e0 0%," + c + " 45%,rgba(0,0,0,0) 72%);" +
        "--x0:" + x0 + "px;--y0:" + y0 + "px;--x1:" + tx + "px;--y1:" + ty + "px;--x2:" + x2 + "px;--y2:" + y2 + "px;animation-delay:" + (R() * 0.18).toFixed(2) + "s," + (0.8 + R() * 0.12).toFixed(2) + "s");
    }
    niDiv("ni-ring em-ring", root); niDiv("ni-flash", root); niDiv("ni-vig", root);
  }
};
/* ---------- 4.24 themes: matrix, synthwave, film, boot, arcade (canvas / CSS, drawn on the TV, nothing pre-rendered) ----------
   Each theme has its own length and "hit" moment (when the logo lands); the shared synth "ta-dum" is shifted so its DUM falls on the hit. */
var NFI_META = {
  tunnel: { n: "Light tunnel", d: "The classic: the logo slams in, then a dive through ribbons of light" },
  stripes: { n: "Light curtain", d: "Coloured light bars sweep up and down around the logo" },
  neon: { n: "Neon sign", d: "A neon sign buzzes and flickers on over a wet floor" },
  warp: { n: "Warp jump", d: "Hyperspace star streaks, then the logo drops out of warp" },
  glitch: { n: "Glitch", d: "RGB-split, sliced and jittering like a broken signal" },
  embers: { n: "Embers", d: "Sparks gather into the logo, then burst" },
  matrix: { n: "Matrix", d: "Green digital rain locks into NICKFLIX", len: 5.0, hit: 2.2 },
  synthwave: { n: "Synthwave", d: "Retro sunset, neon grid racing to the horizon", len: 4.8, hit: 1.6 },
  film: { n: "Film reel", d: "Projector countdown 3-2-1 with grain and flicker", len: 5.0, hit: 2.35 },
  boot: { n: "ASCII boot", d: "A terminal boots NickFlix, block letters type out", len: 5.2, hit: 3.0 },
  arcade: { n: "Arcade", d: "8-bit pixel blocks drop and stack into the logo", len: 5.0, hit: 2.3 }
};
function introMeta(v) { var m = NFI_META[v] || {}; return { n: m.n || v, d: m.d || "", len: m.len || 4.4, hit: m.hit || 0.8 }; }
function niCanvas(root, w, h, cls) { var c = document.createElement("canvas"); c.width = w; c.height = h; c.className = "ni-cv" + (cls ? " " + cls : ""); root.appendChild(c); return c; }
/* drives draw(t) from the moment the intro starts; stops when the intro is removed */
function niLoop(root, draw) {
  root._draw = draw;
  root._start = function () {
    var alive = true, started = false, last = 0, elapsed = 0;
    var raf = window.requestAnimationFrame ? function (f) { window.requestAnimationFrame(f); } : function (f) { setTimeout(f, 16); };
    root._stop = function () { alive = false; };
    root._t = function () { return elapsed; };
    function step() {
      if (!alive || !root.parentNode) return;
      var now = (window.performance && performance.now) ? performance.now() : Date.now();
      if (!started) {
        started = true; last = now; elapsed = 0;
      } else {
        var rawDt = Math.max(0, (now - last) / 1000);
        last = now;
        /* clamp single-frame boot/GC hitches so the opening seconds are never skipped */
        var cap = elapsed < 1.2 ? 0.06 : 0.10;
        elapsed += Math.min(rawDt, cap);
      }
      try { draw(elapsed); } catch (e) { alive = false; return; }
      if (root._maxLen && elapsed >= root._maxLen && root._onDone) {
        alive = false;
        try { root._onDone(); } catch (e2) {}
        return;
      }
      raf(step);
    }
    raf(step);
  };
}
/* text mask of the word NICKFLIX on a cols x rows grid, fitted into box [x, y, w, h] (cells) */
function niMask(cols, rows, box) {
  var m = new Uint8Array(cols * rows);
  try {
    var S = 4, c = document.createElement("canvas"); c.width = cols * S; c.height = rows * S; var g = c.getContext("2d");
    var fs = box[3] * S / 0.74; g.font = "900 " + Math.round(fs) + "px Arial, Helvetica, sans-serif"; g.textBaseline = "alphabetic"; g.fillStyle = "#fff";
    var w = g.measureText("NICKFLIX").width || 1; g.setTransform(box[2] * S / w, 0, 0, 1, box[0] * S, 0); g.fillText("NICKFLIX", 0, (box[1] + box[3]) * S);
    var d = g.getImageData(0, 0, cols * S, rows * S).data, W = cols * S;
    for (var y = 0; y < rows; y++) for (var x = 0; x < cols; x++) { var n = 0; for (var j = 0; j < S; j++) for (var i = 0; i < S; i++) if (d[((y * S + j) * W + x * S + i) * 4 + 3] > 120) n++; m[y * cols + x] = n >= S * S * 0.45 ? 1 : 0; }
  } catch (e) {}
  return m;
}
INTRO_V.matrix = function (root) {
  var W = 960, H = 540, cs = 10, cols = W / cs, rows = H / cs, cv = niCanvas(root, W, H, "mx-cv"), g = cv.getContext("2d");
  var lk = document.createElement("canvas"); lk.width = W; lk.height = H; var lg = lk.getContext("2d");
  var CH = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ@#$%&*+=<>:;".split(""), R = introRand(1999);
  var mask = niMask(cols, rows, [20, 18, 56, 14]), locked = new Uint8Array(cols * rows), heads = [], last = 0, nl = 0;
  for (var i = 0; i < cols; i++) heads.push({ y: rows * (0.55 - R() * 0.95), sp: 24 + R() * 22 });
  g.fillStyle = "#000"; g.fillRect(0, 0, W, H); g.font = "bold 10px monospace"; g.textBaseline = "top"; lg.font = "bold 10px monospace"; lg.textBaseline = "top";
  function ch() { return CH[Math.floor(R() * CH.length)]; }
  function lock(x, y) { var k = y * cols + x; if (locked[k] || !mask[k]) return; locked[k] = 1; nl++; lg.fillStyle = "#9dff9d"; lg.fillText(ch(), x * cs, y * cs); }
  niDiv("mx-glow", root); niDiv("ni-logo mx-logo", root); niDiv("ni-flash mx-flash", root); niDiv("ni-vig", root);
  niLoop(root, function (t) {
    var dt = Math.min(0.06, Math.max(0, t - last)); last = t;
    g.fillStyle = "rgba(0,0,0,0.13)"; g.fillRect(0, 0, W, H);
    for (var x = 0; x < cols; x++) {
      var h = heads[x], y0 = Math.floor(h.y); h.y += h.sp * dt; var y1 = Math.floor(h.y);
      if (h.y > rows + 12) { h.y = -R() * 14; h.sp = 24 + R() * 22; }
      for (var y = Math.max(0, y0); y <= y1 && y < rows; y++) {
        g.fillStyle = y === y1 ? "#e6ffe6" : "#33ff66"; g.fillText(ch(), x * cs, y * cs);
        if (t > 0.75) lock(x, y);
      }
    }
    if (t > 1.5 && t < 2.2) for (var k = 0; k < cols * rows; k++) if (mask[k] && !locked[k] && R() < 0.06 + (t - 1.5) * 0.25) lock(k % cols, Math.floor(k / cols));
    if (t >= 2.2) for (var k2 = 0; k2 < cols * rows; k2++) if (mask[k2] && !locked[k2]) lock(k2 % cols, Math.floor(k2 / cols));
    if (nl && R() < 0.5) { var q = Math.floor(R() * cols * rows); if (locked[q]) { lg.clearRect((q % cols) * cs, Math.floor(q / cols) * cs, cs, cs); lg.fillStyle = "#c8ffc8"; lg.fillText(ch(), (q % cols) * cs, Math.floor(q / cols) * cs); } }
    g.drawImage(lk, 0, 0);
  });
};
INTRO_V.synthwave = function (root) {
  niDiv("sw-sky", root); var st = niDiv("sw-stars", root), R = introRand(1985);
  for (var i = 0; i < 70; i++) niDiv("sw-st", st, "left:" + Math.round(R() * 1920) + "px;top:" + Math.round(R() * 520) + "px;opacity:" + (0.3 + R() * 0.7).toFixed(2) + ";animation-delay:" + (R() * 1.5).toFixed(2) + "s");
  niDiv("sw-sun", root); niDiv("sw-mtn", root); niDiv("sw-mtn2", root);
  var fl = niDiv("sw-floor", root); niDiv("sw-grid", fl); niDiv("sw-hz", root);
  niDiv("ne-glow sw-glow", root); niDiv("ni-logo sw-logo", root); niDiv("ni-logo sw-refl", root); niDiv("sw-scan", root); niDiv("ni-flash", root); niDiv("ni-vig", root);
};
INTRO_V.film = function (root) {
  var W = 960, H = 540, cv = niCanvas(root, W, H, "fl-cv"), g = cv.getContext("2d"), R = introRand(1895), cx = W / 2, cy = H / 2;
  niDiv("fl-beam", root); niDiv("ni-logo fl-logo", root); niDiv("ni-flash fl-flash", root); niDiv("fl-vig", root);
  niLoop(root, function (t) {
    g.clearRect(0, 0, W, H);
    if (t < 2.2) {
      var u = Math.max(0, t - 0.05), n = Math.max(1, 3 - Math.floor(u / 0.72)), ph = (u % 0.72) / 0.72, fl = 0.92 + R() * 0.08;
      g.fillStyle = "rgb(" + Math.round(141 * fl) + "," + Math.round(136 * fl) + "," + Math.round(124 * fl) + ")"; g.fillRect(0, 0, W, H);
      g.fillStyle = "rgba(60,56,48,0.55)"; g.beginPath(); g.moveTo(cx, cy); g.arc(cx, cy, 700, -Math.PI / 2, -Math.PI / 2 + ph * Math.PI * 2); g.closePath(); g.fill();
      g.strokeStyle = "#1c1a16"; g.lineWidth = 3; g.beginPath(); g.moveTo(0, cy); g.lineTo(W, cy); g.moveTo(cx, 0); g.lineTo(cx, H); g.stroke();
      g.strokeStyle = "#f4f0e4"; g.lineWidth = 6; g.beginPath(); g.arc(cx, cy, 190, 0, 7); g.stroke(); g.beginPath(); g.arc(cx, cy, 222, 0, 7); g.stroke();
      g.fillStyle = "#111"; g.font = "bold 260px Georgia, 'Times New Roman', serif"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(String(n), cx, cy + 12);
      g.fillStyle = "#0b0b0b"; g.fillRect(0, 0, 64, H); g.fillRect(W - 64, 0, 64, H);
      var off = (t * 700) % 60; g.fillStyle = "#d9d4c4";
      for (var y = -60 + off; y < H; y += 60) { g.fillRect(18, y, 28, 34); g.fillRect(W - 46, y, 28, 34); }
    } else if (t < 2.35) { g.fillStyle = t < 2.27 ? "#fffbe8" : "#000"; g.fillRect(0, 0, W, H); }
    var nd = t < 2.2 ? 70 : 40; g.fillStyle = "rgba(20,18,14,0.75)";
    for (var i = 0; i < nd; i++) { var s = 1 + R() * 2.5; g.fillRect(R() * W, R() * H, s, s); }
    if (t >= 2.35) { g.fillStyle = "rgba(255,248,225,0.55)"; for (var j = 0; j < 30; j++) { var s2 = 1 + R() * 2; g.fillRect(R() * W, R() * H, s2, s2); } }
    if (R() < 0.6) { g.fillStyle = t < 2.2 ? "rgba(25,22,18,0.5)" : "rgba(255,245,220,0.25)"; g.fillRect(R() * W, 0, 1.5, H); }
  });
};
var NFI_FONT5 = { N: ["X   X", "XX  X", "X X X", "X  XX", "X   X"], I: ["XXX", " X ", " X ", " X ", "XXX"], C: [" XXXX", "X    ", "X    ", "X    ", " XXXX"],
  K: ["X   X", "X  X ", "XXX  ", "X  X ", "X   X"], F: ["XXXXX", "X    ", "XXXX ", "X    ", "X    "], L: ["X    ", "X    ", "X    ", "X    ", "XXXXX"], X: ["X   X", " X X ", "  X  ", " X X ", "X   X"] };
function niBlockArt(word) {
  var rows = ["", "", "", "", ""];
  word.split("").forEach(function (c, i) { var g = NFI_FONT5[c]; for (var r = 0; r < 5; r++) rows[r] += (i ? "  " : "") + g[r].replace(/X/g, "\u2588\u2588").replace(/ /g, "  "); });
  return rows;
}
INTRO_V.boot = function (root) {
  var scr = niDiv("bt-scr", root), pre = document.createElement("pre"); pre.className = "bt-log"; scr.appendChild(pre);
  var art = document.createElement("pre"); art.className = "bt-art"; scr.appendChild(art);
  var pr = niDiv("bt-prompt", root); pr.textContent = "nick@nickflix:~$ play";
  niDiv("ni-logo bt-logo", root); niDiv("ni-flash bt-flash", root); niDiv("bt-scan", root); niDiv("ni-vig", root);
  var OK = '<b class="ok">[  OK  ]</b> ', L = [
    [0.00, '<b class="hd">NICKFLIX BIOS</b> v4.30.0   <i>(c) 2026 ngust.org</i>'],
    [0.14, 'memory test ..................... <b class="v">65536K OK</b>'],
    [0.32, OK + 'detecting remote control ........ <b class="v">found</b>'],
    [0.50, OK + 'mounting /nas/spool ............. <b class="v">ready</b>'],
    [0.68, OK + 'warming proxy buffer ............ <b class="v">192 MB</b>'],
    [0.86, OK + 'loading profiles ................ <b class="v">done</b>'],
    [1.04, OK + 'tuning live channels ............ <b class="v">locked</b>']
  ], SP = ["\u280B", "\u2819", "\u2839", "\u2838", "\u283C", "\u2834", "\u2826", "\u2827", "\u2807", "\u280F"], A = niBlockArt("NICKFLIX"), last = "", lastA = "";
  niLoop(root, function (t) {
    var h = "";
    for (var i = 0; i < L.length; i++) if (t >= L[i][0]) h += L[i][1] + "\n";
    if (t >= 1.2) { var p = Math.max(0, Math.min(1, (t - 1.2) / 0.75)), n = Math.round(p * 28), bar = ""; for (var k = 0; k < 28; k++) bar += k < n ? "\u2588" : "\u2591";
      h += (p < 1 ? '<b class="sp">' + SP[Math.floor(t * 12) % 10] + "</b> " : OK) + 'starting nickflix  <b class="bar">\u2595' + bar + "\u258F</b> " + Math.round(p * 100) + "%\n"; }
    if (t < 2.05 && Math.floor(t * 4) % 2 === 0) h += "\u2588";
    if (h !== last) { pre.innerHTML = h; last = h; }
    var a = "";
    if (t >= 2.05) { var c = Math.round(Math.min(1, (t - 2.05) / 0.8) * A[0].length); a = A.map(function (r) { return r.slice(0, c); }).join("\n"); }
    if (a !== lastA) { art.textContent = a; lastA = a; }
    scr.classList.toggle("bt-two", t >= 2.0);
  });
};
INTRO_V.arcade = function (root) {
  var W = 960, H = 540, cs = 12, cols = W / cs, rows = H / cs, cv = niCanvas(root, W, H, "ar-cv"), g = cv.getContext("2d"), R = introRand(1981);
  var mask = niMask(cols, rows, [17, 15, 46, 14]), B = [], stars = [], PAL = ["#ff2a3a", "#ff4a2a", "#ff7a1a", "#ffb01a", "#ffd23a", "#ff5ab0", "#7a5cff", "#3ad0ff"];
  for (var k = 0; k < cols * rows; k++) if (mask[k]) { var x = k % cols, y = Math.floor(k / cols); B.push({ x: x, y: y, s: 0.12 + (rows - y) / rows * 1.1 + R() * 0.55, c: PAL[Math.min(4, Math.floor(x / cols * 5 + R() * 0.8))] }); }
  for (var i = 0; i < 90; i++) stars.push([R() * W, R() * H, 0.3 + R() * 1.4]);
  niDiv("ar-hud", root).innerHTML = "<span>1UP 004240</span><span>HI-SCORE 999990</span><span>CREDIT 01</span>";
  niDiv("ni-logo ar-logo", root); niDiv("ar-ready", root).textContent = "PLAYER 1  READY"; niDiv("ni-flash ar-flash", root); niDiv("ar-scan", root); niDiv("ni-vig", root);
  niLoop(root, function (t) {
    g.fillStyle = "#05030f"; g.fillRect(0, 0, W, H);
    g.fillStyle = "#cfd8ff"; for (var i = 0; i < stars.length; i++) { var s = stars[i], yy = (s[1] + t * 60 * s[2]) % H; g.fillRect(s[0], yy, s[2] > 1.2 ? 2 : 1, s[2] > 1.2 ? 2 : 1); }
    for (var j = 0; j < B.length; j++) {
      var b = B[j], p = (t - b.s) / 0.45; if (p <= 0) continue; if (p > 1) p = 1;
      var y = b.y * cs - (1 - p) * (1 - p) * (b.y * cs + 40);
      g.fillStyle = b.c; g.fillRect(b.x * cs, y, cs - 2, cs - 2);
      if (p === 1 && t > 2.2) { g.fillStyle = "rgba(255,255,255," + Math.max(0, 0.6 - (t - 2.2) * 1.2).toFixed(2) + ")"; g.fillRect(b.x * cs, y, cs - 2, cs - 2); }
    }
  });
};
/* ---------- sound: synth graph usable by a live AudioContext or an OfflineAudioContext ---------- */
function introSynth(ctx, out, t0) {
  var sr = ctx.sampleRate;
  var master = ctx.createGain(); master.gain.value = 0.52;
  var comp = ctx.createDynamicsCompressor(); comp.threshold.value = -12; comp.ratio.value = 5; comp.attack.value = 0.002; comp.release.value = 0.25;
  master.connect(comp); comp.connect(out);
  var rev = ctx.createConvolver(), len = Math.floor(sr * 3.2), ir = ctx.createBuffer(2, len, sr), R = introRand(77);
  for (var c = 0; c < 2; c++) { var dch = ir.getChannelData(c); for (var i = 0; i < len; i++) dch[i] = (R() * 2 - 1) * Math.pow(1 - i / len, 3.2) * (i < sr * 0.012 ? i / (sr * 0.012) : 1); }
  rev.buffer = ir; var revG = ctx.createGain(); revG.gain.value = 0.42; rev.connect(revG); revG.connect(master);
  function noiseBuf(sec) { var n = Math.floor(sr * sec), b = ctx.createBuffer(1, n, sr), d = b.getChannelData(0); for (var i = 0; i < n; i++) d[i] = R() * 2 - 1; return b; }
  function env(g, at, peak, a, hold, rel) { g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(peak, at + a); g.gain.setValueAtTime(peak, at + a + hold); g.gain.exponentialRampToValueAtTime(0.0001, at + a + hold + rel); }
  function pan(node, v) { if (ctx.createStereoPanner) { var p = ctx.createStereoPanner(); p.pan.value = v; node.connect(p); return p; } return node; }
  var shaper = function (amt) { var ws = ctx.createWaveShaper(), cv = new Float32Array(2048); for (var j = 0; j < 2048; j++) { var x = j / 1024 - 1; cv[j] = Math.tanh(amt * x) / Math.tanh(amt); } ws.curve = cv; return ws; };
  var TA = t0 + 0.38, DUM = t0 + 0.80;
  // 0) low rumble swell into the first hit
  var rn = ctx.createBufferSource(); rn.buffer = noiseBuf(0.9);
  var rl = ctx.createBiquadFilter(); rl.type = "lowpass"; rl.Q.value = 3; rl.frequency.setValueAtTime(90, t0); rl.frequency.exponentialRampToValueAtTime(900, TA);
  var rg = ctx.createGain(); rg.gain.setValueAtTime(0.0001, t0); rg.gain.exponentialRampToValueAtTime(0.5, TA - 0.02); rg.gain.exponentialRampToValueAtTime(0.0001, TA + 0.1);
  rn.connect(rl); rl.connect(rg); rg.connect(master); rg.connect(rev); rn.start(t0); rn.stop(TA + 0.2);
  // 1) TA - tight, tuned timpani-like hit (A1 body) with a click
  function hit(at, f0, f1, dropT, peak, decay, drive) {
    var o = ctx.createOscillator(), g = ctx.createGain(), ws = shaper(drive); o.type = "sine";
    o.frequency.setValueAtTime(f0, at); o.frequency.exponentialRampToValueAtTime(f1, at + dropT);
    g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(peak, at + 0.006); g.gain.exponentialRampToValueAtTime(0.0001, at + decay);
    o.connect(ws); ws.connect(g); g.connect(master); g.connect(rev); o.start(at); o.stop(at + decay + 0.05);
  }
  function tone(at, f, type, peak, a, decay, dest) { var o = ctx.createOscillator(), g = ctx.createGain(); o.type = type; o.frequency.value = f; env(g, at, peak, a, 0, decay); o.connect(g); g.connect(dest || master); if (!dest) g.connect(rev); o.start(at); o.stop(at + a + decay + 0.05); return o; }
  function click(at, peak, lp) { var n = ctx.createBufferSource(); n.buffer = noiseBuf(0.25); var f = ctx.createBiquadFilter(); f.type = "lowpass"; f.frequency.value = lp; var g = ctx.createGain(); env(g, at, peak, 0.002, 0, 0.12); n.connect(f); f.connect(g); g.connect(master); g.connect(rev); n.start(at); }
  hit(TA, 130, 55, 0.18, 0.75, 0.55, 2.0);
  tone(TA, 110, "triangle", 0.16, 0.004, 0.45); tone(TA, 220, "sine", 0.06, 0.004, 0.3);
  click(TA, 0.35, 3200);
  // 2) DUM - big, deep, longer: sub drop + distorted body + warm chord bloom
  hit(DUM, 150, 30, 0.75, 1.0, 2.6, 2.6);
  tone(DUM, 73.42, "triangle", 0.22, 0.005, 1.6); tone(DUM, 146.83, "sine", 0.08, 0.005, 1.1);
  click(DUM, 0.55, 2400);
  var lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.Q.value = 1.2;
  lp.frequency.setValueAtTime(2200, DUM); lp.frequency.exponentialRampToValueAtTime(260, DUM + 1.2); lp.frequency.exponentialRampToValueAtTime(1800, DUM + 2.6); lp.frequency.exponentialRampToValueAtTime(300, DUM + 3.6);
  var bodyG = ctx.createGain(); bodyG.gain.setValueAtTime(0.0001, DUM); bodyG.gain.exponentialRampToValueAtTime(0.2, DUM + 0.01); bodyG.gain.exponentialRampToValueAtTime(0.09, DUM + 1.0); bodyG.gain.exponentialRampToValueAtTime(0.12, DUM + 2.4); bodyG.gain.exponentialRampToValueAtTime(0.0001, DUM + 3.6);
  lp.connect(bodyG); bodyG.connect(master); bodyG.connect(rev);
  // D major add9 voiced wide: D2 A2 D3 F#3 A3 E4 (detuned saw pairs, panned)
  [73.42, 110, 146.83, 185, 220, 329.63].forEach(function (f, k) {
    [-7, 7].forEach(function (dt, s) { var o = ctx.createOscillator(); o.type = "sawtooth"; o.frequency.value = f; o.detune.value = dt; var p = pan(o, (s ? 0.35 : -0.35) * (k / 5)); p.connect(lp); o.start(DUM); o.stop(DUM + 3.7); });
  });
  // 3) shimmer bells arpeggiating up after the hit
  [587.33, 739.99, 880, 1174.66, 1479.98, 1760].forEach(function (f, k) {
    var at = DUM + 0.22 + k * 0.11, o = ctx.createOscillator(), o2 = ctx.createOscillator(), g = ctx.createGain(), g2 = ctx.createGain();
    o.type = "sine"; o2.type = "sine"; o.frequency.value = f; o2.frequency.value = f * 2.76; g2.gain.value = 0.18;
    o2.connect(g2); g2.connect(g); o.connect(g); env(g, at, 0.045, 0.01, 0.04, 1.5);
    pan(g, k % 2 ? 0.5 : -0.5).connect(rev); g.connect(master); o.start(at); o2.start(at); o.stop(at + 1.7); o2.stop(at + 1.7);
  });
  // 4) ribbon dive whoosh: bandpassed noise sweeping up and panning across, then a soft air tail
  var D0 = t0 + 2.45, wn = ctx.createBufferSource(); wn.buffer = noiseBuf(1.8);
  var bp = ctx.createBiquadFilter(); bp.type = "bandpass"; bp.Q.value = 1.1; bp.frequency.setValueAtTime(300, D0); bp.frequency.exponentialRampToValueAtTime(7000, D0 + 1.25);
  var wg = ctx.createGain(); wg.gain.setValueAtTime(0.0001, D0); wg.gain.exponentialRampToValueAtTime(0.42, D0 + 1.0); wg.gain.exponentialRampToValueAtTime(0.0001, D0 + 1.6);
  wn.connect(bp); bp.connect(wg);
  if (ctx.createStereoPanner) { var wp = ctx.createStereoPanner(); wp.pan.setValueAtTime(-0.7, D0); wp.pan.linearRampToValueAtTime(0.7, D0 + 1.5); wg.connect(wp); wp.connect(master); wp.connect(rev); } else { wg.connect(master); wg.connect(rev); }
  wn.start(D0); wn.stop(D0 + 1.7);
  // 5) rising pitch "light" tone under the dive (two detuned sines gliding up an octave)
  [587.33, 880].forEach(function (f, k) {
    var o = ctx.createOscillator(), g = ctx.createGain(); o.type = "sine"; o.frequency.setValueAtTime(f, D0); o.frequency.exponentialRampToValueAtTime(f * 2, D0 + 1.4); o.detune.value = k ? 5 : -5;
    g.gain.setValueAtTime(0.0001, D0); g.gain.exponentialRampToValueAtTime(0.03, D0 + 0.9); g.gain.exponentialRampToValueAtTime(0.0001, D0 + 1.6);
    o.connect(g); g.connect(rev); g.connect(master); o.start(D0); o.stop(D0 + 1.7);
  });
}
function introSound(hit) {
  var AC = window.AudioContext || window.webkitAudioContext; if (!AC) { introLog("audio=unsupported"); return; }
  var ctx; try { ctx = new AC(); } catch (e) { introLog("audio=error " + e); return; }
  NFI.ctx = ctx;
  var sched = function () {
    if (NFI.ctx !== ctx || !NFI.on) return;
    try { introSynth(ctx, ctx.destination, ctx.currentTime + 0.04 + Math.max(0, (hit || 0.8) - 0.8)); } catch (e) {}
    introLog("audio=" + ctx.state + " t=" + ctx.currentTime.toFixed(2));
  };
  if (ctx.state === "suspended" && ctx.resume) ctx.resume().then(sched, sched); else sched();
  setTimeout(function () { if (NFI.ctx === ctx) introLog("audio=" + ctx.state + " t=" + ctx.currentTime.toFixed(2)); }, 1500);
}
function introStopSound() {
  var ctx = NFI.ctx; if (!ctx) return; NFI.ctx = null;
  setTimeout(function () { try { ctx.close(); } catch (e) {} }, 250);
  try { ctx.suspend && ctx.suspend(); } catch (e) {}
}
function introEnd(skipped) {
  if (!NFI.on) return; NFI.on = false;
  NFI.t.forEach(clearTimeout); NFI.t = [];
  window.removeEventListener("keydown", introKey, true);
  introLog(skipped ? "skipped" : "done");
  if (skipped) introStopSound(); else setTimeout(introStopSound, 1500);
  var el = NFI.el; if (!el) return;
  try { if (el._stop) el._stop(); } catch (e) {}
  el.classList.add("ni-out"); setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 320);
}
function introKey(e) { e.preventDefault(); e.stopPropagation(); if (e.stopImmediatePropagation) e.stopImmediatePropagation(); introEnd(true); }
function niWhenReady(cb) {
  var raf = window.requestAnimationFrame ? function (f) { window.requestAnimationFrame(f); } : function (f) { setTimeout(f, 16); };
  var go = function () { raf(function () { raf(cb); }); };
  if (typeof window.nfiAssetsReady === "function") window.nfiAssetsReady(go);
  else go();
}
function playIntro(opts) {
  if (window.NF_TIZEN24_BUILD) return;
  opts = opts || {};
  if (!opts.force && !introEnabled()) { introLog("disabled"); return; }
  NFI.on = true;
  var v = opts.variant || introPick(); NFI.v = v; introLog("style=" + v);
  var mt = introMeta(v); NFI.len = mt.len;
  var el = introBuild(v); NFI.el = el; document.body.appendChild(el);
  window.addEventListener("keydown", introKey, true);
  /* Wait for logo assets + 2 animation frames so TV boot/paint never eats the opening seconds */
  var kick = function () {
    if (!NFI.on || NFI.el !== el || !el.parentNode) return;
    if (!opts.silent) { try { introSound(mt.hit); } catch (e) { introLog("audio=error " + e); } }
    void el.offsetWidth; el.classList.add("ni-go");
    if (!opts.noEnd) {
      el._maxLen = mt.len;
      el._onDone = function () { introEnd(false); };
    }
    try { if (el._start) el._start(); } catch (e) { introLog("theme error " + e); }
    /* Safety ceiling for CSS-only themes (no _start) or stalled rAF */
    if (!opts.noEnd) NFI.t.push(setTimeout(function () { introEnd(false); }, Math.round(mt.len * 1000) + (el._start ? 2500 : 80)));
  };
  niWhenReady(kick);
}
/* 4.26: start once the whole page (incl. later theme files such as nf426_intros.js) has loaded, so the random pick sees all themes */
if (!window.NFI_PREVIEW && !window.NF_TIZEN24_BUILD) { if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", function () { playIntro(); }); else playIntro(); }
