// NickFlix 4.30.0 automated unit tests: Live & Upcoming menu, Major Events (UFC, Olympics, NYE),
// Provider PPV scanner, dead-channel filtering, channel matching, and trap-free D-pad navigation.
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const assert = require("assert");

const REPO = path.resolve(__dirname, "..");
const SRC = fs.readFileSync(path.join(REPO, "app/js/nf430_live.js"), "utf8");

function makeSandbox(opts) {
  opts = opts || {};
  const played = [];
  const picked = [];
  let toNavCalls = 0;
  let jumpedGroup = -1;
  const deadIds = opts.deadIds || {};
  const channels = opts.channels || [];
  const catsById = opts.catsById || {};

  function fakeEl(tag, cls, txt) {
    return {
      tag, className: cls || "", textContent: txt || "", children: [],
      classList: {
        _s: new Set((cls || "").split(" ").filter(Boolean)),
        add(c) { this._s.add(c); }, remove(c) { this._s.delete(c); },
        contains(c) { return this._s.has(c); }, toggle(c, v) { v ? this._s.add(c) : this._s.delete(c); }
      },
      appendChild(c) { this.children.push(c); return c; },
      getElementsByClassName(c) {
        const out = [];
        const walk = (el) => {
          if (el.className && el.className.split(" ").includes(c)) out.push(el);
          (el.children || []).forEach(walk);
        };
        walk(this);
        return out;
      }
    };
  }

  const panes = { "lg-c": fakeEl("div", "lg-c"), "lg-p": fakeEl("div", "lg-p"), "lg-hint": fakeEl("div", "lg-hint") };
  const sb = {
    console, Date, Math, Object, Array, String, Number, RegExp, Promise, Set,
    EV4: { items: opts.ev4Items || [], run: false, t: Date.now() },
    EV4_SPECIAL: /old/,
    EV4_NOT: /countdown|replay/i,
    CH: { all: channels },
    P: { game: null },
    V: { zone: "lg", view: "live" },
    OV: { top: () => null },
    LG: {
      groups: [
        { id: "up420", n: "Upcoming", sub: "" },
        { id: "events", n: "Live Events", sub: "3" },
        { id: "hockey", n: "Hockey", sub: "" },
        { id: "all", n: "All Channels", sub: "" }
      ],
      gi: 0, gid: "up420", col: "g", rows: [], ci: 0, top: 0, loading: false, moved: 0
    },
    ce: fakeEl,
    tzLabel: () => "MST",
    dayKey: (ms) => { const d = new Date(ms - 7 * 3600000); return d.getUTCFullYear() * 400 + d.getUTCMonth() * 32 + d.getUTCDate(); },
    fmtDay: (ms) => new Date(ms - 7 * 3600000).toUTCString().slice(0, 11),
    fmtClock: (ms) => { const d = new Date(ms - 7 * 3600000); const h = d.getUTCHours(), m = d.getUTCMinutes(); return ((h % 12) || 12) + ":" + (m < 10 ? "0" : "") + m + (h < 12 ? " AM" : " PM"); },
    ev4Live: (e, now) => { now = now || opts.now || Date.now(); return e.state === "in" || (e.state !== "post" && e.start <= now && now - e.start < (e.dur || 3 * 3600000)); },
    chanOK: (ch) => !!(ch && !deadIds[ch.id]),
    chanCat: (ch) => catsById[ch.c] || null,
    qualityBonus: (ch) => (/4K|UHD/.test(ch.up) ? 2 : /FHD/.test(ch.up) ? 1.5 : /HD/.test(ch.up) ? 1 : 0) - (/BACKUP|SD/.test(ch.up) ? 1 : 0),
    netRe: (n) => new RegExp("\\b" + String(n).replace(/[.*+?^$()|[\]\\]/g, "\\$&") + "\\b", "i"),
    matchChannels: (q) => {
      const out = [];
      channels.forEach((ch) => {
        if (deadIds[ch.id]) return;
        let s = 0;
        (q.nets || []).forEach((n) => { if (sb.netRe(n).test(ch.up)) s += 6; });
        (q.words || []).forEach((w) => { if (ch.up.indexOf(String(w[0]).toUpperCase()) >= 0) s += w[1]; });
        if (s >= (q.min || 4)) out.push({ ch, s: s + sb.qualityBonus(ch) });
      });
      out.sort((a, b) => b.s - a.s);
      return out;
    },
    gameQuery: (e) => e.q || { words: [], nets: e.nets || [], min: 4 },
    ev4Match: (e) => [],
    ev4Go: (e, idx) => {},
    ev4Load: () => Promise.resolve([]),
    ev4Redraw: () => {},
    ensureIndex: () => Promise.resolve(),
    playItem: (it, list, i) => played.push({ it, count: list.length, i }),
    openPicker: (e) => picked.push(e),
    lgQ: (c) => panes[c] || fakeEl("div", c),
    lgShown: () => true,
    lgWindow: (n, focus, vis, top) => n <= vis ? 0 : Math.max(0, Math.min(focus < top ? focus : focus >= top + vis ? focus - vis + 1 : top, n - vis)),
    lgNextFocus: (rows, i, d) => { for (let j = i + d; j >= 0 && j < rows.length; j += d) if (!rows[j].hdr) return j; return -1; },
    lgFirstChan: (rows) => { for (let j = 0; j < rows.length; j++) if (!rows[j].hdr) return j; return -1; },
    lgFocusRow: () => sb.LG.rows[sb.LG.ci] || null,
    lgBuildGroups: () => {},
    lgLoadGroup: () => Promise.resolve([]),
    lgRowEl: () => fakeEl("div", "lg-row"),
    lgDrawChans: () => {},
    lgDrawGroups: () => {},
    lgPreview: () => {},
    lgHint: () => {},
    lgToNav: () => { toNavCalls++; },
    lgSelectGroup: (i) => { jumpedGroup = i; sb.LG.gi = i; sb.LG.gid = sb.LG.groups[i].id; },
    setTimeout: () => 0, setInterval: () => 0,
    localStorage: (() => { const m = {}; return { getItem: (k) => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); }, removeItem: (k) => { delete m[k]; } }; })(),
    lsGet: (k, d) => { try { const v = sb.localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
    lsSet: (k, v) => { sb.localStorage.setItem(k, JSON.stringify(v)); return true; },
    getJSON: (url) => (opts.fetch ? opts.fetch(url) : Promise.reject(new Error("offline"))),
    tzOff: () => -420,
    lgKey: (k) => { if (sb.LG.col === "g" && k === "up" && sb.LG.gi === 0) sb.lgToNav(); }
  };
  sb.sb = sb;
  vm.createContext(sb);
  vm.runInContext(SRC, sb, { filename: "nf430_live.js" });
  return { sb, played, picked, panes, getToNav: () => toNavCalls, getJumped: () => jumpedGroup };
}

