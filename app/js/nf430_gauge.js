/* NickFlix 4.30.0 - reserve build (#nfres) and Buffer screen (#nfbuf): replace the ASCII box-drawing tank
   (misaligned on the Samsung Tizen fonts) with a pixel-aligned HTML/CSS vertical reserve gauge.
   The ASCII tank spans are kept in the DOM (tests / text) but hidden; the gauge is an absolutely positioned
   element inside the <pre>, so it never depends on font glyph widths. Display only. */
"use strict";
(function () {
  function gauge(e) {
    var g = e.querySelector(".n430g");
    if (!g) {
      g = document.createElement("div"); g.className = "n430g";
      g.innerHTML = '<div class="n430g-cap"></div><div class="n430g-body"><div class="n430g-fill"></div></div><div class="n430g-pct"></div>';
      e.appendChild(g);
    }
    return g;
  }
  function place(e, pct, full) {
    var tks = e.querySelectorAll(".tk"), g = gauge(e);
    if (!tks.length) { g.style.display = "none"; return; }
    for (var i = 0; i < tks.length; i++) tks[i].classList.add("n430g-hide");
    var pcs = e.querySelectorAll(".pc"); for (var j = 0; j < pcs.length; j++) pcs[j].classList.add("n430g-hide");
    var first = tks[0], last = tks[tks.length - 1];
    var top = first.offsetTop, bottom = last.offsetTop + last.offsetHeight;
    var left = first.offsetLeft;
    g.style.display = "block";
    g.style.left = left + "px";
    g.style.top = top + "px";
    g.style.height = Math.max(60, bottom - top) + "px";
    var p = pct == null ? 0 : Math.max(0, Math.min(100, pct));
    var fill = g.querySelector(".n430g-fill");
    fill.style.height = p + "%";
    g.classList.toggle("full", !!full || p >= 100);
    g.classList.toggle("unknown", pct == null);
    var lab = g.querySelector(".n430g-pct");
    var t = pct == null ? "\u2026" : Math.round(p) + "%";
    if (lab.textContent !== t) lab.textContent = t;
  }
  function pctOf(m) { try { return typeof n3Pct === "function" ? n3Pct(m) : null; } catch (e) { return null; } }
  if (typeof n3ResRender === "function") {
    var _r = n3ResRender;
    n3ResRender = function () {
      var r = _r.apply(this, arguments);
      try { var e = NF423.res && NF423.res.el; if (e) { var m = n3ResModel(); place(e, pctOf(m), m && m.full); } } catch (x) {}
      return r;
    };
  }
  if (typeof n4BufRender === "function") {
    var _b = n4BufRender;
    n4BufRender = function () {
      var r = _b.apply(this, arguments);
      try { var e = BV.el; if (e) { var m = n4BufModel(); if (m) place(e, pctOf(m), m.full); else { var g = e.querySelector(".n430g"); if (g) g.style.display = "none"; } } } catch (x) {}
      return r;
    };
  }
})();
