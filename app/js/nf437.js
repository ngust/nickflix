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
