/* NickFlix 4.35.0 - live TV pause + time-shift buffer (nfproxy 4.26.0).
   OK / Play-Pause on a live channel pauses the picture; nfproxy keeps reading the SAME single upstream connection into a
   disk-backed time-shift buffer. Resume continues from the pause point, so the viewer stays behind live with a cushion.
   Pause screen: buffered-ahead seconds + MB (growing), Resume, Build buffer (auto-resume at the target cushion), Jump to live.
   Settings > Playback > Live TV buffering: buffer on pause, target cushion, max buffer, start-up cushion. */
"use strict";
var NF434 = { on: false, paused: false, build: false, focus: 0, st: null, poll: null, t0: 0, el: null, lastCmd: 0 };

function nf434Get(k, d) { try { var v = localStorage.getItem(k); return v === null ? d : v; } catch (e) { return d; } }
function nf434Set(k, v) { try { localStorage.setItem(k, String(v)); } catch (e) {} }
function nf434Cfg() {
  return { on: nf434Get("nf_live_bufpause", "1") !== "0",
           target: +nf434Get("nf_live_buftarget", "60") || 60,
           cap: +nf434Get("nf_live_bufcap", "30") || 30,
           start: +nf434Get("nf_live_bufstart", "8") || 0 };
}
function nf434ProxyOk() { try { return !!pxCfg().on && pxIsOurs(P.curURL || ""); } catch (e) { return false; } }
function nf434Cmd(cmd, extra, cb) {
  var b = ""; try { b = nf422PxBase(); } catch (e) {}
  if (!b) { if (cb) cb(null); return; }
  var c = nf434Cfg();
  var url = b + "/live/ts?cmd=" + encodeURIComponent(cmd) + "&on=" + (c.on ? 1 : 0) + "&cap_min=" + c.cap + "&start_s=" + c.start + (extra || "");
  getJSON(url, 3000).then(function (s) { if (s) NF434.st = s; if (cb) cb(s); }, function () { if (cb) cb(null); });
}
function nf434FmtS(s) {
  s = Math.max(0, Math.round(+s || 0));
  if (s < 60) return s + " s";
  var m = Math.floor(s / 60); return m + " min " + ((s % 60) < 10 ? "0" : "") + (s % 60) + " s";
}
function nf434TargetLabel(t) { return t < 60 ? t + " s" : (t / 60) + " min"; }

/* ---------- pause screen ---------- */
function nf434El() {
  if (NF434.el) return NF434.el;
  var e = document.createElement("div"); e.id = "nf434-lp"; e.className = "off";
  (document.getElementById("player") || document.body).appendChild(e); NF434.el = e; return e;
}
var NF434_ACTS = ["resume", "build", "live"];
function nf434Draw() {
  var e = nf434El(), s = NF434.st || {}, c = nf434Cfg();
  var aheadS = +s.ahead_s || 0, aheadMb = +s.ahead_mb || 0;
  var tgt = NF434.build ? c.target : Math.max(c.target, 1);
  var pct = Math.max(0, Math.min(100, Math.round(100 * aheadS / tgt)));
  var W = 30, full = Math.round(pct / 100 * W), bar = "";
  for (var j = 0; j < W; j++) bar += j < full ? "\u2501" : "\u2500";
  var title = String(P.title || (P.item && P.item.n) || "");
  var state = NF434.build ? "Building buffer \u00B7 resumes at " + nf434TargetLabel(c.target) : "Paused \u00B7 buffering live";
  var h = "";
  h += '<div class="lp-k">\u275A\u275A LIVE PAUSED</div>';
  h += '<div class="lp-t">' + spEsc(title) + "</div>";
  h += '<div class="lp-s">' + state + "</div>";
  h += '<div class="lp-big">' + nf434FmtS(aheadS) + ' <span>buffered ahead</span></div>';
  h += '<div class="lp-bar"><span class="lp-fill">' + bar.slice(0, full) + '</span><span class="lp-rest">' + bar.slice(full) + '</span>  ' + pct + '%  of ' + nf434TargetLabel(tgt) + "</div>";
  h += '<div class="lp-mb">' + (aheadMb >= 100 ? Math.round(aheadMb) : aheadMb.toFixed(1)) + " MB banked on the QNAP" + (s.disk === false ? " (memory)" : "") + "  \u00B7  max " + c.cap + " min</div>";
  var labels = { resume: "\u25B6  Resume", build: NF434.build ? "\u25CF  Building\u2026" : "\u25CF  Build buffer (" + nf434TargetLabel(c.target) + ")", live: "\u23ED  Jump to live" };
  h += '<div class="lp-acts">' + NF434_ACTS.map(function (a, i) { return '<span class="lp-btn' + (i === NF434.focus ? " foc" : "") + '">' + labels[a] + "</span>"; }).join("") + "</div>";
  h += '<div class="lp-hint">\u25C0 \u25B6  choose      OK  select      BACK  resume</div>';
  if (e.innerHTML !== h) e.innerHTML = h;
}
function nf434Show() { nf434El().className = ""; document.body.classList.add("nf434-paused"); nf434Draw(); }
function nf434Hide() { if (NF434.el) NF434.el.className = "off"; document.body.classList.remove("nf434-paused"); }

