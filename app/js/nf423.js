/* NickFlix 4.23.0
   1. The home proxy is the buffer (nfproxy 4.20.0 spools titles to the NAS disk). Through a 4.20 proxy a movie / episode keeps
      AVPlay's own buffer small (6 s to start / 4 s after an underrun, 4K 8 / 6 s): AVPlay's internal buffer is small and a 30-40 s
      target made it sit in "buffering" for 6-9 s after seeks while the proxy had 120+ MB ready (Dec 10 logs). The pause-and-refill
      stutter guard is skipped while the proxy has 30 s or more ready (it stays for direct play and older proxies).
   2. Outage / refill recovery: when AVPlay fails while the proxy is in an outage or has a thin cushion, NickFlix stops the player,
      keeps the exact position, holds the proxy open (GET /vod/hold) and reopens ONCE when the proxy has enough - no retry storm,
      never from 0:00.
   3. Reserve build: when the proxy says the provider is pacing the title (about as fast as it plays), is in an outage, or a 4K title
      is thin and the provider is slow, playback pauses on purpose while the proxy banks a deeper reserve. OK plays at once.
   4. A title the provider has no file for (proxy: 404 + X-NF-Missing, /status state "missing") shows a message at once, no retries.
   5. A second terminal display for the reserve build: quarter-circle spinner, an animated PROVIDER => NAS spool => TV pipeline with
      packets, a filling tank with a moving wave, reserve minutes / GB, speed ratio, ETA, and a green hex byte ticker.
   6. Profile stats scroll with the remote (every section is a stop), with a viewer personality, badges and fun facts.
   7. Episodes show their title and a short description (list + player); Settings > App: "Episode descriptions" (default on). */
"use strict";
var NF423 = { cap: false, ver: "", px: null, pxAt: 0, hold: null, tq: false, missing: false,
  res: { on: false, mode: "", why: "", target: 0, start: 0, t: null, f: 0, el: null, v: null, vAt: 0, busy: false, skipUntil: 0, lastAuto: 0, nullSince: 0 } };

