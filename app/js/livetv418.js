/* NickFlix 4.18 - Live TV guide. One simple screen instead of the 4.17 hub of rows + tiles + dock:
     left   categories (My Channels / Recently Watched first when they have anything, then Events, Sports, News ...)
     middle channels of the highlighted category: logo, name, what's on now, progress bar (a section header per sub-group)
     right  big preview of the highlighted channel: logo, LIVE, NOW title + time + progress + minutes left, UP NEXT, LATER
   Keys everywhere: UP/DOWN move, LEFT/RIGHT switch list, OK watch (or open the category), BACK goes up one level
   (channels -> categories -> top bar). One focus colour (yellow). In the player: OK/INFO = one info banner, CH LIST or LEFT =
   channel list with the same row look, UP/DOWN zap, BACK exit. Guide data comes from the existing EPG queue (no stream connections). */
"use strict";
var LG = { el: null, groups: [], gi: 0, col: "g", rows: [], chs: [], ci: 0, top: 0, gtop: 0, seq: 0, epT: null, rowEpT: null, loading: false, more: 0, cache: {}, gid: "" };
var LG_ROWS = 8, LG_GROWS = 10, LG_MAXCATS = 10, LG_PERCAT = 60;
(function () { try { LG.noop = 1; } catch (e) {} })();

/* ---------- pure helpers (tested) ---------- */
function lgOrderGroups(tiles) {   // 4.20.1: (Upcoming is put first by events420.js) Hockey, News, Sports, then everything else in the old order
  var top = [], first = [], mid = [], last = [], TOP = ["hockey", "news", "sports"];
  tiles.forEach(function (t) { if (TOP.indexOf(t.id) >= 0) top.push(t); else if (t.id === "fav" || t.id === "recent") first.push(t); else if (t.id === "all") last.push(t); else mid.push(t); });
  top.sort(function (a, b) { return TOP.indexOf(a.id) - TOP.indexOf(b.id); });
  first.sort(function (a, b) { return (a.id === "recent" ? 0 : 1) - (b.id === "recent" ? 0 : 1); });
  return top.concat(first, mid, last);
}
function lgWindow(n, focus, vis, top) {   // keep `focus` inside [top, top+vis)
  if (n <= vis) return 0;
  if (focus < top) top = focus; else if (focus >= top + vis) top = focus - vis + 1;
  return Math.max(0, Math.min(top, n - vis));
}
function lgNextFocus(rows, i, d) {   // skip header / more-less rows when moving; returns -1 if none
  for (var j = i + d; j >= 0 && j < rows.length; j += d) if (!rows[j].hdr) return j;
  return -1;
}
function lgFirstChan(rows) { return lgNextFocus(rows, -1, 1); }

/* ---------- element ---------- */
function lgEl() {
  if (LG.el) return LG.el;
  var d = ce("div", "hidden"); d.id = "lg";
  d.innerHTML = '<div class="lg-g"></div><div class="lg-c"></div><div class="lg-p"></div><div class="lg-hint"></div>';
  ($("app") || document.body).appendChild(d); LG.el = d; return d;
}
function lgQ(c) { return lgEl().getElementsByClassName(c)[0]; }
function lgShown() { return !!(LG.el && !LG.el.classList.contains("hidden")); }
function lgActive() { return V.view === "live" && !V.page && V.zone === "lg" && !P.open && !D.open && !OV.top() && lgShown(); }

