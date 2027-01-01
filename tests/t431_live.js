"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const assert = require("assert");

const REPO = path.resolve(__dirname, "..");
const SRC = fs.readFileSync(path.join(REPO, "app/js/nf430_live.js"), "utf8");
const FEED = JSON.parse(fs.readFileSync(path.join(REPO, "data/major_events.json"), "utf8"));
// The Jan 1, 2027 feed pruned the finished Dec 28 World Juniors games; add them back as test-only fixtures.
[
  {
    "id": "wjc-2027-svk-usa",
    "title": "World Juniors: Slovakia vs United States",
    "subtitle": "2027 IIHF World Junior Championship \u00b7 Red Deer",
    "category": "olympics",
    "badge": "\ud83c\udfd2 World Juniors",
    "start_iso": "2026-12-28T15:30:00-05:00",
    "end_iso": "2026-12-28T18:00:00-05:00",
    "channels": [
      "TSN",
      "RDS",
      "NHL NETWORK"
    ],
    "major": false
  },
  {
    "id": "wjc-2027-can-lat",
    "title": "World Juniors: Canada vs Latvia",
    "subtitle": "2027 IIHF World Junior Championship \u00b7 Rogers Place, Edmonton",
    "category": "olympics",
    "badge": "\ud83c\udfd2 World Juniors",
    "start_iso": "2026-12-28T18:00:00-05:00",
    "end_iso": "2026-12-28T20:30:00-05:00",
    "channels": [
      "TSN",
      "RDS",
      "NHL NETWORK"
    ],
    "major": true
  }
].forEach((e) => { if (!FEED.events.some((x) => x.id === e.id)) FEED.events.push(e); });

function fakeEl(tag, cls, txt) {
  return {
    tag, className: cls || "", textContent: txt || "", children: [],
    classList: { add() {}, remove() {}, contains() { return false; } },
    appendChild(c) { this.children.push(c); return c; },
    getElementsByClassName() { return []; }
  };
}

const channels = [
  { id: 1, c: 1, n: "FIFA World Cup 2026 Canada Opening Ceremony", up: "FIFA WORLD CUP 2026 CANADA OPENING CEREMONY" },
  { id: 2, c: 2, n: "CA (TSN+ 050) | 2027 United Cup Tennis: Day #3 (Perth _ ft. Canada) (2027-01-02 20:50:00)", up: "CA (TSN+ 050) | 2027 UNITED CUP TENNIS: DAY #3 (PERTH _ FT. CANADA) (2027-01-02 20:50:00)" },
  { id: 3, c: 3, n: "A&E CANADA HD", up: "A&E CANADA HD" },
  { id: 4, c: 3, n: "BBC CANADA HD", up: "BBC CANADA HD" },
  { id: 5, c: 3, n: "WILLOW CRICKET CANADA HD", up: "WILLOW CRICKET CANADA HD" },
  { id: 6, c: 4, n: "WORLD FISHING NETWORK HD", up: "WORLD FISHING NETWORK HD" },
  { id: 7, c: 5, n: "TSN 1 HD", up: "TSN 1 HD" },
  { id: 8, c: 5, n: "TSN 2 HD", up: "TSN 2 HD" },
  { id: 9, c: 5, n: "TSN 3 HD", up: "TSN 3 HD" },
  { id: 10, c: 5, n: "TSN 4 HD", up: "TSN 4 HD" },
  { id: 11, c: 5, n: "TSN 5 HD", up: "TSN 5 HD" },
  { id: 12, c: 5, n: "RDS HD", up: "RDS HD" },
  { id: 13, c: 5, n: "NHL NETWORK HD", up: "NHL NETWORK HD" },
  { id: 14, c: 2, n: "CA (TSN+ 012) | World Juniors: Canada vs Latvia", up: "CA (TSN+ 012) | WORLD JUNIORS: CANADA VS LATVIA" },
  { id: 15, c: 2, n: "CA (TSN+ 013) | World Juniors: Slovakia vs United States", up: "CA (TSN+ 013) | WORLD JUNIORS: SLOVAKIA VS UNITED STATES" },
  { id: 16, c: 6, n: "US| CNN HD", up: "US| CNN HD" },
  { id: 17, c: 6, n: "US| ABC East FHD", up: "US| ABC EAST FHD" }
];
const cats = {
  1: { title: "Wc 2026 Replay", code: "UK", ltype: "Sports" },
  2: { title: "TSN+ Event", code: "CA", ltype: "Sports" },
  3: { title: "English Ch", code: "CA", ltype: "Entertainment & general" },
  4: { title: "Documentary", code: "US", ltype: "Documentary" },
  5: { title: "Sports", code: "CA", ltype: "Sports" },
  6: { title: "Networks", code: "US", ltype: "Entertainment & general" }
};

