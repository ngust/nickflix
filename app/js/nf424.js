/* NickFlix 4.24.0
   1. Rating buttons: drawn SVG icons (thumbs down / up / double up / never show) in same-size circles grouped in one capsule.
      The 4.14-4.23 buttons used colour-emoji glyphs: the TV's emoji font sits low and to one side of its line box, the double
      thumbs was two glyphs wider than the circle, and the focused button grew into a pill (label inline), pushing Back off the row.
      The label now shows as a tooltip under the focused circle, so the row never changes width. The player Rate panel uses the
      same icons and can reach all four choices.
   2. Pause screen: dimmed full-screen layout with the show name, "S5:E2 · The Puffy Shirt", a short description, a cleaner time
      bar (elapsed / time left / ends at), key hints, and two chips (Subtitles, Buffer screen).
   3. Real episode titles + season: generic provider titles ("DSTV - S04E01", "Episode 5", "S05E02", the show name, file names)
      are filled from TVmaze (keyless; the app has no TMDB key) and cached per show for 14 days; missing descriptions too.
   4. Buffer screen from the pause menu (UP UP, or the BLUE key while paused): the 4.23 terminal display with live /status stats.
      Read-only - it never touches playback or asks the proxy to refill. BACK closes it.
   5. Intro themes: Settings > App & intro > Intro: Random / one theme / Off, plus a preview row for each theme.
   6. Show / movie info page: backdrop hero, cleaner meta + button row (Play/Resume, Episodes, More Info, My List, rating, Back),
      season chips and episode rows with season + real titles. "More Info" opens a full details view: full plot, ratings,
      cast with characters (and photos for shows), creators / director / writers, genres, runtime, years, seasons, episodes,
      status, network / country. Sources: provider info (TMDB-based), TVmaze (shows) and Cinemeta (IMDb data), all keyless, cached. */
"use strict";
var N4 = { bcF: false };

/* ---------- 1. rating icons ---------- */
var N4_THUMB = "M1 21h4V9H1v12zm22-11c0-1.1-.9-2-2-2h-6.31l.95-4.57.03-.32c0-.41-.17-.79-.44-1.06L14.17 1 7.59 7.59C7.22 7.95 7 8.45 7 9v10c0 1.1.9 2 2 2h9c.83 0 1.54-.5 1.84-1.22l3.02-7.05c.09-.23.14-.47.14-.73v-2z";
function n4Icon(v) {
  v = String(v); var o = '<svg viewBox="0 0 24 22" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">';
  if (v === "1") o += '<path fill="currentColor" d="' + N4_THUMB + '"/>';
  else if (v === "-1") o += '<path fill="currentColor" transform="rotate(180 12 11)" d="' + N4_THUMB + '"/>';
  else if (v === "2") o += '<defs><mask id="n4m2" maskUnits="userSpaceOnUse" x="0" y="0" width="24" height="22"><rect width="24" height="22" fill="#fff"/><path transform="translate(7.4 6.6) scale(.72)" d="' + N4_THUMB + '" fill="#000" stroke="#000" stroke-width="3.4"/></mask></defs>' +
    '<g mask="url(#n4m2)"><path fill="currentColor" transform="translate(-.6 0) scale(.72)" d="' + N4_THUMB + '"/></g><path fill="currentColor" transform="translate(7.4 6.6) scale(.72)" d="' + N4_THUMB + '"/>';
  else o += '<circle cx="12" cy="11" r="8.6" fill="none" stroke="currentColor" stroke-width="2.6"/><path d="M5.9 4.9 18.1 17.1" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/>';
  return o + "</svg>";
}
var _rateButtons424 = rateButtons;
rateButtons = function (it) {
  var b = _rateButtons424.apply(this, arguments);
  b.forEach(function (x) { x.classList.add("r4"); var i = x.querySelector(".ri"); if (i) i.innerHTML = n4Icon(x._rv); });
  return b;
};
rpRender = function () {
  if (!RP.el) { RP.el = document.createElement("div"); RP.el.id = "nf-rate"; document.body.appendChild(RP.el); }
  var cur = rtGet(RP.it), h = "<div class='rh'>Rate " + String(RP.it.n || "this").replace(/[<>&]/g, "") + "</div><div class='rs'>Ratings shape what NickFlix suggests for you</div>";
  RATE_VALS.forEach(function (v, i) { h += "<span class='ro" + (v === cur ? " on" : "") + (v === -2 && v === cur ? " hate" : "") + (i === RP.sel ? " f" : "") + "'><span class='ri4'>" + n4Icon(v) + "</span><span class='rl'>" + RT_LBL[v] + "</span></span>"; });
  RP.el.innerHTML = h; RP.el.style.display = "block";
};
var _rpKey424 = rpKey;
rpKey = function (k) { if (k === "right") { RP.sel = Math.min(RATE_VALS.length - 1, RP.sel + 1); rpRender(); return; } return _rpKey424.apply(this, arguments); };

