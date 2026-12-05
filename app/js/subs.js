/* NickFlix 4.19 - subtitles.
   Sources (best first): embedded AVPlay TEXT tracks in the preferred language (also live captions when the stream
   carries them), a sidecar .srt next to a My Media file (served by nfproxy /subs/nas when NF_MEDIA_MAP is set, or by
   Twonky), then OpenSubtitles.com fetched + cached by the home proxy (/subs/best; the API key lives only on the NAS).
   Pause bar: UP focuses the CC button, OK turns subtitles on/off, LEFT/RIGHT picks a track, DOWN/BACK leaves.
   The remote's CC / Caption key toggles subtitles anywhere in the player (live too).
   Settings > Subtitles (per profile): default on/off, language + fallback, 8 style presets with live preview, size,
   background, position, timing offset, prefer SDH, "Download subtitles when missing". */
"use strict";
var SB_VER = "4.19.0";
var SB_LANGS = [["en", "English", "eng"], ["fr", "French", "fre|fra"], ["es", "Spanish", "spa"], ["de", "German", "ger|deu"], ["it", "Italian", "ita"], ["pt", "Portuguese", "por"],
  ["nl", "Dutch", "dut|nld"], ["sv", "Swedish", "swe"], ["no", "Norwegian", "nor|nob|nno"], ["da", "Danish", "dan"], ["fi", "Finnish", "fin"], ["pl", "Polish", "pol"],
  ["ru", "Russian", "rus"], ["uk", "Ukrainian", "ukr"], ["el", "Greek", "gre|ell"], ["tr", "Turkish", "tur"], ["ar", "Arabic", "ara"], ["he", "Hebrew", "heb"],
  ["hi", "Hindi", "hin"], ["ja", "Japanese", "jpn"], ["ko", "Korean", "kor"], ["zh", "Chinese", "chi|zho"]];
