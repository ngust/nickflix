/* ================= NickFlix 4.7 / 4.17 — Netflix-style scrubbing + pause bar (VOD + NAS) =================
   LEFT/RIGHT (and REW/FF) move a scrub marker while the video keeps playing; ONE seek on release / OK / idle.
   4.17: holding is timer-driven (not tied to the TV's key-repeat rate) and ramps up the longer it is held:
   10 s -> 30 s -> 1 min -> 2 min -> 5 min per step (5 steps a second), so half a show goes by in ~5 s.
   The bar shows the target time, how far it jumps and the speed level. A tap jumps 10 s (taps add up).
   BACK cancels. Pausing a title shows the bar with elapsed, time left and when it ends; it hides a moment
   after play resumes. Live (no duration) is untouched. */
var SC = { on: false, pos: 0, dur: 0, dir: 0, holdStart: 0, lastKey: 0, lastStep: 0, taps: 0, commitT: null, ripT: null, el: null,
  down: false, pressAt: 0, holding: false, sawRep: false, tickT: null, level: 0, paused: false, pauseIv: null, hideT: null, pinPos: -1, pinUntil: 0 };
/* speed levels: [held ms from key-down, step ms, label] */
var SC_LV = [[0, 10000, "10 s"], [1200, 30000, "30 s"], [2500, 60000, "1 min"], [4000, 120000, "2 min"], [6000, 300000, "5 min"]];
var SC_TICK = 200, SC_HOLD_DELAY = 400, SC_REP_GAP = 900, SC_HOLD_CAP = 30000;
/* media keys need the tv.inputdevice privilege (config.xml) and explicit registration */
(function () {
  var keys = ["MediaFastForward", "MediaRewind", "MediaPlayPause", "MediaPlay", "MediaPause", "MediaStop"];
  try { if (window.tizen && tizen.tvinputdevice) { if (tizen.tvinputdevice.registerKeyBatch) tizen.tvinputdevice.registerKeyBatch(keys, function () {}, function () { keys.forEach(function (k) { try { tizen.tvinputdevice.registerKey(k); } catch (e1) {} }); }); else keys.forEach(function (k) { try { tizen.tvinputdevice.registerKey(k); } catch (e2) {} }); } } catch (e) {}
})();