/* ---------- 3. episode titles (TVmaze, cached) ---------- */
function n4Norm(s) { return String(s || "").toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").replace(/^(the|a|an) /, "").trim(); }
function n4ShowName(n) {
  var s = String(n || "").replace(/^\s*(\[[^\]]*\]|[A-Z0-9]{2,6})\s*[-|:\u2022]\s+/, "");
  s = s.replace(/[\[(]\s*(19|20)\d\d\s*[\])]/g, " ").replace(/\b(4K|UHD|FHD|HD|SD|HEVC|H265|MULTI|DUAL|VOSTFR|SUB|DUB)\b/gi, " ");
  return s.replace(/\s+/g, " ").trim();
}
function n4Year(n) { var m = String(n || "").match(/[\[(]\s*((19|20)\d\d)\s*[\])]/); return m ? +m[1] : 0; }
/* the real title in a provider episode title, or "" when it is generic */
function n4Clean(t, show) {
  t = String(t || "").replace(/\.(mkv|mp4|avi|ts|m4v|mov|webm)$/i, "").trim(); if (!t) return "";
  var m = t.match(/\bS\d{1,3}\s*[EX]\s*\d{1,4}\b/i) || t.match(/\b\d{1,2}x\d{1,3}\b/);
  var r = m ? t.slice(m.index + m[0].length) : t;
  r = r.replace(/^[\s\-\u2013\u2014:.|_]+/, "").replace(/[\s\-\u2013\u2014:.|_]+$/, "").trim();
  if (!r) return "";
  if (/\b(480p|720p|1080p|2160p|x264|x265|h264|hevc|web-?dl|webrip|bluray|hdtv|aac|ddp?5)\b/i.test(r)) return "";
  if (/^(episode|episodio|[eé]pisode|ep|e|folge|chapter|cap[ií]tulo|part)\.?\s*\d+$/i.test(r)) return "";
  if (/^\d+$/.test(r)) return "";
  var nr = n4Norm(r); if (show && (nr === n4Norm(show) || nr === n4Norm(n4ShowName(show)))) return "";
  return r;
}
var _epTitle424 = epTitle;
epTitle = function (e) {
  if (e && e._n4t) return e._n4t;
  var c = n4Clean(e && e.title, typeof D !== "undefined" && D.item ? D.item.n : "");
  return c || ("Episode " + ((e && e.episode_num) || ""));
};
var _n3EpPlot424 = n3EpPlot;
n3EpPlot = function (e) { var t = _n3EpPlot424(e); if (!t && e && e._n4d) t = _n3EpPlot424({ info: { plot: e._n4d } }); return t; };
function n4Strip(h, n) { var t = String(h || "").replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim(); if (n && t.length > n) { t = t.slice(0, n - 1); t = t.slice(0, Math.max(n - 60, t.lastIndexOf(" "))) + "\u2026"; } return t; }
var N4C = { mem: {}, busy: {} }, N4_TTL = 14 * 86400000;
function n4CacheGet(store, key) { var m = N4C.mem[store + key]; if (m) return m; var all = lsGet(store, {}) || {}, e = all[key]; if (e && Date.now() - e.at < N4_TTL) { N4C.mem[store + key] = e; return e; } return null; }
function n4CachePut(store, key, val, cap) {
  val.at = Date.now(); N4C.mem[store + key] = val; var all = lsGet(store, {}) || {}; all[key] = val;
  var ks = Object.keys(all).sort(function (a, b) { return (all[b].at || 0) - (all[a].at || 0); });
  ks.slice(cap).forEach(function (k) { delete all[k]; });
  try { lsSet(store, all); } catch (e) { var o = {}; o[key] = val; try { lsSet(store, o); } catch (e2) {} }
}
var N4_TVM = "https://api.tvmaze.com";
function n4ShowKey(it) { return n4Norm(n4ShowName(it.n)) + "|" + (it.y || n4Year(it.n) || ""); }
/* TVmaze show (episodes, cast, crew) for a series item; cb(entry or null) */
function n4Show(it, cb) {
  var key = n4ShowKey(it), c = n4CacheGet("nf_tvm4", key);
  if (c && !c.none && !c.air) c = null;   /* 4.36.0: entries saved before air dates were kept are fetched again once */
  if (c) { cb(c.none ? null : c); return; }
  if (N4C.busy[key]) { N4C.busy[key].push(cb); return; } N4C.busy[key] = [cb];
  function done(v) { var l = N4C.busy[key] || []; delete N4C.busy[key]; l.forEach(function (f) { try { f(v); } catch (e) {} }); }
  function fail(net) { if (!net) n4CachePut("nf_tvm4", key, { none: 1 }, 30); done(null); }
  var name = n4ShowName(it.n), yr = +(it.y || n4Year(it.n) || 0);
  function full(id) {
    getJSON(N4_TVM + "/shows/" + id + "?embed[]=episodes&embed[]=cast&embed[]=crew", 12000).then(function (s) {
      var E = (s._embedded || {}), eps = {}, n = 0;
      (E.episodes || []).forEach(function (e) { if (e.season != null && e.number != null) { eps[e.season + ":" + e.number] = [e.name || "", n4Strip(e.summary, 260), e.airdate || ""]; n++; } });
      var seasons = {}; (E.episodes || []).forEach(function (e) { seasons[e.season] = 1; });
      var v = { id: s.id, name: s.name, eps: eps, epn: n, air: 1, sn: Object.keys(seasons).length, sum: n4Strip(s.summary, 1400), genres: s.genres || [], status: s.status || "", rt: s.averageRuntime || s.runtime || 0,
        prem: s.premiered || "", end: s.ended || "", net: (s.network && s.network.name) || (s.webChannel && s.webChannel.name) || "", ctry: (s.network && s.network.country && s.network.country.name) || "",
        rating: s.rating && s.rating.average || 0, imdb: (s.externals || {}).imdb || "", img: s.image && (s.image.original || s.image.medium) || "", lang: s.language || "",
        cast: (E.cast || []).slice(0, 14).map(function (x) { return { n: x.person && x.person.name || "", c: x.character && x.character.name || "", img: x.person && x.person.image && x.person.image.medium || "" }; }),
        crea: (E.crew || []).filter(function (x) { return x.type === "Creator"; }).map(function (x) { return x.person.name; }).slice(0, 4) };
      n4CachePut("nf_tvm4", key, v, 12); done(v);
    }, function () { fail(true); });
  }
  if (it.imdb && /^tt\d+$/.test(it.imdb)) { getJSON(N4_TVM + "/lookup/shows?imdb=" + it.imdb, 9000).then(function (s) { if (s && s.id) full(s.id); else search(); }, search); }
  else search();
  function search() {
    getJSON(N4_TVM + "/search/shows?q=" + encodeURIComponent(name), 9000).then(function (r) {
      var nn = n4Norm(name), best = null;
      (r || []).forEach(function (x) { var s = x.show || {}, py = +(String(s.premiered || "").slice(0, 4)) || 0;
        if (n4Norm(s.name) !== nn) return; if (yr && py && Math.abs(py - yr) > 1) return; if (!best) best = s; });
      if (best) full(best.id); else fail(false);
    }, function () { fail(true); });
  }
}
function n4ApplyEps(it, v) {
  if (!v || !v.eps || typeof D === "undefined" || D.item !== it) return false;
  var ch = false;
  Object.keys(D.eps).forEach(function (s) { (D.eps[s] || []).forEach(function (e, i) {
    var en = +(e.episode_num || i + 1), x = v.eps[(+s) + ":" + en]; if (!x) return;
    if (x[0] && !e._n4t && !n4Clean(e.title, it.n)) { e._n4t = x[0]; ch = true; }
    if (x[1] && !e._n4d && !_n3EpPlot424(e)) { e._n4d = x[1]; ch = true; }
    if (x[2] && e._n436air !== x[2]) { e._n436air = x[2]; ch = true; }   /* 4.36.0: TVmaze air date */
  }); });
  if (ch) D.flat.forEach(function (f) { var e = n3EpById(f.id); if (e) f.title = epTitle(e); });
  if (ch && P && P.ep) { var pe = n3EpById(P.ep.id); if (pe) P.ep.title = epTitle(pe); }
  return ch;
}