/* ---------- groups ---------- */
function lgBuildGroups() {
  var evN = EV.list ? EV.list.length : 0;
  var g = lgOrderGroups(hubTiles(evN)).filter(function (t) { return t.id !== "adult" || adultOk(); });
  LG.groups = g.map(function (t) { return { id: t.id, n: t.n, sub: String(t.sub || "").replace(" coming up", "").replace(" you picked", "").replace(" groups", " lists").replace(" group", " list") }; });
  if (!EV.list && !LG.evWait) { LG.evWait = 1; eventsP().then(function (l) { LG.evWait = 0; if (lgShown() && l.length && !LG.groups.some(function (x) { return x.id === "events"; })) { var cur = LG.groups[LG.gi] && LG.groups[LG.gi].id; lgBuildGroups(); if (!LG.moved && LG.seq === LG.sel0) { LG.gi = 0; lgSelectGroup(0); return; } LG.groups.some(function (x, i) { if (x.id === cur) { LG.gi = i; return true; } }); lgDrawGroups(); } }, function () { LG.evWait = 0; }); }
  if (LG.gi >= LG.groups.length) LG.gi = 0;
}
function lgDrawGroups() {
  var box = lgQ("lg-g"); box.textContent = "";
  box.appendChild(ce("div", "lg-h", "Live TV"));
  if (!LG.groups.length) { box.appendChild(ce("div", "lg-empty", CH.all ? "Nothing to show" : "Loading channels\u2026")); return; }
  LG.gtop = lgWindow(LG.groups.length, LG.gi, LG_GROWS, LG.gtop);
  LG.gEls = {};
  for (var i = LG.gtop; i < Math.min(LG.groups.length, LG.gtop + LG_GROWS); i++) {
    var g = LG.groups[i], r = ce("div", "lg-grow" + (i === LG.gi ? " sel" : "") + (i === LG.gi && LG.col === "g" && V.zone === "lg" ? " f" : ""));
    r.appendChild(ce("span", "lg-gn", g.n)); r.appendChild(ce("span", "lg-gs", g.sub || ""));
    box.appendChild(r);
    LG.gEls[i] = r;
  }
  LG.gDomTop = LG.gtop; LG.gDomCol = LG.col; LG.gDomZone = V.zone;
  if (LG.gtop > 0) box.appendChild(ce("div", "lg-more up", "\u25B2"));
  if (LG.gtop + LG_GROWS < LG.groups.length) box.appendChild(ce("div", "lg-more dn", "\u25BC"));
}

