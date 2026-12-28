// AVPlay HLS trailer path check for nf430_info.js (Node shim with a fake webapis.avplay)
"use strict";
const fs = require("fs"), path = require("path"), vm = require("vm"), assert = require("assert");
const SRC = fs.readFileSync(path.join(__dirname, "..", "app/js/nf430_info.js"), "utf8");
function mkEl(tag) {
  const el = { tagName: String(tag).toUpperCase(), id: "", className: "", _html: "", _text: "", style: {}, children: [], listeners: {},
    classList: { add(...c) { const s = new Set(el.className.split(/\s+/).filter(Boolean)); c.forEach(x => s.add(x)); el.className = [...s].join(" "); },
      remove(...c) { const s = new Set(el.className.split(/\s+/).filter(Boolean)); c.forEach(x => s.delete(x)); el.className = [...s].join(" "); },
      contains(c) { return el.className.split(/\s+/).includes(c); } },
    setAttribute() {}, getAttribute() { return null; }, removeAttribute() {},
    appendChild(ch) { el.children.push(ch); return ch; }, addEventListener(e, f) { (el.listeners[e] = el.listeners[e] || []).push(f); },
    pause() { el.paused = true; }, play() { el.paused = false; }, load() {},
    getBoundingClientRect() { return { left: 100, top: 120, width: 1720, height: 840 }; },
    get textContent() { return el._text; }, set textContent(v) { el._text = String(v == null ? "" : v); if (!v) el.children = []; },
    get innerHTML() { return el._html; }, set innerHTML(v) { el._html = String(v); },
    querySelector(sel) { return el.querySelectorAll(sel)[0] || null; },
    querySelectorAll(sel) { const cls = sel.replace(/^\./, ""); const out = []; (function walk(n) { for (const ch of n.children) { if (ch.classList.contains(cls)) out.push(ch); walk(ch); } })(el); return out; } };
  return el;
}
const calls = [];
let state = "NONE", cur = 0;
const avplay = {
  open(u) { calls.push(["open", u]); state = "IDLE"; }, close() { calls.push(["close"]); state = "NONE"; }, stop() { calls.push(["stop"]); state = "IDLE"; },
  play() { calls.push(["play"]); state = "PLAYING"; }, pause() { calls.push(["pause"]); state = "PAUSED"; },
  setListener(l) { avplay.l = l; }, setDisplayRect(x, y, w, h) { calls.push(["rect", x, y, w, h]); }, setDisplayMethod() {},
  prepareAsync(ok) { state = "READY"; ok(); }, getState() { return state; }, getCurrentTime() { return cur; }, getDuration() { return 143000; },
  jumpForward(ms) { cur += ms; calls.push(["ff", ms]); }, jumpBackward(ms) { cur -= ms; calls.push(["rw", ms]); },
};
const body = mkEl("body"); body.classList.add = body.classList.add;
const av = mkEl("object"); av.id = "av";
const head = mkEl("head");
const ctx = vm.createContext({ console, setTimeout, clearTimeout, setInterval, clearInterval, Math, Date, JSON, isFinite, encodeURIComponent,
  lsGet: (k, d) => d, lsSet() {},
  document: { body, head, documentElement: mkEl("html"), createElement: t => mkEl(t), getElementById: id => (id === "av" ? av : null), addEventListener() {} },
  addEventListener() {}, innerWidth: 1920, innerHeight: 1080,
  pxCfg: () => ({ on: true, url: "http://192.168.1.50:8088" }),
  getJSON: () => Promise.resolve({ ok: true, id: "YoHD9XEInc0", duration: 143, mode: "hls", quality: "720p", hls_url: "/yt/hls?v=YoHD9XEInc0",
    video_url: "/yt/stream?v=YoHD9XEInc0&kind=video", audio_url: "/yt/stream?v=YoHD9XEInc0&kind=audio", fallback_mode: "split" }),
  ce: (t, c, txt) => { const e = mkEl(t); if (c) e.className = c; if (txt != null) e.textContent = txt; return e; },
  D: { open: false }, MI: { open: true }, n4MoreFocus() {}, P: { open: false },
});
ctx.window = ctx; ctx.window.webapis = { avplay };
vm.runInContext(SRC, ctx);
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; console.log("  ok   " + m); };
ctx.n430TrailerOpen("YoHD9XEInc0", "Inception");
setImmediate(() => {
  ok(calls.some(c => c[0] === "open" && c[1] === "http://192.168.1.50:8088/yt/hls?v=YoHD9XEInc0"), "AVPlay opened the proxied HLS master URL");
  ok(calls.some(c => c[0] === "rect" && c[2] === 120 && c[3] === 1720), "AVPlay display rect placed inside the trailer box: " + JSON.stringify(calls.find(c => c[0] === "rect")));
  ok(calls.some(c => c[0] === "play") && state === "PLAYING", "AVPlay playing");
  ok(ctx.NF430I.trAV === true && !ctx.NF430I.trVid && !ctx.NF430I.trAud, "no <video>/<audio> elements used on the AVPlay path");
  ok(body.classList.contains("nf-trav"), "page made transparent for the AVPlay plane");
  ctx.n430TrailerKey("right", 39);
  ok(calls.some(c => c[0] === "ff" && c[1] === 10000), "Right seeks +10 s via jumpForward");
  ctx.n430TrailerKey("enter", 13);
  ok(state === "PAUSED", "OK pauses AVPlay");
  ctx.n430TrailerKey("back", 10009);
  ok(ctx.NF430I.trailerOpen === false, "BACK closes the trailer");
  ok(calls.some(c => c[0] === "close") && state === "NONE", "BACK stops and closes AVPlay");
  ok(!body.classList.contains("nf-trav") && ctx.NF430I.trAV === false, "transparency class removed and AVPlay released");
  console.log("PASS: AVPlay HLS trailer path (" + n + " checks)");
  process.exit(0);
});