/* ---------- 6. details page redesign + More Info ---------- */
function n4Btn(label, cls, act) { var b = ce("div", "btn n4b" + (cls ? " " + cls : ""), label); b._act = act; return b; }
function n4GoEpisodes() { var ln = D.ln; if (!D.seasons || !D.seasons.length) return; ln.li = ln.lines.length > 2 ? 2 : 1; ln.ci = 0; lnFocus(ln); }
var _renderDetails424 = renderDetails;
renderDetails = function (status) {
  _renderDetails424.apply(this, arguments);
  try { n4Details(); } catch (e) { try { console.log("n4Details " + e); } catch (x) {} }
};
function n4Details() {
  var it = D.item, ln = D.ln, line = ln && ln.lines[0], det = $("details"); if (!it || !line) return;
  det.classList.add("d424");
  var bg = $("d-bg"); det.classList.toggle("d424-nobd", !it.bd);
  var items = line.items, el = line.el;
  if (it.t !== "live" && !line._n4) {
    line._n4 = true;
    var at = -1; items.forEach(function (b, i) { if (at < 0 && /My List/.test(b.textContent)) at = i; }); if (at < 0) at = items.length - 1;
    var add = [];
    if (it.t === "series") add.push(n4Btn("\u2261\u00a0 Episodes", "", function () { if (D.seasons && D.seasons.length) n4GoEpisodes(); else toast(D.loaded ? "No episodes available yet" : "Still loading\u2026"); }));
    add.push(n4Btn("\u24D8\u00a0 More Info", "", function () { n4MoreOpen(it); }));
    add.forEach(function (b) { el.insertBefore(b, items[at]); });
    Array.prototype.splice.apply(items, [at, 0].concat(add));
    var rb = items.filter(function (b) { return b.classList.contains("rate"); });
    if (rb.length) { var g = ce("span", "rt-grp"); el.insertBefore(g, rb[0]); rb.forEach(function (b) { g.appendChild(b); }); }
    if (ln.li === 0 && ln.ci > 0 && ln.ci >= at) ln.ci += add.length;
  }
  var kk = det.querySelector(".kicker");
  if (kk && it.t === "series" && D.seasons && D.seasons.length) { var ne = 0; D.seasons.forEach(function (s) { ne += (D.eps[s] || []).length; }); kk.textContent = "Series  \u00b7  " + D.seasons.length + (D.seasons.length === 1 ? " season" : " seasons") + "  \u00b7  " + ne + " episodes"; }
  if (it.t === "series" && D.season) {
    var rows = $("d-body").querySelectorAll(".ep");
    for (var i = 0; i < rows.length; i++) { var en = rows[i].querySelector(".en"); if (en && !en._n4) { en._n4 = 1; var n = en.textContent.replace(/^E/, ""); en.innerHTML = "<b>SEASON " + D.season + "</b>E" + n; } }
    var eh = det.querySelector(".d-eps-h"); if (eh) eh.textContent = "Season " + D.season + "  \u00b7  " + (D.eps[D.season] || []).length + " episodes";
    if (D.loaded && D._n4req !== it) { D._n4req = it; n4Show(it, function (v) { D._n4show = v; if (n4ApplyEps(it, v) && D.open && D.item === it) renderDetails(""); }); }
  }
  lnFocus(ln);
}
var _openDetails424 = openDetails;
openDetails = function (item) { D._n4req = null; D._n4show = null; if (MI.open) n4MoreClose(); return _openDetails424.apply(this, arguments); };
var _closeDetails424 = closeDetails;
closeDetails = function () { if (MI.open) n4MoreClose(); return _closeDetails424.apply(this, arguments); };

