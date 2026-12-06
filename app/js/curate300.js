/* NickFlix 4.19.1 - 300 curation themes.
   - 248 new themes on top of the 52 (300 in all): AI documentaries, AI fiction, world cinema (Korean, Japanese, Nordic, French, Italian,
     German, Spanish, Chinese, Turkish...), European crime / drama / period, British, sports, nature, history, niche interests, eras,
     streaming services and "critically loved" rows by genre. Source: tools/themes300.txt -> app/js/themes300_data.js (tools/mkthemes.py).
   - Strict matcher for the new themes (allow-list title, title keyword, plot keyword + genre, or era + genre + rating). Never genre alone.
   - Outliers: a handful of highly rated foreign-language originals (subtitled, from the Nordic / Turkish / Asian categories) get past the
     dub filter - 2 per row, up to 8 in world-cinema rows.
   - Daily rotation: weighted sampling without replacement (taste, learned interest, ratings) with a 30-day cooldown on every theme shown,
     6 interest picks + 2 discovery picks per section, stable all day, seeded by date + profile.
   - Nick and Celia: world-cinema themes are weighted into the interest picks from day one (at least one a day); Celia also gets at least one
     British theme in her top three rows and at least one European crime / drama / period theme a day. */
"use strict";
var N3_VER = 1, N3_DAYS = 30;
var N3_OL_RE = /TURKISH|TABII|NETFLIX ASIA|\bASIA\b|DRAMABITE|NORDIC|DANSKE|NORDKA|SUOMALAINEN/;
var N3_NC = Object.create(null), N3_NCN = 0;   // 4.20.1: memoised (n3Norm ran millions of times per page build)
function n3Norm(s) {
  s = String(s || ""); var c = N3_NC[s]; if (c !== undefined) return c;
  c = s.toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9\u00c0-\u024f]+/g, "").replace(/^the/, "");
  if (N3_NCN++ > 150000) { N3_NC = Object.create(null); N3_NCN = 0; }
  return (N3_NC[s] = c);
}
function n3Allow(list) {
  var ex = {}, pre = {}, pre0 = [];   // 4.20.1: prefixes bucketed by their first 3 characters
  (list || []).forEach(function (a) { var star = /\*$/.test(a), k = n3Norm(a.replace(/\*$/, "")); if (!k) return; if (star) { if (k.length < 3) pre0.push(k); else (pre[k.slice(0, 3)] = pre[k.slice(0, 3)] || []).push(k); } else ex[k] = 1; });
  return { ex: ex, testK: function (k) {
    if (ex[k]) return true; var i, b = pre[k.slice(0, 3)];
    if (b) for (i = 0; i < b.length; i++) if (k.indexOf(b[i]) === 0) return true;
    for (i = 0; i < pre0.length; i++) if (k.indexOf(pre0[i]) === 0) return true; return false;
  }, test: function (n) { return this.testK(n3Norm(n)); } };
}
var N3_NEVER = /(?!)/;
var N3_IDS = [];
(function () {
  var C = { "Sci-Fi & Fantasy": 1 };
  N3_RAW.forEach(function (r) {
    if (TH_BY[r.id]) return;
    var t = { id: r.id, title: r.t, types: r.ty, g: r.g || [], n3: 1, allow: n3Allow(r.al), kw: r.kw ? new RegExp(r.kw, "i") : N3_NEVER };
    if (r.x) t.x = new RegExp(r.x, "i");
    if (r.sv) { t.sv = new RegExp(r.sv, "i"); }
    if (r.oc) t.oc = new RegExp(r.oc);
    if (r.yr) t.yr = r.yr;
    if (r.r) t.r = r.r;
    if (r.d) t.d = 1;
    if (r.w) t.w = 1;
    if (r.eu) t.eu = 1;
    if (r.uk) t.uk = 1;
    THEMES.push(t); TH_BY[t.id] = t; N3_IDS.push(t.id);
  });
})();
/* titles named in a genre-tagged allow-list carry that genre (movie rows only know their category's genre) */
var N3_GK = null, N3_NOGK = ["bookscreen", "trueevents", "bestpicture", "festivalwin", "stephenking", "deadlygames", "rivalries", "musicalmovies", "familyfun", "underdogs", "feelgood2", "friendship", "familysaga", "mentors", "tearjerker"];   // anthologies / mood rows say nothing about a title's genre
function n3Known(it) {
  if (!N3_GK) { N3_GK = {}; THEMES.forEach(function (t) { if (!t.n3 || t.d || !t.g.length || t.g.length > 2 || N3_NOGK.indexOf(t.id) >= 0 || !t.allow.ex) return; for (var k in t.allow.ex) { var a = N3_GK[k] || (N3_GK[k] = []); t.g.forEach(function (g) { if (a.indexOf(g) < 0) a.push(g); }); } }); }
  return N3_GK[n3Norm(it.n)] || null;
}
/* ---------- strict matcher ---------- */
var _thMatch3 = thMatch;
var N3_IC = typeof WeakMap === "function" ? new WeakMap() : null;
function n3Info(it) {   // 4.20.1: per-item facts that do not depend on the theme, computed once
  var o = N3_IC && N3_IC.get(it); if (o) return o;
  var c = catById[it.t + ":" + it.c];
  o = { ma: cuMusicArt(it), n: String(it.n || "").trim(), k: "", gs: itemGenres(it), y: +it.y || 0, r: qRating(it), cup: c ? c.up : "", c: c, text: String(it.genre || "") + " " + String(it.plot || "").slice(0, 500) };
  o.k = n3Norm(o.n); if (N3_IC) N3_IC.set(it, o); return o;
}
function n3Match(t, it) {
  var I = n3Info(it); if (I.ma) return 0;
  var n = I.n, gs = I.gs, y = I.y, r = I.r, c = I.c, cup = I.cup;
  var ak = t.allow.testK ? t.allow.testK(I.k) : t.allow.test(n);
  var text = I.text;
  if (t.x && !ak && t.x.test(n + " " + text)) return 0;
  if (t.sv && !(c && t.sv.test(cup))) return 0;
  if (t.yr && !ak && (!y || y < t.yr[0] || y > t.yr[1])) return 0;
  if (t.r && !ak && !(r >= t.r)) return 0;
  var kg = (t.d && t.g.length === 1 && t.g[0] !== "Documentary" && !t.sv) ? n3Known(it) : null; if (kg) gs = gs.concat(kg);   // era / acclaim rows: known titles carry their genre
  var gm = false; for (var i = 0; i < gs.length; i++) if (t.g.indexOf(gs[i]) >= 0) { gm = true; break; }
  var ung = gs.every(function (g) { return g === "General" || g === "Movies" || g === "Entertainment"; });
  if (t.d) return (gm || !t.g.length) ? 2 + (r > 0 ? Math.max(0, r - 6) / 4 : 0) : 0;
  var s = 0;
  if (ak) s += 4;
  if (t.kw !== N3_NEVER) { if (t.kw.test(n)) s += (gm || ung || !t.g.length) ? 2.2 : 1.0; else if (text.length > 2 && gm && t.kw.test(text)) s += 1.9; }
  if (t.oc && c && t.oc.test(cup) && gm && r >= (t.r || 7.0)) s = Math.max(s, 2.4);
  if (s > 0 && gm) s += 0.6;
  return s;
}
thMatch = function (t, it) { return t.n3 ? n3Match(t, it) : _thMatch3(t, it); };
/* interest: minutes watched of titles that fit a theme (now uses the strict matcher for new themes too) */
cuThemesOf = function (it) {
  var k = itemKey(it); if (CU_TM[k]) return CU_TM[k];
  var o = []; THEMES.forEach(function (t) { try { if (thTypeOK(t, it.t) && thMatch(t, it) >= 2) o.push(t.id); } catch (e) {} });
  CU_TM[k] = o; return o;
};
/* ---------- sources: wider net for the new themes ---------- */
var _thSources3 = thSources;
thSources = function (t, type) {
  if (!t.n3) return _thSources3(t, type);
  var en = cats[type].filter(catVisibleV), out = [], seen = {};
  function add(c) { if (c && !seen[c.id] && out.length < 24 && !c.fdub) { seen[c.id] = 1; out.push(c); } }
  if (t.sv) { en.filter(function (c) { return t.sv.test(c.up); }).forEach(add); return out; }
  var eraRe = null;
  if (t.yr) { var a = Math.floor(t.yr[0] / 10) % 10, d0 = t.yr[0]; eraRe = new RegExp("\\b(" + String(d0).slice(2, 3) + "0S|" + String(d0).slice(2, 4) + "S|" + (d0 >= 2000 ? "20" + String(d0).slice(2, 3) + "\\d" : "19" + String(d0).slice(2, 3) + "\\d") + ")\\b"); }
  if (eraRe) en.filter(function (c) { return eraRe.test(c.up); }).slice(0, 3).forEach(add);
  if (t.g.length) en.filter(function (c) { return c.genres.some(function (g) { return t.g.indexOf(g) >= 0; }); }).slice(0, 6).forEach(add);
  en.filter(function (c) { return c.genres.every(function (g) { return g === "General" || g === "Movies"; }); }).slice(0, 20).forEach(add);   // untagged catalogue categories carry most well-known titles
  return out;
};
function n3OlCats(t, type) {
  return cats[type].filter(function (c) { return catVisibleV(c) && c.fdub && N3_OL_RE.test(c.up); }).slice(0, 14);
}
/* ---------- the row ---------- */
function n3Items(t, type) {
  var en = cats[type].filter(catVisibleV); if (!en.length) return Promise.resolve([]);
  var src = thSources(t, type), ol = n3OlCats(t, type), rnd = dpRng(dpToday() + "|" + PF.id + "|th|" + t.id + "|" + type), seen = dpSeen();
  var maxOl = t.w ? 8 : 2;
  return Promise.all([settle(loadPool(type, poolFor(type, en)))].concat(src.map(function (c) { return settle(loadCat(c)); }), ol.map(function (c) { return settle(loadCat(c)); }))).then(function (ls) {
    var aff = affinity(), by = {}, c = [], olc = [], nsrc = src.length;
    var flat = []; ls.forEach(function (l, li) { (l || []).forEach(function (it) { flat.push(it); flat.push(li > nsrc); }); });
    var proc = function (it, isOl) {
        if (!itemOK(it) || seen[itemKey(it)] || rtDisliked(it)) return;
        var why = qWhy(it);
        if (isOl || why === "dub") {
          // outlier path: foreign-language original from a subtitled category, rated well
          if (why !== "dub" || !it.ic || it.dub) return;
          var cc = catById[it.t + ":" + it.c]; if (!cc || !cc.fdub || !N3_OL_RE.test(cc.up)) return;
          var r0 = qRating(it); if (!(it.t === "series" ? r0 >= 7.5 : (qTrusted(it) && r0 >= 7.3))) return;
          if (t.d && !t.w) return;
          var mo = thMatch(t, it); if (mo < 1.2 || cuMusicArt(it)) return;
          var nm = String(it.n || "").trim(); if (!(t.allow.test(nm) || (t.kw !== N3_NEVER && t.kw.test(nm)) || (t.oc && t.oc.test(cc.up)))) return;   // name evidence, not a stray plot word
          olc.push({ it: it, s: mo + (r0 - 7) + rnd() }); return;
        }
        if (why) return;
        var m = thMatch(t, it); if (m < 1.2) return;
        var k = normTitle(it); if (by[k] && (by[k].it.ic || !it.ic)) return;
        var g = 0; itemGenres(it).forEach(function (x) { g += aff[x] || 0; });
        var r = parseFloat(it.r) || 0; if (r > 10) r /= 10;
        var s = 2 * m + Math.min(4, g / 6) + tasteBoost(it) / 2 + (ratingOK(it) ? (r - 5) / 1.5 : 0) + (it.ic ? 1 : -2) + rnd() * 1.6;
        var o = { it: it, s: s, fav: !!tsIsSeedTitle(it) }; if (by[k]) c[c.indexOf(by[k])] = o; else c.push(o); by[k] = o;
    };
    var pos = 0;   // 4.20.1: work through the candidates in slices, yielding between them, so remote keys stay responsive
    function slice() { var end = Math.min(flat.length, pos + 5000); for (; pos < end; pos += 2) proc(flat[pos], flat[pos + 1]); if (pos < flat.length) return new Promise(function (r) { setTimeout(r, 0); }).then(slice); }
    return Promise.resolve(slice()).then(function () {
    c.sort(function (a, b) { return b.s - a.s; });
    var out = [], favs = 0, keys = {};
    c.forEach(function (o) { if (out.length >= TH_MAX) return; if (o.fav) { if (favs >= 2) return; favs++; } out.push(o.it); keys[normTitle(o.it)] = 1; });
    olc.sort(function (a, b) { return b.s - a.s; });
    var ols = [];
    olc.forEach(function (o) { var k = normTitle(o.it); if (keys[k] || ols.length >= maxOl) return; keys[k] = 1; var cp = {}; for (var p in o.it) cp[p] = o.it[p]; cp.ol = 1; ols.push(cp); });
    if (ols.length) {                                                        // spread the outliers through the first screens
      out = out.slice(0, Math.max(0, TH_MAX - ols.length));
      ols.forEach(function (o, i) { var pos = Math.min(out.length, 3 + i * Math.max(2, Math.floor(10 / Math.max(1, ols.length)) + 1) + Math.floor(rnd() * 2)); out.splice(pos, 0, o); });
    }
    return out.length >= TH_MIN ? out : [];
    });
  });
}
/* row = 419 history push-out + 416 shape, over the new item builder (new themes) or the 4.19.0 chain (the first 52) */
function n3Hist(type, l) {
  var h = cuHist(), day = cuDay(h), rec = cuRecent(h, "k", type, CU_DAYS), today = {}; ((day.k || {})[type] || []).forEach(function (k) { today[k] = 1; });
  var fresh = [], old = [];
  l.forEach(function (it) { var k = normTitle(it); (rec[k] && !today[k] && !it.ol ? old : fresh).push(it); });
  var out = fresh.length >= TH_MIN ? fresh : fresh.concat(old.slice(0, Math.max(0, TH_MIN - fresh.length)));
  if (out.length < TH_MIN) return out.length >= 6 ? out : [];
  day.k[type] = (day.k[type] || []).concat(out.map(normTitle)).filter(function (k, i, a) { return a.indexOf(k) === i; }).slice(-400); cuSaveHist(h);
  return out;
}
var _thItems3 = thItems;
thItems = function (t, type) {
  if (!t.n3) return _thItems3(t, type);
  return n3Items(t, type).then(function (l) { l = l.filter(function (it) { return !cuMusicArt(it); }); l = n3Hist(type, l); if (!l.length) return l; var sh = qShape(l, "th" + t.id, TH_MAX); return keepOl(l, sh).slice(0, TH_MAX); });
};
function keepOl(orig, shaped) { var has = {}; shaped.forEach(function (it) { has[normTitle(it)] = 1; }); orig.forEach(function (it) { if (it.ol && !has[normTitle(it)]) shaped.push(it); }); return shaped; }
/* ---------- per-profile flags ---------- */
function n3Prof() { var n = String(PF.name || ""); return { world: /^(nick|celia)/i.test(n), celia: /^celia/i.test(n) }; }
/* ---------- daily rotation ---------- */
function n3Store() { var h = lsGet("nf_cu3_" + PF.id, null); if (!h || h.v !== N3_VER) h = { v: N3_VER, days: {} }; return h; }
function n3Save(h) {
  var keys = Object.keys(h.days).sort(function (a, b) { return n3Ord(b) - n3Ord(a); });
  keys.slice(N3_DAYS + 2).forEach(function (k) { delete h.days[k]; });
  lsSet("nf_cu3_" + PF.id, h);
}
function n3Ord(d) { var p = String(d).split("-"); return Math.floor(Date.UTC(+p[0], +p[1] - 1, +p[2]) / 86400000); }
function n3Weight(t, ctx) {
  var a = 0; t.g.forEach(function (x) { a = Math.max(a, ctx.amax > 0 ? Math.max(0, ctx.aff[x] || 0) / ctx.amax : 0); });
  var w = 0.6 + 1.4 * a + 1.2 * ((ctx.tp.th && ctx.tp.th[t.id]) || 0) + (t.vibe ? 0.5 : 0);
  if (ctx.lm > 0) { var l = 0; try { l = learnScore("th", t.id) / ctx.lm; } catch (e) {} w += 3 * l; }
  if (ctx.vmax > 0 && ctx.va[t.id]) w += 1.5 * ctx.va[t.id] / ctx.vmax;
  if (t.uk) w += ctx.uk ? 1.6 : -0.3;
  for (var k in ctx.R) if (ctx.R[k].v && ctx.R[k].it && t.allow.test(String(ctx.R[k].it.n || "").trim())) w += 0.5 * ctx.R[k].v;
  if (ctx.pf.world) { if (t.w) w += 0.4; if (ctx.pf.celia && t.eu) w += 0.2; }
  return Math.max(0.05, w);
}
function n3Ctx() {
  var pf = n3Prof(), aff = affinity(), amax = 0; for (var g in aff) amax = Math.max(amax, aff[g]);
  var va = qVibeAff(), vmax = 0; for (var v in va) vmax = Math.max(vmax, Math.abs(va[v]));
  var lm = 0; try { lm = learnMax("th") || 0; } catch (e) {}
  return { aff: aff, amax: amax, tp: PD.tp || {}, R: rtBox(), va: va, vmax: vmax, lm: lm, uk: qUKfav() || pf.celia, pf: pf };
}
function n3Cool(ago) { return ago <= 2 ? 0.02 : ago <= 7 ? 0.05 : ago <= 14 ? 0.12 : ago <= 21 ? 0.3 : ago <= 30 ? 0.6 : 1; }
function n3Plan(type) {
  var h = n3Store(), today = dpToday(), day = h.days[today] || (h.days[today] = {});
  if (day[type] && day[type].o && day[type].o.length) { var o0 = day[type].o.filter(function (id) { return TH_BY[id]; }); if (o0.length >= CU_PICK) return day[type]; }
  day[type] = n3Build(type, h, today, "", null);
  n3Save(h);
  return day[type];
}
/* the whole pick: weighted shuffle of the pool (taste, cooldown), guarantees, discovery, order. salt re-rolls it (Re-curate), excl = theme ids to leave out */
function n3Build(type, h, today, salt, excl) {
  var last = {}, t0 = n3Ord(today);
  Object.keys(h.days).forEach(function (d) { var ago = t0 - n3Ord(d); if (ago <= 0 || ago > N3_DAYS) return; var e = h.days[d][type]; if (e && e.o) e.o.forEach(function (id) { if (last[id] === undefined || ago < last[id]) last[id] = ago; }); });
  var pf = n3Prof(), aff = affinity(), amax = 0; for (var g in aff) amax = Math.max(amax, aff[g]);
  var va = qVibeAff(), vmax = 0; for (var v in va) vmax = Math.max(vmax, Math.abs(va[v]));
  var lm = 0; try { lm = learnMax("th") || 0; } catch (e) {}
  var ctx = { aff: aff, amax: amax, tp: PD.tp || {}, R: rtBox(), va: va, vmax: vmax, lm: lm, uk: qUKfav() || pf.celia, pf: pf };
  var sk4 = typeof ccSkipThemes === "function" ? ccSkipThemes(type) : {};   // 4.21: pinned themes are always on screen, hidden ones never come up
  var cand = THEMES.filter(function (t) { return thTypeOK(t, type) && !(excl && excl[t.id]) && !sk4[t.id]; }).sort(function (a, b) { return a.id < b.id ? -1 : 1; });
  var rnd = dpRng(today + "|" + PF.id + "|n3|" + type + (salt ? "|" + salt : ""));
  var items = cand.map(function (t) {
    var w = n3Weight(t, ctx), cw = w * (last[t.id] === undefined ? 1 : n3Cool(last[t.id]));
    return { t: t, w: w, k: -Math.log(Math.max(1e-9, rnd())) / Math.max(1e-4, cw), ago: last[t.id] };
  });
  items.sort(function (a, b) { return a.k - b.k; });                       // weighted shuffle of the whole pool (taste, cooldown)
  var NI = CU_PICK - CU_DISC, inter = items.slice(0, NI), rest = items.slice(NI);
  var prot = {};
  function swapIn(pred, minAgo) {                                                  // make sure the interest picks include a theme matching pred
    var have = inter.filter(function (x) { return pred(x.t); });
    if (have.length) { prot[have[0].t.id] = 1; return; }
    var ix = -1, i; for (i = 0; i < rest.length; i++) if (pred(rest[i].t) && (rest[i].ago === undefined || rest[i].ago > minAgo)) { ix = i; break; }   // only themes not shown recently
    if (ix < 0) return;
    var pick = rest.splice(ix, 1)[0], out = -1, ow = 1e9;
    for (var j = 0; j < inter.length; j++) if (!prot[inter[j].t.id] && inter[j].w < ow) { ow = inter[j].w; out = j; }
    if (out < 0) { rest.unshift(pick); return; }
    rest.unshift(inter[out]); inter[out] = pick; prot[pick.t.id] = 1;
  }
  if (pf.world) swapIn(function (t) { return !!t.w; }, 10);
  if (pf.celia) { swapIn(function (t) { return !!t.eu; }, 14); swapIn(function (t) { return !!t.uk; }, 14); }
  // discovery: outside the usual taste (below-median weight), nothing shown this week
  var ws = items.map(function (x) { return x.w; }).sort(function (a, b) { return a - b; }), med = ws[Math.floor(ws.length / 2)] || 1;
  var dpool = rest.filter(function (x) { return x.w <= med && (x.ago === undefined || x.ago > 7); });
  if (dpool.length < CU_DISC) dpool = rest.filter(function (x) { return x.ago === undefined || x.ago > 7; });
  if (dpool.length < CU_DISC) dpool = rest.slice();
  var drnd = dpRng(today + "|" + PF.id + "|disc3|" + type + (salt ? "|" + salt : "")), disc = [];
  for (var d = 0; d < CU_DISC && dpool.length; d++) { var di = Math.floor(drnd() * dpool.length), pk = dpool.splice(di, 1)[0]; disc.push(pk); rest.splice(rest.indexOf(pk), 1); }
  // order: strongest interest first; Celia's British pick in her top three; a discovery row is 2nd
  inter.sort(function (a, b) { return b.w - a.w; });
  if (pf.celia) { var ui = -1; inter.forEach(function (x, i) { if (ui < 0 && x.t.uk) ui = i; }); if (ui > 1) { var u = inter.splice(ui, 1)[0]; inter.splice(1, 0, u); } }
  var I = inter.map(function (x) { return x.t; }), D = disc.map(function (x) { return x.t; });
  var order = [I[0], D[0], I[1], I[2], D[1], I[3], I[4], I[5]].filter(Boolean);
  I.slice(6).forEach(function (t) { order.push(t); });
  var tail = rest.map(function (x) { return x.t.id; });
  return { o: order.map(function (t) { return t.id; }), d: D.map(function (t) { return t.id; }), r: tail.slice(0, 60) };
}
/* the set on screen: the day's plan, or the Re-curate set (rank420.js) */
function n3Cur(type) { var o = null; try { o = typeof rcOverride === "function" ? rcOverride(type) : null; } catch (e) {} return o || n3Plan(type); }
thDaily = function (type) {
  try {
    var p = n3Cur(type), out = p.o.map(function (id) { return TH_BY[id]; }).filter(Boolean).slice(0, CU_PICK);
    var box = dpBox(); box.th = box.th || {}; box.th[type] = out.map(function (t) { return t.id; });   // yesterday's set rides along in dpBox history (4.14)
    return out;
  } catch (e) { return cuDaily(type); }
};
thRank = (function () { var _r = thRank; return function (type) {
  try {
    var p = n3Cur(type), seen = {}, out = [];
    function add(id) { if (TH_BY[id] && !seen[id] && thTypeOK(TH_BY[id], type)) { seen[id] = 1; out.push(TH_BY[id]); } }
    p.o.forEach(add); if (qUKfav() || n3Prof().celia) THEMES.forEach(function (t) { if (t.uk) add(t.id); });   // British favourites lead the rest of the ranking
    (p.r || []).forEach(add); THEMES.forEach(function (t) { add(t.id); });
    if (out.length >= CU_PICK) return out;
  } catch (e) {}
  return _r(type);
}; })();
cuIsDisc = function (type, id) { try { var e = n3Cur(type); return !!(e && (e.d || []).indexOf(id) >= 0); } catch (e2) { return false; } };
