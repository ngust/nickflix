/* NickFlix 4.22.0
   1. Dead live channels: the home proxy (nfproxy 4.19.4) checks the live channels this TV can show, one at a time and only while
      nothing plays, and lists the ones that fail twice at GET <proxy>/chk/dead. They are hidden everywhere (rows, groups, search,
      My Channels). The list is refreshed every 3 h, and the proxy re-checks at night, so a channel that comes back reappears.
   2. Buffering: through the home proxy a long AVPlay "buffering" with plenty of data waiting at the proxy is waited out (up to 30 s)
      instead of reopening the player after 9 s (the reopen threw AVPlay's buffer away and re-read the file head: every 4K stall
      took twice as long). 4K / UHD titles get a deeper AVPlay cushion.
   3. A terminal-style loader (braille spinner, block progress bar, shimmering status line) while a title loads or buffers, with
      the real buffer percent and the MB / seconds waiting at the home proxy. One light timer (8 fps) only while it is visible. */
"use strict";
var NF422 = { dead: {}, deadN: 0, deadT: 0, postedT: 0, bufWaitMax: 30000, sp: { on: false, t: null, f: 0, pct: null, stage: "", px: null, pxAt: 0, pxBusy: false, el: null, shim: 0 } };

/* ---------- 1. dead live channels ---------- */
(function () { try { var c = lsGet("nf_deadch", null); if (c && c.ids) { c.ids.forEach(function (i) { NF422.dead[i] = 1; }); NF422.deadN = c.ids.length; NF422.deadT = c.t || 0; } } catch (e) {} })();
function nf422PxBase() { var L = pxUrls(); if (!L.length) return ""; return pxNorm((PX.ok === true && PX.url) ? PX.url : (pxCfg().url || L[0])); }
function nf422IsDead(it) { return !!(it && it.t === "live" && NF422.dead[it.id]); }
var _itemOK422 = itemOK;
itemOK = function (it) { if (nf422IsDead(it)) return false; return _itemOK422(it); };
var _chanOK422 = chanOK;
chanOK = function (ch) { if (ch && NF422.dead[ch.id]) return false; return _chanOK422(ch); };
function nf422FetchDead(force) {
  var b = nf422PxBase(); if (!b) return;
  if (!force && Date.now() - NF422.deadT < 3 * 3600000) return;
  getJSON(b + "/chk/dead", 8000).then(function (d) {
    if (!d || !d.ok || !Array.isArray(d.dead)) return;
    var m = {}; d.dead.forEach(function (i) { m[i] = 1; });
    var changed = d.dead.length !== NF422.deadN || d.dead.some(function (i) { return !NF422.dead[i]; });
    NF422.dead = m; NF422.deadN = d.dead.length; NF422.deadT = Date.now();
    lsSet("nf_deadch", { t: NF422.deadT, ids: d.dead, full: d.full || 0 });
    if (changed) { for (var k in cache) if (k.indexOf("live:") === 0 && Array.isArray(cache[k])) cache[k] = cache[k].filter(function (x) { return !m[x.id]; }); }
  }, function () {});
}
/* the ids this profile can show (live only, not PPV/event slots, which are empty most of the day) go to the proxy at most every 12 h */
function nf422PostIds() {
  var b = nf422PxBase(); if (!b || !CH.all || !window.PD || !PD.st) return;
  var key = "nf_chk_post_" + ((window.PF && PF.id) || "p");
  var last = +lsGet(key, 0) || 0; if (Date.now() - last < 12 * 3600000) return;
  var ids = [];
  CH.all.forEach(function (ch) { var c = chanCat(ch); if (c && c.ltype !== "PPV & Events" && _chanOK422(ch)) ids.push(ch.id); });
  if (!ids.length) return;
  try {
    var x = new XMLHttpRequest(); x.open("POST", b + "/chk/ids", true); x.timeout = 15000; x.setRequestHeader("Content-Type", "application/json");
    x.onload = function () { if (x.status === 200) lsSet(key, Date.now()); };
    x.send(JSON.stringify({ ids: ids, u: account.username, p: account.password }));   // the account stays in the proxy's RAM (it already gets it in every stream URL)
  } catch (e) {}
}
var _ensureIndex422 = ensureIndex;
ensureIndex = function () {
  var p = _ensureIndex422.apply(this, arguments);
  try { p.then(function () { setTimeout(function () { try { nf422PostIds(); } catch (e) {} }, 20000); }); } catch (e) {}
  return p;
};
setTimeout(function () { nf422FetchDead(true); }, 4000);
setInterval(function () { if (!P.open) nf422FetchDead(false); }, 600000);