/* Cinemeta (IMDb data) for movies and as a ratings source for shows */
var N4_CM = "https://v3-cinemeta.strem.io";
function n4Cine(it, type, imdb, cb) {
  var key = type + "|" + (imdb || n4ShowKey(it)), c = n4CacheGet("nf_cm4", key); if (c) { cb(c.none ? null : c); return; }
  function meta(id) {
    getJSON(N4_CM + "/meta/" + type + "/" + id + ".json", 10000).then(function (r) {
      var m = r && r.meta; if (!m) { n4CachePut("nf_cm4", key, { none: 1 }, 40); cb(null); return; }
      var v = { id: id, name: m.name || "", desc: m.description || "", cast: (m.cast || []).slice(0, 12), dir: m.director || [], wri: m.writer || [], genres: m.genres || m.genre || [], rt: m.runtime || "",
        imdbR: m.imdbRating || "", rel: m.releaseInfo || m.year || "", released: m.released || "", ctry: m.country || "", awards: m.awards || "", bg: m.background || "" };
      n4CachePut("nf_cm4", key, v, 40); cb(v);
    }, function () { cb(null); });
  }
  if (imdb && /^tt\d+$/.test(imdb)) { meta(imdb); return; }
  var name = n4ShowName(it.n), yr = +(it.y || n4Year(it.n) || 0);
  getJSON(N4_CM + "/catalog/" + type + "/top/search=" + encodeURIComponent(name) + ".json", 10000).then(function (r) {
    var nn = n4Norm(name), best = null;
    ((r && r.metas) || []).forEach(function (x) { var y = +(String(x.releaseInfo || x.year || "").slice(0, 4)) || 0; if (best || n4Norm(x.name) !== nn) return; if (yr && y && Math.abs(y - yr) > 1) return; best = x; });
    if (best) meta(best.id); else { n4CachePut("nf_cm4", key, { none: 1 }, 40); cb(null); }
  }, function () { cb(null); });
}
var MI = { open: false, el: null, it: null, stops: [], si: 0, ci: 0, show: null, cm: null };
function n4E(s) { return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); }
function n4Arr(x) { return Array.isArray(x) ? x : String(x || "").split(/\s*,\s*/).filter(function (s) { return s; }); }
function n4Uniq(a) { var o = [], s = {}; a.forEach(function (x) { var k = n4Norm(x); if (x && !s[k]) { s[k] = 1; o.push(x); } }); return o; }
function n4Min(m) { m = +m || 0; if (!m) return ""; var h = Math.floor(m / 60), r = Math.round(m % 60); return h ? h + "h" + (r ? " " + r + "m" : "") : r + "m"; }
function n4DurMin(d) { if (!d) return 0; if (/^\d+$/.test(String(d))) return Math.round(+d / 60); var p = String(d).split(":"); if (p.length >= 2) return (+p[0]) * 60 + (+p[1]); var m = String(d).match(/(\d+)\s*min/); return m ? +m[1] : 0; }
/* pure: merge provider item + TVmaze + Cinemeta into one view model (tested in t424) */
function n4MoreModel(it, sh, cm) {
  sh = sh || {}; cm = cm || {};
  var ser = it.t === "series", nEp = 0; if (ser && D.item === it && D.seasons) D.seasons.forEach(function (s) { nEp += (D.eps[s] || []).length; });
  var plots = [it.plot || "", sh.sum || "", cm.desc || ""].sort(function (a, b) { return b.length - a.length; });
  var m = { kind: ser ? "Series" : "Movie", title: it.n ? n4ShowName(it.n) || it.n : "", plot: plots[0] || "No description available for this title yet.", tag: it.tagline || "",
    year: "", cert: it.age || "", rt: "", seasons: ser ? (D.item === it && D.seasons ? D.seasons.length : 0) || sh.sn || 0 : 0, eps: ser ? nEp || sh.epn || 0 : 0, status: sh.status || "",
    ratings: [], genres: [], people: [], cast: [], net: sh.net || "", ctry: it.country || sh.ctry || cm.ctry || "", awards: cm.awards || "" };
  if (ser) { var y0 = String(sh.prem || it.y || "").slice(0, 4), y1 = String(sh.end || "").slice(0, 4); m.year = y0 ? y0 + (sh.status === "Ended" && y1 && y1 !== y0 ? "\u2013" + y1 : sh.status === "Running" ? "\u2013" : "") : String(cm.rel || ""); }
  else m.year = String(it.y || cm.rel || "").slice(0, 4);
  var rmin = ser ? (sh.rt || n4DurMin(it.dur) || n4DurMin(cm.rt)) : (n4DurMin(it.dur) || n4DurMin(cm.rt));
  m.rt = rmin ? n4Min(rmin) + (ser ? " / episode" : "") : "";
  if (it.r > 0) m.ratings.push({ k: it.tm ? "TMDB" : "Rating", v: (+it.r).toFixed(1), s: "/10" });
  if (cm.imdbR) m.ratings.push({ k: "IMDb", v: cm.imdbR, s: "/10" });
  if (sh.rating) m.ratings.push({ k: "TVmaze", v: (+sh.rating).toFixed(1), s: "/10" });
  m.genres = n4Uniq(n4Arr(it.genre).concat(sh.genres || [], n4Arr(cm.genres))).slice(0, 6);
  var dir = n4Uniq(n4Arr(it.dir).concat(n4Arr(cm.dir))), crea = sh.crea || [], wri = n4Uniq(n4Arr(cm.wri));
  if (crea.length) m.people.push(["Created by", crea.join(", ")]);
  if (dir.length) m.people.push([ser ? "Directors" : "Director", dir.slice(0, 4).join(", ")]);
  if (wri.length && !ser) m.people.push(["Writers", wri.slice(0, 4).join(", ")]);
  if (m.net) m.people.push(["Network", m.net]);
  if (m.ctry) m.people.push(["Country", m.ctry]);
  if (sh.prem) m.people.push(["First aired", sh.prem + (sh.end ? "   \u00b7   Last aired " + sh.end : "")]);
  else if (cm.released) m.people.push(["Released", String(cm.released).slice(0, 10)]);
  if (m.awards) m.people.push(["Awards", m.awards]);
  if (sh.cast && sh.cast.length) m.cast = sh.cast.map(function (c) { return { n: c.n, c: c.c, img: c.img }; });
  else m.cast = n4Uniq(n4Arr(it.cast).concat(n4Arr(cm.cast))).slice(0, 12).map(function (n) { return { n: n, c: "", img: "" }; });
  return m;
}
function n4Ini(n) { return String(n || "").split(/\s+/).map(function (w) { return w.charAt(0); }).join("").slice(0, 2).toUpperCase(); }
function n4MoreRender() {
  var it = MI.it, m = n4MoreModel(it, MI.show, MI.cm), el = MI.el; if (!el) return;
  var facts = [m.year, m.cert ? '<span class="mi-cert">' + n4E(m.cert) + "</span>" : "", m.rt, m.seasons ? m.seasons + (m.seasons === 1 ? " season" : " seasons") : "", m.eps ? m.eps + " episodes" : "", m.status].filter(function (x) { return x; });
  var h = '<div class="mi-bg"' + (it.bd || it.ic ? ' style="background-image:url(&quot;' + n4E(it.bd || it.ic) + '&quot;)"' : "") + '></div><div class="mi-shade"></div><div class="mi-in">';
  h += '<div class="mi-k">' + m.kind + (MI.busy ? '  <span class="mi-ld">\u25CC loading details\u2026</span>' : "") + '</div><div class="mi-t">' + n4E(m.title) + "</div>";
  if (m.tag) h += '<div class="mi-tag">' + n4E(m.tag) + "</div>";
  h += '<div class="mi-facts">' + facts.map(function (f) { return /^</.test(f) ? f : n4E(f); }).join('<i>\u2022</i>') + "</div>";
  if (m.ratings.length) h += '<div class="mi-rt">' + m.ratings.map(function (r) { return '<span class="mi-r"><b class="mi-r-' + r.k.toLowerCase() + '">' + r.k + "</b>" + n4E(r.v) + "<small>" + r.s + "</small></span>"; }).join("") + "</div>";
  if (m.genres.length) h += '<div class="mi-g">' + m.genres.map(function (g) { return "<span>" + n4E(g) + "</span>"; }).join("") + "</div>";
  h += '<div class="mi-btns"><div class="btn primary mi-b" data-a="play">\u25B6\u00a0 Play</div><div class="btn mi-b" data-a="back">\u2190 Back</div></div>';
  h += '<div class="mi-sec mi-stop">Overview</div><div class="mi-plot">' + n4E(m.plot) + "</div>";
  if (m.people.length) h += '<div class="mi-ppl">' + m.people.map(function (p) { return '<div class="mi-p"><span>' + n4E(p[0]) + "</span>" + n4E(p[1]) + "</div>"; }).join("") + "</div>";
  if (m.cast.length) {
    h += '<div class="mi-sec">Cast</div><div class="mi-cast"><div class="mi-crow">';
    m.cast.forEach(function (c) { h += '<div class="mi-c">' + (c.img ? '<div class="mi-ph" style="background-image:url(&quot;' + n4E(c.img) + '&quot;)"></div>' : '<div class="mi-ph mi-ini">' + n4E(n4Ini(c.n)) + "</div>") + '<div class="mi-cn">' + n4E(c.n) + "</div>" + (c.c ? '<div class="mi-cc">' + n4E(c.c) + "</div>" : "") + "</div>"; });
    h += "</div></div>";
  }
  h += '<div class="mi-src">Info: ' + ["provider (TMDB)", MI.show ? "TVmaze" : "", MI.cm ? "IMDb via Cinemeta" : ""].filter(function (x) { return x; }).join(" \u00b7 ") + "     \u25B2\u25BC move   \u25C0\u25B6 cast   BACK close</div></div>";
  el.innerHTML = h;
  MI.stops = [{ items: [].slice.call(el.querySelectorAll(".mi-b")), y: 0 }];
  var cs = [].slice.call(el.querySelectorAll(".mi-c")); if (cs.length) MI.stops.push({ items: cs, cast: 1 });
  if (MI.si >= MI.stops.length) MI.si = 0;
  n4MoreFocus();
}
function n4MoreFocus() {
  var el = MI.el; if (!el) return; [].forEach.call(el.querySelectorAll(".f"), function (x) { x.classList.remove("f"); });
  var st = MI.stops[MI.si]; if (!st) return; if (MI.ci >= st.items.length) MI.ci = st.items.length - 1; if (MI.ci < 0) MI.ci = 0;
  var f = st.items[MI.ci]; f.classList.add("f");
  var inn = el.querySelector(".mi-in"), ce4 = el.querySelector(".mi-cast"); inn.style.transform = st.cast && ce4 ? "translateY(" + Math.min(0, -(ce4.offsetTop + ce4.offsetHeight + 80 - 1000)) + "px)" : "translateY(0)";
  if (st.cast) { var row = el.querySelector(".mi-crow"); row.style.transform = "translateX(" + Math.min(0, -(f.offsetLeft - 560)) + "px)"; }
}
function n4MoreOpen(it) {
  var det = $("details"); if (!MI.el) { MI.el = ce("div", ""); MI.el.id = "nf-more"; }
  det.appendChild(MI.el); MI.el.className = ""; MI.open = true; MI.it = it; MI.si = 0; MI.ci = 0; MI.show = it.t === "series" && D._n4show || null; MI.cm = null; MI.busy = true;
  n4MoreRender();
  var pend = 0, fin = function () { if (--pend <= 0) MI.busy = false; if (MI.open && MI.it === it) n4MoreRender(); };
  if (it.t === "series") {
    pend = 1; n4Show(it, function (v) { MI.show = v; pend++; n4Cine(it, "series", (v && v.imdb) || it.imdb, function (c) { MI.cm = c; fin(); }); fin(); });
  } else { pend = 1; n4Cine(it, "movie", it.imdb, function (c) { MI.cm = c; fin(); }); }
}
function n4MoreClose() { MI.open = false; if (MI.el) { MI.el.className = "off"; MI.el.innerHTML = ""; } try { lnFocus(D.ln); } catch (e) {} }
function n4MoreKey(k) {
  var st = MI.stops[MI.si];
  if (k === "back") { n4MoreClose(); return; }
  if (k === "left" || k === "right") { MI.ci += k === "left" ? -1 : 1; n4MoreFocus(); return; }
  if (k === "down" && MI.si < MI.stops.length - 1) { MI.si++; MI.ci = 0; n4MoreFocus(); return; }
  if (k === "up" && MI.si > 0) { MI.si--; MI.ci = 0; n4MoreFocus(); return; }
  if (k === "enter" && st && !st.cast) {
    var a = st.items[MI.ci].getAttribute("data-a"); n4MoreClose();
    if (a === "play") { var l0 = D.ln.lines[0]; if (l0 && l0.items[0] && l0.items[0]._act) l0.items[0]._act(); }
  }
}
var _detailsKey424 = detailsKey;
detailsKey = function (k) { if (MI.open) { n4MoreKey(k); return; } return _detailsKey424.apply(this, arguments); };

