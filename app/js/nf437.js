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
    /* 4.38.3 Tizen 2.4: a VOD that fails before it starts must show Retry/Back immediately.
       AVPlay can block the JS thread afterwards, so the 15 s timer never gets to run. */
    try {
      if (window.NF_TIZEN24_BUILD && P && P.open && P.vod && !P.started && !(typeof NF436 === "object" && NF436 && NF436.err)) {
        var rdOnly = false;
        try { rdOnly = typeof nfJakeRdOnly === "function" && nfJakeRdOnly(); } catch (eR) {}
        var whyD = rdOnly
          ? { t: "Not available on Real-Debrid right now", n: "Debrid only is on (Settings > Playback), so the IPTV provider was not used." }
          : { t: "This title isn't starting", n: "No video arrived. The source may be unavailable." };
        ++PB.gen; clearTimeout(PB.rcT); clearTimeout(PB.prepT); stopMedia(); pbBadge(""); PB.tries = 0; P.dead = true;
        try { osd("", "", false); } catch (e3) {}
        NF436.err = whyD;
        if (typeof n436Dialog === "function") n436Dialog({ kind: "err", title: whyD.t, sub: String(P.title || ""), note: whyD.n, btns: [{ t: "Retry", f: function () { if (typeof n436Retry === "function") n436Retry(); } }, { t: "Back", f: function () { if (typeof n436ErrBack === "function") n436ErrBack(); } }], sel: 0 });
        return;
      }
    } catch (eF) {}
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

/* 4.38.0: Jake's TV (Tizen 2.4) lite render path.
   Same visual layout, far cheaper per key:
   - Only visible cards + 1 on each side per row (lo = off-1, hi = off+vis).
   - Only rows r-1..r+1 stay rendered; ensureRowsSoon debounced to 240ms after key idle.
   - Hide #hero when scrolled into rows (ty < -60) so hero never paints or overlaps behind #nav.
   - Skip #hero-bg while in rows and debounce 450ms after key idle.
   - 15s VOD stuck-start guard with Retry/Back dialog instead of sitting at 0 for 90s. */
if (window.NF_TIZEN24_BUILD && typeof renderWindow === "function") {
  renderWindow = function (row) {
    var K = row.K, n = row.items.length;
    if (row.kind === "t" || row.kind === "e") row.off = Math.min(row.off, Math.max(0, n - K.vis));
    var lo = Math.max(0, row.off - 1), hi = Math.min(n - 1, row.off + K.vis), k;
    for (k in row.rendered) {
      k = +k;
      if (k < lo || k > hi) {
        var e = row.rendered[k];
        if (e.parentNode) e.parentNode.removeChild(e);
        delete row.rendered[k];
      }
    }
    var frag = null;
    for (k = lo; k <= hi; k++) {
      if (!row.rendered[k]) {
        if (!frag) frag = document.createDocumentFragment();
        var c = anyCard(row, row.items[k], k);
        row.rendered[k] = c;
        frag.appendChild(c);
      }
    }
    if (frag) row.track.appendChild(frag);
    row.lo = lo; row.hi = hi;
    var tx = "translateX(" + (-row.off * K.pitch) + "px)";
    row.track.style.webkitTransform = tx;
    row.track.style.transform = tx;
  };
}
if (window.NF_TIZEN24_BUILD && typeof ensureRows === "function") {
  var ensureRows438 = ensureRows;
  ensureRows = function () {
    var rows = V.rows, r = V.r, i;
    for (i = 0; i < rows.length; i++) {
      var row = rows[i];
      if ((i < r - 1 || i > r + 1) && row.hi >= row.lo) clearRow(row);
    }
    return ensureRows438.apply(this, arguments);
  };
}
if (window.NF_TIZEN24_BUILD && typeof ensureRowsSoon === "function") {
  var _erT438 = null;
  ensureRowsSoon = function () {
    clearTimeout(_erT438);
    _erT438 = setTimeout(function () {
      _erT438 = null;
      if (Date.now() - (window._t24LastKey || 0) < 700) { ensureRowsSoon(); return; }
      ensureRows();
    }, 850);
  };
}
if (window.NF_TIZEN24_BUILD && typeof updateScroll === "function") {
  var updateScroll438 = updateScroll;
  updateScroll = function () {
    var r = updateScroll438.apply(this, arguments);
    try {
      var ty = 0;
      if (V.zone === "rows" && V.rows.length) {
        var row = V.rows[V.r];
        ty = Math.min(0, -(row.top - 120 - (V.view === "live" ? 84 : 0)));
      }
      var sc = $("scroller");
      if (sc) sc.style.webkitTransform = "translateY(" + ty + "px)";
      var h = $("hero");
      if (h && !h.classList.contains("hidden")) {
        var wantVis = ty < -60 ? "hidden" : "";
        if (h.style.visibility !== wantVis) h.style.visibility = wantVis;
      }
      if (V.rows && V.rows.length) {
        var hideAbove = (V.zone === "rows" && ty < -20) ? V.r : -1;
        for (var ri = 0; ri < V.rows.length; ri++) {
          var rowEl = V.rows[ri] && V.rows[ri].el;
          if (!rowEl) continue;
          var rVis = (hideAbove >= 0 && ri < hideAbove) ? "hidden" : "";
          if (rowEl.style.visibility !== rVis) rowEl.style.visibility = rVis;
        }
      }
    } catch (e) {}
    return r;
  };
}
if (window.NF_TIZEN24_BUILD && typeof setHeroBg === "function") {
  var setHeroBg438 = setHeroBg, heroBgT = null, heroBgWant = null;
  setHeroBg = function (src) {
    heroBgWant = src;
    clearTimeout(heroBgT);
    if (typeof V !== "undefined" && V && V.zone === "rows") return;
    heroBgT = setTimeout(function () {
      heroBgT = null;
      if (typeof V !== "undefined" && V && V.zone === "rows") return;
      if (Date.now() - (window._t24LastKey || 0) < 250) { setHeroBg(heroBgWant); return; }
      try { setHeroBg438(heroBgWant); } catch (e) {}
    }, 450);
  };
}

