/* NickFlix 4.30.0 - Details / More Info upgrade
   - IMDb rating first whenever it is known (provider imdb rating fields, or IMDb via Cinemeta), on the hero, the details
     meta line and the More Info score bar. TMDB / provider rating only when no IMDb score exists. Never invented.
   - More Info redesign: score bar (IMDb, Rotten Tomatoes, Metacritic), metadata pills (year, certification, runtime /
     seasons, status, genres), full synopsis, credits, Cast strip with actor face shots, Reviews & Reception card,
     and a Play / Trailer / Back button row.
   - Cast face shots: TVmaze portraits for shows (already loaded by 4.24); missing photos (movies, or show cast without a
     picture) come from Wikipedia's public summary API, top 8 billed actors, cached; initials avatar when none exists.
   - Trailers: YouTube id from provider youtube_trailer / trailer or Cinemeta trailers / trailerStreams. Played in an
     overlay via youtube-nocookie embed; if the embed cannot load, the TV's YouTube app is tried; BACK always closes.
   - Rotten Tomatoes / Metacritic / reception: real text only, from the title's Wikipedia article (Critical response /
     Reception section), plus OMDb if config.js has an optional omdbKey. Missing data = badge/section omitted. */
"use strict";

var NF430I = { face: {}, faceBusy: {}, rec: {}, recBusy: {}, trailer: null, wiki: {} };

/* ---------- small utils ---------- */
function n430Get(url, timeout) {
  if (typeof getJSON === "function") return getJSON(url, timeout || 8000);
  return Promise.reject(new Error("no getJSON"));
}
function n430LsGet(k, d) { try { return typeof lsGet === "function" ? lsGet(k, d) : d; } catch (e) { return d; } }
function n430LsSet(k, v) { try { if (typeof lsSet === "function") lsSet(k, v); } catch (e) {} }
function n430Title(it) {
  try { if (typeof n4ShowName === "function") return n4ShowName(it.n) || it.n; } catch (e) {}
  return String(it.n || "").replace(/^[A-Z]{2,3}\s*[-|:]\s*/, "").replace(/\s*[\[(](19|20)\d\d[\])]\s*/g, " ").trim();
}
function n430Year(it) {
  if (it && it.y) return +String(it.y).slice(0, 4) || 0;
  var m = String(it && it.n || "").match(/[\[(]\s*((?:19|20)\d\d)\s*[\])]/); return m ? +m[1] : 0;
}
function n430Key(it) { return (it.t === "series" ? "s" : "m") + "|" + n430Title(it).toLowerCase() + "|" + n430Year(it); }

/* ---------- provider info: keep trailer + explicit IMDb rating ---------- */
if (typeof mergeInfo === "function") {
  var _mergeInfo430 = mergeInfo;
  mergeInfo = function (it, inf) {
    var r = _mergeInfo430.apply(this, arguments);
    try {
      inf = inf || {};
      var tr = inf.youtube_trailer || inf.trailer || "";
      if (tr) it.trailer = String(tr);
      var ir = parseFloat(inf.rating_imdb || inf.imdb_rating || inf.imdbRating);
      if (ir > 0 && ir <= 10) it.imdbR = ir;
    } catch (e) {}
    return r;
  };
}

/* ---------- IMDb rating priority ---------- */
function n430ShowImdb(it) {
  if (it && it.imdb && /^tt\d+$/.test(it.imdb)) return it.imdb;
  try { if (it && it.t === "series" && typeof D === "object" && D.item === it && D._n4show && D._n4show.imdb && /^tt\d+$/.test(D._n4show.imdb)) return D._n4show.imdb; } catch (e) {}
  return "";
}
function n430CineCached(it) {
  try {
    var type = it.t === "series" ? "series" : "movie";
    var key = type + "|" + (it.imdb && /^tt\d+$/.test(it.imdb) ? it.imdb : (typeof n4ShowKey === "function" ? n4ShowKey(it) : ""));
    var c = typeof n4CacheGet === "function" ? n4CacheGet("nf_cm4", key) : null;
    if (c && !c.none) return c;
    var sid = n430ShowImdb(it);
    if (sid) { c = typeof n4CacheGet === "function" ? n4CacheGet("nf_cm4", type + "|" + sid) : null; if (c && !c.none) return c; }
  } catch (e) {}
  return null;
}
function n430Imdb(it, cm) {
  if (!it) return 0;
  var v = parseFloat(it.imdbR);
  if (!(v > 0)) { cm = cm || n430CineCached(it); v = cm ? parseFloat(cm.imdbR) : 0; }
  if (!(v > 0) && it.imdbRating) v = parseFloat(it.imdbRating);
  return v > 0 && v <= 10 ? v : 0;
}
if (typeof ratingBadge === "function") {
  var _ratingBadge430 = ratingBadge;
  ratingBadge = function (it) {
    var im = 0;
    try { im = n430Imdb(it); } catch (e) {}
    if (im > 0) {
      var w = ce("span", "rate n430-imdb");
      w.appendChild(ce("span", "rb", "IMDb"));
      w.appendChild(document.createTextNode(" \u2605 " + im.toFixed(1)));
      return w;
    }
    return _ratingBadge430.apply(this, arguments);
  };
}
/* fetch Cinemeta in the background for the open details / hero item so the IMDb badge can appear */
function n430EnsureImdb(it, cb) {
  if (!it || it.t === "live" || n430Imdb(it) > 0 || typeof n4Cine !== "function") { if (cb) cb(); return; }
  var type = it.t === "series" ? "series" : "movie", id = n430ShowImdb(it);
  var go = function (iid) { try { n4Cine(it, type, iid || undefined, function () { if (cb) cb(); }); } catch (e) { if (cb) cb(); } };
  if (type === "series" && !id && typeof n4Show === "function") { try { n4Show(it, function (v) { go(v && v.imdb); }); } catch (e) { go(""); } return; }
  go(id);
}

/* ---------- Cinemeta: also keep trailer ids (4.24 cache drops them) ---------- */
if (typeof n4Cine === "function") {
  n4Cine = function (it, type, imdb, cb) {
    var key = type + "|" + (imdb || (typeof n4ShowKey === "function" ? n4ShowKey(it) : ""));
    var c = typeof n4CacheGet === "function" ? n4CacheGet("nf_cm4", key) : null;
    function meta(id) {
      getJSON(N4_CM + "/meta/" + type + "/" + id + ".json", 10000).then(function (r) {
        var m = r && r.meta; if (!m) { n4CachePut("nf_cm4", key, { none: 1 }, 40); cb(null); return; }
        var v = { id: id, name: m.name || "", desc: m.description || "", cast: (m.cast || []).slice(0, 12), dir: m.director || [], wri: m.writer || [], genres: m.genres || m.genre || [], rt: m.runtime || "",
          imdbR: m.imdbRating || "", rel: m.releaseInfo || m.year || "", released: m.released || "", ctry: m.country || "", awards: m.awards || "", bg: m.background || "",
          trailers: (m.trailers || []).slice(0, 4), trailerStreams: (m.trailerStreams || []).slice(0, 4), tr: 1 };
        n4CachePut("nf_cm4", key, v, 40); cb(v);
      }, function () { cb(c && !c.none ? c : null); });
    }
    if (c) {
      if (c.none || c.tr) { cb(c.none ? null : c); return; }
      if (c.id) { meta(c.id); return; }   /* old cache entry without trailers: refresh once */
      cb(c); return;
    }
    if (imdb && /^tt\d+$/.test(imdb)) { meta(imdb); return; }
    var name = n4ShowName(it.n), yr = +(it.y || n4Year(it.n) || 0);
    getJSON(N4_CM + "/catalog/" + type + "/top/search=" + encodeURIComponent(name) + ".json", 10000).then(function (r) {
      var nn = n4Norm(name), best = null;
      ((r && r.metas) || []).forEach(function (x) { var y = +(String(x.releaseInfo || x.year || "").slice(0, 4)) || 0; if (best || n4Norm(x.name) !== nn) return; if (yr && y && Math.abs(y - yr) > 1) return; best = x; });
      if (best) meta(best.id); else { n4CachePut("nf_cm4", key, { none: 1 }, 40); cb(null); }
    }, function () { cb(null); });
  };
}