/* ---------- channel rows of a group ---------- */
function lgSettle(p) { return p.then(function (v) { return v; }, function () { return []; }); }
function lgLoadGroup(g, more) {
  var id = g.id;
  if (id === "fav") return Promise.resolve(PD.list.filter(function (h) { return h.it.t === "live" && itemOK(h.it); }).map(function (h) { return JSON.parse(JSON.stringify(h.it)); }).map(function (it) { return { it: it }; }));
  if (id === "recent") {
    var seen = {}, out = [];
    PD.hist.forEach(function (h) { if (h.it.t === "live" && !seen[h.it.id] && itemOK(h.it) && out.length < 40) { seen[h.it.id] = 1; out.push({ it: JSON.parse(JSON.stringify(h.it)) }); } });
    return Promise.resolve(out);
  }
  var pg = V.page; var specs;
  try { V.page = { id: id }; specs = pageSpecs({ id: id }); } catch (e) { specs = []; } finally { V.page = pg; }
  if (id === "extra") specs = specs.slice(0, 1);
  var part = specs.slice(more || 0, (more || 0) + LG_MAXCATS), from = more || 0;
  return Promise.all(part.map(function (sp) { return lgSettle(Promise.resolve().then(function () { return sp.load(); })); })).then(function (ls) {
    var rows = [], seen = {};
    ls.forEach(function (items, i) {
      var sp = part[i], ok = [];
      (items || []).forEach(function (it) {
        if (!it) return;
        if (it.t === "live") { if (!itemOK(it) || seen[it.id]) return; seen[it.id] = 1; ok.push({ it: it }); }
        else if (it.t === "event" || it.t === "game") ok.push({ it: it, ev: true });
      });
      ok = ok.slice(0, LG_PERCAT);
      if (!ok.length) return;
      if (specs.length > 1) rows.push({ hdr: true, title: sp.title || "" });
      ok.forEach(function (r) { rows.push(r); });
    });
    if (from + LG_MAXCATS < specs.length) rows.push({ more: true, from: from + LG_MAXCATS, left: specs.length - from - LG_MAXCATS });
    return rows;
  });
}
function lgSelectGroup(i, keepFocus) {
  LG.gi = i; var g = LG.groups[i]; if (!g) return;
  var my = ++LG.seq; LG.gid = g.id; LG.loading = true; LG.rows = []; LG.chs = []; LG.ci = 0; LG.top = 0; LG.more = 0;
  lgDrawGroups(); lgDrawChans();
  var show = function (rows) {
    if (my !== LG.seq) return;
    LG.loading = false; LG.rows = rows; lgAfterRows(); lgDrawChans(); lgPreview();
  };
  var go = function () { lgLoadGroup(g).then(show, function () { show([]); }); };
  if (g.id === "fav" || g.id === "recent" || g.id === "events" || CH.all) go(); else ensureIndex().then(go, go);
}
function lgAfterRows() {
  LG.chs = LG.rows.filter(function (r) { return r.it && !r.ev; }).map(function (r) { return r.it; });
  var f = lgFirstChan(LG.rows); LG.ci = f < 0 ? (LG.rows.length ? 0 : 0) : f;
}
function lgRowEl(r, focused, cur) {
  if (r.hdr) { var h = ce("div", "lg-sec"); h.appendChild(ce("span", "", r.title)); if (r.tag) h.appendChild(ce("span", "lg-tag", r.tag)); return h; }
  if (r.more) return ce("div", "lg-row more" + (focused ? " f" : ""), "Show " + r.left + " more categor" + (r.left === 1 ? "y" : "ies") + " \u2026");
  var it = r.it, row = ce("div", "lg-row" + (focused ? " f" : "") + (cur ? " cur" : ""));
  row.appendChild(lvLogo(it, "lg-logo"));
  var m = ce("div", "lg-m"); m.appendChild(ce("div", "lg-name", it.n));
  if (r.ev) { m.appendChild(ce("div", "lg-now", fmtWhen(it.start) + (it.lg ? "  \u00b7  " + it.lg : ""))); }
  else {
    var v = lvCachedEpg(it.id), p = lvEpgParts(v);
    var nw = ce("div", "lg-now", p.cur ? p.cur.t : (v ? "No guide info" : "\u2026")); nw._id = it.id; m.appendChild(nw);
    var b = ce("div", "lv-bar"), f = ce("div"); f.style.width = (p.cur ? Math.max(2, p.pct) : 0) + "%"; b.appendChild(f); m.appendChild(b);
    if (p.cur) row.appendChild(ce("div", "lg-left", lvLeftTxt(p.left).replace(" left", "")));
  }
  row.insertBefore(m, row.children[1]);
  return row;
}
function lgDrawChans() {
  var box = lgQ("lg-c"); box.textContent = "";
  var g = LG.groups[LG.gi];
  var hd = ce("div", "lg-h", g ? g.n : ""); if (LG.chs.length) hd.appendChild(ce("span", "lg-cnt", LG.chs.length + (LG.chs.length === 1 ? " channel" : " channels"))); box.appendChild(hd);
  if (LG.loading) { box.appendChild(ce("div", "lg-empty", "Loading\u2026")); return; }
  if (!LG.rows.length) { box.appendChild(ce("div", "lg-empty", g && (g.id === "fav") ? "No saved channels yet" : g && g.id === "recent" ? "Nothing watched yet" : "No channels in this category")); return; }
  var n = LG.rows.length; LG.top = lgWindow(n, LG.ci, LG_ROWS, LG.top);
  var need = [];
  LG.rEls = {};
  for (var i = LG.top; i < Math.min(n, LG.top + LG_ROWS); i++) {
    var r = LG.rows[i], foc = i === LG.ci && V.zone === "lg" && LG.col === "c";
    var rowEl = lgRowEl(r, foc, false); if (i === LG.ci) rowEl.classList.add("sel"); box.appendChild(rowEl);
    LG.rEls[i] = rowEl;
    if (r.it && !r.ev && !lvCachedEpg(r.it.id)) need.push(r.it);
  }
  if (LG.top > 0) box.appendChild(ce("div", "lg-more up", "\u25B2"));
  if (LG.top + LG_ROWS < n) box.appendChild(ce("div", "lg-more dn", "\u25BC"));
  LG.rDomTop = LG.top; LG.rDomRows = LG.rows; LG.rDomCol = LG.col; LG.rDomZone = V.zone; LG.rDomGid = LG.gid;
  clearTimeout(LG.rowEpT);
  if (need.length) LG.rowEpT = setTimeout(function () {
    var my = LG.seq, left = need.length;
    need.forEach(function (it) { getEpg(it.id).then(function () { if (--left === 0 && my === LG.seq && lgShown()) lgDrawChans(); }); });
  }, 300);
}

