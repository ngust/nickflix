/* NickFlix 4.30.0 - Player pause overlay (OSD) polish. Visual only: no key handling is changed.
   - Left label above the bar: "Paused" (the remaining time stays once, on the right: "-2:24:04").
   - Top-right chips: concise "CC  Off" / "Buffer" when not focused; focused chips keep their control hints. */
"use strict";
(function () {
  if (typeof scDraw !== "function") return;
  var _scDraw430o = scDraw;
  scDraw = function () {
    var r = _scDraw430o.apply(this, arguments);
    try {
      var el = SC.el; if (!el) return r;
      var pausedOnly = !!SC.paused && !SC.on;
      el.classList.toggle("n430o", pausedOnly);
      if (!pausedOnly) return r;
      var ps = el.getElementsByClassName("sc-ps")[0];
      if (ps && ps.textContent !== "\u2759\u2759  Paused") ps.textContent = "\u2759\u2759  Paused";
      var rem = el.getElementsByClassName("sc-rem")[0];
      if (rem) { var t = rem.textContent.replace(/\s*left\s*$/, ""); if (t !== rem.textContent) rem.textContent = t; }
      var cc = el.querySelector(".sb-cc");
      if (cc && typeof SB === "object" && !SB.ccF && !SB.busy && !SB.status) {
        var ct = cc.querySelector(".sb-cct");
        var lab = SB.sel === "off" ? "Off" : (typeof sbLabel === "function" ? sbLabel() : "On");
        if (ct && ct.textContent !== lab) ct.textContent = lab;
        var cs = cc.querySelector(".sb-ccs"); if (cs && cs.textContent) cs.textContent = "";
      }
      var bc = el.querySelector(".n4-bc");
      if (bc && typeof N4 === "object" && !N4.bcF) {
        var bs = bc.querySelector(".n4-bcs"); if (bs && bs.textContent) bs.textContent = "";
        var bt = bc.querySelector(".n4-bct"); if (bt && bt.textContent !== "Buffer") bt.textContent = "Buffer";
      }
    } catch (e) {}
    return r;
  };
})();
