/* NickFlix v4.21 - Settings > Curation (per profile).
   Pinned rows, hidden rows, configurable quick-filter buttons, AI spotlight, and a search box with autocomplete over
   every theme and genre row. Pins/hides are kept separately for Movies and Shows. Storage: PD.cc421 (rides along with the profile backup).
   Keys: "th:<theme id>", "cat:<genre row title>", and for buttons also "coll:doc" / "coll:uk" (the collection groups). */
"use strict";
var CC_TYPES = ["movies", "series"], CC_TN = { movies: "Movies", series: "Shows" };
var CC_AI = [["fic", "aifiction", "AI fiction & thinking machines", "AI fiction"], ["doc", "aidoc", "AI documentaries (non-fiction)", "AI documentaries"]];
/* the genre / source rows curated mode can show (title as it appears on the row) */
var CC_CATS = [["Action & Adventure", "Genre"], ["Comedy", "Genre"], ["Kids & Family", "Genre"], ["Thriller & Crime", "Genre"], ["Sci-Fi & Fantasy", "Genre"], ["Drama", "Genre"], ["Horror", "Genre"],
  ["Animation & Anime", "Genre"], ["Documentary", "Genre"], ["Romance", "Genre"], ["War & History", "Genre"], ["Western", "Genre"],
  ["Trending Now", "Row"], ["New Releases", "Row"], ["Recently Added", "Row"], ["Top Rated", "Row"], ["Critically Acclaimed", "Row"], ["Blockbusters & 4K", "Row"],
  ["Netflix Originals", "Source"], ["Prime Video", "Source"], ["Apple TV+", "Source"], ["Disney+", "Source"], ["HBO / Max", "Source"], ["Paramount+", "Source"], ["Hulu", "Source"], ["Marvel", "Source"], ["DreamWorks Animation", "Source"]];
var CC_COLL = [["coll:doc", "Documentaries", "Collection"], ["coll:uk", "British", "Collection"]];
var CC_COL = ["#2a4f8a", "#7a1a2a", "#1f6f5c", "#6a3d9a", "#8a5a1a", "#2d6a2d", "#8a2a62", "#3a5a7a"];
var CC = { type: "movies", q: "", sel: null, grab: null, cnt: {}, cq: [], cbusy: false, slots: [], inp: null, actLine: null, hint: null };

function ccIsNick() { return !!(PF && /^nick/i.test(String(PF.name || ""))); }
function ccCfg() {
  var c = PD.cc421;
  if (!c || c.v !== 1) c = PD.cc421 = { v: 1, movies: { pin: [], hide: [], btn: null }, series: { pin: [], hide: [], btn: null }, ai: null };
  if (!c.ai) c.ai = { fic: ccIsNick(), doc: ccIsNick() };   // AI spotlight: on for Nick's profile, off for everyone else, until changed
  return c;
}
function ccT(type) { var c = ccCfg(); return c[type] || (c[type] = { pin: [], hide: [], btn: null }); }
function ccPins(type) { return ccT(type).pin; }
function ccHides(type) { return ccT(type).hide; }
function ccDefBtn() { var o = []; try { collGroupsOn().forEach(function (g) { o.push("coll:" + g); }); } catch (e) {} return o; }
function ccBtns(type) { var b = ccT(type).btn; return b ? b : ccDefBtn(); }
function ccCustomBtn(type) { return !!ccT(type).btn; }
function ccAiKeys(type) {
  var c = ccCfg(), o = [];
  CC_AI.forEach(function (a) { if (c.ai[a[0]] && TH_BY[a[1]] && thTypeOK(TH_BY[a[1]], type)) o.push("th:" + a[1]); });
  return o;
}
/* pinned = the user's pins, then the AI spotlight rows */
function ccEffPins(type) {
  var out = ccPins(type).slice(); ccAiKeys(type).forEach(function (k) { if (out.indexOf(k) < 0) out.push(k); });
  return out.filter(function (k) { return ccHides(type).indexOf(k) < 0; });
}
function ccSetOf(l) { var o = {}; l.forEach(function (k) { o[k] = 1; }); return o; }
/* theme ids that rotation / Re-curate must leave alone (pinned ones are always on screen; hidden ones never) */
function ccSkipThemes(type) {
  var o = {}; if (!PF) return o;
  var all = ccEffPins(type).concat(ccHides(type));
  all.forEach(function (k) { if (k.indexOf("th:") === 0) o[k.slice(3)] = 1; });
  return o;
}
function ccAny(type) { try { var t = ccT(type); return t.pin.length + t.hide.length > 0 || ccAiKeys(type).length > 0; } catch (e) { return false; } }