function scTimes() { var c = curTimes(); return { t: c.t || 0, d: c.d || 0 }; }
function scCan() { if (!P.open || !P.vod) return false; var d = scTimes().d; return d > 60000 && isFinite(d); }
function scFmt(ms) { ms = Math.max(0, Math.round(ms / 1000)); var h = Math.floor(ms / 3600), m = Math.floor(ms % 3600 / 60), s = ms % 60; return (h ? h + ":" + (m < 10 ? "0" : "") : "") + m + ":" + (s < 10 ? "0" : "") + s; }
function scUI() {
  if (SC.el) return SC.el;
  var st = document.createElement("style");
  st.textContent = "#nf-scrub{position:fixed;left:0;bottom:0;width:1920px;height:380px;z-index:99990;background:linear-gradient(0deg,rgba(0,0,0,.92),rgba(0,0,0,0));display:none;font-family:sans-serif;color:#fff}" +
    "#nf-scrub .sc-title{position:absolute;left:90px;bottom:262px;font:800 40px/1.2 sans-serif;max-width:1200px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}" +
    "#nf-scrub .sc-bar{position:absolute;left:90px;right:330px;bottom:110px;height:10px;border-radius:5px;background:rgba(255,255,255,.28)}" +
    "#nf-scrub .sc-play{position:absolute;left:0;top:0;bottom:0;background:rgba(255,255,255,.55);border-radius:5px}" +
    "#nf-scrub .sc-fill{position:absolute;left:0;top:0;bottom:0;background:#e50914;border-radius:5px}" +
    "#nf-scrub .sc-knob{position:absolute;top:-13px;width:36px;height:36px;margin-left:-18px;border-radius:50%;background:#e50914;box-shadow:0 0 0 4px rgba(255,255,255,.25)}" +
    "#nf-scrub .sc-big{position:absolute;bottom:42px;transform:translateX(-50%);padding:10px 22px;border-radius:12px;background:rgba(20,20,20,.92);border:2px solid rgba(255,255,255,.35);font:800 54px/1 sans-serif;white-space:nowrap}" +
    "#nf-scrub .sc-big small{display:block;font:600 24px/1.4 sans-serif;color:#ffcf3a;text-align:center}" +
    "#nf-scrub .sc-big{bottom:140px}" +
    "#nf-scrub .sc-rem{position:absolute;right:90px;bottom:96px;font:700 34px/1 sans-serif}" +
    "#nf-scrub .sc-el{position:absolute;left:90px;bottom:50px;font:600 28px/1 sans-serif;color:#ddd}" +
    "#nf-scrub .sc-hint{position:absolute;right:90px;bottom:50px;font:500 24px/1 sans-serif;color:#bbb;white-space:pre}" +
    "#nf-scrub.sc-pz:not(.sc-on) .sc-big{display:none}" +
    "#nf-scrub .sc-spd{position:absolute;left:90px;bottom:196px;font:800 30px/1 sans-serif;color:#fff;display:none;align-items:center;gap:14px}" +
    "#nf-scrub .sc-spd i{display:inline-block;width:18px;height:30px;margin-right:6px;border-radius:4px;background:rgba(255,255,255,.22);vertical-align:middle}" +
    "#nf-scrub .sc-spd i.on{background:#e50914;box-shadow:0 0 10px rgba(229,9,20,.8)}" +
    "#nf-scrub .sc-ps{position:absolute;left:90px;bottom:160px;font:800 38px/1 sans-serif;color:#ffcf3a;display:none;white-space:pre}" +
    "#nf-scrub.sc-pz .sc-ps{display:block}#nf-scrub.sc-pz.sc-on .sc-ps{display:none}" +
    "#nf-scrub.sc-on .sc-spd{display:flex}" +
    "#nf-scrub .sc-pzbig{position:absolute;left:50%;top:-230px;margin-left:-70px;width:140px;height:140px;border-radius:50%;background:rgba(0,0,0,.55);border:4px solid rgba(255,255,255,.75);display:none;color:#fff;font:800 60px/132px sans-serif;text-align:center}" +
    "#nf-scrub.sc-pz .sc-pzbig{display:block}#nf-scrub.sc-pz.sc-on .sc-pzbig{display:none}" +
    "#nf-rip{position:fixed;top:440px;width:200px;height:200px;margin-left:-100px;border-radius:50%;background:rgba(255,255,255,.18);z-index:99991;display:none;text-align:center;color:#fff;font:800 56px/200px sans-serif;transition:opacity .45s,transform .45s}" +
    "#nf-rip span{font-size:70px;vertical-align:middle}";
  document.head.appendChild(st);
  var el = document.createElement("div"); el.id = "nf-scrub";
  el.innerHTML = '<div class="sc-title"></div><div class="sc-bar"><div class="sc-play"></div><div class="sc-fill"></div><div class="sc-knob"></div></div><div class="sc-big"></div><div class="sc-rem"></div><div class="sc-el"></div><div class="sc-hint">OK  jump here     BACK  cancel</div><div class="sc-spd"></div><div class="sc-ps"></div><div class="sc-pzbig">\u2759\u2759</div>';
  document.body.appendChild(el);
  var r = document.createElement("div"); r.id = "nf-rip"; document.body.appendChild(r);
  SC.el = el; return el;
}
function scPausedNow() {
  try { if (P.useAV) return webapis.avplay.getState() === "PAUSED"; var v = $("video"); return !!v.paused && !v.ended; } catch (e) { return false; }
}
function scClockAt(ms) { try { return typeof fmtClock === "function" ? fmtClock(ms) : ""; } catch (e) { return ""; } }
function scDraw() {
  var el = scUI(), now = scTimes(), d = SC.dur || now.d || 1;
  var cur = (SC.pinPos >= 0 && Date.now() < SC.pinUntil) ? SC.pinPos : now.t;
  var pos = SC.on ? SC.pos : cur;
  var f = Math.max(0, Math.min(1, pos / d)), pf = Math.max(0, Math.min(1, cur / d));
  var q = function (c) { return el.getElementsByClassName(c)[0]; };
  el.classList.toggle("sc-on", !!SC.on); el.classList.toggle("sc-pz", !!SC.paused);
  q("sc-title").textContent = P.title || "";
  q("sc-fill").style.width = (f * 100) + "%"; q("sc-play").style.width = (pf * 100) + "%"; q("sc-knob").style.left = (f * 100) + "%";
  var big = q("sc-big");
  if (SC.on) { var delta = SC.pos - cur; big.innerHTML = scFmt(SC.pos) + "<small>" + (delta >= 0 ? "+" : "\u2212") + scFmt(Math.abs(delta)) + "</small>"; }
  else big.innerHTML = scFmt(pos) + "<small>" + (SC.paused ? "Paused" : "\u25B6") + "</small>";
  big.style.left = Math.max(180, Math.min(1500, 90 + f * (1920 - 90 - 330))) + "px";
  var left = Math.max(0, d - pos);
  q("sc-rem").textContent = "\u2212" + scFmt(left) + " left";
  q("sc-el").textContent = scFmt(pos) + " / " + scFmt(d) + (left > 0 ? "   \u00b7   ends " + scClockAt(Date.now() + left) : "");
  q("sc-hint").textContent = SC.on ? "\u25C0 \u25B6  hold = faster      OK  jump here      BACK  cancel" : SC.paused ? "OK  play      \u25C0 \u25B6  skip (hold = faster)      BACK  exit" : "";
  if (SC.on) {
    var lv = SC.holding ? SC.level : 0, pips = "";
    for (var i = 0; i < SC_LV.length; i++) pips += '<i class="' + (i <= lv ? "on" : "") + '"></i>';
    q("sc-spd").innerHTML = '<span>' + (SC.dir < 0 ? "\u25C0\u25C0" : "\u25B6\u25B6") + '</span><span>' + pips + '</span><span>' + (SC.holding ? SC_LV[lv][2] + " steps" : "+" + SC.taps * 10 + " s") + '</span>';
  }
  q("sc-ps").textContent = SC.paused ? "\u2759\u2759  Paused  \u00b7  " + scFmt(left) + " left" : "";
  el.style.display = "block";
  try { $("osd").classList.add("hide"); } catch (e) {}
}
function scHide() { if (SC.el) SC.el.style.display = "none"; }
function scRipple(dir, secs) {
  scUI(); var r = $("nf-rip"); clearTimeout(SC.ripT);
  r.style.left = (dir > 0 ? 1440 : 480) + "px";
  r.innerHTML = dir > 0 ? secs + ' <span>\u21BB</span>' : '<span>\u21BA</span> ' + secs;
  r.style.display = "block"; r.style.opacity = "1"; r.style.transform = "scale(1)";
  SC.ripT = setTimeout(function () { r.style.opacity = "0"; r.style.transform = "scale(1.25)"; SC.ripT = setTimeout(function () { r.style.display = "none"; }, 450); }, 550);
}
/* ---- pure ramp logic (tested in tests/t417.py) ---- */
function scLevel(heldMs) { var l = 0; for (var i = 0; i < SC_LV.length; i++) if (heldMs >= SC_LV[i][0]) l = i; return l; }
function scStepFor(heldMs) { return SC_LV[scLevel(heldMs)][1]; }
/* total jump for one press held for holdMs (tap = 10 s, then one step per tick once the hold delay has passed) */
function scSimulate(holdMs) { var tot = 10000; for (var t = SC_TICK; t <= holdMs; t += SC_TICK) if (t >= SC_HOLD_DELAY) tot += scStepFor(t); return tot; }
function scClamp(p) { return Math.max(0, Math.min(Math.max(0, SC.dur - 3000), p)); }
function scStart() {
  if (SC.on) return; var t = scTimes();
  SC.on = true; SC.pos = (SC.pinPos >= 0 && Date.now() < SC.pinUntil) ? SC.pinPos : t.t; SC.dur = t.d; SC.taps = 0; SC.dir = 0;
  clearTimeout(SC.hideT);
}
function scPress(dir) {
  var now = Date.now();
  scStart(); clearTimeout(SC.commitT);
  if (SC.dir !== dir) SC.taps = 0;
  SC.dir = dir; SC.down = true; SC.pressAt = now; SC.holdStart = now; SC.lastKey = now; SC.holding = false; SC.sawRep = false; SC.level = 0;
  SC.taps++; SC.pos = scClamp(SC.pos + dir * 10000); scRipple(dir, SC.taps * 10);
  scDraw();
  clearInterval(SC.tickT); SC.tickT = setInterval(scTick, SC_TICK);
}
function scTick() {
  if (!SC.on || !SC.down) { clearInterval(SC.tickT); SC.tickT = null; return; }
  var now = Date.now(), held = now - SC.pressAt;
  if ((SC.sawRep && now - SC.lastKey > SC_REP_GAP) || held > SC_HOLD_CAP) { scRelease(); return; }   // lost key-up: stop safely
  if (held < SC_HOLD_DELAY) return;
  SC.holding = true; SC.level = scLevel(held);
  SC.pos = scClamp(SC.pos + SC.dir * SC_LV[SC.level][1]);
  scDraw();
}
function scRelease() {
  if (!SC.down) return;
  var wasHold = SC.holding || Date.now() - SC.pressAt >= SC_HOLD_DELAY;
  SC.down = false; clearInterval(SC.tickT); SC.tickT = null;
  if (wasHold) { SC.taps = 0; scArm(300); } else scArm(1100);   // after a hold jump right away; taps wait for more taps
  SC.holding = false; scDraw();
}
/* old entry point kept for callers/tests: a key-down (repeat = still held) */
function scKey(dir, isRepeat) {
  if (isRepeat && SC.down && SC.dir === dir) { SC.lastKey = Date.now(); SC.sawRep = true; return; }
  scPress(dir);
}
function scArm(ms) { clearTimeout(SC.commitT); SC.commitT = setTimeout(scCommit, ms || 1000); }
function scCommit() {
  clearTimeout(SC.commitT); clearInterval(SC.tickT); SC.tickT = null; if (!SC.on) return;
  var pos = SC.pos; SC.on = false; SC.taps = 0; SC.dir = 0; SC.down = false; SC.holding = false;
  if (!P.open) { scHide(); return; }
  try {
    if (P.useAV) webapis.avplay.seekTo(Math.round(pos), function () {}, function () {});
    else $("video").currentTime = pos / 1000;
  } catch (e) {}
  try { PB.lastMove = Date.now(); PB.lastT = -1; if (typeof pbGrace === "function") { pbGrace(12000); if (PB.rfT) pbRefillEnd(true); } } catch (e2) {}
  P.resume = pos; SC.pinPos = pos; SC.pinUntil = Date.now() + 3000;
  if (SC.paused) { scDraw(); return; }       // stay paused: the bar shows the new spot
  scDraw(); clearTimeout(SC.hideT); SC.hideT = setTimeout(function () { if (!SC.on && !SC.paused) scHide(); }, 1800);
}
function scCancel() { clearTimeout(SC.commitT); clearInterval(SC.tickT); SC.tickT = null; SC.on = false; SC.taps = 0; SC.dir = 0; SC.down = false; SC.holding = false; if (SC.paused) scDraw(); else { scHide(); osd("", null, false); } }

