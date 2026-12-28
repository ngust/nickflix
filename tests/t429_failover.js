// NickFlix 4.29.0 unit test: fast API host failover + sticky localStorage promotion + saveAccount reset
const fs = require("fs");
const vm = require("vm");
const assert = require("assert");

const store = {};
const localStorage = {
  getItem: (k) => (k in store ? store[k] : null),
  setItem: (k, v) => { store[k] = String(v); },
  removeItem: (k) => { delete store[k]; },
};

const hits = [];
const timeouts = [];
const hostBehavior = {
  "http://dead.example": "timeout",
  "http://err502.example": "http502",
  "http://fast.example": "ok",
};

class MockXHR {
  open(m, url) { this.url = url; }
  send() {
    const u = new URL(this.url);
    const origin = u.origin;
    hits.push(origin);
    timeouts.push(this.timeout);
    const beh = hostBehavior[origin] || "ok";
    setTimeout(() => {
      if (beh === "timeout") { this.ontimeout && this.ontimeout(); return; }
      if (beh === "http502") { this.status = 502; this.responseText = "Bad Gateway"; this.onload && this.onload(); return; }
      this.status = 200;
      this.responseText = JSON.stringify({ ok: true, from: origin });
      this.onload && this.onload();
    }, 5);
  }
}

const ctx = {
  localStorage,
  XMLHttpRequest: MockXHR,
  NF_CONFIG: {
    server: "http://dead.example",
    altServers: ["http://err502.example", "http://fast.example"],
    username: "u",
    password: "p",
  },
  console,
  setTimeout,
  clearTimeout,
  Date,
  Promise,
  JSON,
  encodeURIComponent,
  Math,
  Array,
  Object,
  String,
  RegExp,
  Error,
  parseFloat,
};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync("/workspace/nf424/repo/app/js/core.js", "utf8"), ctx);

(async () => {
  // 1. First call hits dead (4500ms timeout) -> err502 (4500ms timeout) -> fast (succeeds)
  const r1 = await ctx.api("get_vod_info", "vod_id=1", 15000);
  assert.strictEqual(r1.from, "http://fast.example");
  assert.deepStrictEqual(hits, ["http://dead.example", "http://err502.example", "http://fast.example"]);
  assert.strictEqual(timeouts[0], 4500, "first attempt should use 4500ms failover timeout");
  assert.strictEqual(timeouts[1], 4500, "second attempt should use 4500ms failover timeout");
  assert.strictEqual(timeouts[2], 15000, "last attempt should use full timeout");
  assert.strictEqual(ctx.activeServer(), "http://fast.example");
  assert.strictEqual(JSON.parse(store.nf_fast_server), "http://fast.example");

  // 2. Second call goes straight to fast.example (0 hits to dead/err502)
  hits.length = 0;
  const r2 = await ctx.api("get_series_info", "series_id=38779", 20000);
  assert.strictEqual(r2.from, "http://fast.example");
  assert.deepStrictEqual(hits, ["http://fast.example"]);

  // 3. saveAccount resets sticky host
  ctx.account.server = "http://dead.example";
  ctx.saveAccount();
  assert.strictEqual("nf_fast_server" in store, false);
  assert.strictEqual(ctx.activeServer(), "http://dead.example");

  console.log("ALL 4.29.0 API FAILOVER UNIT TESTS PASSED");
})().catch((e) => { console.error(e); process.exit(1); });