/* ---------- applying it to the rows ---------- */
function ccRowKey(r) {
  if (r.theme) return "th:" + r.theme;
  if (r.prestige || r.coll || r.daily || r.hero) return "x:" + (r.prestige || r.coll || r.title);
  var t = String(r.title || "").replace(/^[^\w]+/, "");
  if (/^Big Series in 4K$/.test(t)) t = "Blockbusters & 4K";
  if (/^(Because You Watched|Because you loved|More with)/.test(t)) return "x:" + t;
  return "cat:" + t;
}
function ccThemeRow(id, type, tag) {
  var t = TH_BY[id]; if (!t || !thTypeOK(t, type)) return null;
  var sp = { title: t.title, theme: t.id, load: function () { return thItems(t, type); } };   // plain spec: an empty pinned row is skipped, not swapped for another theme
  sp.tag = tag; return sp;
}
function ccApply(type, rows, themesOnly) {
  if (!PF || (type !== "movies" && type !== "series") || !rows || !rows.length) return rows;
  var hide = ccSetOf(ccHides(type)), pins = ccEffPins(type), custom = ccCustomBtn(type);
  if (!pins.length && !ccHides(type).length && !custom) return rows;
  var aiSet = ccSetOf(ccAiKeys(type));
  var head = [], rest = [], tiles = null;
  rows.forEach(function (r) {
    if (r.local && r.kind !== "t") head.push(r);
    else if (r.local && r.kind === "t" && custom) tiles = tiles || r;
    else rest.push(r);
  });
  var pinned = [], used = {};
  pins.forEach(function (k) {
    var row = null, i;
    for (i = 0; i < rest.length; i++) if (ccRowKey(rest[i]) === k) { row = rest.splice(i, 1)[0]; break; }
    if (!row && k.indexOf("th:") === 0) row = ccThemeRow(k.slice(3), type, aiSet[k] && ccPins(type).indexOf(k) < 0 ? "AI" : "Pinned");
    else if (row && row.theme) { row.tag = aiSet[k] && ccPins(type).indexOf(k) < 0 ? "AI" : "Pinned"; }
    else if (row && k.indexOf("cat:") === 0) row.tag = "Pinned";
    if (row) { pinned.push(row); used[k] = 1; }
  });
  rest = rest.filter(function (r) { var k = ccRowKey(r); return !hide[k] && !used[k]; });
  return head.concat(tiles ? [tiles] : [], pinned, rest);
}
var _curatedRows421 = curatedRows;
curatedRows = function (type) { var rows = _curatedRows421(type); try { return ccApply(type, rows); } catch (e) { return rows; } };
var _allRows421 = allRows;
allRows = function (type) {   // Categories / Everything: pinned theme rows lead, hidden rows go
  var rows = _allRows421(type);
  try {
    if (type !== "movies" && type !== "series") return rows;
    var pins = ccEffPins(type).filter(function (k) { return k.indexOf("th:") === 0; });
    var hide = ccSetOf(ccHides(type)); var i = rows.length && rows[0].local && rows[0].kind !== "t" ? 1 : 0;
    var aiSet = ccSetOf(ccAiKeys(type)), add = [];
    pins.forEach(function (k) { var r = ccThemeRow(k.slice(3), type, aiSet[k] && ccPins(type).indexOf(k) < 0 ? "AI" : "Pinned"); if (r) add.push(r); });
    return rows.slice(0, i).concat(add, rows.slice(i).filter(function (r) { return !hide[ccRowKey(r)]; }));
  } catch (e) { return rows; }
};
var _thRank421 = thRank;
thRank = function (type) { var l = _thRank421(type); try { var s = ccSkipThemes(type); return l.filter(function (t) { return !s[t.id]; }); } catch (e) { return l; } };