function nf434PollStart() {
  clearInterval(NF434.poll);
  NF434.poll = setInterval(function () {
    if (!NF434.paused || !P.open) { clearInterval(NF434.poll); NF434.poll = null; return; }
    nf434Cmd("status", "", function (s) {
      if (!NF434.paused) return;
      nf434Draw();
      if (NF434.build && s && (+s.ahead_s || 0) >= nf434Cfg().target) nf434Resume(false);
    });
  }, 1000);
}
function nf434Pause() {
  if (!P.open || P.vod || NF434.paused) return false;
  var paused = false;
  try { if (P.useAV) { webapis.avplay.pause(); paused = webapis.avplay.getState() === "PAUSED"; } else { var v = $("video"); v.pause(); paused = v.paused; } } catch (e) {}
  if (!paused) return false;
  NF434.paused = true; NF434.build = false; NF434.focus = 0; NF434.t0 = Date.now();
  try { osd("", null, false); } catch (e2) {}
  nf434Cmd("pause", "", function () { nf434Draw(); });
  nf434Show(); nf434PollStart();
  return true;
}
function nf434Resume(jump) {
  if (!NF434.paused) return;
  NF434.paused = false; NF434.build = false; clearInterval(NF434.poll); NF434.poll = null;
  nf434Hide();
  nf434Cmd(jump ? "live" : "resume");
  if (jump) { nf434Reopen("live"); return; }
  try { if (P.useAV) webapis.avplay.play(); else { var pr = $("video").play(); if (pr && pr.catch) pr.catch(function () {}); } } catch (e) {}
  var s = NF434.st || {};
  try { osd("Playing  \u00B7  " + nf434FmtS(s.ahead_s) + " behind live", hintText(), false); } catch (e3) {}
}
function nf434Reopen(mode) {
  /* reopen the TV player on the same proxy channel; the proxy keeps its one upstream connection and serves from the
     pause point (resume) or from the live edge (live) */
  var u = String(P.curURL || (P.urls && P.urls[P.ui]) || "");
  if (!u) return;
  u = u.replace(/([?&])nfts=[^&]*&?/, "$1").replace(/[?&]$/, "");
  u += (u.indexOf("?") >= 0 ? "&" : "?") + "nfts=" + mode;
  try { playURL(u); } catch (e) {}
}
function nf434Build() {
  if (!NF434.paused) return;
  NF434.build = true; nf434Draw();
}
function nf434End() {
  if (!NF434.paused) return;
  NF434.paused = false; NF434.build = false; clearInterval(NF434.poll); NF434.poll = null; nf434Hide();
  nf434Cmd("resume");
}

var _togglePause434 = togglePause;
togglePause = function () {
  if (P.open && !P.vod && !P.dead) {
    if (NF434.paused) { nf434Activate(); return; }
    var c = nf434Cfg();
    if (c.on && nf434ProxyOk() && P.started) { if (nf434Pause()) return; }
  }
  return _togglePause434.apply(this, arguments);
};
function nf434Activate() {
  var a = NF434_ACTS[NF434.focus] || "resume";
  if (a === "resume") nf434Resume(false);
  else if (a === "build") nf434Build();
  else nf434Resume(true);
}
/* Registered by the first capture listener in index.html (before any other app script), because livetv417.js and other
   earlier capture listeners consume live keys and would otherwise stop them before a listener registered here could run. */