/* ---------- trailer id extraction (pure) ---------- */
function n430YtId(x) {
  if (!x) return "";
  if (typeof x === "object") return n430YtId(x.ytId || x.source || x.key || x.url || "");
  var s = String(x).trim();
  if (/^[A-Za-z0-9_-]{11}$/.test(s)) return s;
  var m = s.match(/(?:youtube(?:-nocookie)?\.com\/(?:watch\?(?:.*&)?v=|embed\/|v\/|shorts\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/);
  return m ? m[1] : "";
}
function n430TrailerId(it, cm) {
  var id = n430YtId(it && (it.trailer || it.youtube_trailer));
  if (id) return id;
  cm = cm || {};
  var lists = [cm.trailerStreams, cm.trailers];
  for (var i = 0; i < lists.length; i++) {
    var l = lists[i]; if (!l) continue;
    if (!Array.isArray(l)) l = [l];
    for (var j = 0; j < l.length; j++) {
      var t = l[j];
      if (t && typeof t === "object" && t.type && !/trailer/i.test(t.type)) continue;
      id = n430YtId(t); if (id) return id;
    }
  }
  return "";
}

/* ---------- reception & multi-review parser (pure, real text only) ---------- */
function n430TrimReview(s, max) {
  s = String(s || "").replace(/\s+/g, " ").trim();
  if (s.length <= max) return s;
  return s.slice(0, max - 3).replace(/\s+\S*$/, "") + "\u2026";
}
function n430ReviewMeta(txt) {
  var author = "", source = "", rating = "";
  var rm = txt.match(/(\d(?:\.\d)?\s*(?:out of|\/)\s*(?:4|5|10)\s*stars?|(?:four|three|two|five)\s+out\s+of\s+(?:four|five)\s+stars?|grade\s+of\s+["\u201c]?[A-F][+-]?["\u201d]?|\d{1,3}%|\d{1,3}\s*\/\s*100)/i);
  if (rm) rating = rm[1].replace(/\s+/g, " ").trim();
  var am = txt.match(/^([A-Z][a-zA-Z.'-]+\s+[A-Z][a-zA-Z.'-]+)\s+(?:of|from|at|in|writing for)\s+((?:The\s+)?[A-Z][A-Za-z0-9&'\s-]{2,34}?)(?:\s+(?:gave|called|praised|wrote|described|named|said|noted|criticized|awarded|rated|found|felt|hailed|commended)|,)/);
  if (am) { author = am[1].trim(); source = am[2].trim(); }
  else {
    var pm = txt.match(/^((?:The\s+)?[A-Z][A-Za-z0-9&'\s-]{2,30}?)'s\s+([A-Z][a-zA-Z.'-]+\s+[A-Z][a-zA-Z.'-]+)\s+(?:gave|called|praised|wrote|described|said|noted|awarded|rated)/);
    if (pm) { source = pm[1].trim(); author = pm[2].trim(); }
    else {
      var sm = txt.match(/^([A-Z][a-zA-Z.'-]+\s+[A-Z][a-zA-Z.'-]+)\s+(?:gave|called|praised|wrote|described|said|noted|awarded|rated|hailed)/);
      if (sm && !/^(The|This|Some|Many|Most|Other|Later|Early|Upon|After|While|In|On|At|For)\b/.test(sm[1])) author = sm[1].trim();
    }
  }
  return { author: author, source: source, rating: rating };
}
function n430ExtractReviews(rawText, out) {
  var revs = [], seen = {};
  function add(r) {
    var tx = n430TrimReview(r.text, 380);
    if (!tx || tx.length < 35) return;
    var k = tx.slice(0, 56).toLowerCase();
    if (seen[k]) return;
    seen[k] = 1;
    revs.push({ source: r.source || "", author: r.author || "", rating: r.rating || "", text: tx });
  }
  if (out.consensus) {
    add({ source: "Rotten Tomatoes", author: "Critics\u2019 Consensus", rating: out.rt > 0 ? out.rt + "%" : "", text: "\u201c" + out.consensus + "\u201d" });
  }
  var raw = String(rawText || "");
  var secM = raw.match(/==+\s*(?:Critical response|Critical reception|Reception|Critical response and reception)\s*==+\s*([\s\S]*?)(?=\n==[^=]|$)/i);
  var sec = secM ? secM[1] : "";
  if (sec) {
    var subM = sec.match(/===+\s*(?:Critical response|Critical reception|Reviews)\s*===+\s*([\s\S]*?)(?=\n===|$)/i);
    var work = subM ? subM[1] + "\n" + sec.replace(subM[0], "") : sec;
    var paras = work.split(/\n+/).map(function (p) { return p.replace(/\s+/g, " ").trim(); })
      .filter(function (p) { return p.length >= 55 && !/^=+/.test(p); });
    paras.forEach(function (p) {
      if (revs.length >= 12) return;
      if (/^(?:The film |It )?(?:was released|had its world premiere|grossed|earned|opened at number)/i.test(p) && !/review|critic|Rotten Tomatoes|Metacritic|stars|praised|wrote|called/i.test(p)) return;
      var chunks = p.replace(/([.!?]["\u201d]?)\s+(?=[A-Z][a-zA-Z.'-]+\s+[A-Z][a-zA-Z.'-]+\s+(?:of|from|at|writing for|gave|called|praised|wrote|described|said|noted|hailed|rated)|(?:The\s+)?[A-Z][A-Za-z0-9&'\s-]{2,26}'s\s+[A-Z][a-zA-Z.'-]+\s+[A-Z])/g, "$1\u0000").split("\u0000");
      if (chunks.length > 1) {
        chunks.forEach(function (ch) {
          if (revs.length >= 12 || ch.length < 45) return;
          if (out.consensus && ch.indexOf(out.consensus.slice(0, 35)) >= 0) return;
          var meta = n430ReviewMeta(ch);
          add({ source: meta.source || "Critic Review", author: meta.author, rating: meta.rating, text: ch });
        });
      } else {
        if (out.consensus && p.indexOf(out.consensus.slice(0, 35)) >= 0 && p.length < out.consensus.length + 180) return;
        var meta2 = n430ReviewMeta(p);
        add({ source: meta2.source || (/Rotten Tomatoes|Metacritic/i.test(p) ? "Review Aggregator" : "Critical Reception"), author: meta2.author, rating: meta2.rating, text: p });
      }
    });
  }
  if (!revs.length && out.snippet) {
    add({ source: "Wikipedia", author: "Critical Reception", rating: "", text: out.snippet });
  }
  return revs.slice(0, 12);
}
function n430ParseReception(text) {
  var out = { rt: 0, rtN: 0, mc: 0, consensus: "", snippet: "", reviews: [] };
  var t = String(text || "").replace(/\s+/g, " ");
  if (!t) return out;
  var m = t.match(/Rotten Tomatoes[^.]*?(?:approval rating|rating|score) of (\d{1,3})\s*%/i) || t.match(/(\d{1,3})\s*%[^.]*?(?:approval rating|rating)[^.]*?Rotten Tomatoes/i);
  if (m && +m[1] > 0 && +m[1] <= 100) {
    out.rt = +m[1];
    var n = t.slice(m.index, m.index + 160).match(/based on ([\d,]+) reviews/i); if (n) out.rtN = +n[1].replace(/,/g, "");
  }
  var c = t.match(/(?:consensus|critics consensus)[^.]*?reads[:,]?\s*["\u201c]([^"\u201d]{10,400})["\u201d]/i);
  if (c) out.consensus = c[1].trim();
  var k = t.match(/Metacritic[^.]*?(?:score|average) of (\d{1,3})\s*(?:out of 100|\/\s*100)/i) || t.match(/Metacritic[^.]*?(\d{1,3})\s*out of 100/i);
  if (k && +k[1] > 0 && +k[1] <= 100) out.mc = +k[1];
  var sec = t.match(/==\s*(?:Critical response|Critical reception|Reception|Critical response and reception)\s*==\s*(.{40,900})/i);
  var body = sec ? sec[1] : "";
  if (body) {
    var parts = body.split(/([.!?]["\u201d]?)\s+(?=[A-Z"\u201c])/), sents = "";
    for (var si = 0; si < parts.length && si < 4; si += 2) sents += (sents ? " " : "") + parts[si] + (parts[si + 1] || "");
    out.snippet = sents.length > 420 ? sents.slice(0, 417).replace(/\s+\S*$/, "") + "\u2026" : sents;
  }
  out.reviews = n430ExtractReviews(text, out);
  return out;
}
function n430PickWiki(results, it) {
  var want = n430Title(it).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  var ser = it.t === "series", yr = n430Year(it), best = null;
  (results || []).forEach(function (r) {
    if (best) return;
    var title = String(r.title || ""), desc = String(r.desc || "").toLowerCase();
    var base = title.replace(/\s*\([^)]*\)\s*$/, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    if (base !== want) return;
    if (/soundtrack|episode|music of|season|characters|disambiguation|video game/.test(title.toLowerCase() + " " + desc)) return;
    if (ser ? !/series|serial|sitcom|television|tv /.test(desc + " " + title.toLowerCase()) : !/film|movie/.test(desc)) return;
    if (yr && desc) { var y = desc.match(/(19|20)\d\d/); if (y && Math.abs(+y[0] - yr) > 1 && !ser) return; }
    best = title;
  });
  return best;
}

/* ---------- reception lookup (cached) ---------- */
var N430_REC_STORE = "nf_recep430";
function n430ReceptionCached(it) {
  var k = n430Key(it);
  if (NF430I.rec[k]) return NF430I.rec[k];
  var all = n430LsGet(N430_REC_STORE, {}) || {}, e = all[k];
  if (e && Date.now() - (e.at || 0) < 60 * 86400000) { NF430I.rec[k] = e; return e; }
  return null;
}
function n430ReceptionPut(it, v) {
  var k = n430Key(it); v.at = Date.now(); v.v = 2; NF430I.rec[k] = v;
  var all = n430LsGet(N430_REC_STORE, {}) || {}; all[k] = v;
  var ks = Object.keys(all).sort(function (a, b) { return (all[b].at || 0) - (all[a].at || 0); });
  ks.slice(200).forEach(function (x) { delete all[x]; });
  n430LsSet(N430_REC_STORE, all);
}
function n430OmdbKey() { try { return (typeof CONFIG === "object" && CONFIG && CONFIG.omdbKey) || (typeof account === "object" && account && account.omdbKey) || ""; } catch (e) { return ""; } }
function n430Omdb(it, cb) {
  var key = n430OmdbKey(); if (!key) { cb(null); return; }
  var q = it.imdb && /^tt\d+$/.test(it.imdb) ? "i=" + it.imdb : "t=" + encodeURIComponent(n430Title(it)) + (n430Year(it) ? "&y=" + n430Year(it) : "");
  n430Get("https://www.omdbapi.com/?" + q + "&apikey=" + encodeURIComponent(key), 8000).then(function (d) {
    if (!d || d.Response === "False") { cb(null); return; }
    var o = { rt: 0, mc: 0, imdb: parseFloat(d.imdbRating) || 0 };
    (d.Ratings || []).forEach(function (r) {
      if (/Rotten Tomatoes/i.test(r.Source)) o.rt = parseInt(r.Value, 10) || 0;
      if (/Metacritic/i.test(r.Source)) o.mc = parseInt(r.Value, 10) || 0;
    });
    cb(o);
  }, function () { cb(null); });
}
function n430WikiReception(it, cb) {
  var ser = it.t === "series";
  var q = n430Title(it) + (ser ? " TV series" : (n430Year(it) ? " " + n430Year(it) + " film" : " film"));
  n430Get("https://en.wikipedia.org/w/api.php?action=query&list=search&srlimit=5&format=json&origin=*&srsearch=" + encodeURIComponent(q), 9000).then(function (d) {
    var hits = ((d && d.query && d.query.search) || []).map(function (x) { return { title: x.title, desc: "" }; });
    if (!hits.length) { cb(null); return; }
    var titles = hits.map(function (h) { return h.title; }).slice(0, 4);
    n430Get("https://en.wikipedia.org/w/api.php?action=query&prop=pageprops&ppprop=wikibase-shortdesc&format=json&origin=*&redirects=1&titles=" + encodeURIComponent(titles.join("|")), 9000).then(function (p) {
      var pages = (p && p.query && p.query.pages) || {};
      Object.keys(pages).forEach(function (id) { var pg = pages[id]; hits.forEach(function (h) { if (h.title === pg.title) h.desc = (pg.pageprops || {}).wikibase_shortdesc || (pg.pageprops || {})["wikibase-shortdesc"] || ""; }); });
      var pick = n430PickWiki(hits, it);
      if (!pick) { cb(null); return; }
      n430Get("https://en.wikipedia.org/w/api.php?action=query&prop=extracts&explaintext=1&redirects=1&format=json&origin=*&titles=" + encodeURIComponent(pick), 12000).then(function (e) {
        var pg = Object.keys((e && e.query && e.query.pages) || {}).map(function (id) { return e.query.pages[id]; })[0];
        var r = n430ParseReception(pg && pg.extract || "");
        r.wiki = pick; cb(r);
      }, function () { cb(null); });
    }, function () { cb(null); });
  }, function () { cb(null); });
}
function n430Reception(it, cb) {
  var c = n430ReceptionCached(it); if (c && c.v >= 2) { cb(c); return; }
  if (c) { try { cb(c); } catch (e0) {} }
  var k = n430Key(it);
  if (NF430I.recBusy[k]) { NF430I.recBusy[k].push(cb); return; }
  NF430I.recBusy[k] = [cb];
  var done = function (v) { var l = NF430I.recBusy[k] || []; delete NF430I.recBusy[k]; l.forEach(function (f) { try { f(v); } catch (e) {} }); };
  n430Omdb(it, function (o) {
    n430WikiReception(it, function (w) {
      if (!o && !w) { done(null); return; }   /* network failure: don't cache, retry next time */
      var v = { rt: 0, mc: 0, rtN: 0, consensus: "", snippet: "", reviews: [], wiki: "", imdb: 0 };
      if (w) { v.rt = w.rt; v.mc = w.mc; v.rtN = w.rtN; v.consensus = w.consensus; v.snippet = w.snippet; v.reviews = w.reviews || []; v.wiki = w.wiki; }
      if (o) { if (o.rt) v.rt = o.rt; if (o.mc) v.mc = o.mc; if (o.imdb) v.imdb = o.imdb; v.omdb = 1; }
      n430ReceptionPut(it, v); done(v);
    });
  });
}

/* ---------- actor face shots (Wikipedia summary, cached) ---------- */
var N430_FACE_STORE = "nf_face430";
function n430FaceCached(name) {
  var k = String(name || "").toLowerCase().trim();
  if (k in NF430I.face) return NF430I.face[k];
  var all = n430LsGet(N430_FACE_STORE, {}) || {}, e = all[k];
  if (e && Date.now() - (e.at || 0) < 90 * 86400000) { NF430I.face[k] = e.img || ""; return e.img || ""; }
  return undefined;
}
function n430FacePut(name, img) {
  var k = String(name || "").toLowerCase().trim(); NF430I.face[k] = img || "";
  var all = n430LsGet(N430_FACE_STORE, {}) || {}; all[k] = { img: img || "", at: Date.now() };
  var ks = Object.keys(all).sort(function (a, b) { return (all[b].at || 0) - (all[a].at || 0); });
  ks.slice(600).forEach(function (x) { delete all[x]; });
  n430LsSet(N430_FACE_STORE, all);
}
function n430FaceLookup(name, cb) {
  var c = n430FaceCached(name);
  if (c !== undefined) { cb(c); return; }
  var clean = String(name || "").replace(/\(.*?\)/g, "").trim();
  if (!clean || clean.length < 3) { cb(""); return; }
  var k = clean.toLowerCase();
  if (NF430I.faceBusy[k]) { NF430I.faceBusy[k].push(cb); return; }
  NF430I.faceBusy[k] = [cb];
  var fin = function (img) { var l = NF430I.faceBusy[k] || []; delete NF430I.faceBusy[k]; l.forEach(function (f) { try { f(img); } catch (e) {} }); };
  n430Get("https://en.wikipedia.org/api/rest_v1/page/summary/" + encodeURIComponent(clean.replace(/\s+/g, "_")), 6000).then(function (d) {
    var img = "";
    if (d && d.type !== "disambiguation" && d.thumbnail && d.thumbnail.source) {
      var desc = String(d.description || "") + " " + String(d.extract || "").slice(0, 200);
      if (!desc || /actor|actress|performer|comedian|star|film|television|voice/i.test(desc)) img = String(d.thumbnail.source).replace(/\?.*$/, "");
    }
    n430FacePut(clean, img); fin(img);
  }, function (err) {
    if (err && /404/.test(String(err.message || err))) { n430FacePut(clean, ""); }
    fin("");
  });
}
function n430FillFaces(cast, cb) {
  var todo = (cast || []).filter(function (c) { return c && c.n && !c.img; }).slice(0, 8);
  if (!todo.length) { cb(false); return; }
  var left = todo.length, changed = false;
  todo.forEach(function (c) {
    n430FaceLookup(c.n, function (img) { if (img && !c.img) { c.img = img; changed = true; } if (--left === 0) cb(changed); });
  });
}

/* ---------- YouTube account setting + native proxy-backed YouTube trailer player ---------- */
var N430_YT_DEFAULT = "nicholasgust@gmail.com";
function n430YtAccount() {
  try { return localStorage.getItem("nf_yt_account") || N430_YT_DEFAULT; } catch (e) { return N430_YT_DEFAULT; }
}
function n430YtEnabled() {
  try { return localStorage.getItem("nf_yt_enabled") !== "0"; } catch (e) { return true; }
}
function n430PxBase() {
  try {
    if (typeof pxCfg === "function") {
      var c = pxCfg();
      if (c && c.on && c.url) return String(c.url).replace(/\/+$/, "");
    }
  } catch (e) {}
  return "";
}
function n430YtSyncProxy(enabled, acct) {
  var base = n430PxBase(); if (!base) return;
  try {
    var x = new XMLHttpRequest();
    x.open("POST", base + "/yt/account", true);
    x.setRequestHeader("Content-Type", "application/json");
    x.onreadystatechange = function () {
      if (x.readyState === 4 && x.status === 200) {
        try { NF430I.ytStatus = JSON.parse(x.responseText); } catch (e) {}
      }
    };
    x.send(JSON.stringify({ account: acct, enabled: !!enabled }));
  } catch (e) {}
}
function n430YtSet(enabled, acct) {
  var a = acct != null ? String(acct).trim() || N430_YT_DEFAULT : n430YtAccount();
  try {
    localStorage.setItem("nf_yt_enabled", enabled ? "1" : "0");
    localStorage.setItem("nf_yt_account", a);
  } catch (e) {}
  n430YtSyncProxy(enabled, a);
}
function n430YtFetchStatus(cb) {
  var base = n430PxBase();
  if (!base) { NF430I.ytStatus = null; if (cb) cb(null); return; }
  n430Get(base + "/yt/status", 5000).then(function (d) {
    NF430I.ytStatus = d || null;
    if (cb) cb(NF430I.ytStatus);
  }, function () { if (cb) cb(null); });
}
function n430YtStatusLabel() {
  var on = n430YtEnabled(), acct = n430YtAccount();
  if (!on) return "Off";
  var st = NF430I.ytStatus;
  if (st && st.signed_in) return acct + " \u00b7 Signed in";
  return acct + " \u00b7 On";
}
function n430FmtSec(sec) {
  sec = Math.max(0, Math.floor(sec || 0));
  var m = Math.floor(sec / 60), s = sec % 60;
  return m + ":" + (s < 10 ? "0" : "") + s;
}
function n430TrailerStopMedia() {
  var v = NF430I.trVid, a = NF430I.trAud;
  NF430I.trVid = null; NF430I.trAud = null;
  clearInterval(NF430I.trTick); NF430I.trTick = null;
  n430TrailerAvStop();
  try { if (v) { v.pause(); v.removeAttribute("src"); v.load(); } } catch (e) {}
  try { if (a) { a.pause(); a.removeAttribute("src"); a.load(); } } catch (e) {}
}
/* ---------- 4.32.0: HLS trailers through Samsung AVPlay (single multiplexed stream) ---------- */
function n430AvOK() { try { return !!(window.webapis && webapis.avplay && document.getElementById("av")); } catch (e) { return false; } }
function n430AvState() { try { return webapis.avplay.getState() || ""; } catch (e) { return ""; } }
function n430TrailerAvStyle() {
  try {
    if (document.getElementById("nf-trav-style") || !document.createElement) return;
    var st = document.createElement("style"); st.id = "nf-trav-style";
    /* AVPlay draws on the hardware plane behind the page: make every layer above the trailer box transparent */
    st.textContent = "body.nf-trav,html.nf-trav{background:transparent!important}" +
      "body.nf-trav #av{display:block!important}" +
      "body.nf-trav #app,body.nf-trav #details,body.nf-trav #settings,body.nf-trav #nf-more{visibility:hidden!important}" +
      "#nf-trailer.tr-av{background:transparent!important}" +
      "#nf-trailer.tr-av .tr-top,#nf-trailer.tr-av .tr-hud{background:#000}" +
      "#nf-trailer.tr-av .tr-foot{background:#000}" +
      "#nf-trailer .tr-av-hole{width:100%;height:100%;background:transparent}";
    (document.head || document.body).appendChild(st);
  } catch (e) {}
}
function n430TrailerAvRect(box) {
  var x = 120, y = 110, w = 1680, h = 860;
  try {
    var r = box.getBoundingClientRect();
    var ww = window.innerWidth || 1920, wh = window.innerHeight || 1080;
    if (r && r.width > 10 && r.height > 10) {
      var sx = 1920 / ww, sy = 1080 / wh;
      x = Math.round(r.left * sx); y = Math.round(r.top * sy); w = Math.round(r.width * sx); h = Math.round(r.height * sy);
    }
  } catch (e) {}
  return [Math.max(0, x), Math.max(0, y), Math.min(1920, w), Math.min(1080, h)];
}
function n430TrailerAvStop() {
  if (!NF430I.trAV) return;
  NF430I.trAV = false; NF430I.trAvPaused = false;
  clearTimeout(NF430I.trAvPrepT); NF430I.trAvPrepT = null;
  try { var st = n430AvState(); if (st && st !== "NONE" && st !== "IDLE") webapis.avplay.stop(); } catch (e) {}
  try { webapis.avplay.close(); } catch (e2) {}
  try { webapis.avplay.setListener({}); } catch (e3) {}
  try {
    document.body.classList.remove("nf-trav");
    if (document.documentElement && document.documentElement.classList) document.documentElement.classList.remove("nf-trav");
    if (NF430I.trailer) NF430I.trailer.classList.remove("tr-av");
  } catch (e4) {}
}
function n430TrailerAvStart(url, box, d, onFail) {
  var av = webapis.avplay;
  n430TrailerAvStyle();
  try { var s0 = n430AvState(); if (s0 && s0 !== "NONE") { try { av.stop(); } catch (e0) {} try { av.close(); } catch (e1) {} } } catch (e2) {}
  NF430I.trAV = true; NF430I.trAvPaused = false;
  document.body.classList.add("nf-trav");
  try { document.documentElement.classList.add("nf-trav"); } catch (e3) {}
  if (NF430I.trailer && NF430I.trailer.classList) NF430I.trailer.classList.add("tr-av");
  var hole = ce("div", "tr-av-hole");
  box.textContent = ""; box.appendChild(hole);
  var failed = false;
  function fail(why) {
    if (failed || !NF430I.trAV) return;
    failed = true;
    n430TrailerAvStop();
    if (NF430I.trailerOpen && onFail) onFail(why);
  }
  try {
    av.open(url);
    av.setListener({
      onbufferingstart: function () {},
      onbufferingprogress: function () {},
      onbufferingcomplete: function () { if (NF430I.trAV) n430TrailerHud(); },
      onstreamcompleted: function () {
        if (!NF430I.trAV) return;
        NF430I.trAvPaused = true;
        var st = NF430I.trailer && NF430I.trailer.querySelector(".tr-state"); if (st) st.textContent = "\u25A0 Ended";
      },
      oncurrentplaytime: function () {},
      onerror: function (e) { fail(String(e || "avplay error")); },
      onerrormsg: function (e, m) { fail(String(e || "") + " " + String(m || "")); }
    });
    var rc = n430TrailerAvRect(box);
    av.setDisplayRect(rc[0], rc[1], rc[2], rc[3]);
    try { av.setDisplayMethod("PLAYER_DISPLAY_MODE_LETTER_BOX"); } catch (e4) {}
    NF430I.trAvPrepT = setTimeout(function () { fail("prepare timeout"); }, 25000);
    av.prepareAsync(function () {
      clearTimeout(NF430I.trAvPrepT);
      if (!NF430I.trAV || !NF430I.trailerOpen) return;
      try { av.setDisplayRect(rc[0], rc[1], rc[2], rc[3]); } catch (e5) {}
      try { av.play(); } catch (e6) { fail(String(e6)); return; }
      var foot = NF430I.trailer && NF430I.trailer.querySelector(".tr-foot");
      if (foot) {
        var q = d.quality ? d.quality + " \u00b7 " : "";
        foot.textContent = q + "HLS \u00b7 " + (d.signed_in ? "Signed in (" + (d.account || "YouTube") + ")" : (d.account || "YouTube")) + "  \u00b7  OK Play/Pause  \u00b7  \u25C0\u25B6 Seek 10s  \u00b7  BACK Close";
      }
      n430TrailerHud();
    }, function (e) { clearTimeout(NF430I.trAvPrepT); fail(e && e.name ? e.name : String(e)); });
  } catch (e) { fail(String(e)); return; }
  NF430I.trTick = setInterval(function () { if (NF430I.trailerOpen && NF430I.trAV) n430TrailerHud(); }, 400);
}
function n430TrailerToggle() {
  if (NF430I.trAV) {
    try {
      var st = n430AvState();
      if (st === "PLAYING") { webapis.avplay.pause(); NF430I.trAvPaused = true; }
      else if (st === "PAUSED") { webapis.avplay.play(); NF430I.trAvPaused = false; }
      n430TrailerHud();
    } catch (e) {}
    return;
  }
  var v = NF430I.trVid, a = NF430I.trAud;
  if (!v) return;
  try {
    if (v.paused) {
      v.play();
      if (a) { a.currentTime = v.currentTime; a.play(); }
    } else {
      v.pause();
      if (a) a.pause();
    }
    n430TrailerHud();
  } catch (e) {}
}
function n430TrailerSeek(delta) {
  if (NF430I.trAV) {
    try {
      var ms = Math.round(delta * 1000);
      if (ms > 0) webapis.avplay.jumpForward(ms, function () { n430TrailerHud(); }, function () {});
      else webapis.avplay.jumpBackward(-ms, function () { n430TrailerHud(); }, function () {});
    } catch (e) {}
    return;
  }
  var v = NF430I.trVid, a = NF430I.trAud;
  if (!v) return;
  try {
    var dur = isFinite(v.duration) && v.duration > 0 ? v.duration : (NF430I.trDur || 0);
    var t = Math.max(0, (v.currentTime || 0) + delta);
    if (dur > 0) t = Math.min(dur - 0.5, t);
    v.currentTime = t;
    if (a) a.currentTime = t;
    n430TrailerHud();
  } catch (e) {}
}
function n430TrailerHud() {
  var el = NF430I.trailer, v = NF430I.trVid;
  if (!el || !NF430I.trailerOpen) return;
  var cur = 0, dur = NF430I.trDur || 0, paused = false;
  if (NF430I.trAV) {
    try { cur = (webapis.avplay.getCurrentTime() || 0) / 1000; } catch (e) {}
    try { var dd = (webapis.avplay.getDuration() || 0) / 1000; if (dd > 0) dur = dd; } catch (e2) {}
    paused = !!NF430I.trAvPaused;
  } else {
    cur = v ? (v.currentTime || 0) : 0;
    if (v && isFinite(v.duration) && v.duration > 0) dur = v.duration;
    paused = !!(v && v.paused);
  }
  var pct = dur > 0 ? Math.max(0, Math.min(100, (cur / dur) * 100)) : 0;
  var fill = el.querySelector(".tr-fill"); if (fill) fill.style.width = pct.toFixed(1) + "%";
  var tm = el.querySelector(".tr-time"); if (tm) tm.textContent = n430FmtSec(cur) + (dur > 0 ? " / " + n430FmtSec(dur) : "");
  var st = el.querySelector(".tr-state");
  if (st && (v || NF430I.trAV) && st.textContent !== "\u25A0 Ended") st.textContent = paused ? "\u2759\u2759 Paused" : "\u25B6 Playing";
}
function n430TrailerVideo(base, d, box, id, msg, foot, allowSplit) {
  box.textContent = "";
  var v = document.createElement("video");
  v.className = "tr-vid";
  v.setAttribute("playsinline", "");
  v.autoplay = true;
  var hls = d.mode === "hls" && d.hls_url;
  var nativeHls = false;
  try { nativeHls = !!(hls && v.canPlayType && v.canPlayType("application/vnd.apple.mpegurl")); } catch (e) {}
  var useHls = hls && (nativeHls || !d.video_url || d.video_url === d.hls_url);
  v.src = base + (useHls ? d.hls_url : d.video_url);
  box.appendChild(v);
  NF430I.trVid = v;

  var a = null;
  var split = !useHls && d.audio_url && (d.mode === "split" || d.fallback_mode === "split");
  if (split && allowSplit !== false) {
    a = document.createElement("audio");
    a.className = "tr-aud";
    a.src = base + d.audio_url;
    box.appendChild(a);
    NF430I.trAud = a;
    v.addEventListener("play", function () { try { a.currentTime = v.currentTime; a.play(); } catch (e) {} });
    v.addEventListener("pause", function () { try { a.pause(); } catch (e) {} });
    v.addEventListener("waiting", function () { try { a.pause(); } catch (e) {} });
    v.addEventListener("playing", function () { try { if (Math.abs((a.currentTime || 0) - (v.currentTime || 0)) > 0.25) a.currentTime = v.currentTime; a.play(); } catch (e) {} });
    v.addEventListener("seeked", function () { try { a.currentTime = v.currentTime; if (!v.paused) a.play(); } catch (e) {} });
    v.addEventListener("ended", function () { try { a.pause(); } catch (e) {} });
  }
  v.addEventListener("error", function () {
    if (!NF430I.trailerOpen) return;
    NF430I.trFailed = true;
    foot.textContent = "Playback error. Press OK to retry  \u00b7  BACK to close.";
  });
  v.addEventListener("playing", function () {
    var q = d.quality ? d.quality + " \u00b7 " : "";
    var authTxt = d.signed_in ? "Signed in (" + (d.account || "YouTube") + ")" : (d.account ? d.account : "YouTube");
    foot.textContent = q + authTxt + "  \u00b7  OK Play/Pause  \u00b7  \u25C0\u25B6 Seek 10s  \u00b7  BACK Close";
    n430TrailerHud();
  });
  try { v.play(); } catch (e) {}
  NF430I.trTick = setInterval(function () {
    if (!NF430I.trailerOpen || !NF430I.trVid) return;
    if (NF430I.trAud && !NF430I.trVid.paused && Math.abs((NF430I.trAud.currentTime || 0) - (NF430I.trVid.currentTime || 0)) > 0.35) {
      try { NF430I.trAud.currentTime = NF430I.trVid.currentTime; } catch (e) {}
    }
    n430TrailerHud();
  }, 400);
}
function n430TrailerOpen(id, title) {
  if (!id) return;
  n430TrailerStopMedia();
  var el = NF430I.trailer;
  if (!el) { el = ce("div", ""); el.id = "nf-trailer"; document.body.appendChild(el); NF430I.trailer = el; }
  el.textContent = "";
  el.className = "";
  var acct = n430YtEnabled() ? n430YtAccount() : "Guest";
  var top = ce("div", "tr-top");
  top.appendChild(ce("div", "tr-title", "\u25B6  Trailer" + (title ? "  \u00b7  " + title : "")));
  var meta = ce("div", "tr-meta");
  meta.appendChild(ce("span", "tr-acct", "YouTube \u00b7 " + acct));
  meta.appendChild(ce("span", "tr-hint", "OK play/pause  \u00b7  \u25C0\u25B6 seek  \u00b7  BACK close"));
  top.appendChild(meta);
  el.appendChild(top);

  var box = ce("div", "tr-box");
  var msg = ce("div", "tr-msg", "Loading YouTube trailer\u2026");
  box.appendChild(msg);
  el.appendChild(box);

  var bar = ce("div", "tr-hud");
  bar.innerHTML = '<div class="tr-state">\u25CC Loading\u2026</div><div class="tr-track"><div class="tr-fill"></div></div><div class="tr-time">0:00</div>';
  el.appendChild(bar);
  var foot = ce("div", "tr-foot", "Resolving stream via home proxy\u2026");
  el.appendChild(foot);

  NF430I.trailerId = id; NF430I.trailerTitle = title || ""; NF430I.trailerOpen = true; NF430I.trDur = 0; NF430I.trFailed = false;
  clearTimeout(NF430I.trailerT);

  var base = n430PxBase();
  if (!base) {
    NF430I.trFailed = true;
    msg.textContent = "Home proxy is turned off. Enable the home proxy in Settings to play YouTube trailers.";
    foot.textContent = "Press BACK to close.";
    return;
  }
  var reqUrl = base + "/yt/info?v=" + encodeURIComponent(id) + "&acct=" + (n430YtEnabled() ? "1" : "0");
  n430Get(reqUrl, 15000).then(function (d) {
    if (!NF430I.trailerOpen || NF430I.trailerId !== id) return;
    if (!d || !d.ok || !(d.video_url || d.hls_url)) {
      NF430I.trFailed = true;
      msg.textContent = "Could not load YouTube trailer" + (d && d.error ? ": " + d.error : ".");
      foot.textContent = "Press OK to retry  \u00b7  BACK to close";
      return;
    }
    NF430I.trDur = d.duration || 0;
    var playerBusy = false;
    try { playerBusy = typeof P === "object" && !!P.open; } catch (e) {}
    if (d.mode === "hls" && d.hls_url && n430AvOK() && !playerBusy) {
      /* Tizen: play the proxied HLS master with AVPlay inside the trailer box */
      n430TrailerAvStart(base + d.hls_url, box, d, function () {
        if (!NF430I.trailerOpen || NF430I.trailerId !== id) return;
        /* AVPlay failed: fall back to a single <video> (never dual video+audio on Tizen) */
        n430TrailerVideo(base, d, box, id, msg, foot, false);
      });
      return;
    }
    n430TrailerVideo(base, d, box, id, msg, foot, !n430AvOK());
  }, function (err) {
    if (!NF430I.trailerOpen || NF430I.trailerId !== id) return;
    NF430I.trFailed = true;
    msg.textContent = "Could not reach home proxy YouTube player (" + (err && err.message ? err.message : "network error") + ").";
    foot.textContent = "Press OK to retry  \u00b7  BACK to close";
  });
}
function n430TrailerNative(id) {
  try {
    if (typeof tizen !== "undefined" && tizen.application && tizen.ApplicationControl) {
      var ac = new tizen.ApplicationControl("http://tizen.org/appcontrol/operation/view", "https://www.youtube.com/watch?v=" + id);
      tizen.application.launchAppControl(ac, "111299001912", function () {}, function () {});
    }
  } catch (e) {}
}
function n430TrailerClose() {
  NF430I.trailerOpen = false; clearTimeout(NF430I.trailerT);
  n430TrailerStopMedia();
  if (NF430I.trailer) { NF430I.trailer.className = "off"; NF430I.trailer.textContent = ""; }
  try { if (typeof MI === "object" && MI.open) n4MoreFocus(); else if (D.open) lnFocus(D.ln); } catch (e) {}
}
function n430TrailerKey(k, code) {
  if (k === "back" || k === "exit" || code === 10009 || code === 27 || code === 10182) { n430TrailerClose(); return; }
  if (k === "enter" || k === "playpause" || k === "play" || k === "pause" || code === 13 || code === 179 || code === 415 || code === 19 || code === 10252) {
    if (NF430I.trFailed && NF430I.trailerId) { n430TrailerOpen(NF430I.trailerId, NF430I.trailerTitle); return; }
    n430TrailerToggle(); return;
  }
  if (k === "left" || k === "rw" || code === 37 || code === 412) { n430TrailerSeek(-10); return; }
  if (k === "right" || k === "ff" || code === 39 || code === 417) { n430TrailerSeek(10); return; }
}
if (typeof detailsKey === "function") {
  var _detailsKey430i = detailsKey;
  detailsKey = function (k) { if (NF430I.trailerOpen) { n430TrailerKey(k, 0); return; } return _detailsKey430i.apply(this, arguments); };
}
window.addEventListener("keydown", function (e) {
  if (!NF430I.trailerOpen) return;
  e.preventDefault(); e.stopImmediatePropagation();
  var k = typeof keyName === "function" ? keyName(e) : "";
  n430TrailerKey(k, e.keyCode || e.which || 0);
}, true);

/* ---------- Settings › App & intro: YouTube Account setting ---------- */
if (typeof stApp === "function") {
  var _stApp430yt = stApp;
  stApp = function (inner, ln) {
    var r = _stApp430yt.apply(this, arguments);
    try {
      inner.appendChild(ce("div", "s-sec", "YouTube trailers"));
      stRow(inner, ln, {
        key: "yt:acct",
        ic: "\u25B6\uFE0F",
        t: "YouTube account",
        d: "Use your YouTube account (" + n430YtAccount() + ") through the home proxy for in-app trailers. OK toggles On/Off.",
        val: function () { return n430YtStatusLabel(); },
        act: function (row, paint) {
          var next = !n430YtEnabled();
          n430YtSet(next, n430YtAccount());
          paint();
          if (typeof toast === "function") toast("YouTube account: " + (next ? n430YtAccount() + " (On)" : "Off"));
        }
      });
      stRow(inner, ln, {
        key: "yt:test",
        ic: "\uD83C\uDFAC",
        t: "Test YouTube trailer player",
        d: "Play a quick sample trailer through the native YouTube player.",
        go: 1,
        act: function () { n430TrailerOpen("YoHD9XEInc0", "Inception (Test)"); }
      });
      n430YtFetchStatus(function () {});
    } catch (e) {}
    return r;
  };
}

/* ---------- Details page: IMDb badge refresh + Trailer button ---------- */
function n430DetailsTrailerBtn(it) {
  try {
    var ln = D.ln; if (!ln || !ln.lines.length || it.t === "live") return;
    var cm = n430CineCached(it);
    var id = n430TrailerId(it, cm || {});
    var host = null, back = null, existing = null;
    ln.lines.forEach(function (L) {
      (L.items || []).forEach(function (x) {
        if (x.classList && x.classList.contains("n430-trbtn")) existing = x;
        if (!back && x.textContent && /Back/.test(x.textContent) && x.classList.contains("btn")) { back = x; host = L; }
      });
    });
    if (!id) {
      if (existing) ln.lines.forEach(function (L) { var k = L.items.indexOf(existing); if (k >= 0) { L.items.splice(k, 1); if (existing.parentNode) existing.parentNode.removeChild(existing); } });
      return;
    }
    if (existing) { existing._tid = id; return; }
    if (!host) return;
    var b = ce("div", "btn n430-trbtn", "\u25B6\u00a0 Trailer");
    b._tid = id;
    b._act = function () { n430TrailerOpen(b._tid, n430Title(it)); };
    var k = host.items.indexOf(back);
    host.el.insertBefore(b, back); host.items.splice(k, 0, b);
    if (ln.li === ln.lines.indexOf(host) && ln.ci >= k && ln.ci > 0) ln.ci++;
    try { if (typeof mltFitRow === "function") mltFitRow(ln.lines[0]); } catch (e) {}
    try { if (it.t === "movies" && typeof dlFitMovieRow === "function") dlFitMovieRow(ln.lines[0]); } catch (e) {}
  } catch (e) {}
}
if (typeof renderDetails === "function") {
  var _renderDetails430i = renderDetails;
  renderDetails = function (status) {
    var r = _renderDetails430i.apply(this, arguments);
    try {
      var it = D.item;
      if (it && D.open && it.t !== "live") {
        n430DetailsTrailerBtn(it);
        if (!(n430Imdb(it) > 0) && D._n430im !== it) {
          D._n430im = it;
          n430EnsureImdb(it, function () {
            if (D.open && D.item === it && n430Imdb(it) > 0 && !(typeof MI === "object" && MI.open)) renderDetails("");
          });
        }
        try { lnFocus(D.ln); } catch (e2) {}
      }
    } catch (e) {}
    return r;
  };
}
/* hero: refresh meta when Cinemeta returns an IMDb score */
if (typeof setHeroMeta === "function") {
  var _setHeroMeta430 = setHeroMeta;
  setHeroMeta = function (it) {
    var r = _setHeroMeta430.apply(this, arguments);
    try {
      if (it && it.t !== "live" && !(n430Imdb(it) > 0)) n430EnsureImdb(it, function () {
        try { if (n430Imdb(it) > 0 && V.hero === it) _setHeroMeta430(it); } catch (e) {}
      });
    } catch (e) {}
    return r;
  };
}

/* ---------- More Info redesign ---------- */
function n430Esc(s) { return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); }
function n430Ini(n) { return typeof n4Ini === "function" ? n4Ini(n) : String(n || "").slice(0, 2).toUpperCase(); }
function n430ReviewsList(rec) {
  if (!rec) return [];
  if (rec.reviews && rec.reviews.length) return rec.reviews;
  var out = [];
  if (rec.consensus) out.push({ source: "Rotten Tomatoes", author: "Critics\u2019 Consensus", rating: rec.rt > 0 ? rec.rt + "%" : "", text: "\u201c" + rec.consensus + "\u201d" });
  if (rec.snippet && !(rec.consensus && rec.snippet.indexOf(rec.consensus.slice(0, 40)) >= 0)) out.push({ source: "Wikipedia", author: "Critical Reception", rating: "", text: rec.snippet });
  return out;
}
function n430ReviewCardHtml(revs, idx, rec) {
  var r = revs[idx] || revs[0];
  var nav = revs.length > 1 ? '<span class="n430-rev-nav">\u25C0  ' + (idx + 1) + ' / ' + revs.length + '  \u25B6</span>' : '';
  var who = [r.author, r.source].filter(function (x) { return x; }).join(" \u00b7 ");
  var dots = "";
  if (revs.length > 1) {
    dots = '<div class="n430-rev-dots">';
    for (var di = 0; di < revs.length; di++) dots += '<i' + (di === idx ? ' class="on"' : '') + '></i>';
    dots += '</div>';
  }
  var srcLine = "Source: " + (rec && rec.omdb && !rec.wiki ? "OMDb" : "Wikipedia" + (rec && rec.wiki ? " \u00b7 " + n430Esc(rec.wiki) : ""));
  return '<div class="n430-rec-top"><div class="n430-rec-h">Reviews &amp; Reception</div>' + nav + '</div>' +
    (who || r.rating ? '<div class="n430-rev-by">' + (who ? '<span>' + n430Esc(who) + '</span>' : '') + (r.rating ? '<b>' + n430Esc(r.rating) + '</b>' : '') + '</div>' : '') +
    '<div class="n430-rev-body">' + n430Esc(r.text) + '</div>' +
    dots +
    '<div class="n430-rec-foot"><span class="n430-rec-src">' + srcLine + '</span>' + (revs.length > 1 ? '<span class="n430-rev-hint">\u25C0\u25B6 browse reviews</span>' : '') + '</div>';
}
function n430UpdateReviewCard() {
  var el = MI && MI.el; if (!el) return;
  var box = el.querySelector(".n430-rec"), revs = MI._n430revs || [];
  if (!box || !revs.length) return;
  var rec = n430ReceptionCached(MI.it) || {};
  box.innerHTML = n430ReviewCardHtml(revs, MI.revIdx || 0, rec);
}
function n430MoreHtml(it) {
  var m = n4MoreModel(it, MI.show, MI.cm);
  var cm = MI.cm || n430CineCached(it) || {};
  var rec = n430ReceptionCached(it) || {};
  var imdb = n430Imdb(it, cm) || (rec.imdb > 0 ? rec.imdb : 0);
  var cast = (m.cast || []).slice(0, 14);
  cast.forEach(function (c) { if (c && !c.img) { var f = n430FaceCached(c.n); if (f) c.img = f; } });
  MI._n430cast = cast;
  var h = '<div class="mi-bg"' + (it.bd || it.ic ? ' style="background-image:url(&quot;' + n430Esc(it.bd || it.ic) + '&quot;)"' : "") + '></div><div class="mi-shade n430-shade"></div><div class="mi-in n430-in">';
  h += '<div class="n430-k">' + m.kind + (MI.busy || MI._n430busy ? '  <span class="mi-ld">\u25CC loading details\u2026</span>' : "") + '</div>';
  h += '<div class="mi-t n430-t">' + n430Esc(m.title) + "</div>";
  if (m.tag) h += '<div class="mi-tag">' + n430Esc(m.tag) + "</div>";

  /* score bar */
  var sc = "";
  if (imdb > 0) sc += '<span class="n430-score imdb"><b>IMDb</b><i>\u2605 ' + imdb.toFixed(1) + '</i><small>/10</small></span>';
  if (rec.rt > 0) sc += '<span class="n430-score rt"><b>Rotten Tomatoes</b><i>' + rec.rt + '%</i>' + (rec.rtN ? '<small>' + rec.rtN + ' reviews</small>' : '') + '</span>';
  if (rec.mc > 0) sc += '<span class="n430-score mc"><b>Metacritic</b><i>' + rec.mc + '</i><small>/100</small></span>';
  if (!imdb) (m.ratings || []).forEach(function (r) { if (r.k !== "IMDb") sc += '<span class="n430-score other"><b>' + n430Esc(r.k) + '</b><i>' + n430Esc(r.v) + '</i><small>' + n430Esc(r.s) + '</small></span>'; });
  if (sc) h += '<div class="n430-scores">' + sc + "</div>";

  /* metadata pills */
  var pills = [];
  if (m.year) pills.push(m.year);
  if (m.cert) pills.push(m.cert);
  if (m.rt) pills.push(m.rt);
  if (m.seasons) pills.push(m.seasons + (m.seasons === 1 ? " season" : " seasons"));
  if (m.eps) pills.push(m.eps + " episodes");
  if (m.status) pills.push(m.status);
  (m.genres || []).slice(0, 4).forEach(function (g) { pills.push(g); });
  if (pills.length) h += '<div class="n430-pills">' + pills.map(function (p) { return '<span>' + n430Esc(p) + "</span>"; }).join("") + "</div>";

  /* buttons */
  var tid = n430TrailerId(it, cm);
  h += '<div class="mi-btns n430-btns"><div class="btn primary mi-b" data-a="play">\u25B6\u00a0 Play</div>' +
    (tid ? '<div class="btn mi-b" data-a="trailer" data-tid="' + tid + '">\u25B6\u00a0 Trailer</div>' : "") +
    '<div class="btn mi-b" data-a="back">\u2190 Back</div></div>';

  h += '<div class="n430-cols"><div class="n430-main">';
  h += '<div class="mi-sec n430-sec">Synopsis</div><div class="mi-plot n430-plot">' + n430Esc(m.plot) + "</div>";
  h += "</div><div class=\"n430-side\">";
  if (m.people && m.people.length) h += '<div class="mi-ppl n430-ppl">' + m.people.map(function (p) { return '<div class="mi-p"><span>' + n430Esc(p[0]) + "</span>" + n430Esc(p[1]) + "</div>"; }).join("") + "</div>";
  var revs = n430ReviewsList(rec);
  MI._n430revs = revs;
  if (revs.length) {
    var ri = Math.max(0, Math.min(revs.length - 1, MI.revIdx || 0));
    MI.revIdx = ri;
    h += '<div class="n430-rec" data-revs="' + revs.length + '">' + n430ReviewCardHtml(revs, ri, rec) + '</div>';
  }
  h += "</div></div>";

  if (cast.length) {
    h += '<div class="mi-sec n430-sec">Cast</div><div class="mi-cast n430-cast"><div class="mi-crow">';
    cast.forEach(function (c) {
      h += '<div class="mi-c n430-c">' + (c.img ? '<div class="mi-ph n430-face" style="background-image:url(&quot;' + n430Esc(c.img) + '&quot;)"></div>' : '<div class="mi-ph mi-ini n430-face">' + n430Esc(n430Ini(c.n)) + "</div>") +
        '<div class="mi-cn">' + n430Esc(c.n) + "</div>" + (c.c ? '<div class="mi-cc">' + n430Esc(c.c) + "</div>" : "") + "</div>";
    });
    h += "</div></div>";
  }
  h += '<div class="mi-src n430-src">Info: ' + ["provider", MI.show ? "TVmaze" : "", (MI.cm || cm.imdbR) ? "IMDb via Cinemeta" : "", rec.wiki ? "Wikipedia" : ""].filter(function (x) { return x; }).join(" \u00b7 ") +
    "     \u25B2\u25BC move   \u25C0\u25B6 select   BACK close</div></div>";
  return h;
}
if (typeof n4MoreRender === "function") {
  n4MoreRender = function () {
    var it = MI.it, el = MI.el; if (!el || !it) return;
    var prev = MI.stops && MI.stops[MI.si];
    var keepCast = !!(prev && prev.cast), keepRevs = !!(prev && prev.reviews);
    el.innerHTML = n430MoreHtml(it);
    el.classList.add("n430-more");
    MI.stops = [{ items: [].slice.call(el.querySelectorAll(".mi-b")), y: 0 }];
    var rv = el.querySelector(".n430-rec"); if (rv) MI.stops.push({ items: [rv], reviews: 1 });
    var cs = [].slice.call(el.querySelectorAll(".mi-c")); if (cs.length) MI.stops.push({ items: cs, cast: 1 });
    if (keepRevs) {
      for (var ri2 = 0; ri2 < MI.stops.length; ri2++) if (MI.stops[ri2].reviews) { MI.si = ri2; MI.ci = 0; break; }
    } else if (keepCast) {
      for (var ci2 = 0; ci2 < MI.stops.length; ci2++) if (MI.stops[ci2].cast) { MI.si = ci2; break; }
    }
    if (MI.si >= MI.stops.length) MI.si = 0;
    n4MoreFocus();
  };
  var _n4MoreFocus430 = n4MoreFocus;
  n4MoreFocus = function () {
    var el = MI.el; if (!el || !el.classList.contains("n430-more")) return _n4MoreFocus430.apply(this, arguments);
    [].forEach.call(el.querySelectorAll(".f"), function (x) { x.classList.remove("f"); });
    var st = MI.stops[MI.si]; if (!st || !st.items.length) return; if (MI.ci >= st.items.length) MI.ci = st.items.length - 1; if (MI.ci < 0) MI.ci = 0;
    var f = st.items[MI.ci]; f.classList.add("f");
    var inn = el.querySelector(".mi-in"), ce4 = el.querySelector(".mi-cast");
    inn.style.transform = st.cast && ce4 ? "translateY(" + Math.min(0, -(ce4.offsetTop + ce4.offsetHeight + 90 - 1040)) + "px)" : "translateY(0)";
    if (st.cast) { var row = el.querySelector(".mi-crow"); row.style.transform = "translateX(" + Math.min(0, -(f.offsetLeft - 700)) + "px)"; }
  };
  var _n4MoreKey430 = n4MoreKey;
  n4MoreKey = function (k) {
    var st = MI.stops[MI.si];
    if (st && st.reviews && (k === "left" || k === "right")) {
      var revs = MI._n430revs || [];
      if (revs.length > 1) {
        MI.revIdx = ((MI.revIdx || 0) + (k === "right" ? 1 : -1) + revs.length) % revs.length;
        n430UpdateReviewCard();
      }
      return;
    }
    if (k === "enter" && st && !st.cast && !st.reviews && st.items[MI.ci] && st.items[MI.ci].getAttribute("data-a") === "trailer") {
      n430TrailerOpen(st.items[MI.ci].getAttribute("data-tid"), n430Title(MI.it)); return;
    }
    return _n4MoreKey430.apply(this, arguments);
  };
  var _n4MoreOpen430 = n4MoreOpen;
  n4MoreOpen = function (it) {
    MI.revIdx = 0;
    var r = _n4MoreOpen430.apply(this, arguments);
    try {
      MI._n430busy = true;
      var refresh = function () { if (MI.open && MI.it === it) n4MoreRender(); };
      n430Reception(it, function () { refresh(); });
      /* faces: wait a moment for TVmaze / Cinemeta cast to arrive, then fill missing photos */
      setTimeout(function () {
        if (!MI.open || MI.it !== it) return;
        var cast = MI._n430cast || [];
        n430FillFaces(cast, function () { MI._n430busy = false; refresh(); });
      }, MI.show || MI.cm ? 50 : 1800);
    } catch (e) {}
    return r;
  };
}
