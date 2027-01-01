/* NickFlix 4.24.1 - series episodes survive a provider outage, real episode titles on the pause screen
   for shows started from Continue Watching, and an easier-to-find Buffer screen.
   Root cause (Dec 14, 2026): the provider's player_api get_series_info started answering {} for every show,
   so the details page had no seasons/episodes to draw. 4.24.1 keeps the last good episode list per show,
   retries, says plainly what is wrong, offers Resume from the saved episode, and shows the TVmaze guide. */
"use strict";
var N5 = { si: "nf_si5", cap: 30, tries: {}, guide: null, gs: null, retryT: null, emptyAt: {} };
function n5Compact(r) {
  var o = { info: {}, episodes: {} }, inf = (r && r.info) || {};
  ["name", "plot", "cast", "director", "genre", "releaseDate", "rating", "backdrop_path", "cover", "tmdb", "episode_run_time", "youtube_trailer"].forEach(function (k) { if (inf[k] != null && inf[k] !== "") o.info[k] = inf[k]; });
  if (Array.isArray(o.info.backdrop_path)) o.info.backdrop_path = o.info.backdrop_path.slice(0, 1);
  var eps = r && r.episodes, add = function (s, e) {
    var i = e.info || {}, x = { id: e.id, episode_num: e.episode_num, season: e.season != null ? e.season : s, title: e.title || "", container_extension: e.container_extension || "mp4", info: {} };
    if (i.air_date) x.info.air_date = i.air_date; if (i.releasedate) x.info.releasedate = i.releasedate; if (i.release_date) x.info.release_date = i.release_date;   /* 4.36.0: keep air dates in the saved episode list */
    if (i.duration_secs) x.info.duration_secs = i.duration_secs; if (i.duration) x.info.duration = i.duration; if (i.plot) x.info.plot = String(i.plot).slice(0, 300);
    (o.episodes[s] = o.episodes[s] || []).push(x);
  };
  if (eps && !Array.isArray(eps)) { for (var s in eps) if (Array.isArray(eps[s])) eps[s].forEach(function (e) { add(String(s), e); }); }
  else if (Array.isArray(eps)) eps.forEach(function (e) { add(String(e.season || 1), e); });
  return o;
}
function n5HasEps(r) { var e = r && r.episodes; if (!e) return false; if (Array.isArray(e)) return e.length > 0; for (var s in e) if (Array.isArray(e[s]) && e[s].length) return true; return false; }
function n5CacheGet(id) { var all = lsGet(N5.si, {}) || {}; return all[String(id)] || null; }
function n5CachePut(id, r) {
  var all = lsGet(N5.si, {}) || {}; all[String(id)] = { at: Date.now(), r: n5Compact(r) };
  var ks = Object.keys(all).sort(function (a, b) { return (all[b].at || 0) - (all[a].at || 0); }); ks.slice(N5.cap).forEach(function (k) { delete all[k]; });
  if (!lsSet(N5.si, all)) { var o = {}; o[String(id)] = all[String(id)]; lsSet(N5.si, o); }
}
/* provider API: get_series_info gets one quick retry, a good answer is cached, an empty one falls back to the cache */
var _api4241 = api;
api = function (action, extra, timeout) {
  var p = _api4241.apply(this, arguments);
  if (action !== "get_series_info") return p;
  var id = (String(extra || "").match(/series_id=(\d+)/) || [])[1];
  function ok(r) { try { if (n5HasEps(r)) { n5CachePut(id, r); delete N5.emptyAt[id]; return r; } } catch (e) {} return null; }
  function fallback(r) {
    var c = n5CacheGet(id); N5.emptyAt[id] = Date.now();
    try { pdiag("series-info-empty", "id=" + id + (c ? " cache" : " nocache")); } catch (e) {}
    if (c && c.r) { var x = JSON.parse(JSON.stringify(c.r)); x._n5cache = c.at; return x; }
    return r || {};
  }
  return p.then(function (r) {
    if (ok(r)) return r;
    var hasAlt = typeof serverList === "function" && serverList().length > 1;
    if (hasAlt && typeof markServerBad === "function" && typeof activeServer === "function") markServerBad(activeServer());
    var wait = hasAlt ? 0 : 1500;
    return (wait ? new Promise(function (res) { setTimeout(res, wait); }) : Promise.resolve()).then(function () { return _api4241(action, extra, Math.min(timeout || 15000, 6000)); })
      .then(function (r2) { return ok(r2) || fallback(r2); }, function () { return fallback(r); });
  }, function (err) {
    var c = n5CacheGet(id); if (c && c.r) return fallback(null); throw err;
  });
};
/* show names like "Seinfeld (US)_msub", "The Office (2005) VP", "Friends (US)" -> "Seinfeld", "The Office", "Friends" */
var _n4ShowName4241 = n4ShowName;
n4ShowName = function (n) {
  var s = String(n || "").replace(/_(msub|sub|fr|en|eng|es|de|it|nl|pt|ar|tr|pl|multi)\b/gi, " ");
  s = _n4ShowName4241(s);
  s = s.replace(/\s*[\[(]\s*(US|UK|CA|AU|NZ|IE|FR|DE|ES|IT|NL|BE|SE|NO|DK|FI|MULTI|EN)\s*[\])]\s*/g, " ");
  s = s.replace(/\s+(NF|VP|MX|AMZN|DSNP|HMAX|ATVP|HULU|PCOK|PMTP)\s*$/i, "");
  return s.replace(/\s+/g, " ").trim();
};
function n5Plain(t) { return !t || /^Episode \d*$/.test(t); }
/* details page: when the provider sent no episodes, say so, offer Resume, show the TVmaze guide, keep retrying */
var _renderDetails4241 = renderDetails;
renderDetails = function (status) {
  _renderDetails4241.apply(this, arguments);
  try { n5Details(); } catch (e) { try { console.log("n5Details " + e); } catch (x) {} }
};
function n5ResumeBtn(it, ln) {
  var ps = getPos(it), ep = ps && ps.ep, line = ln.lines[0]; if (!ep || !ep.id || !line) return;
  var b = line.items[0]; if (!b || !/Play first episode/.test(b.textContent)) return;
  b.textContent = (ep.next ? "\u25B6\u00a0 Rewatch S" : "\u25B6\u00a0 Resume S") + ep.s + ":E" + ep.e + (!ep.next && ps.t > 5000 ? " (" + fmtTime(ps.t) + ")" : "");
  b._act = function () { var c = JSON.parse(JSON.stringify(ps)); c.ep.next = false; if (ep.next) c.t = 0; it._resume = c; resumeItem(it); };
}
function n5Details() {
  var it = D.item, ln = D.ln, body = $("d-body"); if (!it || it.t !== "series" || !ln || !D.loaded) return;
  if (D.seasons && D.seasons.length) {
    if (D._n5cache && !body.querySelector(".n5-note")) { var cn = ce("div", "n5-note n5-soft", "Showing the episode list saved " + n5Ago(D._n5cache) + " \u2013 the provider is not sending episode lists right now."); var eh = body.querySelector(".d-eps-h"); if (eh) body.insertBefore(cn, eh); }
    return;
  }
  n5ResumeBtn(it, ln);
  var tries = N5.tries[it.id] || 1;
  var note = ce("div", "n5-note");
  note.innerHTML = "<b>Episode list unavailable right now</b><br>The IPTV provider sent an empty episode list for this show, so there is nothing to play yet. " +
    "NickFlix keeps asking every minute and the episodes appear here as soon as the provider sends them." + (tries > 1 ? "<br><span class='n5-dim'>Asked " + tries + " times since " + fmtClockSafe(N5.emptyAt["first" + it.id]) + ".</span>" : "");
  body.appendChild(note);
  var rl = ce("div", "d-line n5-rl"), rb = ce("div", "btn n5-retry", "\u21BB Retry now"); rb._act = function () { n5Retry(it, true); }; rl.appendChild(rb); body.appendChild(rl); lnAdd(ln, rl, [rb]);
  var g = N5.guide && N5.guide.it === it ? N5.guide.v : null;
  if (g && g.eps) {
    var ss = {}; Object.keys(g.eps).forEach(function (k) { ss[k.split(":")[0]] = 1; });
    var seasons = Object.keys(ss).filter(function (s) { return +s > 0; }).sort(function (a, b) { return a - b; });
    if (seasons.length) {
      if (!N5.gs || seasons.indexOf(N5.gs) < 0) { var ps = getPos(it); N5.gs = ps && ps.ep && ss[String(ps.ep.s)] ? String(ps.ep.s) : seasons[0]; }
      body.appendChild(ce("div", "d-eps-h n5-gh", "Episode guide (TVmaze) \u2013 not playable until the provider sends the files"));
      var sl = ce("div", "d-line"), si = [];
      seasons.forEach(function (s) { var b = ce("div", "season" + (s === N5.gs ? " sel" : ""), "Season " + s); b._act = function () { N5.gs = s; var li = ln.li; renderDetails(""); ln.li = li; ln.ci = seasons.indexOf(s); lnFocus(ln); }; sl.appendChild(b); si.push(b); });
      body.appendChild(sl); lnAdd(ln, sl, si, { hs: si.length > 6 ? 900 : null });
      var nums = Object.keys(g.eps).filter(function (k) { return k.split(":")[0] === N5.gs; }).map(function (k) { return +k.split(":")[1]; }).sort(function (a, b) { return a - b; });
      nums.forEach(function (n) {
        var x = g.eps[N5.gs + ":" + n], b = ce("div", "ep n5-gep");
        var en = ce("span", "en"); en.innerHTML = "<b>SEASON " + N5.gs + "</b>E" + n; b.appendChild(en); b.appendChild(ce("span", "et", x[0] || ("Episode " + n)));
        b._act = function () { toast("The provider hasn't sent this episode yet \u2013 try again later"); };
        var l2 = ce("div", "d-line"); l2.appendChild(b); body.appendChild(l2); lnAdd(ln, l2, [b]);
      });
    }
  } else if (!N5.guide || N5.guide.it !== it) {
    N5.guide = { it: it, v: null };
    try { n4Show(it, function (v) { if (N5.guide && N5.guide.it === it) { N5.guide.v = v; if (D.open && D.item === it && !(D.seasons && D.seasons.length) && v) renderDetails(""); } }); } catch (e) {}
  }
  ln.li = Math.min(ln.li, ln.lines.length - 1); lnFocus(ln);
  clearTimeout(N5.retryT); N5.retryT = setTimeout(function () { n5Retry(it, false); }, 60000);
}
function fmtClockSafe(t) { try { return fmtClock(t || Date.now()); } catch (e) { return "earlier"; } }
function n5Ago(t) { var m = Math.round((Date.now() - t) / 60000); return m < 2 ? "just now" : m < 120 ? m + " min ago" : m < 2880 ? Math.round(m / 60) + " h ago" : Math.round(m / 1440) + " days ago"; }
function n5Retry(it, manual) {
  if (!D.open || D.item !== it || (D.seasons && D.seasons.length)) return;
  if (!N5.emptyAt["first" + it.id]) N5.emptyAt["first" + it.id] = Date.now();
  N5.tries[it.id] = (N5.tries[it.id] || 1) + 1;
  if (manual) toast("Asking the provider again\u2026");
  _api4241("get_series_info", "series_id=" + it.id, 20000).then(function (r) {
    if (!D.open || D.item !== it) return;
    if (n5HasEps(r)) { n5CachePut(it.id, r); openDetails(it); }
    else { if (manual) toast("Still empty from the provider"); renderDetails(""); }
  }, function () { if (D.open && D.item === it) { if (manual) toast("Provider didn't answer"); renderDetails(""); } });
}
var _openDetails4241 = openDetails;
openDetails = function (item) {
  clearTimeout(N5.retryT); N5.gs = null; D._n5cache = 0;
  if (item && item.t === "series" && !N5.emptyAt["first" + item.id]) N5.emptyAt["first" + item.id] = Date.now();
  return _openDetails4241.apply(this, arguments);
};
var _closeDetails4241 = closeDetails;
closeDetails = function () { clearTimeout(N5.retryT); return _closeDetails4241.apply(this, arguments); };
/* note when openDetails got the cached list (flagged by the api wrapper) */
(function () {
  var _a = api;
  api = function (action, extra) { var p = _a.apply(this, arguments); if (action === "get_series_info") p = p.then(function (r) { if (r && r._n5cache) setTimeout(function () { D._n5cache = r._n5cache; if (D.open) { var li = D.ln.li, ci = D.ln.ci; renderDetails(""); D.ln.li = li; D.ln.ci = ci; lnFocus(D.ln); } }, 0); return r; }); return p; };
})();

