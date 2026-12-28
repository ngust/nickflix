/* NickFlix 4.24.2 - (1) the pause menu never sticks after a reserve build, (2) the NickFlix sting before shows rotates.
   1. Root cause: the pause menu (SC.paused) was only re-synced with the player inside togglePause(). A 4.23 reserve build
      pauses / resumes AVPlay itself (n3Pause / n3Play), so when the pause menu came up during a reserve (Play/Pause key,
      or a togglePause re-check landing while the reserve had the player paused), the reserve's own resume left SC.paused
      true: the full-screen pause menu stayed over a playing show, and BACK (the pause menu's "Exit") closed the show.
      Now a reserve pause is never treated as a user pause, the menu is re-synced when a reserve ends and by a 400 ms
      watchdog while a VOD plays, and BACK on a stale menu (player actually playing) only dismisses it.
   2. The launch intro already shuffled (no repeat), but the intro seen most - the sting before every movie / episode
      (mini.js, 4.9) - was always the same light tunnel. It now plays a short cut of one of the 11 themes, never the same
      one twice in a row (nf_mini_v); a pinned theme (Settings > App & intro > Intro) is used when one is pinned. */
"use strict";
var N6 = { wd: null };
function n6AvState() { try { return P.useAV ? webapis.avplay.getState() : ($("video").paused ? "PAUSED" : "PLAYING"); } catch (e) { return ""; } }
function n6ResOn() { return typeof NF423 === "object" && NF423.res && NF423.res.on; }
/* a reserve build / hold is not a user pause */
var _scPauseSync4242 = scPauseSync;
scPauseSync = function () {
  if (n6ResOn() && !SC.paused) return;
  return _scPauseSync4242.apply(this, arguments);
};
function n6Sync() {
  try {
    if (!P.open || !P.vod || typeof SC !== "object") return;
    var st = n6AvState();
    if (st !== "PLAYING") return;
    if (typeof BV === "object" && BV.open) n4BufClose();
    if (SC.paused) { _scPauseSync4242(); if (SC.paused) { SC.paused = false; clearInterval(SC.pauseIv); if (typeof N4 === "object") N4.bcF = false; if (typeof SB === "object") SB.ccF = false; if (!SC.on) scHide(); } }
  } catch (e) {}
}
var _n3ResDone4242 = n3ResDone;
n3ResDone = function () {
  var r = _n3ResDone4242.apply(this, arguments);
  try { setTimeout(n6Sync, 150); setTimeout(n6Sync, 700); setTimeout(n6Sync, 2000); } catch (e) {}
  return r;
};
var _n3Reserve4242 = n3Reserve;
n3Reserve = function () {
  var r = _n3Reserve4242.apply(this, arguments);
  try { if (r && SC.paused) { SC.paused = false; clearInterval(SC.pauseIv); if (typeof BV === "object" && BV.open) n4BufClose(); if (!SC.on) scHide(); } } catch (e) {}
  return r;
};
/* Play/Pause during a reserve build = "play now" (same as OK), never a paused-under-the-reserve state */
var _togglePause4242 = togglePause;
togglePause = function () {
  if (n6ResOn() && NF423.res.mode === "pause") { n3ResDone(true); return; }
  return _togglePause4242.apply(this, arguments);
};
N6.wd = setInterval(function () { if (typeof SC === "object" && SC.paused) n6Sync(); }, 400);
/* BACK on a pause menu that no longer matches the player only dismisses it */
window.addEventListener("keydown", function (e) {
  try {
    if (!P.open || !P.vod || typeof SC !== "object" || !SC.paused || typeof keyName !== "function" || keyName(e) !== "back") return;
    if (typeof BV === "object" && BV.open) return;
    if (n6AvState() === "PLAYING") { e.preventDefault(); e.stopPropagation(); if (e.stopImmediatePropagation) e.stopImmediatePropagation(); n6Sync(); }
  } catch (x) {}
}, true);

/* ---------- 2. rotating sting before shows ---------- */
function n6MiniPick(rnd) {
  rnd = rnd || Math.random;
  var pin = "", last = "";
  try { pin = localStorage.getItem("nf_intro_style") || ""; last = localStorage.getItem("nf_mini_v") || ""; } catch (e) {}
  if (NFI_VARIANTS.indexOf(pin) >= 0) return pin;
  var pool = NFI_VARIANTS.filter(function (v) { return v !== last; });
  var v = pool[Math.min(pool.length - 1, Math.floor(rnd() * pool.length))];
  try { localStorage.setItem("nf_mini_v", v); } catch (e2) {}
  return v;
}
var _playMini4242 = playMini;
playMini = function (opts) {
  opts = opts || {};
  var v = opts.variant || "";
  try { if (!v) v = n6MiniPick(); } catch (e) { v = ""; }
  if (!v || typeof introBuild !== "function" || typeof introMeta !== "function") return _playMini4242.apply(this, arguments);
  try {
    if (NFM.on) miniEnd(true);
    var mt = introMeta(v), lead = Math.min(mt.hit, 1.15), skip = Math.max(0, mt.hit - lead);
    var el = introBuild(v); el.classList.add("n6-mini"); el.setAttribute("data-mini", v);
    if (el._draw) { var d = el._draw; niLoop(el, function (t) { return d(t + skip); }); }
    NFM.on = true; NFM.el = el; NFM.v = v; document.body.appendChild(el);
    var kick = function () {
      if (!NFM.on || NFM.el !== el || !el.parentNode) return;
      if (!opts.silent) miniSound(lead);
      void el.offsetWidth; el.classList.add("ni-go");
      if (skip > 0 && el.getAnimations) { try { el.getAnimations({ subtree: true }).forEach(function (a) { try { a.currentTime = (a.currentTime || 0) + skip * 1000; } catch (e3) {} }); } catch (e2) {} }
      if (!opts.noEnd) {
        el._maxLen = NFM.LEN;
        el._onDone = function () { miniEnd(false); };
      }
      try { if (el._start) el._start(); } catch (e4) {}
      if (!opts.noEnd) NFM.t.push(setTimeout(function () { miniEnd(false); }, Math.round(NFM.LEN * 1000) + (el._start ? 2000 : 80)));
    };
    if (typeof niWhenReady === "function") niWhenReady(kick); else kick();
  } catch (e) {
    try { if (NFM.el && NFM.el.parentNode) NFM.el.parentNode.removeChild(NFM.el); } catch (x) {}
    NFM.on = false; NFM.el = null; return _playMini4242.apply(this, arguments);
  }
};
