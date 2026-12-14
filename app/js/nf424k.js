/* NickFlix 4.24.0: first-in-line player key hook for the pause menu's Buffer screen chip (see nf424.js). Loaded before subkeys.js. */
"use strict";
window.addEventListener("keydown", function (e) { try { if (typeof window.N4K === "function") window.N4K(e); } catch (x) {} }, true);