/* ---------- 2. buffering ---------- */
function nf422Is4K() { return /\b(4K|UHD|2160P?)\b/i.test(String(P.title || "")); }
var _pbBufFor422 = pbBufFor;
pbBufFor = function (live) {
  var o = _pbBufFor422(live);
  if (!live && nf422Is4K()) { o.play = Math.max(o.play, 30); o.resume = Math.max(o.resume, 40); o.to = Math.max(o.to, 50); }   // 4K: deeper cushion for bitrate peaks
  return o;
};
function nf422PxStatus(cb) {
  var b = nf422PxBase(); if (!b) { cb(null); return; }
  getJSON(b + "/status", 2500).then(cb, function () { cb(null); });
}
var _pbRecoverLong422 = pbRecoverLong;
pbRecoverLong = function (gen) {
  if (gen !== PB.gen || !P.open) return;
  var waited = PB.bufAt ? Date.now() - PB.bufAt : 0;
  if (P.vod && PB.bufAt && pxIsOurs(P.curURL || "") && waited < NF422.bufWaitMax) {
    nf422PxStatus(function (s) {
      if (gen !== PB.gen || !P.open || !PB.bufAt) return;
      var v = s && s.vod;
      if (v && v.ahead_mb >= 8) {   // the proxy has the data: AVPlay is refilling by itself; a reopen would only start over
        pdiag("buf-wait-proxy", Math.round(waited / 1000) + "s ahead " + v.ahead_mb + "MB");
        clearTimeout(PB.bwT); PB.bwT = setTimeout(function () { pbRecoverLong(gen); }, 5000); return;
      }
      _pbRecoverLong422(gen);
    });
    return;
  }
  _pbRecoverLong422(gen);
};