/* ---- pause bar ---- */
function scPauseSync() {
  if (!P.open || !P.vod) return;
  var pz = scPausedNow() && !(typeof PB !== "undefined" && PB.rfT);
  if (pz && !SC.paused) {
    SC.paused = true; clearTimeout(SC.hideT); scDraw();
    clearInterval(SC.pauseIv); SC.pauseIv = setInterval(function () { if (!P.open || !SC.paused) { clearInterval(SC.pauseIv); return; } if (!SC.on) scDraw(); }, 1000);
  } else if (!pz && SC.paused) {
    SC.paused = false; clearInterval(SC.pauseIv);
    if (!SC.on) { scDraw(); clearTimeout(SC.hideT); SC.hideT = setTimeout(function () { if (!SC.on && !SC.paused) scHide(); }, 2500); }
  }
}
var _togglePauseSc = togglePause;
togglePause = function () {
  var r = _togglePauseSc.apply(this, arguments);
  if (P.open && P.vod) { scPauseSync(); setTimeout(scPauseSync, 120); setTimeout(scPauseSync, 600); }
  return r;
};

var SC_KEYS = { left: -1, rw: -1, right: 1, ff: 1 };
window.addEventListener("keydown", function (e) {
  if (!P.open || typeof keyName !== "function") return;
  var k = keyName(e);
  if (SC.on && (k === "back" || k === "enter" || k === "play" || k === "pause" || k === "playpause" || k === "stop")) {
    e.preventDefault(); e.stopImmediatePropagation();
    if (k === "back" || k === "stop") scCancel(); else scCommit();
    return;
  }
  if (!SC_KEYS[k]) return;
  if (!scCan()) return;                       // live channels / unknown duration: old behaviour
  e.preventDefault(); e.stopImmediatePropagation();
  var dir = SC_KEYS[k];
  scKey(dir, !!e.repeat || (SC.down && SC.dir === dir));
}, true);
window.addEventListener("keyup", function (e) {
  if (!SC.down || typeof keyName !== "function") return;
  var k = keyName(e);
  if (!SC_KEYS[k]) return;
  e.preventDefault();
  scRelease();
}, true);
var _closePlayerSc = closePlayer;
closePlayer = function () { if (SC.on) scCancel(); SC.paused = false; clearInterval(SC.pauseIv); clearTimeout(SC.hideT); SC.pinPos = -1; scHide(); _closePlayerSc(); };
var _hintText46 = hintText;
hintText = function () { return P.vod ? "OK  pause / play      \u25C0 \u25B6  skip (hold to go faster)      BACK  exit" : _hintText46(); };
