/* NickFlix 4.36.0 - unaired episodes are labelled, and a VOD start that never gets going stops with a clear error.
   1. Unaired episodes. Air dates come from TVmaze (already loaded per show by 4.24 for episode titles; its episode list
      carries "airdate"), then from the provider's get_series_info episode "info.air_date" (or releasedate). The app has no
      TMDB key. An episode whose air date is after today (TV local date) gets an "Airs Thu, Jan 1" badge, its row is dimmed,
      and OK shows "Not out yet - airs Thursday, Jan 1" with Back and Try anyway (air dates can be off, or it may already be
      out in another time zone). No known air date: the episode behaves as before.
   2. Stuck starts. A movie or episode that has not started playing and makes no progress (no playback, no bytes waiting at
      the proxy, no buffer growth) for 45 s, or keeps reconnecting without progress, stops and shows why, with Retry and Back.
      Long buffering after playback has started is left alone (the proxy-aware waits of 4.22 still apply). */
"use strict";
var NF436 = { dlg: null, sel: 0, btns: [], force: {}, t0: 0, progAt: 0, tries: 0, pct: -1, ahead: -1, timer: null, err: null, limit: 45000, px: null, pxAt: 0, diag451: false, checking: false };

/* ---------- dates ---------- */
function n436Today() { var d = new Date(); return d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate(); }
function n436Parse(s) {
  s = String(s == null ? "" : s).trim(); var m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (!m) { m = s.match(/^(\d{1,2})[.\/](\d{1,2})[.\/](\d{4})$/); if (m) m = [m[0], m[3], m[2], m[1]]; }
  if (!m) return 0;
  var y = +m[1], mo = +m[2], d = +m[3]; if (mo < 1 || mo > 12 || d < 1 || d > 31) return 0;
  return y * 10000 + mo * 100 + d;
}
function n436Date(v) { return new Date(Math.floor(v / 10000), Math.floor(v / 100) % 100 - 1, v % 100); }
var N436_WD = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"], N436_MO = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
function n436Short(v) { var d = n436Date(v); return N436_WD[d.getDay()].slice(0, 3) + ", " + N436_MO[d.getMonth()] + " " + d.getDate() + (d.getFullYear() > new Date().getFullYear() + 1 || d.getFullYear() < new Date().getFullYear() ? ", " + d.getFullYear() : ""); }
function n436Long(v) { var d = n436Date(v); return N436_WD[d.getDay()] + ", " + N436_MO[d.getMonth()] + " " + d.getDate() + (d.getFullYear() > new Date().getFullYear() + 1 || d.getFullYear() < new Date().getFullYear() ? ", " + d.getFullYear() : ""); }
/* air date of a provider episode object: TVmaze first (published schedule), then the provider */
function n436Air(e) {
  if (!e) return 0;
  var v = n436Parse(e._n436air); if (v) return v;
  var i = e.info && typeof e.info === "object" ? e.info : {};
  return n436Parse(i.air_date) || n436Parse(i.releasedate) || n436Parse(i.release_date) || n436Parse(e.air_date) || 0;
}
function n436Future(v) { return !!v && v > n436Today(); }
function n436EpObj(id) {
  if (typeof D === "undefined" || !D.eps) return null;
  for (var s in D.eps) { var a = D.eps[s] || []; for (var i = 0; i < a.length; i++) if (String(a[i].id) === String(id)) return a[i]; }
  return null;
}
/* TVmaze air date from the cached show entry, for episodes played without the details list (Continue Watching) */
function n436CachedAir(it, s, e, id) {
  try {
    var ep = n436EpObj(id); if (ep) { var a = n436Air(ep); if (a) return a; }
    if (typeof n4ShowKey === "function") {
      var all = lsGet("nf_tvm4", {}) || {}, c = all[n4ShowKey(it)];
      if (c && c.eps && c.eps[(+s) + ":" + (+e)]) { var t = n436Parse(c.eps[(+s) + ":" + (+e)][2]); if (t) return t; }
    }
    var si = lsGet("nf_si5", {}) || {}, cc = si[String(it.id)];
    if (cc && cc.r && cc.r.episodes) { var L = cc.r.episodes[String(+s)] || []; for (var k = 0; k < L.length; k++) if (String(L[k].id) === String(id)) return n436Air(L[k]); }
  } catch (x) {}
  return 0;
}

