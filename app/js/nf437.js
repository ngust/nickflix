/* NickFlix 4.37.0: multi-TV device identity, slot arbitration + RD handoff, Tizen < 3 low-power mode */
"use strict";
var NF437 = {
  dev: "",
  tizenVer: 0,
  lowPower: false,
  pollT: null,
  ackSeq: 0,
  switching: false,
  busyMsg: "Unavailable while the other TV is using the connection"
};

function nf437DetectTizen() {
  var v = 0;
  try {
    if (window.webapis && webapis.tvinfo && typeof webapis.tvinfo.getVersion === "function") {
      var s = String(webapis.tvinfo.getVersion() || "");
      var m = s.match(/(\d+(?:\.\d+)?)/);
      if (m) v = parseFloat(m[1]);
    }
  } catch (e) {}
  if (!v) {
    try {
      var ua = String((navigator && navigator.userAgent) || "");
      var m2 = ua.match(/Tizen[\s/]+(\d+(?:\.\d+)?)/i);
      if (m2) v = parseFloat(m2[1]);
    } catch (e2) {}
  }
  NF437.tizenVer = v || 0;
  NF437.lowPower = !!(window.NF_TIZEN24_BUILD || (v > 0 && v < 3));
  try {
    if (NF437.lowPower && document.documentElement && document.documentElement.className.indexOf("nf-lowpower") < 0) {
      document.documentElement.className = (document.documentElement.className ? document.documentElement.className + " " : "") + "nf-lowpower";
    }
  } catch (e3) {}
}

function nf437Dev() {
  if (NF437.dev) return NF437.dev;
  try {
    if (window.NF_CONFIG && NF_CONFIG.deviceId) { NF437.dev = String(NF_CONFIG.deviceId); return NF437.dev; }
  } catch (e) {}
  try {
    var saved = typeof lsGet === "function" ? lsGet("nf_device_id", "") : "";
    if (saved) { NF437.dev = String(saved); return NF437.dev; }
  } catch (e2) {}
  if (window.NF_TIZEN24_BUILD || (NF437.tizenVer > 0 && NF437.tizenVer < 3)) {
    NF437.dev = "jake";
  } else {
    NF437.dev = "main";
  }
  return NF437.dev;
}

function nf437IsSecondary() {
  var d = nf437Dev().toLowerCase();
  return d !== "" && d !== "main" && d !== "primary";
}

function nf437AddDev(url) {
  var d = nf437Dev();
  if (!url || !d || !nf437IsSecondary()) return url;
  if (/[?&]nfdev=/.test(url)) return url;
  return url + (url.indexOf("?") >= 0 ? "&" : "?") + "nfdev=" + encodeURIComponent(d);
}

function nf437ShowBusy(msg) {
  var m = msg || NF437.busyMsg;
  if (!P || !P.open) return;
  NF437.switching = false;
  try {
    if (typeof PB !== "undefined") { ++PB.gen; clearTimeout(PB.rcT); clearTimeout(PB.prepT); PB.tries = 0; }
    if (typeof stopMedia === "function") stopMedia();
    if (typeof pbBadge === "function") pbBadge("");
    P.dead = true;
    if (typeof osd === "function") osd("", "", false);
    if (typeof spStop === "function") spStop();
    if (typeof NF436 !== "undefined") NF436.err = { t: m, n: "Live TV and provider streams are limited to one TV at a time." };
    if (typeof n436Dialog === "function") {
      n436Dialog({
        kind: "err",
        title: m,
        sub: String(P.title || ""),
        note: "Live TV and provider-only streams can only play on one TV at a time. Try again once the other TV finishes.",
        btns: [
          { t: "Retry", f: function () { if (typeof n436Retry === "function") n436Retry(); } },
          { t: "Back", f: function () { if (typeof n436ErrBack === "function") n436ErrBack(); } }
        ],
        sel: 0
      });
    } else if (typeof osd === "function") {
      osd(m, "OK  try again      BACK  exit", true);
    }
  } catch (e) {}
}

