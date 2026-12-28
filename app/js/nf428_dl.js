/* NickFlix 4.28.0 - Download ahead (nav badge, Downloads page, movie & episode details actions/status, non-interrupting ready notice) */
"use strict";

var DL428 = {
  items: [],
  byId: {},
  byKey: {},
  storage: null,
  readyCount: 0,
  booted: false,
  prevStates: {},
  open: false,
  selRow: 0,
  selBtn: 0,
  cards: [],
  pollT: null,
  noticeT: null,
  helloSent: false,
  busyReq: false,
  lastSig: ""
};

function dlProxyUrl() {
  try {
    if (typeof pxCfg === "function") {
      var c = pxCfg();
      if (c && c.on) {
        var h = (typeof pxHost === "function") ? pxHost() : c.url;
        if (h) return h.replace(/\/+$/, "");
      }
    }
    if (typeof PX === "object" && PX && PX.ok === true && PX.url) return PX.url.replace(/\/+$/, "");
  } catch (e) {}
  return "";
}

function dlFmtBytes(b) {
  b = Number(b) || 0;
  if (b >= 1073741824) return (b / 1073741824).toFixed(2) + " GB";
  if (b >= 1048576) return (b / 1048576).toFixed(0) + " MB";
  if (b >= 1024) return (b / 1024).toFixed(0) + " KB";
  return b + " B";
}

function dlFmtGB(mb) {
  mb = Number(mb) || 0;
  if (mb >= 1024) return (mb / 1024).toFixed(1) + " GB";
  return Math.round(mb) + " MB";
}

function dlFmtEta(s) {
  if (s == null || isNaN(s) || s < 0) return "";
  s = Math.round(s);
  if (s < 60) return s + "s left";
  var m = Math.floor(s / 60);
  if (m < 60) return m + "m left";
  var h = Math.floor(m / 60), rm = m % 60;
  return h + "h " + (rm < 10 ? "0" : "") + rm + "m left";
}

/* bytes saved on the NAS for a ready download (size = total file size, bytes = stored bytes; equal once ready) */
function dlSavedBytes(it) {
  var sz = Number(it && it.size) || 0, bt = Number(it && it.bytes) || 0;
  return Math.max(sz, bt);
}

function dlLookup(kind, sid) {
  return DL428.byId[kind + ":" + String(sid)] || null;
}

function dlReq(method, path, body, cb) {
  var baseUrl = dlProxyUrl();
  if (!baseUrl || !window.XMLHttpRequest) { if (cb) cb(null); return; }
  var x = new XMLHttpRequest();
  x.open(method, baseUrl + path, true);
  x.timeout = 8000;
  if (body != null) x.setRequestHeader("Content-Type", "application/json");
  x.onreadystatechange = function () {
    if (x.readyState !== 4) return;
    if (x.status >= 200 && x.status < 300) {
      try { if (cb) cb(JSON.parse(x.responseText)); } catch (e) { if (cb) cb(null); }
    } else {
      if (cb) cb(null);
    }
  };
  x.ontimeout = x.onerror = function () { if (cb) cb(null); };
  try { x.send(body != null ? JSON.stringify(body) : null); } catch (e) { if (cb) cb(null); }
}

function dlSendHello() {
  if (DL428.helloSent) return;
  try {
    if (typeof account === "object" && account && account.username && account.password && dlProxyUrl()) {
      DL428.helloSent = true;
      dlReq("POST", "/dl/hello", { u: account.username, p: account.password });
    }
  } catch (e) {}
}

function dlUpdateBadge() {
  var b = $("nav-dl-badge");
  if (!b) return;
  var n = DL428.readyCount || 0;
  if (n > 0) {
    b.textContent = "(" + n + ")";
    b.classList.remove("hidden");
  } else {
    b.textContent = "";
    b.classList.add("hidden");
  }
}

/* A "Queued <title> for download ahead" toast is stale once that title is ready: hide it so it does not contradict the ready notice */
function dlClearQueuedToast(readyItems) {
  var t = $("toast");
  if (!t || t.classList.contains("hidden")) return;
  var m = /^Queued (.+?)(?: for download ahead| — downloads on NAS even with TV off)$/.exec(t.textContent || "");   /* 4.29 reworded the queued toast */
  if (!m) return;
  var stale = readyItems.some(function (it) {
    return m[1] === it.title || (it.subtitle && m[1].indexOf(it.title + " ") === 0);
  });
  if (stale) {
    t.classList.add("hidden");
    try { clearTimeout(toastT); } catch (e) {}
  }
}