/* 4.38.0: 15s VOD startup timeout on Tizen 2.4 with clear Retry/Back instead of sitting at 0 for 90s */
if (window.NF_TIZEN24_BUILD && typeof NF436 === "object" && NF436) {
  NF436.limit = 15000;
  setInterval(function () {
    try {
      if (!P || !P.open || !P.vod || P.started || NF436.err || NF436.checking) return;
      if (!NF436.t0) return;
      var elapsed = Date.now() - NF436.t0;
      if (elapsed < 16000) return;
      var t = 0;
      try { if (P.useAV && window.webapis && webapis.avplay) t = webapis.avplay.getCurrentTime() || 0; } catch (e1) {}
      if (t <= 0 && (Date.now() - (NF436.progAt || NF436.t0) >= 12000 || elapsed >= 22000)) {
        if (typeof n436GiveUp === "function") n436GiveUp(NF436.px || null, false);
      }
    } catch (e) {}
  }, 2000);
}

/* 4.38.0: lightweight one-shot bootstate + per-view jake-rows diag (no endless polling) */
if (window.NF_TIZEN24_BUILD) {
  setTimeout(function () {
    try {
      if (!window._t24Diag) return;
      var splash = document.getElementById("splash");
      var cm = (typeof cats !== "undefined" && cats.movies) ? cats.movies.length : -1;
      var cs = (typeof cats !== "undefined" && cats.series) ? cats.series.length : -1;
      _t24Diag("bootstate booted=" + (typeof booted !== "undefined" ? booted : "?") + " splash=" + (splash ? splash.className : "?") + " catsM=" + cm + " catsS=" + cs + " view=" + ((typeof V !== "undefined" && V && V.view) || "?") + " rows=" + ((typeof V !== "undefined" && V && V.rows) ? V.rows.length : -1));
    } catch (e) {}
  }, 10000);
}