const sb = {
  console, Date, Math, Object, Array, String, Number, RegExp, Promise, Set,
  EV4: { items: [], run: false, t: Date.now() },
  CH: { all: channels },
  P: {}, V: { zone: "lg" }, OV: { top: () => null },
  LG: { groups: [], gi: 0, gid: "up420", col: "c", rows: [], ci: 0, top: 0 },
  PK: { item: null },
  ce: fakeEl,
  tzLabel: () => "Creston / Arizona — UTC-7 all year",
  dayKey: (ms) => { const d = new Date(ms - 7 * 3600000); return d.getUTCFullYear() * 400 + d.getUTCMonth() * 32 + d.getUTCDate(); },
  fmtDay: (ms) => "Day",
  fmtClock: (ms) => { const d = new Date(ms - 7 * 3600000); const h = d.getUTCHours(), m = d.getUTCMinutes(); return ((h % 12) || 12) + ":" + (m < 10 ? "0" : "") + m + (h < 12 ? " AM" : " PM"); },
  fmtWhen: (ms) => "Today",
  countdown: () => "in 3h",
  ev4Live: (e, now) => { now = now || Date.now(); return e.state === "in" || (e.state !== "post" && e.start <= now && now - e.start < (e.dur || 3 * 3600000)); },
  chanOK: () => true,
  chanCat: (ch) => cats[ch.c] || null,
  qualityBonus: (ch) => (/HD/.test(ch.up) ? 1 : 0),
  netRe: (n) => new RegExp("\\b" + String(n).replace(/[.*+?^$()|[\]\\]/g, "\\$&") + "\\b", "i"),
  matchChannels: () => channels.map((ch) => ({ ch, s: 5, why: ["canada", "world"] })),
  gameQuery: (e) => e.q || { words: [], nets: e.nets || [], min: 4 },
  ev4Match: () => [],
  ev4Go: () => {},
  ev4Load: () => Promise.resolve([]),
  ev4Redraw: () => {},
  ensureIndex: () => Promise.resolve(),
  playItem: () => {},
  openPicker: () => {},
  lgQ: () => fakeEl("div"),
  lgShown: () => true,
  lgWindow: (n) => 0,
  lgNextFocus: () => -1,
  lgFirstChan: () => 0,
  lgFocusRow: () => null,
  lgBuildGroups: () => {},
  lgLoadGroup: () => Promise.resolve([]),
  lgRowEl: () => fakeEl("div"),
  lgDrawChans: () => {},
  lgDrawGroups: () => {},
  lgPreview: () => {},
  lgHint: () => {},
  lgToNav: () => {},
  lgSelectGroup: () => {},
  setTimeout: () => 0,
  setInterval: () => 0,
  localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
  lsGet: (k, d) => d,
  lsSet: () => true,
  getJSON: () => Promise.reject(new Error("offline")),
  tzOff: () => -420
};
sb.sb = sb;
vm.createContext(sb);
vm.runInContext(SRC, sb, { filename: "nf430_live.js" });
sb.nf430FeedUse(FEED, "remote");

const names = (list) => list.map((m) => m.ch.n);
function assertRejected(list, bad) {
  const got = names(list).join("\n");
  bad.forEach((b) => assert(!names(list).some((n) => n.indexOf(b) >= 0), "should reject " + b + " but got:\n" + got));
}

const all = sb.nf430AllEvents(Date.UTC(2026, 11, 28, 19, 0, 0));
const canLat = all.find((e) => /World Juniors: Canada vs Latvia/.test(e.title));
const svkUsa = all.find((e) => /World Juniors: Slovakia vs United States/.test(e.title));
assert(canLat && svkUsa, "World Juniors fixtures exist");