let passed = 0;
const pending = [];
function test(name, fn) {
  const r = fn();
  if (r && typeof r.then === "function") { pending.push(r.then(() => { passed++; console.log("  PASS:", name); })); return; }
  passed++;
  console.log("  PASS:", name);
}

const DEC27_2026 = Date.UTC(2026, 11, 28, 5, 0, 0); // Dec 27, 2026 10:00 PM MST
const FEB10_2026 = Date.UTC(2026, 1, 10, 18, 0, 0); // During Milano Cortina 2026 Winter Olympics

const MOCK_CATS = {
  10: { id: 10, name: "US| PPV & LIVE EVENTS", up: "US| PPV & LIVE EVENTS", ltype: "PPV & Events" },
  20: { id: 20, name: "US| NETWORKS", up: "US| NETWORKS", ltype: "Entertainment & general" },
  30: { id: 30, name: "CA| SPORTS", up: "CA| SPORTS", ltype: "Sports" }
};
const MOCK_CHANNELS = [
  { id: 101, c: 10, n: "US| PPV 1: UFC 325: Holloway vs Topuria 2 FHD", up: "US| PPV 1: UFC 325: HOLLOWAY VS TOPURIA 2 FHD" },
  { id: 102, c: 10, n: "UK| PPV 2: UFC 325: Holloway vs Topuria 2 4K", up: "UK| PPV 2: UFC 325: HOLLOWAY VS TOPURIA 2 4K" },
  { id: 103, c: 10, n: "US| PPV 3: UFC 325: Holloway vs Topuria 2 SD", up: "US| PPV 3: UFC 325: HOLLOWAY VS TOPURIA 2 SD" }, // will mark dead
  { id: 104, c: 10, n: "PPV 4", up: "PPV 4" }, // placeholder -> must ignore
  { id: 105, c: 10, n: "NO EVENT", up: "NO EVENT" }, // placeholder -> must ignore
  { id: 201, c: 20, n: "US| ABC East FHD", up: "US| ABC EAST FHD" },
  { id: 202, c: 20, n: "US| ABC West HD", up: "US| ABC WEST HD" },
  { id: 203, c: 20, n: "US| CNN HD", up: "US| CNN HD" },
  { id: 204, c: 20, n: "CA| CBC Toronto HD", up: "CA| CBC TORONTO HD" },
  { id: 205, c: 20, n: "US| NBC New York FHD", up: "US| NBC NEW YORK FHD" },
  { id: 301, c: 30, n: "CA| TSN 1 FHD", up: "CA| TSN 1 FHD" },
  { id: 302, c: 30, n: "US| ESPN FHD", up: "US| ESPN FHD" }
];

