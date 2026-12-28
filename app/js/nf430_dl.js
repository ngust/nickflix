/* NickFlix 4.30.0 - Downloads UI overhaul
   - Filter bar at the top of Downloads: All | Ready to watch | Active / Queue | Failed (with counts),
     plus Retry failed / Clear failed actions when something failed.
   - Series episodes grouped by show: one show row (episode count + status summary, Open Show) that expands
     with OK to show its episodes; a filter with a single episode of a show lists that episode directly.
   - Ready items show watched / resume progress from the profile's saved position (getPos()).
   - D-pad: top nav <-> filter bar <-> rows. UP from the first row goes to the filter bar, BACK from a row goes
     to the filter bar, BACK from the filter bar goes to the top nav. LEFT/RIGHT moves across tabs/actions or row buttons. */
"use strict";

var DL430 = { filter: "all", pane: "bar", barIdx: 0, expanded: {}, rows: [], bar: [], anchor: "" };

var DL430_FILTERS = [
  { id: "all", label: "All" },
  { id: "ready", label: "\u2713 Ready to watch" },
  { id: "active", label: "\u2B07 Active / Queue" },
  { id: "failed", label: "\u2715 Failed" }
];

/* ---------- pure helpers (tested) ---------- */
function dl430Bucket(it) {
  if (!it) return "active";
  if (it.state === "ready") return "ready";
  if (it.state === "failed") return "failed";
  return "active";
}
function dl430Counts(items) {
  var c = { all: 0, ready: 0, active: 0, failed: 0 };
  (items || []).forEach(function (it) { c.all++; c[dl430Bucket(it)]++; });
  return c;
}
function dl430FilterItems(items, filter) {
  items = items || [];
  if (!filter || filter === "all") return items.slice();
  return items.filter(function (it) { return dl430Bucket(it) === filter; });
}
function dl430ShowKey(it) {
  if (!it || it.kind === "movie") return "";
  return "s:" + String(it.item_id || it.title || it.sid);
}
function dl430EpOrder(a, b) {
  return ((a.season || 0) - (b.season || 0)) || ((a.episode || 0) - (b.episode || 0));
}
/* rows: {kind:"group", key, title, poster, eps:[...]} | {kind:"item", it, inGroup} */
function dl430BuildRows(items, filter, expanded) {
  expanded = expanded || {};
  var list = dl430FilterItems(items, filter), groups = {}, order = [];
  list.forEach(function (it) {
    var k = dl430ShowKey(it) || ("m:" + it.key);
    if (!groups[k]) { groups[k] = []; order.push(k); }
    groups[k].push(it);
  });
  var rows = [];
  order.forEach(function (k) {
    var eps = groups[k];
    if (k.indexOf("s:") === 0 && eps.length >= 2) {
      eps = eps.slice().sort(dl430EpOrder);
      rows.push({ kind: "group", key: k, title: eps[0].title, poster: eps[0].poster, eps: eps, open: !!expanded[k] });
      if (expanded[k]) eps.forEach(function (e) { rows.push({ kind: "item", it: e, inGroup: true }); });
    } else {
      eps.forEach(function (e) { rows.push({ kind: "item", it: e }); });
    }
  });
  return rows;
}
function dl430GroupSummary(eps) {
  var c = dl430Counts(eps), parts = [eps.length + " episodes"];
  if (c.ready) parts.push(c.ready + " ready");
  if (c.active) parts.push(c.active + " in progress");
  if (c.failed) parts.push(c.failed + " failed");
  return parts.join("  \u00b7  ");
}
function dl430WatchInfo(it, pos) {
  if (!it || it.state !== "ready" || !pos || !(pos.d > 0) || !(pos.t > 0)) return null;
  if (it.kind !== "movie") {
    if (!pos.ep || pos.ep.next) return null;
    var sameId = pos.ep.id != null && String(pos.ep.id) === String(it.sid);
    var sameSE = Number(pos.ep.s) === Number(it.season) && Number(pos.ep.e) === Number(it.episode);
    if (!sameId && !sameSE) return null;
  }
  var pct = Math.max(0, Math.min(100, Math.round(100 * pos.t / pos.d)));
  if (pos.t > 0.92 * pos.d) return { pct: 100, done: true, label: "Watched" };
  if (pos.t < 60000) return null;
  var left = Math.max(1, Math.round((pos.d - pos.t) / 60000));
  return { pct: pct, done: false, label: "Resume \u00b7 " + left + " min left" };
}
function dl430PosFor(it) {
  try {
    if (typeof getPos !== "function") return null;
    if (it.kind === "movie") return getPos({ t: "movies", id: it.sid });
    return getPos({ t: "series", id: it.item_id });
  } catch (e) { return null; }
}
function dl430FindShow(it) {
  var sh = null;
  try {
    var sl = (T && T.series && T.series.items) || [];
    for (var j = 0; j < sl.length; j++) if (String(sl[j].id) === String(it.item_id)) { sh = sl[j]; break; }
  } catch (e) {}
  return sh || { t: "series", id: it.item_id || it.sid, n: it.title, ic: it.poster || "" };
}
function dl430OpenShow(it) {
  var sh = dl430FindShow(it);
  try { hideDownloads(); } catch (e) {}
  try { openDetails(sh); } catch (e) { toast("Could not open show", 3000); }
}
function dl430RetryPayload(it) {
  return { kind: it.kind, sid: it.sid, ext: it.ext, title: it.title, subtitle: it.subtitle, poster: it.poster, item_id: it.item_id, season: it.season, episode: it.episode };
}
function dl430RetryFailed() {
  var f = DL428.items.filter(function (x) { return x.state === "failed"; });
  if (!f.length) return;
  toast("Retrying " + f.length + (f.length === 1 ? " download" : " downloads"), 3000);
  f.forEach(function (it) { dlQueueItem(dl430RetryPayload(it)); });
}
function dl430ClearFailed() {
  var f = DL428.items.filter(function (x) { return x.state === "failed"; });
  if (!f.length) return;
  f.forEach(function (it) { dlCancelItem(it.key, it.title, false); });
}