/* today's plan / Re-curate set must not contain a theme the profile pinned or hid: rebuild them (deterministic, so stable) */
function ccInvalidate(type) {
  try {
    var skip = ccSkipThemes(type), bad = function (o) { return (o || []).some(function (id) { return skip[id]; }); };
    var h = n3Store(), today = dpToday(), d = h.days[today];
    if (d && d[type] && bad(d[type].o)) { delete d[type]; n3Save(h); }
    var b = rcBox(); if (b.ov && b.ov[type] && bad(b.ov[type].o)) { delete b.ov[type]; rcSave(b); }
  } catch (e) {}
}
function ccChanged(type) {
  ccInvalidate(type); ST.cuDirty = true; savePD(true);
}

/* ---------- quick-filter buttons (tiles) ---------- */
function ccBtnInfo(key, type) {
  var i, m;
  if (key.indexOf("coll:") === 0) { for (i = 0; i < CC_COLL.length; i++) if (CC_COLL[i][0] === key) return { key: key, n: CC_COLL[i][1], kind: "Collection", g: key.slice(5) }; return null; }
  if (key.indexOf("th:") === 0) { var t = TH_BY[key.slice(3)]; return t ? { key: key, n: t.title, kind: "Theme" } : null; }
  if (key.indexOf("cat:") === 0) return { key: key, n: key.slice(4), kind: "Genre row" };
  return null;
}
function ccTileFor(key, type, idx) {
  var info = ccBtnInfo(key, type); if (!info) return null;
  if (info.kind === "Collection") { var gd = COLL_GROUPS[info.g]; if (!gd) return null; XT["coll:" + type + ":" + info.g] = { label: gd.title }; return { t: "tile", id: "coll:" + type + ":" + info.g, n: gd.title, sub: (type === "movies" ? "Movie" : "Show") + " collections", col: gd.col }; }
  var id = "coll:" + type + ":" + (key.indexOf("th:") === 0 ? "th" : "cat") + ":" + encodeURIComponent(key.slice(key.indexOf(":") + 1));
  if (info.kind === "Theme") { var th = TH_BY[key.slice(3)]; if (!th || !thTypeOK(th, type)) return null; }
  XT[id] = { label: info.n };
  return { t: "tile", id: id, n: info.n.replace(/^[^\w&]+\s*/, ""), sub: info.kind, col: CC_COL[idx % CC_COL.length] };
}
var _collPageSpecs421 = collPageSpecs;
collPageSpecs = function (type, id) {
  var m = /^coll:(movies|series):(th|cat):(.+)$/.exec(id);
  if (!m) return _collPageSpecs421(type, id);
  var kind = m[2], val = decodeURIComponent(m[3]), rows = [];
  if (kind === "th") {
    var t = TH_BY[val]; if (!t) return [];
    rows.push(ccThemeRow(val, type, ""));
    THEMES.filter(function (x) { return x.id !== t.id && thTypeOK(x, type) && x.g.length && t.g.length && x.g[0] === t.g[0] && !ccHides(type).some(function (k) { return k === "th:" + x.id; }); }).slice(0, 3)
      .forEach(function (x) { var r = ccThemeRow(x.id, type, "Similar"); if (r) rows.push(r); });
    return rows.filter(Boolean);
  }
  var key = "cat:" + val, base = _curatedRows421(type), found = null;
  base.forEach(function (r) { if (!found && ccRowKey(r) === key) found = r; });
  if (found) { var c = {}; for (var k in found) c[k] = found[k]; c.tag = ""; rows.push(c); }
  try {
    cats[type].filter(function (c) { return catVisible(c) && c.genres && c.genres.indexOf(val) >= 0; }).slice(0, 10).forEach(function (c) {
      rows.push({ count: true, title: c.title, badge: c.code !== "MULTI" ? c.code : "", load: function () { return loadCat(c).then(function (items) { return items.filter(itemOK); }); } });
    });
  } catch (e) {}
  return rows;
};
/* the tile row that holds the buttons: default = the favourites-driven Documentaries / British tiles (as before), else the profile's own list */
var _collRowsFor421 = collRowsFor;
collRowsFor = function (type) {
  if (!PF || !ccCustomBtn(type) || (type !== "movies" && type !== "series")) return _collRowsFor421(type);
  var keys = ccBtns(type), tiles = [], groups = [], rows = [];
  keys.forEach(function (k, i) { var t = ccTileFor(k, type, i); if (t) { tiles.push(t); if (k.indexOf("coll:") === 0) groups.push(k.slice(5)); } });
  if (!tiles.length) return [];
  rows.push({ title: "Quick filters for " + PF.name, kind: "t", local: true, load: function () { return Promise.resolve(tiles); } });
  groups.forEach(function (g) {
    var ids = COLLS.filter(function (c) { return c[1] === g && (!c[4] || c[4].indexOf(type) >= 0); }).map(function (c) { return c[0]; });
    ids.sort(function (a, b) { return learnScore("coll", b) - learnScore("coll", a); });
    ids.forEach(function (id, i) { rows.push(collRowSpec(type, g, id, i)); });
  });
  return rows;
};

