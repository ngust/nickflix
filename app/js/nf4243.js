/* NickFlix 4.24.3 - the pause menu always clears by itself once the show is playing again after any buffer fill.
   Gaps left by 4.24.2 (nf4242.js):
   - its watchdog only ran while the flag SC.paused was true, and n6Sync only looked at SC.paused. The full-screen pause
     menu is what is drawn (#nf-scrub visible with class sc-pz); if the flag and the drawing ever disagree, nothing cleared it.
   - it only trusted avplay.getState() === "PLAYING". Playback time that keeps advancing is proof the show is playing even
     when the state says otherwise (or cannot be read).
   - it skipped everything when P.vod was false.
   - only the end of a reserve build (n3ResDone) re-checked the menu. The end of an outage hold (n3HoldEnd, which reopens
     the title), the end of the older pause-and-refill (pbRefillEnd), the end of AVPlay buffering and every playback-time
     tick now re-check it too.
   A real pause is never touched: while paused the clock does not advance, and during a reserve build / hold / refill the
   menu is left alone. */
"use strict";
var N7 = { pzBase: -1, pzAt: 0, adv: 0, seenT: -1, wd: null, hooked: false };

function n7Now() {
  try { if (P.useAV) return webapis.avplay.getCurrentTime() || 0; var v = $("video"); return (v.currentTime || 0) * 1000; } catch (e) { return 0; }
}
function n7State() {
  try { return P.useAV ? webapis.avplay.getState() : ($("video").paused ? "PAUSED" : "PLAYING"); } catch (e) { return ""; }
}
/* remember whether the playback clock moved forward by a normal playing step (not a seek jump) */
function n7Sample(t) {
  try {
    if (typeof PB === "object" && PB.gen !== N7.gen) { N7.gen = PB.gen; N7.lastT = -1; N7.advAt = 0; }
    if (!(t >= 0)) return;
    if (N7.lastT >= 0) { var d = t - N7.lastT; if (d >= 150 && d <= 5000) N7.advAt = Date.now(); }
    if (t !== N7.lastT) N7.lastT = t;
  } catch (e) {}
}
function n7Advancing() { return N7.advAt > 0 && Date.now() - N7.advAt < 2500; }
function n7FillOn() {
  try {
    if (typeof NF423 === "object" && NF423.res && NF423.res.on) return true;       // reserve build or outage hold
    if (typeof PB === "object" && PB.rfT) return true;                             // older pause-and-refill
  } catch (e) {}
  return false;
}
function n7MenuShown() {
  try {
    if (typeof SC !== "object") return false;
    if (SC.paused) return true;
    var el = SC.el;
    return !!(el && el.style.display !== "none" && el.classList.contains("sc-pz") && !el.classList.contains("sc-on"));
  } catch (e) { return false; }
}
/* Is the show really playing? PLAYING says so. If the state says PAUSED, only a clock that keeps moving forward
   after the pause began counts (a real pause freezes the clock). Other states (NONE / IDLE / READY: stopped, reopening) do not. */
function n7Playing() {
  var st = n7State(), t = n7Now(), now = Date.now();
  if (st === "PLAYING") { N7.pzBase = -1; N7.adv = 0; return true; }
  if (st !== "PAUSED") { N7.pzBase = -1; N7.adv = 0; N7.seenT = t; return false; }
  if (N7.pzBase < 0 || t < N7.seenT - 1000) { N7.pzBase = t; N7.pzAt = now; N7.adv = 0; N7.seenT = t; return false; }
  var d = t - N7.seenT;
  if (d >= 150 && d <= 5000) N7.adv++; else if (d !== 0) N7.adv = 0;
  N7.seenT = t;
  return N7.adv >= 2 && now - N7.pzAt >= 700 && t - N7.pzBase >= 600;
}
function n7Check(why) {
  try {
    if (!P.open || typeof SC !== "object") return;
    if (n7FillOn()) return;
    if (!n7MenuShown() && !(typeof BV === "object" && BV.open)) return;
    if (!n7Playing()) return;
    if (SC.on) return;                         // the user is scrubbing: leave the scrub bar alone
    if (typeof BV === "object" && BV.open) { try { n4BufClose(); } catch (e0) {} }
    SC.paused = false; clearInterval(SC.pauseIv);
    if (typeof N4 === "object") N4.bcF = false;
    if (typeof SB === "object") SB.ccF = false;
    try { if (SC.el) SC.el.classList.remove("sc-pz"); } catch (e1) {}
    scHide();
    try { pdiag("pause-menu-clear", why || ""); } catch (e2) {}
  } catch (e) {}
}
function n7Soon(why) { setTimeout(function () { n7Check(why); }, 120); setTimeout(function () { n7Check(why); }, 600); setTimeout(function () { n7Check(why); }, 1600); }

