/* NickFlix 4.25.0 - "More Like This" (Netflix-style) on the show / movie details page.
   - A "More Like This" button sits right after "More Info" in the details button row (D-pad LEFT/RIGHT reaches it, OK opens it).
   - It opens a full-screen poster grid (6 columns) of similar titles from NickFlix's own library: IPTV movies/series already
     loaded in memory plus the NAS library (My Media). Movies recommend movies, shows recommend shows.
   - Matching runs locally and at once (no network wait): shared genres (provider genre, TVmaze / Cinemeta metadata already
     cached by 4.24, NAS Cinemeta genres, provider category genre keywords), same provider category, shared cast / director /
     creator / network (from cached metadata or provider info), year proximity and rating. The current title, alternate versions
     and duplicates of the same title, "Never show" titles and titles the profile hides are left out.
   - The rest of the library keeps loading in the background (same category loader as Search); the grid refreshes when more
     titles or metadata for the current title arrive, keeping the focused card.
   - OK on a card opens that title's details page; BACK there returns to this grid (same card focused); BACK again returns to
     the details page with focus on the "More Like This" button. */
"use strict";
var MLT = { open: false, el: null, it: null, list: [], idx: 0, cols: 4, max: 36, btn: null, stack: [], from: null, sig: "", loading: false, loadedAt: 0, t: null, pend: 0 };

/* ---------- small helpers ---------- */
function mltNas(it) { try { return typeof isNas === "function" && isNas(it); } catch (e) { return false; } }
function mltE(s) { return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); }
function mltNorm(s) {
  try { if (typeof n4Norm === "function") return n4Norm(typeof n4ShowName === "function" ? n4ShowName(s) : s); } catch (e) {}
  return String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").replace(/^(the|a|an) /, "").trim();
}
/* duplicate key: same title (quality tags, year in brackets and language prefixes removed), e.g. "Heat (1995) 4K" == "EN - Heat" */
function mltDupKey(it) { return mltNorm(String(it.n || "").replace(/[\[(]\s*(19|20)\d\d\s*[\])]/g, " ")); }
var MLT_STOP = { the: 1, and: 1, part: 1, movie: 1, film: 1, saga: 1, with: 1, from: 1, number: 1, season: 1, series: 1, show: 1, story: 1, last: 1, first: 1, christmas: 1, chapter: 1, vol: 1, volume: 1 };
function mltTokens(it) {
  var base = mltDupKey(it).split(" ").filter(function (w) { return w.length >= 3 && !MLT_STOP[w] && !/^\d+$/.test(w) && !/^(19|20)\d\d$/.test(w); });
  var o = {}; base.forEach(function (w) { o[w] = 1; });
  if (base.length >= 2) o[base.slice(0, 2).join(" ")] = 2;   /* franchise prefix, e.g. "mad max" */
  return o;
}
function mltArr(x) {
  if (!x) return [];
  if (Array.isArray(x)) return x.map(function (v) { return typeof v === "string" ? v : (v && v.n) || ""; }).filter(Boolean);
  return String(x).split(/\s*[,\/|;]\s*|\s+&\s+/).map(function (s) { return s.trim(); }).filter(Boolean);
}
var MLT_GENRE = [
  ["action", /action|adventure|martial/], ["comedy", /comed|sitcom|humor|stand.?up/], ["drama", /drama/], ["horror", /horror/],
  ["thriller", /thriller|suspense/], ["crime", /crime|gangster|mafia|mystery|noir|detective/], ["scifi", /sci.?fi|science fiction|fantasy/],
  ["animation", /anim|cartoon|anime/], ["kids", /kids|family|children/], ["documentary", /docu/], ["romance", /roman/], ["western", /western/],
  ["history", /\bwar\b|history|histor|biograph/], ["music", /music|musical|concert/], ["sport", /sport/], ["reality", /reality|talk|game.?show/],
  ["holiday", /holiday|christmas/]
];
var MLT_GLABEL = { action: "Action", comedy: "Comedy", drama: "Drama", horror: "Horror", thriller: "Thriller", crime: "Crime", scifi: "Sci-Fi & Fantasy", animation: "Animation",
  kids: "Family", documentary: "Documentary", romance: "Romance", western: "Western", history: "History", music: "Music", sport: "Sport", reality: "Reality", holiday: "Holiday" };