/* ---------- 2. pause screen ---------- */
function n4PauseInfo() {
  var it = P.item || {}, o = { k: "", show: "", ep: "", desc: "" };
  if (P.ep) {
    var e = n3EpById(P.ep.id), t = e ? epTitle(e) : (n4Clean(P.ep.title, it.n) || "");
    o.k = "Paused  \u00b7  Series"; o.show = n4ShowName(it.n || "") || it.n || String(P.title || "").split("  \u2022  ")[0];
    o.ep = "S" + P.ep.s + ":E" + P.ep.e + (t && !/^Episode \d*$/.test(t) ? "  \u00b7  " + t : "");
    if (n3EpDescOn() && e) o.desc = n3EpPlot(e);
  } else {
    o.k = "Paused  \u00b7  " + (it.t === "movies" ? "Movie" : "Now playing"); o.show = String(P.title || it.n || "");
    var b = []; if (it.y) b.push(it.y); if (it.genre) b.push(String(it.genre).split(/\s*,\s*/).slice(0, 2).join(" / ")); o.ep = b.join("  \u00b7  ");
    if (n3EpDescOn() && it.plot) o.desc = n3EpPlot({ info: { plot: it.plot } });
  }
  return o;
}
var _scDraw424 = scDraw;
scDraw = function () {
  var r = _scDraw424.apply(this, arguments);
  try {
    var el = SC.el; if (!el) return r;
    var top = el.querySelector(".n4-top");
    if (!top) {
      top = ce("div", "n4-top"); top.innerHTML = '<div class="n4-k"></div><div class="n4-show"></div><div class="n4-ep"></div><div class="n4-desc"></div>'; el.appendChild(top);
      var ks = ce("div", "n4-keys"); ks.innerHTML = "<span><kbd>OK</kbd>Play</span><span><kbd>\u25C0 \u25B6</kbd>Skip</span><span><kbd>\u25B2</kbd>Subtitles</span><span><kbd>\u25B2\u25B2</kbd>Buffer screen</span><span><kbd>\u25BC</kbd>Rate</span><span><kbd>BACK</kbd>Exit</span>"; el.appendChild(ks);
      var bc = ce("div", "n4-bc"); bc.innerHTML = '<span class="n4-bci">\u2590\u2588\u258C</span><span class="n4-bct">Buffer screen</span><span class="n4-bcs"></span>'; el.appendChild(bc);
    }
    if (!SC.paused) N4.bcF = false;
    if (SC.paused && !SC.on) {
      var o = n4PauseInfo(), q = function (c) { return el.querySelector("." + c); };
      if (q("n4-show").textContent !== o.show) q("n4-show").textContent = o.show;
      q("n4-k").textContent = o.k; q("n4-ep").textContent = o.ep; q("n4-desc").textContent = o.desc;
      var b2 = q("n4-bc"); b2.classList.toggle("f", !!N4.bcF); q("n4-bcs").textContent = N4.bcF ? "OK open   \u25BC back" : "\u25B2\u25B2 or BLUE";
    }
  } catch (e) {}
  return r;
};