/* ---------- proxy capability (4.20: disk spool, /vod/hold, vod.state) ---------- */
function n3VerGE(a, b) { var x = String(a).split("."), y = String(b).split("."); for (var i = 0; i < 3; i++) { var d = (+x[i] || 0) - (+y[i] || 0); if (d) return d > 0; } return true; }
function n3PxGet(path, to, cb) { var b = nf422PxBase(); if (!b) { cb(null); return; } getJSON(b + path, to || 2500).then(function (r) { cb(r || null); }, function () { cb(null); }); }
function n3Cap(s) { if (s && s.version) { NF423.ver = s.version; NF423.cap = !!s.spool && n3VerGE(s.version, "4.20.0"); } return NF423.cap; }
function n3Refresh(cb) { n3PxGet("/status", 2500, function (s) { if (s) { n3Cap(s); NF423.px = s; NF423.pxAt = Date.now(); } if (cb) cb(s); }); }
function n3ProxyVod() { return !!(P.vod && pxCfg().on && PX.ok === true && NF423.cap); }
function n3Vod() { var s = NF423.px; return s && Date.now() - NF423.pxAt < 9000 ? s.vod || null : null; }
function n3File(url) { return String(url || "").replace(/^https?:\/\/[^\/]+/, "").replace(/\?.*$/, "").replace(/^\/(live|movie|series)\/[^\/]+\/[^\/]+\//, "/$1/*/*/"); }
function n3Same(v) { return !!v && (!v.file || v.file === n3File(P.curURL)); }
setTimeout(function () { if (pxCfg().on) n3Refresh(); }, 2500);
setInterval(function () { if (pxCfg().on && !P.open) n3Refresh(); }, 300000);

/* ---------- 1. small AVPlay buffer through a 4.20 proxy; no pause-refill while the proxy has plenty ---------- */
var _pbBufFor423 = pbBufFor;
pbBufFor = function (live) {
  var o = _pbBufFor423(live);
  if (!live && n3ProxyVod()) { var k = nf422Is4K(); o.play = k ? 8 : 6; o.resume = k ? 6 : 4; o.refill = 0; o.small = true; }
  return o;
};
var _pbRefill423 = pbRefill;
pbRefill = function (gen, sec) {
  if (n3ProxyVod() && pxIsOurs(P.curURL || "")) {
    var v = n3Vod();
    if (!v || v.state === "full" || v.ahead_s == null || v.ahead_s >= 30) { pdiag("refill-skip", v ? (v.ahead_s + "s " + v.state) : "proxy is the buffer"); return; }
    n3Reserve(v.state === "outage" ? "outage" : v.state === "paced" ? "paced" : nf422Is4K() ? "4k" : "thin"); return;
  }
  return _pbRefill423.apply(this, arguments);
};

/* ---------- 3. reserve build (pause on purpose while the proxy banks minutes) ---------- */
function n3Target(why) { var k = nf422Is4K(); return why === "outage" ? (k ? 45 : 30) : why === "paced" ? 45 : why === "4k" ? 40 : k ? 40 : 30; }
function n3Pause() { try { if (P.useAV) webapis.avplay.pause(); else $("video").pause(); } catch (e) {} }
function n3Play() { PB.lastMove = Date.now(); try { if (P.useAV) webapis.avplay.play(); else { var pr = $("video").play(); if (pr && pr.catch) pr.catch(function () {}); } } catch (e) {} }
function n3Reserve(why) {
  var R = NF423.res; if (R.on || !P.open) return false;
  n3Pause(); R.on = true; R.mode = "pause"; R.why = why; R.target = n3Target(why); R.start = Date.now(); R.lastAuto = Date.now(); R.nullSince = 0;
  pdiag("reserve", why + " target " + R.target + "s"); n3ResShow(); return true;
}
function n3ResDone(user) {
  var R = NF423.res; if (!R.on) return;
  var mode = R.mode; R.on = false; n3ResHide();
  pdiag("reserve-end", (user ? "ok-key " : "") + Math.round((Date.now() - R.start) / 1000) + "s");
  if (user) R.skipUntil = Date.now() + 300000;
  if (!P.open) return;
  if (mode === "pause") n3Play(); else if (mode === "hold") n3HoldEnd();
}
function n3Auto(v) {
  var R = NF423.res;
  if (!v || !n3Same(v) || !P.open || !P.vod || !P.started || NF423.hold || R.on || !NF423.cap || P.dead) return;
  if (v.state === "missing") return;
  if (Date.now() < R.skipUntil || Date.now() - R.lastAuto < 120000) return;
  var st = ""; try { st = P.useAV ? webapis.avplay.getState() : ($("video").paused ? "PAUSED" : "PLAYING"); } catch (e) {}
  if (st !== "PLAYING") return;
  var k4 = nf422Is4K(), low = v.ahead_s != null && v.ahead_s < (k4 ? 20 : 10);
  if (!low) return;
  if (v.state === "paced") n3Reserve("paced");
  else if (v.state === "outage") n3Reserve("outage");
  else if (k4 && v.ratio != null && v.ratio < 1.5) n3Reserve("4k");
}
function n3Tick() {
  if (!P.open || !P.vod || !pxIsOurs(P.curURL || "") || NF423.res.on) return;
  n3Refresh(function (s) { if (s && P.open) n3Auto(s.vod); });
}
setInterval(n3Tick, 5000);

/* ---------- 2. hold on trouble while the proxy is the problem, reopen once ---------- */
var _pbTrouble423 = pbTrouble;
pbTrouble = function (kind, why) {
  if (NF423.tq) return;   // already asking the proxy about this failure
  if (!P.open || !P.vod || !NF423.cap || !pxIsOurs(P.curURL || "") || NF423.hold || NF423.res.on && NF423.res.mode === "hold" || /ended/.test(kind || "")) return _pbTrouble423.apply(this, arguments);
  var at = 0; try { at = P.useAV ? (webapis.avplay.getCurrentTime() || 0) : $("video").currentTime * 1000; } catch (e) {}
  if (!(at > 0) && PB.goodT > 0) at = PB.goodT;
  if (!(at > 0) && P.resume > 0) at = P.resume + 2000;
  var args = arguments, me = this; NF423.tq = true;
  n3PxGet("/vod/hold?s=30", 2500, function (h) {
    NF423.tq = false;
    if (!P.open) return;
    var v = h && h.vod;
    if (v && v.state === "missing" && n3Same(v)) { n3Missing(); return; }
    if (h && h.vod === undefined && NF423.px && (NF423.px.missing || []).indexOf(n3File(P.curURL)) >= 0) { n3Missing(); return; }
    var thin = v && n3Same(v) && (v.state === "outage" || (v.state !== "full" && (v.ahead_s == null ? (v.ahead_mb || 0) < 16 : v.ahead_s < 8)));
    if (!thin) { _pbTrouble423.apply(me, args); return; }
    n3Hold(at, kind, why, v);
  });
};
function n3Hold(at, kind, why, v) {
  pdiag("hold", (kind || "") + " " + (why || "") + " at " + Math.round(at / 1000) + "s proxy " + v.state + " " + v.ahead_s + "s");
  ++PB.gen; clearTimeout(PB.rcT);
  if (at > 0) P.resume = Math.max(0, at - 2000);
  stopMedia(); pbBadge("");
  var R = NF423.res; NF423.hold = { at: at, t0: Date.now() };
  R.on = true; R.mode = "hold"; R.why = v.state === "outage" ? "outage" : "recover"; R.target = n3Target(R.why); R.start = Date.now(); R.v = v; R.vAt = Date.now(); R.nullSince = 0;
  n3ResShow();
}
function n3HoldEnd() {
  var H = NF423.hold; NF423.hold = null; if (!P.open || !H) return;
  pdiag("hold-reopen", Math.round((Date.now() - H.t0) / 1000) + "s at " + Math.round((P.resume || 0) / 1000) + "s");
  PB.tries = 0; playURL(P.urls[P.ui]);   // ONE reopen at the saved position
}

/* ---------- 4. missing title ---------- */
function n3Missing() {
  ++PB.gen; clearTimeout(PB.rcT); stopMedia(); pbBadge(""); PB.tries = 0; P.dead = true; NF423.missing = true;
  if (NF423.res.on) { NF423.res.on = false; NF423.hold = null; n3ResHide(); }
  pdiag("missing", n3File(P.curURL));
  osd("This title isn't available from the provider right now", "OK / BACK  exit", true);
}
var _startPlayback423 = startPlayback;
startPlayback = function () {
  NF423.missing = false; NF423.hold = null; if (NF423.res.on) { NF423.res.on = false; n3ResHide(); }
  NF423.res.skipUntil = 0; NF423.res.lastAuto = Date.now() - 100000;   // first automatic check about 20 s after the start
  var r = _startPlayback423.apply(this, arguments);
  try { n3EpOsd(); } catch (e) {}
  if (pxCfg().on && !NF423.ver) n3Refresh();
  return r;
};
var _closePlayer423 = closePlayer;
closePlayer = function () { var R = NF423.res; if (R.on) { R.on = false; n3ResHide(); } NF423.hold = null; NF423.missing = false; return _closePlayer423.apply(this, arguments); };
var _playerKey423 = playerKey;
playerKey = function (k) {
  if (NF423.res.on && k === "enter") { n3ResDone(true); return; }
  if (NF423.missing && (k === "enter" || k === "back")) { closePlayer(); return; }
  return _playerKey423.apply(this, arguments);
};
if (typeof spState === "function") { var _spState423 = spState; spState = function () { if (NF423.res.on || NF423.missing) return null; return _spState423.apply(this, arguments); }; }

/* ---------- 5. reserve-build display ---------- */
var N3SP = ["\u25D0", "\u25D3", "\u25D1", "\u25D2"], N3W = ["\u2581", "\u2582", "\u2583", "\u2584", "\u2585", "\u2586", "\u2587", "\u2588"];
function n3Esc(s) { return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"); }
function n3Pad(s, n) { s = String(s); while (s.length < n) s += " "; return s.length > n ? s.slice(0, n) : s; }
function n3Clock(sec) { sec = Math.max(0, Math.round(sec)); var m = Math.floor(sec / 60), s = sec % 60; return m + ":" + (s < 10 ? "0" : "") + s; }
function n3Pct(m) {
  if (m.full) return 100;
  if (m.ahead_s != null && m.target > 0) return Math.max(0, Math.min(100, Math.round(100 * m.ahead_s / m.target)));
  return null;
}
/* pure: model + frame -> [{c: css class, t: text}] per line; the tank is drawn on the right of lines 2..9 */
function n3SourceInfo(m) {
  var src = String((m && m.source) || "").toLowerCase();
  var pinned = !!(m && m.pinned);
  var db = (m && m.debrid) || (typeof NF423 === "object" && NF423.px && NF423.px.debrid) || null;
  var dbOn = !!(db && db.enabled);
  if (src === "real-debrid") return { key: "real-debrid", label: "Real-Debrid", node: "REAL-DEBRID", debrid: "engaged", debridText: "Debrid Engaged" };
  if (pinned || src === "local" || src === "downloaded") return { key: "local", label: "Local (NAS)", node: "LOCAL NAS", debrid: "local", debridText: "Downloaded" };
  if (src === "live") return { key: "live", label: "Live TV", node: "LIVE TV", debrid: "none", debridText: "Live" };
  if (src === "upstream") return { key: "iboostv", label: "iBoostv", node: "IBOOSTV", debrid: dbOn ? "fallback" : "off", debridText: dbOn ? "Debrid Fallback" : "Debrid Off" };
  return { key: "provider", label: "iBoostv", node: "PROVIDER", debrid: dbOn ? "fallback" : "off", debridText: dbOn ? "Debrid Standby" : "Debrid Off" };
}
function n3ResModel() {
  var R = NF423.res, v = R.v || {}, title = String(P.title || "").replace(/\s+/g, " ");
  return { title: title, why: R.why, mode: R.mode, target: R.target, ahead_s: v.ahead_s, stored_mb: v.stored_mb, ahead_mb: v.ahead_mb, ratio: v.ratio, eta_s: v.eta_s, intake: v.intake_mbps, br: v.bitrate_mbps || v.play_mbps,
    state: v.state, full: v.state === "full", at: P.resume || 0, since: Math.round((Date.now() - R.start) / 1000), outage_s: v.outage_s || 0,
    source: v.source || "", pinned: !!v.pinned, debrid: (NF423.px && NF423.px.debrid) || null };
}
function n3ResLines(m, f) {
  var W = 50, pct = n3Pct(m), lv = pct == null ? ((f % 48) / 48) * 0.35 : pct / 100, rows = 6, filled = Math.floor(lv * rows + 1e-9), frac = lv * rows - filled;
  function tankRow(r) {   // r: 0 top .. rows-1 bottom
    var level = rows - 1 - r, s = "";
    if (level < filled) return "\u2588\u2588\u2588\u2588\u2588\u2588\u2588\u2588";
    if (level > filled) return "        ";
    for (var c = 0; c < 8; c++) { var h = frac * 8 + Math.sin((c + f * 0.55) * 0.9) * 1.6; var i = Math.round(h); s += i <= 0 ? " " : N3W[Math.min(7, i - 1)]; }
    return s;
  }
  var why = { paced: "provider is pacing this title \u2013 banking extra minutes", outage: "provider dropped out \u2013 holding your spot" + (m.at > 0 ? " at " + fmtTime(m.at) : ""),
    "4k": "4K on a slow provider \u2013 filling a deeper reserve", thin: "thin cushion \u2013 topping up the reserve", recover: "player hiccup \u2013 refilling before it resumes" + (m.at > 0 ? " at " + fmtTime(m.at) : "") }[m.why] || "building a bigger buffer";
  var si = n3SourceInfo(m);
  var seg1 = Math.max(10, 14 - Math.max(0, si.node.length - 8)), seg2 = 8, sp1 = m.state === "outage" ? 0 : Math.max(0.35, Math.min(2.5, m.ratio || 1)), p1 = "", p2 = "";
  for (var i = 0; i < seg1; i++) { var ph = (i - f * sp1 * 0.5) % 5; if (ph < 0) ph += 5; p1 += m.state === "outage" ? (i % 4 === 1 ? "\u00D7" : "\u2504") : (ph < 1 ? "\u25AA" : "\u2550"); }
  for (var j = 0; j < seg2; j++) { var ph2 = (j - f * 0.5) % 4; if (ph2 < 0) ph2 += 4; p2 += (m.mode === "hold" || m.mode === "pause") ? (j === seg2 - 1 ? "\u2016" : "\u2550") : (ph2 < 1 ? "\u25AA" : "\u2550"); }
  var resv = m.ahead_s != null ? (m.ahead_s >= 90 ? (m.ahead_s / 60).toFixed(1) + " min" : Math.round(m.ahead_s) + " s") + " ahead" : (m.ahead_mb != null ? Math.round(m.ahead_mb) + " MB ahead" : "measuring\u2026");
  var disk = m.stored_mb != null ? (m.stored_mb >= 1024 ? (m.stored_mb / 1024).toFixed(2) + " GB" : Math.round(m.stored_mb) + " MB") + " on disk" : "";
  var speed = m.ratio != null ? m.ratio.toFixed(1) + "\u00D7 playback" + (m.intake != null && m.br ? "  (" + (+m.intake).toFixed(1) + " in / " + (+m.br).toFixed(1) + " Mb/s)" : "") : (m.state === "outage" ? "provider offline \u2013 retrying" : "measuring\u2026");
  var eta = m.full ? "reserve full" : pct != null && pct >= 100 ? "target reached" : m.eta_s != null ? "ETA " + n3Clock(m.eta_s) : m.state === "outage" ? "waiting for the provider (" + n3Clock(m.outage_s || m.since) + ")" : "ETA \u2026";
  var L = [];
  L.push([{ c: "sp", t: N3SP[Math.floor(f / 2) % 4] }, { c: "", t: " " }, { c: "hd", t: "nickflix" }, { c: "dim", t: " \u25B8 " }, { c: "rb", t: "reserve build" }, { c: "dim", t: "  \u00B7 " }, { c: "ti", t: m.title.length > 40 ? m.title.slice(0, 39) + "\u2026" : m.title }]);
  L.push([{ c: "dim", t: "  " + why }]);
  var left = [
    [{ c: "dim", t: "  source   " }, { c: si.debrid === "engaged" ? "ok" : "v", t: si.label }, { c: "dim", t: "  \u00B7  " + si.debridText }],
    [{ c: "nd", t: "  " + si.node + " " }, { c: m.state === "outage" ? "pw" : "pp", t: p1 + "\u25B6" }, { c: "nd", t: " NAS spool " }, { c: "pp", t: p2 + "\u25B6" }, { c: "nd", t: " TV" }],
    [],
    [{ c: "dim", t: "  reserve  " }, { c: "v", t: resv }, { c: "dim", t: disk ? "  \u00B7  " + disk : "" }],
    [{ c: "dim", t: "  speed    " }, { c: "v", t: speed }],
    [{ c: "dim", t: "  target   " }, { c: "v", t: n3Clock(m.target) }, { c: "dim", t: "  \u00B7  " }, { c: "eta", t: eta }],
    [],
    [{ c: "ok", t: "  \u25B8 Press OK to play now" }]
  ];
  var tank = ["\u256D\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u256E"]; for (var r = 0; r < rows; r++) tank.push("\u2502" + tankRow(r) + "\u2502"); tank.push("\u2570\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u256F");
  for (var k = 0; k < left.length; k++) {
    var txt = left[k].map(function (x) { return x.t; }).join(""), pad = n3Pad("", Math.max(0, W + 12 - txt.length));
    var row = left[k].concat([{ c: "", t: pad }, { c: "tk", t: tank[k] || "" }]);
    if (k === left.length - 1) row.push({ c: "pc", t: "  " + (pct == null ? " ..." : ("  " + pct).slice(-3) + "%") });
    L.push(row);
  }
  var hx = ""; for (var b = 0; b < 21; b++) { var x = (Math.imul(b + f * 3 + 7, 2654435761) >>> 24) ^ (b * 37 & 255); hx += (x < 16 ? "0" : "") + x.toString(16) + " "; }
  L.push([{ c: "hx", t: "  " + hx }]);
  return L;
}
function n3ResText(m, f) { return n3ResLines(m, f).map(function (l) { return l.map(function (x) { return x.t; }).join(""); }).join("\n"); }
function n3ResEl() {
  var e = NF423.res.el; if (e) return e;
  e = document.createElement("pre"); e.id = "nfres"; e.className = "off"; ($("player") || document.body).appendChild(e); NF423.res.el = e; return e;
}
function n3ResRender() {
  var R = NF423.res, e = n3ResEl(), L = n3ResLines(n3ResModel(), R.f);
  e.innerHTML = L.map(function (l) { return l.map(function (x) { return x.c ? '<span class="' + x.c + '">' + n3Esc(x.t) + "</span>" : n3Esc(x.t); }).join(""); }).join("\n");
}
function n3ResPoll() {
  var R = NF423.res; if (R.busy) return; R.busy = true;
  n3PxGet("/vod/hold?s=30", 2500, function (h) {
    R.busy = false; if (!R.on) return;
    var v = h && h.vod;
    if (v && v.state === "missing") { n3Missing(); return; }
    if (v) { R.v = v; R.vAt = Date.now(); R.nullSince = 0; NF423.px = NF423.px || {}; } else if (!R.nullSince) R.nullSince = Date.now();
    var el = (Date.now() - R.start) / 1000, done = false;
    if (v && (v.state === "full" || (v.ahead_s != null && v.ahead_s >= R.target) || (v.ahead_s == null && v.ahead_mb != null && v.ahead_mb >= (nf422Is4K() ? 160 : 60)))) done = true;
    if (el > (R.mode === "hold" ? 600 : 360)) done = true;
    if (R.nullSince && Date.now() - R.nullSince > 20000) done = true;
    if (done) n3ResDone(false);
  });
}
function n3ResTick() {
  var R = NF423.res; if (!R.on || !P.open) { n3ResHide(); return; }
  R.f++; if (R.f % 12 === 1) n3ResPoll();
  n3ResRender();
}
function n3ResShow() {
  var R = NF423.res, e = n3ResEl(); R.f = 0; e.className = ""; document.body.classList.add("nfres-on");
  try { osd("", null, true); } catch (x) {}
  clearInterval(R.t); R.t = setInterval(n3ResTick, 125); n3ResTick();
}
function n3ResHide() {
  var R = NF423.res; clearInterval(R.t); R.t = null;
  if (R.el) { R.el.className = "off"; R.el.innerHTML = ""; } document.body.classList.remove("nfres-on");
}

/* ---------- 7. episode titles + descriptions ---------- */
function n3EpDescOn() { var v = lsGet("nf_epdesc", null); return v === null || v === undefined ? true : !!v; }
function n3EpPlot(e) {
  var i = (e && e.info) || {}, t = String(i.plot || i.overview || i.description || e.plot || e.description || "").replace(/\s+/g, " ").trim();
  if (t.length > 170) { t = t.slice(0, 168); t = t.slice(0, Math.max(100, t.lastIndexOf(" "))) + "\u2026"; }
  return t;
}
function n3EpById(id) { if (!window.D || !D.eps) return null; for (var s in D.eps) { var a = D.eps[s] || []; for (var i = 0; i < a.length; i++) if (String(a[i].id) === String(id)) return a[i]; } return null; }
var _renderDetails423 = renderDetails;
renderDetails = function () {
  var r = _renderDetails423.apply(this, arguments);
  try {
    if (D.item && D.item.t === "series" && D.season && D.eps[D.season]) {
      var on = n3EpDescOn(), rows = $("d-body").querySelectorAll(".ep"), eps = D.eps[D.season];
      for (var i = 0; i < rows.length && i < eps.length; i++) {
        var b = rows[i], et = b.querySelector(".et"); if (!et || b.querySelector(".ep-tx")) continue;
        var tx = ce("div", "ep-tx"); b.insertBefore(tx, et); tx.appendChild(et);
        var d = on ? n3EpPlot(eps[i]) : ""; if (d) { tx.appendChild(ce("div", "ep-desc", d)); b.classList.add("ep-hasdesc"); }
      }
      lnFocus(D.ln);
    }
  } catch (e) {}
  return r;
};
function n3EpOsd() {
  var el = $("osd-epg"); if (!el || !P.vod) return;
  el.classList.remove("ep-osd"); el.textContent = "";
  if (!P.ep || !n3EpDescOn()) return;
  var e = n3EpById(P.ep.id), d = e ? n3EpPlot(e) : "";
  if (d) { el.textContent = d; el.classList.add("ep-osd"); }
}
var _stApp423 = stApp;
stApp = function (inner, ln) {
  _stApp423.apply(this, arguments);
  inner.appendChild(ce("div", "s-sec", "Shows"));
  stRow(inner, ln, { key: "tog:epdesc", ic: "\uD83D\uDCDD", t: "Episode descriptions", d: "Show a short description under each episode title in a show's episode list, and when an episode starts.", get: n3EpDescOn, set: function (v) { lsSet("nf_epdesc", !!v); } });
};

/* ---------- 6. profile stats: scroll + personality, badges, fun facts ---------- */
function n3Persona(s) {
  var t = s.types || {}, tot = s.sec || 0, mv = t.movies || 0, sh = t.series || 0, lv = t.live || 0, g = Object.keys(s.gen || {}).length;
  if (tot < 1800) return { ic: "\uD83C\uDF31", t: "Fresh Popcorn", d: "Just getting started \u2013 every minute teaches NickFlix your taste." };
  if (lv > 0.5 * tot) return { ic: "\uD83D\uDCE1", t: "Channel Surfer", d: "Live TV is your happy place \u2013 " + Math.round(100 * lv / tot) + "% of your time." };
  if (sh > 0.5 * tot) return { ic: "\uD83C\uDF7F", t: "Binge Captain", d: "Shows rule your screen \u2013 " + Math.round(100 * sh / tot) + "% episodes, " + Math.round(100 * mv / tot) + "% movies." };
  if (mv > 0.5 * tot) return { ic: "\uD83C\uDFAC", t: "Cinephile", d: "Movies first \u2013 " + Math.round(100 * mv / tot) + "% of everything you watch." };
  if (g >= 8) return { ic: "\uD83E\uDDED", t: "Genre Explorer", d: "You have tried " + g + " genres and counting." };
  return { ic: "\uD83C\uDF9B\uFE0F", t: "Remote Maestro", d: "A perfectly balanced mix of live TV, shows and movies." };
}
function n3Badges(s) {
  var t = s.types || {}, h = (s.sec || 0) / 3600, ti = Object.keys(s.titles || {}).length, g = Object.keys(s.gen || {}).length, l = (PD.list || []).length;
  function b(ic, name, cur, need, unit) { return { ic: ic, t: name, ok: cur >= need, p: Math.min(1, cur / need), d: cur >= need ? "unlocked" : (unit === "h" ? cur.toFixed(1) : Math.floor(cur)) + " / " + need + (unit === "h" ? " h" : "") }; }
  return [b("\u25B6\uFE0F", "First Play", (s.sec || 0) > 0 ? 1 : 0, 1), b("\u23F1\uFE0F", "10-Hour Club", h, 10, "h"), b("\uD83D\uDCAF", "Century", h, 100, "h"),
    b("\uD83E\uDDED", "Explorer", g, 5), b("\uD83D\uDCDA", "Collector", ti, 25), b("\uD83D\uDCCC", "List Builder", l, 10),
    b("\uD83D\uDCFA", "Live Wire", (t.live || 0) / 3600, 5, "h"), b("\uD83C\uDF9E\uFE0F", "Series Slayer", (t.series || 0) / 3600, 20, "h"), b("\uD83C\uDFAC", "Movie Buff", (t.movies || 0) / 3600, 10, "h")];
}
function n3Facts(s) {
  var h = (s.sec || 0) / 3600, out = [];
  if (h < 0.05) return ["Press play on anything \u2013 the fun facts start counting right away."];
  out.push("\uD83C\uDF7F \u2248 " + Math.max(1, Math.round(h * 60 / 110)) + " feature films back to back (" + h.toFixed(1) + " h)");
  out.push("\u2708\uFE0F \u2248 " + (h / 4.6).toFixed(1) + " flights Vancouver \u2192 Toronto");
  out.push("\uD83D\uDC15 \u2248 " + Math.round(h * 2) + " walks with Balu (30 min each)");
  var tg = topN(s.gen || {}, 1); if (tg.length) out.push("\uD83C\uDFC6 Favourite genre: " + tg[0]);
  return out;
}
var _renderProfilePage423 = renderProfilePage;
renderProfilePage = function () {
  var r = _renderProfilePage423.apply(this, arguments);
  try {
    var box = $("profile-inner"), ln = PS.ln, s = PD.stats || {}, hd = box.querySelector(".pp-hd"), bl = box.querySelector(".s-line");
    box.classList.add("pp423");
    var pe = n3Persona(s), card = ce("div", "pp-persona");
    card.appendChild(ce("div", "pp-pic", pe.ic)); var pt = ce("div", "pp-ptx"); pt.appendChild(ce("div", "pp-pt", pe.t)); pt.appendChild(ce("div", "pp-pd", pe.d)); card.appendChild(pt);
    if (hd && hd.nextSibling) box.insertBefore(card, hd.nextSibling); else box.appendChild(card);
    var bg = ce("div", "pp-badges"), BS = n3Badges(s), got = 0;
    BS.forEach(function (x) { if (x.ok) got++; var c = ce("div", "pp-badge" + (x.ok ? " on" : "")); c.appendChild(ce("div", "pp-bi", x.ic)); c.appendChild(ce("div", "pp-bn", x.t)); var m = ce("div", "pp-bm"); var fl = ce("div"); fl.style.width = Math.round(100 * x.p) + "%"; m.appendChild(fl); c.appendChild(m); c.appendChild(ce("div", "pp-bd", x.d)); bg.appendChild(c); });
    var bw = ce("div", "pp-sec423"); bw.appendChild(ce("div", "s-sec", "Badges  \u00B7  " + got + " / " + BS.length + " unlocked")); bw.appendChild(bg);
    var fw = ce("div", "pp-sec423"); fw.appendChild(ce("div", "s-sec", "Fun facts")); n3Facts(s).forEach(function (t) { fw.appendChild(ce("div", "pp-fact", t)); });
    var tiles = box.querySelector(".pp-tiles"), cols = box.querySelector(".pp-cols"), learn = box.querySelector(".pp-learn");
    if (cols) { box.insertBefore(bw, cols); box.insertBefore(fw, cols); } else { box.appendChild(bw); box.appendChild(fw); }
    /* every section is a stop for the remote: up / down scrolls smoothly through the whole page */
    var stops = [card, tiles, bw, fw, cols, learn].filter(function (x) { return !!x; });
    stops.forEach(function (el) { el.classList.add("pp-stop"); lnAdd(ln, el, [el], { dy: -40 }); });
    /* bars grow in (CSS transition) */
    var bars = box.querySelectorAll(".pp-bt div, .pp-bm div");
    for (var i = 0; i < bars.length; i++) { bars[i].setAttribute("data-w", bars[i].style.width); bars[i].style.width = "0%"; }
    setTimeout(function () { for (var j = 0; j < bars.length; j++) bars[j].style.width = bars[j].getAttribute("data-w"); }, 60);
    var gb = box.querySelectorAll(".pp-bt div"); for (var k = 0; k < gb.length; k++) gb[k].classList.add("g" + (k % 6));
    lnFocus(ln);
  } catch (e) {}
  return r;
};

/* ---------- 8. 4.23: correct time left while paused ----------
   Found: (a) the pause bar used SC.dur, the duration saved by the LAST scrub, even in a later title or after AVPlay had
   refined it, so "time left" came from another title; (b) AVPlay can report 0 or a stale getCurrentTime() while PAUSED
   (and right after a seek while paused), so the time left jumped to the full length or back to the old spot; (c) progressive
   MKV through a proxy can report a duration estimated from the bitrate (0, or far off the real runtime).
   Fix: one position/duration source (n3Times) for the pause bar, scrubbing and saved progress: the position is frozen at the
   moment of pause (moved only by a seek), the duration is the player's when it is plausible, else the catalogue runtime. */
var N3T = { pz: -1, pinSeen: 0, last: -1, lastAt: 0, md: 0, d: 0 };
function n3ParseDur(v) {
  if (v == null || v === "") return 0;
  if (typeof v === "string" && v.indexOf(":") >= 0) { var p = v.split(":").map(Number), s = 0; for (var i = 0; i < p.length; i++) s = s * 60 + (p[i] || 0); return s * 1000; }
  var n = +v; if (!(n > 0)) return 0;
  return n > 100000 ? n : n * 1000;        // seconds (catalogue) vs ms
}
function n3MetaDur() {
  try {
    if (P.ep) {
      var f = P.series && P.flatIdx >= 0 ? P.series[P.flatIdx] : null, md = f ? n3ParseDur(f.dur) : 0;
      if (!md && typeof D !== "undefined" && D.eps) for (var s in D.eps) (D.eps[s] || []).forEach(function (e) { if (!md && String(e.id) === String(P.ep.id) && e.info) md = n3ParseDur(e.info.duration_secs || e.info.duration); });
      return md;
    }
    return P.item && P.item.t === "movies" ? n3ParseDur(P.item.dur) : 0;
  } catch (e) { return 0; }
}
function n3PickDur(d, t) {
  var md = N3T.md;
  var ok = d > 60000 && isFinite(d) && d >= t;
  if (ok && md > 0 && (d > md * 1.6 || d < md * 0.6)) ok = false;   // estimate far off the real runtime (or a different file)
  if (ok) { N3T.d = d; return d; }
  if (md > 0 && md >= t) return md;
  return N3T.d > t ? N3T.d : Math.max(d || 0, md || 0, t);
}
var _curTimes423 = curTimes;
curTimes = function () {
  var c = _curTimes423();
  if (!P.open || !P.vod) return c;
  var paused = false; try { paused = P.useAV ? webapis.avplay.getState() === "PAUSED" : !!($("video").paused && !$("video").ended); } catch (e) {}
  if (typeof SC !== "undefined" && SC.pinUntil && SC.pinUntil !== N3T.pinSeen && SC.pinPos >= 0) { N3T.pinSeen = SC.pinUntil; N3T.last = SC.pinPos; N3T.lastAt = Date.now(); if (paused) N3T.pz = SC.pinPos; }
  if (paused) {
    if (N3T.pz < 0) N3T.pz = c.t > 0 ? c.t : Math.max(0, N3T.last);      // freeze at the moment of pause
    c.t = N3T.pz;
  } else {
    N3T.pz = -1;
    if (c.t > 0) { N3T.last = c.t; N3T.lastAt = Date.now(); } else if (N3T.last > 0 && c.playing === false && Date.now() - N3T.lastAt < 15000) c.t = N3T.last;
  }
  c.d = n3PickDur(c.d, c.t);
  return c;
};
function n3TimesReset() { N3T.pz = -1; N3T.pinSeen = (typeof SC !== "undefined" ? SC.pinUntil : 0) || 0; N3T.last = -1; N3T.lastAt = 0; N3T.d = 0; N3T.md = n3MetaDur(); if (typeof SC !== "undefined") SC.dur = 0; }
var _startPlayback423t = startPlayback;
startPlayback = function () { var r = _startPlayback423t.apply(this, arguments); n3TimesReset(); if (P.resume > 0) N3T.last = P.resume; return r; };
if (typeof scDraw === "function") {
  var _scDraw423 = scDraw;
  scDraw = function () { if (!SC.on) SC.dur = 0; return _scDraw423.apply(this, arguments); };   // the pause bar always uses the current title's duration
}