const m1 = sb.ev4Match(canLat);
const n1 = names(m1);
console.log("Canada vs Latvia:", n1.join(" | "));
["TSN 1", "TSN 2", "TSN 3", "TSN 4", "TSN 5", "RDS", "NHL NETWORK"].forEach((need) => {
  assert(n1.some((n) => n.indexOf(need) >= 0), "expected broadcaster " + need + " in " + n1.join(" | "));
});
assert(n1.some((n) => /Canada vs Latvia/.test(n)), "matching TSN+ World Juniors feed should remain");
assertRejected(m1, ["FIFA World Cup", "United Cup Tennis", "A&E CANADA", "BBC CANADA", "WILLOW CRICKET", "WORLD FISHING", "Slovakia vs United States"]);
assert(n1[0].indexOf("FIFA") < 0, "FIFA must not be best match");

const m2 = sb.ev4Match(svkUsa);
const n2 = names(m2);
console.log("Slovakia vs United States:", n2.join(" | "));
["TSN 1", "RDS", "NHL NETWORK"].forEach((need) => {
  assert(n2.some((n) => n.indexOf(need) >= 0), "expected " + need);
});
assert(n2.some((n) => /Slovakia vs United States/.test(n)), "matching Slovakia feed should remain");
assertRejected(m2, ["FIFA World Cup", "United Cup Tennis", "A&E CANADA", "BBC CANADA", "WILLOW CRICKET", "WORLD FISHING", "Canada vs Latvia"]);

sb.PK.item = canLat;
const picked = sb.matchChannels(canLat.q);
assertRejected(picked, ["FIFA World Cup", "United Cup Tennis", "A&E CANADA", "BBC CANADA", "WILLOW CRICKET", "WORLD FISHING"]);
assert(names(picked).some((n) => /TSN 1/.test(n)), "picker uses broadcaster matcher");
sb.PK.item = null;

const now = Date.UTC(2026, 11, 28, 19, 0, 0);
const impCan = sb.nf430Importance(canLat);
const impSvk = sb.nf430Importance(svkUsa);
assert(impCan >= 90 && impCan <= 100, "Canada World Juniors is tier 1, got " + impCan);
assert(impSvk >= 70 && impSvk <= 89, "non-Canada World Juniors is tier 2, got " + impSvk);
const superBowl = { title: "Super Bowl LXI", sig: 90, start: now + 86400000, state: "pre" };
const ufc = { title: "UFC 337: Strickland vs Imavov", sig: 86, start: now + 86400000, state: "pre" };
const minor = { title: "Duke Blue Devils at Arizona Wildcats", lg: "NCAAB", sig: 55, start: now + 3600000, state: "pre" };
const regular = { title: "Detroit Red Wings at Buffalo Sabres", lg: "NHL", sig: 62, start: now + 7200000, state: "pre" };
assert(sb.nf430Importance(superBowl) >= 90, "Super Bowl tier 1");
assert(sb.nf430Importance(ufc) >= 90, "UFC numbered PPV tier 1");
assert(sb.nf430Importance(minor) < 70, "college game below marquee");
assert(sb.nf430Importance(regular) >= 45 && sb.nf430Importance(regular) < 70, "regular NHL is tier 3");

const top = sb.nf430RowsForTab("major", all.concat([minor, regular]), now).filter((r) => r.ev4).map((r) => r.ev4);
const idx = (re) => top.findIndex((e) => re.test(e.title));
assert(idx(/Canada vs Latvia/) >= 0, "Canada World Juniors in Top Events");
assert(idx(/Canada vs Latvia/) < idx(/Slovakia vs United States/) || idx(/Slovakia vs United States/) < 0, "Canada game ranks above non-Canada World Juniors");
if (idx(/Super Bowl/) >= 0 && idx(/Red Wings/) >= 0) assert(idx(/Super Bowl/) < idx(/Red Wings/), "Super Bowl above regular season");

const tonightBucket = [
  { title: "Detroit Red Wings at Buffalo Sabres", lg: "NHL", sig: 62, start: now + 2 * 3600000, state: "pre" },
  { title: "World Juniors: Canada vs Latvia", head: "IIHF", badge430: "World Juniors", sig: 90, major430: true, start: now + 4 * 3600000, state: "pre", nets: ["TSN"] },
  { title: "Duke Blue Devils at Arizona Wildcats", sig: 50, start: now + 1 * 3600000, state: "pre" }
];
const upRows = sb.nf430RowsForTab("upcoming", tonightBucket, now).filter((r) => r.ev4).map((r) => r.ev4.title);
assert.strictEqual(upRows[0], "World Juniors: Canada vs Latvia", "biggest event leads TONIGHT, got " + upRows.join(" | "));