/* ---------- preview ---------- */
function lgFocusRow() { return LG.rows[LG.ci] || null; }
function lgPreview() {
  var box = lgQ("lg-p"), r = lgFocusRow(); box.textContent = "";
  if (!r || r.hdr || r.more) { box.className = "lg-p empty"; box.appendChild(ce("div", "lgp-empty", LG.loading ? "" : "Pick a channel")); return; }
  box.className = "lg-p";
  var it = r.it;
  var top = ce("div", "lgp-top"); top.appendChild(lvLogo(it, "lgp-logo")); box.appendChild(top);
  var nm = ce("div", "lgp-name", it.n); box.appendChild(nm);
  if (r.ev) {
    box.appendChild(ce("div", "lgp-cat", it.lg || "Event"));
    box.appendChild(ce("div", "lgp-now", it.n)); box.appendChild(ce("div", "lgp-time", fmtWhen(it.start)));
    box.appendChild(ce("div", "lgp-hint", "OK  find where to watch")); return;
  }
  var meta = ce("div", "lgp-cat"); meta.appendChild(ce("span", "lv-live", "\u25CF LIVE")); meta.appendChild(document.createTextNode(" " + lvCatName(it))); box.appendChild(meta);
  var now = ce("div", "lgp-now"), tm = ce("div", "lgp-time"), bar = ce("div", "lv-bar"), bf = ce("div"); bar.appendChild(bf);
  var nx = ce("div", "lgp-next"); box.appendChild(now); box.appendChild(bar); box.appendChild(tm); box.appendChild(nx);
  box.appendChild(ce("div", "lgp-hint", "OK  watch now"));
  var fill = function (v) {
    var p = lvEpgParts(v);
    if (p.cur) { now.textContent = p.cur.t; tm.textContent = lvRange(p.cur) + "   \u00b7   " + lvLeftTxt(p.left); bf.style.width = Math.max(2, p.pct) + "%"; }
    else { now.textContent = v ? "No guide info for this channel" : "Loading guide\u2026"; now.className = "lgp-now dim"; tm.textContent = ""; bf.style.width = "0"; bar.style.visibility = "hidden"; }
    nx.textContent = "";
    var rest = (v || []).filter(function (e) { return e.s >= (p.cur ? p.cur.e : Date.now()) - 1000; }).slice(0, 2);
    rest.forEach(function (e, i) { var l = ce("div", "lgp-nl"); l.appendChild(ce("span", "lgp-nk", i ? "LATER" : "UP NEXT")); l.appendChild(ce("span", "lgp-nt", e.t)); l.appendChild(ce("span", "lgp-ns", fmtClock(e.s))); nx.appendChild(l); });
  };
  fill(lvCachedEpg(it.id));
  clearTimeout(LG.epT);
  if (!lvCachedEpg(it.id)) LG.epT = setTimeout(function () { if (lgFocusRow() !== r) return; getEpg(it.id).then(function (v) { if (lgFocusRow() === r && lgShown()) fill(v || []); }); }, 250);
}
function lgHint() {
  var h = lgQ("lg-hint");
  h.textContent = V.zone === "lg" ? (LG.col === "g" ? "\u25B2 \u25BC  move      OK / \u25B6  open category      BACK  top bar" : "\u25B2 \u25BC  move      OK  watch      \u25C0  categories      BACK  back") : "";
}
function lgDraw() { lgDrawGroups(); lgDrawChans(); lgPreview(); lgHint(); lgEl().classList.toggle("focus", V.zone === "lg"); }

