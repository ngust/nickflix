/* NickFlix 4.27.0 - the title / description / key-hint overlay (#osd) clears by itself after a big buffer fill.
   The reserve-build display (n3ResShow) shows #osd with stay = true, which cancels its 4.5 s auto-hide.
   When the reserve build or outage hold ends, n3ResHide removes only the reserve display, so the title overlay
   ("Succession • S1:E1 Celebration", the description, "OK pause / play ... BACK exit") stayed over the playing show.
   The 4.24.2 / 4.24.3 fixes only cleared the pause menu (#nf-scrub).
   Now the end of a reserve build, outage hold or pause-and-refill lets #osd hide after its normal 4.5 s, and a
   watchdog hides #osd if it has stayed up more than 6 s while a movie or episode is actually playing.
   Left alone: a real pause ("Paused"), stopped / unavailable / error messages, live TV, and any buffer fill in progress. */
"use strict";
var N8 = { shownAt: 0, wd: null };
function n8FillOn() {
  try {
    if (typeof NF423 === "object" && NF423.res && NF423.res.on) return true;
    if (typeof NF423 === "object" && NF423.hold) return true;
    if (typeof PB === "object" && PB.rfT) return true;
  } catch (e) {}
  return false;
}
function n8Playing() {
  try {
    if (typeof n7Playing === "function") return n7Playing();
    var st = P.useAV ? webapis.avplay.getState() : ($("video").paused ? "PAUSED" : "PLAYING");
    return st === "PLAYING";
  } catch (e) { return false; }
}
function n8KeepMessage() {
  var s = "";
  try { s = ($("osd-status") || {}).textContent || ""; } catch (e) {}
  return /Paused|stopped|Couldn.t play|isn.t available|Lost the stream/i.test(s);
}
function n8Hide(why) {
  try {
    var o = $("osd");
    clearTimeout(P.osdT);
    o.classList.add("hide");
    N8.shownAt = 0;
    try { pdiag("osd-clear", why || ""); } catch (e) {}
  } catch (e2) {}
}
function n8Check(why) {
  try {
    if (!P.open || !P.vod || typeof osdVisible !== "function") { N8.shownAt = 0; return; }
    if (!osdVisible()) { N8.shownAt = 0; return; }
    if (!N8.shownAt) N8.shownAt = Date.now();
    if (n8FillOn() || n8KeepMessage() || !P.started) return;
    if (typeof SC === "object" && SC.on) return;
    if (!n8Playing()) return;
    if (Date.now() - N8.shownAt < 6000) return;
    n8Hide(why || "watchdog");
  } catch (e) {}
}
/* after a buffer fill ends, give the overlay its normal 4.5 s and then hide it */
function n8AfterFill(why) {
  try {
    if (!P.open || !P.vod || n8FillOn() || n8KeepMessage()) return;
    if (!osdVisible()) return;
    osd(null, null, false);
    try { pdiag("osd-autohide", why || ""); } catch (e) {}
  } catch (e2) {}
}
function n8Later(why) {
  [300, 1500, 3000].forEach(function (ms) { setTimeout(function () { n8AfterFill(why); }, ms); });
}
if (typeof n3ResDone === "function") { var _n3ResDone427 = n3ResDone; n3ResDone = function () { var r = _n3ResDone427.apply(this, arguments); n8Later("reserve-end"); return r; }; }
if (typeof n3HoldEnd === "function") { var _n3HoldEnd427 = n3HoldEnd; n3HoldEnd = function () { var r = _n3HoldEnd427.apply(this, arguments); n8Later("hold-end"); return r; }; }
if (typeof n3ResHide === "function") { var _n3ResHide427 = n3ResHide; n3ResHide = function () { var r = _n3ResHide427.apply(this, arguments); n8Later("reserve-hide"); return r; }; }
if (typeof pbRefillEnd === "function") { var _pbRefillEnd427 = pbRefillEnd; pbRefillEnd = function () { var r = _pbRefillEnd427.apply(this, arguments); n8Later("refill-end"); return r; }; }
N8.wd = setInterval(function () { if (typeof P === "object" && P && P.open) n8Check("watchdog"); }, 500);