function nf437HandleSlot(st) {
  if (!st || !P || !P.open) return;
  var ho = st.handoff;
  if (ho && ho.seq && ho.seq > NF437.ackSeq) {
    NF437.ackSeq = ho.seq;
    var base = "";
    try { base = nf422PxBase(); } catch (e) {}
    if (base) {
      try { getJSON(base + "/slot?nfdev=" + encodeURIComponent(nf437Dev()) + "&ack=" + ho.seq, 2500); } catch (e2) {}
    }
    if (ho.mode === "reopen_rd" && P.vod) {
      var at = 0;
      try {
        if (P.useAV && window.webapis && webapis.avplay) at = webapis.avplay.getCurrentTime() || 0;
        else if (typeof $ === "function" && $("video")) at = ($("video").currentTime || 0) * 1000;
      } catch (e3) {}
      if (!(at > 0) && typeof PB !== "undefined" && PB.goodT > 0) at = PB.goodT;
      if (at > 0) P.resume = Math.max(0, at - 1500);
      NF437.switching = true;
      try {
        if (typeof pdiag === "function") pdiag("rd-handoff", Math.round((P.resume || 0) / 1000) + "s");
        if (typeof PB !== "undefined") { ++PB.gen; clearTimeout(PB.rcT); clearTimeout(PB.prepT); PB.tries = 0; }
        if (typeof stopMedia === "function") stopMedia();
        if (typeof pbBadge === "function") pbBadge("Switching stream\u2026");
        setTimeout(function () {
          NF437.switching = false;
          if (P && P.open && typeof playURL === "function") playURL(P.urls[P.ui || 0]);
        }, 250);
      } catch (e4) { NF437.switching = false; }
      return;
    }
    if (ho.mode === "unavailable") {
      nf437ShowBusy(ho.message || NF437.busyMsg);
      return;
    }
  }
  if (st.denied && st.denied.reason === "slot_busy" && (!P.started || P.dead)) {
    nf437ShowBusy(st.denied.message || NF437.busyMsg);
  }
}

function nf437PollSlot(cb) {
  if (!nf437IsSecondary() || !P || !P.open) { if (cb) cb(null); return; }
  var base = "";
  try { base = nf422PxBase(); } catch (e) {}
  if (!base || typeof getJSON !== "function") { if (cb) cb(null); return; }
  getJSON(base + "/slot?nfdev=" + encodeURIComponent(nf437Dev()), 2500).then(function (st) {
    nf437HandleSlot(st);
    if (cb) cb(st);
  }, function () {
    if (cb) cb(null);
  });
}

function nf437StartPoll() {
  nf437StopPoll();
  if (!nf437IsSecondary()) return;
  NF437.pollT = setInterval(function () {
    if (!P || !P.open) { nf437StopPoll(); return; }
    nf437PollSlot();
  }, 2500);
}

function nf437StopPoll() {
  if (NF437.pollT) { clearInterval(NF437.pollT); NF437.pollT = null; }
}

nf437DetectTizen();

/* Wrap pxRewrite to attach nfdev on secondary TVs */
if (typeof pxRewrite === "function") {
  var _pxRewrite437 = pxRewrite;
  pxRewrite = function (url) {
    var out = _pxRewrite437.apply(this, arguments);
    if (typeof pxIsOurs === "function" && pxIsOurs(out)) return nf437AddDev(out);
    return out;
  };
}

/* Wrap bkReq so secondary TVs use their own isolated NAS backup namespace */
if (typeof bkReq === "function") {
  var _bkReq437 = bkReq;
  bkReq = function (method, path, body, cb) {
    var p = nf437IsSecondary() ? nf437AddDev(path) : path;
    return _bkReq437.call(this, method, p, body, cb);
  };
}