/* ---------- episode list: badge + dim ---------- */
var _renderDetails436 = renderDetails;
renderDetails = function () {
  var r = _renderDetails436.apply(this, arguments);
  try { n436MarkRows(); } catch (e) { try { console.log("n436 " + e); } catch (x) {} }
  return r;
};
function n436MarkRows() {
  if (typeof D === "undefined" || !D.open || !D.item || D.item.t !== "series" || !D.season) return;
  var eps = D.eps[D.season] || [], rows = $("d-body").querySelectorAll(".ep"), n = 0;
  for (var i = 0; i < rows.length && i < eps.length; i++) {
    var row = rows[i]; if (row.classList.contains("n5-gep")) continue;
    var old = row.querySelector(".n436-badge"); if (old) old.parentNode.removeChild(old);
    row.classList.remove("n436-soon");
    var v = n436Air(eps[i]); if (!n436Future(v)) continue;
    row.classList.add("n436-soon");
    var b = ce("span", "n436-badge", "Airs " + n436Short(v)); b.setAttribute("data-air", String(v));
    var du = row.querySelector(".ed"); if (du) row.insertBefore(b, du); else row.appendChild(b);
    n++;
  }
  var eh = $("d-body").querySelector(".d-eps-h");
  if (eh) { var on = eh.querySelector(".n436-h"); if (on) on.parentNode.removeChild(on); if (n) eh.appendChild(ce("span", "n436-h", "  \u00B7  " + n + " not out yet")); }
}

/* ---------- OK on an unaired episode ---------- */
var _playFlat436 = playFlat;
playFlat = function (i, resumeMs) {
  try {
    var e = D.flat[i];
    if (e && D.item && D.item.t === "series" && !(typeof isNas === "function" && isNas(D.item))) {
      var key = String(e.id);
      if (NF436.force[key]) { delete NF436.force[key]; }
      else {
        var ep = n436EpObj(e.id), v = ep ? n436Air(ep) : n436CachedAir(D.item, e.s, e.e, e.id);
        if (n436Future(v)) { n436Ask(i, resumeMs, e, v); return; }
      }
    }
  } catch (x) {}
  return _playFlat436.apply(this, arguments);
};
var _resumeItem436 = resumeItem;
resumeItem = function (it) {
  try {
    var ps = it && it._resume;
    if (it && it.t === "series" && ps && ps.ep && ps.ep.id && !ps.ep.next && !(typeof isNas === "function" && isNas(it))) {
      var key = String(ps.ep.id);
      if (!NF436.force[key]) {
        var v = n436CachedAir(it, ps.ep.s, ps.ep.e, ps.ep.id);
        if (n436Future(v)) {
          n436Dialog({ kind: "soon", title: "Not out yet \u2014 airs " + n436Long(v),
            sub: it.n + "  \u00B7  S" + ps.ep.s + ":E" + ps.ep.e + (ps.ep.title ? "  " + ps.ep.title : ""),
            note: "This episode hasn't aired yet. Air dates can be off, or it may already be out somewhere else.",
            btns: [{ t: "Back", f: function () { n436Close(); } }, { t: "Try anyway", f: function () { n436Close(); NF436.force[key] = 1; resumeItem(it); } }], sel: 0 });
          return;
        }
      }
    }
  } catch (x) {}
  return _resumeItem436.apply(this, arguments);
};
function n436Ask(i, resumeMs, e, v) {
  n436Dialog({ kind: "soon", title: "Not out yet \u2014 airs " + n436Long(v),
    sub: (D.item ? D.item.n + "  \u00B7  " : "") + "S" + e.s + ":E" + e.e + (e.title && !/^Episode \d+$/.test(e.title) ? "  " + e.title : ""),
    note: "This episode hasn't aired yet. Air dates can be off, or it may already be out somewhere else.",
    btns: [{ t: "Back", f: function () { n436Close(); } }, { t: "Try anyway", f: function () { n436Close(); NF436.force[String(e.id)] = 1; playFlat(i, resumeMs); } }], sel: 0 });
}

