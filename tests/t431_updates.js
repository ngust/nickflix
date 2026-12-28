/* Targeted tests for NickFlix updates:
   1. Native YouTube trailer player + YouTube Account setting (pre-configured nicholasgust@gmail.com)
   2. Sideways-browsable Reviews carousel in More Info (Left/Right advances one review per press)
   3. Intro start-from-0 readiness + frame-hitch clamping + pre-show lead-in
   4. ASCII reserve/buffer source readout (Real-Debrid / iBoostv / Local) + Pause screen minimal/expanded buffer & Debrid engaged badge */
"use strict";
const fs = require("fs");
const vm = require("vm");
const assert = require("assert");
const path = require("path");

const APP = path.join(__dirname, "..", "app", "js");

/* Minimal DOM shim for pure Node testing */
function mkEl(tag) {
  const el = {
    tagName: String(tag || "DIV").toUpperCase(),
    id: "", className: "", _html: "", _text: "", style: {}, attrs: {}, children: [], parentNode: null, listeners: {},
    classList: {
      add(...cs) { const s = new Set(el.className.split(/\s+/).filter(Boolean)); cs.forEach(c => s.add(c)); el.className = [...s].join(" "); },
      remove(...cs) { const s = new Set(el.className.split(/\s+/).filter(Boolean)); cs.forEach(c => s.delete(c)); el.className = [...s].join(" "); },
      contains(c) { return el.className.split(/\s+/).includes(c); },
      toggle(c, on) { if (on === undefined) on = !this.contains(c); on ? this.add(c) : this.remove(c); return on; }
    },
    setAttribute(k, v) { this.attrs[k] = String(v); },
    getAttribute(k) { return this.attrs[k] ?? null; },
    removeAttribute(k) { delete this.attrs[k]; },
    appendChild(ch) { ch.parentNode = this; this.children.push(ch); return ch; },
    removeChild(ch) { const i = this.children.indexOf(ch); if (i >= 0) this.children.splice(i, 1); ch.parentNode = null; return ch; },
    addEventListener(ev, fn) { (this.listeners[ev] = this.listeners[ev] || []).push(fn); },
    dispatch(ev) { (this.listeners[ev] || []).forEach(fn => fn()); },
    pause() { this.paused = true; this.dispatch("pause"); },
    play() { this.paused = false; this.dispatch("play"); },
    load() {}, getContext() { return { fillStyle: "", font: "", textBaseline: "", measureText: () => ({ width: 100 }), setTransform() {}, fillText() {}, fillRect() {}, clearRect() {}, getImageData: (x, y, w, h) => ({ data: new Uint8Array(w * h * 4) }) }; },
    get offsetWidth() { return 100; },
    get offsetTop() { return 0; },
    get offsetHeight() { return 100; },
    get offsetLeft() { return 0; },
    get textContent() { return this._text || this._html.replace(/<[^>]+>/g, ""); },
    set textContent(v) { this._text = String(v == null ? "" : v); this._html = ""; if (!v) this.children = []; },
    get innerHTML() { return this._html; },
    set innerHTML(v) { this._html = String(v == null ? "" : v); this._text = ""; },
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; },
    querySelectorAll(sel) {
      const cls = sel.startsWith(".") ? sel.slice(1) : "";
      const out = [];
      (function walk(n) {
        for (const ch of n.children || []) {
          if (cls && ch.classList.contains(cls)) out.push(ch);
          walk(ch);
        }
      })(this);
      return out;
    },
    getElementsByClassName(c) { return this.querySelectorAll("." + c); },
  };
  return el;
}

function runScript(ctx, file) {
  const code = fs.readFileSync(path.join(APP, file), "utf8");
  vm.runInContext(code, ctx, { filename: file });
}