console.log("importance", { impCan, impSvk, sb: sb.nf430Importance(superBowl), ufc: sb.nf430Importance(ufc), minor: sb.nf430Importance(minor), regular: sb.nf430Importance(regular) });
console.log("ALL LIVE MATCHER AND IMPORTANCE TESTS PASSED");

/* ---------- 4.31.1 Feed reliability, dead-channel cache invalidation & auto-failover ---------- */
{
  const extraCh = [
    { id: 101, c: 5, n: "CA: TSN 1 RAW 4K HEVC", up: "CA: TSN 1 RAW 4K HEVC" },
    { id: 102, c: 5, n: "CA: TSN 1 HD", up: "CA: TSN 1 HD", e: 1 },
    { id: 103, c: 5, n: "CA: TSN 1 VIP BACKUP SD", up: "CA: TSN 1 VIP BACKUP SD" },
    { id: 104, c: 1, n: "UK: TSN 1 HD", up: "UK: TSN 1 HD" },
    { id: 105, c: 5, n: "CA: TSN 2 NO EVENT OFFLINE", up: "CA: TSN 2 NO EVENT OFFLINE" },
    { id: 106, c: 5, n: "CA: TSN 2 FHD", up: "CA: TSN 2 FHD", e: 1 }
  ];
  const deadMap = {};
  const playedLog = [];
  const toastLog = [];
  const sb2 = Object.assign({}, sb, {
    NF422: { dead: deadMap, deadN: 0, deadT: 1000 },
    CH: { all: extraCh },
    P: { open: false, vod: false, dead: false, game: null, list: null, idx: 0, item: null },
    playItem: (it, list, i) => {
      playedLog.push({ id: it.id, t: it.t, i, len: list.length });
      sb2.P.open = true; sb2.P.vod = false; sb2.P.dead = false;
      sb2.P.item = it; sb2.P.list = list; sb2.P.idx = i;
    },
    toastSafe: (m) => toastLog.push(m),
    osd: () => {},
    pbTrouble: () => { sb2.P.dead = true; }
  });
  vm.createContext(sb2);
  vm.runInContext(SRC, sb2, { filename: "nf430_live.js" });

  const ev = { id: "wj_test", title: "World Juniors: Canada vs Latvia", nets: ["TSN"], start: Date.now() + 3600000, state: "pre" };
  const ranked = sb2.ev4Match(ev);
  const rNames = ranked.map((x) => x.ch.n);
  console.log("Reliability ranking:", rNames.join(" | "));
  assert.strictEqual(ranked[0].ch.id, 106, "Clean CA TSN 2 FHD must rank #1 over HD/RAW/4K/VIP/UK, got " + rNames[0]);
  assert.strictEqual(ranked[1].ch.id, 102, "Clean CA TSN 1 HD must rank #2 over RAW/4K/VIP/UK, got " + rNames[1]);
  assert(!rNames.some((n) => /OFFLINE|NO EVENT/.test(n)), "Offline placeholder channels must be excluded");
  assert(rNames.indexOf("CA: TSN 1 HD") < rNames.indexOf("CA: TSN 1 RAW 4K HEVC"), "Clean HD beats RAW 4K HEVC");
  assert(rNames.indexOf("CA: TSN 2 FHD") < rNames.indexOf("CA: TSN 1 VIP BACKUP SD"), "Clean FHD beats VIP BACKUP SD");
  assert(ranked.every((x) => x.ch.t === "live"), "Every matched channel normalized to t='live'");

  // Live dead-channel cache invalidation when NF422.dead updates asynchronously
  deadMap[106] = 1;
  sb2.NF422.deadN = 1;
  sb2.NF422.deadT = 2000;
  const afterDead = sb2.ev4Match(ev);
  assert(!afterDead.some((x) => x.ch.id === 106), "Dead channel must be evicted immediately when NF422.deadT updates");
  assert.strictEqual(afterDead[0].ch.id, 102, "Next clean CA HD feed (TSN 1 HD) becomes #1");

  // Auto-failover on live event playback failure
  const items = afterDead.map((x) => x.ch);
  sb2.P.game = ev;
  sb2.playItem(items[0], items, 0);
  sb2.pbTrouble("error", "PLAYER_ERROR");
  assert.strictEqual(playedLog.length, 2, "Auto-failover should immediately switch to next feed");
  assert.notStrictEqual(playedLog[1].id, items[0].id, "Switched to a different feed");
  assert(toastLog.some((t) => /switching to/i.test(t)), "Toast notifies user of automatic feed switch");
  console.log("RELIABILITY, DEAD-CHANNEL CACHE & AUTO-FAILOVER TESTS PASSED");
}