/* ---------- search pool (themes + genre rows + collections), fuzzy like the main search ---------- */
var CC_POOL = null;
function ccPool() {
  if (CC_POOL) return CC_POOL;
  CC_POOL = [];
  THEMES.forEach(function (t) { CC_POOL.push({ n: t.title, key: "th:" + t.id, kind: "Theme", th: t }); });
  CC_CATS.forEach(function (c) { CC_POOL.push({ n: c[0], key: "cat:" + c[0], kind: c[1] === "Genre" ? "Genre row" : c[1] === "Source" ? "Source row" : "Row" }); });
  CC_COLL.forEach(function (c) { CC_POOL.push({ n: c[1], key: c[0], kind: "Collection", btnOnly: true }); });
  return CC_POOL;
}
function ccValid(e, type) { return !e.th || thTypeOK(e.th, type); }
function ccSearch(q, type) {
  var pool = ccPool().filter(function (e) { return ccValid(e, type); });
  if (!snorm(q)) {
    var out = [], seen = {};
    try { thRank(type).slice(0, 5).forEach(function (t) { pool.forEach(function (e) { if (e.key === "th:" + t.id && !seen[e.key]) { seen[e.key] = 1; out.push(e); } }); }); } catch (x) {}
    CC_COLL.forEach(function (c) { pool.forEach(function (e) { if (e.key === c[0] && !seen[e.key] && out.length < 7) { seen[e.key] = 1; out.push(e); } }); });
    return { list: out, total: pool.length, empty: true };
  }
  var r = sRank(pool, q).map(function (x) { return x[1]; }), seen2 = {};
  r.forEach(function (e) { seen2[e.key] = 1; });
  var qn = snorm(q);
  if (r.length < 8 && qn.length >= 3) pool.forEach(function (e) {   // a genre word finds the themes tagged with it ("heist" -> crime, "doc" -> documentary themes)
    if (!seen2[e.key] && e.th && e.th.g.some(function (g) { return snorm(g).indexOf(qn) === 0; })) { seen2[e.key] = 1; r.push(e); }
  });
  return { list: r, total: pool.length };
}
function ccCountOf(e, type) {
  var k = type + "|" + e.key, v = CC.cnt[k];
  if (v !== undefined) return v;
  if (e.key.indexOf("cat:") === 0) {
    var g = e.key.slice(4), isG = e.kind === "Genre row";
    try { if (isG) { var n = cats[type].filter(function (c) { return catVisible(c) && c.genres && c.genres.indexOf(g) >= 0; }).length; return CC.cnt[k] = n + (n === 1 ? " category" : " categories"); } } catch (x) {}
    return CC.cnt[k] = "live row";
  }
  if (e.btnOnly) return CC.cnt[k] = "collection";
  return null;
}
function ccQueueCount(e, type) {
  var k = type + "|" + e.key; if (CC.cnt[k] !== undefined || !e.th) return;
  if (CC.cq.some(function (x) { return x.k === k; })) return;
  CC.cq.push({ k: k, e: e, type: type }); ccPump();
}
function ccPump() {
  if (CC.cbusy || !CC.cq.length) return;
  var j = CC.cq.shift(); CC.cbusy = true;
  var done = function (txt) { CC.cnt[j.k] = txt; CC.cbusy = false; ccPaintSlots(); setTimeout(ccPump, 30); };
  try { Promise.resolve(thItems(j.e.th, j.type)).then(function (l) { done(l.length >= TH_MIN ? l.length + " titles" : "nothing today"); }, function () { done("-"); }); } catch (x) { done("-"); }
}

