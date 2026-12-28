/* NickFlix 4.33.0 - startup ASCII overlay upgrade (the 4.22 terminal loader #nfspin, shown while a movie, episode or
   live channel opens / buffers). Same hooks, timer (8 fps) and state logic as 4.22; the panel is redrawn as a
   retro-futuristic CRT terminal: double-line box frame, block NICKFLIX emblem, title + type + year / SxxEyy, an animated
   [SOURCE] ===> [QNAP] ===> [TV] packet pipeline, source + Real-Debrid status, an ASCII buffer bar, proxy / spool /
   throughput telemetry, a live stage checklist and a hex telemetry pulse.
   Only glyphs in the bundled NFMono font are used (4.33 adds the double box-drawing set to that font, same metrics), so
   every column lines up on the TV. Pure <pre> text, no filters / blur / animated shadows. */
"use strict";
(function () {
  if (typeof spRender !== "function" || typeof NF422 !== "object") return;
  var WI = 86;                                   /* inner width between the frame bars */
  /* ---------- 4.33 v2 NICKFLIX banner styles (t393u): 5 distinct ASCII emblems, one picked per launch (shuffle bag) ---------- */
  var BANNERS = [
    { name: "CHUNKY BLOCK", rows: [
      "\u2588\u2584  \u2588 \u2588 \u2588\u2580\u2580 \u2588\u2584\u2580 \u2588\u2580\u2580 \u2588   \u2588 \u2580\u2588\u2580 \u2588  \u2588",
      "\u2588 \u2580\u2584\u2588 \u2588 \u2588   \u2588\u2580\u2584 \u2588\u2580  \u2588   \u2588  \u2588  \u2584\u2580\u2584 ",
      "\u2580  \u2580\u2580 \u2580 \u2580\u2584\u2584 \u2580 \u2580 \u2580   \u2580\u2584\u2584 \u2580 \u2580\u2584\u2584 \u2580  \u2580"] },
    { name: "DOUBLE-LINE CYBER", rows: [
      "\u2554\u2557\u2554\u2557 \u2554\u2557 \u2554\u2550\u2557 \u2554\u2557\u2554 \u2554\u2550\u2550 \u2554\u2557  \u2554\u2557 \u2557 \u2554",
      "\u2551\u255A\u255D\u2551 \u2551\u2551 \u2551   \u2551\u2560\u255D \u2560\u2550  \u2551\u2551  \u2551\u2551  \u256C ",
      "\u255A\u255D\u255A\u255D \u255A\u255D \u255A\u2550\u255D \u255A\u255D\u255A \u255A\u255D  \u255A\u2569\u2550 \u255A\u255D \u255D \u255A"] },
    { name: "SLANTED TECH", rows: [
      "  \u2588\u2588\u2584 \u2588\u2588 \u2580\u2588\u2588\u2580 \u2584\u2588\u2580\u2580 \u2588\u2588 \u2584\u2580 \u2588\u2588\u2580\u2580\u2580 \u2588\u2588    \u2580\u2588\u2588\u2580 \u2580\u2588\u2584\u2584\u2588\u2580",
      " \u2588\u2588\u2580\u2588\u2588\u2588  \u2588\u2588  \u2588\u2588   \u2588\u2588\u2588   \u2588\u2588\u2580\u2580  \u2588\u2588     \u2588\u2588    \u2588\u2588   ",
      "\u2588\u2588  \u2588\u2588 \u2584\u2588\u2588\u2584 \u2580\u2588\u2584\u2584 \u2588\u2588 \u2580\u2584 \u2588\u2588    \u2588\u2588\u2584\u2584\u2584 \u2584\u2588\u2588\u2584 \u2584\u2588\u2580\u2580\u2588\u2584  "] },
    { name: "RETRO 3D SHADOW", rows: [
      "\u2588\u2588\u2588\u2592\u2588\u2588\u2592\u2580\u2588\u2588\u2588\u2592\u2584\u2588\u2588\u2580\u2592\u2588\u2588\u2592\u2584\u2588\u2592\u2588\u2588\u2588\u2580\u2580\u2592\u2588\u2588\u2592   \u2580\u2588\u2588\u2588\u2592\u2580\u2588\u2588\u2584\u2588\u2588\u2592",
      "\u2588\u2588\u2588\u2588\u2588\u2588\u2592 \u2588\u2588\u2592 \u2588\u2588\u2592  \u2588\u2588\u2588\u2592  \u2588\u2588\u2588\u2580\u2592 \u2588\u2588\u2592    \u2588\u2588\u2592   \u2588\u2588\u2592  ",
      "\u2588\u2588\u2592 \u2588\u2588\u2592\u2584\u2588\u2588\u2588\u2592\u2580\u2588\u2588\u2584\u2592\u2588\u2588\u2592\u2580\u2588\u2592\u2588\u2588\u2592   \u2588\u2588\u2588\u2584\u2584\u2592\u2584\u2588\u2588\u2588\u2592\u2584\u2588\u2588\u2580\u2588\u2588\u2592"] },
    { name: "SIGNAL BANNER", rows: [
      "\u2590\u2588\u2584 \u2588 \u2580\u2588\u2580 \u2584\u2588\u2580 \u2588 \u2588 \u2588\u2588\u2588 \u2588   \u2580\u2588\u2580 \u2588 \u2588\u258C",
      "\u2590\u2588\u2580\u2584\u2588  \u2588  \u2588   \u2588\u2588  \u2588\u2580  \u2588    \u2588   \u2588 \u258C",
      "\u2590\u2588  \u2588 \u2584\u2588\u2584 \u2580\u2588\u2584 \u2588 \u2588 \u2588   \u2588\u2588\u2588 \u2584\u2588\u2584 \u2588 \u2588\u258C"] }
  ];
  BANNERS.forEach(function (b) { b.w = Math.max(b.rows[0].length, b.rows[1].length, b.rows[2].length); b.rows = b.rows.map(function (r) { return r + rep(" ", b.w - r.length); }); });
  /* live banner animation: a bright shimmer wave travels across the letters, occasional sparkle glitches,
     pulsing side brackets / equalizer ticks */
  function bannerSegs(str, f, k) {
    var segs = [], n = str.length, span = n + 14, pos = ((f * 1.6) % span) - 7;
    var glitch = f % 23 === 5 + (k * 3) % 7 || f % 37 === 11;
    for (var i = 0; i < n; i++) {
      var ch = str.charAt(i), c = ch === "\u2592" ? "lgd" : "lg";
      if (ch !== " ") {
        var d = Math.abs(i - pos);
        if (d < 1.5) c = "lg3"; else if (d < 3.5) c = "lg2";
        if (glitch && hsh(i * 17 + f * 5 + k) > 0.86) { c = "lg3"; if (ch === "\u2588" && hsh(i + f) > 0.5) ch = "\u2593"; }
      }
      if (segs.length && segs[segs.length - 1].c === c) segs[segs.length - 1].t += ch; else segs.push(S(c, ch));
    }
    return segs;
  }
  var EQB = ["\u2581", "\u2583", "\u2585", "\u2587", "\u2588", "\u2587", "\u2585", "\u2583"];
  function bannerSide(f, k, right) {
    var p = (f + k * 2 + (right ? 3 : 0)) % 8;
    var br = f % 6 < 3 ? (right ? "\u2590" : "\u258C") : (right ? "\u2595" : "\u258F");
    return [S(p > 5 ? "lg3" : p > 2 ? "lg2" : "lg", EQB[(p + k) % 8]), S("lg2", br)];
  }
  var SPIN = typeof SPF !== "undefined" ? SPF : ["\u25CF"];
  function len(segs) { var n = 0; for (var i = 0; i < segs.length; i++) n += segs[i].t.length; return n; }
  function cut(s, n) { s = String(s == null ? "" : s); return s.length > n ? s.slice(0, Math.max(0, n - 1)) + "\u2026" : s; }
  function pad2(n) { n = Math.max(0, Math.floor(+n || 0)); return (n < 10 ? "0" : "") + n; }
  function S(c, t) { return { c: c, t: String(t) }; }
  function row(segs) {                            /* "\u2551" + content padded to WI + "\u2551" */
    var out = [S("fr", "\u2551")], n = len(segs);
    if (n > WI) {                                 /* trim from the last segment backwards */
      segs = segs.map(function (x) { return S(x.c, x.t); });
      for (var i = segs.length - 1; i >= 0 && n > WI; i--) { var over = n - WI, tk = Math.min(over, segs[i].t.length); segs[i].t = segs[i].t.slice(0, segs[i].t.length - tk); n -= tk; }
    }
    out = out.concat(segs); if (n < WI) out.push(S("", new Array(WI - n + 1).join(" ")));
    out.push(S("fr", "\u2551")); return out;
  }
  function rule(l, r, label) {
    var mid = new Array(WI + 1).join("\u2550");
    if (label) { var t = "\u2561 " + label + " \u255E"; mid = "\u2550\u2550" + t + new Array(Math.max(0, WI - t.length - 2) + 1).join("\u2550"); }
    return [S("fr", l + mid + r)];
  }
  function html(lines) {
    return lines.map(function (l) { return l.map(function (x) { return x.c ? '<span class="' + x.c + '">' + spEsc(x.t) + "</span>" : spEsc(x.t); }).join(""); }).join("\n");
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

  /* ---------- pipeline animation ---------- */
  function link(n, f, speed, mode) {   /* mode: flow | wait | stop */
    var s = "";
    for (var i = 0; i < n; i++) {
      if (mode === "stop") { s += i % 4 === 1 ? "\u00D7" : "\u2500"; continue; }
      if (mode === "wait") { s += (i + Math.floor(f / 2)) % 3 === 0 ? "\u2500" : "\u2500"; continue; }
      var ph = (i - Math.floor(f * speed)) % 4; if (ph < 0) ph += 4;
      s += ph === 0 ? "\u25AA" : "\u2550";
    }
    return s;
  }

  function bar(pct, w, f) {
    if (pct == null) {   /* unknown: a scanner sweeps the track */
      var pos = f % (w + 8) - 4, s = "";
      for (var i = 0; i < w; i++) { var d = Math.abs(i - pos); s += d === 0 ? "\u2588" : d === 1 ? "\u2593" : d === 2 ? "\u2592" : d === 3 ? "\u2591" : "\u2500"; }
      return s;
    }
    var cells = Math.max(0, Math.min(1, pct / 100)) * w, full = Math.floor(cells), part = cells - full, s2 = "";
    for (var j = 0; j < w; j++) s2 += j < full ? "\u2588" : (j === full && part >= 0.5 ? "\u2593" : "\u2591");
    return s2;
  }
  function mb(x) { x = +x || 0; return x >= 1024 ? (x / 1024).toFixed(2) + " GB" : (x >= 100 ? Math.round(x) : x.toFixed(1)) + " MB"; }
  function secs(x) { x = Math.round(+x || 0); return x >= 90 ? Math.floor(x / 60) + "m" + pad2(x % 60) + "s" : x + " s"; }

  /* ---------- 4.33 v2 rotating ASCII visualizers (t393u) ----------
     Ten bold text animations drawn in a 6-row bay at the bottom of the startup terminal. A different one is picked on
     every new stream start (shuffle bag: all ten play before any repeats, never the same twice in a row).
     Only glyphs present in nfmono.woff are used. Pure strings, 8 fps, one innerHTML write per frame at most. */
  var VW = 64, VH = 6;
  function hsh(n) { var x = Math.imul(n | 0, 2654435761) >>> 0; x ^= x >>> 13; x = Math.imul(x, 1597334677) >>> 0; return ((x ^ (x >>> 16)) >>> 0) / 4294967296; }
  function grid() { var g = []; for (var y = 0; y < VH; y++) { var r = []; for (var x = 0; x < VW; x++) r.push([" ", ""]); g.push(r); } return g; }
  function put(g, x, y, ch, c) { x = Math.round(x); y = Math.round(y); if (x >= 0 && x < VW && y >= 0 && y < VH) g[y][x] = [ch, c || ""]; }
  function get(g, x, y) { x = Math.round(x); y = Math.round(y); return (x >= 0 && x < VW && y >= 0 && y < VH) ? g[y][x][0] : " "; }
  function grows(g) {
    return g.map(function (r) {
      var segs = [], cur = null;
      for (var x = 0; x < r.length; x++) { var c = r[x][1]; if (!cur || cur.c !== c) { cur = S(c, ""); segs.push(cur); } cur.t += r[x][0]; }
      return segs;
    });
  }
  var SH4 = ["\u2591", "\u2592", "\u2593", "\u2588"], SHC = ["vlo", "vmd", "vmd", "vhi"];
  var HEXC = "0123456789ABCDEF";
  var VIS = [
    /* 1. Matrix code rain: every column a falling stream, bright white head, glowing trail fading down the shades */
    { tag: "MATRIX RAIN", draw: function (f) {
        var g = grid(), H = VH;
        for (var x = 0; x < VW; x++) {
          
          var sp = 0.3 + hsh(x * 13 + 5) * 0.5, len = 6 + Math.floor(hsh(x * 3 + 9) * 4), cyc = H + len;
          var head = ((f * sp) + hsh(x * 31 + 2) * cyc) % cyc;
          for (var k = 0; k < len; k++) {
            var y = Math.floor(head) - k; if (y < 0 || y >= H) continue;
            var gl = hsh(x * 97 + y * 7 + Math.floor(f / 3) * 3);
            var ch = gl < 0.7 ? HEXC[Math.floor(gl * 23) % 16] : "\u2593\u2588\u2592\u25AA"[Math.floor(gl * 40) % 4];
            var cls = k === 0 ? "vw" : k < 2 ? "vhi" : k < 4 ? "vmd" : "vlo";
            if (k === 0) ch = "\u2588";
            put(g, x, y, ch, cls);
          }
        }
        return grows(g);
      } },
    /* 2. Dual-trace oscilloscope: two bold travelling traces drawn with half-block resolution and a short glow
          under each crest, plus a Lissajous figure on the right, over a faint graticule */
    { tag: "DUAL SCOPE", draw: function (f) {
        var g = grid(), SW = 44, HH = VH * 2, mid = (HH - 1) / 2;
        for (var x = 0; x < SW; x += 6) for (var y = 0; y < VH; y++) put(g, x, y, "\u00B7", "vgr");
        for (var x2 = 0; x2 < SW; x2++) if (x2 % 2 === 0 && get(g, x2, 3) === " ") put(g, x2, 3, "\u2500", "vgr");
        function plot(i, hy, ch, cls) {
          hy = Math.max(0, Math.min(HH - 1, hy));
          var y = hy >> 1, top = (hy & 1) === 0;
          var cur = g[y][i][0];
          if (cur === "\u2580" && !top || cur === "\u2584" && top) put(g, i, y, "\u2588", "vw");
          else put(g, i, y, top ? "\u2580" : "\u2584", cls);
          return y;
        }
        var prevB = null;
        for (var i = 0; i < SW; i++) {
          var b = Math.sin(i * 0.13 - f * 0.27 + 1.1);
          var hb = Math.round(mid - b * (mid - 0.2));
          if (prevB != null && Math.abs(hb - prevB) > 1) { var s0 = Math.min(hb, prevB), s1 = Math.max(hb, prevB); for (var q = s0 + 1; q < s1; q++) plot(i, q, "", "vmd"); }
          plot(i, hb, "", "vmd"); prevB = hb;
        }
        var prevA = null;
        for (var i2 = 0; i2 < SW; i2++) {
          var a2 = Math.sin(i2 * 0.21 + f * 0.33) * 0.8 + 0.2 * Math.sin(i2 * 0.5 - f * 0.2);
          var hy = Math.round(mid - a2 * (mid - 0.2));
          if (prevA != null && Math.abs(hy - prevA) > 1) { var t0 = Math.min(hy, prevA), t1 = Math.max(hy, prevA); for (var q2 = t0 + 1; q2 < t1; q2++) plot(i2, q2, "", "vhi"); }
          prevA = hy;
          var y = plot(i2, hy, "", "vhi");
          /* glow: shade the cell toward the centre */
          var dir = hy > mid ? -1 : 1, gy = hy + dir;
          if (gy >= 0 && gy < HH) { var yy = gy >> 1; if (g[yy][i2][0] === " " || g[yy][i2][1] === "vgr") put(g, i2, yy, (gy & 1) === 0 ? "\u2594" : "\u2581", "vlo"); }
        }
        for (var sx = SW; sx < SW + 2; sx++) for (var sy = 0; sy < VH; sy++) put(g, sx, sy, "\u2502", "vgr");
        var cx = SW + 2 + (VW - SW - 2) / 2, rx = (VW - SW - 5) / 2, ry = (VH - 1) / 2;
        for (var t = 0; t < 140; t++) {
          var tt = t / 140 * Math.PI * 2;
          put(g, cx + Math.sin(3 * tt + f * 0.06) * rx, ry + Math.sin(2 * tt) * ry, "\u25AA", "vmd");
        }
        var bt = f * 0.09;
        put(g, cx + Math.sin(3 * bt + f * 0.06) * rx, ry + Math.sin(2 * bt) * ry, "\u2588", "vw");
        return grows(g);
      } },
    /* 3. Spectrum EQ: 16 wide bands, full-height bars shaded by level, floating peak-hold caps that fall slowly */
    { tag: "SPECTRUM EQ", draw: function (f) {
        var g = grid(), H = VH * 2, nb = 16, bw = 3, gap = 1, x0 = Math.floor((VW - nb * (bw + gap) + gap) / 2);
        var SP = NF422.sp, lvl = 0.85;
        if (!SP.visPeak) SP.visPeak = [];
        try { var px = SP.px && SP.px.vod; if (px && px.ratio != null) lvl = Math.max(0.45, Math.min(1, px.ratio / 3)); } catch (e) {}
        for (var b = 0; b < nb; b++) {
          var v = 0.5 + 0.3 * Math.sin(f * 0.41 + b * 0.9) + 0.18 * Math.sin(f * 0.23 - b * 0.37) + (hsh(b * 7 + Math.floor(f / 2)) - 0.5) * 0.3;
          v = Math.max(0.08, Math.min(1, v * lvl + 0.1));
          var h = Math.max(1, Math.round(v * H));
          var pk = SP.visPeak[b] == null ? h : Math.max(h, SP.visPeak[b] - 0.35); SP.visPeak[b] = pk;
          for (var k = 0; k < h; k++) {
            var y = VH - 1 - (k >> 1), lower = (k & 1) === 0;
            var cls = k >= H - 2 ? "vpk" : k >= H - 5 ? "vhi" : k >= H - 8 ? "vmd" : "vlo";
            for (var c = 0; c < bw; c++) put(g, x0 + b * (bw + gap) + c, y, lower ? (k === h - 1 ? "\u2584" : "\u2588") : "\u2588", cls);
          }
          var pkh = Math.min(H - 1, Math.round(pk));
          if (pkh > h) {
            var py = VH - 1 - (pkh >> 1);
            for (var c2 = 0; c2 < bw; c2++) { var xx = x0 + b * (bw + gap) + c2; if (g[py][xx][0] === " ") put(g, xx, py, (pkh & 1) === 0 ? "\u2584" : "\u2580", "vw"); }
          }
        }
        return grows(g);
      } },
    /* 4. 3D spinning wireframe cube: perspective-projected vertices, rotating on two axes, 12 edges drawn as bright
          lines (near edges white, far edges dim), glowing corner vertices */
    { tag: "3D CUBE", draw: function (f) {
        var g = grid(), cx = (VW - 1) / 2, cy = (VH - 1) / 2, A = f * 0.065, B = 0.5 + 0.3 * Math.sin(f * 0.035);
        var V3 = [], E = [];
        for (var i = 0; i < 8; i++) V3.push([i & 1 ? 1 : -1, i & 2 ? 1 : -1, i & 4 ? 1 : -1]);
        for (var a = 0; a < 8; a++) for (var b2 = a + 1; b2 < 8; b2++) { var d = a ^ b2; if (d === 1 || d === 2 || d === 4) E.push([a, b2, d]); }
        var cA = Math.cos(A), sA = Math.sin(A), cB = Math.cos(B), sB = Math.sin(B);
        var P3 = V3.map(function (p) {
          var x1 = p[0] * cA + p[2] * sA, z1 = -p[0] * sA + p[2] * cA;
          var y1 = p[1] * cB - z1 * sB, z2 = p[1] * sB + z1 * cB;
          var s = 3.6 / (4.2 + z2);
          return [cx + x1 * s * 12.5, cy + y1 * s * 2.55, z2];
        });
        var edges = E.map(function (e) { return { p: P3[e[0]], q: P3[e[1]], z: (P3[e[0]][2] + P3[e[1]][2]) / 2 }; }).sort(function (u, v) { return v.z - u.z; });
        edges.forEach(function (ed) {
          var p = ed.p, q = ed.q, dx = q[0] - p[0], dy = q[1] - p[1];
          var n = Math.ceil(Math.max(Math.abs(dx), Math.abs(dy) * 2.4)) * 2 + 1;
          var horiz = Math.abs(dy) < 0.45, vert = Math.abs(dx) < Math.abs(dy) * 1.1;
          var ch = horiz ? "\u2550" : vert ? "\u2551" : (dx * dy > 0 ? "\u259A" : "\u259E");
          var cls = ed.z < -0.3 ? "vw" : ed.z < 0.6 ? "vhi" : "vmd";
          for (var k = 0; k <= n; k++) { var t = k / n; put(g, p[0] + dx * t, p[1] + dy * t, ch, cls); }
        });
        P3.forEach(function (p) { put(g, p[0], p[1], "\u2588", p[2] < 0 ? "vpk" : "vw"); });
        /* orbiting sparks around the cube */
        for (var o = 0; o < 3; o++) {
          var oa = f * 0.12 + o * 2.1;
          put(g, cx + Math.cos(oa) * 27, cy + Math.sin(oa) * 2.6, "\u25AA", "vpk");
          put(g, cx + Math.cos(oa - 0.18) * 27, cy + Math.sin(oa - 0.18) * 2.6, "\u00B7", "vlo");
        }
        return grows(g);
      } },
    /* 5. DNA double helix: two twisting strands across the full height, front strand bold, back strand dim,
          base-pair rungs between them */
    { tag: "DNA HELIX", draw: function (f) {
        var g = grid(), mid = (VH - 1) / 2;
        for (var x = 0; x < VW; x++) {
          var ph = x * 0.2 - f * 0.22, s1 = Math.sin(ph), s2 = -s1;
          var y1 = mid + s1 * mid, y2 = mid + s2 * mid;
          if (x % 3 === 0 && Math.abs(s1) > 0.3) {
            var a = Math.min(y1, y2), b = Math.max(y1, y2), bp = Math.floor(x / 3) % 2;
            for (var yy = Math.ceil(a + 1); yy <= Math.floor(b - 1); yy++) put(g, x, yy, bp ? "\u2550" : "\u2500", bp ? "vpk" : "vmd");
            if (Math.abs(s1) > 0.3) { put(g, x, Math.round((a + b) / 2), "\u25AA", "vpk"); }
          }
        }
        for (var x2 = 0; x2 < VW; x2++) {
          var ph2 = x2 * 0.2 - f * 0.22, q1 = Math.sin(ph2);
          var pts = [[mid + q1 * mid, Math.cos(ph2) >= 0], [mid - q1 * mid, Math.cos(ph2) < 0]].sort(function (p, q) { return (p[1] ? 1 : 0) - (q[1] ? 1 : 0); });
          pts.forEach(function (p) { put(g, x2, p[0], p[1] ? "\u2588" : "\u2592", p[1] ? "vhi" : "vlo"); });
        }
        return grows(g);
      } },
    /* 6. Hyperspace warp tunnel: concentric rectangular rings rush outward from the vanishing point, streaks between */
    { tag: "WARP TUNNEL", draw: function (f) {
        var g = grid(), cx = (VW - 1) / 2, cy = (VH - 1) / 2;
        /* radial streaks */
        for (var x = 0; x < VW; x++) for (var y = 0; y < VH; y++) {
          var dx = (x - cx) / 2.1, dy = y - cy, r = Math.sqrt(dx * dx + dy * dy);
          if (r < 1) continue;
          var ang = Math.atan2(dy, dx), lane = Math.floor((ang + Math.PI) / (Math.PI * 2) * 28);
          if (hsh(lane * 17 + 3) < 0.55) continue;
          var ph = (r * 0.35 - f * 0.12 + hsh(lane * 5) * 3) % 1; if (ph < 0) ph += 1;
          if (ph < 0.3 && r > 2) put(g, x, y, r > 9 ? "\u2500" : "\u00B7", r > 9 ? "vlo" : "vgr");
        }
        var NR = 7;
        for (var k = 0; k < NR; k++) {
          var z = ((k / NR) + f * 0.035) % 1, p = z * z;
          var hw = 1.5 + p * (VW / 2 + 2), hh = 0.3 + p * (VH / 2 + 0.6);
          var cls = z < 0.25 ? "vlo" : z < 0.55 ? "vmd" : z < 0.85 ? "vhi" : "vw";
          var ch = z < 0.3 ? "\u2591" : z < 0.6 ? "\u2592" : "\u2593";
          var L = Math.round(cx - hw), R = Math.round(cx + hw), T = Math.round(cy - hh), Bt = Math.round(cy + hh);
          if (hh >= 0.9) {
            for (var xx = L; xx <= R; xx++) { put(g, xx, T, z < 0.3 ? "\u2500" : ch === "\u2591" ? "\u2580" : "\u2580", cls); put(g, xx, Bt, z < 0.3 ? "\u2500" : "\u2584", cls); }
          }
          if (hw >= 2) for (var yy = Math.max(0, T); yy <= Math.min(VH - 1, Bt); yy++) { put(g, L, yy, z < 0.3 ? "\u2502" : "\u2588", cls); put(g, R, yy, z < 0.3 ? "\u2502" : "\u2588", cls); }
        }
        put(g, cx, cy, f % 2 ? "\u2588" : "\u2593", "vw");
        return grows(g);
      } },
    /* 7. Plasma / heat wave: flowing shaded interference field */
    { tag: "PLASMA WAVE", draw: function (f) {
        var g = grid(), t = f * 0.12;
        for (var y = 0; y < VH; y++) for (var x = 0; x < VW; x++) {
          var xx = x / 2.1;
          var v = Math.sin(xx * 0.28 + t) + Math.sin(y * 0.75 - t * 1.3) + Math.sin((xx + y * 1.6) * 0.22 + t * 0.7) + Math.sin(Math.sqrt((xx - 15) * (xx - 15) + (y - 3) * (y - 3) * 4) * 0.5 - t * 1.6);
          var n = (v + 4) / 8;
          var idx = Math.max(0, Math.min(3, Math.floor(n * 4.6 - 0.3)));
          var ch = n < 0.2 ? " " : SH4[idx];
          var cls = n > 0.82 ? "vw" : n > 0.64 ? "vhi" : n > 0.45 ? "vmd" : "vlo";
          if (ch !== " ") put(g, x, y, ch, cls);
        }
        return grows(g);
      } },
    /* 8. Radar / orbital telemetry: big scope with range rings, rotating sweep with a fading wedge trail, blips that
          glow as the beam passes, telemetry readout on the right */
    { tag: "RADAR SCOPE", draw: function (f) {
        var g = grid(), cx = 21, cy = (VH - 1) / 2, RX = 20, RY = 2.7, a = f * 0.16;
        function ell(rx, ry, step, ch, cls, mod) { for (var d = 0; d < 360; d += step) { var t0 = d * Math.PI / 180; put(g, cx + Math.cos(t0) * rx, cy + Math.sin(t0) * ry, mod && d % mod === 0 ? "\u25AA" : ch, cls); } }
        for (var y = 0; y < VH; y++) for (var x = Math.round(cx - RX); x <= cx + RX; x++) {
          var dx = (x - cx) / RX, dy = (y - cy) / RY, r = Math.sqrt(dx * dx + dy * dy);
          if (r > 0.97 || r < 0.06) continue;
          var ang = Math.atan2(dy, dx), diff = ((a - ang) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
          if (diff < 0.9) put(g, x, y, diff < 0.25 ? "\u2593" : diff < 0.55 ? "\u2592" : "\u2591", diff < 0.25 ? "vmd" : diff < 0.55 ? "vlo" : "vgr");
        }
        ell(RX, RY, 4, "\u00B7", "vmd", 12);
        ell(RX * 0.62, RY * 0.62, 8, "\u00B7", "vgr");
        ell(RX * 0.3, RY * 0.3, 16, "\u00B7", "vgr");
        for (var x2 = Math.round(cx - RX) + 1; x2 <= cx + RX - 1; x2++) if (Math.abs(x2 - cx) > 1 && x2 % 2 === 0 && get(g, x2, cy) === " ") put(g, x2, cy, "\u2500", "vgr");
        for (var y2 = 0; y2 < VH; y2++) if (y2 !== cy && get(g, cx, y2) === " ") put(g, cx, y2, "\u2502", "vgr");
        for (var k = 1; k <= 40; k++) { var rr = k / 40; put(g, cx + Math.cos(a) * RX * rr, cy + Math.sin(a) * RY * rr, "\u2588", "vw"); }
        var tg = [[0.4, 0.75], [1.9, 0.5], [2.9, 0.85], [3.9, 0.45], [5.1, 0.7], [5.8, 0.3]];
        for (var q = 0; q < tg.length; q++) {
          var ta = tg[q][0], df = ((a - ta) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2), glow = Math.max(0, 1 - df / 2.4);
          put(g, cx + Math.cos(ta) * RX * tg[q][1], cy + Math.sin(ta) * RY * tg[q][1], glow > 0.55 ? "\u2588" : glow > 0.25 ? "\u2593" : glow > 0.05 ? "\u25AA" : "\u00B7", glow > 0.55 ? "vpk" : glow > 0.25 ? "vhi" : glow > 0.05 ? "vmd" : "vlo");
        }
        put(g, cx, cy, "\u25C6", "vpk");
        var px0 = 45;
        for (var yy = 0; yy < VH; yy++) put(g, px0 - 1, yy, "\u2502", "vgr");
        var az = Math.round(((a * 180 / Math.PI) % 360 + 360) % 360), rg = (40 + 30 * Math.sin(f * 0.05)).toFixed(1);
        var labs = ["TRK ", "AZ  ", "RNG ", "EL  ", "SIG ", "LCK "];
        var vals = ["OBJ-0" + (3 + (Math.floor(f / 24) % 4)), ("00" + az).slice(-3), rg + " km", (12 + 6 * Math.sin(f * 0.07)).toFixed(1), "", ""];
        for (var li = 0; li < VH; li++) {
          for (var ci = 0; ci < 4; ci++) put(g, px0 + ci, li, labs[li][ci], "vlo");
          if (li === 4) { var sg = 4 + Math.round(3 + 3 * Math.sin(f * 0.3)); for (var sb = 0; sb < 8; sb++) put(g, px0 + 4 + sb, li, sb < sg ? "\u2588" : "\u2591", sb < sg ? "vhi" : "vlo"); continue; }
          if (li === 5) { var on = f % 8 < 5, lk = (on ? "\u25CF" : "\u25C7") + " LOCKED"; for (var cj = 0; cj < lk.length; cj++) put(g, px0 + 4 + cj, li, lk[cj], on ? "vpk" : "vmd"); continue; }
          var vs = vals[li]; for (var ck = 0; ck < vs.length; ck++) put(g, px0 + 4 + ck, li, vs[ck], "vhi");
        }
        return grows(g);
      } },
    /* 9. Cyber city skyline: scrolling neon towers with pulsing windows, rooftop antennas, rain falling in front */
    { tag: "CYBER CITY", draw: function (f) {
        var g = grid(), scroll = Math.floor(f * 0.5);
        var idx = -12, pos = 0, q;
        for (q = 0; q < 12; q++) { idx++; }
        idx = -12; pos = 0;
        for (q = -12; q < 0; q++) pos -= (3 + Math.floor(hsh(q * 7 + 1) * 4) + 1);
        var guard = 0;
        while (pos - scroll < VW && guard++ < 60) {
          var bw = 3 + Math.floor(hsh(idx * 7 + 1) * 4), bh = 2 + Math.floor(hsh(idx * 11 + 4) * 4.4);
          var top = VH - bh;
          for (var c = 0; c < bw; c++) {
            var sx = pos - scroll + c; if (sx < 0 || sx >= VW) continue;
            for (var y = top; y < VH; y++) {
              if (y === top) { put(g, sx, y, "\u2584", "vmd"); continue; }
              var winC = c > 0 && c < bw - 1 && ((y - top) % 2 === 1);
              if (winC) {
                var on = hsh(idx * 31 + y * 7 + c * 3 + Math.floor(f / 5 + hsh(idx * 3 + c) * 4)) > 0.38;
                put(g, sx, y, on ? "\u25AA" : "\u00B7", on ? (hsh(idx * 5 + y * 2 + c) > 0.75 ? "vpk" : "vw") : "vlo");
              } else put(g, sx, y, c === 0 || c === bw - 1 ? "\u2593" : "\u2592", c === 0 || c === bw - 1 ? "vmd" : "vlo");
            }
          }
          if (hsh(idx * 5 + 2) > 0.72 && bh >= 4) {
            var ax = pos - scroll + Math.floor(bw / 2);
            if (top - 1 >= 0) put(g, ax, top - 1, f % 6 < 3 ? "\u2588" : "\u2502", f % 6 < 3 ? "vpk" : "vmd");
          }
          pos += bw + 1; idx++;
        }
        for (var r = 0; r < 22; r++) {
          var rx = Math.floor(hsh(r * 13 + 7) * VW), sp = 1 + Math.floor(hsh(r * 3) * 2);
          var ry = (Math.floor(hsh(r * 29) * (VH + 3)) + Math.floor(f * sp * 0.5)) % (VH + 3);
          if (ry < VH) put(g, rx, ry, "\u2502", g[ry][rx][0] === " " ? "vmd" : "vhi");
        }
        return grows(g);
      } },
    /* 10. Reactor core / power surge: pulsing plasma core inside a rotating containment ring, energy bolts
          shooting out to both sides */
    { tag: "REACTOR CORE", draw: function (f) {
        var g = grid(), cx = (VW - 1) / 2, cy = (VH - 1) / 2, pulse = 0.5 + 0.5 * Math.sin(f * 0.45);
        var RX = 10, RY = 2.8;
        for (var d = 0; d < 360; d += 6) {
          var t0 = d * Math.PI / 180 + f * 0.06;
          var seg = Math.floor(((d / 360) * 12 + f * 0.1) % 2);
          put(g, cx + Math.cos(t0) * (RX + 3.5), cy + Math.sin(t0) * (RY + 0.2), seg ? "\u25AA" : "\u00B7", seg ? "vmd" : "vgr");
        }
        for (var y = 0; y < VH; y++) for (var x = Math.floor(cx - RX - 1); x <= cx + RX + 1; x++) {
          var dx = (x - cx) / RX, dy = (y - cy) / RY, r = Math.sqrt(dx * dx + dy * dy);
          if (r > 1.0) continue;
          if (r > 0.86) { put(g, x, y, "\u2593", pulse > 0.5 ? "vhi" : "vmd"); continue; }
          var v = Math.sin(r * 10 - f * 0.7) * 0.5 + 0.5 + pulse * 0.35 - r * 0.25;
          var core = r < 0.3 + pulse * 0.12;
          var ch = core ? "\u2588" : v > 0.85 ? "\u2588" : v > 0.6 ? "\u2593" : v > 0.35 ? "\u2592" : "\u2591";
          put(g, x, y, ch, core ? "vw" : v > 0.75 ? "vhi" : v > 0.45 ? "vmd" : "vlo");
        }
        for (var side = -1; side <= 1; side += 2) {
          var yy = Math.round(cy), surge = ((f * 1.5 + (side > 0 ? 9 : 0)) % 26) / 26;
          for (var k = 0; k < 17; k++) {
            var bx = Math.round(cx + side * (RX + 5 + k)); if (bx < 0 || bx >= VW) break;
            var ny = Math.max(0, Math.min(VH - 1, Math.round(cy + (hsh(Math.floor(k / 2) * 7 + Math.floor(f / 2) * 13 + (side > 0 ? 99 : 0)) - 0.5) * 3.0)));
            var hot = Math.abs(k / 17 - surge) < 0.14;
            if (ny !== yy) { for (var vy = Math.min(ny, yy); vy <= Math.max(ny, yy); vy++) put(g, bx, vy, "\u2502", hot ? "vw" : "vmd"); }
            put(g, bx, ny, hot ? "\u2588" : "\u2550", hot ? "vpk" : "vhi");
            yy = ny;
          }
        }
        return grows(g);
      } }
  ];
  /* ---------- 4.33 v2 ASCII battery gauge (t393u) ----------
     The 4.22 loader's block charge bar, brought back as a chunky 3-row power cell: framed battery body with a terminal
     cap, cells that fill with the buffer percent, a bright charging pulse running through the filled cells, an animated
     charge bolt, live %, ahead time / MB and the fill state. */
  function battCells(pct, w, f, charging) {
    var cells = [], j;
    if (pct == null) {   /* unknown amount: a scanner sweeps the cell */
      var pos = f % (w + 8) - 4;
      for (j = 0; j < w; j++) { var d = Math.abs(j - pos); cells.push(d === 0 ? ["\u2588", "bhi"] : d === 1 ? ["\u2593", "bar"] : d === 2 ? ["\u2592", "bar"] : d === 3 ? ["\u2591", "blo"] : ["\u2591", "blo"]); }
      return cells;
    }
    var full = Math.max(0, Math.min(w, Math.round(Math.max(0, Math.min(100, pct)) / 100 * w)));
    var pulse = charging && full > 0 ? (f % (full + 4)) - 2 : -99;
    for (j = 0; j < w; j++) {
      if (j < full) {
        var dp = j - pulse;
        if (dp === 0) cells.push(["\u2588", "bhi"]);
        else if (dp === -1 || dp === 1) cells.push(["\u2588", "bok"]);
        else cells.push(["\u2588", pct >= 100 ? "bok" : "bar"]);
      } else if (j === full && charging && f % 2 === 0 && full < w) cells.push(["\u2592", "bar"]);
      else cells.push(["\u2591", "blo"]);
    }
    return cells;
  }
  function cellSegs(cells, pick) {
    var segs = [];
    for (var j = 0; j < cells.length; j++) {
      var p = pick(cells[j], j), c = p[1], t = p[0];
      if (segs.length && segs[segs.length - 1].c === c) segs[segs.length - 1].t += t; else segs.push(S(c, t));
    }
    return segs;
  }
  function batteryRows(pct, f, ahead, pctSrc, stage) {
    var BW = 32, charging = pct == null || pct < 100;
    var cells = battCells(pct, BW, f, charging);
    var pc = pct != null ? ("  " + Math.round(pct)).slice(-3) + "%" : " ...";
    var boltF = [f % 4 < 2 ? "\u25B8" : "\u25B6", f % 4 < 2 ? "\u25B6" : "\u25B8"];
    var state = pct == null ? "SCANNING" : pct >= 100 ? "CHARGED" : stage === "refilling buffer" ? "RECHARGING" : "CHARGING";
    var src = pctSrc === "proxy" ? "cushion" : pctSrc === "player" ? "player" : "";
    var top = [S("", "  "), S("lb", "CHARGE  "), S("brk", "\u259B" + rep("\u2580", BW) + "\u259C"), S("brk", " ")];
    var mid = [S("", "  ")].concat(charging ? [S("cur", boltF[0]), S("vpk", boltF[1])] : [S("bok", "\u2713"), S("", " ")], [S("", "      "), S("brk", "\u2590")]);
    mid = mid.concat(cellSegs(cells, function (c) { return c; }));
    mid.push(S("brk", "\u258C"), S("bhi", "\u2590\u2588"), S("pc", " " + pc), S("dim", src ? " " + src : ""), S("", "  "), S(pct != null && pct >= 100 ? "bok" : "cur", state + (charging ? ["   ", ".  ", ".. ", "..."][Math.floor(f / 3) % 4] : "")));
    var bot = [S("", "  "), S("lb", "AHEAD   "), S("brk", "\u2599" + rep("\u2584", BW) + "\u259F"), S("brk", " ")];
    if (ahead) bot.push(S("", "  "), S("v", ahead));
    return [row(top), row(mid), row(bot)];
  }
  var THEMES = ["", "th-synth", "th-amber", "th-blade", "th-crimson", "th-plasma"];
  function bagNext(bagKey, curKey, n) {
    var SP = NF422.sp;
    if (!SP[bagKey] || !SP[bagKey].length) {
      var bag = []; for (var i = 0; i < n; i++) bag.push(i);
      for (var j = bag.length - 1; j > 0; j--) { var k = Math.floor(Math.random() * (j + 1)), t = bag[j]; bag[j] = bag[k]; bag[k] = t; }
      if (bag[0] === SP[curKey] && bag.length > 1) { var t2 = bag[0]; bag[0] = bag[1]; bag[1] = t2; }
      SP[bagKey] = bag;
    }
    SP[curKey] = SP[bagKey].shift();
    return SP[curKey];
  }
  function visNext() { NF422.sp.visPeak = []; return bagNext("visBag", "visCur", VIS.length); }
  function lookNext() {   /* new launch: next visualizer, banner style and colour theme, each from its own shuffle bag */
    visNext(); bagNext("banBag", "banCur", BANNERS.length); bagNext("thBag", "thCur", THEMES.length);
  }
  var _startVis = startPlayback;
  startPlayback = function () { try { lookNext(); } catch (e) {} return _startVis.apply(this, arguments); };
  function visRows(f) {
    var SP = NF422.sp; if (SP.visCur == null) visNext();
    var V = VIS[SP.visCur] || VIS[0], rows;
    try { rows = V.draw(f); } catch (e) { rows = [[], [], [], [], [], []]; }
    var tag = " VIS: " + V.tag + " ";
    return rows.map(function (segs, i) {
      var lab = i === 0 ? [S("vtag", tag)] : [S("", rep(" ", tag.length))];
      return row([S("", " ")].concat(lab, [S("dim", "\u2502 ")], segs));
    });
  }
  function render(st) {
    var SP = NF422.sp, f = SP.f, e = spEl(), px = SP.px, fresh = !!(px && Date.now() - SP.pxAt <= 6000);
    var pxl = spProxyLine(), pct = st.pct, pctSrc = pct != null ? "player" : "";
    if (pct == null && pxl && st.stage !== "opening stream") { pct = pxl.pct; pctSrc = "proxy"; }
    var M = meta(), SR = source(px, fresh), v = fresh && px && P.vod ? px.vod : null, lv = fresh && px && !P.vod ? px.live : null;
    if (!SP.t0 || SP.t0Title !== P.title) { SP.t0 = Date.now(); SP.t0Title = P.title; }
    var el = (Date.now() - SP.t0) / 1000;
    var L = [];
    /* frame top + emblem */
    var tag = " STARTUP LINK ";
    L.push([S("fr", "\u2554\u2550\u2550"), S("hd", " NICKFLIX "), S("fr", "\u2550 OS \u2550"), S("rb", tag), S("fr", rep("\u2550", WI - 2 - 10 - 6 - tag.length) + "\u2557")]);
    var right = [
      [S("dim", "STAGE  "), S("st", st.stage.toUpperCase())],
      [S("dim", "LINK   "), S("v", "T+" + el.toFixed(1) + " s")],
      [S("dim", "PROXY  "), S("v", SR.ours ? "nfproxy " + (SR.ver || "?") : "direct play")]
    ];
    if (SP.banCur == null || SP.thCur == null) lookNext();
    var BN = BANNERS[SP.banCur] || BANNERS[0];
    var themeCls = THEMES[SP.thCur] || "";
    if (e.className !== themeCls) e.className = themeCls;
    for (var k = 0; k < 3; k++) {
      var left = [S("", " ")].concat(bannerSide(f, k, false), [S("", " ")], bannerSegs(BN.rows[k], f, k), [S("", " ")], bannerSide(f, k, true));
      var usedL = len(left), rs = Math.max(56, usedL + 2);
      left.push(S("", rep(" ", Math.max(1, rs - usedL))));
      L.push(row(left.concat(right[k])));
    }
    L.push(rule("\u2560", "\u2563"));
    /* title */
    var badge = " " + M.type + " ";
    var tl = [S("", "  "), S("ti", cut(M.title, 52)), S("", "  ")];
    if (M.year) tl.push(S("yr", "(" + M.year + ")"), S("", "  "));
    var used = len(tl) + badge.length + 2;
    tl.push(S("", rep(" ", Math.max(1, WI - used))), S("ty", badge), S("", "  "));
    L.push(row(tl));
    if (M.sub) L.push(row([S("", "  "), S("dim", M.type === "LIVE" ? "now    " : M.type === "SERIES" ? "" : "genre  "), S("epi", cut(M.sub, 70))]));
    /* pipeline */
    var outage = !!(v && v.state === "outage");
    var sp1 = v && v.ratio != null ? Math.max(0.35, Math.min(2.2, v.ratio)) : 1;
    var m1 = outage ? "stop" : SR.key === "wait" ? "wait" : "flow", m2 = st.stage === "reconnecting" ? "stop" : "flow";
    var n1 = "[ " + SR.node + " ]", qn = SR.ours ? "[ QNAP SPOOL ]" : "[ DIRECT ]", tv = "[ TV ]";
    var seg1 = 12, seg2 = 12;
    var pl = [S("", "  "), S("nd " + SR.cls, n1), S("", " "), S(m1 === "stop" ? "pw" : "pk", link(seg1, f, sp1, m1) + "\u25B8"), S("", " "),
      S("nd qn", qn), S("", " "), S(m2 === "stop" ? "pw" : "pk", link(seg2, f + 2, 1, m2) + "\u25B8"), S("", " "), S("nd tv", tv)];
    L.push(row(pl));
    /* source + debrid */
    L.push(row([S("", "  "), S("lb", "SOURCE    "), S(SR.cls + " b", SR.label), S("dim", "   via "), S("v", SR.host)]));
    if (P.vod) L.push(row([S("", "  "), S("lb", "DEBRID    "), S(SR.dbCls, SR.db)]));
    var spec = streamSpec();
    var pst = v ? String(v.state || "") : lv ? "live" : "";
    var pstTxt = { full: "reserve full", filling: "filling", paced: "provider pacing", outage: "provider outage", missing: "missing at provider", live: "live relay" }[pst] || pst;
    L.push(row([S("", "  "), S("lb", "STREAM    "), S("v", spec || "detecting\u2026"), S("dim", pstTxt ? "    proxy state: " : ""), S(outage ? "pw" : "v", pstTxt)]));
    L.push(rule("\u2560", "\u2563", "BUFFER"));
    /* buffer battery gauge (3 rows) */
    var ahead = "";
    if (v) {
      if (v.ahead_s != null) ahead = secs(v.ahead_s) + " ahead";
      else if (v.cushion_s) ahead = secs(v.cushion_s) + " ahead";
      if (v.ahead_mb != null) ahead += (ahead ? " \u00B7 " : "") + (+v.ahead_mb).toFixed(1) + " MB ahead";
    } else if (lv) ahead = (lv.ring_s || 0).toFixed(1) + " s in the cushion";
    batteryRows(pct, f, ahead, pctSrc, st.stage).forEach(function (r) { L.push(r); });
    /* spool + throughput */
    if (v) {
      var spool = v.spool === false ? "RAM window only" : (v.pinned ? "pinned download on disk" : v.spool ? "disk spool ON" : "spool");
      var stored = v.stored_mb != null ? mb(v.stored_mb) + " banked" : v.window_mb != null ? mb(v.window_mb) + " in window" : "";
      L.push(row([S("", "  "), S("lb", "SPOOL     "), S("v", spool), S("dim", stored ? "  \u00B7  " : ""), S("v", stored), S("dim", v.target_s ? "  \u00B7  target " : ""), S("v", v.target_s ? secs(v.target_s) : "")]));
      var thr = [];
      if (v.intake_mbps != null) thr.push((+v.intake_mbps).toFixed(1) + " Mb/s in");
      if (v.send_mbps != null) thr.push((+v.send_mbps).toFixed(1) + " Mb/s to TV");
      if (v.ratio != null) thr.push((+v.ratio).toFixed(1) + "\u00D7 playback");
      if (v.bitrate_mbps) thr.push("stream " + (+v.bitrate_mbps).toFixed(1) + " Mb/s");
      L.push(row([S("", "  "), S("lb", "SPEED     "), S("v", thr.join("  \u00B7  ") || "measuring\u2026")]));
    } else if (lv) {
      L.push(row([S("", "  "), S("lb", "RING      "), S("v", (lv.ring_s || 0).toFixed(1) + " s ring  \u00B7  " + (lv.cushion_s || 0).toFixed(1) + " s cushion"), S("dim", lv.clients != null ? "  \u00B7  clients " : ""), S("v", lv.clients != null ? String(lv.clients) : "")]));
      L.push(row([S("", "  "), S("lb", "SPEED     "), S("v", Math.round((lv.kbps || 0) / 100) / 10 + " Mb/s live feed" + (lv.send_mbps != null ? "  \u00B7  " + (+lv.send_mbps).toFixed(1) + " Mb/s to TV" : ""))]));
    } else if (SR.ours) {
      L.push(row([S("", "  "), S("lb", "SPOOL     "), S("dim", "waiting for proxy stats\u2026")]));
    }
    L.push(rule("\u2560", "\u2563", "PIPELINE"));
    /* stage checklist */
    var stage = st.stage, resolved = stage !== "opening stream" || !!(v || lv) || el > 1.5;
    var srcDone = !P.vod ? !!(lv || resolved) : (!SR.ours || (SR.key !== "wait"));
    var steps = [
      ["RESOLVE", resolved ? "ok" : "cur"],
      [P.vod ? "DEBRID / UPSTREAM" : "LIVE UPSTREAM", !resolved ? "todo" : srcDone ? "ok" : "cur"],
      ["BUFFER", "cur"],
      ["PLAYBACK", "todo"]
    ];
    if (pct != null && pct >= 100) steps[2][1] = "ok";
    var cl = [S("", "  ")];
    steps.forEach(function (s, i) {
      var mark = s[1] === "ok" ? "\u2713" : s[1] === "cur" ? (f % 2 ? "\u25CF" : "\u00B7") : " ";
      if (i) cl.push(S("dim", " \u2500\u25B8 "));
      cl.push(S("brk", "["), S(s[1] === "ok" ? "bok" : s[1] === "cur" ? "cur" : "dim", mark), S("brk", "] "), S(s[1] === "ok" ? "ok" : s[1] === "cur" ? "cur" : "dim", s[0]));
    });
    L.push(row(cl));
    /* status line + hex pulse */
    var dots = ["   ", ".  ", ".. ", "..."][Math.floor(f / 3) % 4];
    var msg = stage === "opening stream" ? "negotiating stream" : stage.indexOf("reconnecting") === 0 ? "re-establishing connection" : stage === "refilling buffer" ? "refilling buffer \u00B7 streaming bytes into the player" : "streaming bytes into the player";
    L.push(row([S("", "  "), S("sp", SPIN[f % SPIN.length]), S("", " "), S("stx", msg + dots)]));
    visRows(f).forEach(function (r) { L.push(r); });
    L.push([S("fr", "\u255A" + rep("\u2550", WI) + "\u255D")]);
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