/* ---------- 4.31.1 EPG-based feed vetting (No Program / Off Air / empty PPV slots removed) ---------- */
{
  const now = Date.now();
  const chans = [
    { id: 201, c: 5, n: "CA: TSN 1 HD", up: "CA: TSN 1 HD", e: 1 },
    { id: 202, c: 5, n: "CA: TSN 2 HD", up: "CA: TSN 2 HD", e: 1 },
    { id: 203, c: 5, n: "CA: TSN 3 HD", up: "CA: TSN 3 HD", e: 1 },
    { id: 204, c: 5, n: "CA: TSN 4 HD", up: "CA: TSN 4 HD", e: 1 },
    { id: 205, c: 5, n: "CA: TSN 5 HD", up: "CA: TSN 5 HD", e: 1 },
    { id: 206, c: 2, n: "CA (TSN+ 050)", up: "CA (TSN+ 050)", e: 1 },
    { id: 207, c: 2, n: "CA (TSN+ 051)", up: "CA (TSN+ 051)", e: 1 },
    { id: 208, c: 2, n: "CA (TSN+ 052) | World Juniors: Canada vs Latvia", up: "CA (TSN+ 052) | WORLD JUNIORS: CANADA VS LATVIA", e: 1 },
    { id: 209, c: 5, n: "CA: RDS HD", up: "CA: RDS HD", e: 1 },
    { id: 210, c: 5, n: "CA: TSN 1 NO PROGRAM", up: "CA: TSN 1 NO PROGRAM", e: 1 }
  ];
  const sb3 = Object.assign({}, sb, { CH: { all: chans }, EV4: { items: [], run: false, t: now, epg: {} } });
  vm.createContext(sb3);
  vm.runInContext(SRC, sb3, { filename: "nf430_live.js" });
  const slot = (title) => [{ t: title, s: now - 1800000, e: now + 1800000 }];
  sb3.nf430EpgStore(201, slot("No Program"));
  sb3.nf430EpgStore(202, slot("No Information"));
  sb3.nf430EpgStore(203, slot("Off Air"));
  sb3.nf430EpgStore(204, slot("World Juniors: Canada vs Latvia"));
  sb3.nf430EpgStore(205, slot("SportsCentre"));
  sb3.nf430EpgStore(206, slot("No Event"));
  sb3.nf430EpgStore(207, slot("World Juniors: Canada vs Latvia"));
  sb3.nf430EpgStore(208, [{ t: "No Program", s: now - 600000, e: now + 600000 }]);
  sb3.nf430EpgStore(209, slot(""));

  const ev = { id: "wj_live", title: "World Juniors: Canada vs Latvia", nets: ["TSN", "RDS"], start: now - 3600000, state: "in", dur: 3 * 3600000 };
  const m = sb3.ev4Match(ev);
  const got = m.map((x) => x.ch.n);
  console.log("Vetted live World Juniors feeds:", m.map((x) => x.ch.n + " (" + x.s.toFixed(1) + ")").join(" | "));
  [201, 202, 203, 210].forEach((id) => assert(!m.some((x) => x.ch.id === id), "EPG/name 'No Program'-type feed " + id + " must be removed: " + got.join(" | ")));
  assert(!m.some((x) => x.ch.id === 206), "Empty TSN+ slot (EPG 'No Event') must be removed");
  assert(m.some((x) => x.ch.id === 207), "TSN+ slot whose EPG shows the live game must be kept");
  assert(!m.some((x) => x.ch.id === 208), "Slot whose guide says No Program is removed even if its name mentions the game");
  assert.strictEqual(m[0].ch.id, 204, "Linear channel whose live EPG matches the event ranks #1, got " + got[0]);
  assert(m[0].epgOk, "Confirmed feed carries epgOk for the picker badge");

  // Only empty feeds exist -> nothing offered (no last-resort fallback)
  const sb4 = Object.assign({}, sb, { CH: { all: [chans[0], chans[1], chans[5], chans[9]] }, EV4: { items: [], run: false, t: now, epg: {} } });
  vm.createContext(sb4);
  vm.runInContext(SRC, sb4, { filename: "nf430_live.js" });
  sb4.nf430EpgStore(201, slot("No Program"));
  sb4.nf430EpgStore(202, slot("Currently Offline"));
  sb4.nf430EpgStore(206, slot(""));
  const only = sb4.ev4Match(ev);
  assert.strictEqual(only.length, 0, "When every candidate is vetted empty, no feed is offered, got " + only.map((x) => x.ch.n).join(" | "));

  // Direct event channels (e.chs) are vetted too
  const evD = Object.assign({}, ev, { id: "wj_direct", chs: [chans[0], chans[4]] });
  const md = sb3.ev4Match(evD).map((x) => x.ch.id);
  assert(!md.includes(201), "Direct event channel with EPG 'No Program' removed");

  // Picker shows the current program snippet
  assert.strictEqual(sb3.nf430EpgRealTitle(chans[3]), "World Juniors: Canada vs Latvia");
  assert.strictEqual(sb3.nf430EpgRealTitle(chans[0]), "", "No snippet for 'No Program'");
  console.log("EPG FEED VETTING TESTS PASSED");
}