function dlShowNotice(it) {
  if (typeof P === "object" && P && P.open) return;   /* never interrupt playback */
  try { dlClearQueuedToast([it]); } catch (e) {}   /* 4.30: a ready notice always retires that title's stale "Queued" toast */
  var box = $("dl-notice");
  if (!box) return;
  box.textContent = "";
  if (it.poster) {
    var po = ce("div", "dl-n-poster");
    var im = document.createElement("img");
    im.src = it.poster;
    im.onerror = function () { po.textContent = ""; po.appendChild(ce("div", "dl-n-check", "\u2713")); };
    po.appendChild(im);
    box.appendChild(po);
  } else {
    box.appendChild(ce("div", "dl-n-check", "\u2713"));
  }
  var bd = ce("div", "dl-n-body");
  var label = it.title + (it.subtitle ? " \u00b7 " + it.subtitle : "");
  bd.appendChild(ce("div", "dl-n-title", label + " is ready to watch"));
  bd.appendChild(ce("div", "dl-n-sub", "Saved on NAS" + (dlSavedBytes(it) ? " (" + dlFmtBytes(dlSavedBytes(it)) + ")" : "") + " \u00b7 Open Downloads to play"));
  box.appendChild(bd);
  box.classList.remove("hidden");
  clearTimeout(DL428.noticeT);
  DL428.noticeT = setTimeout(function () { box.classList.add("hidden"); }, 6000);
}

function dlApplyData(data) {
  if (!data || !data.ok) return;
  var items = Array.isArray(data.items) ? data.items : [];
  var byId = {}, byKey = {}, newlyReady = [];
  for (var i = 0; i < items.length; i++) {
    var it = items[i];
    byId[it.kind + ":" + String(it.sid)] = it;
    byKey[it.key] = it;
    var prev = DL428.prevStates[it.key];
    if (DL428.booted && it.state === "ready" && prev && prev !== "ready") {
      newlyReady.push(it);
    }
  }
  var nextPrev = {};
  for (var j = 0; j < items.length; j++) nextPrev[items[j].key] = items[j].state;
  DL428.prevStates = nextPrev;
  DL428.booted = true;
  DL428.items = items;
  DL428.byId = byId;
  DL428.byKey = byKey;
  DL428.storage = data.storage || null;
  DL428.readyCount = data.ready_count || 0;

  var sig = String(DL428.readyCount) + "|" + (DL428.storage ? (Math.round(DL428.storage.used_mb || 0) + "/" + Math.round(DL428.storage.free_mb || 0)) : "") + "|";
  for (var s = 0; s < items.length; s++) {
    var x = items[s];
    sig += x.key + ":" + x.state + ":" + Math.round(x.pct || 0) + ":" + Math.round((x.mbps || 0) * 10) + ":" + (x.eta_s || "") + ":" + (x.note || "") + ";";
  }
  var changed = sig !== DL428.lastSig;
  DL428.lastSig = sig;

  if (changed) dlUpdateBadge();
  if (newlyReady.length) {
    dlClearQueuedToast(newlyReady);
    dlShowNotice(newlyReady[0]);
  }
  if (changed && DL428.open) dlRenderPage();
  if (changed && typeof D === "object" && D && D.open) dlRefreshDetailsInPlace();
}

function dlPollNow() {
  if (!dlProxyUrl()) { dlSchedulePoll(10000); return; }
  dlSendHello();
  dlReq("GET", "/dl/list", null, function (d) {
    if (d && d.ok) dlApplyData(d);
    var playing = typeof P === "object" && P && P.open;
    var active = DL428.items.some(function (x) { return x.state === "downloading"; });
    var pending = active || DL428.items.some(function (x) { return x.state === "queued" || x.state === "waiting"; });
    var nextMs = playing ? 30000 : (DL428.open || active ? 2500 : ((typeof D === "object" && D && D.open && pending) ? 4000 : 15000));
    dlSchedulePoll(nextMs);
  });
}

