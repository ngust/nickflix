/* NickFlix 4.19 - subtitle keys in the player (see subs.js). Registered early so the CC button gets UP / DOWN / OK /
   LEFT / RIGHT before the scrubber, the rating panel (DOWN) and the audio picker. */
"use strict";
window.addEventListener("keydown", function (e) {
  if (typeof SB !== "object" || typeof SC !== "object" || !P.open || typeof keyName !== "function") return;
  var c = e.keyCode || e.which;
  if (c === 10221) { e.preventDefault(); e.stopImmediatePropagation(); sbToggle(); if (SC.paused) scDraw(); return; }   // remote CC / Caption key
  if (!SC.paused || SC.on) return;
  var k = keyName(e);
  if (!SB.ccF && k === "up") { e.preventDefault(); e.stopImmediatePropagation(); SB.ccF = true; scDraw(); return; }
  if (SB.ccF && (k === "down" || k === "back")) { e.preventDefault(); e.stopImmediatePropagation(); SB.ccF = false; scDraw(); return; }
  if (SB.ccF && (k === "left" || k === "right")) { e.preventDefault(); e.stopImmediatePropagation(); if (!e.repeat) sbCycle(k === "left" ? -1 : 1); scDraw(); return; }
  if (SB.ccF && k === "enter") { e.preventDefault(); e.stopImmediatePropagation(); sbToggle(); scDraw(); return; }
}, true);