/* watchdog: runs whether or not SC.paused is set, for VOD and anything else that shows the pause menu */
N7.wd = setInterval(function () { if (typeof P === "object" && P.open) n7Check("watchdog"); }, 400);

/* every way a buffer fill ends */
if (typeof n3ResDone === "function") { var _n3ResDone4243 = n3ResDone; n3ResDone = function () { var r = _n3ResDone4243.apply(this, arguments); n7Soon("reserve-end"); return r; }; }
if (typeof n3HoldEnd === "function") { var _n3HoldEnd4243 = n3HoldEnd; n3HoldEnd = function () { var r = _n3HoldEnd4243.apply(this, arguments); n7Soon("hold-end"); return r; }; }
if (typeof pbRefillEnd === "function") { var _pbRefillEnd4243 = pbRefillEnd; pbRefillEnd = function () { var r = _pbRefillEnd4243.apply(this, arguments); n7Soon("refill-end"); return r; }; }
if (typeof n3ResHide === "function") { var _n3ResHide4243 = n3ResHide; n3ResHide = function () { var r = _n3ResHide4243.apply(this, arguments); n7Soon("reserve-hide"); return r; }; }

/* a delayed pause sync (togglePause re-checks at 120 / 600 ms) must not raise the menu while the show is playing */
if (typeof scPauseSync === "function") {
  var _scPauseSync4243 = scPauseSync;
  scPauseSync = function () {
    var r = _scPauseSync4243.apply(this, arguments);
    try { if (!n7FillOn() && SC.paused && n7State() !== "PLAYING" && n7Playing() && !SC.on) n7Check("sync"); } catch (e) {}
    return r;
  };
}

/* AVPlay callbacks: playback-time ticks and the end of buffering */
function n7Hook() {
  try {
    if (N7.hooked || !(window.webapis && webapis.avplay && webapis.avplay.setListener)) return;
    N7.hooked = true;
    var orig = webapis.avplay.setListener;
    webapis.avplay.setListener = function (l) {
      l = l || {};
      var ot = l.oncurrentplaytime, ob = l.onbufferingcomplete;
      l.oncurrentplaytime = function (t) { try { if (n7MenuShown()) n7Check("playtime"); } catch (e) {} if (ot) return ot.apply(this, arguments); };
      l.onbufferingcomplete = function () { var r = ob ? ob.apply(this, arguments) : undefined; try { n7Soon("buffering-complete"); } catch (e) {} return r; };
      return orig.call(webapis.avplay, l);
    };
  } catch (e) {}
}
n7Hook();

/* BACK on a pause menu that is drawn over a playing show only dismisses it (also when SC.paused is false) */
window.addEventListener("keydown", function (e) {
  try {
    if (!P.open || typeof SC !== "object" || typeof keyName !== "function" || keyName(e) !== "back") return;
    if (SC.on || n7FillOn() || (typeof BV === "object" && BV.open)) return;
    if (!n7MenuShown() || !n7Playing()) return;
    e.preventDefault(); e.stopPropagation(); if (e.stopImmediatePropagation) e.stopImmediatePropagation();
    n7Check("back");
  } catch (x) {}
}, true);