/* ---------- dialog ---------- */
function n436Dialog(o) {
  n436Close();
  var el = document.createElement("div"); el.id = "nf436-dlg"; el.className = "k-" + o.kind;
  var card = ce("div", "n436-card");
  card.appendChild(ce("div", "n436-title", o.title));
  if (o.sub) card.appendChild(ce("div", "n436-sub", o.sub));
  if (o.note) card.appendChild(ce("div", "n436-note", o.note));
  var row = ce("div", "n436-btns");
  o.btns.forEach(function (b) { var x = ce("div", "btn n436-btn", b.t); x._act = b.f; row.appendChild(x); });
  card.appendChild(row);
  card.appendChild(ce("div", "n436-hint", "\u25C0 \u25B6  choose      OK  select      BACK  close"));
  el.appendChild(card); document.body.appendChild(el);
  NF436.dlg = el; NF436.btns = o.btns; NF436.sel = o.sel || 0; n436Paint();
}
function n436Paint() {
  if (!NF436.dlg) return;
  var bs = NF436.dlg.querySelectorAll(".n436-btn");
  for (var i = 0; i < bs.length; i++) bs[i].classList.toggle("f", i === NF436.sel);
}
function n436Close() { if (NF436.dlg && NF436.dlg.parentNode) NF436.dlg.parentNode.removeChild(NF436.dlg); NF436.dlg = null; NF436.btns = []; }
function n436KeyCode(e) {
  var c = e.keyCode || e.which;
  var map = { 37: "left", 38: "up", 39: "right", 40: "down", 13: "enter", 10009: "back", 27: "back", 8: "back" };
  if (map[c]) return map[c];
  return { ArrowLeft: "left", ArrowRight: "right", ArrowUp: "up", ArrowDown: "down", Enter: "enter", Escape: "back", GoBack: "back", Back: "back", XF86Back: "back" }[e.key] || null;
}
window.nf436Key = function (e) {
  if (!NF436.dlg) return;
  var k = n436KeyCode(e);
  e.preventDefault(); e.stopPropagation(); if (e.stopImmediatePropagation) e.stopImmediatePropagation();
  if (!k) return;
  if (k === "left" || k === "up") { NF436.sel = Math.max(0, NF436.sel - 1); n436Paint(); }
  else if (k === "right" || k === "down") { NF436.sel = Math.min(NF436.btns.length - 1, NF436.sel + 1); n436Paint(); }
  else if (k === "enter") { var b = NF436.btns[NF436.sel]; if (b) b.f(); }
  else if (k === "back") { if (NF436.err) n436ErrBack(); else n436Close(); }
};