function dlSchedulePoll(ms) {
  clearTimeout(DL428.pollT);
  DL428.pollT = setTimeout(dlPollNow, ms || 3000);
}

function dlQueueItem(payload, onDone) {
  if (!dlProxyUrl()) {
    toast("Turn on Home Proxy in Settings > Playback first", 4000);
    return;
  }
  try {
    if (typeof account === "object" && account) {
      payload.u = account.username;
      payload.p = account.password;
    }
  } catch (e) {}
  dlReq("POST", "/dl/add", payload, function (d) {
    if (d && d.ok) {
      toast("Queued " + payload.title + " — downloads on NAS even with TV off", 4000);
      dlPollNow();
      if (onDone) onDone(true, d);
    } else {
      toast("Could not queue download (check Home Proxy)", 3500);
      if (onDone) onDone(false, d);
    }
  });
}

function dlCancelItem(key, title, isReady, onDone) {
  if (!dlProxyUrl()) return;
  dlReq("POST", "/dl/cancel", { key: key, delete_data: true }, function (d) {
    if (d && d.ok) {
      toast((isReady ? "Removed " : "Cancelled ") + (title || "download"), 3000);
      dlPollNow();
      if (onDone) onDone(true);
    } else {
      toast("Could not update download", 3000);
      if (onDone) onDone(false);
    }
  });
}

function dlPlayItem(it) {
  if (!it) return;
  if (it.kind === "movie") {
    var mv = null;
    try {
      var list = (T && T.movies && T.movies.items) || [];
      for (var i = 0; i < list.length; i++) if (String(list[i].id) === String(it.sid)) { mv = list[i]; break; }
    } catch (e) {}
    if (!mv) mv = { t: "movies", id: it.sid, n: it.title, ext: it.ext || "mp4", ic: it.poster || "" };
    var ps = typeof getPos === "function" ? getPos(mv) : null;
    var resumeMs = (ps && ps.t > 5000 && !(ps.d && ps.t > 0.92 * ps.d)) ? ps.t : 0;
    playItem(mv, null, 0, resumeMs);
  } else {
    var sh = null;
    try {
      var sl = (T && T.series && T.series.items) || [];
      for (var j = 0; j < sl.length; j++) if (String(sl[j].id) === String(it.item_id)) { sh = sl[j]; break; }
    } catch (e) {}
    if (!sh) sh = { t: "series", id: it.item_id || it.sid, n: it.title, ic: it.poster || "" };
    P.item = sh; P.series = null; P.flatIdx = -1; P.list = null;
    P.ep = { s: it.season || 1, e: it.episode || 1, id: it.sid, ext: it.ext || "mp4", title: it.subtitle || "" };
    try { addHistory(sh, { s: P.ep.s, e: P.ep.e }); } catch (e) {}
    var disp = sh.n + (it.subtitle ? "  \u2022  " + it.subtitle : "");
    startPlayback(disp, [base() + "/series/" + cred() + "/" + it.sid + "." + (it.ext || "mp4")], true, 0);
  }
}

/* ================= Downloads page (#downloads) ================= */
function dlStatusText(it) {
  if (it.state === "ready") return "\u2713 Ready to watch";
  if (it.state === "downloading") return "\u2B07 Downloading \u00b7 " + Math.round(it.pct || 0) + "%";
  if (it.state === "waiting") return "\u23F8 Waiting for connection";
  if (it.state === "queued") return "\u25F7 Queued";
  return "\u2715 Failed";
}

function dlDetailText(it) {
  if (it.state === "ready") {
    var sb = dlSavedBytes(it);
    return sb ? ("Saved on NAS \u00b7 " + dlFmtBytes(sb)) : "Saved on NAS";
  }
  if (it.state === "downloading") {
    var parts = [];
    if (it.mbps > 0) parts.push(it.mbps.toFixed(2) + " Mbps");
    var eta = dlFmtEta(it.eta_s);
    if (eta) parts.push(eta);
    if (it.size > 0) parts.push(dlFmtBytes(it.bytes) + " / " + dlFmtBytes(it.size));
    return parts.join(" \u00b7 ") || "Starting download\u2026";
  }
  if (it.state === "waiting") {
    var w = it.note || "Paused while TV is playing";
    if (it.pct > 0) w += " \u00b7 " + Math.round(it.pct) + "% saved";
    return w;
  }
  if (it.state === "queued") {
    return it.pct > 0 ? ("Waiting in queue \u00b7 " + Math.round(it.pct) + "% saved") : "Waiting in queue";
  }
  return it.error || "Download failed";
}