/* ---------- show / hide / keys ---------- */
function lgShow() {
  var d = lgEl(); d.classList.remove("hidden"); document.body.classList.add("lg-on");
  var rows = $("rows"); if (rows) rows.style.display = "none";
  if (!LG.groups.length || !LG.built) { lgBuildGroups(); LG.built = true; }
  if (!CH.all) ensureIndex().then(function () { if (lgShown()) { lgBuildGroups(); lgSelectGroup(LG.gi); lgHint(); } }, function () {});
  if (!LG.moved && !LG.rows.length) { var d0 = LG.groups.findIndex(function (g) { return g.id === "up420"; }); if (d0 < 0) d0 = LG.groups.findIndex(function (g) { return g.id === "recent"; }); if (d0 < 0) d0 = LG.groups.findIndex(function (g) { return g.id === "fav"; }); LG.gi = d0 < 0 ? 0 : d0; }
  if (LG.gid !== (LG.groups[LG.gi] || {}).id || !LG.rows.length) lgSelectGroup(LG.gi); else lgDraw();
  LG.sel0 = LG.seq;
}
function lgHide() { if (LG.el) LG.el.classList.add("hidden"); document.body.classList.remove("lg-on"); var rows = $("rows"); if (rows) rows.style.display = ""; clearTimeout(LG.epT); clearTimeout(LG.rowEpT); }
function lgFocus() { V.zone = "lg"; LG.col = LG.col === "c" && LG.rows.length ? "c" : "g"; lgDraw(); }
function lgToNav() { V.zone = "nav"; applyFocus(); lgDraw(); }

/* ---------- 4.33 instant D-pad: move the highlight by toggling classes; heavy preview / category loads are debounced ---------- */
function lgClsHas(el, c) { return (" " + String(el.className || "") + " ").indexOf(" " + c + " ") >= 0; }
function lgClsSet(el, c, on) {
  if (!el) return;
  var has = lgClsHas(el, c);
  if (on && !has) el.className = String(el.className || "") + " " + c;
  else if (!on && has) el.className = (" " + String(el.className || "") + " ").replace(" " + c + " ", " ").replace(/^\s+|\s+$/g, "");
}
function lgFocusRowFast(prev) {
  try {
    if (LG.gid === "up420" || !LG.rEls || LG.rDomRows !== LG.rows || LG.col !== "c" || LG.rDomCol !== "c") return false;
    if (LG.rDomZone !== V.zone || LG.rDomGid !== LG.gid) return false;
    var top = lgWindow(LG.rows.length, LG.ci, LG_ROWS, LG.top);
    if (top !== LG.rDomTop) return false;
    var newEl = LG.rEls[LG.ci];
    if (!newEl) return false;
    var oldEl = LG.rEls[prev];
    if (oldEl && oldEl !== newEl) { lgClsSet(oldEl, "f", false); lgClsSet(oldEl, "sel", false); }
    lgClsSet(newEl, "sel", true);
    lgClsSet(newEl, "f", V.zone === "lg");
    LG.top = top;
    lgPreviewSoon();
    return true;
  } catch (e) { return false; }
}
function lgPreviewSoon() {
  clearTimeout(LG.pvT);
  LG.pvT = setTimeout(function () { try { if (lgShown()) lgPreview(); } catch (e) {} }, 130);
}
/* Category rail: highlight moves immediately; the category content loads once scrolling pauses (~120 ms) */
function lgMoveGroupSoon(ni) {
  var prev = LG.gi;
  LG.gi = ni;
  var top = lgWindow(LG.groups.length, LG.gi, LG_GROWS, LG.gtop || 0);
  var fast = false;
  try {
    if (LG.gEls && top === LG.gDomTop && LG.gEls[ni] && LG.gDomCol === "g") {
      var a = LG.gEls[prev], b = LG.gEls[ni];
      if (a && a !== b) { lgClsSet(a, "f", false); lgClsSet(a, "sel", false); }
      lgClsSet(b, "sel", true);
      lgClsSet(b, "f", LG.col === "g" && V.zone === "lg");
      fast = true;
    }
  } catch (e) { fast = false; }
  if (!fast) lgDrawGroups();
  clearTimeout(LG.gsT);
  LG.gsPending = 1;
  LG.gsT = setTimeout(function () { LG.gsPending = 0; try { if (lgShown()) lgSelectGroup(LG.gi, true); } catch (e) {} }, 120);
}
function lgFlushGroupSoon() {
  if (!LG.gsPending) return;
  clearTimeout(LG.gsT); LG.gsPending = 0;
  try { lgSelectGroup(LG.gi, true); } catch (e) {}
}