/* ---------- stuck VOD start ---------- */
function n436BufPct() {
  var s = ($("osd-status") || {}).textContent || "", m = s.match(/(?:buffer|Buffer)[^0-9%]*(\d{1,3})%/);
  return m ? +m[1] : -1;
}
function n436Reset() {
  NF436.t0 = NF436.progAt = Date.now(); NF436.tries = 0; NF436.pct = -1; NF436.ahead = -1; NF436.diag451 = false; NF436.checking = false;
}
var _startPlayback436 = startPlayback;
startPlayback = function () {
  var r = _startPlayback436.apply(this, arguments);
  n436Reset();
  if (!NF436.timer) NF436.timer = setInterval(n436Tick, 2000);
  return r;
};
var _closePlayer436 = closePlayer;
closePlayer = function () { if (NF436.err) { NF436.err = null; n436Close(); } return _closePlayer436.apply(this, arguments); };
function n436ProxyVod(s) {
  if (!s || !s.vod || !P.curURL) return null;
  try { if (typeof n3File === "function" && s.vod.file && s.vod.file !== n3File(P.curURL)) return null; } catch (e) {}
  return s.vod;
}
function n436Tick() {
  try {
    if (!P.open || !P.vod || NF436.err || P.started) return;
    if (P.dead) { if (typeof NF423 === "object" && NF423 && NF423.missing) return; n436GiveUp(null, true); return; }   /* the player already gave up before starting: explain why */
    if (typeof NF423 === "object" && NF423 && (NF423.missing || (NF423.res && NF423.res.on))) { NF436.progAt = Date.now(); return; }
    var now = Date.now(), prog = false;
    if ((PB.tries || 0) < NF436.tries) NF436.progAt = now;   // tries reset = a fresh attempt that got somewhere
    NF436.tries = PB.tries || 0;
    var pct = n436BufPct(); if (pct > NF436.pct && pct > 0) { NF436.pct = pct; prog = true; }
    var sp = typeof NF422 === "object" && NF422.sp && NF422.sp.px && now - NF422.sp.pxAt < 8000 ? NF422.sp.px : null;
    var px = sp || (NF436.px && now - NF436.pxAt < 8000 ? NF436.px : null);
    var v = n436ProxyVod(px);
    if (v) {
      var ahead = +v.ahead_mb || 0;
      if (ahead > NF436.ahead + 0.2 && NF436.ahead >= 0) prog = true;
      if (ahead > NF436.ahead) NF436.ahead = ahead;
      if ((+v.intake_mbps || 0) > 0.2) prog = true;
      if (v.state === "full" && ahead > 0) prog = true;
    }
    if (prog) NF436.progAt = now;
    var idle = now - NF436.progAt, total = now - NF436.t0;
    if (idle >= NF436.limit || (NF436.tries >= 3 && idle >= 20000 && total >= 30000)) n436GiveUp(px);
    else if (!sp && typeof nf422PxStatus === "function" && pxIsOurs(P.curURL || "")) nf422PxStatus(function (s) { if (s) { NF436.px = s; NF436.pxAt = Date.now(); } });
  } catch (e) { try { console.log("n436Tick " + e); } catch (x) {} }
}
function n436CurAir() {
  try {
    if (!P.ep || !P.item) return 0;
    return n436CachedAir(P.item, P.ep.s, P.ep.e, P.ep.id);
  } catch (e) { return 0; }
}
function n436Reason(px, diag) {
  var air = n436CurAir(), v = n436ProxyVod(px), file = "";
  try { file = typeof n3File === "function" ? n3File(P.curURL || (P.urls && P.urls[P.ui]) || "") : ""; } catch (e) {}
  var missing = (v && (v.state === "missing" || v.missing)) || (px && Array.isArray(px.missing) && file && px.missing.indexOf(file) >= 0);
  var txt = (diag || []).join("\n");
  var rd451 = /451/.test(txt) && /debrid/i.test(txt);
  if (n436Future(air)) return { t: "This episode may not be released yet (airs " + n436Long(air) + ")", n: "The provider lists it, but it wouldn't start. It may be a placeholder until the episode airs." };
    if (px && px.jake_rdonly && px.jake_rdonly.blocked) { var _rid = (String(px.jake_rdonly.path || "").match(/\/([^\/]+)$/) || [])[1] || ""; if (!_rid || String((P && P.curURL) || "").indexOf(_rid) >= 0) return { t: "Not available on Real-Debrid right now", n: "Debrid only is on (Settings > Playback), so the IPTV provider was not used." }; }
  if (px && px.jake_wifi && px.jake_wifi.too_large) { var _jid = (String(px.jake_wifi.path || "").match(/\/([^\/]+)$/) || [])[1] || ""; if (!_jid || String((P && P.curURL) || "").indexOf(_jid) >= 0) return { t: "This title's only source is too large for this TV", n: "Real-Debrid refused the smaller copies, and the remaining source is about " + (px.jake_wifi.mbps || "?") + " Mbps." }; }
  if (missing) return { t: "Source unavailable from provider", n: "The provider has no playable file for this title right now." };
  if (rd451 && v && v.source === "upstream") return { t: "Real-Debrid blocked this title", n: "Real-Debrid refused the copies it found, and the provider's copy didn't start either." };
  if (rd451) return { t: "Real-Debrid blocked this title", n: "Real-Debrid refused the copies it found for this title." };
  if (px && px.debrid && px.debrid.enabled && v && v.source === "upstream" && /no playable Real-Debrid/.test(txt)) return { t: "Source unavailable from provider", n: "Real-Debrid had no playable copy, and the provider's copy didn't start." };
  return { t: "This title isn't starting", n: "No video arrived after several tries. The source may be unavailable from the provider" + (P.ep ? ", or the episode may not be released yet" : "") + "." };
}
function n436GiveUp(px, wasDead) {
  if (NF436.checking || !P.open || P.started || NF436.err) return;
  NF436.checking = true;
  var base = ""; try { base = nf422PxBase(); } catch (e) {}
  var done = function (diag, st) {
    NF436.checking = false;
    if (!P.open || P.started || NF436.err) return;
    if (P.dead && !wasDead) return;
    var why = n436Reason(st || px, diag);
    var tries = PB.tries || 0, secs = Math.round((Date.now() - NF436.t0) / 1000);
    try { pdiag("stuck-start", secs + "s tries " + tries + " " + why.t); } catch (e) {}
    ++PB.gen; clearTimeout(PB.rcT); clearTimeout(PB.prepT); stopMedia(); pbBadge(""); PB.tries = 0; P.dead = true;
    try { osd("", "", false); } catch (e3) {}   /* hide the player's own "Playback stopped" text under the dialog */
    try { spStop(); } catch (e2) {}
    NF436.err = why;
    var sub = String(P.title || "");
    n436Dialog({ kind: "err", title: why.t, sub: sub, note: why.n + "  (stopped after " + secs + " s" + (tries ? ", " + tries + " reconnect" + (tries === 1 ? "" : "s") : "") + ")",
      btns: [{ t: "Retry", f: n436Retry }, { t: "Back", f: n436ErrBack }], sel: 0 });
  };
  if (base && typeof pxIsOurs === "function" && pxIsOurs(P.curURL || "")) {
    getJSON(base + "/status", 2500).then(function (st) {
      getJSON(base + "/diag", 2500).then(function (d) { done((d && d.events) || [], st); }, function () { done([], st); });
    }, function () { done([], px); });
  } else done([], px);
}
function n436Retry() {
  n436Close(); NF436.err = null; if (!P.open) return;
  P.dead = false; PB.tries = 0; n436Reset();
  pbBadge(""); playURL(P.urls[P.ui || 0]); spKick();
}
function n436ErrBack() { NF436.err = null; n436Close(); closePlayer(); }