function mltGenreSet(names, cat) {
  var o = {};
  (names || []).forEach(function (g) { var s = String(g || "").toLowerCase(); MLT_GENRE.forEach(function (p) { if (p[1].test(s)) o[p[0]] = Math.max(o[p[0]] || 0, cat ? 1 : 2); }); });
  return o;
}
function mltCat(it) { try { return it && it.c != null ? catById[it.t + ":" + it.c] || null : null; } catch (e) { return null; } }
/* cached 4.24 metadata only (never starts a network request) */
function mltCached(store, key) {
  try {
    var m = typeof N4C === "object" && N4C.mem ? N4C.mem[store + key] : null;
    if (!m) { var all = lsGet(store, {}) || {}; m = all[key]; }
    return m && !m.none ? m : null;
  } catch (e) { return null; }
}
function mltShowKey(it) { try { return n4ShowKey(it); } catch (e) { return mltNorm(it.n) + "|" + (it.y || ""); } }
/* feature record for one title */
function mltFeat(it) {
  var f = { it: it, g: {}, gc: {}, cast: {}, ppl: {}, net: "", cat: it.c != null && !mltNas(it) ? String(it.c) : "", year: +(String(it.y || "").slice(0, 4)) || 0,
    rating: +it.r || 0, nas: mltNas(it), genres: [] };
  var names = mltArr(it.genre).concat(mltArr(it.gl)), cast = mltArr(it.cast), dir = mltArr(it.dir), crea = [], net = "";
  if (it.t === "series") {
    var tv = mltCached("nf_tvm4", mltShowKey(it));
    if (tv) {
      names = names.concat(tv.genres || []); (tv.cast || []).forEach(function (c) { if (c && c.n) cast.push(c.n); }); crea = crea.concat(tv.crea || []);
      net = tv.net || ""; if (tv.rating > 0 && !f.rating) f.rating = +tv.rating; if (!f.year && tv.prem) f.year = +String(tv.prem).slice(0, 4) || 0;
    }
    var cs = mltCached("nf_cm4", "series|" + (it.imdb || mltShowKey(it)));
    if (cs) { names = names.concat(mltArr(cs.genres)); cast = cast.concat(mltArr(cs.cast)); dir = dir.concat(mltArr(cs.dir)); if (cs.imdbR && !f.rating) f.rating = +cs.imdbR || 0; }
  } else {
    var cm = mltCached("nf_cm4", "movie|" + (it.imdb || mltShowKey(it)));
    if (cm) { names = names.concat(mltArr(cm.genres)); cast = cast.concat(mltArr(cm.cast)); dir = dir.concat(mltArr(cm.dir)).concat(mltArr(cm.wri)); if (cm.imdbR && !f.rating) f.rating = +cm.imdbR || 0; if (!f.year && cm.rel) f.year = +String(cm.rel).slice(0, 4) || 0; }
  }
  if (f.nas) { try { var nm = NAS.meta && NAS.meta[it.k]; if (nm && !nm.miss) { cast = cast.concat(mltArr(nm.cast)); dir = dir.concat(mltArr(nm.dir)); } } catch (e) {} }
  var c = mltCat(it), catNames = [];
  if (c) { catNames = (c.genres || []).filter(function (x) { return x !== "General"; }); if (c.sources) f.src = c.sources.filter(function (x) { return x !== "Other"; }); }
  f.g = mltGenreSet(names, false);
  var cg = mltGenreSet(catNames, true); for (var k in cg) if (!f.g[k]) f.g[k] = 1;
  cast.forEach(function (n) { var q = mltNorm(n); if (q.length > 2) f.cast[q] = n; });
  dir.concat(crea).forEach(function (n) { var q2 = mltNorm(n); if (q2.length > 2) f.ppl[q2] = n; });
  f.net = mltNorm(net);
  f.genreNames = names;
  f.tok = mltTokens(it);
  return f;
}
/* score candidate c against current a; returns { s, why: [reasons] } */
function mltScore(a, c) {
  var s = 0, why = [], shared = [], k;
  var wa = 0, wc = 0, inter = 0;
  for (k in a.g) wa += a.g[k]; for (k in c.g) wc += c.g[k];
  for (k in a.g) if (c.g[k]) { inter += Math.min(a.g[k], c.g[k]); shared.push([k, Math.min(a.g[k], c.g[k])]); }
  if (inter > 0) {
    var dice = 2 * inter / (wa + wc || 1);
    s += 6 * dice + 1.2 * Math.min(inter, 4);
    shared.sort(function (x, y) { return y[1] - x[1]; });
    shared.slice(0, 2).forEach(function (x) { why.push(MLT_GLABEL[x[0]] || x[0]); });
  }
  if (a.cat && c.cat && a.cat === c.cat) { s += 2.5; if (!why.length) { var cc = mltCat(c.it); if (cc && cc.title) why.push(cc.title); } }
  var nc = 0; for (k in a.cast) if (c.cast[k]) { nc++; if (nc <= 2) why.push("With " + a.cast[k]); }
  s += Math.min(nc, 3) * 2.2;
  var np = 0; for (k in a.ppl) if (c.ppl[k]) { np++; if (!nc) why.push("By " + a.ppl[k]); }
  for (k in a.cast) if (c.ppl[k]) np++; for (k in a.ppl) if (c.cast[k]) np++;
  s += Math.min(np, 2) * 3;
  if (a.net && c.net && a.net === c.net) { s += 1.2; }
  if (a.src && c.src && a.src.length && c.src.length && a.src.some(function (x) { return c.src.indexOf(x) >= 0; })) s += 0.4;
  var nt = 0, fr = false; for (k in a.tok) if (c.tok[k]) { if (a.tok[k] === 2) fr = true; else nt++; }
  if (fr) { s += 3.5; why.push("Same franchise"); } else if (nt) s += Math.min(nt, 2) * 1.2;
  if (a.year && c.year) { var dy = Math.abs(a.year - c.year); s += dy <= 3 ? 1.2 : dy <= 8 ? 0.8 : dy <= 15 ? 0.4 : 0; }
  if (c.rating > 0) s += Math.max(0, Math.min(10, c.rating) - 5) * 0.3;
  if (c.it.ic) s += 0.3;
  if (a.nas === c.nas) s += 0.2;
  var related = inter > 0 || (a.cat && c.cat && a.cat === c.cat) || nc > 0 || np > 0 || fr || nt > 0;
  return { s: s, why: why.slice(0, 2), related: !!related, shared: inter };
}
/* candidates: same media type, IPTV library in memory + NAS library */
function mltPool(type) {
  var out = [], key;
  try {
    for (key in cache) if (key.indexOf(type + ":") === 0 && Array.isArray(cache[key])) out = out.concat(cache[key]);
  } catch (e) {}
  try { if (typeof NAS === "object" && NAS.lib && NAS.lib.items) NAS.lib.items.forEach(function (x) { if (x && x.t === type) out.push(x); }); } catch (e2) {}
  return out;
}
/* like itemOK, but NAS titles (My Media) are part of the library here even while the Movies / Shows tab is open */
function mltOK(it) {
  if (!it) return false;
  try { if (it.ad && !adultOk()) return false; } catch (e) {}
  try { if (it.qc && qcHidden()) return false; } catch (e) {}
  try { var c = catById[it.t + ":" + it.c]; if (c && ((c.adult && !adultOk()) || (c.qc && qcHidden()))) return false; } catch (e) {}
  try { if (PD && PD.rt && rtHated(it)) return false; } catch (e) {}
  try { if (typeof isNasHome === "function" && isNasHome(it)) return false; } catch (e) {}
  return true;
}
/* pure-ish: ranked recommendations for item it. Returns [{ it, s, why, related }] */
function mltRank(it, limit) {
  if (!it || (it.t !== "movies" && it.t !== "series")) return [];
  var a = mltFeat(it), cur = mltDupKey(it), seen = {}, best = {};
  seen[cur] = 1;
  mltPool(it.t).forEach(function (c) {
    if (!c || c.t !== it.t || c === it) return;
    if (String(c.id) === String(it.id) && mltNas(c) === mltNas(it)) return;
    var dk = mltDupKey(c); if (!dk || seen[dk]) return;
    if (!mltOK(c)) return;
    var r = mltScore(a, mltFeat(c)); r.it = c; r.dk = dk;
    var prev = best[dk];
    if (!prev || r.s > prev.s || (r.s === prev.s && !prev.it.ic && c.ic)) best[dk] = r;
  });
  var all = Object.keys(best).map(function (k) { return best[k]; });
  all.sort(function (x, y) { return y.s - x.s || (+y.it.r || 0) - (+x.it.r || 0) || String(x.it.n).localeCompare(String(y.it.n)); });
  var rel = all.filter(function (r) { return r.related; }), rest = all.filter(function (r) { return !r.related; });
  /* related titles first; fill up with well-rated others only when there are few related ones */
  var out = rel.length >= 12 ? rel : rel.concat(rest);
  return out.slice(0, limit || MLT.max);
}
/* match percentage for the badge (Netflix-style) */
function mltPct(r, top) { if (!r.related) return 0; var p = 62 + Math.round(36 * Math.min(1, r.s / Math.max(top || 1, 6))); return Math.max(55, Math.min(98, p)); }