var SB_STYLES = [
  { id: "classic", n: "Classic", d: "White, black outline", fg: "#ffffff", font: "600 1em/1.25 sans-serif", sh: "outline", bg: 0 },
  { id: "yellow", n: "Yellow", d: "DVD-style yellow, outline", fg: "#ffe14a", font: "700 1em/1.25 sans-serif", sh: "outline", bg: 0 },
  { id: "boxed", n: "Boxed", d: "White on a black box", fg: "#ffffff", font: "500 1em/1.3 sans-serif", sh: "none", bg: 80 },
  { id: "large", n: "Large high-contrast", d: "Big bold white on black", fg: "#ffffff", font: "800 1.25em/1.25 sans-serif", sh: "outline", bg: 100 },
  { id: "minimal", n: "Small minimal", d: "Light, small, soft shadow", fg: "#f2f2f2", font: "400 .8em/1.3 sans-serif", sh: "soft", bg: 0 },
  { id: "cinema", n: "Cinema", d: "Serif with a drop shadow", fg: "#fffaf0", font: "600 1.05em/1.3 Georgia, 'Times New Roman', serif", sh: "drop", bg: 0 },
  { id: "neon", n: "Neon", d: "NickFlix red glow", fg: "#ffffff", font: "700 1em/1.25 sans-serif", sh: "neon", bg: 35 },
  { id: "retro", n: "Retro terminal", d: "Green monospace", fg: "#7dff7a", font: "600 .95em/1.3 'Courier New', monospace", sh: "outline", bg: 60 }
];
var SB_SIZES = [["s", "Small", 34], ["m", "Medium", 46], ["l", "Large", 58], ["xl", "Extra large", 72]];
var SB_BGS = [["auto", "Style default"], ["0", "None"], ["25", "25%"], ["50", "50%"], ["75", "75%"], ["100", "Solid"]];
var SB_POS = [["bottom", "Bottom"], ["raised", "Raised (clear of TV logos)"], ["top", "Top"]];
var SB = { gen: 0, tracks: [], emb: -1, ext: null, extLang: "", extSrc: "", sel: "off", timer: null, hideT: null, status: "", ccF: false, px: null, pxT: 0, busy: false, embText: "" };
function sbCfg() {
  var d = { on: false, lang: "en", lang2: "fr", style: "classic", size: "m", bg: "auto", pos: "bottom", off: 0, dl: true, sdh: false };
  if (!PD) return d;
  var s = PD.sub || (PD.sub = {}); for (var k in d) if (s[k] === undefined) s[k] = d[k];
  return s;
}
function sbLangName(c) { for (var i = 0; i < SB_LANGS.length; i++) if (SB_LANGS[i][0] === c) return SB_LANGS[i][1]; return c ? c.toUpperCase() : "Off"; }
function sbLang2(code3) {   // AVPlay "eng" -> "en"
  code3 = String(code3 || "").toLowerCase();
  for (var i = 0; i < SB_LANGS.length; i++) if (code3 === SB_LANGS[i][0] || new RegExp("^(" + SB_LANGS[i][2] + ")$").test(code3)) return SB_LANGS[i][0];
  return code3.slice(0, 2);
}
function sbStyle(id) { for (var i = 0; i < SB_STYLES.length; i++) if (SB_STYLES[i].id === id) return SB_STYLES[i]; return SB_STYLES[0]; }
function sbShadow(sh) {
  return sh === "outline" ? "-2px -2px 0 #000,2px -2px 0 #000,-2px 2px 0 #000,2px 2px 0 #000,0 0 6px #000" : sh === "soft" ? "0 2px 6px rgba(0,0,0,.9)" :
    sh === "drop" ? "4px 4px 3px rgba(0,0,0,.95),0 0 10px rgba(0,0,0,.6)" : sh === "neon" ? "0 0 6px #e50914,0 0 14px #e50914,0 0 28px rgba(229,9,20,.7),2px 2px 0 #000" : "none";
}
/* apply style to a caption element (the player overlay or the settings preview) */
function sbApply(el, c, scale) {
  c = c || sbCfg(); var st = sbStyle(c.style), px = 46; SB_SIZES.forEach(function (s) { if (s[0] === c.size) px = s[2]; });
  var bg = c.bg === "auto" ? st.bg : +c.bg;
  el.style.fontSize = Math.round(px * (scale || 1)) + "px";
  var line = el.querySelector(".sb-line") || el;
  line.style.font = st.font; line.style.color = st.fg; line.style.textShadow = sbShadow(st.sh);
  line.style.background = bg > 0 ? "rgba(0,0,0," + (bg / 100) + ")" : "transparent";
  line.style.padding = bg > 0 ? ".12em .45em" : "0";
  el.classList.remove("sb-bottom", "sb-raised", "sb-top"); el.classList.add("sb-" + (c.pos || "bottom"));
}
/* ---------- SRT / VTT parsing ---------- */
function sbTime(s) { var m = /(?:(\d+):)?(\d{1,2}):(\d{2})[,.](\d{1,3})/.exec(s); if (!m) return -1; return ((+(m[1] || 0)) * 3600 + (+m[2]) * 60 + (+m[3])) * 1000 + +(m[4] + "00").slice(0, 3); }
function sbParse(txt) {
  txt = String(txt || "").replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  var out = [], blocks = txt.split(/\n{2,}/);
  blocks.forEach(function (b) {
    var lines = b.split("\n").filter(function (x) { return x.trim() !== ""; }); if (!lines.length) return;
    var i = 0; while (i < lines.length && lines[i].indexOf("-->") < 0) i++; if (i >= lines.length) return;
    var p = lines[i].split("-->"), a = sbTime(p[0]), z = sbTime(p[1] || ""); if (a < 0 || z < 0) return;
    var t = lines.slice(i + 1).join("\n").trim(); if (t) out.push({ a: a, z: Math.max(z, a + 300), t: t });
  });
  out.sort(function (x, y) { return x.a - y.a; });
  return out;
}
function sbFind(cues, t) {   // binary search: cue showing at t
  var lo = 0, hi = cues.length - 1, best = -1;
  while (lo <= hi) { var mid = (lo + hi) >> 1; if (cues[mid].a <= t) { best = mid; lo = mid + 1; } else hi = mid - 1; }
  var res = [];
  for (var i = best; i >= 0 && i > best - 4; i--) if (cues[i].a <= t && cues[i].z > t) res.unshift(cues[i]);
  return res;
}
function sbSafe(t) {   // escape, keep <i>/<b>/<u>, drop other tags and ASS {\...} codes
  t = String(t || "").replace(/\{\\[^}]*\}/g, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  t = t.replace(/&lt;(\/?)(i|b|u)&gt;/gi, "<$1$2>").replace(/&lt;\/?[a-z][^&]*?&gt;/gi, "");
  return t.replace(/\n/g, "<br>");
}
/* ---------- overlay ---------- */
function sbEl() {
  var e = document.getElementById("nf-subs"); if (e) return e;
  e = ce("div", "sb-wrap"); e.id = "nf-subs"; e.appendChild(ce("span", "sb-line")); document.body.appendChild(e); return e;
}
function sbShow(html) {
  var e = sbEl(), l = e.querySelector(".sb-line");
  if (!html) { e.style.display = "none"; l.innerHTML = ""; return; }
  sbApply(e); l.innerHTML = html; e.style.display = "block";
}
/* ---------- proxy (/subs/*) ---------- */
function sbXhr(url, ms) {
  return new Promise(function (res) {
    var x = new XMLHttpRequest(); try { x.open("GET", url, true); x.timeout = ms || 15000; } catch (e) { res({ status: 0, text: "" }); return; }
    x.onload = function () { res({ status: x.status, text: x.responseText || "", hdr: function (h) { try { return x.getResponseHeader(h) || ""; } catch (e) { return ""; } } }); };
    x.onerror = x.ontimeout = function () { res({ status: 0, text: "" }); };
    try { x.send(); } catch (e2) { res({ status: 0, text: "" }); }
  });
}
function sbPxList() {
  var l = []; try { if (typeof PX === "object" && PX.ok === true && PX.url) l.push(pxNorm(PX.url)); } catch (e) {}
  try { pxUrls().forEach(function (u) { u = u.replace(/\/+$/, ""); if (l.indexOf(u) < 0) l.push(u); }); } catch (e2) {}
  return l;
}
function sbProxy() {   // -> {url, enabled} of the first proxy that answers /subs/status (cached 5 min)
  if (SB.px && Date.now() - SB.pxT < 300000) return Promise.resolve(SB.px);
  var l = sbPxList(), i = 0;
  function next() {
    if (i >= l.length) { SB.px = { url: "", enabled: false }; SB.pxT = Date.now() - 240000; return SB.px; }
    var u = l[i++];
    return sbXhr(u + "/subs/status", 4000).then(function (r) {
      if (r.status !== 200) return next();
      var j = {}; try { j = JSON.parse(r.text); } catch (e) {}
      SB.px = { url: u, enabled: !!j.enabled, media: !!j.media }; SB.pxT = Date.now(); return SB.px;
    });
  }
  return Promise.resolve().then(next);
}
function sbIds() {   // ids + title for the current title
  var it = P.item || {}, o = { q: String(it.n || "").replace(/\s*\(\d{4}\)\s*$/, ""), year: it.y || "" };
  var m = null; try { if (it.nas && typeof NAS === "object" && NAS.meta && it.k) m = NAS.meta[it.k]; } catch (e) {}
  var imdb = it.imdb || (m && /^tt\d+$/.test(m.id || "") ? m.id : ""), tmdb = it.tm || (m && m.tm) || "";
  if (P.ep && (P.ep.s || P.ep.e)) { o.season = P.ep.s; o.episode = P.ep.e; if (imdb) o.parent_imdb = imdb; if (tmdb) o.parent_tmdb = tmdb; }
  else { if (imdb) o.imdb = imdb; if (tmdb) o.tmdb = tmdb; }
  if (it.t === "series" || P.ep) o.type = "episode"; else o.type = "movie";
  return o;
}
function sbQS(o) { var a = []; for (var k in o) if (o[k] !== "" && o[k] != null) a.push(k + "=" + encodeURIComponent(o[k])); return a.join("&"); }
function sbNasFile() {   // sidecar candidates for a My Media file
  try { if (!P.item || !P.item.nas) return null; var f = typeof nasVer === "function" ? nasVer(P.item) : null; return f ? { path: f.f || "", link: f.u || "" } : null; } catch (e) { return null; }
}
/* fetch external subtitles for the current VOD title: sidecar first, then OpenSubtitles (if allowed) */
function sbFetchExt(gen, force) {
  var c = sbCfg(); if (!P.vod) return Promise.resolve(false);
  var langs = [c.lang]; if (c.lang2 && c.lang2 !== "off" && c.lang2 !== c.lang) langs.push(c.lang2);
  SB.busy = true; sbStatus("Looking for subtitles\u2026");
  var nf = sbNasFile();
  return sbProxy().then(function (px) {
    var steps = [];
    if (nf && nf.path && px.url && px.media) steps.push(function () { return sbXhr(px.url + "/subs/nas?" + sbQS({ f: nf.path, lang: langs.join(",") }), 8000).then(function (r) { return r.status === 200 ? { t: r.text, lang: r.hdr("X-Sub-Lang") || c.lang, src: "sidecar" } : null; }); });
    if (nf && nf.link) steps.push(function () { return sbXhr(nf.link.replace(/\.[A-Za-z0-9]{2,4}(\?.*)?$/, ".srt"), 6000).then(function (r) { return r.status === 200 && r.text.indexOf("-->") > 0 ? { t: r.text, lang: c.lang, src: "sidecar" } : null; }); });
    if (px.url && px.enabled && (c.dl || force)) steps.push(function () {
      var q = sbIds(); q.lang = langs.join(","); q.hi = c.sdh ? 1 : 0;
      return sbXhr(px.url + "/subs/best?" + sbQS(q), 30000).then(function (r) { return r.status === 200 && r.text.indexOf("-->") > 0 ? { t: r.text, lang: r.hdr("X-Sub-Lang") || c.lang, src: "OpenSubtitles", rel: r.hdr("X-Sub-Release") } : null; });
    });
    var i = 0;
    function run() {
      if (gen !== SB.gen) return false;
      if (i >= steps.length) return false;
      return steps[i++]().then(function (r) {
        if (gen !== SB.gen) return false;
        if (r) { var cues = sbParse(r.t); if (cues.length > 3) { SB.ext = cues; SB.extLang = sbLang2(r.lang); SB.extSrc = r.src; return true; } }
        return run();
      });
    }
    return run();
  }).then(function (ok) { SB.busy = false; if (gen === SB.gen) sbStatus(ok ? "" : (SB.tracks.length ? "" : "No subtitles found")); return ok; }, function () { SB.busy = false; return false; });
}
/* ---------- embedded tracks (AVPlay) ---------- */
function sbScan() {
  SB.tracks = [];
  if (!P.useAV) return SB.tracks;
  try {
    var l = webapis.avplay.getTotalTrackInfo() || [];
    for (var i = 0; i < l.length; i++) if (String(l[i].type) === "TEXT") {
      var x = {}; try { x = JSON.parse(l[i].extra_info || "{}"); } catch (e) {}
      SB.tracks.push({ index: l[i].index, lang: sbLang2(x.track_lang || x.language || ""), raw: x.track_lang || "" });
    }
  } catch (e2) {}
  return SB.tracks;
}
function sbOptions() {   // Off, embedded tracks, external
  var o = [{ id: "off", n: "Off" }];
  SB.tracks.forEach(function (t, i) { o.push({ id: "emb:" + i, n: sbLangName(t.lang) + (SB.tracks.length > 1 ? " (track " + (i + 1) + ")" : "") + " \u00b7 in video" }); });
  if (SB.ext) o.push({ id: "ext", n: sbLangName(SB.extLang) + " \u00b7 " + (SB.extSrc === "sidecar" ? "file on NAS" : "downloaded") });
  else if (P.vod) o.push({ id: "find", n: "Find subtitles online" });
  return o;
}
function sbSelect(id) {
  SB.sel = id; SB.embText = ""; sbShow("");
  clearInterval(SB.timer); SB.timer = null;
  var silent = true;
  if (id.indexOf("emb:") === 0) {
    var t = SB.tracks[+id.slice(4)];
    if (t) { try { webapis.avplay.setSelectTrack("TEXT", t.index); } catch (e) {} silent = false; try { webapis.avplay.setSubtitlePosition(-(sbCfg().off || 0)); } catch (e1) {} }
  } else if (id === "ext" && SB.ext) {
    SB.timer = setInterval(sbTickExt, 200);
  }
  try { if (P.useAV) webapis.avplay.setSilentSubtitle(silent); } catch (e2) {}
  sbPaintCC();
}
function sbTickExt() {
  if (!P.open || SB.sel !== "ext" || !SB.ext) { clearInterval(SB.timer); SB.timer = null; return; }
  var t = curTimes().t - (sbCfg().off || 0) * 1;
  var cs = sbFind(SB.ext, t), html = cs.map(function (c) { return sbSafe(c.t); }).join("<br>");
  if (html !== SB.lastHtml) { SB.lastHtml = html; sbShow(html); }
}
/* AVPlay subtitle events: inject into every listener the player sets */
function sbOnSub(dur, text) {
  if (!P.open || SB.sel.indexOf("emb:") !== 0) return;
  clearTimeout(SB.hideT); var h = sbSafe(text); sbShow(h);
  var d = +dur || 0; if (d > 0) SB.hideT = setTimeout(function () { sbShow(""); }, d);
}
(function () {
  try {
    if (!(window.webapis && webapis.avplay && webapis.avplay.setListener)) return;
    var orig = webapis.avplay.setListener;
    webapis.avplay.setListener = function (l) { l = l || {}; var o = l.onsubtitlechange; l.onsubtitlechange = function (d, t, a, b) { try { sbOnSub(d, t); } catch (e) {} if (o) try { o(d, t, a, b); } catch (e2) {} }; return orig.call(webapis.avplay, l); };
  } catch (e) {}
})();
/* pick the best source for the current settings */
function sbBest() {
  var c = sbCfg(), want = [c.lang]; if (c.lang2 && c.lang2 !== "off") want.push(c.lang2);
  for (var w = 0; w < want.length; w++) {
    for (var i = 0; i < SB.tracks.length; i++) if (SB.tracks[i].lang === want[w]) return "emb:" + i;
    if (SB.ext && SB.extLang === want[w]) return "ext";
  }
  if (SB.ext) return "ext";
  return SB.tracks.length ? "emb:0" : "";
}
function sbAutoOn(gen) {
  var b = sbBest(), c = sbCfg(), prefEmb = b && b.indexOf("emb:") === 0 && SB.tracks[+b.slice(4)].lang === c.lang;
  if (prefEmb || !P.vod) { if (b) sbSelect(b); else sbStatus(P.vod ? "" : "No captions on this channel"); return Promise.resolve(); }
  return sbFetchExt(gen).then(function () { if (gen !== SB.gen) return; var b2 = sbBest(); if (b2) sbSelect(b2); });
}
function sbStatus(s) { SB.status = s || ""; sbPaintCC(); if (s && !SC.paused && P.open && /No subtitles|No captions/.test(s)) try { toast(s, 2500); } catch (e) {} }
/* called once playback runs */
function sbStart() {
  var gen = SB.gen; sbScan();
  if (sbCfg().on) sbAutoOn(gen); else { try { if (P.useAV) webapis.avplay.setSilentSubtitle(true); } catch (e) {} }
  sbPaintCC();
}
function sbReset() { SB.gen++; SB.tracks = []; SB.ext = null; SB.extLang = ""; SB.sel = "off"; SB.status = ""; SB.ccF = false; SB.lastHtml = ""; clearInterval(SB.timer); SB.timer = null; clearTimeout(SB.hideT); sbShow(""); clearInterval(SB.waitT); }
var _startPlaybackSb = startPlayback;
startPlayback = function (title, urls, vod, resumeMs) {
  sbReset(); var gen = SB.gen, n = 0;
  var r = _startPlaybackSb.apply(this, arguments);
  SB.waitT = setInterval(function () { if (gen !== SB.gen || !P.open || ++n > 240) { clearInterval(SB.waitT); return; } if (P.started) { clearInterval(SB.waitT); setTimeout(function () { if (gen === SB.gen) sbStart(); }, 1200); } }, 500);
  return r;
};
var _closePlayerSb = closePlayer;
closePlayer = function () { sbReset(); return _closePlayerSb.apply(this, arguments); };
/* toggle (pause bar OK / CC key): remembers the choice for this profile */
function sbToggle() {
  var c = sbCfg();
  if (SB.sel !== "off") { sbSelect("off"); c.on = false; savePD(); try { toast("Subtitles off"); } catch (e) {} return; }
  c.on = true; savePD(); sbScan();
  var gen = SB.gen, b = sbBest();
  if (b) { sbSelect(b); try { toast("Subtitles on \u00b7 " + sbLabel()); } catch (e) {} return; }
  if (!P.vod) { sbStatus("No captions on this channel"); return; }
  sbFetchExt(gen, true).then(function (ok) { if (gen !== SB.gen) return; var b2 = sbBest(); if (b2) { sbSelect(b2); try { toast("Subtitles on \u00b7 " + sbLabel()); } catch (e) {} } else sbStatus(sbProxyHint()); });
}
function sbProxyHint() { return !SB.px || !SB.px.url ? "No subtitles in this video (home proxy offline)" : !SB.px.enabled ? "No subtitles in this video (downloads not set up)" : "No subtitles found"; }
function sbLabel() { var o = sbOptions(); for (var i = 0; i < o.length; i++) if (o[i].id === SB.sel) return o[i].n; return "Off"; }
function sbCycle(dir) {
  var o = sbOptions(), i = 0; for (var k = 0; k < o.length; k++) if (o[k].id === SB.sel) i = k;
  var n = o[(i + dir + o.length) % o.length];
  if (n.id === "find") { var gen = SB.gen; SB.sel = "off"; sbFetchExt(gen, true).then(function (ok) { if (gen === SB.gen && ok) { sbSelect("ext"); sbCfg().on = true; savePD(); } }); sbPaintCC(); return; }
  sbSelect(n.id); var c = sbCfg(); c.on = n.id !== "off"; savePD();
}
/* ---------- pause bar CC button ---------- */
function sbPaintCC() {
  if (typeof SC !== "object" || !SC.el) return;
  var b = SC.el.querySelector(".sb-cc");
  if (!b) { b = ce("div", "sb-cc"); b.innerHTML = '<span class="sb-cci">CC</span><span class="sb-cct"></span><span class="sb-ccs"></span>'; SC.el.appendChild(b); }
  b.classList.toggle("f", !!SB.ccF); b.classList.toggle("on", SB.sel !== "off");
  b.querySelector(".sb-cct").textContent = "Subtitles: " + (SB.sel === "off" ? "Off" : "On");
  b.querySelector(".sb-ccs").textContent = SB.busy ? "Searching\u2026" : SB.status ? SB.status : SB.ccF ? "OK on/off   \u25C0 \u25B6 " + sbLabel() + "   \u25BC back" : (SB.sel !== "off" ? sbLabel() + "   \u25B2 change" : "\u25B2 subtitles");
}
var _scDrawSb = scDraw;
scDraw = function () { var r = _scDrawSb.apply(this, arguments); try { sbPaintCC(); var b = SC.el.querySelector(".sb-cc"); b.style.display = SC.paused && !SC.on ? "flex" : "none"; if (!SC.paused) SB.ccF = false; sbEl().classList.toggle("sb-lift", SC.el.style.display === "block"); } catch (e) {} return r; };
var _scHideSb = scHide;
scHide = function () { var r = _scHideSb.apply(this, arguments); try { sbEl().classList.remove("sb-lift"); } catch (e) {} return r; };
var _scKeySb = scKey;
scKey = function (dir, rep) { if (SB.ccF && SC.paused && !SC.on) { if (!rep) sbCycle(dir); scDraw(); return; } return _scKeySb.apply(this, arguments); };
/* key handling lives in subkeys.js (loaded before scrub / rating / audio so it sees the keys first) */
(function () { try { if (window.tizen && tizen.tvinputdevice) tizen.tvinputdevice.registerKey("Caption"); } catch (e) {} })();
/* ---------- Settings > Subtitles ---------- */
(function () {
  var i = -1; for (var k = 0; k < ST_CATS.length; k++) if (ST_CATS[k].id === "playback") i = k;
  ST_CATS.splice(i + 1, 0, { id: "subs", ic: "\uD83D\uDCAC", t: "Subtitles", d: "Language, style, size, downloads" });
})();
function sbPreview() {
  var pane = document.querySelector("#settings-inner .s2-pane"); if (!pane) return null;
  var pv = pane.querySelector(".sb-pv");
  if (!pv) { pv = ce("div", "sb-pv"); pv.appendChild(ce("div", "sb-pvbg")); var w = ce("div", "sb-wrap sb-pvw"); w.appendChild(ce("span", "sb-line")); pv.appendChild(w); pv.appendChild(ce("div", "sb-pvl", "Live preview")); pane.appendChild(pv); }
  return pv;
}
function sbPaintPreview() {
  var pv = sbPreview(); if (!pv) return; var c = sbCfg(), w = pv.querySelector(".sb-pvw");
  w.querySelector(".sb-line").innerHTML = "We're gonna need a bigger boat.<br><i>[distant thunder]</i>";
  sbApply(w, c, 0.62); pv.style.display = "block";
}
function sbCycleVal(list, cur, d) { var i = 0; for (var k = 0; k < list.length; k++) if (String(list[k][0]) === String(cur)) i = k; return list[(i + (d || 1) + list.length) % list.length][0]; }
function stSubs(inner, ln) {
  var c = sbCfg();
  stHead(inner, "Subtitles", "For " + PF.name + " only. In the player: pause, press \u25B2 for the CC button (OK on/off, \u25C0 \u25B6 track). The remote's CC key works too.");
  function done(r, paint) { paint(); ST.dirty = false; savePD(true); sbPaintPreview(); if (P.open) { try { if (SB.sel !== "off") { sbShow(""); SB.lastHtml = ""; } } catch (e) {} } }
  stRow(inner, ln, { key: "sb:on", ic: "CC", t: "Subtitles on by default", d: "Start every movie, show and channel with subtitles when they're available.", get: function () { return c.on; }, set: function (v) { c.on = v; sbPaintPreview(); } });
  inner.appendChild(ce("div", "s-sec", "Language"));
  var L = SB_LANGS.map(function (x) { return [x[0], x[1]]; }), L2 = [["off", "None"]].concat(L);
  stRow(inner, ln, { key: "sb:lang", ic: "\uD83C\uDF10", t: "Preferred language", d: "Used first for tracks in the video and for downloads.", val: function () { return sbLangName(c.lang); }, act: function (r, p) { c.lang = sbCycleVal(L, c.lang); done(r, p); } });
  stRow(inner, ln, { key: "sb:lang2", ic: "\u21AA\uFE0F", t: "Fallback language", d: "Used when the preferred language isn't available.", val: function () { return c.lang2 === "off" ? "None" : sbLangName(c.lang2); }, act: function (r, p) { c.lang2 = sbCycleVal(L2, c.lang2); done(r, p); } });
  inner.appendChild(ce("div", "s-sec", "Text style"));
  var sl = ce("div", "s-line sb-styles"), items = [];
  SB_STYLES.forEach(function (s) {
    var b = ce("div", "sb-sty" + (c.style === s.id ? " on" : "")); var sw = ce("div", "sb-wrap sb-sw"); sw.appendChild(ce("span", "sb-line", "Aa"));
    b.appendChild(sw); b.appendChild(ce("div", "sb-stn", s.n)); b.appendChild(ce("div", "sb-std", s.d));
    sbApply(sw, { style: s.id, size: "m", bg: "auto", pos: "bottom" }, 0.9);
    b._key = "sb:st:" + s.id;
    b._act = function () { c.style = s.id; items.forEach(function (x) { x.classList.toggle("on", x._key === b._key); }); savePD(true); sbPaintPreview(); };
    sl.appendChild(b); items.push(b);
  });
  inner.appendChild(sl); lnAdd(ln, sl, items, { hs: 0 });
  stRow(inner, ln, { key: "sb:size", ic: "\uD83D\uDD20", t: "Text size", val: function () { return (SB_SIZES.filter(function (x) { return x[0] === c.size; })[0] || SB_SIZES[1])[1]; }, act: function (r, p) { c.size = sbCycleVal(SB_SIZES, c.size); done(r, p); } });
  stRow(inner, ln, { key: "sb:bg", ic: "\u25A3", t: "Background", d: "Shading behind the text.", val: function () { return SB_BGS.filter(function (x) { return x[0] === String(c.bg); })[0][1]; }, act: function (r, p) { c.bg = sbCycleVal(SB_BGS, c.bg); done(r, p); } });
  stRow(inner, ln, { key: "sb:pos", ic: "\u2195\uFE0F", t: "Position", val: function () { return SB_POS.filter(function (x) { return x[0] === c.pos; })[0][1]; }, act: function (r, p) { c.pos = sbCycleVal(SB_POS, c.pos); done(r, p); } });
  inner.appendChild(ce("div", "s-sec", "Timing"));
  var tl = ce("div", "s-line sb-tline"), tv = ce("div", "sb-tval");
  function tpaint() { var s = (c.off || 0) / 1000; tv.textContent = (s > 0 ? "+" : s < 0 ? "\u2212" : "\u00b1") + Math.abs(s).toFixed(1) + " s  " + (s > 0 ? "(later)" : s < 0 ? "(earlier)" : "(in sync)"); }
  var bm = chip("\u2212 0.5 s  earlier", "", false, function () { c.off = Math.max(-10000, (c.off || 0) - 500); tpaint(); savePD(true); }, "act"),
      b0 = chip("Reset", "", false, function () { c.off = 0; tpaint(); savePD(true); }, "act"),
      bp = chip("+ 0.5 s  later", "", false, function () { c.off = Math.min(10000, (c.off || 0) + 500); tpaint(); savePD(true); }, "act");
  bm._key = "sb:off-"; b0._key = "sb:off0"; bp._key = "sb:off+";
  tl.appendChild(bm); tl.appendChild(b0); tl.appendChild(bp); tl.appendChild(tv); tpaint();
  inner.appendChild(tl); lnAdd(ln, tl, [bm, b0, bp]);
  inner.appendChild(ce("div", "s-sec", "Downloads"));
  var st = ce("div", "s-note", "Checking the home proxy\u2026");
  stRow(inner, ln, { key: "sb:dl", ic: "\u2B07\uFE0F", t: "Download subtitles when missing", d: "If the video has none in your language, fetch them from OpenSubtitles.com through the home proxy (cached on the NAS).", get: function () { return c.dl; }, set: function (v) { c.dl = v; } });
  stRow(inner, ln, { key: "sb:sdh", ic: "\uD83D\uDC42", t: "Prefer SDH / hearing-impaired", d: "Pick subtitles that also describe sounds, e.g. [door slams].", get: function () { return c.sdh; }, set: function (v) { c.sdh = v; } });
  inner.appendChild(st);
  sbProxy().then(function (px) { st.textContent = !px.url ? "Home proxy not reachable \u2013 only subtitles inside the video can be shown." : px.enabled ? "OpenSubtitles downloads are ready (home proxy " + px.url.replace(/^https?:\/\//, "") + ")." : "OpenSubtitles downloads are not set up on the home proxy yet (no API key). Subtitles inside the video still work."; });
  setTimeout(sbPaintPreview, 0);
}
var _renderSettingsSb = renderSettings;
renderSettings = function (keepKey) {
  var pv = document.querySelector("#settings-inner .sb-pv"); if (pv) pv.style.display = "none";
  if (stCur() === "subs") {
    // renderSettings' dispatch table is local: run it on a known page, then replace the pane with ours
    var sh = stShell(); sh.av.src = avatarSrc(PF.av); sh.nm.textContent = PF.name;
    var pin = sh.pin; pin.textContent = ""; pin.style.transform = "";
    var ln = ST.ln = LN(pin, 360); stSubs(pin, ln);
    if (keepKey && keepKey !== "\u0000" && lnFind(ln, keepKey)) {} else if (!keepKey) { ln.li = 0; ln.ci = 0; }
    stNavMark(); if (ST.zone === "pane") lnFocus(ln); return;
  }
  return _renderSettingsSb.apply(this, arguments);
};
