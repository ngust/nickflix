// NickFlix 4.30.0 unit test: Downloads UI filters, show grouping, resume progress, D-pad navigation.
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const assert = require("assert");
const REPO = path.resolve(__dirname, "..");
const SRC = fs.readFileSync(path.join(REPO, "app/js/nf430_dl.js"), "utf8");

function fakeEl(tag, cls, txt) {
  const el = {
    tag, className: cls || "", _text: txt || "", children: [], style: {}, offsetTop: 0, offsetHeight: 120, clientHeight: 600, parentNode: null,
    classList: { _s: new Set(), add(c) { this._s.add(c); }, remove(c) { this._s.delete(c); }, contains(c) { return this._s.has(c); }, toggle(c, v) { v ? this._s.add(c) : this._s.delete(c); } },
    appendChild(c) { c.parentNode = el; el.children.push(c); return c; },
    getElementsByClassName() { return []; }
  };
  Object.defineProperty(el, "textContent", { get() { return el._text; }, set(v) { el._text = v; if (v === "") el.children = []; } });
  return el;
}

const items = [
  { key: "m1", kind: "movie", sid: 11, title: "Heat", state: "ready", poster: "" },
  { key: "e1", kind: "episode", sid: 501, item_id: 77, season: 1, episode: 2, title: "Dexter", subtitle: "Crocodile", state: "ready" },
  { key: "e2", kind: "episode", sid: 502, item_id: 77, season: 1, episode: 1, title: "Dexter", subtitle: "Dexter", state: "ready" },
  { key: "e3", kind: "episode", sid: 503, item_id: 77, season: 1, episode: 3, title: "Dexter", subtitle: "Popping Cherry", state: "downloading", pct: 40 },
  { key: "e4", kind: "episode", sid: 601, item_id: 88, season: 2, episode: 1, title: "Severance", state: "queued" },
  { key: "m2", kind: "movie", sid: 12, title: "Ronin", state: "failed", error: "timeout" },
  { key: "m3", kind: "movie", sid: 13, title: "Drive", state: "waiting" }
];
const pos = {
  "movies:11": { t: 30 * 60000, d: 120 * 60000 },
  "series:77": { t: 10 * 60000, d: 50 * 60000, ep: { s: 1, e: 1, id: 502 } }
};
const root = fakeEl("section");
const retried = [], cancelled = [], opened = [];
const sb = {
  console, Date, Math, Object, Array, String, Number, JSON,
  DL428: { items, selRow: 0, selBtn: 0, cards: [], storage: { used_mb: 1000, free_mb: 5000, cap_mb: 10000 } },
  V: { zone: "downloads", view: "downloads", navIdx: 0 },
  T: { series: { items: [{ t: "series", id: 77, n: "Dexter" }] } },
  TAB_VIEWS: ["downloads"],
  document: { createElement: (t) => fakeEl(t) },
  ce: (tag, cls, txt) => fakeEl(tag, cls, txt),
  $: (id) => (id === "downloads" ? root : fakeEl("div")),
  placeholder: (n) => fakeEl("div", "ph", n),
  setF: () => {}, applyFocus: () => {}, toast: () => {},
  dlProxyUrl: () => "http://proxy",
  dlFmtGB: (m) => (m / 1024).toFixed(1) + " GB",
  dlStatusText: (it) => it.state,
  dlDetailText: (it) => it.state,
  dlPlayItem: () => {},
  dlQueueItem: (p) => retried.push(p.sid),
  dlCancelItem: (k) => cancelled.push(k),
  dlRenderPage: () => {},
  dlFocus: () => {},
  dlKey: () => {},
  getPos: (it) => pos[it.t + ":" + it.id] || null,
  showDownloads: () => {}, hideDownloads: () => {},
  openDetails: (sh) => opened.push(sh.id),
  enterContent: () => {}
};
vm.createContext(sb);
vm.runInContext(SRC, sb, { filename: "nf430_dl.js" });

let passed = 0;
function test(name, fn) { fn(); passed++; console.log("  PASS:", name); }
console.log("=== NickFlix 4.30.0 Downloads UI Unit Tests ===");

test("Counts and filters bucket ready / active / failed", () => {
  const c = sb.dl430Counts(items);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(c)), { all: 7, ready: 3, active: 3, failed: 1 });
  assert.strictEqual(sb.dl430FilterItems(items, "active").length, 3);
  assert.strictEqual(sb.dl430FilterItems(items, "failed")[0].title, "Ronin");
});

