/* NickFlix 4.30.0+ - Player pause overlay (OSD):
   - Clean left label above the bar ("Paused") and concise remaining time ("-2:24:04").
   - Auto-shows minimal buffer details on pause (time ahead + percent) on the Buffer chip.
   - Expands full buffer details panel when Buffer is selected/focused (plus OK still opens full ASCII screen).
   - Shows active stream source (Real-Debrid / iBoostv / Local / Direct) and whether Real-Debrid is engaged. */
"use strict";
(function () {
  if (typeof scDraw !== "function") return;
  var lastPoll = 0;

  function fmtAhead(sec) {
    if (sec == null || isNaN(sec)) return "";
    sec = Math.max(0, Math.round(sec));
    if (sec >= 60) {
      var m = Math.floor(sec / 60), s = sec % 60;
      return m + "m " + (s < 10 ? "0" : "") + s + "s ahead";
    }
    return sec + "s ahead";
  }

  function getModel() {
    try {
      if (typeof n4BufModel === "function") return n4BufModel();
    } catch (e) {}
    return null;
  }

  function getSrc(m) {
    var direct = false;
    try {
      if (typeof pxCfg === "function" && !pxCfg().on) direct = true;
      else if (typeof pxIsOurs === "function" && typeof P === "object" && P.curURL && !pxIsOurs(P.curURL)) direct = true;
    } catch (e) {}
    if (direct && !m) {
      return { key: "direct", label: "Direct (iBoostv)", node: "DIRECT", debrid: "off", debridText: "Debrid Off" };
    }
    if (typeof n3SourceInfo === "function") return n3SourceInfo(m || {});
    var src = String((m && m.source) || "").toLowerCase();
    if (src === "real-debrid") return { key: "real-debrid", label: "Real-Debrid", node: "REAL-DEBRID", debrid: "engaged", debridText: "Debrid Engaged" };
    if (m && m.pinned) return { key: "local", label: "Local (NAS)", node: "LOCAL NAS", debrid: "local", debridText: "Downloaded" };
    return { key: "iboostv", label: "iBoostv", node: "IBOOSTV", debrid: "off", debridText: "Debrid Off" };
  }

  function ensureSrcBadge(el) {
    var b = el.querySelector(".n430-src-badge");
    if (!b) {
      b = document.createElement("div");
      b.className = "n430-src-badge";
      var top = el.querySelector(".n4-top");
      if (top) top.appendChild(b); else el.appendChild(b);
    }
    return b;
  }

  function ensureBufPanel(el) {
    var p = el.querySelector(".n430-buf-panel");
    if (!p) {
      p = document.createElement("div");
      p.className = "n430-buf-panel off";
      el.appendChild(p);
    }
    return p;
  }

  function esc(s) { return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"); }

  function renderPauseInfo(el) {
    var m = getModel();
    var si = getSrc(m);
    var pct = (m && typeof n3Pct === "function") ? n3Pct(m) : null;

    /* 1. Source + Real-Debrid engaged badge */
    var badge = ensureSrcBadge(el);
    badge.className = "n430-src-badge src-" + si.key + " db-" + si.debrid;
    badge.innerHTML = '<span class="n430-src-dot"></span>' +
      '<span class="n430-src-lbl">Source: <b>' + esc(si.label) + '</b></span>' +
      '<span class="n430-src-sep">·</span>' +
      '<span class="n430-src-db">' + esc(si.debridText) + '</span>';

    /* 2. Minimal buffer readout on the Buffer chip (auto-shown on pause) */
    var bc = el.querySelector(".n4-bc");
    var bufFocused = !!(typeof N4 === "object" && N4.bcF);
    if (bc) {
      var bt = bc.querySelector(".n4-bct");
      var bs = bc.querySelector(".n4-bcs");
      var parts = [];
      if (m) {
        var ah = fmtAhead(m.ahead_s);
        if (ah) parts.push(ah);
        else if (m.ahead_mb != null) parts.push(Math.round(m.ahead_mb) + " MB");
        if (pct != null) parts.push(pct + "%");
      }
      var mini = parts.length ? parts.join(" · ") : (m ? "measuring…" : "");
      if (bt) bt.textContent = mini ? ("Buffer  ·  " + mini) : "Buffer";
      if (bs) bs.textContent = bufFocused ? "OK full screen" : "";
    }

    /* 3. Expanded full buffer details panel when Buffer chip is selected/focused */
    var panel = ensureBufPanel(el);
    if (!bufFocused) {
      panel.classList.add("off");
      return;
    }
    panel.classList.remove("off");
    if (!m) {
      panel.innerHTML = '<div class="n430-bp-h">Buffer Details</div>' +
        '<div class="n430-bp-pipe">' + esc(si.node) + ' ══▶ TV</div>' +
        '<div class="n430-bp-note">Waiting for live proxy buffer stats…</div>';
      return;
    }
    var resv = fmtAhead(m.ahead_s) || (m.ahead_mb != null ? Math.round(m.ahead_mb) + " MB ahead" : "measuring…");
    var pctTxt = pct != null ? pct + "%" : "…";
    var disk = m.stored_mb != null ? (m.stored_mb >= 1024 ? (m.stored_mb / 1024).toFixed(2) + " GB" : Math.round(m.stored_mb) + " MB") : "—";
    var speed = m.ratio != null ? m.ratio.toFixed(1) + "×" + (m.intake != null && m.br ? " (" + (+m.intake).toFixed(1) + "/" + (+m.br).toFixed(1) + " Mb/s)" : "") : "—";
    var target = (typeof n3Clock === "function" ? n3Clock(m.target) : (m.target + "s")) + (m.full ? " · full" : (m.eta_s != null && typeof n3Clock === "function" ? " · ETA " + n3Clock(m.eta_s) : ""));
    var stTxt = { full: "Full", filling: "Filling", paced: "Paced", outage: "Outage", missing: "Missing" }[m.state] || (m.state || "Active");
    panel.innerHTML =
      '<div class="n430-bp-h"><span>Buffer Details</span><b>' + esc(pctTxt) + '</b></div>' +
      '<div class="n430-bp-pipe">' + esc(si.node) + ' ══▶ NAS spool ══▶ TV</div>' +
      '<div class="n430-bp-bar"><i style="width:' + (pct != null ? Math.max(0, Math.min(100, pct)) : 0) + '%"></i></div>' +
      '<div class="n430-bp-grid">' +
        '<div><span>Reserve</span><b>' + esc(resv) + '</b></div>' +
        '<div><span>On disk</span><b>' + esc(disk) + '</b></div>' +
        '<div><span>Speed</span><b>' + esc(speed) + '</b></div>' +
        '<div><span>Target</span><b>' + esc(target) + '</b></div>' +
        '<div><span>State</span><b>' + esc(stTxt) + '</b></div>' +
        '<div><span>Debrid</span><b>' + esc(si.debridText) + '</b></div>' +
      '</div>' +
      '<div class="n430-bp-foot">Press OK for full ASCII buffer screen</div>';
  }

  var _scDraw430o = scDraw;
  scDraw = function () {
    var r = _scDraw430o.apply(this, arguments);
    try {
      var el = SC.el; if (!el) return r;
      var pausedOnly = !!SC.paused && !SC.on;
      el.classList.toggle("n430o", pausedOnly);
      if (!pausedOnly) {
        var p0 = el.querySelector(".n430-buf-panel"); if (p0) p0.classList.add("off");
        return r;
      }
      var ps = el.getElementsByClassName("sc-ps")[0];
      if (ps && ps.textContent !== "❙❙  Paused") ps.textContent = "❙❙  Paused";
      var rem = el.getElementsByClassName("sc-rem")[0];
      if (rem) { var t = rem.textContent.replace(/\s*left\s*$/, ""); if (t !== rem.textContent) rem.textContent = t; }
      var cc = el.querySelector(".sb-cc");
      if (cc && typeof SB === "object" && !SB.ccF && !SB.busy && !SB.status) {
        var ct = cc.querySelector(".sb-cct");
        var lab = SB.sel === "off" ? "Off" : (typeof sbLabel === "function" ? sbLabel() : "On");
        if (ct && ct.textContent !== lab) ct.textContent = lab;
        var cs = cc.querySelector(".sb-ccs"); if (cs && cs.textContent) cs.textContent = "";
      }
      /* Keep proxy stats fresh while paused (throttled every 2.5s) */
      var nowTs = Date.now();
      if (typeof n3Refresh === "function" && typeof pxCfg === "function" && pxCfg().on && nowTs - lastPoll > 2500) {
        lastPoll = nowTs;
        try { n3Refresh(); } catch (e0) {}
      }
      renderPauseInfo(el);
    } catch (e) {}
    return r;
  };
})();