/* ---------- background library load (same loader Search uses) ---------- */
function mltLoadLibrary(type, cb) {
  var list = [];
  try { (cats[type] || []).forEach(function (c) { if (!cache[type + ":" + c.id] && (catVisible(c) || (c.adult && adultOk()))) list.push(c); }); } catch (e) {}
  if (!list.length) { cb && cb(false); return; }
  MLT.loading = true; var i = 0, running = 0, any = false;
  function next() {
    while (running < 3 && i < list.length) { var c = list[i++]; running++; (function () { loadCat(c).then(fin, fin); })(); }
    if (!running && i >= list.length) { MLT.loading = false; cb && cb(any); }
  }
  function fin(v) { running--; if (Array.isArray(v) && v.length) any = true; next(); }
  next();
}

/* ---------- details button ---------- */
var _renderDetails425 = renderDetails;
renderDetails = function (status) {
  _renderDetails425.apply(this, arguments);
  try { mltButton(); } catch (e) { try { console.log("mltButton " + e); } catch (x) {} }
};
function mltButton() {
  var it = D.item, ln = D.ln, line = ln && ln.lines[0]; if (!it || !line || (it.t !== "movies" && it.t !== "series")) return;
  var items = line.items, el = line.el;
  if (items.some(function (b) { return b.classList.contains("mlt-btn"); })) return;
  var b = ce("div", "btn n4b mlt-btn", "\u25A6\u00a0 More Like This");
  b._act = function () { mltOpen(D.item); };
  var at = -1; items.forEach(function (x, i) { if (at < 0 && /More Info/.test(x.textContent)) at = i + 1; });
  if (at < 0) { at = items.length; items.forEach(function (x, i) { if (at === items.length && /My List/.test(x.textContent)) at = i; }); }
  if (at < items.length) el.insertBefore(b, items[at]); else el.appendChild(b);
  items.splice(at, 0, b);
  if (ln.li === 0 && ln.ci >= at && ln.ci > 0) ln.ci++;
  mltFitRow(line);
  lnFocus(ln);
}
/* keep the whole button row on screen: tighten spacing / padding in steps, shorten "More Like This" last */
function mltFitRow(line) {
  var el = line.el; el.classList.remove("mlt-fit1", "mlt-fit2", "mlt-fit3");
  var b = el.querySelector(".mlt-btn"); if (b) b.innerHTML = "\u25A6\u00a0 More Like This";
  var over = function () { var last = line.items[line.items.length - 1]; if (!last) return false; var r = last.getBoundingClientRect(), p = el.getBoundingClientRect(); return r.right > 1840;   /* d-info is only 1250 wide but its overflow is visible: the row may use the page up to ~1840 */ };
  if (!over()) return; el.classList.add("mlt-fit1");
  if (!over()) return; el.classList.add("mlt-fit2");
  if (!over()) return; el.classList.add("mlt-fit3");
  if (over() && b) b.innerHTML = "\u25A6\u00a0 More Like";
}