/* ---------- Super Bowl listed ABC, ESPN, CTV(, TSN) prefers ABC/ESPN/CTV over TSN ---------- */
{
  const chans = [
    { id: 301, c: 5, n: "TSN 1 HD", up: "TSN 1 HD", e: 1 },
    { id: 302, c: 5, n: "TSN 2 HD", up: "TSN 2 HD", e: 1 },
    { id: 303, c: 6, n: "US| ABC East FHD", up: "US| ABC EAST FHD", e: 1 },
    { id: 304, c: 6, n: "US| ESPN HD", up: "US| ESPN HD", e: 1 },
    { id: 305, c: 5, n: "CTV HD", up: "CTV HD", e: 1 }
  ];
  const catsSB = { 5: { title: "CA Sports", code: "CA" }, 6: { title: "US Networks", code: "US" } };
  const sb5 = Object.assign({}, sb, { CH: { all: chans }, chanCat: (ch) => catsSB[ch.c] || cats[ch.c] || null });
  vm.createContext(sb5);
  vm.runInContext(SRC, sb5, { filename: "nf430_live.js" });
  sb5.nf430FeedUse(FEED, "remote");
  const sbe = sb5.nf430AllEvents(Date.UTC(2026, 11, 28, 19, 0, 0)).find((e) => /Super Bowl LXI/.test(e.title));
  const r = sb5.ev4Match(sbe).map((x) => x.ch.n);
  console.log("Super Bowl feeds:", r.join(" | "));
  assert.strictEqual(r[0], "US| ABC East FHD", "Super Bowl primary feed is ABC, got " + r[0]);
  assert(r.indexOf("US| ESPN HD") < r.indexOf("TSN 1 HD") && r.indexOf("CTV HD") < r.indexOf("TSN 1 HD"), "ESPN and CTV rank above TSN");

  const sb6 = Object.assign({}, sb5, { CH: { all: chans.filter((c) => /TSN/.test(c.n)) } });
  vm.createContext(sb6);
  vm.runInContext(SRC, sb6, { filename: "nf430_live.js" });
  const noTsn = { id: "sb2", title: "Super Bowl LXI", lg: "NFL", nets: ["ABC", "ESPN", "CTV"], start: Date.now() + 86400000, state: "pre" };
  assert(sb6.ev4Match(noTsn).some((x) => /TSN/.test(x.ch.n)), "Falls back to TSN when no listed broadcaster exists");
  const sb7 = Object.assign({}, sb5, { CH: { all: chans } });
  vm.createContext(sb7);
  vm.runInContext(SRC, sb7, { filename: "nf430_live.js" });
  const r7 = sb7.ev4Match(Object.assign({}, noTsn, { id: "sb3" })).map((x) => x.ch.n);
  assert(!r7.some((x) => /TSN/.test(x)), "TSN not offered when unlisted and ABC/ESPN/CTV exist: " + r7.join(" | "));
  console.log("SUPER BOWL BROADCASTER ORDER TESTS PASSED");
}