/* ---------- rendering ---------- */
function dl430AnchorOf(row) {
  if (!row) return "";
  return row.kind === "group" ? "g:" + row.key : "i:" + row.it.key;
}
function dl430RenderBar(root) {
  var counts = dl430Counts(DL428.items);
  var bar = ce("div", "dl430-bar");
  DL430.bar = [];
  DL430_FILTERS.forEach(function (f) {
    var b = ce("div", "dl430-tab" + (DL430.filter === f.id ? " sel" : ""));
    b.appendChild(ce("span", "dl430-tl", f.label));
    b.appendChild(ce("span", "dl430-n" + (f.id === "failed" && counts.failed ? " bad" : f.id === "ready" && counts.ready ? " ok" : ""), String(counts[f.id])));
    b._act = function () { dl430SetFilter(f.id); };
    bar.appendChild(b);
    DL430.bar.push({ el: b, id: f.id });
  });
  if (counts.failed) {
    var sp = ce("div", "dl430-gap"); bar.appendChild(sp);
    var rb = ce("div", "dl430-act primary", "\u21BB Retry failed (" + counts.failed + ")");
    rb._act = dl430RetryFailed; bar.appendChild(rb); DL430.bar.push({ el: rb, id: "retry" });
    var cb = ce("div", "dl430-act danger", "\u2715 Clear failed");
    cb._act = dl430ClearFailed; bar.appendChild(cb); DL430.bar.push({ el: cb, id: "clear" });
  }
  if (DL430.barIdx >= DL430.bar.length) DL430.barIdx = Math.max(0, DL430.bar.length - 1);
  root.appendChild(bar);
}
function dl430SetFilter(id) {
  DL430.filter = id;
  DL428.selRow = 0; DL428.selBtn = 0; DL430.anchor = "";
  dlRenderPage();
  dl430Focus();
}
function dl430Poster(it) {
  var po = ce("div", "dl-poster");
  if (it.poster) {
    var im = document.createElement("img");
    im.src = it.poster;
    im.onerror = function () { po.textContent = ""; po.appendChild(placeholder(it.title)); };
    po.appendChild(im);
  } else po.appendChild(placeholder(it.title));
  return po;
}
function dl430ItemCard(row) {
  var it = row.it;
  var card = ce("div", "dl-card st-" + it.state + (row.inGroup ? " dl430-ep" : ""));
  card.appendChild(dl430Poster(it));
  var mid = ce("div", "dl-mid");
  var tr = ce("div", "dl-title-row");
  if (it.kind !== "movie" && it.season != null && it.episode != null) {
    tr.appendChild(ce("span", "dl430-se", "S" + it.season + " E" + it.episode));
  }
  tr.appendChild(ce("div", "dl-title", it.title));
  if (it.subtitle) tr.appendChild(ce("div", "dl-sub", it.subtitle));
  mid.appendChild(tr);
  var meta = ce("div", "dl-meta");
  meta.appendChild(ce("span", "dl-pill st-" + it.state, dlStatusText(it)));
  meta.appendChild(ce("span", "dl-detail" + (it.state === "failed" ? " err" : ""), dlDetailText(it)));
  var w = dl430WatchInfo(it, dl430PosFor(it));
  if (w) meta.appendChild(ce("span", "dl430-watch" + (w.done ? " done" : ""), w.done ? "\u2713 Watched" : w.label));
  mid.appendChild(meta);
  if (it.state === "downloading" || it.state === "waiting" || (it.state === "queued" && it.pct > 0)) {
    var prog = ce("div", "dl-prog");
    var pf = ce("div", "dl-prog-fill st-" + it.state);
    pf.style.width = Math.max(2, Math.min(100, it.pct || 0)) + "%";
    prog.appendChild(pf);
    mid.appendChild(prog);
  } else if (w) {
    var wp = ce("div", "dl-prog dl430-wprog");
    var wf = ce("div", "dl-prog-fill " + (w.done ? "dl430-done" : "dl430-resume"));
    wf.style.width = Math.max(2, w.pct) + "%";
    wp.appendChild(wf);
    mid.appendChild(wp);
  }
  card.appendChild(mid);
  var acts = ce("div", "dl-acts"), btns = [];
  function addBtn(label, cls, fn) {
    var b = ce("div", "dl-btn" + (cls ? " " + cls : ""), label);
    b._act = fn; acts.appendChild(b); btns.push(b);
  }
  if (it.state === "ready") {
    addBtn(w && !w.done ? "\u25B6\u00a0 Resume" : "\u25B6\u00a0 Play", "primary", function () { dlPlayItem(it); });
    if (it.kind !== "movie") addBtn("Open Show", "", function () { dl430OpenShow(it); });
    addBtn("\u2715 Remove", "danger", function () { dlCancelItem(it.key, it.title, true); });
  } else if (it.state === "failed") {
    addBtn("\u21BB Retry", "primary", function () { dlQueueItem(dl430RetryPayload(it)); });
    if (it.kind !== "movie") addBtn("Open Show", "", function () { dl430OpenShow(it); });
    addBtn("\u2715 Remove", "danger", function () { dlCancelItem(it.key, it.title, false); });
  } else {
    if (it.kind !== "movie") addBtn("Open Show", "", function () { dl430OpenShow(it); });
    addBtn("\u2715 Cancel", "danger", function () { dlCancelItem(it.key, it.title, false); });
  }
  card.appendChild(acts);
  return { el: card, btns: btns };
}
function dl430GroupCard(row) {
  var card = ce("div", "dl-card dl430-group" + (row.open ? " open" : ""));
  card.appendChild(dl430Poster({ poster: row.poster, title: row.title }));
  var mid = ce("div", "dl-mid");
  var tr = ce("div", "dl-title-row");
  tr.appendChild(ce("div", "dl-title", row.title));
  tr.appendChild(ce("span", "dl430-badge", row.eps.length + " episodes"));
  mid.appendChild(tr);
  var meta = ce("div", "dl-meta");
  var c = dl430Counts(row.eps);
  if (c.ready) meta.appendChild(ce("span", "dl-pill st-ready", "\u2713 " + c.ready + " ready"));
  if (c.active) meta.appendChild(ce("span", "dl-pill st-downloading", "\u2B07 " + c.active + " in progress"));
  if (c.failed) meta.appendChild(ce("span", "dl-pill st-failed", "\u2715 " + c.failed + " failed"));
  meta.appendChild(ce("span", "dl-detail", row.open ? "OK  collapse episodes" : "OK  show episodes"));
  mid.appendChild(meta);
  card.appendChild(mid);
  var acts = ce("div", "dl-acts"), btns = [];
  function addBtn(label, cls, fn) {
    var b = ce("div", "dl-btn" + (cls ? " " + cls : ""), label);
    b._act = fn; acts.appendChild(b); btns.push(b);
  }
  addBtn(row.open ? "\u25B4 Hide episodes" : "\u25BE Show episodes", "primary", function () { dl430Toggle(row.key); });
  addBtn("Open Show", "", function () { dl430OpenShow(row.eps[0]); });
  card.appendChild(acts);
  return { el: card, btns: btns };
}
function dl430Toggle(key) {
  DL430.expanded[key] = !DL430.expanded[key];
  DL430.anchor = "g:" + key;
  dlRenderPage();
  dl430Focus();
}