function showDownloads(enter) {
  DL428.open = true;
  V.view = "downloads";
  tabs.forEach(function (t) { t.classList.toggle("active", t.getAttribute("data-view") === "downloads"); });
  $("view").classList.add("hidden");
  $("search").classList.add("hidden");
  $("downloads").classList.remove("hidden");
  dlRenderPage();
  dlPollNow();
  if (enter) {
    V.zone = DL428.cards.length ? "downloads" : "nav";
    dlFocus();
  }
}

function hideDownloads() {
  DL428.open = false;
  var el = $("downloads");
  if (el) el.classList.add("hidden");
}

function dlRenderPage() {
  var root = $("downloads");
  if (!root) return;
  root.textContent = "";
  DL428.cards = [];

  /* Header */
  var head = ce("div", "dl-head");
  var hl = ce("div", "dl-h-left");
  hl.appendChild(ce("div", "dl-h-title", "Downloads"));
  var sub = ce("div", "dl-h-sub");
  var nReady = 0, nDown = 0, nWait = 0, nQueue = 0, nFail = 0;
  DL428.items.forEach(function (x) {
    if (x.state === "ready") nReady++;
    else if (x.state === "downloading") nDown++;
    else if (x.state === "waiting") nWait++;
    else if (x.state === "queued") nQueue++;
    else if (x.state === "failed") nFail++;
  });
  var sparts = [];
  if (nReady) sparts.push({ cls: "dl-h-ready", txt: nReady + " ready to watch" });
  if (nDown) sparts.push({ cls: "", txt: nDown + " downloading" });
  if (nWait) sparts.push({ cls: "", txt: nWait + " waiting" });
  if (nQueue) sparts.push({ cls: "", txt: nQueue + " queued" });
  if (nFail) sparts.push({ cls: "", txt: nFail + " failed" });
  if (!sparts.length) sparts.push({ cls: "", txt: "Save movies and episodes on your NAS — downloads continue even with the TV off" });
  else if (nDown || nWait || nQueue) sparts.push({ cls: "", txt: "continues with TV off" });
  sparts.forEach(function (p, idx) {
    if (idx > 0) sub.appendChild(ce("span", "dl-h-dot", "\u00b7"));
    sub.appendChild(ce("span", p.cls, p.txt));
  });
  hl.appendChild(sub);
  head.appendChild(hl);

  /* NAS storage widget */
  if (DL428.storage) {
    var st = DL428.storage;
    var box = ce("div", "dl-store");
    var top = ce("div", "dl-store-top");
    top.appendChild(ce("span", "", "NAS Download Storage"));
    var b = ce("b", "", dlFmtGB(st.used_mb) + " / " + dlFmtGB(st.cap_mb));
    top.appendChild(b);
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

  /* List or empty state */
  var wrap = ce("div", "dl-list-wrap");
  var listEl = ce("div", "dl-list");
  listEl.id = "dl-list";

  if (!DL428.items.length) {
    var emp = ce("div", "dl-empty");
    emp.appendChild(ce("div", "dl-empty-ic", "\u2B07"));
    emp.appendChild(ce("div", "dl-empty-t", dlProxyUrl() ? "No downloads yet" : "Home Proxy is off"));
    emp.appendChild(ce("div", "dl-empty-d", dlProxyUrl()
      ? "Open any movie or show episode and choose Download ahead. Titles download automatically while nothing is playing and stay ready on your NAS."
      : "Turn on Home Proxy in Settings > Playback to download movies and episodes ahead of time."));
    listEl.appendChild(emp);
  } else {
    DL428.items.forEach(function (it) {
      var card = ce("div", "dl-card st-" + it.state);
      var po = ce("div", "dl-poster");
      if (it.poster) {
        var im = document.createElement("img");
        im.src = it.poster;
        im.onerror = function () { po.textContent = ""; po.appendChild(placeholder(it.title)); };
        po.appendChild(im);
      } else {
        po.appendChild(placeholder(it.title));
      }
      card.appendChild(po);

      var mid = ce("div", "dl-mid");
      var tr = ce("div", "dl-title-row");
      tr.appendChild(ce("div", "dl-title", it.title));
      if (it.subtitle) tr.appendChild(ce("div", "dl-sub", it.subtitle));
      mid.appendChild(tr);

      var meta = ce("div", "dl-meta");
      meta.appendChild(ce("span", "dl-pill st-" + it.state, dlStatusText(it)));
      meta.appendChild(ce("span", "dl-detail" + (it.state === "failed" ? " err" : ""), dlDetailText(it)));
      mid.appendChild(meta);

      if (it.state === "downloading" || it.state === "waiting" || (it.state === "queued" && it.pct > 0)) {
        var prog = ce("div", "dl-prog");
        var pf = ce("div", "dl-prog-fill st-" + it.state);
        pf.style.width = Math.max(2, Math.min(100, it.pct || 0)) + "%";
        prog.appendChild(pf);
        mid.appendChild(prog);
      }
      card.appendChild(mid);

      var acts = ce("div", "dl-acts");
      var btns = [];
      function addBtn(label, cls, fn) {
        var b = ce("div", "dl-btn" + (cls ? " " + cls : ""), label);
        b._act = fn;
        acts.appendChild(b);
        btns.push(b);
      }
      if (it.state === "ready") {
        addBtn("\u25B6\u00a0 Play", "primary", function () { dlPlayItem(it); });
        addBtn("\u2715 Remove", "danger", function () { dlCancelItem(it.key, it.title, true); });
      } else if (it.state === "failed") {
        addBtn("\u21BB Retry", "primary", function () {
          dlQueueItem({ kind: it.kind, sid: it.sid, ext: it.ext, title: it.title, subtitle: it.subtitle, poster: it.poster, item_id: it.item_id, season: it.season, episode: it.episode });
        });
        addBtn("\u2715 Remove", "danger", function () { dlCancelItem(it.key, it.title, false); });
      } else {
        addBtn("\u2715 Cancel", "danger", function () { dlCancelItem(it.key, it.title, false); });
      }
      card.appendChild(acts);
      listEl.appendChild(card);
      DL428.cards.push({ el: card, btns: btns, item: it });
    });
  }
  wrap.appendChild(listEl);
  root.appendChild(wrap);

  var hint = ce("div", "dl-hint");
  hint.appendChild(ce("span", "", "\u25B2\u25BC select title     \u25C0\u25B6 choose action     OK activate     BACK return to menu"));
  hint.appendChild(ce("span", "", "Downloads pause automatically while TV is playing"));
  root.appendChild(hint);

  if (DL428.selRow >= DL428.cards.length) DL428.selRow = Math.max(0, DL428.cards.length - 1);
  if (DL428.cards.length && DL428.selBtn >= DL428.cards[DL428.selRow].btns.length) DL428.selBtn = 0;
  if (V.zone === "downloads") dlFocus();
}

function dlFocus() {
  DL428.cards.forEach(function (c, i) {
    c.el.classList.toggle("active-row", V.zone === "downloads" && i === DL428.selRow);
  });
  if (V.zone !== "downloads") { applyFocus(); return; }
  if (!DL428.cards.length) { V.zone = "nav"; applyFocus(); return; }
  var row = DL428.cards[DL428.selRow];
  if (DL428.selBtn >= row.btns.length) DL428.selBtn = row.btns.length - 1;
  setF(row.btns[DL428.selBtn]);
  var listEl = $("dl-list");
  if (listEl) {
    var top = row.el.offsetTop;
    var ty = Math.min(0, -(top - 160));
    listEl.style.transform = "translateY(" + ty + "px)";
  }
}

function dlKey(k) {
  if (!DL428.cards.length) { V.zone = "nav"; applyFocus(); return; }
  if (k === "back") { V.zone = "nav"; dlFocus(); return; }
  if (k === "up") {
    if (DL428.selRow > 0) { DL428.selRow--; DL428.selBtn = 0; dlFocus(); }
    else { V.zone = "nav"; dlFocus(); }
    return;
  }
  if (k === "down") {
    if (DL428.selRow < DL428.cards.length - 1) { DL428.selRow++; DL428.selBtn = 0; dlFocus(); }
    return;
  }
  var row = DL428.cards[DL428.selRow];
  if (k === "left") { if (DL428.selBtn > 0) { DL428.selBtn--; dlFocus(); } return; }
  if (k === "right") { if (DL428.selBtn < row.btns.length - 1) { DL428.selBtn++; dlFocus(); } return; }
  if (k === "enter") {
    var b = row.btns[DL428.selBtn];
    if (b && b._act) b._act();
  }
}

/* ================= Hook main navigation ================= */
var _buildView428 = buildView;
buildView = function (view) {
  if (view === "downloads") { showDownloads(V.zone === "downloads"); return; }
  hideDownloads();
  return _buildView428.apply(this, arguments);
};

var _refreshLocalRows428 = refreshLocalRows;
refreshLocalRows = function () {
  if (V.view === "downloads") { dlRenderPage(); return; }
  return _refreshLocalRows428.apply(this, arguments);
};

var _showSearch428 = showSearch;
showSearch = function () {
  hideDownloads();
  return _showSearch428.apply(this, arguments);
};

var _selectTab428 = selectTab;
selectTab = function (v, fromOk) {
  if (v === "downloads") { showDownloads(!!fromOk); return; }
  hideDownloads();
  return _selectTab428.apply(this, arguments);
};

var _enterContent428 = enterContent;
enterContent = function () {
  if (TAB_VIEWS[V.navIdx] === "downloads") { showDownloads(true); return; }
  return _enterContent428.apply(this, arguments);
};

var _mainKey428 = mainKey;
mainKey = function (k) {
  if (V.zone === "downloads" && V.view === "downloads") { dlKey(k); return; }
  return _mainKey428.apply(this, arguments);
};

/* ================= Details page integration (Movies & Episodes) ================= */
function dlMovieBtnLabel(st) {
  if (!st) return "\u2B07 Download ahead";
  if (st.state === "ready") return "\u2715 Remove download";
  if (st.state === "failed") return "\u21BB Retry download";
  return "\u2715 Cancel download";
}

function dlFillDetBar(bar, st) {
  bar.className = "dl-det-bar st-" + st.state;
  bar.textContent = "";
  bar.appendChild(ce("span", "dl-det-lbl", dlStatusText(st)));
  if (st.state === "downloading" || (st.state === "waiting" && st.pct > 0)) {
    var pr = ce("div", "dl-det-prog");
    var f = ce("div");
    f.style.width = Math.max(2, Math.min(100, st.pct || 0)) + "%";
    pr.appendChild(f);
    bar.appendChild(pr);
  }
  bar.appendChild(ce("span", "dl-det-info", dlDetailText(st)));
}

function dlEpPillText(st) {
  if (st.state === "ready") return "\u2713 Ready to watch";
  if (st.state === "downloading") return "\u2B07 " + Math.round(st.pct || 0) + "%" + (st.mbps > 0 ? " \u00b7 " + st.mbps.toFixed(1) + " Mbps" : "");
  if (st.state === "waiting") return "\u23F8 Waiting" + (st.pct > 0 ? " (" + Math.round(st.pct) + "%)" : "");
  if (st.state === "queued") return "\u25F7 Queued";
  return "\u2715 Failed";
}

function dlEpBtnLabel(st) {
  if (!st) return "\u2B07 Download";
  if (st.state === "ready") return "\u2715 Remove";
  if (st.state === "failed") return "\u21BB Retry";
  return "\u2715 Cancel";
}

/* Movie details: with Download ahead added, the row can run past the right edge of the 1920px screen.
   Tighten spacing / padding in small steps (text stays 28px, 26px at most). If it still cannot fit on one row
   (e.g. Resume + Start over), move the rating buttons, Download ahead and Back onto a neat second row that
   remote UP/DOWN can reach. */
function dlRowUnits(line) {
  var kids = Array.prototype.slice.call(line.el.children), units = [];
  kids.forEach(function (k) {
    if (k.classList.contains("rt-grp")) units.push({ el: k, items: Array.prototype.slice.call(k.children), rate: true });
    else if (line.items.indexOf(k) >= 0) units.push({ el: k, items: [k], rate: false });
  });
  return units;
}
function dlRowRight(line) {
  var m = 0;
  dlRowUnits(line).forEach(function (u) { m = Math.max(m, u.el.getBoundingClientRect().right); });
  return m;
}
function dlUnsplitMovieRow(line) {
  var ln = D.ln, l2 = line._dlRow2;
  if (!l2) return;
  var units = dlRowUnits(l2), anchor = line.items[line.items.length - 1] || null;
  units.forEach(function (u) { line.el.appendChild(u.el); });
  var i2 = ln.lines.indexOf(l2);
  if (i2 >= 0) {
    if (ln.li === i2) { ln.li = 0; ln.ci = Math.max(0, line.items.indexOf(l2.items[ln.ci])); }
    else if (ln.li > i2) ln.li--;
    ln.lines.splice(i2, 1);
  }
  if (l2.parentNode) l2.parentNode.removeChild(l2);
  line._dlRow2 = null;
}
function dlSplitMovieRow(line) {
  var ln = D.ln, units = dlRowUnits(line);
  var start = -1;
  units.forEach(function (u, i) { if (start < 0 && u.rate) start = i; });
  if (start < 0) units.forEach(function (u, i) { if (start < 0 && u.el.id === "dl-det-btn") start = i; });
  if (start <= 0 || start >= units.length - 1) return;
  var l2 = ce("div", "d-line dl-det-actions"), items2 = [];
  units.slice(start).forEach(function (u) { l2.appendChild(u.el); items2 = items2.concat(u.items); });
  line.el.parentNode.insertBefore(l2, line.el.nextSibling);
  line.items = line.items.filter(function (b) { return items2.indexOf(b) < 0; });
  ln.lines.splice(1, 0, { el: l2, items: items2, _dlRow2: true });
  line._dlRow2 = l2;
  if (ln.li === 0) {
    var f = line.items[ln.ci];
    if (ln.ci >= line.items.length || (f && items2.indexOf(f) >= 0)) { ln.li = 1; ln.ci = Math.max(0, items2.indexOf(f)); }
  }
}
function dlFitMovieRow(line) {
  if (!line || !line.el) return;
  dlUnsplitMovieRow(line);
  var el = line.el;
  el.classList.remove("dl-fit1", "dl-fit2", "dl-fit3");
  var lim = 1848;
  if (dlRowRight(line) <= lim) return;
  el.classList.add("dl-fit1");
  if (dlRowRight(line) <= lim) return;
  el.classList.add("dl-fit2");
  if (dlRowRight(line) <= lim) return;
  el.classList.add("dl-fit3");
  if (dlRowRight(line) <= lim) return;
  el.classList.remove("dl-fit1", "dl-fit2", "dl-fit3");
  dlSplitMovieRow(line);
}

function dlDecorateDetails() {
  var it = D.item, ln = D.ln;
  if (!it || !ln || !ln.lines.length || it.nas) return;

  if (it.t === "movies") {
    var line0 = ln.lines[0];
    var inf = line0.el.parentNode;
    var st = dlLookup("movie", it.id);
    if (st && inf) {
      var bar = ce("div", "dl-det-bar");
      bar.id = "dl-det-bar";
      dlFillDetBar(bar, st);
      inf.insertBefore(bar, line0.el);
    }
    var b = ce("div", "btn", dlMovieBtnLabel(st));
    b.id = "dl-det-btn";
    b._act = function () {
      var cur = dlLookup("movie", it.id);
      if (!cur || cur.state === "failed") {
        dlQueueItem({ kind: "movie", sid: String(it.id), ext: it.ext || "mp4", title: it.n, subtitle: "", poster: it.ic || "", item_id: String(it.id) });
      } else {
        dlCancelItem(cur.key, it.n, cur.state === "ready");
      }
    };
    /* Insert right before Back (last button) */
    var idx = Math.max(0, line0.items.length - 1);
    var ref = line0.items[idx] || null;
    if (ref) line0.el.insertBefore(b, ref); else line0.el.appendChild(b);
    line0.items.splice(idx, 0, b);
    dlFitMovieRow(line0);
    lnFocus(ln);
    return;
  }

  if (it.t === "series" && D.season && D.eps && D.eps[D.season]) {
    var eps = D.eps[D.season];
    for (var i = 0; i < eps.length; i++) {
      var e = eps[i];
      var lidx = 2 + i;
      var line = ln.lines[lidx];
      if (!line || !line.items || !line.items.length) continue;
      var epEl = line.items[0];
      var en = +(e.episode_num || i + 1);
      var epSt = dlLookup("series", e.id);
      var pill = ce("span", "dl-ep-pill" + (epSt ? " st-" + epSt.state : " hidden"), epSt ? dlEpPillText(epSt) : "");
      pill.setAttribute("data-dl-ep", String(e.id));
      var durEl = epEl.querySelector(".ed");
      if (durEl) epEl.insertBefore(pill, durEl); else epEl.appendChild(pill);

      (function (epObj, epNum) {
        var db = ce("div", "dl-ep-btn" + (epSt && epSt.state === "ready" ? " ready" : ""), dlEpBtnLabel(epSt));
        db.setAttribute("data-dl-epbtn", String(epObj.id));
        db._act = function () {
          var cur = dlLookup("series", epObj.id);
          var sub = "S" + D.season + ":E" + epNum + " " + epTitle(epObj);
          if (!cur || cur.state === "failed") {
            dlQueueItem({
              kind: "series", sid: String(epObj.id), ext: epObj.container_extension || "mp4",
              title: it.n, subtitle: sub, poster: it.ic || "",
              item_id: String(it.id), season: +D.season, episode: epNum
            });
          } else {
            dlCancelItem(cur.key, it.n + " S" + D.season + ":E" + epNum, cur.state === "ready");
          }
        };
        line.el.appendChild(db);
        line.items.push(db);
      })(e, en);
    }
  }
}

function dlRefreshDetailsInPlace() {
  var it = D.item, ln = D.ln;
  if (!it || !ln || !ln.lines.length || it.nas) return;
  if (it.t === "movies") {
    var st = dlLookup("movie", it.id);
    var btn = $("dl-det-btn");
    var nextLbl = dlMovieBtnLabel(st);
    if (btn && btn.textContent !== nextLbl) {
      btn.textContent = nextLbl;
      try { dlFitMovieRow(ln.lines[0]); lnFocus(ln); } catch (e) {}
    }
    var bar = $("dl-det-bar");
    if (st) {
      if (!bar) {
        var inf = ln.lines[0].el.parentNode;
        if (inf) {
          bar = ce("div", "dl-det-bar"); bar.id = "dl-det-bar";
          inf.insertBefore(bar, ln.lines[0].el);
        }
      }
      if (bar) dlFillDetBar(bar, st);
    } else if (bar && bar.parentNode) {
      bar.parentNode.removeChild(bar);
    }
    return;
  }
  if (it.t === "series") {
    var pills = $("d-body").querySelectorAll("[data-dl-ep]");
    for (var i = 0; i < pills.length; i++) {
      var sid = pills[i].getAttribute("data-dl-ep");
      var est = dlLookup("series", sid);
      var nc = est ? ("dl-ep-pill st-" + est.state) : "dl-ep-pill hidden";
      var nt = est ? dlEpPillText(est) : "";
      if (pills[i].className !== nc) pills[i].className = nc;
      if (pills[i].textContent !== nt) pills[i].textContent = nt;
    }
    var btns = $("d-body").querySelectorAll("[data-dl-epbtn]");
    for (var j = 0; j < btns.length; j++) {
      var sid2 = btns[j].getAttribute("data-dl-epbtn");
      var est2 = dlLookup("series", sid2);
      var bl = dlEpBtnLabel(est2);
      if (btns[j].textContent !== bl) btns[j].textContent = bl;
      var isR = !!(est2 && est2.state === "ready");
      if (btns[j].classList.contains("ready") !== isR) btns[j].classList.toggle("ready", isR);
    }
  }
}

var _renderDetails428 = renderDetails;
renderDetails = function (status) {
  _renderDetails428.apply(this, arguments);
  try { dlDecorateDetails(); } catch (e) { try { console.log("dlDecorateDetails " + e); } catch (x) {} }
};

var _openDetails428 = openDetails;
openDetails = function (item) {
  var r = _openDetails428.apply(this, arguments);
  try { dlPollNow(); } catch (e) {}
  return r;
};

/* Start polling shortly after boot */
setTimeout(function () { try { dlPollNow(); } catch (e) {} }, 1200);