/* ---------- the Settings page ---------- */
(function () {
  var i = -1; for (var k = 0; k < ST_CATS.length; k++) if (ST_CATS[k].id === "picks") i = k;
  ST_CATS.splice(i + 1, 0, { id: "cur", ic: "\uD83C\uDFDB\uFE0F", t: "Curation", d: "Pins, hidden rows, buttons, AI spotlight" });
})();
var CC_NSLOT = 6;
function ccStateText(key, type) {
  var o = [];
  if (ccPins(type).indexOf(key) >= 0) o.push("\uD83D\uDCCC Pinned");
  else if (ccAiKeys(type).indexOf(key) >= 0) o.push("\u2728 AI spotlight");
  if (ccHides(type).indexOf(key) >= 0) o.push("\uD83D\uDEAB Hidden");
  if (ccBtns(type).indexOf(key) >= 0) o.push("\u25A3 Button");
  return o.join("   ");
}
function ccPaintSlots() {
  if (!CC.slots.length || stCur() !== "cur") return;
  var type = CC.type, res = ccSearch(CC.q, type), list = res.list.slice(0, CC_NSLOT);
  CC.res = list;
  if (CC.sel && !list.some(function (e) { return e.key === CC.sel; })) CC.sel = null;
  CC.slots.forEach(function (s, i) {
    var e = list[i], line = s.line;
    if (!e) { line.style.display = "none"; s.line_L.hidden = true; s.row._e = null; return; }
    s.line_L.hidden = false; line.style.display = "";
    s.row._e = e; s.row._key = "cu:r:" + i;
    s.t.textContent = e.n; var st = ccStateText(e.key, type), ct = ccCountOf(e, type);
    if (ct === null) { ccQueueCount(e, type); ct = "counting\u2026"; }
    s.d.textContent = e.kind + "  \u00b7  " + ct + (st ? "     " + st : "");
    s.row.classList.toggle("sel", CC.sel === e.key);
  });
  var any = list.length > 0;
  if (CC.hint) CC.hint.textContent = !any ? "No match for \u201C" + CC.q + "\u201D \u2013 try fewer letters." : CC.q ? list.length + (list.length === 1 ? " match" : " best matches") + " of " + res.total + " themes and rows \u00b7 OK on one to pin, hide or make a button" : "Suggestions \u00b7 type to search all " + res.total + " themes and genre rows";
  var showAct = !!CC.sel && any; CC.actLine.style.display = showAct ? "" : "none"; CC.actTitle.style.display = showAct ? "" : "none"; CC.actL.hidden = !showAct;
  if (showAct) ccPaintAct();
}
function ccPaintAct() {
  var e = null; (CC.res || []).forEach(function (x) { if (x.key === CC.sel) e = x; }); if (!e) return;
  var type = CC.type, pinned = ccPins(type).indexOf(e.key) >= 0, hidden = ccHides(type).indexOf(e.key) >= 0, btn = ccBtns(type).indexOf(e.key) >= 0;
  CC.actTitle.textContent = e.n + " \u2013 " + CC_TN[type];
  var A = CC.acts;
  A.pin.querySelector(".cl").textContent = pinned ? "Unpin" : "Pin to top";
  A.hide.querySelector(".cl").textContent = hidden ? "Show again" : "Hide";
  A.btn.querySelector(".cl").textContent = btn ? "Remove button" : "Add as button";
  A.pin.style.display = e.btnOnly ? "none" : ""; A.hide.style.display = e.btnOnly ? "none" : "";
  CC.actL.items = e.btnOnly ? [A.btn, A.done] : [A.pin, A.hide, A.btn, A.done]; if (ST.ln.ci >= CC.actL.items.length) ST.ln.ci = CC.actL.items.length - 1;
}
/* actions (also used by the tests) */
function ccPin(type, key, on) {
  var t = ccT(type), i = t.pin.indexOf(key);
  if (on && i < 0) { t.pin.push(key); var h = t.hide.indexOf(key); if (h >= 0) t.hide.splice(h, 1); }
  if (!on && i >= 0) t.pin.splice(i, 1);
  ccChanged(type);
}
function ccHide(type, key, on) {
  var t = ccT(type), i = t.hide.indexOf(key);
  if (on && i < 0) { t.hide.push(key); var p = t.pin.indexOf(key); if (p >= 0) t.pin.splice(p, 1); }
  if (!on && i >= 0) t.hide.splice(i, 1);
  ccChanged(type);
}
function ccBtn(type, key, on) {
  var t = ccT(type); if (!t.btn) t.btn = ccDefBtn();   // first edit: start from what the profile has now
  var i = t.btn.indexOf(key);
  if (on && i < 0) t.btn.push(key); if (!on && i >= 0) t.btn.splice(i, 1);
  ccChanged(type);
}
function ccMove(type, list, from, to) {
  var t = ccT(type), l = list === "btn" ? (t.btn || (t.btn = ccDefBtn())) : t[list];
  if (to < 0 || to >= l.length) return false;
  var x = l.splice(from, 1)[0]; l.splice(to, 0, x); ccChanged(type); return true;
}
function ccBtnReset(type) { ccT(type).btn = null; ccChanged(type); }
function ccName(key) { var i = ccBtnInfo(key, CC.type); return i ? i.n : key; }
function ccRender(key) { renderSettings(key || "\u0000"); }

