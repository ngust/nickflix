/* NickFlix 4.20 - Live TV: "Upcoming events" is the first section of the guide.
   Next 7 days from free public schedules (ESPN's public scoreboard JSON for the leagues below, the NHL web API, TheSportsDB for boxing) plus a scan of the
   provider's guide (EPG) on news / network channels for awards shows and news specials. Nothing needs a key; everything is called from the TV.
   Order: LIVE now (biggest first), then the major events of the week, then every day soonest first.
   Details pane (right): teams / title, league, local start time, LIVE badge or countdown, venue, records, line, broadcast, and the provider channels
   that carry it (OK tunes the best match, keys 1-3 pick one, otherwise the channel picker opens). */
"use strict";
var EV4 = { items: [], t: 0, run: false, seq: 0, epg: {}, ver: 0 };
var EV4_LEAGUES = [   // [id, name, espn path, significance, icon, multi-day event?, soccer-style "A vs B"?]
  ["WC", "World Cup", "soccer/fifa.world", 100, "\uD83C\uDFC6", 0, 1],
  ["NFL", "NFL", "football/nfl", 70, "\uD83C\uDFC8", 0, 0],
  ["NBA", "NBA", "basketball/nba", 62, "\uD83C\uDFC0", 0, 0],
  ["NHL", "NHL", "hockey/nhl", 62, "\uD83C\uDFD2", 0, 0],
  ["MLB", "MLB", "baseball/mlb", 58, "\u26BE", 0, 0],
  ["UFC", "UFC", "mma/ufc", 80, "\uD83E\uDD4A", 1, 0],
  ["F1", "Formula 1", "racing/f1", 85, "\uD83C\uDFC1", 1, 0],
  ["UCL", "Champions League", "soccer/uefa.champions", 66, "\u26BD", 0, 1],
  ["EPL", "Premier League", "soccer/eng.1", 58, "\u26BD", 0, 1],
  ["ESP", "La Liga", "soccer/esp.1", 48, "\u26BD", 0, 1],
  ["GER", "Bundesliga", "soccer/ger.1", 44, "\u26BD", 0, 1],
  ["ITA", "Serie A", "soccer/ita.1", 44, "\u26BD", 0, 1],
  ["FRA", "Ligue 1", "soccer/fra.1", 38, "\u26BD", 0, 1],
  ["UEL", "Europa League", "soccer/uefa.europa", 42, "\u26BD", 0, 1],
  ["FAC", "FA Cup", "soccer/eng.fa", 46, "\u26BD", 0, 1],
  ["MLS", "MLS", "soccer/usa.1", 40, "\u26BD", 0, 1],
  ["PGA", "Golf \u00B7 PGA Tour", "golf/pga", 55, "\u26F3", 1, 0],
  ["ATP", "Tennis \u00B7 ATP", "tennis/atp", 55, "\uD83C\uDFBE", 1, 0],
  ["WTA", "Tennis \u00B7 WTA", "tennis/wta", 46, "\uD83C\uDFBE", 1, 0],
  ["NAS", "NASCAR", "racing/nascar-premier", 52, "\uD83C\uDFC1", 1, 0],
  ["IRL", "IndyCar", "racing/irl", 40, "\uD83C\uDFC1", 1, 0],
  ["NCAAF", "College Football", "football/college-football", 48, "\uD83C\uDFC8", 0, 0],
  ["NCAAB", "College Basketball", "basketball/mens-college-basketball", 34, "\uD83C\uDFC0", 0, 0],
  ["WNBA", "WNBA", "basketball/wnba", 34, "\uD83C\uDFC0", 0, 0]
];
var EV4_BY = {}; EV4_LEAGUES.forEach(function (l) { EV4_BY[l[0]] = l; });
function ev4Day(off) { return ymd(Date.now() - 5 * 3600000 + off * 86400000); }
/* ---------- pure helpers (tested) ---------- */
function ev4Live(e, now) { now = now || Date.now(); return e.state === "in" || (e.state !== "post" && e.start <= now && now - e.start < (e.dur || 3 * 3600000)); }
function ev4Sections(list, now) {   // [{title, tag, items}] : live, major of the week, then each day
  now = now || Date.now();
  var live = [], major = [], days = {}, order = [];
  list.forEach(function (e) {
    var lv = ev4Live(e, now);
    if (!lv && e.start < now - 600000) return;
    if (e.sig >= 80) { major.push(e); return; }           // 4.20.1: major events lead the section, live ones first
    if (lv) { live.push(e); return; }
    var k = dayKey(e.start); if (!days[k]) { days[k] = []; order.push(k); } days[k].push(e);
  });
  live.sort(function (a, b) { return (b.sig - a.sig) || (a.start - b.start); });
  major.sort(function (a, b) { var la = ev4Live(a, now) ? 0 : 1, lb = ev4Live(b, now) ? 0 : 1; return (la - lb) || (la === 0 ? (b.sig - a.sig) : 0) || (a.start - b.start); });
  order.sort(function (a, b) { return a - b; });
  var out = [];
  if (major.length) out.push({ title: "\u2605 Major events", items: major });
  if (live.length) out.push({ title: "\u25CF Live now", items: live });
  order.forEach(function (k) { var l = days[k]; l.sort(function (a, b) { return a.start - b.start; }); out.push({ title: fmtDay(l[0].start), tag: l.length + (l.length === 1 ? " event" : " events"), items: l }); });
  return out;
}
function ev4Rows(list, now) {
  var rows = []; ev4Sections(list, now).forEach(function (s) { rows.push({ hdr: true, title: s.title, tag: s.tag }); s.items.forEach(function (e) { rows.push({ ev4: e, ev: true, it: e }); }); });
  return rows;
}
function ev4Badge(e, now) {
  now = now || Date.now();
  if (ev4Live(e, now)) return "LIVE";
  var s = Math.round((e.start - now) / 1000);
  if (s < 3600) return Math.max(1, Math.round(s / 60)) + " min";
  if (s < 86400 && dayKey(e.start) === dayKey(now)) return Math.floor(s / 3600) + "h " + Math.round((s % 3600) / 60) + "m";
  return fmtClock(e.start);
}
/* ---------- ESPN -> normalized event ---------- */
function ev4Title(e, soc) {
  if (e.home && e.away) return soc ? e.home.full + " vs " + e.away.full : e.away.full + " at " + e.home.full;
  return e.full || e.n;
}
function ev4FromEspn(raw, L) {
  var g = espnGame(raw, L[0]), c = (raw.competitions || [])[0] || {}, st = (raw.season && raw.season.type) || 0;
  var e = { t: "event", k: "sport", lg: L[0], lgName: L[1], ic: L[4], id: "e4" + raw.id, start: g.main || g.start, state: g.state, nets: g.nets || [], sig: L[3], home: g.home, away: g.away, teams: g.teams, note: g.note || "", extra: g.extra, detail: g.detail || "", full: raw.name || g.full || g.n, n: g.n };
  e.title = ev4Title(g, L[6]) || raw.name;
  if (L[5]) { e.title = raw.name || e.title; if (e.state !== "post" && e.start < Date.now()) e.state = "in"; e.dur = L[0] === "UFC" ? 8 * 3600000 : 4 * 86400000; }
  if (!e.home) e.n = e.title;
  var ve = c.venue || raw.venue || {}, vn = ve.fullName || ve.displayName || (raw.circuit && raw.circuit.fullName) || (raw.courses && raw.courses[0] && raw.courses[0].name) || "";
  var ad = ve.address || (raw.circuit && raw.circuit.address) || {}, city = [ad.city, ad.state || ad.country].filter(Boolean).join(", ");
  if (vn) e.venue = vn + (city && vn.indexOf(city.split(",")[0]) < 0 ? " \u00B7 " + city : "");
  var rec = {};
  (c.competitors || []).forEach(function (x) {
    var r = x.records && x.records[0] && x.records[0].summary, nm = x.team && (x.team.abbreviation || x.team.shortDisplayName);
    var rk = x.curatedRank && x.curatedRank.current && x.curatedRank.current < 26 ? "#" + x.curatedRank.current + " " : "";
    if (r && nm) rec[x.homeAway] = rk + nm + " " + r; else if (rk && nm) rec[x.homeAway] = rk + nm;
  });
  if (rec.home && rec.away) e.rec = (L[6] ? rec.home + " \u00B7 " + rec.away : rec.away + " \u00B7 " + rec.home);
  var od = c.odds && c.odds[0]; if (od && od.details) e.line = od.details + (od.overUnder ? " \u00B7 O/U " + od.overUnder : "");
  var hl = (c.notes || []).map(function (n) { return n.headline; }).filter(Boolean)[0]; if (hl) e.head = hl;
  if (!hl && raw.week && raw.week.number && L[0] === "NFL") e.head = "Week " + raw.week.number;
  if (st === 3) { e.post = 1; e.sig += 12; }
  if (/final|championship|super bowl|finals|bowl|semifinal|title/i.test((e.head || "") + " " + (e.note || "") + " " + (raw.name || ""))) e.sig += 14;
  if (L[0] === "UFC") { var nm = String(raw.name || ""); if (/UFC \d+/.test(nm)) e.sig = 100; var comps = raw.competitions || [], lastc = comps[comps.length - 1];
    if (lastc && lastc.competitors && lastc.competitors.length === 2) { var a = lastc.competitors.map(function (x) { return x.athlete && x.athlete.displayName; }).filter(Boolean); if (a.length === 2) e.head = "Main event: " + a.join(" vs "); } }
  if (L[0] === "ATP" || L[0] === "WTA") { if (raw.endDate) e.head = "Through " + fmtDay(Date.parse(raw.endDate)); }
  if (L[0] === "PGA" && raw.displayPurse) e.head = "Purse " + raw.displayPurse;
  if (L[0] === "F1" && raw.name) e.sig = 90;
  e.q = gameQuery({ home: g.home, away: g.away, extra: g.extra, nets: e.nets, lg: L[0], start: e.start });
  if (!g.home) { var w = [], tt = String(raw.name || "").replace(/\b(presented|powered) by.*$/i, ""); tt.split(/\s+/).filter(function (x) { return x.length > 3; }).slice(0, 4).forEach(function (x) { w.push([x, 2]); }); (L[1].split(/\s|\u00B7/)).forEach(function (x) { if (x.length > 2) w.push([x, 2]); }); e.q.words = e.q.words.concat(w); e.q.lg = EV4_BY[L[0]] && LG_BY[L[0]] ? L[0] : e.q.lg; }
  return e;
}
function ev4Espn(L) {
  var path = L[2], multi = L[5];
  var slim = function (d) {
    var se = d.leagues && d.leagues[0] && d.leagues[0].season || {};
    return { ss: Date.parse(se.startDate || "") || 0, se: Date.parse(se.endDate || "") || 0, ev: (d.events || []).map(function (r) { try { return ev4FromEspn(r, L); } catch (x) { return null; } }).filter(Boolean) };
  };
  var base = cachedJSON("e4b_" + L[0], ESPN_BASE + "/" + path + "/scoreboard" + (multi ? "?dates=" + ev4Day(0) + "-" + ev4Day(7) + "&limit=60" : ""), 20 * 60000, slim, 15000).catch(function () { return { ev: [] }; });
  return base.then(function (b) {
    var now = Date.now(); if (multi || (b.se && now > b.se + 2 * 86400000) || (b.ss && now + 7 * 86400000 < b.ss)) return b.ev;   // multi-day: one call; off-season: nothing more to ask
    var ps = [];
    for (var k = 1; k < 7; k++) ps.push(cachedJSON("e4d_" + L[0] + "_" + ev4Day(k), ESPN_BASE + "/" + path + "/scoreboard?dates=" + ev4Day(k) + "&limit=100", 20 * 60000, function (d) { return (d.events || []).map(function (r) { try { return ev4FromEspn(r, L); } catch (x) { return null; } }).filter(Boolean); }, 15000).catch(function () { return []; }));
    return Promise.all(ps).then(function (ls) { var all = b.ev.slice(); ls.forEach(function (l) { all = all.concat(l); }); return all; });
  });
}
/* NHL web API: adds the Canadian broadcasters to the ESPN game of the same teams */
function ev4Nhl() {
  return nhlWeek().then(function (gs) { return gs.filter(function (g) { return g.state !== "post"; }); }, function () { return []; });
}
function ev4Boxing() {
  return cachedJSON("e4_box", TSDB + "/eventsnextleague.php?id=4445", 6 * 3600000, function (d) { return (d.events || []).map(function (e) { return [e.idEvent, String(e.strEvent || "").trim(), e.strTimestamp || "", e.strVenue || "", e.strCity || "", e.strCountry || ""]; }); }, 12000).then(function (l) {
    return l.filter(function (e) { return e[2]; }).map(function (e) {
      var t = Date.parse(/Z$/.test(e[2]) ? e[2] : e[2] + "Z"), names = e[1].split(/ vs\.? /i);
      return { t: "event", k: "sport", lg: "BOX", lgName: "Boxing", ic: "\uD83E\uDD4A", id: "bx" + e[0], title: e[1], full: e[1], n: e[1], start: t, state: "pre", nets: [], sig: 72, venue: [e[3], e[4]].filter(Boolean).join(" \u00B7 "), head: "Fight night" + (e[5] ? " \u00B7 " + e[5] : ""), dur: 4 * 3600000,
        q: { words: names.map(function (x) { return [x.trim().split(" ").pop(), 6]; }).concat([["BOXING", 2]]), nets: [], min: 6, lg: "BOX", start: t } };
    });
  });
}
/* ---------- guide (EPG) scan: awards shows and news specials ---------- */
var EV4_SPECIAL = /\b(academy awards|oscars?|grammys?|emmys?|golden globes?|tony awards|baftas?|brit awards|juno awards|billboard music|american music awards|people'?s choice awards|game awards|cma awards|acm awards|country music awards|mtv (?:vmas?|video music)|met gala|nobel|kennedy center honors|state of the union|inauguration|election (?:night|results|coverage|special)|presidential debate|leaders'? debate|town hall|special report|breaking news|press conference|royal wedding|coronation|state funeral|rose parade|thanksgiving day parade|tournament of roses|new year'?s (?:eve|rockin)|ball drop|nfl draft|nba draft|nhl draft|stanley cup|super bowl|world series|world cup|olympics?|wimbledon|u\.?s\.? open|french open|australian open|masters tournament|kentucky derby|indy ?500|daytona 500|grey cup|march madness|final four|heisman|hockey night|boxing day)\b/i;
var EV4_AWARD = /awards?|oscars?|grammys?|emmys?|golden globes?|baftas?|honors|gala|vmas?|nobel/i;
var EV4_NOT = /replay|re-?run|highlights?|recap|re-?air|classic|best of|\bpreview\b|countdown|pre-?show|post-?show|behind the|documentary|\(r\)|encore|review|reaction|making of|\bhistory of\b/i;
function ev4SpecialKind(t) { return EV4_AWARD.test(t) ? "award" : /\b(election|debate|state of the union|inauguration|special report|breaking news|press conference|town hall|royal|coronation|funeral|nobel)\b/i.test(t) ? "news" : "special"; }
function ev4FromGuide(ch, x) {   // x = {t, d, s, e}
  var kind = ev4SpecialKind(x.t), tag = kind === "award" ? "Awards show" : kind === "news" ? "News special" : "Special event";
  return { t: "event", k: kind, lg: "SPL", lgName: tag, ic: kind === "award" ? "\uD83C\uDFC6" : kind === "news" ? "\uD83D\uDCF0" : "\u2B50", id: "g4" + ch.id + "_" + Math.round(x.s / 60000), title: x.t, full: x.t, n: x.t, start: x.s, end: x.e, dur: Math.max(3600000, x.e - x.s), state: "pre", nets: [], sig: kind === "award" ? 88 : kind === "news" ? 78 : 70,
    info: x.d, chs: [ch], q: { words: [], nets: [], min: 99 } };
}
function ev4Cands() {
  var l = [];
  ["US", "UK", "CA"].forEach(function (cc) { try { tvcVisible(cc).forEach(function (ch) { var o = tvcOf(ch); if (o && o.brand && !o.slot && (o.sub === "News" || o.rank <= 3 || o.sub === "Entertainment")) l.push(ch); }); } catch (e) {} });
  try { l = tvcDedupe(l); } catch (e) {}
  l.sort(function (a, b) { var A = tvcOf(a), B = tvcOf(b); return ((A.sub === "News" ? 0 : 1) - (B.sub === "News" ? 0 : 1)) || (A.rank - B.rank); });
  return l.slice(0, 36);
}
function ev4EpgOne(ch) {
  var c = EV4.epg[ch.id]; if (c && Date.now() - c.t < 30 * 60000) return Promise.resolve(c.v);
  return api("get_short_epg", "stream_id=" + ch.id + "&limit=30", 10000).then(function (d) {
    var L = (d && d.epg_listings) || [], now = Date.now() / 1000, v = [];
    L.forEach(function (x) { var s = +x.start_timestamp, e = +x.stop_timestamp || +x.end_timestamp; if (e > now) v.push({ t: String(b64(x.title)).trim(), d: String(b64(x.description || "")).trim().slice(0, 220), s: s * 1000, e: e * 1000 }); });
    return v;
  }).catch(function () { return []; }).then(function (v) { EV4.epg[ch.id] = { t: Date.now(), v: v }; return v; });
}
function ev4Guide() {
  return ensureIndex().then(function () {
    var cands = ev4Cands(), out = [], i = 0, seen = {};
    return new Promise(function (res) {
      var run = 0, done = 0, n = cands.length; if (!n) { res([]); return; }
      function pump() { while (run < 3 && i < n) { (function (ch) { run++; ev4EpgOne(ch).then(function (v) {
        v.forEach(function (x) {
          if (!x.t || x.t.length < 4 || !EV4_SPECIAL.test(x.t) || EV4_NOT.test(x.t) || x.s > Date.now() + 7 * 86400000) return;
          var k = x.t.toLowerCase() + "|" + dayKey(x.s); if (seen[k]) { var o = seen[k]; if (o.chs.indexOf(ch) < 0 && o.chs.length < 4) o.chs.push(ch); return; }
          var e = ev4FromGuide(ch, x); seen[k] = e; out.push(e);
        });
        run--; done++; if (done >= n) res(out); else pump();
      }); })(cands[i++]); } }
      pump();
    });
  }, function () { return []; });
}
/* ---------- merge + load ---------- */
function ev4Key(e) { var h = e.home && (e.home.common || e.home.ab), a = e.away && (e.away.common || e.away.ab); return h && a ? e.lg + "|" + String(a).toLowerCase() + "@" + String(h).toLowerCase() + "|" + dayKey(e.start) : e.id; }
function ev4Merge(parts) {
  var seen = {}, out = [], now = Date.now();
  var all = []; parts.forEach(function (p) { all = all.concat(p || []); });
  all.forEach(function (e) {
    if (!e || e.state === "post" || !(e.start > now - (e.dur || 3 * 3600000) && e.start < now + 7.2 * 86400000)) return;
    var k = ev4Key(e); if (seen[k]) { var o = seen[k]; (e.nets || []).forEach(function (n) { if (o.nets.indexOf(n) < 0) o.nets.push(n); }); return; }
    seen[k] = e; out.push(e);
  });
  // NHL web API games: merge the broadcasters into the ESPN game, or add the game when ESPN had none
  return out;
}
function ev4Fav(e) {
  var s = 0; try { s += 6 * learnScore("lg", e.lg) / (learnMax("lg") || 1); (e.teams || []).forEach(function (t) { s += 5 * learnScore("tm", t) / (learnMax("tm") || 1); }); if (PD.st.nhlTeam && e.teams && e.teams.indexOf(PD.st.nhlTeam) >= 0) s += 20; } catch (x) {}
  return s;
}
function ev4Load(force) {
  if (EV4.run) return EV4.p;
  if (!force && EV4.items.length && Date.now() - EV4.t < 10 * 60000) return Promise.resolve(EV4.items);
  EV4.run = true; var mySeq = ++EV4.seq, parts = [], y = function (p) { return p.catch(function () { return []; }); };
  var bump = function (p) { return p.then(function (l) { parts.push(l); EV4.items = ev4Select(ev4Merge(parts.concat([EV4.nhl || []]))); EV4.ver++; if (typeof ev4Refresh === "function") ev4Refresh(); return l; }); };
  var srcs = EV4_LEAGUES.map(function (L) { return bump(y(ev4Espn(L))); });
  srcs.push(bump(y(ev4Boxing())));
  srcs.push(bump(y(ev4Guide())));
  srcs.push(y(ev4Nhl()).then(function (gs) {
    EV4.nhl = []; var by = {};
    parts.forEach(function (l) { (l || []).forEach(function (e) { if (e.lg === "NHL") by[ev4Key(e)] = e; }); });
    gs.forEach(function (g) { var k = ev4Key({ lg: "NHL", home: g.home, away: g.away, start: g.start, id: g.id }), o = by[k]; if (o) (g.nets || []).forEach(function (n) { if (o.nets.indexOf(n) < 0) o.nets.push(n); }); else EV4.nhl.push({ t: "event", k: "sport", lg: "NHL", lgName: "NHL", ic: "\uD83C\uDFD2", id: g.id, title: g.away.full + " at " + g.home.full, full: g.n, n: g.n, start: g.start, state: g.state, nets: g.nets || [], sig: g.playoff ? 80 : 62, home: g.home, away: g.away, teams: g.teams, q: gameQuery(g) }); });
    EV4.items = ev4Select(ev4Merge(parts.concat([EV4.nhl]))); EV4.ver++; if (typeof ev4Refresh === "function") ev4Refresh();
  }));
  EV4.p = Promise.all(srcs).then(function () { EV4.run = false; EV4.t = Date.now(); EV4.items = ev4Select(ev4Merge(parts.concat([EV4.nhl || []]))); EV4.ver++; return EV4.items; }, function () { EV4.run = false; return EV4.items; });
  return EV4.p;
}
/* keep the list long but useful: every live event, all major ones, and per day the 30 best (favourites and bigger leagues first) */
function ev4Select(list) {
  var now = Date.now(), byDay = {}, out = [];
  list.forEach(function (e) { e._sc = e.sig + ev4Fav(e); if (ev4Live(e, now) || e.sig >= 80) { out.push(e); return; } var k = dayKey(e.start); (byDay[k] = byDay[k] || []).push(e); });
  for (var k in byDay) { byDay[k].sort(function (a, b) { return b._sc - a._sc; }); out = out.concat(byDay[k].slice(0, 30)); }
  return out;
}
/* ---------- channels that carry an event ---------- */
function ev4Match(e) {
  if (e._m && e._mv === CH.all) return e._m;
  var m = [];
  if (e.chs && e.chs.length) m = e.chs.map(function (ch) { return { ch: ch, s: 9, why: ["guide"] }; });
  else if (CH.all) { try { m = matchChannels(e.q || gameQuery(e)).slice(0, 5); } catch (x) { m = []; } }
  if (CH.all) { e._m = m; e._mv = CH.all; }
  return m;
}
function ev4Go(e, idx) {
  var go = function () {
    var m = ev4Match(e), items = m.map(function (x) { return x.ch; });
    if (m.length && (ev4Live(e) || e.chs)) { var i = Math.min(idx || 0, m.length - 1); P.game = e; playItem(items[i], items, i); return; }
    openPicker(e);
  };
  if (CH.all) go(); else ensureIndex().then(go, function () { openPicker(e); });
}
/* ---------- guide UI hooks (livetv418.js) ---------- */
var _lgBuildGroups420 = lgBuildGroups;
lgBuildGroups = function () {
  _lgBuildGroups420.apply(this, arguments);
  if (LG.groups.some(function (g) { return g.id === "up420"; })) return;
  var n = EV4.items.length; LG.groups.unshift({ id: "up420", n: "\uD83D\uDCC5 Upcoming", sub: n ? n + " in 7 days" : "next 7 days" });
};
/* 4.20.1: the Hockey group lists the hockey games (live first, then soonest) above the hockey channels */
function ev4HockeyRows(now) {
  now = now || Date.now();
  var l = EV4.items.filter(function (e) { return e.ic === "\uD83C\uDFD2" && (ev4Live(e, now) || e.start >= now - 600000); });
  l.sort(function (a, b) { var la = ev4Live(a, now) ? 0 : 1, lb = ev4Live(b, now) ? 0 : 1; return (la - lb) || (a.start - b.start); });
  var rows = []; if (l.length) { rows.push({ hdr: true, title: "\uD83C\uDFD2 Hockey games", tag: l.length + (l.length === 1 ? " game" : " games") }); l.forEach(function (e) { rows.push({ ev4: e, ev: true, it: e }); }); }
  return rows;
}
var _lgLoadGroup420 = lgLoadGroup;
lgLoadGroup = function (g, more) {
  if (g.id === "hockey" && !more) {
    ev4Load();
    return _lgLoadGroup420.apply(this, arguments).then(function (rows) { LG.hkCh = rows; var h = ev4HockeyRows(); if (h.length && rows.length && !rows[0].hdr) h.push({ hdr: true, title: "\uD83D\uDCFA Hockey channels" }); return h.concat(rows); });
  }
  if (g.id !== "up420") return _lgLoadGroup420.apply(this, arguments);
  ev4Load();                                    // sources arrive one by one: the list fills in as they do (ev4Refresh)
  return Promise.resolve(ev4Rows(EV4.items));
};
var _lgRowEl420 = lgRowEl;
lgRowEl = function (r, focused, cur) {
  if (!r.ev4) return _lgRowEl420.apply(this, arguments);
  var e = r.ev4, live = ev4Live(e), row = ce("div", "lg-row ev4" + (focused ? " f" : "") + (live ? " live" : ""));
  var bd = ce("div", "ev4-b" + (live ? " live" : "")); bd.appendChild(ce("div", "ev4-bt", ev4Badge(e))); if (!live) bd.appendChild(ce("div", "ev4-bs", ev4Badge(e).indexOf(":") > 0 ? "" : fmtClock(e.start))); row.appendChild(bd);
  var m = ce("div", "lg-m"); m.appendChild(ce("div", "lg-name", e.title));
  var sub = [e.ic + " " + e.lgName]; if (e.head) sub.push(e.head); else if (e.venue) sub.push(e.venue); else if (e.nets && e.nets.length) sub.push(e.nets.slice(0, 2).join(", "));
  m.appendChild(ce("div", "lg-now", sub.join("  \u00b7  "))); row.appendChild(m);
  if (e.sig >= 80) row.appendChild(ce("div", "ev4-star", "\u2605"));
  return row;
};
var _lgDrawChans420 = lgDrawChans;
lgDrawChans = function () {
  _lgDrawChans420.apply(this, arguments);
  var g = LG.groups[LG.gi]; if (!g || g.id !== "up420") return;
  var box = lgQ("lg-c"), cnt = box.getElementsByClassName("lg-cnt")[0], n = LG.rows.filter(function (r) { return r.ev4; }).length;
  if (cnt) cnt.textContent = n + (n === 1 ? " event" : " events") + " \u00b7 your local time";
  else if (n) { var hd = box.getElementsByClassName("lg-h")[0]; if (hd) hd.appendChild(ce("span", "lg-cnt", n + (n === 1 ? " event" : " events") + " \u00b7 your local time")); }
  var em = box.getElementsByClassName("lg-empty")[0];
  if (em && !LG.loading) em.textContent = EV4.run ? "Finding events\u2026" : "No events found for the next 7 days";
};
var _lgPreview420 = lgPreview;
lgPreview = function () {
  var r = lgFocusRow();
  if (!r || !r.ev4) return _lgPreview420.apply(this, arguments);
  var box = lgQ("lg-p"), e = r.ev4, live = ev4Live(e); box.textContent = ""; box.className = "lg-p ev4p";
  var top = ce("div", "ev4p-top");
  if (e.home && e.away && e.home.logo) { var a = logoImg(e.away.logo, "ev4p-tl"), h = logoImg(e.home.logo, "ev4p-tl"); top.appendChild(a); top.appendChild(ce("span", "ev4p-vs", e.lg === "UCL" || /soccer/.test((EV4_BY[e.lg] || [])[2] || "") ? "vs" : "at")); top.appendChild(h); }
  else top.appendChild(ce("div", "ev4p-ic", e.ic));
  box.appendChild(top);
  var kick = ce("div", "lgp-cat"); if (live) kick.appendChild(ce("span", "lv-live", "\u25CF LIVE")); else kick.appendChild(ce("span", "ev4-cd", countdown(e.start))); kick.appendChild(document.createTextNode("  " + e.ic + " " + e.lgName)); box.appendChild(kick);
  box.appendChild(ce("div", "ev4p-title", e.title));
  box.appendChild(ce("div", "lgp-time", (live ? (e.detail ? e.detail + "  \u00b7  " : "") + "started " + fmtClock(e.start) : fmtWhen(e.start)) ));
  var info = ce("div", "ev4p-info");
  function line(k, v) { if (v) { var l = ce("div", "ev4p-l"); l.appendChild(ce("span", "ev4p-k", k)); l.appendChild(ce("span", "ev4p-v", v)); info.appendChild(l); } }
  line("ABOUT", e.head || e.info); line("VENUE", e.venue); line("RECORDS", e.rec); line("LINE", e.line);
  if (e.home && e.away && live && e.home.score != null) line("SCORE", e.away.ab + " " + e.away.score + " \u2013 " + e.home.score + " " + e.home.ab);
  line("BROADCAST", (e.nets || []).join(", "));
  if (e.info && e.head) line("INFO", e.info);
  box.appendChild(info);
  var wh = ce("div", "ev4p-w"); wh.appendChild(ce("div", "ev4p-wh", "WATCH ON"));
  var m = ev4Match(e);
  if (!CH.all) wh.appendChild(ce("div", "ev4p-none", "Loading channels\u2026"));
  else if (!m.length) wh.appendChild(ce("div", "ev4p-none", live ? "No channel match yet \u2013 OK opens the channel finder" : "Channels usually appear a few hours before the start \u2013 OK opens the finder"));
  else m.slice(0, 3).forEach(function (x, i) { var c = chanCat(x.ch), l = ce("div", "ev4p-ch" + (i === 0 ? " best" : "")); l.appendChild(ce("span", "ev4p-n", String(i + 1))); l.appendChild(ce("span", "ev4p-cn", x.ch.n)); l.appendChild(ce("span", "ev4p-cc", c ? c.code : "")); wh.appendChild(l); });
  box.appendChild(wh);
  box.appendChild(ce("div", "lgp-hint", m.length ? (live || e.chs ? "OK  watch best match" : "OK  open channels") + (m.length > 1 ? "     1-" + Math.min(3, m.length) + "  pick" : "") : "OK  find channels"));
  if (!CH.all && !EV4.wait) { EV4.wait = 1; ensureIndex().then(function () { EV4.wait = 0; if (lgShown() && lgFocusRow() === r) lgPreview(); }, function () { EV4.wait = 0; }); }
};
var _lgKey420 = lgKey;
lgKey = function (k) {
  if (LG.col === "c" && k === "enter") { var r = LG.rows[LG.ci]; if (r && r.ev4) { ev4Go(r.ev4, 0); return; } }
  return _lgKey420.apply(this, arguments);
};
window.addEventListener("keydown", function (e) {
  try {
    if (!lgActive() || LG.col !== "c" || (LG.gid !== "up420" && LG.gid !== "hockey")) return;
    var n = /^[1-3]$/.test(e.key || "") ? +e.key : (e.keyCode >= 49 && e.keyCode <= 51 ? e.keyCode - 48 : 0); if (!n) return;
    var r = LG.rows[LG.ci]; if (!r || !r.ev4) return; e.preventDefault(); e.stopImmediatePropagation(); ev4Go(r.ev4, n - 1);
  } catch (x) {}
}, true);
var EV4_RT = null;
function ev4Refresh() { clearTimeout(EV4_RT); EV4_RT = setTimeout(ev4Redraw, 250); }
function ev4Redraw() {
  try {
    if (!lgShown() || (LG.gid !== "up420" && LG.gid !== "hockey") || OV.top()) return;
    var cur = LG.rows[LG.ci] && LG.rows[LG.ci].ev4 && LG.rows[LG.ci].ev4.id;
    if (LG.gid === "hockey") { if (!LG.hkCh) return; var hh = ev4HockeyRows(); if (hh.length && LG.hkCh.length && !LG.hkCh[0].hdr) hh.push({ hdr: true, title: "\uD83D\uDCFA Hockey channels" }); LG.rows = hh.concat(LG.hkCh); }
    else LG.rows = ev4Rows(EV4.items);
    LG.loading = false;
    var ix = -1; if (cur) LG.rows.forEach(function (r, i) { if (r.ev4 && r.ev4.id === cur) ix = i; });
    LG.ci = ix >= 0 ? ix : (lgFirstChan(LG.rows) < 0 ? 0 : lgFirstChan(LG.rows));
    lgDrawChans(); lgPreview(); lgDrawGroups();
  } catch (e) {}
}
/* countdown badges tick every 30 s while the section is on screen; data refreshes every 10 minutes */
setInterval(function () {
  try { if (lgShown() && (LG.gid === "up420" || LG.gid === "hockey") && !P.open && !OV.top()) { if (Date.now() - EV4.t > 10 * 60000 && !EV4.run) ev4Load(true); lgDrawChans(); if (V.zone === "lg") lgPreview(); } } catch (e) {}
}, 30000);
/* start fetching as soon as the app is up so the section is full when the TV page opens */
var _buildView420 = buildView;
buildView = function (view) { var r = _buildView420.apply(this, arguments); try { if (view === "live" && !V.page) ev4Load(); } catch (e) {} return r; };
