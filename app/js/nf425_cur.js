/* NickFlix 4.25 - seasonal curated categories + curated-category search.
   1. Christmas curated categories: "Christmas Movies" (Movies) and "Christmas Shows & Specials" (Shows), marked
      seasonal: true. Titles come from the provider's holiday categories (CHRISTMAS / NOEL / WEIHNACHTEN / KERST ...),
      from holiday words in the title (christmas, xmas, santa, grinch, nutcracker, jingle, mistletoe, pere noel ...) and
      from a list of well-known holiday titles (Die Hard, Love Actually, The Holiday, The Santa Clauses ...).
      Future seasonal sets (Halloween, Summer ...) only need another entry in CUR_SEASONAL with the same flag.
   2. Settings > Curation > "Seasonal categories" (localStorage nf_seasonal, default On). Off hides every seasonal
      category from the Movies / Shows rows and from category search right away, no restart.
   3. Search gets a row of filter chips (All / Movies / Shows / Channels / Categories). "Categories" lists the curated
      categories (seasonal ones, genre / source rows, the ~300 themes) as tiles with type + title count; with an empty
      box it lists them all. Under "All", categories whose name matches the query show above the title results.
      OK on a category opens its titles as a page on Movies / Shows; BACK returns to the search. */
"use strict";
var CUR = { mode: "all", back: null, pool: {}, items: {}, cnt: {} };
var CUR_MODES = [["all", "All"], ["movies", "Movies"], ["series", "Shows"], ["live", "Channels"], ["cats", "Categories"]];
var CUR_TN = { movies: "Movies", series: "Shows" };
var CUR_COLS = ["#2a4f8a", "#7a1a2a", "#1f6f5c", "#6a3d9a", "#8a5a1a", "#2d6a2d", "#8a2a62", "#3a5a7a"];

/* ======================= 1. seasonal categories ======================= */
var CUR_XMAS_CAT = /CHRISTMAS|\bXMAS\b|\bNO[EË]L\b|WEIHNACHT|\bKERST|\bNATALE\b|\bNAVIDAD\b/i;
var CUR_XMAS_KW = /christmas|\bx-?mas\b|\bgrinch|nutcracker|\bjingle\b|mistletoe|scrooge|rudolph|\bfrosty\b|krampus|nativity|weihnacht|\bkerst|no[eë]l\b|holiday special/i;
var CUR_XMAS_SANTA = /\bsanta(?:'s|’s)?\s+(?:claus|clause|clauses|paws|buddies|baby|con\b|helper|elves|workshop)|\bsecret santa|dear santa|call me santa|santa baby|\bsanta claus/i;
var CUR_XMAS_HOL = /^(the holiday|holiday inn)$|\bholiday (inn|magic|engagement|romance|hearts|rush|mix|special)\b|\bfor the holidays\b|\bhappy holidays\b|\bholidate\b/i;
var CUR_XMAS_NOT = /\bhallow|santa (clarita|evita|monica|barbara|cruz|fe|ana|carla)\b|santana|\belf (bride|princess|yourself)|santino|welcome to japan/i;
var CUR_XMAS_M = /^(die hard|die hard 2.*|home alone|home alone 2.*|home alone 3|elf|love actually|the holiday|four christmases|deck the halls|fred claus|bad santa|bad santa 2|krampus|arthur christmas|klaus|the polar express|polar express|national lampoon'?s christmas vacation|christmas vacation|a christmas story|a christmas story christmas|the santa clause|the santa clause 2.*|the santa clause 3.*|the grinch|how the grinch stole christmas|the nightmare before christmas|miracle on 34th street|it'?s a wonderful life|jingle all the way|the family stone|happiest season|last christmas|the christmas chronicles.*|a christmas carol|the muppet christmas carol|scrooged|white christmas|holiday inn|trading places|gremlins|the man who invented christmas|violent night|red one|the best man holiday|office christmas party|surviving christmas|christmas with the kranks|the night before|noelle|the princess switch.*|holidate|love hard|a boy called christmas|fatman|8-bit christmas|single all the way|falling for christmas|the christmas setup|operation christmas drop|while you were sleeping)$/i;
var CUR_XMAS_S = /^(the santa clauses|dash (and|&) lily)$/i;
function curNorm(n) {
  var s = String(n || "").toLowerCase().replace(/[_.]+/g, " ").replace(/\s*[\(\[]\d{4}[\)\]]\s*/g, " ")
    .replace(/\s+(nf|amz|vp|ds|ap|mx|multi|eng|sub|msub|fr|dub|4k|uhd|hd)\s*$/i, "").replace(/[\s\)\-]+$/, "").replace(/\s+/g, " ").trim();
  return s;
}
var CUR_SEASONAL = [
  { id: "xm_movies", type: "movies", title: "\ud83c\udf84 Christmas Movies", short: "Christmas Movies", seasonal: true, season: "christmas",
    cat: CUR_XMAS_CAT, kw: CUR_XMAS_KW, col: "#8a1c2b", tags: "christmas xmas holiday holidays noel festive santa winter december" },
  { id: "xm_shows", type: "series", title: "\ud83c\udf84 Christmas Shows & Specials", short: "Christmas Shows & Specials", seasonal: true, season: "christmas",
    cat: CUR_XMAS_CAT, kw: CUR_XMAS_KW, col: "#1d6b3a", tags: "christmas xmas holiday holidays noel festive santa winter december specials" }
];
function seasonalOn() { var v = null; try { v = localStorage.getItem("nf_seasonal"); } catch (e) {} return v !== "0"; }
function seasonalSet(on) { try { localStorage.setItem("nf_seasonal", on ? "1" : "0"); } catch (e) {} }
function curSeasonalFor(type) { return CUR_SEASONAL.filter(function (c) { return c.type === type && seasonalOn(); }); }