/* pause screen: real episode title / plot also when the episode was started from Continue Watching */
function n5EpLookup() {
  if (!P.open || !P.ep || !P.item || P.item.t !== "series" || P.ep._n5) return;
  P.ep._n5 = 1; var ep = P.ep, it = P.item;
  try { n4Show(it, function (v) { if (!v || !v.eps || P.ep !== ep) return; var x = v.eps[(+ep.s) + ":" + (+ep.e)]; if (!x) return; ep._n4t = x[0] || ""; ep._n4d = x[1] || ""; try { if (SC.paused) scDraw(); } catch (e) {} }); } catch (e) {}
}
var _n4PauseInfo4241 = n4PauseInfo;
n4PauseInfo = function () {
  var o = _n4PauseInfo4241.apply(this, arguments);
  try {
    n5EpLookup();
    if (P.ep) {
      var e = n3EpById(P.ep.id), t = e ? epTitle(e) : "";
      if (n5Plain(t) && P.ep._n4t && !/\u00b7/.test(o.ep)) o.ep = "S" + P.ep.s + ":E" + P.ep.e + "  \u00b7  " + P.ep._n4t;
      if (!o.desc && P.ep._n4d && n3EpDescOn()) o.desc = n3EpPlot({ info: { plot: P.ep._n4d } });
    }
  } catch (x) {}
  return o;
};
var _startPlayback4241 = startPlayback;
startPlayback = function () { var r = _startPlayback4241.apply(this, arguments); try { setTimeout(n5EpLookup, 1500); } catch (e) {} return r; };

/* buffer screen: clearer hints, keep the tank lined up on the TV's fonts */
var _n4BufLines4241 = n4BufLines;
n4BufLines = function (m, f) {
  var L = _n4BufLines4241.apply(this, arguments);
  try {
    L.forEach(function (l) { for (var i = 0; i < l.length; i++) if (l[i].c === "tk") { l[i].c = "tk n5tk"; for (var j = i + 1; j < l.length; j++) if (l[j].c === "pc") l[j].c = "pc n5pc"; } });
  } catch (e) {}
  return L;
};
var _scDraw4241 = scDraw;
scDraw = function () {
  var r = _scDraw4241.apply(this, arguments);
  try {
    var el = SC.el; if (!el || !SC.paused || SC.on) return r;
    var s = el.querySelector(".n4-bcs"); if (s && !N4.bcF) s.textContent = "\u25B2 \u25B2  (press UP twice)";
    var cs = el.querySelector(".sb-cc .sb-ccs"); if (cs && SB.ccF && !/buffer/.test(cs.textContent)) cs.textContent += "   \u25B2 buffer screen";
  } catch (e) {}
  return r;
};
try { pdiag("app", "4.24.1 loaded"); } catch (e) {}