/* ---------- 4. buffer screen from pause (read-only) ---------- */
var BV = { open: false, el: null, t: null, f: 0, t0: 0, polled: 0 };
function n4BufEl() { if (BV.el) return BV.el; var e = document.createElement("pre"); e.id = "nfbuf"; e.className = "off"; ($("player") || document.body).appendChild(e); BV.el = e; return e; }
function n4BufModel() {
  var v = n3Vod(), ok = !!(v && n3Same(v) && pxIsOurs(P.curURL || "")), c = { t: 0 }; try { c = curTimes(); } catch (e) {}
  if (!ok) return null;
  return { title: String(P.title || "").replace(/\s+/g, " "), why: "view", mode: "view", target: v.target_s || (nf422Is4K() ? 300 : 180), ahead_s: v.ahead_s, stored_mb: v.stored_mb, ahead_mb: v.ahead_mb,
    ratio: v.ratio, eta_s: v.eta_s, intake: v.intake_mbps, br: v.bitrate_mbps || v.play_mbps, state: v.state, full: v.state === "full", at: c.t || 0, since: Math.round((Date.now() - BV.t0) / 1000), outage_s: v.outage_s || 0,
    source: v.source || "", pinned: !!v.pinned, debrid: (typeof NF423 === "object" && NF423.px && NF423.px.debrid) || null };
}
function n4BufLines(m, f) {
  if (!m) {
    var dl = !pxCfg().on ? "home proxy is off \u2013 this title plays direct from the provider" : !pxIsOurs(P.curURL || "") ? "this title is playing direct (not through the home proxy)" : "waiting for proxy stats\u2026";
    return [[{ c: "sp", t: N3SP[Math.floor(f / 2) % 4] }, { c: "", t: " " }, { c: "hd", t: "nickflix" }, { c: "dim", t: " \u25B8 " }, { c: "rb", t: "buffer screen" }], [{ c: "dim", t: "  " + dl } ], [],
      [{ c: "dim", t: "  playback  " }, { c: "v", t: "paused \u2013 nothing changes while this is open" }], [], [{ c: "ok", t: "  \u25B8 BACK closes" }]];
  }
  var L = n3ResLines(m, f);
  L.forEach(function (l) { l.forEach(function (x) { if (x.c === "rb") x.t = "buffer screen"; if (x.c === "ok") x.t = "  \u25B8 BACK closes  \u00b7  playback stays paused"; }); });
  var st = { full: "reserve full \u2013 the NAS spool has plenty banked", filling: "filling the NAS spool ahead of you", paced: "provider is pacing this title", outage: "provider dropped out \u2013 the spool is covering", missing: "title missing at the provider" }[m.state] || ("proxy state: " + (m.state || "unknown"));
  L[1] = [{ c: "dim", t: "  live proxy stats  \u00b7  " + st }];
  return L;
}
function n4BufRender() { var e = n4BufEl(), L = n4BufLines(n4BufModel(), BV.f); e.innerHTML = L.map(function (l) { return l.map(function (x) { return x.c ? '<span class="' + x.c + '">' + n3Esc(x.t) + "</span>" : n3Esc(x.t); }).join(""); }).join("\n"); }
function n4BufTick() { if (!BV.open || !P.open) { n4BufClose(); return; } BV.f++; if (BV.f % 12 === 1 && pxCfg().on) n3Refresh(); n4BufRender(); }
function n4BufOpen() {
  if (!P.open) return; BV.open = true; document.body.classList.add("n4bv"); BV.f = 0; BV.t0 = Date.now(); N4.bcF = false; var e = n4BufEl(); e.className = "";
  try { pdiag("bufscreen", "open"); } catch (x) {}
  clearInterval(BV.t); BV.t = setInterval(n4BufTick, 125); n4BufTick();
}
function n4BufClose() { BV.open = false; document.body.classList.remove("n4bv"); clearInterval(BV.t); BV.t = null; if (BV.el) { BV.el.className = "off"; BV.el.innerHTML = ""; } try { if (SC.paused) scDraw(); } catch (e) {} }
var _closePlayer424 = closePlayer;
closePlayer = function () { if (BV.open) n4BufClose(); N4.bcF = false; return _closePlayer424.apply(this, arguments); };
(function () { try { if (window.tizen && tizen.tvinputdevice) tizen.tvinputdevice.registerKey("ColorF3Blue"); } catch (e) {} })();
/* runs first (nf424k.js registers the listener before subkeys / scrub / rate) */
window.N4K = function (e) {
  if (typeof P !== "object" || !P.open || typeof keyName !== "function") return;
  var k = keyName(e), c = e.keyCode || e.which;
  function stop() { e.preventDefault(); e.stopPropagation(); if (e.stopImmediatePropagation) e.stopImmediatePropagation(); }
  if (BV.open) { stop(); if (k === "back" || k === "enter" || c === 406) n4BufClose(); return; }
  if (typeof SC !== "object" || !SC.paused || SC.on || !P.vod) { N4.bcF = false; return; }
  if (c === 406) { stop(); n4BufOpen(); return; }
  if (N4.bcF) {
    stop();
    if (k === "enter") n4BufOpen();
    else if (k === "down") { N4.bcF = false; if (typeof SB === "object") SB.ccF = true; scDraw(); }
    else if (k === "back") { N4.bcF = false; scDraw(); }
    return;
  }
  if (typeof SB === "object" && SB.ccF && k === "up") { stop(); SB.ccF = false; N4.bcF = true; scDraw(); }
};
if (typeof scCan === "function") { var _scCan424 = scCan; scCan = function () { return !BV.open && !N4.bcF && _scCan424.apply(this, arguments); }; }