dlRenderPage = function () {
  var root = $("downloads");
  if (!root) return;
  var prevAnchor = DL430.anchor || dl430AnchorOf(DL430.rows[DL428.selRow]);
  root.textContent = "";
  DL428.cards = [];
  DL430.rows = [];

  /* Header (same as 4.28) */
  var head = ce("div", "dl-head");
  var hl = ce("div", "dl-h-left");
  hl.appendChild(ce("div", "dl-h-title", "Downloads"));
  var sub = ce("div", "dl-h-sub");
  var counts = dl430Counts(DL428.items);
  var sparts = [];
  if (counts.ready) sparts.push({ cls: "dl-h-ready", txt: counts.ready + " ready to watch" });
  var nDown = DL428.items.filter(function (x) { return x.state === "downloading"; }).length;
  if (nDown) sparts.push({ cls: "", txt: nDown + " downloading" });
  if (counts.active - nDown > 0) sparts.push({ cls: "", txt: (counts.active - nDown) + " queued" });
  if (counts.failed) sparts.push({ cls: "", txt: counts.failed + " failed" });
  if (!sparts.length) sparts.push({ cls: "", txt: "Save movies and episodes on your NAS \u2014 downloads continue even with the TV off" });
  else if (counts.active) sparts.push({ cls: "", txt: "continues with TV off" });
  sparts.forEach(function (p, idx) {
    if (idx > 0) sub.appendChild(ce("span", "dl-h-dot", "\u00b7"));
    sub.appendChild(ce("span", p.cls, p.txt));
  });
  hl.appendChild(sub);
  head.appendChild(hl);
  if (DL428.storage) {
    var st = DL428.storage;
    var box = ce("div", "dl-store");
    var top = ce("div", "dl-store-top");
    top.appendChild(ce("span", "", "NAS Download Storage"));
    top.appendChild(ce("b", "", dlFmtGB(st.used_mb) + " / " + dlFmtGB(st.cap_mb)));
    box.appendChild(top);
    var bar = ce("div", "dl-store-bar");
    var fill = ce("div", "dl-store-fill");
    var pct = st.cap_mb > 0 ? Math.min(100, Math.round(100 * st.used_mb / st.cap_mb)) : 0;
    fill.style.width = pct + "%";
    bar.appendChild(fill);
    box.appendChild(bar);
    var ft = ce("div", "dl-store-foot");
    ft.appendChild(ce("span", "", pct + "% of cap used"));
    ft.appendChild(ce("span", "", dlFmtGB(st.free_mb) + " free on disk"));
    box.appendChild(ft);
    head.appendChild(box);
  }
  root.appendChild(head);

  dl430RenderBar(root);

  var wrap = ce("div", "dl-list-wrap");
  var listEl = ce("div", "dl-list");
  listEl.id = "dl-list";
  var rows = dl430BuildRows(DL428.items, DL430.filter, DL430.expanded);
  DL430.rows = rows;
  if (!DL428.items.length) {
    var emp = ce("div", "dl-empty");
    emp.appendChild(ce("div", "dl-empty-ic", "\u2B07"));
    emp.appendChild(ce("div", "dl-empty-t", dlProxyUrl() ? "No downloads yet" : "Home Proxy is off"));
    emp.appendChild(ce("div", "dl-empty-d", dlProxyUrl()
      ? "Open any movie or show episode and choose Download ahead. Titles download automatically while nothing is playing and stay ready on your NAS."
      : "Turn on Home Proxy in Settings > Playback to download movies and episodes ahead of time."));
    listEl.appendChild(emp);
  } else if (!rows.length) {
    var fe = ce("div", "dl-empty dl430-empty");
    var fl = DL430_FILTERS.filter(function (f) { return f.id === DL430.filter; })[0];
    fe.appendChild(ce("div", "dl-empty-t", "Nothing in " + (fl ? fl.label.replace(/^[^\w]+/, "") : "this filter")));
    fe.appendChild(ce("div", "dl-empty-d", "Press LEFT / RIGHT on the filter bar to see other downloads."));
    listEl.appendChild(fe);
  } else {
    rows.forEach(function (row) {
      var c = row.kind === "group" ? dl430GroupCard(row) : dl430ItemCard(row);
      listEl.appendChild(c.el);
      DL428.cards.push({ el: c.el, btns: c.btns, row: row, item: row.it });
    });
  }
  wrap.appendChild(listEl);
  root.appendChild(wrap);

  var hint = ce("div", "dl-hint");
  hint.appendChild(ce("span", "", "\u25B2\u25BC move     \u25C0\u25B6 filters / actions     OK activate     BACK filters, then menu"));
  hint.appendChild(ce("span", "", "Downloads pause automatically while TV is playing"));
  root.appendChild(hint);

  /* keep the focused row stable across refreshes */
  var ix = -1;
  if (prevAnchor) rows.forEach(function (r, i) { if (ix < 0 && dl430AnchorOf(r) === prevAnchor) ix = i; });
  if (ix >= 0) DL428.selRow = ix;
  else if (DL428.selRow >= DL428.cards.length) DL428.selRow = Math.max(0, DL428.cards.length - 1);
  if (DL428.cards.length && DL428.selBtn >= DL428.cards[DL428.selRow].btns.length) DL428.selBtn = 0;
  if (DL430.pane === "list" && !DL428.cards.length) DL430.pane = "bar";
  if (V.zone === "downloads") dl430Focus();
};

