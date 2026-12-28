"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const assert = require("assert");

const REPO = path.resolve(__dirname, "..");
const SRC = fs.readFileSync(path.join(REPO, "app/js/nf430_live.js"), "utf8");
const FEED = JSON.parse(fs.readFileSync(path.join(REPO, "data/major_events.json"), "utf8"));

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