/* ---------- 4.33 "NO EVENT" overflow / PPV / numbered slots are never offered unless they name the event ---------- */
{
  const now = Date.now();
  const mk = (id, n, c) => ({ id, c: c || 5, n, up: n.toUpperCase(), e: 1 });
  const base = [
    mk(401, "CA: TSN 1 HD"), mk(402, "CA: TSN 2 HD"), mk(403, "CA: RDS HD"), mk(404, "SPORTSNET ONE HD"), mk(405, "NHL NETWORK HD")
  ];
  const slots = [
    mk(410, "CA TSN+ 30", 2), mk(411, ":Sportsnet+ 15", 2), mk(412, "NHL PPV 02", 2), mk(413, "LIVE EVENT 04", 2),
    mk(414, "ESPN+ 12", 2), mk(415, ":NBA 09", 2), mk(416, ":Paramount+ 12", 2), mk(417, "DAZN 04", 2),
    mk(418, "CA SN+ 26", 2), mk(419, "CA (SN+ 031) | (2098-12-31 08:00:06)", 2), mk(420, "PPV EVENT 34:", 2),
    mk(421, "UFC PPV 03", 2), mk(422, "NBA LEAGUE PASS 08", 2)
  ];
  const named = mk(430, "CA (TSN+ 012) | World Juniors: Canada vs Latvia", 2);
  const namedEpg = mk(431, "CA (TSN+ 051)", 2);
  const otherGame = mk(432, "CA (SN+ 012) | Philadelphia @ Vancouver", 2);
  const catsX = { 2: { title: "TSN+ Event", code: "CA", ltype: "PPV & Events" }, 5: { title: "Sports", code: "CA", ltype: "Sports" } };
  const chans = base.concat(slots, [named, namedEpg, otherGame]);
  const sbx = Object.assign({}, sb, { CH: { all: chans }, chanCat: (ch) => catsX[ch.c] || null, EV4: { items: [], run: false, t: now, epg: {} } });
  vm.createContext(sbx);
  vm.runInContext(SRC, sbx, { filename: "nf430_live.js" });
  const slot = (title) => [{ t: title, s: now - 1800000, e: now + 1800000 }];
  // blank / generic guides on the bare slots
  sbx.nf430EpgStore(410, slot(""));
  sbx.nf430EpgStore(411, slot("Sportsnet Central"));
  sbx.nf430EpgStore(412, []);
  sbx.nf430EpgStore(431, slot("World Juniors: Canada vs Latvia"));

  const live = { id: "wj_live433", title: "World Juniors: Canada vs Latvia", nets: ["TSN", "RDS"], start: now - 1800000, state: "in", dur: 3 * 3600000 };
  const up = { id: "wj_up433", title: "World Juniors: Canada vs Latvia", nets: ["TSN", "RDS"], start: now + 3 * 3600000, state: "pre" };
  for (const [label, ev] of [["live", live], ["upcoming", up]]) {
    const m = sbx.ev4Match(ev);
    const ids = m.map((x) => x.ch.id);
    slots.forEach((s) => assert(!ids.includes(s.id), label + ": bare slot '" + s.n + "' must be excluded, got " + m.map((x) => x.ch.n).join(" | ")));
    assert(!ids.includes(432), label + ": slot naming a different game excluded");
    assert(ids.includes(401) && ids.includes(403), label + ": linear TSN / RDS kept: " + m.map((x) => x.ch.n).join(" | "));
    if (label === "live") {
      assert(ids.includes(430), "live: slot whose name says 'Canada vs Latvia' kept");
      assert(ids.includes(431), "live: slot whose current guide says 'Canada vs Latvia' kept");
    }
    console.log("4.33 " + label + " World Juniors feeds:", m.map((x) => x.ch.n).join(" | "));
  }
  // Direct event channels (e.chs), e.g. the UFC hub / provider feeds, are vetted too
  const direct = Object.assign({}, live, { id: "wj_direct433", chs: [slots[0], slots[3], named] });
  const dids = sbx.ev4Match(direct).map((x) => x.ch.id);
  assert(!dids.includes(410) && !dids.includes(413), "direct bare slots excluded");
  assert(dids.includes(430), "direct slot naming the game kept");
  // Detector sanity
  ["CA TSN+ 30", ":Sportsnet+ 15", "NHL PPV 02", "LIVE EVENT 04", "ESPN+ 12", ":NBA 09"].forEach((n) => assert(sbx.nf430IsOverflowSlot(mk(1, n, 2)), "overflow slot detected: " + n));
  ["CA: TSN 1 HD", "TSN 5", "RDS HD", "SPORTSNET ONE HD", "SPORTSNET 360 HD", "NHL NETWORK HD", "CA: TSN 1 VIP BACKUP SD"].forEach((n) => assert(!sbx.nf430IsOverflowSlot(mk(1, n, 5)), "linear channel not a slot: " + n));
  console.log("NO EVENT SLOT EXCLUSION TESTS PASSED");
}