/* ---------- the grid view ---------- */
function mltEnsureEl() {
  if (MLT.el) return MLT.el;
  var el = ce("div", ""); el.id = "nf-mlt"; $("details").appendChild(el); MLT.el = el; return el;
}
function mltSig(list) { return list.map(function (r) { return r.it.t + ":" + r.it.id + ":" + r.s.toFixed(2); }).join("|"); }
function mltOpen(it, keepIdx) {
  if (!it) return;
  var el = mltEnsureEl(); MLT.open = true; MLT.it = it; MLT.idx = typeof keepIdx === "number" ? keepIdx : 0;
  var keepIt = keepIdx && typeof keepIdx === "object" ? keepIdx : null;
  MLT.list = mltRank(it); MLT.sig = mltSig(MLT.list);
  if (keepIt) for (var ki = 0; ki < MLT.list.length; ki++) if (String(MLT.list[ki].it.id) === String(keepIt.id) && mltNas(MLT.list[ki].it) === mltNas(keepIt)) { MLT.idx = ki; break; }
  el.className = "on"; mltRender();
  mltLoadLibrary(it.t, function (any) { if (any) mltRefresh(); });
  try { if (typeof nasEnsure === "function" && NAS_BASE && !(typeof NAS === "object" && NAS.lib)) nasEnsure().then(function () { mltRefresh(); }, function () {}); } catch (e) {}
  /* metadata for the current title (TVmaze / Cinemeta) may still be loading: re-rank when it lands */
  try {
    if (it.t === "series" && typeof n4Show === "function") n4Show(it, function () { mltRefresh(); });
    if (typeof n4Cine === "function") n4Cine(it, it.t === "series" ? "series" : "movie", it.imdb, function () { mltRefresh(); });
  } catch (e) {}
}
function mltRefresh() {
  if (!MLT.open || !MLT.it) return;
  clearTimeout(MLT.t);
  MLT.t = setTimeout(function () {
    if (!MLT.open || !MLT.it) return;
    var cur = MLT.list[MLT.idx], list = mltRank(MLT.it), sig = mltSig(list);
    if (sig === MLT.sig) return;
    MLT.sig = sig; MLT.list = list;
    if (cur) { for (var i = 0; i < list.length; i++) if (list[i].it === cur.it) { MLT.idx = i; break; } }
    mltRender();
  }, 250);
}
function mltClose(refocus) {
  MLT.open = false; clearTimeout(MLT.t);
  if (MLT.el) { MLT.el.className = ""; MLT.el.innerHTML = ""; }
  if (refocus !== false) mltFocusButton();
}
function mltFocusButton() {
  try {
    var line = D.ln && D.ln.lines[0]; if (!line) return;
    for (var i = 0; i < line.items.length; i++) if (line.items[i].classList.contains("mlt-btn")) { D.ln.li = 0; D.ln.ci = i; break; }
    lnFocus(D.ln);
  } catch (e) {}
}
function mltRender() {
  var el = MLT.el, it = MLT.it; if (!el || !it) return;
  var ser = it.t === "series", name = it.n; try { name = n4ShowName(it.n) || it.n; } catch (e) {}
  var a = mltFeat(it), gl = [];
  Object.keys(a.g).sort(function (x, y) { return a.g[y] - a.g[x]; }).slice(0, 3).forEach(function (k) { gl.push(MLT_GLABEL[k] || k); });
  var top = MLT.list.length ? MLT.list[0].s : 1;
  var h = '<div class="ml-bg"' + (it.bd || it.ic ? ' style="background-image:url(&quot;' + mltE(it.bd || it.ic) + '&quot;)"' : "") + '></div><div class="ml-shade"></div>';
  h += '<div class="ml-head"><div class="ml-k">More Like This</div><div class="ml-t">' + mltE(name) + "</div>" +
    '<div class="ml-sub">' + (ser ? "Series" : "Movies") + " from your library" + (gl.length ? "  \u00b7  " + mltE(gl.join(", ")) : "") + '<span class="ml-count"></span></div></div>';
  h += '<div class="ml-view"><div class="ml-grid">';
  MLT.list.forEach(function (r, i) {
    var c = r.it, pct = mltPct(r, top), y = String(c.y || "").slice(0, 4);
    h += '<div class="ml-card" data-i="' + i + '"><div class="ml-art">';
    if (c.ic && /^https?:/i.test(c.ic)) h += '<img loading="lazy" alt="" src="' + mltE(c.ic) + '">';
    else h += '<div class="ml-ph g' + (Math.abs(hash(c.n || "")) % 8) + '">' + mltE(initials(c.n || "")) + "</div>";
    if (mltNas(c)) h += '<div class="ml-nas">NAS</div>';
    h += '</div><div class="ml-tx"><div class="ml-n">' + mltE(c.n || "") + "</div>";
    h += '<div class="ml-m">' + (pct ? '<span class="ml-pct">' + pct + "% match</span>" : "") + (y ? "<span>" + mltE(y) + "</span>" : "") + (+c.r > 0 ? '<span class="ml-r">\u2605 ' + (+c.r).toFixed(1) + "</span>" : "") + "</div>";
    if (r.why.length) h += '<div class="ml-why">' + mltE(r.why.join("  \u00b7  ")) + "</div>";
    h += "</div></div>";
  });
  h += "</div></div>";
  if (!MLT.list.length) h += '<div class="ml-empty">' + (MLT.loading ? "Looking through your library\u2026" : "No similar titles found in your library yet.") + "</div>";
  h += '<div class="ml-foot"><span><kbd>OK</kbd> Open</span><span><kbd>\u25B2 \u25BC \u25C0 \u25B6</kbd> Move</span><span><kbd>BACK</kbd> Back to ' + mltE(name) + "</span></div>";
  el.innerHTML = h;
  [].forEach.call(el.querySelectorAll(".ml-art img"), function (im) {
    im.onerror = function () { var p = ce("div", "ml-ph g" + (Math.abs(hash(im.parentNode.parentNode.querySelector(".ml-n").textContent)) % 8), initials(im.parentNode.parentNode.querySelector(".ml-n").textContent)); if (im.parentNode) im.parentNode.replaceChild(p, im); };
  });
  var cn = el.querySelector(".ml-count"); if (cn && MLT.list.length) cn.textContent = "  \u00b7  " + MLT.list.length + " titles";
  mltFocus();
}
function mltFocus() {
  var el = MLT.el; if (!el) return;
  var cards = el.querySelectorAll(".ml-card"); if (!cards.length) return;
  if (MLT.idx >= cards.length) MLT.idx = cards.length - 1; if (MLT.idx < 0) MLT.idx = 0;
  [].forEach.call(cards, function (c) { c.classList.remove("f"); });
  var f = cards[MLT.idx]; f.classList.add("f");
  var grid = el.querySelector(".ml-grid"), view = el.querySelector(".ml-view");
  var row = Math.floor(MLT.idx / MLT.cols), rows = Math.ceil(cards.length / MLT.cols), rh = cards[0].offsetHeight + 26;
  var y = 0; if (rows > 2) y = Math.min(Math.max(0, row - 1) * rh, (rows - 2) * rh);
  if (row === 0) y = 0;
  grid.style.transform = "translateY(" + (-y) + "px)";
  if (view) view.setAttribute("data-row", row);
}
function mltKey(k) {
  var n = MLT.list.length, C = MLT.cols, i = MLT.idx;
  if (k === "back") { mltClose(); return; }
  if (!n) return;
  if (k === "right" && i < n - 1) MLT.idx = i + 1;
  else if (k === "left" && i > 0) MLT.idx = i - 1;
  else if (k === "down" && i + C < n) MLT.idx = i + C;
  else if (k === "down" && Math.floor(i / C) < Math.floor((n - 1) / C)) MLT.idx = n - 1;
  else if (k === "up" && i - C >= 0) MLT.idx = i - C;
  else if (k === "enter") {
    var r = MLT.list[i]; if (!r) return;
    MLT.stack.push({ it: MLT.it, idx: i, pick: r.it, card: r.it });
    MLT.pick = r.it;
    mltClose(false);
    openDetails(r.it);
    MLT.pick = null;
    return;
  }
  mltFocus();
}
var _detailsKey425 = detailsKey;
detailsKey = function (k) {
  if (MLT.open) { mltKey(k); return; }
  if (k === "back" && MLT.stack.length && D.open) {
    var top = MLT.stack[MLT.stack.length - 1];
    if (MLT.from === D.item) {   /* BACK on a title opened from the grid: back to the grid of the title it came from */
      MLT.stack.pop(); MLT.from = null;
      MLT.pick = top.it; openDetails(top.it); MLT.pick = null;   /* keep the chain below */
      MLT.stack.push(top); mltOpen(D.item || top.it, top.card || top.idx); return;
    }
  }
  return _detailsKey425.apply(this, arguments);
};
var _openDetails425 = openDetails;
openDetails = function (item) {
  var pick = MLT.pick, chained = !!pick && MLT.stack.length > 0 && MLT.stack[MLT.stack.length - 1].pick === pick;
  if (MLT.open) mltClose(false);
  var r = _openDetails425.apply(this, arguments);
  if (pick && D.open && MLT.stack.length && MLT.stack[MLT.stack.length - 1].it === pick) MLT.from = null;   /* restoring a grid's own title */
  else if (chained && D.open) MLT.from = D.item;          /* BACK on this page returns to the grid */
  else if (!pick) { MLT.stack = []; MLT.from = null; } /* opened from anywhere else: forget the chain */
  return r;
};
/* mark the item a grid pick opens, so BACK knows to return to the grid (openDetails may swap NAS items for the library copy) */
var _closeDetails425 = closeDetails;
closeDetails = function () { if (MLT.open) mltClose(false); MLT.stack = []; MLT.from = null; return _closeDetails425.apply(this, arguments); };