function nf434Key(e) {
  if (!NF434.paused || !P.open || !NF434.el || NF434.el.className === "off") return;
  var c = e.keyCode || e.which, name = e.key || "";
  var codes = { 37: "left", 38: "up", 39: "right", 40: "down", 13: "enter", 10009: "back", 27: "back", 8: "back",
                415: "play", 19: "pause", 10252: "playpause", 413: "stop", 417: "ff", 412: "rw", 10073: "chlist", 457: "info" };
  var names = { ArrowLeft: "left", Left: "left", ArrowRight: "right", Right: "right", ArrowUp: "up", Up: "up", ArrowDown: "down", Down: "down",
                Enter: "enter", Accept: "enter", Escape: "back", GoBack: "back", Back: "back", XF86Back: "back", BrowserBack: "back",
                MediaPlay: "play", MediaPause: "pause", MediaPlayPause: "playpause", MediaStop: "stop" };
  var k = codes[c] || names[name] || (typeof keyName === "function" ? keyName(e) : null);
  if (!k) return;
  e.preventDefault(); e.stopPropagation();
  if (e.stopImmediatePropagation) e.stopImmediatePropagation();
  if (k === "left") { NF434.focus = (NF434.focus + NF434_ACTS.length - 1) % NF434_ACTS.length; nf434Draw(); }
  else if (k === "right") { NF434.focus = (NF434.focus + 1) % NF434_ACTS.length; nf434Draw(); }
  else if (k === "enter") nf434Activate();
  else if (k === "play" || k === "playpause") nf434Resume(false);
  else if (k === "back" || k === "stop") nf434Resume(false);
  /* up / down / pause: stay on the pause screen */
}

var _zap434 = zap;
zap = function (d) { nf434End(); return _zap434.apply(this, arguments); };
var _closePlayer434 = closePlayer;
closePlayer = function () { nf434End(); return _closePlayer434.apply(this, arguments); };
var _startPlayback434 = startPlayback;
startPlayback = function () {
  nf434End();
  var r = _startPlayback434.apply(this, arguments);
  try { if (!P.vod && nf434ProxyOk()) setTimeout(function () { if (P.open && !P.vod) nf434Cmd("config"); }, 800); } catch (e) {}
  return r;
};

/* ---------- Settings > Playback > Live TV buffering ---------- */
if (typeof stPlayback === "function") {
  var _stPlayback434 = stPlayback;
  stPlayback = function (inner, ln) {
    _stPlayback434(inner, ln);
    var c = nf434Cfg();
    inner.appendChild(ce("div", "s-sec", "Live TV buffering"));
    stRow(inner, ln, { key: "lv:bp", ic: "\u23F8\uFE0F", t: "Buffer on pause (live TV)", d: "OK or Pause on a live channel pauses the picture while the QNAP keeps recording the live feed. Resume continues where you paused, behind live, with a cushion that absorbs provider hiccups.",
      get: function () { return nf434Cfg().on; }, set: function (v) { nf434Set("nf_live_bufpause", v ? "1" : "0"); nf434Cmd("config"); } });
    stRow(inner, ln, { key: "lv:bt", ic: "\u25CE", t: "Build buffer target", d: "\"Build buffer\" on the live pause screen resumes by itself once this much is banked.",
      val: function () { return nf434TargetLabel(nf434Cfg().target); },
      act: function (r, paint) { var o = [30, 60, 120, 300], cur = nf434Cfg().target; nf434Set("nf_live_buftarget", o[(o.indexOf(cur) + 1) % o.length] || 60); paint(); } });
    stRow(inner, ln, { key: "lv:bc", ic: "\u25A4", t: "Max live buffer", d: "Longest time-shift the QNAP keeps on disk for the channel you are watching (also capped at 3 GB).",
      val: function () { return nf434Cfg().cap + " min"; },
      act: function (r, paint) { var o = [10, 30, 60, 120], cur = nf434Cfg().cap; nf434Set("nf_live_bufcap", o[(o.indexOf(cur) + 1) % o.length] || 30); paint(); nf434Cmd("config"); } });
    stRow(inner, ln, { key: "lv:bs", ic: "\u25B7", t: "Live start-up cushion", d: "How far behind live a channel starts. A few seconds behind live means provider hiccups are absorbed from the first minute.",
      val: function () { var s = nf434Cfg().start; return s ? s + " s" : "Off"; },
      act: function (r, paint) { var o = [0, 8, 15, 30], cur = nf434Cfg().start; var i = o.indexOf(cur); nf434Set("nf_live_bufstart", o[(i + 1) % o.length]); paint(); nf434Cmd("config"); } });
  };
}