function curXmasScore(c, it, fromCat) {
  var n = curNorm(it.n);
  if (CUR_XMAS_NOT.test(n)) return 0;
  var allow = c.type === "movies" ? CUR_XMAS_M : CUR_XMAS_S;
  var s = 0;
  if (allow.test(n)) s += 5;
  if (c.kw.test(n)) s += 4;
  else if (CUR_XMAS_SANTA.test(n)) s += 4;
  else if (CUR_XMAS_HOL.test(n)) s += 3;
  if (fromCat && !s) s = 2.5;   // provider holiday category: the title belongs even without a holiday word
  else if (fromCat) s += 2;
  return s;
}
/* every visible category of the type, loaded 3 at a time (loadCat caches), holiday categories first */
function curLoadAll(type) {
  var k = type + "|" + (PF ? PF.id : "") + "|" + (adultOk() ? 1 : 0);
  if (CUR.pool[k]) return CUR.pool[k];
  var list = cats[type].filter(catVisibleV), hol = list.filter(function (c) { return CUR_XMAS_CAT.test(c.up); });
  var order = hol.concat(list.filter(function (c) { return hol.indexOf(c) < 0; })), i = 0, running = 0, out = [];
  var p = new Promise(function (resolve) {
    function next() {
      if (i >= order.length && running === 0) return resolve(out);
      while (running < 3 && i < order.length) (function (c) {
        running++;
        settle(loadCat(c)).then(function (l) { out.push({ c: c, l: l || [] }); running--; next(); });
      })(order[i++]);
    }
    next();
  });
  CUR.pool[k] = p;
  return p;
}
function curSeasonalItems(c) {
  var key = "s|" + c.type + ":" + c.id + ":" + (PF ? PF.id : "");
  if (CUR.items[key]) return CUR.items[key];
  var p = curLoadAll(c.type).then(function (groups) {
    var by = {}, arr = [];
    groups.forEach(function (g) {
      var fromCat = c.cat.test(g.c.up);
      g.l.forEach(function (it) {
        if (!itemOK(it) || (typeof qJunk === "function" && qJunk(it)) || (typeof rtDisliked === "function" && rtDisliked(it))) return;
        if (typeof cuMusicArt === "function" && cuMusicArt(it)) return;
        var s = curXmasScore(c, it, fromCat); if (s < 2.5) return;
        var r = parseFloat(it.r) || 0; if (r > 10) r /= 10;
        var trusted = typeof qTrusted !== "function" || qTrusted(it);
        var well = (c.type === "movies" ? CUR_XMAS_M : CUR_XMAS_S).test(curNorm(it.n));
        // well-known holiday titles lead; inflated provider ratings (> 9.3 on a holiday title) don't count
        var sc = (well ? 8 : 0) + s * 2 + (it.ic ? 1.5 : -3) + (trusted && r <= 9.3 ? Math.max(0, r - 4) * 0.9 : 0.8);
        var kk = curNorm(it.n).replace(/[^a-z0-9]+/g, "") || normTitle(it), o = by[kk];
        if (o) { if ((it.ic && !o.it.ic) || (sc > o.sc && !!it.ic === !!o.it.ic)) { o.it = it; o.sc = sc; } return; }
        o = by[kk] = { it: it, sc: sc }; arr.push(o);
      });
    });
    arr.sort(function (a, b) { return b.sc - a.sc; });
    return arr.map(function (o) { return o.it; });
  });
  CUR.items[key] = p;
  return p;
}
function curSeasonalRow(c) {
  return { title: c.title, tag: "Seasonal", seasonal: true, cur425: c.id, count: true, noFloor: true, load: function () { return curSeasonalItems(c).then(function (l) { return l.slice(0, 40); }); } };
}
/* the existing daily theme "Christmas & holiday cheer" (themes.js) is seasonal too: it follows the same toggle */
try { if (TH_BY.christmas) { TH_BY.christmas.seasonal = true; TH_BY.christmas.season = "christmas"; } } catch (e) {}
function curSeasonalThemeOff(r) { var t = r && r.theme && TH_BY[r.theme]; return !!(t && t.seasonal && !seasonalOn()); }
var _curatedRows425b = curatedRows;
curatedRows = function (type) {
  var rows = _curatedRows425b(type);
  try { if (!seasonalOn()) rows = rows.filter(function (r) { return !curSeasonalThemeOff(r); }); } catch (e) {}
  return rows;
};
var _allRows425 = allRows;
allRows = function (type) {
  var rows = _allRows425.apply(this, arguments);
  try { if (!seasonalOn()) rows = rows.filter(function (r) { return !curSeasonalThemeOff(r); }); } catch (e) {}
  return rows;
};
/* seasonal rows right after the personal rows (Continue Watching / Recently Watched / My List) and the collections tiles */
var _curatedRows425 = curatedRows;
curatedRows = function (type) {
  var rows = _curatedRows425(type);
  try {
    if (type !== "movies" && type !== "series") return rows;
    var add = curSeasonalFor(type).map(curSeasonalRow); if (!add.length) return rows;
    var i = 0; while (i < rows.length && rows[i].local) i++;
    return rows.slice(0, i).concat(add, rows.slice(i));
  } catch (e) { return rows; }
};

