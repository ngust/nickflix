/* NickFlix 4.20 - Movies / Shows: rows ranked per profile by predicted enjoyment, and a Re-curate button.
   - No row is pinned at the top (apart from the personal Continue / Recently watched / My List rows). Every other row gets a score:
       taste (minutes watched, likes / hates, genres, people) + a small prior for the kind of row, minus fatigue for rows that led
       the page in the last 10 days, plus a little daily jitter. Best match first; the order changes daily.
   - Re-curate (button next to Surprise me, or the BLUE key): a brand-new set of themes (and prestige lists) with zero overlap with the rows
     on screen and none of the last 3 sets, still weighted by taste. Repeated presses keep cycling. Stored per profile, resets the next day. */
"use strict";
var RK_DAYS = 10, RK_TOP = 6;
function rkStore() { var h = lsGet("nf_rk420_" + PF.id, null); if (!h || h.v !== 1) h = { v: 1, days: {} }; return h; }
function rkSave(h) {
  var ks = Object.keys(h.days).sort(function (a, b) { return n3Ord(b) - n3Ord(a); });
  ks.slice(RK_DAYS + 3).forEach(function (k) { delete h.days[k]; });
  lsSet("nf_rk420_" + PF.id, h);
}
/* ---------- Re-curate state (per profile, today only) ---------- */
function rcBox() { var d = dpToday(), b = lsGet("nf_rc420_" + PF.id, null); if (!b || b.d !== d) b = { d: d, n: {}, ov: {}, pr: {}, hist: {} }; return b; }
function rcSave(b) { lsSet("nf_rc420_" + PF.id, b); }
function rcOverride(type) { if (!PF) return null; var e = rcBox().ov[type]; return e && e.o && e.o.length >= CU_PICK ? e : null; }
function rcCount(type) { return (rcBox().n[type] || 0); }
function rcPrestige(type, b) {
  if (typeof PR_LISTS === "undefined" || typeof prDaily !== "function") return;
  var box = dpBox(); box.pr = box.pr || {};
  var cur = box.pr[type] || prDaily(type).map(function (l) { return l.id; }), seen = {};
  (b.pr[type] || []).forEach(function (id) { seen[id] = 1; }); cur.forEach(function (id) { seen[id] = 1; });
  var n = (typeof PR_N !== "undefined" && PR_N[type]) || 3, aff = affinity(), amax = 0, tp = PD.tp || {};
  for (var g in aff) amax = Math.max(amax, aff[g]);
  var okc = function (l) { return l.type === type && prKnownCount(type, l.id) !== 0 && (prKnownCount(type, l.id) < 0 || prKnownCount(type, l.id) >= PR_MIN); };
  var cand = PR_LISTS.filter(function (l) { return okc(l) && !seen[l.id]; });
  if (cand.length < n) cand = PR_LISTS.filter(function (l) { return okc(l) && cur.indexOf(l.id) < 0; });
  cand = cand.map(function (l) { var a = 0; l.g.forEach(function (x) { a = Math.max(a, amax > 0 ? Math.max(0, aff[x] || 0) / amax : 0); }); return { l: l, w: 0.8 + 1.2 * a + 1.5 * ((tp.pr && tp.pr[l.id]) || 0) }; });
  var rnd = dpRng(dpToday() + "|" + PF.id + "|prrc|" + type + "|" + ((b.n[type] || 0) + 1)), out = [];
  while (out.length < n && cand.length) {
    var sum = 0, i; for (i = 0; i < cand.length; i++) sum += cand[i].w;
    var x = rnd() * sum; for (i = 0; i < cand.length - 1 && x > cand[i].w; i++) x -= cand[i].w;
    out.push(cand.splice(i, 1)[0].l.id);
  }
  if (!out.length) return;
  b.pr[type] = (b.pr[type] || []).concat(cur).slice(-12);
  box.pr[type] = out; savePD();
}
function rcPress(type) {
  var b = rcBox(), h = n3Store(), today = dpToday();
  var cur = rcOverride(type) || n3Plan(type), daily = n3Plan(type), excl = {};
  var add = function (l) { (l || []).forEach(function (id) { excl[id] = 1; }); };
  add(cur.o); add(daily.o); (b.hist[type] || []).slice(-3).forEach(add);
  var n = (b.n[type] || 0) + 1, res = n3Build(type, h, today, "rc" + n, excl);
  if (res.o.length < CU_PICK) { excl = {}; add(cur.o); res = n3Build(type, h, today, "rc" + n, excl); }   // tiny pool: only the rows on screen are kept out
  b.hist[type] = (b.hist[type] || []).concat([cur.o]).slice(-4);
  b.ov[type] = res; b.n[type] = n;
  rcPrestige(type, b);
  rcSave(b);
  try { var bx = dpBox(); bx.th = bx.th || {}; bx.th[type] = res.o.slice(0, CU_PICK); } catch (e) {}
  return res;
}
/* ---------- row scoring ---------- */
function rkKey(r) {
  if (r.theme) return "t:" + r.theme; if (r.prestige) return "p:" + r.prestige; if (r.coll) return "c:" + r.coll;
  if (r.daily) return "daily"; if (r.hero) return "top";
  var t = String(r.title || "");
  if (/^Because You Watched/.test(t)) return "byw"; if (/Because you loved/.test(t)) return "loved"; if (/More with/.test(t)) return "person";
  return "r:" + t.replace(/^[^\w]+/, "");
}
var RK_PRIOR = { "Trending Now": 1.3, "New Releases": 1.1, "Recently Added": 0.9, "Top Rated": 1.4, "Critically Acclaimed": 1.4, "Popular on NickFlix": 1.6 };
function rkGenreAff(title, ctx) {
  var t = String(title || "").replace(/^[^\w]+/, ""), a = 0, k;
  if (ctx.aff[t] > 0) a = ctx.aff[t];
  else for (k in ctx.aff) if (ctx.aff[k] > a && k.length > 3 && (t.indexOf(k) >= 0 || k.indexOf(t) >= 0) && t.length > 3) a = ctx.aff[k];
  return ctx.amax > 0 ? a / ctx.amax : 0;
}
function rkScore(r, ctx) {
  var key = rkKey(r), s;
  if (key === "top") s = 2.6; else if (key === "daily") s = 2.5; else if (key === "loved") s = 2.3; else if (key === "byw") s = 2.1;
  else if (key === "person") { var pt = 0; try { pt = ppTop(1)[0][1]; } catch (e) {} s = 1.8 + Math.min(1, pt / 10); }
  else if (r.theme) { var th = TH_BY[r.theme]; if (th) { var w = n3Weight(th, ctx); s = 0.9 + 2.3 * (w / (w + 2)); } else s = 1; }
  else if (r.prestige) { var l = typeof PR_BY !== "undefined" ? PR_BY[r.prestige] : null, a = 0; if (l) (l.g || []).forEach(function (x) { a = Math.max(a, ctx.amax > 0 ? Math.max(0, ctx.aff[x] || 0) / ctx.amax : 0); }); s = 1 + 1.6 * a + 0.8 * Math.min(1, ((learnScore("pr", r.prestige) || 0) / (learnMax("pr") || 1))); }
  else if (r.coll) { var lm = 0; try { lm = learnMax("coll") || 0; } catch (e) {} s = 0.9 + (lm > 0 ? 1.5 * learnScore("coll", r.coll) / lm : 0); }
  else if (r.kind === "t") s = 1.2;
  else if (RK_PRIOR[String(r.title || "").replace(/^[^\w]+/, "")] !== undefined) s = RK_PRIOR[String(r.title || "").replace(/^[^\w]+/, "")];
  else { var ga = rkGenreAff(r.title, ctx); s = 0.8 + 2.7 * ga; }
  return s;
}
function rkOrder(type, rows) {
  var head = rows.filter(function (r) { return r.local && r.kind !== "t"; }), rest = rows.filter(function (r) { return !(r.local && r.kind !== "t"); }); if (rest.length < 2) return rows;   // Continue Watching & co stay; the Collections tiles are ranked like any row
  var today = dpToday(), t0 = n3Ord(today), h = rkStore(), ctx = n3Ctx(), pen = {};
  Object.keys(h.days).forEach(function (d) {
    var ago = t0 - n3Ord(d); if (ago <= 0 || ago > RK_DAYS) return;
    ((h.days[d] || {})[type] || []).forEach(function (k) { pen[k] = (pen[k] || 0) + 0.55 * (1 - (ago - 1) / RK_DAYS); });
  });
  var rnd = dpRng(today + "|" + PF.id + "|rk420|" + type + "|" + rcCount(type));
  var sc = rest.map(function (r) { var k = rkKey(r), s = rkScore(r, ctx) - Math.min(1.3, pen[k] || 0) + (rnd() - 0.5) * 1.0; return { r: r, k: k, s: s }; });
  sc.sort(function (a, b) { return b.s - a.s; });
  h.days[today] = h.days[today] || {}; h.days[today][type] = sc.slice(0, RK_TOP).map(function (x) { return x.k; }); rkSave(h);
  return head.concat(sc.map(function (x) { return x.r; }));
}
var _curatedRows420 = curatedRows;
curatedRows = function (type) {
  var rows = _curatedRows420(type);
  if ((type !== "movies" && type !== "series") || !PF || rows.length < 3) return rows;
  try { return rkOrder(type, rows); } catch (e) { return rows; }
};
/* ---------- the button ---------- */
function rcRun(view) {
  if (view !== "movies" && view !== "series") return;
  if (PD.st.mode[view] === "all" || PD.st.mode[view] === "every") { PD.st.mode[view] = "curated"; savePD(); }   // 4.20.1: Shows was on Categories on the real TV, so there was no button; Re-curate now switches back to Curated
  rcPress(view);
  var idx = -1; if (V.modeEls) V.modeEls.forEach(function (e, i) { if (e._rc) idx = i; });
  buildView(view);
  try { toastSafe("\uD83D\uDD04 Fresh picks #" + rcCount(view) + " \u00B7 new themes just for " + PF.name); } catch (e) {}
  if (idx >= 0 && V.modeEls && V.modeEls[idx]) { V.zone = "mode"; V.modeIdx = idx; applyFocus(); }
}
var _renderModebar420 = renderModebar;
renderModebar = function () {
  _renderModebar420();
  if (V.view !== "movies" && V.view !== "series") return;
  var bar = $("modebar"), b = ce("div", "mode recur", "\uD83D\uDD04 Re-curate"), hint = bar.getElementsByClassName("mode-hint")[0], view = V.view;
  b._rc = 1; b._act = function () { rcRun(view); };
  if (hint) bar.insertBefore(b, hint); else bar.appendChild(b);
  V.modeEls = (V.modeEls || []).concat([b]);
  var cur = PD.st.mode[view] !== "all" && PD.st.mode[view] !== "every";
  if (hint && !cur) hint.textContent += "  \u00b7  Re-curate (BLUE) switches to Curated picks";
  else if (hint) hint.textContent = rcCount(view) ? "Fresh picks #" + rcCount(view) + " \u00B7 press again for more" : "Ranked for you \u00B7 \u25CF BLUE = re-curate";
};
window.addEventListener("keydown", function (e) {
  try {
    var c = e.keyCode || e.which; if (c !== 406) return;
    if ((V.view !== "movies" && V.view !== "series") || P.open || (typeof D !== "undefined" && D.open) || OV.top()) return;
    e.preventDefault(); e.stopImmediatePropagation(); rcRun(V.view);
  } catch (er) {}
}, true);
(function () { try { if (window.tizen && tizen.tvinputdevice) tizen.tvinputdevice.registerKey("ColorF3Blue"); } catch (e) {} })();
