// NickFlix 4.30.0 unit test: Details / More Info - IMDb priority, trailer ids, RT / Metacritic / reception parser, wiki matching.
"use strict";
const fs = require("fs"), path = require("path"), vm = require("vm"), assert = require("assert");
const REPO = path.resolve(__dirname, "..");
const SRC = fs.readFileSync(path.join(REPO, "app/js/nf430_info.js"), "utf8");
const store = {};
const sb = {
  console, Date, Math, Object, Array, String, Number, JSON, Promise, setTimeout, clearTimeout,
  window: { addEventListener() {} },
  document: { body: { appendChild() {} }, createElement() { return {}; }, createTextNode(t) { return { text: t }; } },
  lsGet(k, d) { return k in store ? store[k] : d; }, lsSet(k, v) { store[k] = v; },
  getJSON() { return Promise.reject(new Error("offline")); },
  ce(tag, cls, txt) { return { tag, className: cls || "", textContent: txt || "", children: [], appendChild(c) { this.children.push(c); }, classList: { contains() { return false; } } }; },
  ratingBadge(it) { const r = parseFloat(it.r); if (!(r > 0)) return null; return { cls: it.tm ? "TMDB" : "Rating", v: r }; },
  D: { open: false }, MI: { open: false }, V: {}
};
vm.createContext(sb);
vm.runInContext(SRC, sb);
const g = (n) => vm.runInContext(n, sb);
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };

// trailer ids
ok(g("n430YtId")("cdx31ak4KbQ") === "cdx31ak4KbQ", "bare id");
ok(g("n430YtId")("https://www.youtube.com/watch?v=cdx31ak4KbQ&t=1") === "cdx31ak4KbQ", "watch url");
ok(g("n430YtId")("https://youtu.be/cdx31ak4KbQ") === "cdx31ak4KbQ", "short url");
ok(g("n430YtId")("https://example.com/trailer.mp4") === "", "non-youtube ignored");
ok(g("n430TrailerId")({ trailer: "xEQP4VVuyrY" }, {}) === "xEQP4VVuyrY", "provider trailer");
ok(g("n430TrailerId")({}, { trailers: [{ source: "abc", type: "Clip" }, { source: "cdx31ak4KbQ", type: "Trailer" }] }) === "cdx31ak4KbQ", "cinemeta trailer skips clips");
ok(g("n430TrailerId")({}, { trailerStreams: [{ ytId: "JE9z-gy4De4" }] }) === "JE9z-gy4De4", "trailerStreams");
ok(g("n430TrailerId")({}, {}) === "", "no trailer -> none");

// reception parser: real Wikipedia wording
const inc = "== Critical response ===\nOn Rotten Tomatoes, Inception holds an approval rating of 86% based on 364 reviews, with an average rating of 8.40/10. The website's critical consensus reads: \"Smart, innovative, and thrilling, Inception is that rare summer blockbuster that succeeds viscerally as well as intellectually.\" Metacritic, another review aggregator, assigned the film a weighted average score of 74 out of 100, based on 42 critics, indicating \"generally favorable\" reviews. Audiences polled by CinemaScore gave the film an average grade of \"B+\".";
let r = g("n430ParseReception")(inc);
ok(r.rt === 86, "RT 86 got " + r.rt);
ok(r.rtN === 364, "RT review count");
ok(r.mc === 74, "MC 74 got " + r.mc);
ok(/^Smart, innovative/.test(r.consensus), "consensus");
ok(/Rotten Tomatoes/.test(r.snippet), "snippet from reception section: " + r.snippet);

const sev = "On Rotten Tomatoes, the overall series holds an approval rating of 95%. Meanwhile, on Metacritic, which uses a weighted average, the overall series has received a score of 85 out of 100.";
r = g("n430ParseReception")(sev);
ok(r.rt === 95 && r.mc === 85, "series overall scores " + r.rt + "/" + r.mc);

r = g("n430ParseReception")("The film was released in 2010 and grossed $800 million. Critics were divided.");
ok(r.rt === 0 && r.mc === 0 && !r.consensus && !r.snippet, "no data -> nothing invented");
r = g("n430ParseReception")("");
ok(r.rt === 0 && r.mc === 0, "empty text");
r = g("n430ParseReception")("Rotten Tomatoes reports an approval rating of 140%");
ok(r.rt === 0, "impossible percentage rejected");

// wiki title matching
const pick = g("n430PickWiki");
ok(pick([{ title: "Inception", desc: "2010 film by Christopher Nolan" }, { title: "Inception (soundtrack)", desc: "2010 soundtrack album" }], { t: "movies", n: "EN - Inception (2010)" }) === "Inception", "movie match");
ok(pick([{ title: "Severance (TV series)", desc: "American television series (2022–present)" }, { title: "Cold Harbor (Severance)", desc: "10th episode of the 2nd season of Severance" }], { t: "series", n: "Severance" }) === "Severance (TV series)", "series match");
ok(pick([{ title: "Inception (soundtrack)", desc: "2010 soundtrack album" }], { t: "movies", n: "Inception" }) === null, "soundtrack rejected");
ok(pick([{ title: "Dune", desc: "1984 film by David Lynch" }], { t: "movies", n: "Dune (2021)", y: "2021" }) === null, "wrong year rejected");
ok(pick([{ title: "Severance (TV series)", desc: "American television series" }], { t: "movies", n: "Severance" }) === null, "series page not used for a movie");

// IMDb priority on badges
const rb = sb.ratingBadge;
let b = rb({ t: "movies", r: 7.1, tm: "123", imdbR: 8.8 });
ok(b.className === "rate n430-imdb" && b.children[0].textContent === "IMDb", "explicit IMDb rating wins");
b = rb({ t: "movies", r: 7.1, tm: "123" });
ok(b.cls === "TMDB", "falls back to TMDB when no IMDb");
store.nf_cm4 = {};
ok(g("n430Imdb")({ t: "movies", n: "Heat", imdbRating: "7.9" }) === 7.9, "imdbRating field");
ok(g("n430Imdb")({ t: "movies", n: "Heat" }) === 0, "unknown -> 0");

// reception cache: cached entry returned without network
const it = { t: "movies", n: "Inception (2010)" };
const k = g("n430Key")(it);
store.nf_recep430 = {}; store.nf_recep430[k] = { rt: 86, mc: 74, at: Date.now() };
ok(g("n430ReceptionCached")(it).rt === 86, "reception cache hit");
let got = null;
g("n430Reception")({ t: "movies", n: "Unknown Film XYZ" }, (v) => { got = v; });
setTimeout(() => {
  ok(got === null, "offline + uncached -> null (no fake data)");
  console.log("t430_info: " + n + " checks passed");
}, 50);