/* ---------- 5. intro settings: Random / one theme / Off + previews ---------- */
function n4IntroMode() { if (!introEnabled()) return "off"; var p = ""; try { p = localStorage.getItem("nf_intro_style") || ""; } catch (e) {} return NFI_VARIANTS.indexOf(p) >= 0 ? p : "random"; }
function n4IntroSet(m) {
  try {
    if (m === "off") localStorage.setItem("nf_intro", "0");
    else { localStorage.setItem("nf_intro", "1"); if (m === "random") localStorage.removeItem("nf_intro_style"); else localStorage.setItem("nf_intro_style", m); }
  } catch (e) {}
}
function n4IntroLabel(m) { return m === "off" ? "Off" : m === "random" ? "Random" : introMeta(m).n; }
var _stApp424 = stApp;
stApp = function (inner, ln) {
  var real = stRow;
  stRow = function (inn, l, o) {
    if (o && o.key === "tog:intro") {
      return real(inn, l, { key: "in:theme", ic: "\uD83C\uDFAC", t: "Intro", d: "Random plays a different theme every launch (never the same one twice in a row). Pick one theme to always play it, or Off. Any key skips.",
        val: function () { return n4IntroLabel(n4IntroMode()); },
        act: function (r, paint) { var o2 = ["random"].concat(NFI_VARIANTS, ["off"]), i = o2.indexOf(n4IntroMode()); n4IntroSet(o2[(i + 1) % o2.length]); paint(); ST.dirty = true; toast("Intro: " + n4IntroLabel(n4IntroMode())); } });
    }
    var row = real(inn, l, o);
    if (o && o.key === "tog:minilive") {
      inn.appendChild(ce("div", "s-sec", "Intro themes  \u00b7  OK plays a preview"));
      NFI_VARIANTS.forEach(function (v) { var mt = introMeta(v); real(inn, l, { key: "in:pv:" + v, ic: "\u25B6\uFE0F", t: mt.n, d: mt.d + "  \u00b7  " + mt.len.toFixed(1) + " s", go: 1, act: function () { try { var o0 = document.getElementById("intro"); if (o0) o0.remove(); NFI.on = false; } catch (e) {} playIntro({ force: true, variant: v }); } }); });
    }
    return row;
  };
  try { return _stApp424.apply(this, arguments); } finally { stRow = real; }
};