console.log("=== NickFlix 4.30.0 Live & Upcoming Unit Tests ===");

test("EPG regex fix allows New Year's Eve Countdown & Olympics", () => {
  const { sb } = makeSandbox();
  assert(sb.EV4_SPECIAL.test("New Year's Eve Countdown from Times Square"), "NYE Countdown should match EV4_SPECIAL");
  assert(!sb.EV4_NOT.test("New Year's Eve Countdown from Times Square"), "NYE Countdown must NOT be blocked by EV4_NOT");
  assert(sb.EV4_NOT.test("UFC 325 Highlight Replay"), "Replays still filtered by EV4_NOT");
  assert(sb.EV4_SPECIAL.test("Milano Cortina Winter Games Opening Ceremony"), "Olympics matches EV4_SPECIAL");
});

test("Calendar on Dec 27, 2026 surfaces NYE specials, Winter Classic, CFP Rose Bowl, Awards & Olympic Winter Sports", () => {
  const { sb } = makeSandbox({ now: DEC27_2026 });
  const cal = sb.nf430CalendarEvents(DEC27_2026);
  const titles = cal.map(e => e.title);
  assert(titles.some(t => /Rockin' Eve/i.test(t)), "Missing Dick Clark's Rockin' Eve");
  assert(titles.some(t => /CNN New Year's Eve/i.test(t)), "Missing CNN NYE Live");
  assert(titles.some(t => /Ball Drop/i.test(t)), "Missing Times Square Ball Drop");
  assert(titles.some(t => /Winter Classic/i.test(t)), "Missing NHL Winter Classic");
  assert(titles.some(t => /Rose Bowl/i.test(t)), "Missing CFP Rose Bowl");
  assert(titles.some(t => /Golden Globe/i.test(t)), "Missing Golden Globes");
  assert(titles.some(t => /Olympic Winter Sports/i.test(t)), "Missing Olympic Winter Sports");
});

test("Calendar during Milano Cortina 2026 surfaces live Olympics at sig 100", () => {
  const { sb } = makeSandbox({ now: FEB10_2026 });
  const cal = sb.nf430CalendarEvents(FEB10_2026);
  const oly = cal.find(e => e.cat430 === "olympics");
  assert(oly, "Olympics should be active in Feb 2026");
  assert.strictEqual(oly.sig, 100);
  assert.strictEqual(oly.state, "in");
  assert(/Milano Cortina 2026/i.test(oly.title));
});

test("Provider PPV scanner merges multi-quality UFC feeds, excludes dead channels & ignores placeholders", () => {
  const { sb } = makeSandbox({ now: DEC27_2026, channels: MOCK_CHANNELS, catsById: MOCK_CATS, deadIds: { 103: 1 } });
  const pv = sb.nf430ScanProvider(MOCK_CHANNELS, DEC27_2026);
  assert.strictEqual(pv.length, 1, "Should merge 2 live UFC feeds into 1 event and ignore placeholders + dead");
  assert.strictEqual(pv[0].cat430, "combat");
  assert.strictEqual(pv[0].lg, "UFC");
  assert.strictEqual(pv[0].chs.length, 2, "Dead channel 103 must be excluded");
  assert.strictEqual(pv[0].chs[0].id, 102, "4K feed should be sorted first by qualityBonus");
});

test("Unified aggregation deduplicates same-day events and merges broadcast networks", () => {
  const espnWinterClassic = {
    t: "event", k: "sport", lg: "NHL", lgName: "NHL", ic: "\uD83C\uDFD2",
    id: "e4_wc", title: "NHL Winter Classic", start: Date.UTC(2027, 0, 1, 19, 0, 0),
    state: "pre", nets: ["ESPN"], sig: 70
  };
  const { sb } = makeSandbox({ now: DEC27_2026, channels: MOCK_CHANNELS, catsById: MOCK_CATS, ev4Items: [espnWinterClassic] });
  const all = sb.nf430AllEvents(DEC27_2026);
  const wcs = all.filter(e => /Winter Classic/i.test(e.title));
  assert.strictEqual(wcs.length, 1, "Must not duplicate NHL Winter Classic");
  assert(wcs[0].sig >= 88, "Major boost applied");
  assert(wcs[0].nets.includes("ESPN") && wcs[0].nets.includes("TNT"), "Networks merged from ESPN + Calendar");
});

test("All 6 filter tabs categorize events accurately", () => {
  const { sb } = makeSandbox({ now: DEC27_2026, channels: MOCK_CHANNELS, catsById: MOCK_CATS, deadIds: { 103: 1 } });
  const all = sb.nf430AllEvents(DEC27_2026);

  const major = sb.nf430RowsForTab("major", all, DEC27_2026).filter(r => r.ev4);
  assert(major.length >= 6, "Major tab should have NYE, UFC, Bowls, Olympics, Awards");

  const live = sb.nf430RowsForTab("live", all, DEC27_2026).filter(r => r.ev4);
  assert(live.some(r => /UFC 325/i.test(r.ev4.title)), "Live Now should surface live UFC PPV");

  const upcoming = sb.nf430RowsForTab("upcoming", all, DEC27_2026);
  assert(upcoming.some(r => r.hdr && /Marquee Calendar/i.test(r.title)), "Coming Up should have Marquee Calendar section");

  const sports = sb.nf430RowsForTab("sports", all, DEC27_2026);
  assert(sports.some(r => r.hdr && /Combat/i.test(r.title)), "Sports & Combat should lead with Combat section");

  const specials = sb.nf430RowsForTab("specials", all, DEC27_2026);
  assert(specials.some(r => r.hdr && /New Year's Eve/i.test(r.title)), "Specials should have Holidays & NYE");
  assert(specials.some(r => r.hdr && /Olympics/i.test(r.title)), "Specials should have Olympics");

  const allTab = sb.nf430RowsForTab("all", all, DEC27_2026);
  assert(allTab.some(r => r.jumpAll), "All Channels tab should have jumpAll row");
});

test("Channel matching excludes dead channels; OK tunes immediately for 1 feed & opens picker for 2+ feeds", () => {
  const { sb, played, picked } = makeSandbox({ now: DEC27_2026, channels: MOCK_CHANNELS, catsById: MOCK_CATS, deadIds: { 103: 1 } });
  const all = sb.nf430AllEvents(DEC27_2026);

  // CNN NYE has 1 working channel (CNN HD) -> OK tunes immediately!
  const cnnNye = all.find(e => /CNN New Year/i.test(e.title));
  assert(cnnNye, "CNN NYE exists");
  const mCnn = sb.ev4Match(cnnNye);
  assert.strictEqual(mCnn.length, 1);
  assert.strictEqual(mCnn[0].ch.id, 203);
  sb.nf430ActivateEvent(cnnNye);
  assert.strictEqual(played.length, 1, "Single feed should tune immediately");
  assert.strictEqual(played[0].it.id, 203);

  // Rockin' Eve has 2 ABC feeds -> OK opens Quick Channel Picker!
  const rockin = all.find(e => /Rockin' Eve/i.test(e.title));
  const mRock = sb.ev4Match(rockin);
  assert.strictEqual(mRock.length, 2);
  sb.nf430ActivateEvent(rockin);
  assert.strictEqual(picked.length, 1, "Multi-feed event should open Quick Channel Picker");

  // Hotkey 2 tunes directly to feed #2
  sb.nf430ActivateEvent(rockin, 1);
  assert.strictEqual(played.length, 2);
  assert.strictEqual(played[1].it.id, 202);
});

test("D-pad navigation across Left Rail (g) <-> Filter Bar (f) <-> Event List (c) is trap-free", () => {
  const { sb, getToNav, getJumped } = makeSandbox({ now: DEC27_2026, channels: MOCK_CHANNELS, catsById: MOCK_CATS });
  sb.lgBuildGroups();
  assert(!sb.LG.groups.some(g => g.id === "events"), "Redundant 'events' tile removed");
  assert.strictEqual(sb.LG.groups[0].id, "up420");
  assert(/Live & Upcoming/.test(sb.LG.groups[0].n));

  sb.LG.rows = sb.nf430RowsForTab("major", sb.nf430AllEvents(DEC27_2026), DEC27_2026);
  sb.LG.col = "g";

  // g -> RIGHT enters event list (c) at first focusable event
  sb.lgKey("right");
  assert.strictEqual(sb.LG.col, "c");
  assert(!sb.LG.rows[sb.LG.ci].hdr, "Focused row must not be a header");

  // c -> UP from first event moves to top filter bar (f)
  sb.lgKey("up");
  assert.strictEqual(sb.LG.col, "f");
  assert.strictEqual(sb.NF430.tab, "major");

  // f -> RIGHT cycles tabs live -> tonight -> upcoming -> sports -> specials (live-updating immediately)
  sb.lgKey("right"); assert.strictEqual(sb.NF430.tab, "live");
  sb.lgKey("right"); assert.strictEqual(sb.NF430.tab, "tonight");
  sb.lgKey("right"); assert.strictEqual(sb.NF430.tab, "upcoming");
  sb.lgKey("right"); assert.strictEqual(sb.NF430.tab, "sports");
  sb.lgKey("right"); assert.strictEqual(sb.NF430.tab, "specials");
  sb.lgKey("right"); assert.strictEqual(sb.NF430.tab, "specials", "Right stops on the last tab");
  assert.strictEqual(sb.NF430_TABS.map(t => t.short).join(" | "), "Top Events | Live Now | Tonight | Upcoming | Sports | Specials");

  // 2-column grid D-pad navigation: DOWN enters card 0 (left), RIGHT -> card 1 (right), LEFT -> card 0, LEFT -> rail g
  sb.nf430SelectTab(0);
  sb.LG.col = "f";
  sb.lgKey("down");
  assert.strictEqual(sb.LG.col, "c");
  const c0 = sb.LG.ci;
  sb.lgKey("right");
  const c1 = sb.LG.ci;
  assert.strictEqual(c1, c0 + 1, "RIGHT moves from left card to right card in 2-col grid");
  sb.lgKey("down");
  assert(sb.LG.ci > c1, "DOWN moves to next row in 2-col grid");
  sb.lgKey("up");
  assert.strictEqual(sb.LG.ci, c1, "UP returns to right card in previous row");
  sb.lgKey("left");
  assert.strictEqual(sb.LG.ci, c0, "LEFT from right card returns to left card");
  sb.lgKey("left");
  assert.strictEqual(sb.LG.col, "g", "LEFT from leftmost card returns to category rail");

  // Switch back to up420, test f -> LEFT from tab 0 returns to g, f -> UP returns to top nav
  sb.LG.gid = "up420"; sb.LG.col = "f"; sb.nf430SelectTab(0);
  sb.lgKey("up");
  assert.strictEqual(getToNav(), 1, "UP from filter bar goes to top nav");

  sb.lgKey("left");
  assert.strictEqual(sb.LG.col, "g", "LEFT from tab 0 returns to left rail");
});


/* ---------- 4.30.0 live major-events feed ---------- */
const FEED = JSON.parse(fs.readFileSync(path.join(REPO, "data/major_events.json"), "utf8"));
const CATS = ["combat", "olympics", "sports", "motorsport", "racquet_golf", "holiday", "awards", "music", "space", "special"];

test("data/major_events.json schema is valid, secret-free, and bundled copy matches", () => {
  assert.strictEqual(FEED.version, 1);
  assert(FEED.updated_at && !isNaN(Date.parse(FEED.updated_at)));
  const ids = new Set();
  FEED.events.forEach((e) => {
    ["id", "title", "category", "badge", "start_iso", "end_iso", "channels", "major"].forEach((k) => assert(k in e, e.id + " missing " + k));
    assert(!ids.has(e.id), "duplicate id " + e.id); ids.add(e.id);
    assert(CATS.includes(e.category), "bad category " + e.category);
    assert(Array.isArray(e.channels) && e.channels.length > 0, e.id + " needs channels");
    assert(/^\d{4}-\d\d-\d\d(T\d\d:\d\d:\d\d[+-]\d\d:\d\d)?$/.test(e.start_iso), e.id + " bad start " + e.start_iso);
    if (!e.time_tba) assert(!isNaN(Date.parse(e.start_iso)), e.id + " unparsable start");
    if (e.time_tba) assert(/^\d{4}-\d\d-\d\d$/.test(e.start_iso), e.id + " TBA should be date-only");
  });
  const raw = fs.readFileSync(path.join(REPO, "data/major_events.json"), "utf8");
  assert(!/password|username|token|\.m3u|get\.php/i.test(raw), "feed must not contain secrets");
  assert.strictEqual(raw, fs.readFileSync(path.join(REPO, "app/data/major_events.json"), "utf8"), "bundled copy differs");
  const cats = {}; FEED.events.forEach((e) => { cats[e.category] = (cats[e.category] || 0) + 1; });
  ["combat", "olympics", "sports", "motorsport", "racquet_golf", "holiday", "awards", "music"].forEach((c) => assert(cats[c] > 0, "missing category " + c));
  console.log("     feed events:", FEED.events.length, JSON.stringify(cats));
});

test("Feed events convert with correct local times, TBA handling and categories", () => {
  const { sb } = makeSandbox({ now: DEC27_2026 });
  const evs = sb.nf430FeedEvents(FEED);
  assert.strictEqual(evs.length, FEED.events.length);
  const nye = evs.find((e) => e.id === "feed430_nye-rockin-eve-2027");
  assert.strictEqual(nye.start, Date.UTC(2027, 0, 1, 1, 0, 0), "8 PM ET = 01:00 UTC");
  assert.strictEqual(nye.cat430, "holiday");
  const ufc = evs.find((e) => e.id === "feed430_ufc-336-van-kape");
  assert.strictEqual(ufc.cat430, "combat"); assert.strictEqual(ufc.major430, true);
  const rr = evs.find((e) => e.id === "feed430_wwe-royal-rumble-2027");
  assert.ok(!rr.timeTba, "Royal Rumble start time is announced");
  // 6 PM ET = 23:00 UTC on Feb 6
  assert.strictEqual(rr.start, Date.UTC(2027, 1, 6, 23, 0, 0));
  const ao = evs.find((e) => e.id === "feed430_australian-open-2027-mens-final");
  assert.strictEqual(ao.cat430, "racquet");
  assert.strictEqual(sb.nf430CatBadge(ao).cls, "racquet");
  assert.strictEqual(sb.nf430FeedEvents({ nope: 1 }).length, 0);
});

test("Feed load: remote success caches; offline falls back to cache, then bundled copy", async () => {
  // remote ok
  let a = makeSandbox({ now: DEC27_2026, fetch: (url) => url.indexOf("raw.githubusercontent.com") >= 0 ? Promise.resolve(FEED) : Promise.reject(new Error("x")) });
  assert.strictEqual(await a.sb.nf430FeedRefresh(true), true);
  assert.strictEqual(a.sb.NF430.feedSrc, "remote");
  const cached = a.sb.lsGet("nf_major_events_v1", null);
  assert(cached && cached.doc.events.length === FEED.events.length, "feed cached in localStorage");

  // offline, cache present -> startup uses cache
  const b = makeSandbox({ now: DEC27_2026 });
  b.sb.lsSet("nf_major_events_v1", cached);
  vm.runInContext(SRC, b.sb);
  assert.strictEqual(b.sb.NF430.feedSrc, "cache");
  assert.strictEqual(await b.sb.nf430FeedRefresh(true), false);
  assert.strictEqual(b.sb.NF430.feedSrc, "cache", "offline keeps cached feed");

  // offline, no cache -> bundled copy
  const c = makeSandbox({ now: DEC27_2026, fetch: (url) => url === "data/major_events.json" ? Promise.resolve(FEED) : Promise.reject(new Error("offline")) });
  assert.strictEqual(c.sb.NF430.feed.length, 0);
  await c.sb.nf430FeedRefresh(true);
  assert.strictEqual(c.sb.NF430.feedSrc, "bundled");
  assert.strictEqual(c.sb.NF430.feed.length, FEED.events.length);

  // offline, nothing at all -> built-in calendar still works
  const d = makeSandbox({ now: DEC27_2026 });
  await d.sb.nf430FeedRefresh(true);
  assert.strictEqual(d.sb.NF430.feed.length, 0);
  const all = d.sb.nf430AllEvents(DEC27_2026);
  assert(all.some((e) => /Rockin' Eve/i.test(e.title)), "built-in calendar fallback");
});

test("Feed events merge with built-in calendar / ESPN without duplicates and land in the right tabs", () => {
  const espnWC = { t: "event", k: "sport", lg: "NHL", lgName: "NHL", ic: "x", id: "e4_wc", title: "NHL Winter Classic", start: Date.UTC(2026, 11, 31, 18, 0, 0), state: "pre", nets: ["ESPN"], sig: 70 };
  const { sb } = makeSandbox({ now: DEC27_2026, channels: MOCK_CHANNELS, catsById: MOCK_CATS, ev4Items: [espnWC] });
  // The Jan 1, 2027 feed pruned the finished Winter Classic; keep it as a test-only fixture for the merge check.
  const mergeFeed = Object.assign({}, FEED, { events: FEED.events.slice() });
  if (!mergeFeed.events.some((e) => e.id === "nhl-winter-classic-2027")) mergeFeed.events.push({"id": "nhl-winter-classic-2027", "title": "NHL Winter Classic: Colorado Avalanche at Utah Mammoth", "subtitle": "Outdoor game \u00b7 Rice-Eccles Stadium, Salt Lake City", "category": "sports", "badge": "\ud83c\udfd2 NHL", "start_iso": "2026-12-31T18:00:00-05:00", "end_iso": "2026-12-31T21:00:00-05:00", "channels": ["TNT", "SN"], "major": true});
  sb.nf430FeedUse(mergeFeed, "remote");
  const all = sb.nf430AllEvents(DEC27_2026);
  const wc = all.filter((e) => /winter classic/i.test(e.title));
  assert.strictEqual(wc.length, 1, "Winter Classic must appear once");
  assert(wc[0].nets.includes("ESPN") && wc[0].nets.includes("SN"), "networks merged");
  assert.strictEqual(all.filter((e) => /rockin' eve/i.test(e.title)).length, 1, "Rockin' Eve once");
  assert.strictEqual(all.filter((e) => /grammy/i.test(e.title)).length, 1, "Grammys once");
  assert(all.some((e) => /World Juniors Gold Medal/i.test(e.title)), "World Juniors gold from feed");
  assert(all.some((e) => /UFC 336/.test(e.title)), "UFC 336 from feed");
  assert(all.some((e) => /Royal Rumble/.test(e.title)), "Royal Rumble from feed");

  const sports = sb.nf430RowsForTab("sports", all, DEC27_2026).filter((r) => r.ev4).map((r) => r.ev4);
  assert(sports.some((e) => /Daytona 500/.test(e.title)), "motorsport in Sports & Combat");
  assert(sports.some((e) => /Australian Open/.test(e.title)), "tennis in Sports & Combat");
  assert(sports.some((e) => /Royal Rumble/.test(e.title)), "wrestling in Sports & Combat");
  const sp = sb.nf430RowsForTab("specials", all, DEC27_2026).filter((r) => r.ev4).map((r) => r.ev4);
  assert(sp.some((e) => /Vienna New Year/.test(e.title)), "music in Specials & Culture");
  assert(sp.some((e) => /Critics Choice/.test(e.title)), "awards in Specials & Culture");
  assert(sp.some((e) => /World Juniors/.test(e.title)), "World Juniors in Specials & Culture");
  const major = sb.nf430RowsForTab("major", all, DEC27_2026).filter((r) => r.ev4).map((r) => r.ev4);
  assert(major.some((e) => /Super Bowl LXI/.test(e.title)), "Super Bowl in Major");
  assert.strictEqual(sb.NF430_TABS.find((t) => t.id === "specials").short, "Specials");
  const rrPill = all.find((e) => /Royal Rumble/.test(e.title));
  assert.strictEqual(sb.nf430TimePill(rrPill, DEC27_2026).top, "4:00 PM", "Royal Rumble 6 PM ET = 4 PM PT");
  const tba = all.find((e) => /BAFTA Film Awards/.test(e.title));
  assert.strictEqual(sb.nf430TimePill(tba, DEC27_2026).sub, "Time TBA");
});

Promise.all(pending).then(() => { console.log("\nALL " + passed + " NICKFLIX 4.30.0 LIVE & UPCOMING TESTS PASSED"); }, (e) => { console.error("FAIL", e); process.exit(1); });
