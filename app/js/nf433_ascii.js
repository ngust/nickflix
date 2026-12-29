/* NickFlix 4.34.0 - simplified startup loader: satellite dish beaming to a retro TV (t396u-t401u).
   Same hooks, timer (8 fps) and state logic as 4.22. A clean, floating overlay on a semi-transparent dark scrim:
   a small NICKFLIX wordmark, ONE animated ASCII cartoon (satellite dish beaming signal waves to a retro CRT TV),
   a braille spinner + stage + title line, ONE Claude Code / npm style progress bar with a travelling shimmer
   (sweeping pulse while the stream opens), and one muted line with the source and key numbers.
   No frames, no box borders, no telemetry tables. Pure <pre> text + spans; no canvas, filters, blur or shadows.
   Every glyph used is in the bundled NFMono font (4.33 adds the 10 braille spinner frames). */
"use strict";
(function () {
  if (typeof spRender !== "function" || typeof NF422 !== "object") return;
  var SPIN = typeof SPF !== "undefined" ? SPF : ["\u25CF"];
  function len(segs) { var n = 0; for (var i = 0; i < segs.length; i++) n += segs[i].t.length; return n; }
  function cut(s, n) { s = String(s == null ? "" : s); return s.length > n ? s.slice(0, Math.max(0, n - 1)) + "\u2026" : s; }
  function pad2(n) { n = Math.max(0, Math.floor(+n || 0)); return (n < 10 ? "0" : "") + n; }
  function S(c, t) { return { c: c, t: String(t) }; }
  function html(lines) {
    /* 4.35.0: every line is its own white-space:pre block row. Art rows carry a fixed 60ch width and the bar row a fixed
       width too, so a long text line can never re-centre or reflow the cartoon, and rows stay a fixed grid. */
    return lines.map(function (l) {
      var body = l.segs.map(function (x) { return x.c ? '<span class="' + x.c + '">' + spEsc(x.t) + "</span>" : spEsc(x.t); }).join("");
      return '<div class="nl' + (l.k ? " " + l.k : "") + '">' + (body || " ") + "</div>";
    }).join("");
  }
  function rep(ch, n) { return n > 0 ? new Array(n + 1).join(ch) : ""; }

  /* ---------- title / metadata ---------- */
  function meta() {
    var it = P.item || {}, o = { type: "MOVIE", title: "", sub: "", year: "" };
    var title = String(P.title || it.n || "").replace(/\s+/g, " ").trim();
    if (!P.vod || it.t === "live") {
      o.type = "LIVE"; o.title = title;
      try { var e = $("osd-epg"); var tx = e ? String(e.textContent || "") : ""; var m = tx.match(/Now:\s*(.+?)(?:\s*\(until[^)]*\))?(?:\s{2,}Next|$)/); if (m) o.sub = m[1].trim(); } catch (x) {}
    } else if (P.ep) {
      o.type = "SERIES";
      o.title = (typeof n4ShowName === "function" ? n4ShowName(it.n || "") : "") || it.n || title.split("  \u2022  ")[0];
      var et = ""; try { var ep = typeof n3EpById === "function" ? n3EpById(P.ep.id) : null; et = ep && typeof epTitle === "function" ? epTitle(ep) : (P.ep.title || ""); } catch (x2) {}
      et = String(et || "").replace(/\.(mkv|mp4|avi|ts)$/i, "");
      o.sub = "S" + pad2(P.ep.s) + "E" + pad2(P.ep.e) + (et && !/^Episode \d*$/i.test(et) && et.indexOf(o.title) < 0 ? " \u00B7 " + et : "");
    } else {
      o.type = it.nas ? "MY MEDIA" : "MOVIE";
      var ym = title.match(/[\[(]\s*((?:19|20)\d\d)\s*[\])]/); o.year = String(it.y || (ym ? ym[1] : "")).slice(0, 4);
      o.title = title.replace(/\s*[\[(]\s*(?:19|20)\d\d\s*[\])]\s*$/, "");
      if (it.genre) o.sub = String(it.genre).split(/\s*,\s*/).slice(0, 2).join(" / ");
    }
    return o;
  }
  function streamSpec() {
    var u = String(P.curURL || (P.urls && P.urls[P.ui]) || ""), t = String(P.title || ""), bits = [];
    var r = /\b(4K|UHD|2160p?)\b/i.test(t) ? "4K UHD" : /\b1080p?\b/i.test(t) ? "1080p" : /\b720p?\b/i.test(t) ? "720p" : "";
    var c = "";
    try {
      if (P.useAV && window.webapis && webapis.avplay && webapis.avplay.getCurrentStreamInfo) {
        var cs = webapis.avplay.getCurrentStreamInfo() || [];
        for (var i = 0; i < cs.length; i++) if (String(cs[i].type).toUpperCase() === "VIDEO") {
          var x = {}; try { x = JSON.parse(cs[i].extra_info || "{}"); } catch (e1) {}
          var h = +x.Height || 0, w = +x.Width || 0;
          if (h >= 2000 || w >= 3800) r = "4K UHD " + w + "x" + h; else if (h) r = h + "p " + w + "x" + h;
          if (x.fourCC) c = String(x.fourCC).toUpperCase();
        }
      }
    } catch (e) {}
    var ext = (u.match(/\.([a-z0-9]{2,4})(?:\?|$)/i) || [])[1] || "";
    if (r) bits.push(r);
    if (ext) bits.push(ext.toUpperCase());
    if (c) bits.push(c);
    if (/\b(HEVC|H\.?265|X265)\b/i.test(t) && !c) bits.push("HEVC"); else if (/\b(H\.?264|X264)\b/i.test(t) && !c) bits.push("H.264");
    if (/\bHDR10?\+?\b/i.test(t)) bits.push("HDR");
    if (/\bDV|DOLBY VISION\b/i.test(t)) bits.push("DOLBY VISION");
    return bits.join(" \u00B7 ");
  }

  /* ---------- source / debrid ---------- */
  function source(px, fresh) {
    var ours = false; try { ours = pxIsOurs(P.curURL || ""); } catch (e) {}
    var proxyOn = false; try { proxyOn = !!pxCfg().on; } catch (e2) {}
    var v = fresh && px && px.vod && P.vod ? px.vod : null, db = (fresh && px && px.debrid) || null;
    var ver = (px && px.version) || (typeof NF423 === "object" && NF423.ver) || "";
    var o = { ours: ours, ver: ver, key: "", label: "", node: "", cls: "v", db: "", dbCls: "dim", host: "" };
    o.host = ours ? "QNAP " + nf422PxBase().replace(/^https?:\/\//, "") : proxyOn ? "provider direct (proxy bypassed)" : "provider direct";
    if (!P.vod) { o.key = "live"; o.label = ours ? "LIVE FEED via QNAP" : "LIVE FEED (direct)"; o.node = "LIVE FEED"; o.cls = "lv"; o.db = "n/a for live TV"; return o; }
    if (!ours) { o.key = "direct"; o.label = "IBOOSTV VOD (direct)"; o.node = "IBOOSTV"; o.cls = "ib"; o.db = proxyOn ? "proxy bypassed" : "home proxy off"; return o; }
    if (v && v.pinned) { o.key = "local"; o.label = "LOCAL DOWNLOAD"; o.node = "LOCAL NAS"; o.cls = "lc"; o.db = "Download Ahead copy on the NAS \u00B7 no upstream needed"; return o; }
    if (v && v.source === "real-debrid") { o.key = "rd"; o.label = "REAL-DEBRID CDN"; o.node = "REAL-DEBRID"; o.cls = "rd"; o.db = "HIT \u00B7 streaming from the Real-Debrid CDN"; o.dbCls = "rd"; return o; }
    if (v && v.source === "upstream") {
      o.key = "ib"; o.label = "IBOOSTV VOD"; o.node = "IBOOSTV"; o.cls = "ib";
      if (db && db.enabled) { o.db = "FALLBACK \u00B7 no cached Real-Debrid copy, using iBoostv"; o.dbCls = "eta"; }
      else { o.db = db ? "OFF \u00B7 Real-Debrid not configured" : "upstream iBoostv"; o.dbCls = "dim"; }
      return o;
    }
    o.key = "wait"; o.label = "RESOLVING\u2026"; o.node = "SOURCE"; o.cls = "dim";
    o.db = db ? (db.enabled ? "STANDBY \u00B7 checking Real-Debrid" : "OFF \u00B7 Real-Debrid not configured") : "waiting for proxy stats";
    return o;
  }

  function mb(x) { x = +x || 0; return x >= 1024 ? (x / 1024).toFixed(2) + " GB" : (x >= 100 ? Math.round(x) : x.toFixed(1)) + " MB"; }
  function secs(x) { x = Math.round(+x || 0); return x >= 90 ? Math.floor(x / 60) + "m" + pad2(x % 60) + "s" : x + " s"; }

/* ---------- satellite dish  ->  retro TV cartoon (9 rows x 60 cols) ----------
   Static silhouette: a dish tilted up-right with its feed arm + beacon, and a retro CRT set with rabbit-ear
   antennas, side tuner knobs and a little screen. Animated per frame: beacon blink, signal waves + packets
   travelling left -> right, a bright leading pulse, ears / knobs sparking as the signal arrives, and a
   shimmering "N I C K" (or live mini signal bars) on the TV screen. */
var CW = 60, CH = 9;
var ART = [
    "       \u2584\u2584\u2580\u2580                                 \\     /",
    "    \u2584\u2588\u2580\u2580  \u2584\u25CF                                 \\   /",
    "  \u2584\u2588\u2580    \u2584\u2580                                   \\ /",
    " \u2590\u2588\u2580   \u2584\u2580                                  \u2584\u2584\u2584\u2584\u2588\u2584\u2584\u2584\u2584\u2584\u2584\u2584\u2584\u2584\u2584",
    " \u2590\u2588  \u2584\u2580                                    \u2588 \u259B\u2580\u2580\u2580\u2580\u2580\u2580\u2580\u2580\u2580\u259C \u2588 \u25CF",
    " \u2590\u2588 \u2580                                      \u2588 \u258C         \u2590 \u2588 \u25CF",
    "  \u2580\u2588\u2584                                      \u2588 \u2599\u2584\u2584\u2584\u2584\u2584\u2584\u2584\u2584\u2584\u259F \u2588",
    "    \u2580\u2580\u2588\u2584\u2584\u2584                                  \u2580\u2580\u2580\u2580\u2580\u2580\u2588\u2580\u2580\u2580\u2580\u2580\u2580",
    "      \u2584\u259F\u2588\u2599\u2584                                     \u2584\u2588\u2588\u2588\u2584"
  ];
var DISH_END = 13, WAVE_X0 = 15, WAVE_X1 = 40, TV_X0 = 43;
var SCREEN = [47, 49, 51, 53];                 /* columns of the 4 screen cells on row 5 */
function cartoon(f, pct) {
  var g = [], y, x;
  for (y = 0; y < CH; y++) { var r = []; for (x = 0; x < CW; x++) { var ch = ART[y].charAt(x) || " "; r.push([ch, ch === " " ? "" : "dsh"]); } g.push(r); }
  function put(x, y, ch, c) { if (x >= 0 && x < CW && y >= 0 && y < CH) g[y][x] = [ch, c]; }
  /* TV body in a soft silver, ears in accent */
  for (y = 3; y < CH; y++) for (x = TV_X0; x < CW; x++) if (g[y][x][0] !== " ") g[y][x][1] = "tvb";
  for (x = TV_X0; x < CW; x++) if (g[3][x][0] === "\u2588") g[3][x][1] = "tve";
  var arrive = (f % 8) >= 6;                   /* the leading pulse reaches the antennas */
  g[0][44][1] = g[0][50][1] = g[1][45][1] = g[1][49][1] = g[2][46][1] = g[2][48][1] = arrive ? "spk" : "ear";
  /* dish: silver bowl, accent feed arm, blinking beacon */
  for (y = 0; y < CH; y++) for (x = 0; x <= DISH_END; x++) if (g[y][x][0] !== " ") g[y][x][1] = "dsh";
  [[10, 1], [9, 2], [7, 3], [5, 4], [4, 5]].forEach(function (p) { put(p[0], p[1], g[p[1]][p[0]][0], "arm"); });
  put(11, 1, "\u25CF", f % 4 < 2 ? "bcn" : "arm");
  /* signal waves travelling left -> right: ))) groups, drifting packets, bright leading pulse */
  var span = WAVE_X1 - WAVE_X0 + 1, lead = WAVE_X0 + ((f * 2) % (span + 6)) - 3;
  for (y = 3; y <= 4; y++) {
    for (x = WAVE_X0; x <= WAVE_X1; x++) {
      var ph = ((x - f * 2) % 9 + 9) % 9, ch = " ", c = "wv";
      if (ph < 3) { ch = ")"; c = ph === 2 ? "wv2" : "wv"; }
      else if (ph === 6) { ch = "\u00B7"; c = "wv2"; }
      var dl = lead - x;
      if (dl >= 0 && dl < 3 && ch !== " ") c = dl === 0 ? "spk" : "wv3";
      if (ch !== " ") put(x, y, ch, c);
    }
    if (lead >= WAVE_X0 && lead + 1 <= WAVE_X1 + 2) put(lead + 1, y, "\u25B8", "spk");
  }
  /* knobs spark as the signal lands */
  put(59, 4, "\u25CF", arrive ? "spk" : "knob"); put(59, 5, "\u25CF", (f % 8) === 7 ? "spk" : "knob");
  /* TV screen: shimmering N I C K, with mini signal bars flickering in between shimmer passes */
  var mode = Math.floor(f / 12) % 3, pos = (f % 12) - 2;
  for (var k = 0; k < 4; k++) {
    var sx = SCREEN[k], ch2, c2;
    if (mode === 2) {                          /* mini signal bars, taller as the buffer fills */
      var lvl = pct == null ? (1 + ((k + Math.floor(f / 2)) % 4)) : Math.max(1, Math.min(4, Math.ceil(pct / 25) - (3 - k) + 1));
      ch2 = ["\u2581", "\u2583", "\u2585", "\u2588"][lvl - 1]; c2 = "scr";
    } else {
      ch2 = "NICK".charAt(k); var d = Math.abs(k - pos);
      c2 = d === 0 ? "spk" : d === 1 ? "scr2" : "scr";
    }
    put(sx, 5, ch2, c2);
  }
  return g.map(function (r) {
    var segs = [], cur = null;
    for (var x = 0; x < r.length; x++) { var c = r[x][1]; if (!cur || cur.c !== c) { cur = S(c, ""); segs.push(cur); } cur.t += r[x][0]; }
    var n = len(segs); if (n < CW) segs.push(S("", rep(" ", CW - n)));   /* keep every row CW wide so rows stay aligned */
    return segs;
  });
}

/* ---------- Claude Code / npm style progress bar ---------- */
function barSegs(pct, w, f) {
  var cells = [], j;
  if (pct == null) {                           /* opening: glowing pulse sweeping left -> right */
    var span = w + 10, pos = (f * 1.6) % span - 5;
    for (j = 0; j < w; j++) {
      var d = pos - j;
      cells.push(d >= -0.5 && d < 1 ? ["\u2588", "bhi"] : d >= 1 && d < 2.5 ? ["\u2593", "bar"] : d >= 2.5 && d < 4 ? ["\u2592", "bmid"] : d >= 4 && d < 5.5 ? ["\u2591", "blo"] : ["\u2591", "blo"]);
    }
  } else {
    var p = Math.max(0, Math.min(100, pct)), cellsF = p / 100 * w, full = Math.floor(cellsF), part = cellsF - full;
    var pulse = p < 100 && full > 1 ? (f * 1.2) % (full + 8) - 3 : -99;
    for (j = 0; j < w; j++) {
      if (j < full) {
        var dp = Math.abs(j + 0.5 - pulse);
        cells.push(dp < 1 ? ["\u2588", "bhi"] : dp < 2.2 ? ["\u2588", "bok"] : ["\u2588", p >= 100 ? "bok" : "bar"]);
      } else if (j === full && part >= 0.34 && full < w) cells.push([part >= 0.67 ? "\u2593" : "\u2592", "bar"]);
      else cells.push(["\u2591", "blo"]);
    }
  }
  var segs = [];
  for (j = 0; j < cells.length; j++) { var c = cells[j][1]; if (segs.length && segs[segs.length - 1].c === c) segs[segs.length - 1].t += cells[j][0]; else segs.push(S(c, cells[j][0])); }
  return segs;
}

/* ---------- subtle accent rotation (5 palettes, shuffle bag across launches) ---------- */
var THEMES = ["", "th-amber", "th-blue", "th-coral", "th-violet"];
function lookNext() {
  var SP = NF422.sp;
  if (!SP.thBag || !SP.thBag.length) {
    var bag = [0, 1, 2, 3, 4];
    for (var j = bag.length - 1; j > 0; j--) { var k = Math.floor(Math.random() * (j + 1)), t = bag[j]; bag[j] = bag[k]; bag[k] = t; }
    if (bag[0] === SP.thCur && bag.length > 1) { var t2 = bag[0]; bag[0] = bag[1]; bag[1] = t2; }
    SP.thBag = bag;
  }
  SP.thCur = SP.thBag.shift();
}
var _startVis = startPlayback;
startPlayback = function () { try { lookNext(); } catch (e) {} return _startVis.apply(this, arguments); };
function centre(segs, w) {
  var n = len(segs), l = Math.max(0, Math.floor((w - n) / 2)), r = Math.max(0, w - n - l), out = [];
  if (l) out.push(S("", rep(" ", l)));
  out = out.concat(segs); if (r) out.push(S("", rep(" ", r)));
  return out;
}
function srcName(SR) {
  return { rd: "Real-Debrid CDN", ib: "iBoostv VOD", local: "Local download", live: "Live TV", direct: "iBoostv VOD (direct)", wait: "Resolving source" }[SR.key] || SR.label;
}
function stageName(s) { s = String(s || ""); return s.charAt(0).toUpperCase() + s.slice(1); }
function nz(x) { return x != null && +x > 0; }
function render(st) {
  var SP = NF422.sp, f = SP.f, e = spEl(), px = SP.px, fresh = !!(px && Date.now() - SP.pxAt <= 6000);
  var pxl = spProxyLine(), pct = st.pct;
  if (pct == null && pxl && st.stage !== "opening stream") pct = pxl.pct;
  var M = meta(), SR = source(px, fresh), v = fresh && px && P.vod ? px.vod : null, lv = fresh && px && !P.vod ? px.live : null;
  if (SP.thCur == null) lookNext();
  var themeCls = THEMES[SP.thCur] || "";
  var L = [], i;
  function row(k, segs) { L.push({ k: k, segs: segs }); }
  /* small classic wordmark */
  row("wm", [S("wm", "\u25C6  N I C K F L I X  \u25C6")]);
  row("", []);
  var rows;
  try { rows = cartoon(f, pct); } catch (er) { rows = []; }
  for (i = 0; i < CH; i++) row("nf-art", rows[i] || []);
  row("", []);
  /* line 1: braille spinner + stage + title */
  var l1 = [S("sp", SPIN[f % SPIN.length]), S("stx", " " + String(st.stage || ""))];
  if (M.type === "SERIES") l1.push(S("dim", "  \u00B7  "), S("ti", cut(M.title, 30)), S("dim", "  \u00B7  "), S("epi", cut(M.sub, 28)));
  else {
    l1.push(S("dim", "  \u00B7  "), S("ti", cut(M.title, 40)));
    if (M.year) l1.push(S("yr", " (" + M.year + ")"));
    if (M.type === "LIVE" && M.sub) l1.push(S("dim", "  \u00B7  "), S("epi", cut(M.sub, 26)));
  }
  row("tx", l1);
  /* line 2: progress bar + % + time ahead */
  var ahead = "";
  if (v) { if (nz(v.ahead_s)) ahead = secs(v.ahead_s) + " ahead"; else if (nz(v.cushion_s)) ahead = secs(v.cushion_s) + " ahead"; }
  else if (lv && nz(lv.cushion_s)) ahead = (+lv.cushion_s).toFixed(1) + " s cushion";
  var pb = barSegs(pct, 30, f);
  pb.push(pct != null ? S("pc", "  " + ("   " + Math.round(pct)).slice(-3) + "%") : S("dim", "    \u00B7\u00B7\u00B7"));
  if (ahead) pb.push(S("dim", "  \u00B7  "), S("eta", ahead));
  row("bar", pb);
  /* line 3: source + format + key numbers (empty / zero fields omitted) */
  var bits = [[srcName(SR), "src"]];
  var spec = ""; try { spec = streamSpec(); } catch (e3) {}
  if (spec) spec.split(" \u00B7 ").forEach(function (s) { if (s) bits.push([s, "v"]); });
  if (v) {
    if (nz(v.ahead_mb)) bits.push([(+v.ahead_mb).toFixed(1) + " MB ahead", "v"]);
    if (nz(v.intake_mbps)) bits.push([(+v.intake_mbps).toFixed(1) + " Mb/s in", "v"]);
    if (nz(v.stored_mb) && v.spool !== false) bits.push(["spool " + mb(v.stored_mb), "v"]);
    if (v.state === "outage") bits.push(["provider outage", "pw"]);
  } else if (lv) {
    if (nz(lv.ring_s)) bits.push([(+lv.ring_s).toFixed(1) + " s ring", "v"]);
    if (nz(lv.kbps)) bits.push([Math.round(lv.kbps / 100) / 10 + " Mb/s live feed", "v"]);
    if (nz(lv.send_mbps)) bits.push([(+lv.send_mbps).toFixed(1) + " Mb/s to TV", "v"]);
  } else if (pxl && pxl.a && !/^0(\.0)? MB/.test(pxl.a)) bits.push([pxl.a, "v"]);
  var l3 = [];
  bits.forEach(function (b, k) { if (k) l3.push(S("dim", "  \u00B7  ")); l3.push(S(b[1], b[0])); });
  /* live: the channel info bar owns the bottom of the screen; drop the telemetry line while that bar is showing */
  var liveOsd = false;
  try { liveOsd = M.type === "LIVE" && typeof osdVisible === "function" && osdVisible(); } catch (e4) {}
  if (!liveOsd) row("tx", l3);
  var liveCls = M.type === "LIVE" ? " nf-live" : "";
  var cls = (themeCls + liveCls).replace(/^ /, "");
  if (e.className !== cls) e.className = cls;
  var out = html(L);
  if (out !== SP.lastHtml) { e.innerHTML = out; SP.lastHtml = out; }
}
spRender = render;
var _stop = spStop;
spStop = function () { NF422.sp.lastHtml = ""; NF422.sp.t0 = 0; return _stop.apply(this, arguments); };
/* while a pre-show sting covers the screen the loader is invisible: skip its DOM work so the sting keeps the main thread */
var _tick = spTick;
spTick = function () {
  try { if (typeof NFM === "object" && NFM.on && NF422.sp.on) { var st = spState(); if (st) { NF422.sp.miss = 0; NF422.sp.f++; if (NF422.sp.f % 4 === 0) spPoll(); return; } } } catch (x) {}
  return _tick.apply(this, arguments);
};
})();