function stCuration(inner, ln) {
  var type = CC.type, c = ccCfg();
  stHead(inner, "Curation", "For " + PF.name + " only. Pinned rows sit at the top of Movies or Shows, hidden ones never appear, and Re-curate and the daily rotation work around them.");
  stRow(inner, ln, { key: "cu:type", ic: "\uD83C\uDFAC", t: "Editing", d: "Pins, hidden rows and buttons are kept separately for Movies and Shows. OK switches.", val: function () { return CC_TN[CC.type]; }, act: function () { CC.type = CC.type === "movies" ? "series" : "movies"; CC.grab = null; CC.sel = null; ccRender("cu:type"); } });
  inner.appendChild(ce("div", "s-sec", "AI spotlight"));
  CC_AI.forEach(function (a) {
    stRow(inner, ln, { key: "cu:ai:" + a[0], ic: "\uD83E\uDD16", t: a[2], d: "Pinned near the top of both Movies and Shows.", get: function () { return c.ai[a[0]]; }, set: function (v) { c.ai[a[0]] = v; ST.cuDirty = true; ccInvalidate("movies"); ccInvalidate("series"); savePD(true); } });
  });
  inner.appendChild(ce("div", "s-sec", "Find a theme or row"));
  var il = ce("div", "s-line"), inp = document.createElement("input"); inp.className = "inp cu-inp"; inp.type = "text"; inp.maxLength = 30; inp.value = CC.q; inp.setAttribute("autocomplete", "off"); inp.setAttribute("spellcheck", "false"); inp.setAttribute("placeholder", "Type here, or use the keys below\u2026");
  inp._key = "cu:inp"; inp._act = function () { inp.focus(); };
  inp.addEventListener("input", function () { CC.q = inp.value.slice(0, 30); ccPaintSlots(); });
  il.appendChild(inp); inner.appendChild(il); lnAdd(ln, il, [inp]); CC.inp = inp;
  ["ABCDEFGHIJKLM", "NOPQRSTUVWXYZ"].forEach(function (row) {
    var r = ce("div", "krow cu-kr"), items = [];
    row.split("").forEach(function (ch) { var b = ce("div", "key cu-key", ch); b._key = "cu:k:" + ch; b._act = function () { ccKey(ch); }; r.appendChild(b); items.push(b); });
    inner.appendChild(r); lnAdd(ln, r, items, { keepCol: true });
  });
  var r2 = ce("div", "krow cu-kr"), i2 = [];
  [["'", "'"], ["&", "&"], ["-", "-"], ["SPACE", " "], ["\u232B DELETE", "DEL"], ["CLEAR", "CLR"]].forEach(function (x) { var b = ce("div", "key cu-key" + (x[0].length > 1 ? " wide" : ""), x[0]); b._key = "cu:k:" + x[1]; b._act = function () { ccKey(x[1]); }; r2.appendChild(b); i2.push(b); });
  inner.appendChild(r2); lnAdd(ln, r2, i2, { keepCol: true });
  CC.hint = ce("div", "s-note cu-hint", ""); inner.appendChild(CC.hint);
  CC.slots = [];
  for (var i = 0; i < CC_NSLOT; i++) (function (i) {
    var line = ce("div", "s-line cu-slot"), row = ce("div", "s2-row cu-res"), tx = ce("div", "s2-rtx"), t = ce("div", "s2-rt", ""), d = ce("div", "s2-rd", "");
    tx.appendChild(t); tx.appendChild(d); row.appendChild(tx); row.appendChild(ce("span", "s2-arr", "\u203A"));
    row._key = "cu:r:" + i;
    row._act = function () { if (!row._e) return; CC.sel = CC.sel === row._e.key ? null : row._e.key; ccPaintSlots(); if (CC.sel) { var li = ccLineOf(CC.actLine); if (li >= 0) { ST.ln.li = li; ST.ln.ci = 0; lnFocus(ST.ln); } } };
    line.appendChild(row); inner.appendChild(line);
    var L = lnAdd(ln, line, [row]); CC.slots.push({ line: line, line_L: L, row: row, t: t, d: d });
  })(i);
  var al = ce("div", "s-line cu-act"), at = ce("div", "cu-actt", ""); CC.actTitle = at; inner.appendChild(at);
  CC.acts = {};
  var ai = [];
  [["pin", "Pin to top", function (e) { ccPin(type, e.key, ccPins(type).indexOf(e.key) < 0); }], ["hide", "Hide", function (e) { ccHide(type, e.key, ccHides(type).indexOf(e.key) < 0); }],
   ["btn", "Add as button", function (e) { ccBtn(type, e.key, ccBtns(type).indexOf(e.key) < 0); }], ["done", "Done", null]].forEach(function (a) {
    var b = chip(a[1], "", false, function () {
      var e = null; (CC.res || []).forEach(function (x) { if (x.key === CC.sel) e = x; });
      if (a[2] && e) { var was = b.querySelector(".cl").textContent; a[2](e); toast(e.n + ": " + (was === "Pin to top" ? "pinned" : was === "Unpin" ? "unpinned" : was === "Hide" ? "hidden" : was === "Show again" ? "shown again" : was === "Add as button" ? "added as a button" : "button removed")); ccRender("cu:act:" + a[0]); return; }
      if (!a[2]) { var k = CC.sel; CC.sel = null; ccPaintSlots(); var ix = -1; (CC.res || []).forEach(function (x, j) { if (x.key === k) ix = j; }); if (ix >= 0) { lnFind(ST.ln, "cu:r:" + ix); lnFocus(ST.ln); } }
    }, "act");
    b._key = "cu:act:" + a[0]; CC.acts[a[0]] = b; al.appendChild(b); ai.push(b);
  });
  inner.insertBefore(al, null); CC.actLine = al; CC.actL = lnAdd(ln, al, ai);
  CC.actTitle.style.display = "none"; CC.actTitle.className = "cu-actt";
  ccList(inner, ln, "pin", "Pinned rows \u2013 " + CC_TN[type], "Top of the page, in this order. OK picks one up: \u25C0 \u25B6 move it, \u25BC removes it, OK drops it.", function () { return ccPins(type).map(function (k) { return k; }); });
  inner.appendChild(ce("div", "s-note", "AI spotlight rows follow your pins and are controlled by the switches above."));
  ccList(inner, ln, "btn", "Quick-filter buttons \u2013 " + CC_TN[type], (ccCustomBtn(type) ? "Your own list" : "Default list (from your favourite categories) \u2013 edit it to make it your own") + ". OK picks one up: \u25C0 \u25B6 move it, \u25BC removes it.", function () { return ccBtns(type); });
  if (ccCustomBtn(type)) { var rs = chip("Back to the default buttons", "", false, function () { ccBtnReset(type); toast("Default buttons restored"); ccRender("cu:btnreset"); }, "act"), sl = ce("div", "s-line"); rs._key = "cu:btnreset"; sl.appendChild(rs); inner.appendChild(sl); lnAdd(ln, sl, [rs]); }
  ccList(inner, ln, "hide", "Hidden rows \u2013 " + CC_TN[type], "Never shown in curation, the daily picks or Re-curate. OK shows one again.", function () { return ccHides(type); });
  ccPaintSlots();
}
function ccLineOf(el) { var L = ST.ln.lines; for (var i = 0; i < L.length; i++) if (L[i].el === el) return i; return -1; }
function ccKey(ch) {
  var q = CC.q;
  if (ch === "DEL") q = q.slice(0, -1); else if (ch === "CLR") q = ""; else if (q.length < 30) q += ch.toLowerCase();
  CC.q = q; if (CC.inp) CC.inp.value = q; ccPaintSlots();
}
function ccList(inner, ln, list, title, sub, get) {
  var type = CC.type, keys = get();
  inner.appendChild(ce("div", "s-sec", title));
  inner.appendChild(ce("div", "s-note", keys.length ? sub : (list === "pin" ? "Nothing pinned yet. Search above, press OK on a result and choose Pin to top." : list === "hide" ? "Nothing hidden." : "No buttons. Search above and choose Add as button.")));
  if (!keys.length) return;
  grid(inner, ln, keys, 3, function (k) {
    var i = keys.indexOf(k), grab = CC.grab && CC.grab.list === list && CC.grab.key === k;
    var c = chip((list === "hide" ? "" : (i + 1) + ".  ") + ccName(k), "", false, function () {
      if (list === "hide") { ccHide(type, k, false); toast("Showing " + ccName(k) + " again"); ccRender("cu:hide:" + (keys[i + 1] || keys[i - 1] || "")); return; }
      CC.grab = grab ? null : { list: list, key: k }; ccRender(c._key);
    }, "act cu-item" + (grab ? " grab" : ""));
    c._key = "cu:" + list + ":" + k; c._list = list; c._k = k; return c;
  });
}
var _stKeyCu = ST.key;
ST.key = function (k) {
  if (ST.zone === "pane" && stCur() === "cur") {
    var L = ST.ln.lines, it = L[ST.ln.li] && L[ST.ln.li].items[ST.ln.ci];
    if (CC.grab) {
      var g = CC.grab, type = CC.type, t = ccT(type), l = g.list === "btn" ? ccBtns(type) : t[g.list], i = l.indexOf(g.key);
      if (k === "left" || k === "right") { if (i >= 0 && ccMove(type, g.list, i, i + (k === "left" ? -1 : 1))) ccRender("cu:" + g.list + ":" + g.key); return; }
      if (k === "down") { var nm = ccName(g.key); CC.grab = null; if (g.list === "pin") ccPin(type, g.key, false); else ccBtn(type, g.key, false); toast("Removed " + nm); ccRender("cu:type"); return; }
      CC.grab = null; ccRender("cu:" + g.list + ":" + g.key); return;   // OK, BACK, UP: drop it
    }
    if (k === "up" || k === "down") {
      var before = ST.ln.li, r = false;
      for (var n = 0; n < 12; n++) { r = lnKey(ST.ln, k); if (!r) break; if (!L[ST.ln.li].hidden) break; }
      if (!r && L[ST.ln.li] && L[ST.ln.li].hidden) { ST.ln.li = before; lnFocus(ST.ln); }
      return;
    }
  }
  return _stKeyCu.apply(this, arguments);
};
var _renderSettingsCc = renderSettings;
renderSettings = function (keepKey) {
  if (stCur() === "cur") {
    var sh = stShell(); sh.av.src = avatarSrc(PF.av); sh.nm.textContent = PF.name;
    var pin = sh.pin; pin.textContent = ""; pin.style.transform = "";
    var ln = ST.ln = LN(pin, 360); try { var pv = document.querySelector("#settings-inner .sb-pv"); if (pv) pv.style.display = "none"; } catch (e) {}
    stCuration(pin, ln);
    if (keepKey && keepKey !== "\u0000" && lnFind(ln, keepKey)) {} else if (!keepKey) { ln.li = 0; ln.ci = 0; }
    stNavMark(); if (ST.zone === "pane") lnFocus(ln); return;
  }
  return _renderSettingsCc.apply(this, arguments);
};
var _closeSettingsCc = closeSettings;
closeSettings = function () {
  var cd = ST.cuDirty && !ST.dirty; ST.cuDirty = false; CC.grab = null; CC.sel = null;
  var r = _closeSettingsCc.apply(this, arguments);
  if (cd) { try { buildView(V.view === "search" ? PD.st.view : V.view); if (V.view === "search") showSearch(); V.zone = "nav"; V.navIdx = TAB_VIEWS.indexOf("settings"); applyFocus(); } catch (e) {} }
  return r;
};