function dl430Focus() {
  var onBar = DL430.pane === "bar";
  DL428.cards.forEach(function (c, i) {
    c.el.classList.toggle("active-row", V.zone === "downloads" && !onBar && i === DL428.selRow);
  });
  DL430.bar.forEach(function (b, i) {
    b.el.classList.toggle("f", V.zone === "downloads" && onBar && i === DL430.barIdx);
  });
  if (V.zone !== "downloads") { applyFocus(); return; }
  if (onBar) {
    if (typeof setF === "function") setF(null);
    var listEl0 = $("dl-list"); if (listEl0) listEl0.style.transform = "translateY(0px)";
    return;
  }
  if (!DL428.cards.length) { DL430.pane = "bar"; dl430Focus(); return; }
  var row = DL428.cards[DL428.selRow];
  if (DL428.selBtn >= row.btns.length) DL428.selBtn = Math.max(0, row.btns.length - 1);
  setF(row.btns[DL428.selBtn]);
  DL430.anchor = dl430AnchorOf(row.row);
  var listEl = $("dl-list");
  if (listEl) {
    var top = row.el.offsetTop;
    var h = row.el.offsetHeight || 130;
    var view = listEl.parentNode ? listEl.parentNode.clientHeight : 600;
    var cur = DL430.scroll || 0;
    if (top < cur) cur = top;
    else if (top + h > cur + view) cur = top + h - view;
    if (DL428.selRow === 0) cur = 0;
    DL430.scroll = Math.max(0, cur);
    listEl.style.transform = "translateY(" + (-DL430.scroll) + "px)";
  }
}
dlFocus = dl430Focus;