/* ---------- 4.33 pre-indexed matching benchmark: 8,500 channels x 70 events ---------- */
{
  const dumpPath = process.env.NF_LIVEDUMP || "/workspace/livedump.json";
  let chans = null, catsB = {};
  if (fs.existsSync(dumpPath)) {
    const d = JSON.parse(fs.readFileSync(dumpPath, "utf8"));
    d.cs.forEach((c) => { catsB[c.id] = { title: c.t, code: c.code, ltype: c.lt }; });
    chans = d.ch.filter((c) => !c.ad && ["CA", "US", "UK", "EN"].includes((catsB[c.c] || {}).code)).slice(0, 8500)
      .map((c) => ({ id: c.id, n: c.n, c: c.c, up: String(c.n).toUpperCase() }));
  }
  if (!chans || chans.length < 8500) {
    // synthetic 8,500-channel catalogue
    chans = []; catsB = { 1: { title: "Sports", code: "CA", ltype: "Sports" }, 2: { title: "TSN+ Event", code: "CA", ltype: "PPV & Events" }, 3: { title: "Entertainment", code: "US", ltype: "Entertainment & general" } };
    const lin = ["CA: TSN 1 HD", "CA: TSN 2 HD", "CA: RDS HD", "SPORTSNET ONE HD", "US| ABC East FHD", "US| ESPN HD", "CTV HD", "NHL NETWORK HD"];
    for (let i = 0; i < 8500; i++) {
      const n = i % 5 === 0 ? "CA (TSN+ " + String(i % 100).padStart(3, "0") + ")" : i % 5 === 1 ? ":Sportsnet+ " + String(i % 50).padStart(2, "0")
        : i % 5 === 2 ? lin[i % lin.length] : "US| CHANNEL " + i + " HD";
      chans.push({ id: 10000 + i, c: i % 5 < 2 ? 2 : i % 5 === 2 ? 1 : 3, n, up: n.toUpperCase() });
    }
  }
  assert.strictEqual(chans.length, 8500, "benchmark uses 8,500 channels");
  const sbb = Object.assign({}, sb, { CH: { all: chans }, chanCat: (ch) => catsB[ch.c] || null });
  vm.createContext(sbb);
  vm.runInContext(SRC, sbb, { filename: "nf430_live.js" });
  const now = Date.now();
  const titles = [["World Juniors: Canada vs Latvia", ["TSN", "RDS"]], ["NHL: Vancouver Canucks at Edmonton Oilers", ["Sportsnet"]], ["Super Bowl LXI", ["ABC", "ESPN", "CTV", "TSN"]], ["NHL: Toronto Maple Leafs at Montreal Canadiens", ["TSN"]], ["UFC 325: Volkanovski vs Lopes", ["ESPN"]], ["NFL: Buffalo Bills at Kansas City Chiefs", ["CBS"]], ["NBA: Los Angeles Lakers at Toronto Raptors", ["TSN"]]];
  const events = () => { const a = []; for (let i = 0; i < 70; i++) { const t = titles[i % titles.length]; a.push({ id: "b" + i, title: t[0], nets: t[1], start: now + (i % 3 ? 3600000 : -1800000), state: i % 3 ? "pre" : "in" }); } return a; };
  const evs = events();
  let t0 = process.hrtime.bigint();
  let total = 0;
  evs.forEach((e) => { total += sbb.ev4Match(e).length; });
  const cold = Number(process.hrtime.bigint() - t0) / 1e6;
  let warm = Infinity;
  for (let r = 0; r < 3; r++) {
    const fresh = events().map((e, i) => Object.assign({}, e, { id: "w" + r + "_" + i }));
    t0 = process.hrtime.bigint();
    fresh.forEach((e) => { sbb.ev4Match(e); });
    warm = Math.min(warm, Number(process.hrtime.bigint() - t0) / 1e6);
  }
  const pool = sbb.nf430GetPool();
  console.log("Benchmark 8,500 channels x 70 events: cold (incl. one-time index build) " + cold.toFixed(1) + " ms, warm index " + warm.toFixed(1) + " ms; pool linear " + pool.linear.length + ", slots " + pool.slots.length + ", matches " + total);
  assert(warm < 50, "pre-indexed matching of 70 events must be < 50 ms, got " + warm.toFixed(1));
  console.log("PRE-INDEXED MATCHING BENCHMARK PASSED");
}