/* ==================== TEST 1 & 2: Reviews carousel + YouTube player & setting ==================== */
(function testInfoAndYouTube() {
  const ls = {};
  const body = mkEl("body");
  const stRows = [];
  let syncedProxy = null;
  let rafQueue = [];

  const ctx = vm.createContext({
    console, setTimeout, clearTimeout, setInterval, clearInterval, Math, Date, JSON, RegExp, Object, Array, String, Number, parseFloat, parseInt, isFinite, encodeURIComponent,
    localStorage: {
      getItem: k => (k in ls ? ls[k] : null),
      setItem: (k, v) => { ls[k] = String(v); },
      removeItem: k => { delete ls[k]; },
    },
    lsGet: (k, d) => (k in ls ? JSON.parse(ls[k]) : d),
    lsSet: (k, v) => { ls[k] = JSON.stringify(v); },
    document: {
      body,
      readyState: "complete",
      createElement: t => mkEl(t),
      addEventListener: () => {},
    },
    addEventListener: () => {}, removeEventListener: () => {}, requestAnimationFrame: f => rafQueue.push(f),
    ce: (t, c, txt) => { const e = mkEl(t); if (c) e.className = c; if (txt != null) e.textContent = txt; return e; },
    XMLHttpRequest: function () {
      this.open = (m, u) => { this._m = m; this._u = u; };
      this.setRequestHeader = () => {};
      this.send = b => { syncedProxy = { method: this._m, url: this._u, body: JSON.parse(b) }; };
    },
    pxCfg: () => ({ on: true, url: "http://192.168.1.100:8088" }),
    getJSON: url => {
      if (url.includes("/yt/info")) {
        return Promise.resolve({
          ok: true, id: "YoHD9XEInc0", title: "Inception Trailer", duration: 148,
          mode: "split", quality: "720p", account: "nicholasgust@gmail.com", signed_in: true,
          video_url: "/yt/stream?v=YoHD9XEInc0&kind=video",
          audio_url: "/yt/stream?v=YoHD9XEInc0&kind=audio",
        });
      }
      if (url.includes("/yt/status")) {
        return Promise.resolve({ ok: true, account: "nicholasgust@gmail.com", enabled: true, signed_in: true, method: "cookies" });
      }
      return Promise.resolve({});
    },
    D: { open: false, item: null, ln: { lines: [] } },
    MI: { open: true, el: mkEl("div"), it: { n: "Inception (2010)", t: "movies", y: "2010", trailer: "YoHD9XEInc0" }, stops: [], si: 0, ci: 0 },
    n4MoreModel: () => ({ kind: "MOVIE", title: "Inception", year: "2010", plot: "Dream heist.", cast: [{ n: "Leonardo DiCaprio", c: "Cobb" }], people: [["Director", "Christopher Nolan"]], genres: ["Sci-Fi"] }),
    n4MoreRender: () => {},
    n4MoreFocus: () => {},
    n4MoreKey: k => {
      if (k === "down") ctx.MI.si = Math.min(ctx.MI.stops.length - 1, ctx.MI.si + 1);
      if (k === "up") ctx.MI.si = Math.max(0, ctx.MI.si - 1);
    },
    n4MoreOpen: () => {},
    stRow: (inn, ln, o) => { stRows.push(o); return mkEl("div"); },
    stApp: () => {},
    toast: () => {},
  });
  ctx.window = ctx;
  runScript(ctx, "nf430_info.js");

  // 1a. Multi-review extraction
  const wikiSample = `
== Reception ==
=== Critical response ===
On Rotten Tomatoes, Inception holds an approval rating of 86% based on 364 reviews. The website's critical consensus reads: "Smart, innovative, and thrilling, Inception is that rare summer blockbuster that succeeds viscerally as well as intellectually."
Peter Travers of Rolling Stone called Inception a "wildly ingenious chess game" and awarded it 3.5 out of 4 stars. Justin Chang of Variety praised the film as "a devilishly intricate heist thriller" with dazzling visuals.
Roger Ebert gave the film four out of four stars, writing that Nolan's dream architecture rewards every second of attention.
On Metacritic, the film has a weighted average score of 74 out of 100.
`;
  const rec = ctx.n430ParseReception(wikiSample);
  assert.strictEqual(rec.rt, 86, "RT score parsed");
  assert.strictEqual(rec.mc, 74, "MC score parsed");
  assert.ok(rec.reviews.length >= 4, "Should extract >= 4 distinct reviews, got " + rec.reviews.length);
  assert.strictEqual(rec.reviews[0].source, "Rotten Tomatoes", "First review is RT consensus");
  assert.ok(rec.reviews.some(r => r.author === "Peter Travers"), "Extracted Peter Travers");
  assert.ok(rec.reviews.some(r => r.author === "Roger Ebert"), "Extracted Roger Ebert");

  // 1b. Sideways browsing in More Info: every Right press shows a new review
  ctx.n430ReceptionPut(ctx.MI.it, rec);
  const recBox = mkEl("div"); recBox.className = "n430-rec";
  const btnPlay = mkEl("div"); btnPlay.className = "mi-b"; btnPlay.setAttribute("data-a", "play");
  const castEl = mkEl("div"); castEl.className = "mi-c";
  ctx.MI.el.children = [btnPlay, recBox, castEl];
  ctx.MI._n430revs = rec.reviews;
  ctx.MI.revIdx = 0;
  ctx.MI.stops = [{ items: [btnPlay], y: 0 }, { items: [recBox], reviews: 1 }, { items: [castEl], cast: 1 }];
  ctx.MI.si = 1; // focus Reviews stop
  ctx.n430UpdateReviewCard();
  const seen = new Set();
  for (let i = 0; i < rec.reviews.length; i++) {
    const html = recBox.innerHTML;
    assert.ok(html.includes((i + 1) + " / " + rec.reviews.length), "Counter shows " + (i + 1) + " / " + rec.reviews.length);
    seen.add(html);
    ctx.n4MoreKey("right");
  }
  assert.strictEqual(seen.size, rec.reviews.length, "Every Right press displayed a distinct review");
  assert.strictEqual(ctx.MI.revIdx, 0, "Wrapped cleanly back to index 0");
  ctx.n4MoreKey("left");
  assert.strictEqual(ctx.MI.revIdx, rec.reviews.length - 1, "Left press moved backwards");

  // 2a. YouTube Account setting defaults to nicholasgust@gmail.com and toggles + syncs to proxy
  assert.strictEqual(ctx.n430YtAccount(), "nicholasgust@gmail.com");
  assert.strictEqual(ctx.n430YtEnabled(), true);
  ctx.stApp(mkEl("div"), {});
  const ytRow = stRows.find(r => r.key === "yt:acct");
  assert.ok(ytRow, "YouTube account setting row registered in stApp");
  assert.ok(ytRow.val().includes("nicholasgust@gmail.com"), "Setting value shows Nicholas's account");
  ytRow.act(null, () => {});
  assert.strictEqual(ctx.n430YtEnabled(), false, "Toggle turned YouTube account off");
  assert.strictEqual(syncedProxy.body.enabled, false, "Synced disabled state to proxy /yt/account");
  ytRow.act(null, () => {});
  assert.strictEqual(ctx.n430YtEnabled(), true, "Toggle turned YouTube account back on");

  // 2b. Native YouTube trailer player (opens <video> + synced <audio>, play/pause, seek, back cleanup)
  ctx.n430TrailerOpen("YoHD9XEInc0", "Inception");
  return new Promise(resolve => setImmediate(() => {
    assert.strictEqual(ctx.NF430I.trailerOpen, true);
    assert.ok(ctx.NF430I.trVid, "Native <video> created");
    assert.ok(ctx.NF430I.trAud, "Synced <audio> created for split stream");
    assert.ok(ctx.NF430I.trVid.src.includes("/yt/stream?v=YoHD9XEInc0&kind=video"));
    ctx.NF430I.trVid.currentTime = 20;
    ctx.NF430I.trVid.duration = 148;
    ctx.n430TrailerKey("right", 39);
    assert.strictEqual(ctx.NF430I.trVid.currentTime, 30, "Right key sought +10s");
    assert.strictEqual(ctx.NF430I.trAud.currentTime, 30, "Synced audio sought +10s");
    ctx.n430TrailerKey("enter", 13);
    assert.strictEqual(ctx.NF430I.trVid.paused, true, "OK toggled pause");
    ctx.n430TrailerKey("back", 10009);
    assert.strictEqual(ctx.NF430I.trailerOpen, false, "BACK closed trailer");
    assert.strictEqual(ctx.NF430I.trVid, null, "Media cleaned up on close");
    console.log("PASS: Reviews sideways carousel + YouTube trailer player & account setting");
    resolve();
  }));
})().then(() => {
  /* ==================== TEST 3: Intro start-from-0 readiness & stall clamping ==================== */
  let fakeNow = 1000;
  let rafCbs = [];
  let assetsReadyCb = null;
  const body = mkEl("body");
  const ctx = vm.createContext({
    console, setTimeout, clearTimeout, Math, Date, JSON, Uint8Array,
    performance: { now: () => fakeNow },
    localStorage: { getItem: () => null, setItem: () => {} },
    document: { body, readyState: "complete", createElement: t => mkEl(t), addEventListener: () => {} },
    window: {
      NFI_PREVIEW: true,
      addEventListener: () => {}, removeEventListener: () => {},
      requestAnimationFrame: f => rafCbs.push(f),
      nfiAssetsReady: cb => { assetsReadyCb = cb; },
    },
  });
  ctx.window.performance = ctx.performance;
  ctx.window.document = ctx.document;
  runScript(ctx, "intro.js");

  const samples = [];
  const root = mkEl("div");
  body.appendChild(root);
  ctx.niLoop(root, t => samples.push(t));
  root._start();
  // Simulate a huge 2500ms TV boot freeze BEFORE frame 0 paints!
  fakeNow += 2500;
  rafCbs.shift()();
  assert.strictEqual(samples[0], 0, "Frame 0 MUST start at t=0.000 even after 2.5s boot freeze");
  // Simulate another 1800ms GC hitch on frame 1!
  fakeNow += 1800;
  rafCbs.shift()();
  assert.ok(samples[1] <= 0.061, "Frame 1 clamped to <=0.06s despite 1.8s hitch, got " + samples[1]);

  // Verify playIntro waits for nfiAssetsReady + 2 rAFs before adding ni-go
  rafCbs = [];
  ctx.playIntro({ force: true, silent: true, noEnd: true, variant: "matrix" });
  assert.strictEqual(ctx.NFI.el.classList.contains("ni-go"), false, "ni-go must NOT start before assets ready");
  assetsReadyCb();
  assert.strictEqual(ctx.NFI.el.classList.contains("ni-go"), false, "ni-go waits for double-rAF");
  rafCbs.shift()();
  assert.strictEqual(ctx.NFI.el.classList.contains("ni-go"), false, "ni-go waits for 2nd rAF");
  rafCbs.shift()();
  assert.strictEqual(ctx.NFI.el.classList.contains("ni-go"), true, "ni-go starts cleanly on 2nd rAF");
  ctx.introEnd(true);
  console.log("PASS: Intro start-from-0 readiness + boot-hitch clamping");

  /* ==================== TEST 4: ASCII source readout + Pause screen OSD ==================== */
  const ctx2 = vm.createContext({
    console, setTimeout, clearTimeout, setInterval, clearInterval, Math, Date, JSON, String, Number, isNaN,
    document: { body: mkEl("body"), createElement: t => mkEl(t), addEventListener: () => {} },
    addEventListener: () => {},
    P: { title: "Paris, Texas", curURL: "http://192.168.1.100:8088/movie/u/p/1.mp4", resume: 0 },
    pxCfg: () => ({ on: true, url: "http://192.168.1.100:8088" }),
    pxIsOurs: () => true,
    fmtTime: s => String(s),
    pbBufFor: () => {}, pbRefill: () => {}, pbTrouble: () => {}, startPlayback: () => {}, closePlayer: () => {}, playerKey: () => {}, spState: () => {}, renderDetails: () => {}, stApp: () => {}, renderProfilePage: () => {}, curTimes: () => {}, scDraw: () => {}, spState: () => null, nf422Is4K: () => false, nf422PxBase: () => "",
  });
  ctx2.window = ctx2;
  runScript(ctx2, "nf423.js");

  // Check ASCII lines for Real-Debrid, iBoostv, and Local (NAS)
  const baseM = { title: "Paris, Texas", why: "paced", mode: "pause", target: 180, ahead_s: 135, stored_mb: 142, ratio: 3.2, eta_s: 28, intake: 24.1, br: 7.5, state: "filling", full: false, at: 0, since: 5, debrid: { enabled: true } };
  const rdLines = ctx2.n3ResLines({ ...baseM, source: "real-debrid" }, 0);
  const rdTxt = rdLines.map(l => l.map(x => x.t).join("")).join("\n");
  assert.ok(rdTxt.includes("Real-Debrid") && rdTxt.includes("Debrid Engaged") && rdTxt.includes("REAL-DEBRID"), "ASCII shows Real-Debrid");
  assert.strictEqual(rdLines.length, 11, "ASCII line count preserved (header+why+8 tank rows+hex = 11) so gauge stays aligned");

  const ibTxt = ctx2.n3ResLines({ ...baseM, source: "upstream" }, 0).map(l => l.map(x => x.t).join("")).join("\n");
  assert.ok(ibTxt.includes("iBoostv") && ibTxt.includes("Debrid Fallback") && ibTxt.includes("IBOOSTV"), "ASCII shows iBoostv + Debrid Fallback");

  const locTxt = ctx2.n3ResLines({ ...baseM, source: "upstream", pinned: true }, 0).map(l => l.map(x => x.t).join("")).join("\n");
  assert.ok(locTxt.includes("Local (NAS)") && locTxt.includes("LOCAL NAS"), "ASCII shows Local (NAS)");

  // Check Pause screen OSD (minimal buffer readout + expanded panel on focus + source/debrid badge)
  const scEl = mkEl("div");
  const topEl = mkEl("div"); topEl.className = "n4-top"; scEl.appendChild(topEl);
  const bcEl = mkEl("div"); bcEl.className = "n4-bc";
  const bct = mkEl("span"); bct.className = "n4-bct"; bcEl.appendChild(bct);
  const bcs = mkEl("span"); bcs.className = "n4-bcs"; bcEl.appendChild(bcs);
  scEl.appendChild(bcEl);

  ctx2.SC = { el: scEl, paused: true, on: false };
  ctx2.N4 = { bcF: false };
  ctx2.SB = { ccF: false, sel: "off" };
  ctx2.n4BufModel = () => ({ ...baseM, source: "real-debrid" });
  ctx2.scDraw = () => {};
  runScript(ctx2, "nf430_osd.js");

  // Unfocused pause: minimal readout + source badge, expanded panel hidden
  ctx2.scDraw();
  assert.ok(bct.textContent.includes("2m 15s ahead") && bct.textContent.includes("75%"), "Minimal buffer readout shows time ahead + %: " + bct.textContent);
  const badge = scEl.querySelector(".n430-src-badge");
  assert.ok(badge && badge.textContent.includes("Real-Debrid") && badge.textContent.includes("Debrid Engaged"), "Pause badge shows Real-Debrid Engaged");
  const panel = scEl.querySelector(".n430-buf-panel");
  assert.ok(panel && panel.classList.contains("off"), "Full buffer details panel hidden when Buffer not focused");

  // Focused Buffer chip: expanded full details panel visible!
  ctx2.N4.bcF = true;
  ctx2.scDraw();
  assert.strictEqual(panel.classList.contains("off"), false, "Full buffer details panel shown when Buffer focused");
  assert.ok(panel.innerHTML.includes("REAL-DEBRID") && panel.innerHTML.includes("142 MB") && panel.innerHTML.includes("3.2×"), "Expanded panel shows full buffer metrics");

  // Switch source to iBoostv fallback
  ctx2.n4BufModel = () => ({ ...baseM, source: "upstream", debrid: { enabled: true } });
  ctx2.scDraw();
  assert.ok(badge.textContent.includes("iBoostv") && badge.textContent.includes("Debrid Fallback"), "Pause badge updates to iBoostv + Debrid Fallback");

  console.log("PASS: ASCII source readout + Pause screen minimal/expanded buffer & Debrid badge"); process.exit(0);
}).catch(e => { console.error("FAIL:", e); process.exit(1); });