function lgKey(k) {
  LG.moved = 1;
  if (LG.col === "g") {
    if (k === "up") { if (LG.gi > 0) lgMoveGroupSoon(LG.gi - 1); else { lgFlushGroupSoon(); lgToNav(); } }
    else if (k === "down") { if (LG.gi < LG.groups.length - 1) lgMoveGroupSoon(LG.gi + 1); }
    else if (k === "right" || k === "enter") { lgFlushGroupSoon(); if (LG.rows.length && !LG.loading) { LG.col = "c"; lgDrawGroups(); lgDrawChans(); lgHint(); } }
    else if (k === "back" || k === "left") lgToNav();
    if (LG.col === "g") lgHint();
    return;
  }
  if (k === "up") { var u = lgNextFocus(LG.rows, LG.ci, -1); if (u >= 0) { var pu = LG.ci; LG.ci = u; if (!lgFocusRowFast(pu)) { lgDrawChans(); lgPreviewSoon(); } } else if (LG.rows[0] && LG.rows[0].hdr) { LG.top = 0; lgDrawChans(); } }
  else if (k === "down") { var dn = lgNextFocus(LG.rows, LG.ci, 1); if (dn >= 0) { var pd = LG.ci; LG.ci = dn; if (!lgFocusRowFast(pd)) { lgDrawChans(); lgPreviewSoon(); } } }
  else if (k === "left" || k === "back") { LG.col = "g"; lgDrawGroups(); lgDrawChans(); lgHint(); }
  else if (k === "enter") {
    var r = LG.rows[LG.ci]; if (!r) return;
    if (r.more) { var my = LG.seq; lgLoadGroup(LG.groups[LG.gi], r.from).then(function (more) { if (my !== LG.seq) return; LG.rows.pop(); var at = LG.rows.length; LG.rows = LG.rows.concat(more); LG.ci = lgNextFocus(LG.rows, at - 1, 1); if (LG.ci < 0) LG.ci = at - 1; LG.chs = LG.rows.filter(function (x) { return x.it && !x.ev; }).map(function (x) { return x.it; }); lgDrawChans(); lgPreview(); }); return; }
    if (r.ev) { activate(r.it); return; }
    var idx = LG.chs.indexOf(r.it); activate(r.it, LG.chs, Math.max(0, idx));
  }
}
window.addEventListener("keydown", function (e) {
  if (!lgActive() || typeof keyName !== "function") return;
  var k = keyName(e); if (!k || (k !== "up" && k !== "down" && k !== "left" && k !== "right" && k !== "enter" && k !== "back")) return;
  e.preventDefault(); e.stopImmediatePropagation(); lgKey(k);
}, true);

/* ---------- hooks into the app ---------- */
var _specsFor418 = specsFor;
specsFor = function (view) { if (view === "live" && !V.page) return []; return _specsFor418.apply(this, arguments); };
var _buildView418 = buildView;
buildView = function (view) {
  var r = _buildView418.apply(this, arguments);
  try { if (view === "live" && !V.page) { $("empty").classList.add("hidden"); V.zone = V.zone === "lg" ? "lg" : V.zone; lgShow(); } else lgHide(); } catch (e) { try { console.log("lg err " + e); } catch (e2) {} }
  return r;
};
var _applyFocus418 = applyFocus;
applyFocus = function () {
  if (V.zone === "lg") { if (lgShown()) lgDraw(); return; }
  var r = _applyFocus418.apply(this, arguments);
  try { if (lgShown() && lgEl().classList.contains("focus")) { lgEl().classList.remove("focus"); lgDrawGroups(); lgDrawChans(); lgHint(); } } catch (e) {}
  return r;
};
var _enterContent418 = enterContent;
enterContent = function () {
  if (TAB_VIEWS[V.navIdx] === "live") { if (V.view !== "live" || V.page) selectTab("live", false); if (V.view === "live" && !V.page) { lgFocus(); return; } }
  return _enterContent418.apply(this, arguments);
};
var _showSearch418 = showSearch;
showSearch = function () { lgHide(); return _showSearch418.apply(this, arguments); };
var _showEmpty418 = showEmpty;
showEmpty = function () { if (V.view === "live" && !V.page) return; return _showEmpty418.apply(this, arguments); };