/* 4.38.0: pass title/year/imdb/season/episode query hints on proxy VOD URLs (after pxWrap) so Real-Debrid resolves immediately */
if (window.NF_TIZEN24_BUILD && typeof pxRewrite === "function") {
  var _pxRewrite438 = pxRewrite;
  function nf438MetaUrl(u) {
    try {
      u = String(u || "");
      if (!/:8765\/(movie|series)\//.test(u) || /[?&]nf_t=/.test(u)) return u;
      var it = (typeof P !== "undefined" && P && P.item) ? P.item : null;
      var ep = (typeof P !== "undefined" && P && P.ep) ? P.ep : null;
      if (!it && typeof D !== "undefined" && D && D.item) it = D.item;
      if (!it) return u;
      var qs = [];
      if (it.n) qs.push("nf_t=" + encodeURIComponent(String(it.n).slice(0, 120)));
      if (it.y) qs.push("nf_y=" + encodeURIComponent(String(it.y).slice(0, 4)));
      if (it.imdb) qs.push("nf_im=" + encodeURIComponent(String(it.imdb).slice(0, 32)));
      if (ep && ep.s != null) qs.push("nf_s=" + encodeURIComponent(String(ep.s)));
      if (ep && ep.e != null) qs.push("nf_e=" + encodeURIComponent(String(ep.e)));
      if (typeof nfJakeRdOnly === "function" && nfJakeRdOnly()) qs.push("nf_rdonly=1");
      if (!qs.length) return u;
      return u + (u.indexOf("?") >= 0 ? "&" : "?") + qs.join("&");
    } catch (e) { return u; }
  }
  pxRewrite = function () {
    return nf438MetaUrl(_pxRewrite438.apply(this, arguments));
  };
}
if (window.NF_TIZEN24_BUILD) {
  playMini = function () {};
  playIntro = function () {};
  miniEnabled = function () { return false; };
  miniLiveEnabled = function () { return false; };
}

/* 4.38.0: Live TV D-pad speed on Tizen 2.4 - debounce heavy category load & preview to 380ms after key idle */
if (window.NF_TIZEN24_BUILD && typeof lgMoveGroupSoon === "function") {
  var lgMoveGroupSoon438 = lgMoveGroupSoon;
  lgMoveGroupSoon = function (ni) {
    lgMoveGroupSoon438(ni);
    if (typeof LG !== "undefined" && LG && LG.gsT) {
      clearTimeout(LG.gsT);
      LG.gsPending = 1;
      LG.gsT = setTimeout(function () {
        if (Date.now() - (window._t24LastKey || 0) < 300) {
          LG.gsT = setTimeout(function () { LG.gsPending = 0; try { if (lgShown()) lgSelectGroup(LG.gi, true); } catch (e) {} }, 250);
          return;
        }
        LG.gsPending = 0;
        try { if (lgShown()) lgSelectGroup(LG.gi, true); } catch (e) {}
      }, 380);
    }
  };
}
if (window.NF_TIZEN24_BUILD && typeof lgPreviewSoon === "function") {
  lgPreviewSoon = function () {
    if (typeof LG === "undefined" || !LG) return;
    clearTimeout(LG.pvT);
    LG.pvT = setTimeout(function () {
      if (Date.now() - (window._t24LastKey || 0) < 280) { lgPreviewSoon(); return; }
      try { if (lgShown()) lgPreview(); } catch (e) {}
    }, 350);
  };
}

/* 4.38.1 Tizen 2.4: BACK from playback hides the player immediately; AVPlay stop/close and row refresh run after the UI paints */
if (window.NF_TIZEN24_BUILD) {
  var nf381AvPending = false;
  var nf381AvTimer = null;
  function nf381AvState() {
    try { return (window.webapis && webapis.avplay && webapis.avplay.getState()) || ""; } catch (e) { return "err"; }
  }
  function nf381FlushAv() {
    if (nf381AvTimer) { clearTimeout(nf381AvTimer); nf381AvTimer = null; }
    if (!nf381AvPending) return;
    nf381AvPending = false;
    var before = nf381AvState();
    try {
      if (window.webapis && webapis.avplay) {
        if (before && before !== "NONE" && before !== "IDLE") { try { webapis.avplay.stop(); } catch (e1) {} }
        try { webapis.avplay.close(); } catch (e2) {}
        var mid = nf381AvState();
        if (mid && mid !== "NONE" && mid !== "IDLE") {
          try { webapis.avplay.stop(); } catch (e4) {}
          try { webapis.avplay.close(); } catch (e5) {}
        }
      }
    } catch (e3) {}
    try { if (typeof PB !== "undefined") PB.lastClose = Date.now(); } catch (eL) {}
    try { if (typeof _t24Diag === "function") _t24Diag("av-flush before=" + before + " after=" + nf381AvState() + " open=" + !!(typeof P !== "undefined" && P && P.open)); } catch (eD) {}
  }
  if (typeof stopMedia === "function") {
    stopMedia = function () {
      try {
        if (typeof PB !== "undefined") {
          clearTimeout(PB.prepT); clearTimeout(PB.bwT); PB.bwT = null;
          clearInterval(PB.wdT); PB.wdT = null;
          if (typeof pbRefillEnd === "function") pbRefillEnd(true);
        }
      } catch (eC) {}
      var v = $("video");
      try { v.pause(); } catch (e3) {}
      if (v.getAttribute("src")) { v.removeAttribute("src"); try { v.load(); } catch (e4) {} }
      var av = false;
      try { av = !!(window.webapis && webapis.avplay && avOK()); } catch (eA) { av = false; }
      if (av) {
        var st = nf381AvState();
        if (P.useAV || (st && st !== "NONE" && st !== "IDLE")) {
          nf381AvPending = true;
          if (!nf381AvTimer) {
            nf381AvTimer = setTimeout(function () { nf381AvTimer = null; nf381FlushAv(); }, 40);
          }
          return;
        }
      }
    };
  }
  if (typeof pbOpen === "function") {
    var _pbOpen381 = pbOpen;
    pbOpen = function () { nf381FlushAv(); return _pbOpen381.apply(this, arguments); };
  }
  if (typeof refreshLocalRows === "function" && typeof closePlayer === "function") {
    var _refresh381 = refreshLocalRows, _close381 = closePlayer, nf381Defer = false, nf381RT = null;
    refreshLocalRows = function () {
      if (nf381Defer) {
        clearTimeout(nf381RT);
        nf381RT = setTimeout(function () {
          nf381RT = null;
          try { _refresh381(); } catch (e) {}
          try { if (!P.open && !D.open && typeof applyFocus === "function") applyFocus(); } catch (e2) {}
        }, 400);
        return;
      }
      return _refresh381.apply(this, arguments);
    };
    if (typeof savePD === "function") {
      var _savePD382 = savePD, nf382SaveT = null;
      savePD = function () {
        if (nf381Defer) {
          clearTimeout(nf382SaveT);
          nf382SaveT = setTimeout(function () { nf382SaveT = null; try { _savePD382(true); } catch (eS) {} }, 250);
          return;
        }
        return _savePD382.apply(this, arguments);
      };
    }
    if (typeof saveProgress === "function") {
      var _saveProg383 = saveProgress;
      saveProgress = function () {
        if (nf381Defer) {
          var args = arguments;
          setTimeout(function () { try { _saveProg383.apply(null, args); } catch (eP) {} }, 300);
          return;
        }
        return _saveProg383.apply(this, arguments);
      };
    }
    if (typeof lsSet === "function") {
      var _lsSet383 = lsSet;
      lsSet = function () {
        if (nf381Defer) {
          var args = arguments;
          setTimeout(function () { try { _lsSet383.apply(null, args); } catch (eL) {} }, 320);
          return true;
        }
        return _lsSet383.apply(this, arguments);
      };
    }
    closePlayer = function () {
      try {
        var pl = document.getElementById("player");
        if (pl) pl.classList.add("hidden");
        document.body.classList.remove("playing");
        document.documentElement.classList.remove("playing");
      } catch (eH) {}
      nf381Defer = true;
      try { return _close381.apply(this, arguments); }
      finally { nf381Defer = false; }
    };
  }
}

/* 4.38.2 Tizen 2.4: if Jake's only source is a high-bitrate provider remux, say so instead of stalling */
if (window.NF_TIZEN24_BUILD) {
  setInterval(function () {
    try {
      if (!P || !P.open || !P.vod || P.started) return;
      if (typeof NF436 === "object" && NF436 && NF436.err) return;
      var base = ""; try { base = nf422PxBase(); } catch (e) {}
      if (!base || typeof getJSON !== "function") return;
      getJSON(base + "/status", 2500).then(function (st) {
        try {
          if (!st || !st.jake_wifi || !st.jake_wifi.too_large) return;
          if (!P.open || P.started || (NF436 && NF436.err)) return;
          var jid = (String(st.jake_wifi.path || "").match(/\/([^\/]+)$/) || [])[1] || "";
          var curU = String((P.urls && P.urls[0]) || P.curURL || ""); if (jid && curU.indexOf(jid) < 0) return;
          var why = { t: "This title's only source is too large for this TV", n: "Real-Debrid refused the smaller copies, and the remaining source is about " + (st.jake_wifi.mbps || "?") + " Mbps." };
          try { pdiag("jake-too-large", String(st.jake_wifi.mbps || "")); } catch (e2) {}
          ++PB.gen; clearTimeout(PB.rcT); clearTimeout(PB.prepT); stopMedia(); pbBadge(""); PB.tries = 0; P.dead = true;
          try { osd("", "", false); } catch (e3) {}
          NF436.err = why;
          if (typeof n436Dialog === "function") n436Dialog({ kind: "err", title: why.t, sub: String(P.title || ""), note: why.n, btns: [{ t: "Retry", f: function () { if (typeof n436Retry === "function") n436Retry(); } }, { t: "Back", f: function () { if (typeof n436ErrBack === "function") n436ErrBack(); } }], sel: 0 });
        } catch (e4) {}
      }, function () {});
    } catch (e) {}
  }, 2000);
}


/* 4.38.3 Tizen 2.4: probe a proxy VOD before AVPlay open(). A 503 makes AVPlay block the JS thread until its ~90 s prepare timeout, so the 15 s Retry timer never runs. */
if (window.NF_TIZEN24_BUILD && typeof startPlayback === "function") {
  var _spProbe383 = startPlayback;
  var nf383ProbeGen = 0;
  startPlayback = function (title, urls, vod, resumeMs) {
    var url = urls && urls[0] ? String(urls[0]) : "";
    try { if (typeof pxRewrite === "function") url = String(pxRewrite(url) || url); } catch (eW) {}
    var ours = false;
    try { ours = typeof pxIsOurs === "function" && pxIsOurs(url); } catch (eO) { ours = false; }
    if (!ours) ours = url.indexOf("192.168.1.70:8765") >= 0 || /:8765\/(movie|series)\//.test(url);
    if (!vod || !ours || !url) return _spProbe383.apply(this, arguments);
    var gen = ++nf383ProbeGen;
    var args = arguments;
    var self = this;
    try {
      var x = new XMLHttpRequest();
      x.open("GET", url, true);
      try { x.timeout = 20000; } catch (eT) {}
      try { x.setRequestHeader("Range", "bytes=0-1"); } catch (eH) {}
      x.onreadystatechange = function () {
        if (x.readyState !== 4 || gen !== nf383ProbeGen) return;
        var code = x.status || 0;
        var reason = "";
        try { reason = x.getResponseHeader("X-NF-Reason") || ""; } catch (eR) {}
        if (code === 503 || code === 404 || code === 451) {
          var rdOnly = false;
          try { rdOnly = typeof nfJakeRdOnly === "function" && nfJakeRdOnly(); } catch (eJ) {}
          var why = (rdOnly || reason === "rd_only")
            ? { t: "Not available on Real-Debrid right now", n: "Debrid only is on (Settings > Playback), so the IPTV provider was not used." }
            : { t: "This title isn't starting", n: "The source did not start." };
          try {
            P.open = true; P.title = title; P.urls = urls; P.vod = true; P.started = false; P.dead = true;
            document.body.classList.add("playing");
            var pl = document.getElementById("player"); if (pl) pl.classList.remove("hidden");
          } catch (eP) {}
          NF436.err = why;
          if (typeof n436Dialog === "function") n436Dialog({ kind: "err", title: why.t, sub: String(title || ""), note: why.n, btns: [{ t: "Retry", f: function () { nf383ProbeGen++; startPlayback(title, urls, vod, resumeMs); } }, { t: "Back", f: function () { if (typeof n436ErrBack === "function") n436ErrBack(); else if (typeof closePlayer === "function") closePlayer(); } }], sel: 0 });
          return;
        }
        _spProbe383.apply(self, args);
      };
      x.send();
      return;
    } catch (eX) {
      return _spProbe383.apply(this, arguments);
    }
  };
}

/* 4.38.2 Tizen 2.4: "Debrid only" setting (ON by default on Jake's TV; main TV untouched).
   VOD uses Real-Debrid first, then fully-spooled/downloaded NAS copy, never the IPTV provider.
   Live TV shows "Live TV uses the main connection" and is only allowed when the main slot is free. */
if (window.NF_TIZEN24_BUILD) {
  window.nfJakeRdOnly = function () {
    try { return lsGet("nf_jake_rdonly", true) !== false; } catch (e) { return true; }
  };
  if (typeof stPlayback === "function") {
    var _stPlayback382 = stPlayback;
    stPlayback = function (inner, ln) {
      _stPlayback382.apply(this, arguments);
      try {
        var on = nfJakeRdOnly();
        inner.appendChild(ce("div", "s-sec", "Jake's TV source mode"));
        var lR = ce("div", "s-line");
        var bR = chip("Debrid only: " + (on ? "On" : "Off"),
          on ? "Movies & shows use Real-Debrid first, then any copy already on the NAS. Never uses the IPTV provider slot. Live TV uses the main connection when free." :
               "Off - falls back to the IPTV provider if Real-Debrid has no copy (only when the main TV is not using it).",
          true, null, "wide act" + (on ? " on" : ""));
        bR._key = "pb:rdonly";
        bR._act = function () {
          var next = !nfJakeRdOnly();
          try { lsSet("nf_jake_rdonly", next); } catch (eS) {}
          renderSettings("pb:rdonly");
          toast("Debrid only: " + (next ? "On" : "Off"));
        };
        lR.appendChild(bR); inner.appendChild(lR); lnAdd(ln, lR, [bR]);
      } catch (eU) {}
    };
  }
  if (typeof startPlayback === "function") {
    var _spRd382 = startPlayback;
    startPlayback = function (title, urls, vod, resumeMs) {
      try {
        if (!vod && nfJakeRdOnly() && typeof toast === "function") toast("Live TV uses the main connection", 3000);
      } catch (eT) {}
      return _spRd382.apply(this, arguments);
    };
  }
  setInterval(function () {
    try {
      if (!P || !P.open || !P.vod || P.started) return;
      if (typeof NF436 === "object" && NF436 && NF436.err) return;
      if (!nfJakeRdOnly()) return;
      var base = ""; try { base = nf422PxBase(); } catch (e) {}
      if (!base || typeof getJSON !== "function") return;
      getJSON(base + "/status", 2500).then(function (st) {
        try {
          if (!st || !st.jake_rdonly || !st.jake_rdonly.blocked) return;
          if (!P.open || P.started || (NF436 && NF436.err)) return;
          var rid = (String(st.jake_rdonly.path || "").match(/\/([^\/]+)$/) || [])[1] || "";
          var curR = String((P.urls && P.urls[0]) || P.curURL || ""); if (rid && curR.indexOf(rid) < 0) return;
          var why = { t: "Not available on Real-Debrid right now", n: "Debrid only is on (Settings > Playback), so the IPTV provider was not used." };
          try { pdiag("jake-rdonly-blocked", rid); } catch (e2) {}
          ++PB.gen; clearTimeout(PB.rcT); clearTimeout(PB.prepT); stopMedia(); pbBadge(""); PB.tries = 0; P.dead = true;
          try { osd("", "", false); } catch (e3) {}
          NF436.err = why;
          if (typeof n436Dialog === "function") n436Dialog({ kind: "err", title: why.t, sub: String(P.title || ""), note: why.n, btns: [{ t: "Retry", f: function () { if (typeof n436Retry === "function") n436Retry(); } }, { t: "Back", f: function () { if (typeof n436ErrBack === "function") n436ErrBack(); } }], sel: 0 });
        } catch (e4) {}
      }, function () {});
    } catch (e) {}
  }, 2000);
}