/* Wrap playURL & closePlayer to manage slot polling */
if (typeof playURL === "function") {
  var _playURL437 = playURL;
  playURL = function () {
    var r = _playURL437.apply(this, arguments);
    if (nf437IsSecondary()) nf437StartPoll();
    return r;
  };
}
if (typeof closePlayer === "function") {
  var _closePlayer437 = closePlayer;
  closePlayer = function () {
    nf437StopPoll();
    NF437.switching = false;
    return _closePlayer437.apply(this, arguments);
  };
}

/* Wrap pbTrouble so secondary TVs immediately check /slot for handoff or slot_busy instead of looping */
if (typeof pbTrouble === "function") {
  var _pbTrouble437 = pbTrouble;
  pbTrouble = function (kind, why) {
    if (NF437.switching) return;
    if (nf437IsSecondary() && P && P.open && typeof pxIsOurs === "function" && pxIsOurs(P.curURL || "")) {
      var args = arguments, self = this;
      nf437PollSlot(function (st) {
        if (!P || !P.open || P.dead || NF437.switching) return;
        if (st && ((st.handoff && (st.handoff.mode === "reopen_rd" || st.handoff.mode === "unavailable")) || (st.denied && st.denied.reason === "slot_busy"))) {
          return;
        }
        _pbTrouble437.apply(self, args);
      });
      return;
    }
    return _pbTrouble437.apply(this, arguments);
  };
  playFailed = function (why) { pbTrouble("error", why); };
}

/* Hook n436Reason so stuck-start dialog also reports slot_busy clearly */
if (typeof n436Reason === "function") {
  var _n436Reason437 = n436Reason;
  n436Reason = function (px, diag) {
    try {
      if (nf437IsSecondary() && px && px.arbitration && px.arbitration.slot_busy) {
        return { t: NF437.busyMsg, n: "Live TV and provider-only streams can only play on one TV at a time." };
      }
    } catch (e) {}
    return _n436Reason437.apply(this, arguments);
  };
}

/* ---------- 4.37.1: Jake's TV - profile "Jake" with Kids content ON, auto-selected ---------- */
function nf437JakeProfile() {
  if (!window.NF_TIZEN24_BUILD) return;
  try {
    if (typeof profiles === "undefined" || !profiles || !profiles.list) return;
    var jake = null, i;
    for (i = 0; i < profiles.list.length; i++) if (/^jake$/i.test(profiles.list[i].name)) { jake = profiles.list[i]; break; }
    if (!jake && typeof createProfile === "function") jake = createProfile("Jake", 2);
    if (!jake) return;
    var changed = false;
    var whoOpen = false;
    try { whoOpen = typeof WH !== "undefined" && OV.stack.indexOf(WH) >= 0 && !WH.manage; } catch (eW) {}
    if (!PF || PF.id !== jake.id || whoOpen) {
      if (typeof chooseProfile === "function" && typeof WH !== "undefined") chooseProfile(jake.id);
      else if (typeof loadProfile === "function") loadProfile(jake.id);
      changed = true;
      try { $("nav-av").src = avatarSrc(PF.av); $("nav-name").textContent = PF.name; } catch (e0) {}
    }
    if (PD && PD.st && PD.st.kids !== true) {
      PD.st.kids = true; changed = true;
      try { savePD(true); } catch (e1) {}
    }
    if (profiles.last !== jake.id) { profiles.last = jake.id; saveProfiles(); }
    if (changed) {
      try { if (typeof startMain === "function" && typeof booted !== "undefined" && booted && !(typeof P !== "undefined" && P.open)) startMain(); } catch (e2) {}
      try { if (window._t24Diag) _t24Diag("jake-profile active=" + (PF && PF.name) + " kids=" + !!(PD && PD.st && PD.st.kids) + " list=" + profiles.list.map(function (p) { return p.name; }).join("/")); } catch (e3) {}
    }
  } catch (e) {}
}
if (window.NF_TIZEN24_BUILD) {
  nf437JakeProfile();
  /* the NAS/TV-file auto-restore can reload the page shortly after boot; keep checking for a while */
  var _jk = 0, _jkT = setInterval(function () { nf437JakeProfile(); if (++_jk >= 20) clearInterval(_jkT); }, 1500);
}

