/* NickFlix 4.17 - Live TV clean-up: what's on is front and centre.
   1) "Now on" dock: when a TV channel is focused anywhere (TV hub, pages, My List, Search) a bar at the bottom shows
      the logo, channel, the current show in big type, its time range with a progress bar and minutes left, and
      what's up next. No guide data: it says so and shows the channel's group instead.
   2) Player info card (live): logo, channel number in the list, LIVE badge, now / time / progress / next.
      It shows on tune, on zap (instantly, before the stream connects) and on OK / INFO.
   3) Channel list in the player: LEFT or CH LIST opens a list of the channels you came from, each with what's
      on now. UP/DOWN move, OK tunes (the old stream is closed first; one connection), BACK or RIGHT closes.
   Guide data comes from the existing get_short_epg queue (getEpg); no extra stream connections. */
"use strict";
var LV = { dock: null, it: null, epT: null, panel: null, pl: null, pi: 0, pT: null, pEpT: null };
(function () { try { if (window.tizen && tizen.tvinputdevice) ["ChannelList", "Info"].forEach(function (k) { try { tizen.tvinputdevice.registerKey(k); } catch (e) {} }); } catch (e2) {} })();

/* ---------- pure helpers (tested) ---------- */
function lvEpgParts(v, now) {
  v = v || []; now = now || Date.now();
  var cur = null, nx = null;
  for (var i = 0; i < v.length; i++) { var e = v[i]; if (!cur && e.s <= now && e.e > now) cur = e; else if (!nx && e.s > now) nx = e; }
  var pct = cur ? Math.max(0, Math.min(100, Math.round(100 * (now - cur.s) / Math.max(1, cur.e - cur.s)))) : 0;
  var left = cur ? Math.max(0, Math.round((cur.e - now) / 60000)) : 0;
  return { cur: cur, nx: nx, pct: pct, left: left };
}
function lvLeftTxt(min) { return min >= 60 ? Math.floor(min / 60) + " h " + (min % 60) + " min left" : min <= 1 ? "ending now" : min + " min left"; }
function lvRange(e) { return fmtClock(e.s) + " \u2013 " + fmtClock(e.e); }
function lvCachedEpg(id) { var c = EPG.c[id]; return c && c.v && Date.now() - c.t < 600000 ? c.v : null; }
function lvCatName(it) { try { var c = catById["live:" + it.c]; return c ? (c.title || c.name || "") : ""; } catch (e) { return ""; } }
function lvLogo(it, cls) { var w = ce("div", (cls || "lv-logo") + " l"); try { w.appendChild(chanArt(it)); } catch (e) { w.appendChild(ce("div", "art", it.n)); } return w; }
function lvIsChan(it) { return !!(it && it.t === "live" && it.id != null); }

/* ---------- 1) "Now on" dock ---------- */
function lvDock() {
  if (LV.dock) return LV.dock;
  var d = ce("div", "hidden"); d.id = "lv-dock";
  d.innerHTML = '<div class="lvd-logo"></div><div class="lvd-main"><div class="lvd-ch"><span class="lv-live">\u25CF LIVE</span><span class="lvd-name"></span><span class="lvd-cat"></span></div>' +
    '<div class="lvd-now"></div><div class="lvd-time"><span class="lvd-range"></span><div class="lv-bar"><div></div></div><span class="lvd-left"></span></div></div>' +
    '<div class="lvd-next"><div class="lvd-nl">UP NEXT</div><div class="lvd-nt"></div><div class="lvd-ns"></div></div><div class="lvd-hint">OK  watch</div>';
  document.body.appendChild(d); LV.dock = d; return d;
}
function lvQ(root, c) { return root.getElementsByClassName(c)[0]; }
function lvFill(root, it, v) {
  var p = lvEpgParts(v), q = function (c) { return lvQ(root, c); };
  var now = q("lvd-now") || q("lvo-now"), rng = q("lvd-range") || q("lvo-range"), lf = q("lvd-left") || q("lvo-left"), bar = lvQ(root, "lv-bar");
  root.classList.toggle("noepg", !p.cur);
  if (p.cur) { now.textContent = p.cur.t; rng.textContent = lvRange(p.cur); lf.textContent = lvLeftTxt(p.left); bar.firstChild.style.width = Math.max(2, p.pct) + "%"; }
  else { now.textContent = v ? "No guide info for this channel" : "Loading guide\u2026"; rng.textContent = ""; lf.textContent = ""; bar.firstChild.style.width = "0"; }
  var nt = q("lvd-nt") || q("lvo-nt"), ns = q("lvd-ns") || q("lvo-ns"), nb = q("lvd-next") || q("lvo-next");
  if (p.nx) { nb.style.visibility = ""; nt.textContent = p.nx.t; ns.textContent = fmtClock(p.nx.s) + (p.nx.e ? " \u2013 " + fmtClock(p.nx.e) : ""); }
  else nb.style.visibility = "hidden";
}
function lvShowDock(it) {
  var d = lvDock(), same = LV.it === it; LV.it = it;
  if (!same) {
    var lg = lvQ(d, "lvd-logo"); lg.textContent = ""; lg.appendChild(lvLogo(it, "lv-logo"));
    lvQ(d, "lvd-name").textContent = it.n || ""; lvQ(d, "lvd-cat").textContent = lvCatName(it);
  }
  lvFill(d, it, lvCachedEpg(it.id));
  d.classList.remove("hidden"); document.body.classList.add("lv-docked");
  clearTimeout(LV.epT);
  if (!lvCachedEpg(it.id)) LV.epT = setTimeout(function () {   // only fetch once the focus settles (scrolling stays light)
    if (LV.it !== it) return;
    getEpg(it.id).then(function (v) { if (LV.it === it && !P.open) lvFill(d, it, v || []); });
  }, 260);
}
function lvHideDock() { LV.it = null; clearTimeout(LV.epT); if (LV.dock) LV.dock.classList.add("hidden"); document.body.classList.remove("lv-docked"); }
function lvItemOf(el) {
  if (!el) return null; if (el._it) return el._it;
  try { if (V.zone === "rows") { var r = V.rows[V.r]; if (r && r.rendered && r.rendered[r.col] === el) return r.items[r.col]; } } catch (e) {}
  try { if (V.zone === "search" && S.pane === "res") { var sr = S.res[S.rl]; if (sr && sr.els[sr.col] === el) return sr.items[sr.col]; } } catch (e2) {}
  return null;
}
function lvOnFocus(el) {
  var it = lvItemOf(el);
  if (lvIsChan(it) && !P.open && !D.open && !OV.top()) lvShowDock(it); else lvHideDock();
}
var _cardEl417 = cardEl;
cardEl = function (item) { var c = _cardEl417.apply(this, arguments); c._it = item; return c; };
var _setF417 = setF;
setF = function (el) { _setF417(el); try { lvOnFocus(el); } catch (e) {} };
setInterval(function () { if (LV.it && LV.dock && !LV.dock.classList.contains("hidden")) lvFill(LV.dock, LV.it, lvCachedEpg(LV.it.id)); }, 30000);

