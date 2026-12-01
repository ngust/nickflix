/* NickFlix 4.17 - better search + voice.
   Matching: accents/punctuation/case folded ("Amelie" finds "Amélie", "spiderman" finds "Spider-Man", "&" = "and"),
   channel prefixes and quality tags ignored ("CA| CBC NEWS HD" -> "cbc news"), typo tolerant (1 typo for 4-6
   letters, 2 for longer; the word being typed counts as a prefix). Ranking: exact > title starts with the query >
   every word starts a title word > contains > typo match; ties go to shorter titles with artwork.
   Results are grouped (Movies / Shows / TV channels), best group first, 40 per group, updated as you type (250 ms).
   Empty box shows your recent searches (per profile). On-screen keyboard gets a big 🎤 Voice key on top: it focuses
   a real text box, which opens the Samsung TV keyboard; its mic (or holding the remote's mic button while the TV
   keyboard is up) dictates straight into the search. Samsung Voice Interaction (public "voicecontrol" privilege) is
   also hooked up where the TV offers it: saying a title fills the search, and play/pause/skip work in the player. */
"use strict";
var SR = { recentKey: "nf_srecent", inp: null, vi: "none" };
var S_QUAL = /\b(4k|uhd|fhd|hd|sd|hevc|h ?265|h ?264|1080p|720p|2160p|multi|vf|vo|vostfr|backup|raw|50fps|60fps)\b/g;
function snorm(s) {
  s = String(s || "");
  try { s = s.normalize("NFD").replace(/[\u0300-\u036f]/g, ""); } catch (e) {}
  return s.toLowerCase().replace(/&/g, " and ").replace(/['\u2019`\u00b4]/g, "").replace(/[^a-z0-9\u0400-\u04ff\u0600-\u06ff]+/g, " ").replace(/\s+/g, " ").trim();
}
function stitle(raw) {
  var s = String(raw || "").replace(/^[|\u2503\s]*(?:[A-Z]{2,3}(?:-[A-Z0-9]{1,3})?|\+18|4K)\s*(?:[|\u2503:]|\s-\s|-\s)\s*/, "");
  s = snorm(s).replace(S_QUAL, " ").replace(/\s+/g, " ").trim();
  return s || snorm(raw);
}
/* optimal-string-alignment distance with an early exit above max */
function sDist(a, b, max) {
  var la = a.length, lb = b.length; if (Math.abs(la - lb) > max) return max + 1;
  var p2 = null, p = [], c, i, j; for (j = 0; j <= lb; j++) p[j] = j;
  for (i = 1; i <= la; i++) {
    c = [i]; var rowMin = i;
    for (j = 1; j <= lb; j++) {
      var cost = a.charCodeAt(i - 1) === b.charCodeAt(j - 1) ? 0 : 1;
      var v = Math.min(p[j] + 1, c[j - 1] + 1, p[j - 1] + cost);
      if (p2 && i > 1 && j > 1 && a.charCodeAt(i - 1) === b.charCodeAt(j - 2) && a.charCodeAt(i - 2) === b.charCodeAt(j - 1)) v = Math.min(v, p2[j - 2] + 1);
      c[j] = v; if (v < rowMin) rowMin = v;
    }
    if (rowMin > max) return max + 1;
    p2 = p; p = c;
  }
  return p[lb];
}
function sAllow(n) { return n <= 3 ? 0 : n <= 6 ? 1 : 2; }
/* score a normalised title t (words tw) for a normalised query q (words qw); 0 = no match */
function sScore(q, qw, t, tw, memo, tcc) {
  if (!q || !t) return 0;
  if (t === q) return 1000;
  if (t.indexOf(q) === 0) return 900 - Math.min(60, t.length - q.length);
  var qc = q.replace(/ /g, ""), tc = tcc != null ? tcc : t.replace(/ /g, "");
  if (tc === qc) return 960;
  if (qc.length >= 4 && tc.indexOf(qc) === 0) return 860 - Math.min(60, tc.length - qc.length);
  var all = true, i, j;
  for (i = 0; i < qw.length && all; i++) { var hit = false; for (j = 0; j < tw.length; j++) if (tw[j].indexOf(qw[i]) === 0) { hit = true; break; } all = hit; }
  if (all) return 760 + (tw[0].indexOf(qw[0]) === 0 ? 40 : 0) - Math.min(40, tw.length * 3);
  var at = t.indexOf(q);
  if (at >= 0) return 640 - Math.min(40, at);
  if (qc.length >= 4 && tc.indexOf(qc) >= 0) return 600;
  if (q.length < 3) return 0;
  var tot = 0;
  for (i = 0; i < qw.length; i++) {
    var w = qw[i], last = i === qw.length - 1, mx = sAllow(w.length), best = 99, m = memo ? (memo[i] || (memo[i] = {})) : null;
    for (j = 0; j < tw.length && best > 0; j++) {
      var x = tw[j]; if (!x) continue;
      var d = m ? m[x] : undefined;
      if (d === undefined) {
        if (x.indexOf(w) === 0) d = 0;
        else if (mx === 0 || (x.charCodeAt(0) !== w.charCodeAt(0) && w.length < 7)) d = 99;   // most typos keep the first letter
        else { d = sDist(w, x, mx); if (last && x.length > w.length) d = Math.min(d, sDist(w, x.slice(0, w.length), mx)); }
        if (m) m[x] = d;
      }
      if (d < best) best = d;
    }
    if (best > mx) return 0;
    tot += best;
  }
  return 420 - tot * 40 - Math.min(40, tw.length * 2);
}
function sPrep(it) { if (it._sn == null || it._snSrc !== it.n) { it._snSrc = it.n; it._sn = stitle(it.n); it._sw = it._sn.split(" "); it._sc = it._sn.replace(/ /g, ""); } return it._sn; }
function sRank(items, q) {
  var qn = snorm(q), qw = qn.split(" ").filter(Boolean), out = [];
  if (!qn) return out;
  var memo = [];   // per query word: distance to each distinct title word (titles share a small vocabulary)
  items.forEach(function (it) { sPrep(it); var s = sScore(qn, qw, it._sn, it._sw, memo, it._sc); if (s > 0) out.push([s, it]); });
  out.sort(function (a, b) { return b[0] - a[0] || a[1]._sn.length - b[1]._sn.length || (b[1].ic ? 1 : 0) - (a[1].ic ? 1 : 0); });
  return out;
}

/* ---------- recent searches (per profile) ---------- */
function sRecent() { var all = lsGet(SR.recentKey, {}) || {}; return (all[(typeof PF !== "undefined" && PF.id) || "_"] || []).slice(0, 8); }
function sRemember(q) {
  q = String(q || "").trim(); if (q.length < 2) return;
  var all = lsGet(SR.recentKey, {}) || {}, k = (typeof PF !== "undefined" && PF.id) || "_", L = (all[k] || []).filter(function (x) { return snorm(x) !== snorm(q); });
  L.unshift(q); all[k] = L.slice(0, 8); lsSet(SR.recentKey, all);
}
function sClearRecent() { var all = lsGet(SR.recentKey, {}) || {}; delete all[(typeof PF !== "undefined" && PF.id) || "_"]; lsSet(SR.recentKey, all); }

/* ---------- query box + native input (TV keyboard / voice) ---------- */
function sInput() {
  if (SR.inp) return SR.inp;
  var i = document.createElement("input"); i.id = "search-inp"; i.type = "search"; i.setAttribute("autocomplete", "off"); i.setAttribute("spellcheck", "false");
  i.setAttribute("placeholder", "Speak or type\u2026"); i.maxLength = 40;
  var box = $("search-q"); box.parentNode.insertBefore(i, box);
  i.addEventListener("input", function () { S.q = i.value.slice(0, 40); renderQ(); clearTimeout(S.timer); S.timer = null; schedule(); });
  i.addEventListener("focus", function () { document.body.classList.add("s-typing"); i.value = S.q; });
  i.addEventListener("blur", function () {
    document.body.classList.remove("s-typing"); S.q = i.value.slice(0, 40); renderQ(); clearTimeout(S.timer); S.timer = null; runSearch();
    if (V.view === "search" && !P.open && !D.open && !OV.top()) { V.zone = "search"; S.pane = S.res.length && S.q ? "res" : "kbd"; S.rl = 0; searchFocus(); }
  });
  SR.inp = i; return i;
}
function sVoice() {
  var i = sInput(); i.value = S.q;
  try { i.focus(); if (i.setSelectionRange) i.setSelectionRange(i.value.length, i.value.length); } catch (e) {}
  toast("TV keyboard: press the \uD83C\uDFA4 mic on it (or hold the remote's mic button) and say what you want", 5000);
}
renderQ = function () {
  var q = $("search-q"); q.textContent = "";
  if (S.q) { q.appendChild(document.createTextNode(S.q)); q.appendChild(ce("span", "cur", "_")); }
  else q.appendChild(ce("span", "ph", "Type or press \uD83C\uDFA4 to speak\u2026"));
  if (SR.inp && document.activeElement !== SR.inp) SR.inp.value = S.q;
};
schedule = function () { if (S.timer) return; S.timer = setTimeout(function () { S.timer = null; runSearch(); }, 250); };
typeKey = function (ch) {
  if (ch === "DEL") S.q = S.q.slice(0, -1); else if (ch === "CLR") S.q = ""; else if (S.q.length < 40) S.q += ch;
  renderQ(); clearTimeout(S.timer); S.timer = null; schedule();
};

/* ---------- keyboard: 🎤 voice row on top of the letter grid ---------- */
var _showSearch417 = showSearch;
showSearch = function () {
  if (!S.kln) {
    var kb = $("kbd"); S.kln = LN(kb, 99999);
    var r = ce("div", "krow"), items = [];
    var v = ce("div", "key voice", "\uD83C\uDFA4  Voice / TV keyboard"); v._act = sVoice; v._pane = 0; v._col = 9; r.appendChild(v); items.push(v);
    kb.appendChild(r); lnAdd(S.kln, r, items, { keepCol: true });
    buildKeyboard(kb, S.kln, typeKey);
  }
  sInput();
  var r = _showSearch417.apply(this, arguments); renderQ(); return r;
};
function sStatusText() {
  return (S.done < S.total ? "Indexing library\u2026 " + S.done + " / " + S.total + " categories" : "Searching " + S.total + " categories") +
    "\n\u25B6 results      \uD83C\uDFA4 top key = voice" + (SR.vi === "on" ? "\nOr say a title to the TV's voice assistant" : "");
}
status = function () { $("search-status").textContent = sStatusText(); };

/* ---------- results ---------- */
function sGroupLine(box, title, items, t) {
  var info = T[t], l = ce("div", "sline" + (t === "live" ? " lv" : ""));
  l.appendChild(ce("div", "rtitle", title));
  var tr = ce("div", "track"); l.appendChild(tr);
  var els = items.map(function (it, i) { var c = cardEl(it, info.card, i, info.pitch); tr.appendChild(c); return c; });
  box.appendChild(l);
  S.res.push({ el: l, track: tr, items: items, els: els, col: 0, off: 0, info: info });
}
function sChipLine(box, title, words, act) {
  var l = ce("div", "sline schips"); l.appendChild(ce("div", "rtitle", title));
  var tr = ce("div", "track chiptrack"); l.appendChild(tr);
  var els = words.map(function (w) { var c = ce("div", "schip", w); tr.appendChild(c); return c; });
  box.appendChild(l);
  S.res.push({ el: l, track: tr, items: words, els: els, col: 0, off: 0, info: { vis: 99, pitch: 0 }, chips: act });
}
runSearch = function () {
  var box = $("search-results"); box.textContent = ""; S.res = [];
  var q = snorm(S.q);
  if (q.length < 2) {
    var rec = sRecent();
    if (!q && rec.length) {
      sChipLine(box, "Recent searches", rec.concat(["\u2715 Clear"]), function (w) {
        if (w === "\u2715 Clear") { sClearRecent(); S.pane = "kbd"; runSearch(); searchFocus(); return; }
        S.q = w; renderQ(); runSearch(); S.pane = S.res.length ? "res" : "kbd"; S.rl = 0; searchFocus();
      });
    }
    box.appendChild(ce("div", "search-status", q ? "Keep typing\u2026" : "Search TV channels, movies and shows.\nTypos are OK \u2013 \u201cbreking bad\u201d still finds Breaking Bad."));
    if (S.pane === "res" && !S.res.length) S.pane = "kbd";
    return;
  }
  var pool = { live: [], movies: [], series: [] }, ok = typeof adultOk === "function" ? adultOk() : false;
  searchCats().forEach(function (c) {
    var arr = cache[c.type + ":" + c.id]; if (!arr || !pool[c.type]) return;
    for (var i = 0; i < arr.length; i++) pool[c.type].push(arr[i]);
  });
  var groups = [];
  ["movies", "series", "live"].forEach(function (t, order) {
    var ranked = sRank(pool[t], S.q), seen = {}, items = [];
    for (var i = 0; i < ranked.length && items.length < 40; i++) {
      var it = ranked[i][1]; if (!itemOK(it)) continue;
      var key = normTitle(it); if (seen[key]) continue; seen[key] = 1; items.push(it);
    }
    if (items.length) groups.push({ t: t, items: items, best: ranked[0][0], order: order, more: ranked.length > items.length && items.length >= 40 });
  });
  groups.sort(function (a, b) { return b.best - a.best || a.order - b.order; });
  groups.forEach(function (g) { sGroupLine(box, T[g.t].label + "  \u00b7  " + g.items.length + (g.more ? "+" : ""), g.items, g.t); });
  if (!S.res.length) box.appendChild(ce("div", "search-status", S.done < S.total ? "No matches yet \u2013 still indexing\u2026" : "No matches for \u201c" + S.q + "\u201d"));
  if (S.pane === "res") { if (!S.res.length) S.pane = "kbd"; if (S.rl >= S.res.length) S.rl = 0; if (V.zone === "search" && !D.open && !P.open && !OV.top()) searchFocus(); }
};
var _searchKey417 = searchKey;
searchKey = function (k) {
  if (V.zone === "search" && S.pane === "res") {
    var r = S.res[S.rl];
    if (r && r.chips) {
      if (k === "enter") { r.chips(r.items[r.col]); return; }
      if (k === "left") { if (r.col > 0) r.col--; else S.pane = "kbd"; searchFocus(); return; }
      if (k === "right") { if (r.col < r.items.length - 1) r.col++; searchFocus(); return; }
    }
    if (r && !r.chips && k === "enter") sRemember(S.q);
  }
  return _searchKey417(k);
};
/* a USB / Bluetooth keyboard can type straight into search */
document.addEventListener("keydown", function (e) {
  if (V.view !== "search" || P.open || D.open || OV.top() || (document.activeElement && document.activeElement.tagName === "INPUT")) return;
  var ch = e.key;
  if (ch && ch.length === 1 && /[A-Za-z0-9 \-'.&!?]/.test(ch) && !e.ctrlKey && !e.altKey && !e.metaKey) { e.preventDefault(); e.stopImmediatePropagation(); typeKey(ch.toUpperCase()); }
  else if (ch === "Backspace" && S.q) { e.preventDefault(); e.stopImmediatePropagation(); typeKey("DEL"); }
}, true);

/* ---------- Samsung Voice Interaction (Bixby / voice assistant) ---------- */
function svFill(text) {
  text = String(text || "").trim(); if (!text) return false;
  if (P.open || OV.top()) return false;
  if (D.open && typeof closeDetails === "function") closeDetails();
  V.navIdx = Math.max(0, TAB_VIEWS.indexOf("search")); showSearch();
  S.q = text.slice(0, 40); renderQ(); runSearch(); sRemember(S.q);
  V.zone = "search"; S.rl = 0; S.pane = S.res.length ? "res" : "kbd"; searchFocus();
  try { localStorage.setItem("nf_voice_last", new Date().toISOString() + " " + S.q); } catch (e) {}
  return true;
}
function svInit() {
  var vi = null; try { vi = window.webapis && webapis.voiceinteraction; } catch (e) {}
  if (!vi) { SR.vi = "none"; return; }
  try {
    vi.setCallback({
      onupdatestate: function () { return P.open ? "Player" : V.view === "search" ? "Search" : OV.top() ? "Setting" : "List"; },
      onsearch: function (term) {   // older firmware: VoiceSearchTerm
        var t = ""; try { t = vi.getDataFromSearchTerm(term, "SEARCH_TERM_UTTERANCE") || vi.getDataFromSearchTerm(term, "SEARCH_TERM_TITLE"); } catch (e) { t = term && (term.utterance || term.title) || ""; }
        return svFill(t);
      },
      ontitleselection: function (title) { return svFill(title); },
      onplay: function () { if (P.open && P.vod && scPausedNow()) { togglePause(); return true; } return false; },
      onpause: function () { if (P.open && P.vod && !scPausedNow()) { togglePause(); return true; } return false; },
      onskipforward: function (s) { if (P.open && P.vod) { seek((+s || 30) * 1000); return true; } return false; },
      onskipbackward: function (s) { if (P.open && P.vod) { seek(-(+s || 10) * 1000); return true; } return false; },
      onfastforward: function () { if (P.open && P.vod) { seek(30000); return true; } return false; },
      onrewind: function () { if (P.open && P.vod) { seek(-10000); return true; } return false; }
    });
    vi.listen(); SR.vi = "on";
  } catch (e) { SR.vi = "error " + (e && (e.name || e.message) || e); }
  try { localStorage.setItem("nf_voice_api", SR.vi); } catch (e2) {}
}
setTimeout(svInit, 1500);
var _activate417 = activate;
activate = function (item) { if (V.view === "search" && S.q) sRemember(S.q); return _activate417.apply(this, arguments); };