test("Multi-episode shows collapse into one group row, expand in season/episode order", () => {
  const rows = sb.dl430BuildRows(items, "all", {});
  const g = rows.find((r) => r.kind === "group");
  assert(g && g.title === "Dexter" && g.eps.length === 3);
  assert(!rows.some((r) => r.kind === "item" && r.it.title === "Dexter"), "collapsed hides episodes");
  assert(rows.some((r) => r.kind === "item" && r.it.title === "Severance"), "single episode of a show stays a direct row");
  const open = sb.dl430BuildRows(items, "all", { "s:77": true });
  const eps = open.filter((r) => r.inGroup).map((r) => r.it.episode);
  assert.strictEqual(eps.join(","), "1,2,3");
  assert(/3 episodes/.test(sb.dl430GroupSummary(g.eps)) && /2 ready/.test(sb.dl430GroupSummary(g.eps)));
});

test("Ready filter with only some episodes still groups; resume progress from getPos", () => {
  const rows = sb.dl430BuildRows(items, "ready", {});
  assert(rows.some((r) => r.kind === "group" && r.eps.length === 2));
  const mv = sb.dl430WatchInfo(items[0], pos["movies:11"]);
  assert.strictEqual(mv.pct, 25); assert(/Resume/.test(mv.label));
  const ep1 = sb.dl430WatchInfo(items[2], pos["series:77"]);
  assert(ep1 && ep1.pct === 20, "episode matching saved position shows progress");
  const ep2 = sb.dl430WatchInfo(items[1], pos["series:77"]);
  assert.strictEqual(ep2, null, "other episode of the show has no progress");
  assert.strictEqual(sb.dl430WatchInfo(items[0], { t: 119 * 60000, d: 120 * 60000 }).done, true);
});

test("Render shows filter bar with counts and Retry/Clear failed actions", () => {
  sb.dlRenderPage();
  const ids = sb.DL430.bar.map((b) => b.id);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(ids)), ["all", "ready", "active", "failed", "retry", "clear"]);
  assert.strictEqual(sb.DL428.cards.length, sb.DL430.rows.length);
});

test("D-pad: nav -> filter bar -> rows -> back to bar -> nav, no traps", () => {
  sb.V.zone = "downloads"; sb.DL430.pane = "bar"; sb.DL430.barIdx = 0;
  sb.dlKey("right"); assert.strictEqual(sb.DL430.barIdx, 1);
  sb.dlKey("enter"); assert.strictEqual(sb.DL430.filter, "ready");
  assert.strictEqual(sb.DL430.pane, "list");
  sb.dlKey("up"); assert.strictEqual(sb.DL430.pane, "bar", "UP from first row goes to filter bar");
  sb.dlKey("down"); assert.strictEqual(sb.DL430.pane, "list");
  sb.dlKey("back"); assert.strictEqual(sb.DL430.pane, "bar", "BACK from rows goes to filter bar");
  assert.strictEqual(sb.V.zone, "downloads");
  sb.dlKey("back"); assert.strictEqual(sb.V.zone, "nav", "BACK from filter bar goes to top nav");
  sb.V.zone = "downloads"; sb.DL430.pane = "bar";
  sb.dlKey("left"); assert.strictEqual(sb.DL430.barIdx, 0);
  sb.dlKey("enter"); assert.strictEqual(sb.DL430.filter, "all");
});

test("Group row OK expands; Open Show opens the series details", () => {
  sb.DL430.pane = "list";
  const gi = sb.DL430.rows.findIndex((r) => r.kind === "group");
  assert(gi >= 0);
  sb.DL428.selRow = gi; sb.DL428.selBtn = 0;
  sb.dlKey("enter");
  assert.strictEqual(sb.DL430.expanded["s:77"], true);
  assert(sb.DL430.rows.some((r) => r.inGroup));
  assert.strictEqual(sb.DL430.rows[sb.DL428.selRow].kind, "group", "focus stays on the show row after expand");
  sb.DL428.selBtn = 1;
  sb.dlKey("enter");
  assert.strictEqual(opened.join(","), "77");
});

test("Retry failed / Clear failed act on every failed item", () => {
  sb.dl430RetryFailed(); assert.strictEqual(retried.join(","), "12");
  sb.dl430ClearFailed(); assert.strictEqual(cancelled.join(","), "m2");
});

console.log("\nALL " + passed + " NICKFLIX 4.30.0 DOWNLOADS UI TESTS PASSED");