/* ---------- 2) player info card for live ---------- */
function lvOsdCard() {
  var c = $("osd-live"); if (c) return c;
  c = ce("div", ""); c.id = "osd-live";
  c.innerHTML = '<div class="lvo-logo"></div><div class="lvo-main"><div class="lvo-ch"><span class="lvo-num"></span><span class="lv-live">\u25CF LIVE</span><span class="lvo-name"></span><span class="lvo-clock"></span></div>' +
    '<div class="lvo-now"></div><div class="lvo-time"><span class="lvo-range"></span><div class="lv-bar"><div></div></div><span class="lvo-left"></span></div></div>' +
    '<div class="lvo-next"><div class="lvd-nl">UP NEXT</div><div class="lvo-nt"></div><div class="lvo-ns"></div></div>';
  var o = $("osd"); o.insertBefore(c, $("osd-status")); return c;
}
function lvOsdRender(it) {
  var c = lvOsdCard();
  if (!P.open || P.vod || !lvIsChan(it)) { c.style.display = "none"; $("osd").classList.remove("lvmode"); return; }
  c.style.display = ""; $("osd").classList.add("lvmode");
  if (c._it !== it) { c._it = it; var lg = lvQ(c, "lvo-logo"); lg.textContent = ""; lg.appendChild(lvLogo(it, "lv-logo")); }
  lvQ(c, "lvo-name").textContent = it.n || "";
  lvQ(c, "lvo-num").textContent = P.list && P.list.length > 1 ? (P.idx + 1) + " / " + P.list.length : "";
  lvQ(c, "lvo-clock").textContent = fmtClock(Date.now());
  lvFill(c, it, lvCachedEpg(it.id));
  getEpg(it.id).then(function (v) { if (P.open && P.item === it) lvFill(c, it, v || []); });
}
var _osdEpg417 = osdEpg;
osdEpg = function (it) { _osdEpg417(it); try { lvOsdRender(it); } catch (e) {} };
var _zap417 = zap;
zap = function (d) { var r = _zap417.apply(this, arguments); try { lvOsdRender(P.item); } catch (e) {} return r; };
var _startPlayback417 = startPlayback;
startPlayback = function () { lvHideDock(); var r = _startPlayback417.apply(this, arguments); try { if (P.vod) lvOsdRender(null); } catch (e) {} return r; };
var _osd417 = osd;
osd = function (status, hint, stay) { _osd417(status, hint, stay); try { var c = $("osd-live"); if (c && P.open && !P.vod && c.style.display !== "none") { lvQ(c, "lvo-clock").textContent = fmtClock(Date.now()); if (c._it) lvFill(c, c._it, lvCachedEpg(c._it.id)); } } catch (e) {} };