/* ======================= category catalogue (search) ======================= */
function curPlain(s) { return String(s || "").replace(/^[^\w&(]+\s*/, "").trim(); }
/* entry: { id, type, kind: "seasonal"|"theme"|"row", title, short } */
function curEntries(types) {
  var out = [];
  types = types || ["movies", "series"];
  types.forEach(function (type) {
    CUR_SEASONAL.forEach(function (c) { if (c.type === type && seasonalOn()) out.push({ id: "s:" + c.id, type: type, kind: "seasonal", title: c.title, short: c.short, col: c.col, tags: c.tags, s: c }); });
  });
  types.forEach(function (type) {
    var rows = [];
    try { rows = _curatedRows421(type); } catch (e) { rows = []; }
    var seen = {};
    rows.forEach(function (r) {
      if (r.local || r.theme || r.hero || r.daily || r.prestige || r.coll || r.seasonal) return;
      var t = curPlain(r.title); if (/^(Because You Watched|Because you loved|More with|Top Picks|Popular on)/i.test(t)) return;
      if (t === "Big Series in 4K") t = "Blockbusters & 4K";
      var known = typeof CC_CATS !== "undefined" && CC_CATS.some(function (x) { return x[0] === t; });
      if (!known || seen[t]) return; seen[t] = 1;
      out.push({ id: "c:" + t, type: type, kind: "row", title: t, short: t, row: r, tags: "" });
    });
  });
  types.forEach(function (type) {
    var rank = []; try { rank = thRank(type); } catch (e) { rank = []; }
    var rest = THEMES.filter(function (t) { return rank.indexOf(t) < 0; });
    rank.concat(rest).forEach(function (t) { if (t && thTypeOK(t, type) && (!t.seasonal || seasonalOn())) out.push({ id: "t:" + t.id, type: type, kind: t.seasonal ? "seasonal" : "theme", title: t.title, short: curPlain(t.title), th: t, col: "#1d6b3a", tags: (t.g || []).join(" ") }); });
  });
  return out;
}
function curFind(id, type) { var l = curEntries([type]), i; for (i = 0; i < l.length; i++) if (l[i].id === id) return l[i]; return null; }
function curEntryItems(e) {
  var k = e.type + "|" + e.id;
  if (CUR.items[k]) return CUR.items[k];
  var p;
  if (e.kind === "seasonal" && e.s) p = curSeasonalItems(e.s);
  else if (e.th) p = settle(Promise.resolve().then(function () { return thItems(e.th, e.type); }));
  else p = settle(Promise.resolve().then(function () { return e.row.load(); })).then(function (l) {
    var seen = {}, out = []; (l || []).forEach(function (it) { if (!itemOK(it)) return; var kk = normTitle(it); if (seen[kk]) return; seen[kk] = 1; out.push(it); }); return out; });
  CUR.items[k] = p;
  return p;
}
var CUR_SYN = { xmas: "christmas", noel: "christmas", holiday: "christmas", holidays: "christmas", festive: "christmas", nineties: "90s", eighties: "80s", seventies: "70s",
  scifi: "sci fi", sf: "sci fi", kids: "kids family", documentaries: "documentary", docs: "documentary", british: "britain british", funny: "comedy", scary: "horror" };
function curScore(e, q) {
  var qn = snorm(q); if (!qn) return 1;
  var nm = snorm(e.short), name = nm + " " + snorm(e.tags || "");
  var best = sScore(qn, qn.split(" ").filter(Boolean), nm, nm.split(" "), [], null);
  var words = qn.split(" ").filter(Boolean), nw = name.split(" ");
  words.forEach(function (w) {
    var syn = CUR_SYN[w]; if (!syn) return;
    syn.split(" ").forEach(function (s) { if (s.length >= 2 && nw.indexOf(s) >= 0) best = Math.max(best, 700); });
  });
  if (!best && words.length && words.every(function (w) { return w.length >= 2 && nw.some(function (x) { return x.indexOf(w) === 0; }); })) best = 650;
  if (!best && qn.length >= 3 && name.indexOf(qn) >= 0) best = 600;
  return best;
}
function curSearchCats(q, types) {
  var l = curEntries(types);
  if (!snorm(q)) return l;
  var sc = [];
  l.forEach(function (e, i) { var s = curScore(e, q); if (s > 0) sc.push({ e: e, s: s + (e.kind === "seasonal" ? 50 : e.kind === "row" ? 10 : 0), i: i }); });
  sc.sort(function (a, b) { return b.s - a.s || a.i - b.i; });
  return sc.map(function (x) { return x.e; });
}

/* ======================= 3. search: chips + category tiles ======================= */
function curTile(e, i) {
  var k = e.type + "|" + e.id, n = CUR.cnt[k];
  return { t: "tile", id: "cur425:" + e.type + ":" + e.id, n: e.title, col: e.kind === "seasonal" ? e.col : CUR_COLS[i % CUR_COLS.length],
    sub: (e.kind === "seasonal" ? "Seasonal \u00b7 " : "") + CUR_TN[e.type] + " \u00b7 " + (n == null ? "curated category" : n + (n === 1 ? " title" : " titles")), _e: e };
}
function curTilesLine(box, title, entries) {
  var l = ce("div", "sline scats"); l.appendChild(ce("div", "rtitle", title));
  var tr = ce("div", "track"); l.appendChild(tr);
  var tiles = entries.map(curTile);
  var els = tiles.map(function (t, i) { var c = tileCard(t); c.classList.add("card"); c.style.left = (i * 356) + "px"; tr.appendChild(c); return c; });
  box.appendChild(l);
  var line = { el: l, track: tr, items: tiles, els: els, col: 0, off: 0, info: { vis: 4, pitch: 356 }, cats: true };
  S.res.push(line);
  var q = entries.slice(0, 60), busy = 0;
  function paint(e) { var j = entries.indexOf(e), s = els[j] && els[j].querySelector(".tile-s"); if (s) s.textContent = curTile(e, j).sub; }
  function pump() {
    while (busy < 2 && q.length) (function (e) {
      if (CUR.cnt[e.type + "|" + e.id] != null) { paint(e); return; }
      busy++;
      curEntryItems(e).then(function (items) { CUR.cnt[e.type + "|" + e.id] = (items || []).filter(itemOK).length; }, function () {}).then(function () { busy--; paint(e); pump(); });
    })(q.shift());
  }
  setTimeout(pump, 50);
  return line;
}
function curChipLine(box) {
  var l = ce("div", "sline schips scur"); l.appendChild(ce("div", "rtitle", "Search in"));
  var tr = ce("div", "track chiptrack"); l.appendChild(tr);
  var els = CUR_MODES.map(function (m) { var c = ce("div", "schip" + (CUR.mode === m[0] ? " on" : ""), m[1]); c.setAttribute("data-mode", m[0]); tr.appendChild(c); return c; });
  box.insertBefore(l, box.firstChild);
  var ids = CUR_MODES.map(function (m) { return m[0]; });
  S.res.unshift({ el: l, track: tr, items: CUR_MODES, els: els, col: Math.max(0, ids.indexOf(CUR.mode)), off: 0, info: { vis: 99, pitch: 0 }, chips: function (m) {
    CUR.mode = m[0]; runSearch(); S.pane = "res"; S.rl = 0; if (S.res[0]) S.res[0].col = Math.max(0, ids.indexOf(CUR.mode)); searchFocus();
  } });
}
var _runSearch425 = runSearch;
runSearch = function () {
  _runSearch425();
  try {
    var box = $("search-results"), q = snorm(S.q), mode = CUR.mode;
    if (mode === "cats") {
      box.textContent = ""; S.res = [];
      var l = curSearchCats(q.length ? S.q : "", ["movies", "series"]).slice(0, 120);
      if (l.length && !q) {
        ["movies", "series"].forEach(function (t) {
          var g = l.filter(function (e) { return e.type === t && e.kind === "seasonal"; }).concat(l.filter(function (e) { return e.type === t && e.kind !== "seasonal"; }));
          if (g.length) curTilesLine(box, "Curated categories \u00b7 " + CUR_TN[t] + "  \u00b7  " + g.length, g);
        });
      } else if (l.length) curTilesLine(box, "Curated categories  \u00b7  " + l.length, l);
      else box.appendChild(ce("div", "search-status", "No curated category matches \u201c" + S.q + "\u201d"));
    } else {
      if (mode !== "all") {
        var keep = [];
        S.res.forEach(function (r) {
          var t = r.items && r.items[0] && r.items[0].t;
          if (r.chips || t === mode) keep.push(r); else if (r.el.parentNode) r.el.parentNode.removeChild(r.el);
        });
        S.res = keep;
      }
      if (mode === "all" && q.length >= 2) {
        var m = curSearchCats(S.q).filter(function (e) { return curScore(e, S.q) >= 600; }).slice(0, 12);
        if (m.length) { var line = curTilesLine(box, "Curated categories  \u00b7  " + m.length, m); box.insertBefore(line.el, box.firstChild); S.res.pop(); S.res.unshift(line); }
      }
      if (mode !== "all" && !S.res.length && q.length >= 2 && !box.querySelector(".search-status")) box.appendChild(ce("div", "search-status", "No " + (mode === "live" ? "channels" : CUR_TN[mode].toLowerCase()) + " match \u201c" + S.q + "\u201d"));
    }
    curChipLine(box);
    if (S.pane === "res" && S.rl >= S.res.length) S.rl = 0;
  } catch (e) { try { console.log("cur search", e && e.stack || e); } catch (x) {} }
};

/* ======================= opening a category ======================= */
function curPageId() { return V.vpage && V.vpage.id && String(V.vpage.id).indexOf("cur425:") === 0 ? String(V.vpage.id).slice(7) : null; }
function curOpen(type, id, fromSearch) {
  var e = curFind(id, type); if (!e) return;
  CUR.back = fromSearch ? { q: S.q, mode: CUR.mode, rl: S.rl, col: S.res[S.rl] ? S.res[S.rl].col : 0 } : null;
  V.vstack = [];
  V.navIdx = Math.max(0, TAB_VIEWS.indexOf(type));
  V.vpage = { view: type, id: "cur425:" + id };
  buildView(type); V.zone = "rows"; V.r = 0; applyFocus();
}
function curBackToSearch() {
  var b = CUR.back; CUR.back = null; V.vpage = null;
  V.navIdx = Math.max(0, TAB_VIEWS.indexOf("search")); showSearch();
  if (b) { S.q = b.q; CUR.mode = b.mode; renderQ(); runSearch(); S.rl = Math.min(b.rl || 0, Math.max(0, S.res.length - 1)); if (S.res[S.rl]) S.res[S.rl].col = b.col || 0; }
  V.zone = "search"; S.pane = S.res.length ? "res" : "kbd"; searchFocus();
}
function curPageSpecs(type, pid) {
  var e = curFind(pid, type); if (!e) return [];
  var all = function () { return curEntryItems(e).then(function (l) { return (l || []).filter(itemOK); }); };
  var rows = [], per = 12, maxRows = e.kind === "seasonal" ? 10 : 3;
  rows.push({ title: e.title, count: true, noFloor: e.kind === "seasonal", cur425: e.id, load: function () { return all().then(function (l) { return l.length > per && maxRows > 1 ? l.slice(0, per) : l; }); } });
  for (var i = 1; i < maxRows; i++) (function (i) {
    rows.push({ title: "", noFloor: e.kind === "seasonal", cur425: e.id, load: function () { return all().then(function (l) { return l.length > per ? l.slice(i * per, i === maxRows - 1 ? undefined : (i + 1) * per) : []; }); } });
  })(i);
  return rows;
}
var _specsFor425 = specsFor;
specsFor = function (view) {
  var pid = curPageId();
  if (pid && V.vpage.view !== view) { V.vpage = null; CUR.back = null; pid = null; }
  if (pid && (view === "movies" || view === "series")) { var p = pid.split(":"); return curPageSpecs(view, p.join(":")); }
  return _specsFor425(view);
};
var _layoutRows425 = layoutRows;
layoutRows = function () {
  var r = _layoutRows425.apply(this, arguments);
  try { if (curPageId() && V.vpage.view === V.view) { var y = 120; V.rows.forEach(function (row) { row.top = y; y += row.K.rowH; }); } } catch (e) {}
  return r;
};
var _buildView425 = buildView;
buildView = function (view) {
  var r = _buildView425.apply(this, arguments);
  try { var old = document.querySelector("#view > .cur-head"); if (old) old.parentNode.removeChild(old); } catch (e0) {}
  try {
    var pid = curPageId();
    if (pid && V.vpage.view === view) {
      var e = curFind(pid, view), rowsEl = $("rows");
      V.heroOn = false; V.modeOn = false; $("hero").classList.add("hidden"); $("modebar").classList.add("hidden");
      rowsEl.style.paddingTop = "236px";
      var hd = ce("div", "phead cur-head");
      hd.appendChild(ce("span", "ph-crumb", (CUR.back ? "Search" : CUR_TN[view]) + "  \u203a  "));
      hd.appendChild(ce("span", "ph-title", e ? e.title : "Category"));
      hd.appendChild(ce("span", "ph-hint", "Curated category \u00b7 " + CUR_TN[view] + " \u00b7 BACK returns to " + (CUR.back ? "Search" : CUR_TN[view])));
      $("view").appendChild(hd);   // outside #scroller, so row scrolling never moves it
      var y = 120; V.rows.forEach(function (row) { row.top = y; y += row.K.rowH; });
    }
  } catch (er) {}
  return r;
};
var _activate425 = activate;
activate = function (item, list, idx) {
  if (item && item.t === "tile" && String(item.id).indexOf("cur425:") === 0) {
    var p = String(item.id).split(":"); curOpen(p[1], p.slice(2).join(":"), V.view === "search"); return;
  }
  return _activate425.apply(this, arguments);
};
/* BACK on a category page opened from Search goes back to that search (same hook the collection pages use) */
var _closeVodPage425 = closeVodPage;
closeVodPage = function () {
  if (CUR.back && curPageId()) { curBackToSearch(); return; }
  return _closeVodPage425.apply(this, arguments);
};

/* ======================= 2. Settings > Curation: Seasonal categories ======================= */
var _stCuration425 = typeof stCuration === "function" ? stCuration : null;
if (_stCuration425) stCuration = function (inner, ln) {
  _stCuration425(inner, ln);
  try {
    var kids = inner.children, ai = null, i;
    for (i = 0; i < kids.length; i++) if (/^AI spotlight$/.test(kids[i].textContent)) { ai = kids[i]; break; }
    var sec = ce("div", "s-sec", "Seasonal"), holder = ce("div", "cur-holder");
    if (ai) { inner.insertBefore(sec, ai); inner.insertBefore(holder, ai); } else { inner.appendChild(sec); inner.appendChild(holder); }
    var before = ln.lines.length;
    stRow(holder, ln, { key: "cu:seasonal", ic: "\ud83c\udf84", t: "Seasonal categories", d: "Show seasonal curated rows such as Christmas Movies and Christmas Shows & Specials on Movies and Shows, and in Search \u203a Categories.",
      get: seasonalOn, set: function (v) { seasonalSet(v); ST.dirty = true; } });
    if (ai) {   // keep navigation order = visual order: the new line goes just before the "AI spotlight" line
      var newL = ln.lines.splice(before, ln.lines.length - before), at = -1;
      for (var j = 0; j < ln.lines.length; j++) if (ln.lines[j].el.compareDocumentPosition(sec) & Node.DOCUMENT_POSITION_PRECEDING) { at = j; break; }
      if (at < 0) at = ln.lines.length;
      ln.lines = ln.lines.slice(0, at).concat(newL, ln.lines.slice(at));
    }
  } catch (e) {}
};