/* 4.37.1: Jake's TV (Tizen 2.4) - start VOD sooner. The proxy path raised the start buffer to 24 s (resume 32 s),
   which made shows slow to start on the old TV. Use a small start cushion there; the proxy keeps reading ahead on disk. */
if (window.NF_TIZEN24_BUILD && typeof pbBufFor === "function") {
  var pbBufFor4371 = pbBufFor;
  pbBufFor = function (live) {
    var o = pbBufFor4371(live);
    if (!live) { o.play = Math.min(o.play, 6); o.resume = Math.min(o.resume, 8); o.to = Math.min(o.to, 20); }
    return o;
  };
}

/* 4.37.1: Jake's TV - fewer DOM nodes and less work per key.
   Row windows keep 1 card before / 2 after the visible ones (was 3 / 5), and only rows r-1..r+2 stay rendered (was r-2..r+3).
   Same layout: the extra cards were off-screen. */
if (window.NF_TIZEN24_BUILD && typeof renderWindow === "function") {
  renderWindow = function (row) {
    var K = row.K, n = row.items.length;
    if (row.kind === "t" || row.kind === "e") row.off = Math.min(row.off, Math.max(0, n - K.vis));
    var lo = Math.max(0, row.off - 1), hi = Math.min(n - 1, row.off + K.vis + 2), k;
    for (k in row.rendered) { k = +k; if (k < lo || k > hi) { var e = row.rendered[k]; if (e.parentNode) e.parentNode.removeChild(e); delete row.rendered[k]; } }
    var frag = document.createDocumentFragment();
    for (k = lo; k <= hi; k++) if (!row.rendered[k]) { var c = anyCard(row, row.items[k], k); row.rendered[k] = c; frag.appendChild(c); }
    row.track.appendChild(frag);
    row.lo = lo; row.hi = hi;
    row.track.style.transform = "translateX(" + (-row.off * K.pitch) + "px)";
  };
}
if (window.NF_TIZEN24_BUILD && typeof ensureRows === "function") {
  var ensureRows4371 = ensureRows;
  ensureRows = function () {
    var rows = V.rows, r = V.r, i;
    for (i = 0; i < rows.length; i++) {
      var row = rows[i];
      if ((i < r - 1 || i > r + 2) && row.hi >= row.lo) clearRow(row);
    }
    return ensureRows4371.apply(this, arguments);
  };
}
/* hero backdrop: load after focus settles so a big image decode does not delay the key */
if (window.NF_TIZEN24_BUILD && typeof setHeroBg === "function") {
  var setHeroBg4371 = setHeroBg, heroBgT = null, heroBgWant = null;
  setHeroBg = function (src) {
    heroBgWant = src;
    clearTimeout(heroBgT);
    heroBgT = setTimeout(function () { heroBgT = null; try { setHeroBg4371(heroBgWant); } catch (e) {} }, 220);
  };
}

/* 4.37.1: report which rows are on screen, so the TV can confirm Jake curation without the camera */
if (window.NF_TIZEN24_BUILD) {
  var _jrN = 0;
  var _jrT = setInterval(function () {
    _jrN++;
    try {
      if (window._t24Diag && typeof V !== "undefined" && V.rows) {
        var names = V.rows.slice(0, 8).map(function (r) { return (r.spec && r.spec.title) || "?"; }).join(" | ");
        _t24Diag("jake-rows view=" + V.view + " n=" + V.rows.length + " prof=" + ((typeof PF !== "undefined" && PF && PF.name) || "?") + " " + names);
      }
    } catch (e) {}
    if (_jrN >= 8) clearInterval(_jrT);
  }, 6000);
}