/* ---------- 3) channel list inside the player ---------- */
function lvPanelList() {
  if (P.list && P.list.length) return { list: P.list, idx: Math.max(0, P.idx), own: true };
  var seen = {}, L = [];
  if (P.item) { L.push(P.item); seen[P.item.id] = 1; }
  (PD.hist || []).forEach(function (h) { if (h.it && h.it.t === "live" && !seen[h.it.id]) { seen[h.it.id] = 1; L.push(h.it); } });
  return { list: L.slice(0, 60), idx: 0, own: false };
}
function lvPanelOpen() {
  var s = lvPanelList(); if (!s.list.length) return;
  LV.pl = s; LV.pi = s.idx;
  var p = LV.panel;
  if (!p) { p = ce("div", ""); p.id = "lv-panel"; $("player").appendChild(p); LV.panel = p; }
  p.className = "open"; lvPanelDraw(); lvPanelIdle();
  try { $("osd").classList.add("hide"); } catch (e) {}
}
function lvPanelClose() { if (LV.panel) LV.panel.className = ""; LV.pl = null; clearTimeout(LV.pT); clearTimeout(LV.pEpT); }
function lvPanelIsOpen() { return !!(LV.panel && LV.panel.className === "open" && LV.pl); }
function lvPanelIdle() { clearTimeout(LV.pT); LV.pT = setTimeout(lvPanelClose, 12000); }
var LV_VIS = 8;
function lvPanelDraw() {
  var p = LV.panel, s = LV.pl, n = s.list.length, i0 = Math.max(0, Math.min(LV.pi - 3, n - LV_VIS));
  p.textContent = "";
  var h = ce("div", "lvp-h"); h.appendChild(ce("span", "", "Channels")); h.appendChild(ce("span", "lvp-c", (LV.pi + 1) + " / " + n)); p.appendChild(h);
  var box = ce("div", "lvp-list"); p.appendChild(box);
  var need = [];
  for (var i = i0; i < Math.min(n, i0 + LV_VIS); i++) {
    var it = s.list[i], r = ce("div", "lvp-row" + (i === LV.pi ? " f" : "") + (P.item && it.id === P.item.id ? " cur" : ""));
    r.appendChild(ce("div", "lvp-num", String(i + 1)));
    r.appendChild(lvLogo(it, "lvp-logo"));
    var m = ce("div", "lvp-m"); m.appendChild(ce("div", "lvp-name", it.n));
    var v = lvCachedEpg(it.id), pp = lvEpgParts(v);
    var nw = ce("div", "lvp-now", pp.cur ? pp.cur.t : (v ? "No guide info" : "\u2026")); m.appendChild(nw);
    var b = ce("div", "lv-bar"), f = ce("div"); f.style.width = (pp.cur ? Math.max(2, pp.pct) : 0) + "%"; b.appendChild(f); m.appendChild(b);
    r.appendChild(m);
    if (P.item && it.id === P.item.id) r.appendChild(ce("div", "lvp-tag", "WATCHING"));
    box.appendChild(r);
    if (!v && it.id != null) need.push(it);
  }
  p.appendChild(ce("div", "lvp-hint", "\u25B2 \u25BC  move      OK  watch      BACK  close"));
  clearTimeout(LV.pEpT);
  if (need.length) LV.pEpT = setTimeout(function () {
    var left = need.length;
    need.forEach(function (it) { getEpg(it.id).then(function () { if (--left === 0 && lvPanelIsOpen()) lvPanelDraw(); }); });
  }, 350);
}
function lvPanelKey(k) {
  var s = LV.pl, n = s.list.length; lvPanelIdle();
  if (k === "up") { LV.pi = (LV.pi - 1 + n) % n; lvPanelDraw(); }
  else if (k === "down") { LV.pi = (LV.pi + 1) % n; lvPanelDraw(); }
  else if (k === "back" || k === "right") lvPanelClose();
  else if (k === "enter") {
    var it = s.list[LV.pi]; lvPanelClose();
    if (P.item && it.id === P.item.id) { osd(null, hintText(), false); return; }
    P.list = s.list; P.idx = LV.pi; zap(0);       // zap closes the old stream before connecting the new one
  }
}
window.addEventListener("keydown", function (e) {
  if (!P.open || typeof keyName !== "function") return;
  var c = e.keyCode, k = keyName(e);
  if (lvPanelIsOpen()) {
    if (k === "up" || k === "down" || k === "enter" || k === "back" || k === "left" || k === "right") { e.preventDefault(); e.stopImmediatePropagation(); lvPanelKey(k); }
    return;
  }
  if (P.vod) return;
  if (k === "left" || c === 10073) { e.preventDefault(); e.stopImmediatePropagation(); lvPanelOpen(); return; }
  if (k === "right") { e.preventDefault(); e.stopImmediatePropagation(); osdEpg(P.item); osd(null, hintText(), false); return; }   // 4.18: only LEFT / CH LIST open the list
  if (c === 457) { e.preventDefault(); e.stopImmediatePropagation(); osdEpg(P.item); osd(null, hintText(), false); }
}, true);
var _closePlayer417 = closePlayer;
closePlayer = function () { lvPanelClose(); return _closePlayer417.apply(this, arguments); };
var _hintText417 = hintText;
hintText = function () { var h = _hintText417(); return P.vod ? h : h.replace("BACK  exit", "\u25C0  channel list      BACK  exit"); };