dlKey = function (k) {
  if (DL430.pane === "bar") {
    if (k === "back" || k === "up") { V.zone = "nav"; DL430.pane = "bar"; dl430Focus(); return; }
    if (k === "left") { if (DL430.barIdx > 0) DL430.barIdx--; dl430Focus(); return; }
    if (k === "right") { if (DL430.barIdx < DL430.bar.length - 1) DL430.barIdx++; dl430Focus(); return; }
    if (k === "down") { if (DL428.cards.length) { DL430.pane = "list"; dl430Focus(); } return; }
    if (k === "enter") {
      var b = DL430.bar[DL430.barIdx];
      if (!b) return;
      if (b.id === "retry" || b.id === "clear") { b.el._act(); return; }
      dl430SetFilter(b.id);
      if (DL428.cards.length) DL430.pane = "list";
      dl430Focus();
      return;
    }
    return;
  }
  if (!DL428.cards.length) { DL430.pane = "bar"; dl430Focus(); return; }
  if (k === "back") { DL430.pane = "bar"; dl430Focus(); return; }
  if (k === "up") {
    if (DL428.selRow > 0) { DL428.selRow--; DL428.selBtn = 0; dl430Focus(); }
    else { DL430.pane = "bar"; dl430Focus(); }
    return;
  }
  if (k === "down") {
    if (DL428.selRow < DL428.cards.length - 1) { DL428.selRow++; DL428.selBtn = 0; dl430Focus(); }
    return;
  }
  var row = DL428.cards[DL428.selRow];
  if (k === "left") { if (DL428.selBtn > 0) { DL428.selBtn--; dl430Focus(); } return; }
  if (k === "right") { if (DL428.selBtn < row.btns.length - 1) { DL428.selBtn++; dl430Focus(); } return; }
  if (k === "enter") {
    var btn = row.btns[DL428.selBtn];
    if (btn && btn._act) btn._act();
  }
};

/* entering Downloads from the top nav lands on the filter bar */
var _enterContent430dl = enterContent;
enterContent = function () {
  if (TAB_VIEWS[V.navIdx] === "downloads") {
    DL430.pane = "bar";
    var fi = 0; DL430_FILTERS.forEach(function (f, i) { if (f.id === DL430.filter) fi = i; });
    DL430.barIdx = fi;
    showDownloads(true);
    V.zone = "downloads";
    dl430Focus();
    return;
  }
  return _enterContent430dl.apply(this, arguments);
};