/* ---------- 3. terminal-style loader ---------- */
var SPF = ["\u280B", "\u2819", "\u2839", "\u2838", "\u283C", "\u2834", "\u2826", "\u2827", "\u2807", "\u280F"];
var SPB = ["", "\u258F", "\u258E", "\u258D", "\u258C", "\u258B", "\u258A", "\u2589"];
function spEsc(s) { return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"); }
function spBar(pct, w, f) {
  var s = "";
  if (pct == null) {   // unknown amount: a glowing block sweeps along the track
    var pos = f % (w + 6) - 3, ramp = ["\u2591", "\u2592", "\u2593", "\u2588", "\u2593", "\u2592", "\u2591"];
    for (var i = 0; i < w; i++) { var d = i - pos + 3; s += d >= 0 && d < ramp.length ? ramp[d] : "\u00B7"; }
    return s;
  }
  var cells = Math.max(0, Math.min(1, pct / 100)) * w, full = Math.floor(cells), part = Math.floor((cells - full) * 8);
  for (var j = 0; j < w; j++) s += j < full ? "\u2588" : (j === full && part ? SPB[part] : "\u2591");
  return s;
}
function spShimmer(text, f) {   // a bright band runs across the status line
  var n = text.length, c = f % (n + 12) - 6, out = "";
  for (var i = 0; i < n; i++) { var d = Math.abs(i - c); out += '<span class="s' + (d < 1.5 ? 3 : d < 3 ? 2 : d < 5 ? 1 : 0) + '">' + spEsc(text.charAt(i)) + "</span>"; }
  return out;
}
function spEl() {
  var e = NF422.sp.el; if (e) return e;
  e = document.createElement("pre"); e.id = "nfspin"; e.className = "off";
  var host = $("player") || document.body; host.appendChild(e); NF422.sp.el = e; return e;
}
function spBadge() { var b = $("nf-rc"); return b && b.style.display !== "none" ? b.textContent : ""; }
function spState() {
  if (!P.open || P.dead) return null;
  var st = ""; try { if (P.useAV) st = webapis.avplay.getState(); } catch (e) {}
  if (st === "PAUSED" && !PB.rfT) return null;
  var badge = spBadge(), osdS = ($("osd-status") || {}).textContent || "";
  var pm = osdS.match(/(?:buffer|Buffer)[^0-9%]*(\d{1,3})%/), pct = pm ? +pm[1] : null, stage = "";
  if (PB.rfT) { var m = badge.match(/(\d+)s/), left = m ? +m[1] : 0; NF422.sp.rfTot = Math.max(NF422.sp.rfTot || 0, left); stage = "building a bigger cushion"; pct = NF422.sp.rfTot ? Math.round(100 * (NF422.sp.rfTot - left) / NF422.sp.rfTot) : null; }
  else { NF422.sp.rfTot = 0; if (/Reconnecting/.test(badge)) stage = "reconnecting" + ((badge.match(/\((\d+)\)/) || [])[1] ? " (try " + badge.match(/\((\d+)\)/)[1] + ")" : ""); else if (!P.started) stage = pct != null ? "building buffer" : "opening stream"; else if (PB.bufAt) stage = "refilling buffer"; }
  if (!stage) return null;
  if (stage === "refilling buffer" && pm == null) pct = null;
  return { stage: stage, pct: pct };
}
function spProxyLine(s) {
  var px = NF422.sp.px; if (!px || Date.now() - NF422.sp.pxAt > 6000) return null;
  if (P.vod && px.vod) {
    var v = px.vod, a = v.ahead_mb || 0;
    return { a: a.toFixed(1) + " MB ahead" + (v.cushion_s ? " \u00B7 " + Math.round(v.cushion_s) + " s" : ""), b: (v.intake_mbps || 0).toFixed(1) + " Mb/s in \u00B7 " + (v.send_mbps || 0).toFixed(1) + " Mb/s to TV", pct: Math.min(100, Math.round(100 * a / 64)) };
  }
  if (!P.vod && px.live) { var l = px.live; return { a: (l.ring_s || 0).toFixed(1) + " s in the cushion", b: Math.round((l.kbps || 0) / 100) / 10 + " Mb/s live feed", pct: Math.min(100, Math.round(100 * (l.ring_s || 0) / 20)) }; }
  return null;
}
function spPoll() {
  var S = NF422.sp; if (S.pxBusy || Date.now() - S.pxAt < 1500 || !pxIsOurs(P.curURL || "")) return;
  S.pxBusy = true; nf422PxStatus(function (s) { S.pxBusy = false; if (s) { S.px = s; S.pxAt = Date.now(); } });
}
function spRender(st) {
  var S = NF422.sp, f = S.f, e = spEl(), w = 30, pxl = spProxyLine(), pct = st.pct;
  var pctSrc = pct != null ? "player" : "";
  if (pct == null && pxl && st.stage !== "opening stream") { pct = pxl.pct; pctSrc = "proxy"; }
  var title = String(P.title || "").replace(/\s+/g, " "); if (title.length > 44) title = title.slice(0, 43) + "\u2026";
  var via = pxIsOurs(P.curURL || "") ? "home proxy " + nf422PxBase().replace(/^https?:\/\//, "") : "provider (direct)";
  var dots = ["   ", ".  ", ".. ", "..."][Math.floor(f / 3) % 4];
  var L = [];
  L.push('<span class="sp">' + SPF[f % SPF.length] + '</span> <span class="hd">nickflix</span> <span class="dim">\u25B8</span> ' + spEsc(st.stage) + ' <span class="ti">' + spEsc(title) + "</span>");
  L.push('  <span class="bar">' + spBar(pct, w, f) + '</span> ' + (pct != null ? '<span class="pc">' + ("  " + pct).slice(-3) + "%</span>" : '<span class="dim"> ...</span>') + (pctSrc === "proxy" ? '<span class="dim"> cushion</span>' : ""));
  L.push('  <span class="dim">\u251C\u2500</span> source   ' + spEsc(via));
  if (pxl) { L.push('  <span class="dim">\u251C\u2500</span> buffer   ' + spEsc(pxl.a)); L.push('  <span class="dim">\u251C\u2500</span> network  ' + spEsc(pxl.b)); }
  L.push('  <span class="dim">\u2514\u2500</span> ' + spShimmer((st.stage === "opening stream" ? "negotiating stream" : st.stage === "reconnecting" ? "re-establishing connection" : "streaming bytes into the player") + dots, f));
  e.innerHTML = L.join("\n");
}
function spTick() {
  var S = NF422.sp, st = spState();
  if (!st) { S.miss = (S.miss || 0) + 1; if (S.miss >= 3) spStop(); return; }
  S.miss = 0; S.f++;
  if (!S.on) { S.on = true; spEl().className = ""; document.body.classList.add("nfspin-on"); }
  if (S.f % 4 === 0) spPoll();
  spRender(st);
}
function spStop() {
  var S = NF422.sp; clearInterval(S.t); S.t = null; S.miss = 0;
  if (S.on) { S.on = false; if (S.el) { S.el.className = "off"; S.el.innerHTML = ""; } document.body.classList.remove("nfspin-on"); }
}
function spKick() { var S = NF422.sp; if (S.t) return; S.t = setInterval(spTick, 125); }
var _osd422 = osd;
osd = function (status, hint, stay) { var r = _osd422.apply(this, arguments); if (P.open) spKick(); return r; };
var _pbBadge422 = pbBadge;
pbBadge = function (txt) { var r = _pbBadge422.apply(this, arguments); if (txt && P.open) spKick(); return r; };
var _startPlayback422 = startPlayback;
startPlayback = function () { var r = _startPlayback422.apply(this, arguments); spKick(); return r; };
var _closePlayer422 = closePlayer;
closePlayer = function () { spStop(); return _closePlayer422.apply(this, arguments); };
