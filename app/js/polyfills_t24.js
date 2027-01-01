/* NickFlix 4.37.0: Tizen 2.4 / Chrome 38 WebKit ES5 polyfills */
(function (G) {
  "use strict";
  G.NF_TIZEN24_BUILD = true;

  /* Object.assign */
  if (typeof Object.assign !== "function") {
    Object.assign = function (target) {
      if (target == null) throw new TypeError("Cannot convert undefined or null to object");
      var to = Object(target);
      for (var i = 1; i < arguments.length; i++) {
        var src = arguments[i];
        if (src != null) {
          for (var k in src) {
            if (Object.prototype.hasOwnProperty.call(src, k)) to[k] = src[k];
          }
        }
      }
      return to;
    };
  }
  if (typeof Object.values !== "function") {
    Object.values = function (o) {
      var ks = Object.keys(o), out = [];
      for (var i = 0; i < ks.length; i++) out.push(o[ks[i]]);
      return out;
    };
  }
  if (typeof Object.entries !== "function") {
    Object.entries = function (o) {
      var ks = Object.keys(o), out = [];
      for (var i = 0; i < ks.length; i++) out.push([ks[i], o[ks[i]]]);
      return out;
    };
  }

  /* Array polyfills */
  if (typeof Array.from !== "function") {
    Array.from = function (src, mapFn, thisArg) {
      var out = [], len = src && src.length ? Number(src.length) : 0;
      for (var i = 0; i < len; i++) {
        out.push(mapFn ? mapFn.call(thisArg, src[i], i) : src[i]);
      }
      return out;
    };
  }
  if (!Array.prototype.includes) {
    Array.prototype.includes = function (val, from) {
      var len = this.length >>> 0;
      var i = Math.max(from >= 0 ? from : len + (from || 0), 0);
      for (; i < len; i++) {
        if (this[i] === val || (val !== val && this[i] !== this[i])) return true;
      }
      return false;
    };
  }
  if (!Array.prototype.find) {
    Array.prototype.find = function (fn, thisArg) {
      for (var i = 0; i < this.length; i++) {
        if (fn.call(thisArg, this[i], i, this)) return this[i];
      }
      return undefined;
    };
  }
  if (!Array.prototype.findIndex) {
    Array.prototype.findIndex = function (fn, thisArg) {
      for (var i = 0; i < this.length; i++) {
        if (fn.call(thisArg, this[i], i, this)) return i;
      }
      return -1;
    };
  }
  if (!Array.prototype.fill) {
    Array.prototype.fill = function (val, start, end) {
      var len = this.length >>> 0;
      var s = start == null ? 0 : (start < 0 ? Math.max(len + start, 0) : Math.min(start, len));
      var e = end == null ? len : (end < 0 ? Math.max(len + end, 0) : Math.min(end, len));
      for (var i = s; i < e; i++) this[i] = val;
      return this;
    };
  }

  /* String polyfills */
  if (!String.prototype.includes) {
    String.prototype.includes = function (s, pos) { return this.indexOf(s, pos || 0) !== -1; };
  }
  if (!String.prototype.startsWith) {
    String.prototype.startsWith = function (s, pos) { var p = pos > 0 ? pos | 0 : 0; return this.substring(p, p + s.length) === s; };
  }
  if (!String.prototype.endsWith) {
    String.prototype.endsWith = function (s, len) {
      var l = (len === undefined || len > this.length) ? this.length : len;
      return this.substring(l - s.length, l) === s;
    };
  }
  if (!String.prototype.repeat) {
    String.prototype.repeat = function (n) {
      var out = "", c = Math.max(0, n | 0), s = String(this);
      while (c-- > 0) out += s;
      return out;
    };
  }
  if (!String.prototype.padStart) {
    String.prototype.padStart = function (len, pad) {
      var s = String(this), p = pad === undefined ? " " : String(pad);
      if (s.length >= len || !p) return s;
      var need = len - s.length, out = "";
      while (out.length < need) out += p;
      return out.slice(0, need) + s;
    };
  }
  if (!String.prototype.padEnd) {
    String.prototype.padEnd = function (len, pad) {
      var s = String(this), p = pad === undefined ? " " : String(pad);
      if (s.length >= len || !p) return s;
      var need = len - s.length, out = "";
      while (out.length < need) out += p;
      return s + out.slice(0, need);
    };
  }

  /* Number & Math polyfills */
  if (typeof Number.isNaN !== "function") Number.isNaN = function (v) { return typeof v === "number" && v !== v; };
  if (typeof Number.isFinite !== "function") Number.isFinite = function (v) { return typeof v === "number" && isFinite(v); };
  if (typeof Number.isInteger !== "function") Number.isInteger = function (v) { return typeof v === "number" && isFinite(v) && Math.floor(v) === v; };
  if (typeof Math.trunc !== "function") Math.trunc = function (v) { return v < 0 ? Math.ceil(v) : Math.floor(v); };
  if (typeof Math.sign !== "function") Math.sign = function (v) { return v > 0 ? 1 : v < 0 ? -1 : +v; };

  /* DOM polyfills */
  if (G.Element && !G.Element.prototype.matches) {
    G.Element.prototype.matches = G.Element.prototype.webkitMatchesSelector || G.Element.prototype.msMatchesSelector || function (sel) {
      var nodes = (this.document || this.ownerDocument).querySelectorAll(sel), i = 0;
      while (nodes[i] && nodes[i] !== this) i++;
      return !!nodes[i];
    };
  }
  if (G.Element && !G.Element.prototype.closest) {
    G.Element.prototype.closest = function (sel) {
      var el = this;
      while (el && el.nodeType === 1) {
        if (el.matches(sel)) return el;
        el = el.parentElement || el.parentNode;
      }
      return null;
    };
  }
  if (G.NodeList && !G.NodeList.prototype.forEach) {
    G.NodeList.prototype.forEach = Array.prototype.forEach;
  }

  /* Promise polyfill (Promises/A+) */
  if (typeof G.Promise !== "function") {
    var asap = function (fn) { setTimeout(fn, 0); };
    var P = function (exec) {
      var self = this;
      self._s = 0; self._v = undefined; self._q = [];
      function settle(st, val) {
        if (self._s !== 0) return;
        if (st === 1 && val && (typeof val === "object" || typeof val === "function")) {
          var then;
          try { then = val.then; } catch (e) { settle(2, e); return; }
          if (typeof then === "function") {
            var called = false;
            try {
              then.call(val, function (y) { if (!called) { called = true; settle(1, y); } },
                function (r) { if (!called) { called = true; settle(2, r); } });
            } catch (e2) { if (!called) settle(2, e2); }
            return;
          }
        }
        self._s = st; self._v = val;
        var q = self._q; self._q = [];
        for (var i = 0; i < q.length; i++) handle(q[i]);
      }
      function handle(h) {
        if (self._s === 0) { self._q.push(h); return; }
        asap(function () {
          var cb = self._s === 1 ? h.ok : h.err;
          if (typeof cb !== "function") { (self._s === 1 ? h.res : h.rej)(self._v); return; }
          try { h.res(cb(self._v)); } catch (e) { h.rej(e); }
        });
      }
      self._h = handle;
      try { exec(function (v) { settle(1, v); }, function (r) { settle(2, r); }); }
      catch (e) { settle(2, e); }
    };
    P.prototype.then = function (ok, err) {
      var self = this;
      return new P(function (res, rej) { self._h({ ok: ok, err: err, res: res, rej: rej }); });
    };
    P.prototype["catch"] = function (err) { return this.then(null, err); };
    P.prototype["finally"] = function (fn) {
      return this.then(
        function (v) { return P.resolve(fn()).then(function () { return v; }); },
        function (e) { return P.resolve(fn()).then(function () { throw e; }); }
      );
    };
    P.resolve = function (v) { return v instanceof P ? v : new P(function (res) { res(v); }); };
    P.reject = function (r) { return new P(function (_, rej) { rej(r); }); };
    P.all = function (arr) {
      return new P(function (res, rej) {
        var list = Array.from(arr || []), out = new Array(list.length), rem = list.length;
        if (!rem) { res(out); return; }
        for (var i = 0; i < list.length; i++) {
          (function (idx) {
            P.resolve(list[idx]).then(function (v) {
              out[idx] = v;
              if (--rem === 0) res(out);
            }, rej);
          })(i);
        }
      });
    };
    P.race = function (arr) {
      return new P(function (res, rej) {
        var list = Array.from(arr || []);
        for (var i = 0; i < list.length; i++) P.resolve(list[i]).then(res, rej);
      });
    };
    G.Promise = P;
  }

  /* fetch polyfill via XMLHttpRequest */
  if (typeof G.fetch !== "function") {
    G.fetch = function (url, opts) {
      opts = opts || {};
      return new G.Promise(function (resolve, reject) {
        try {
          var xhr = new XMLHttpRequest();
          xhr.open((opts.method || "GET").toUpperCase(), String(url), true);
          if (opts.headers) {
            for (var k in opts.headers) {
              if (Object.prototype.hasOwnProperty.call(opts.headers, k)) {
                xhr.setRequestHeader(k, opts.headers[k]);
              }
            }
          }
          xhr.onload = function () {
            var st = xhr.status || 200;
            var body = xhr.responseText || "";
            resolve({
              ok: st >= 200 && st < 300,
              status: st,
              statusText: xhr.statusText || "",
              url: xhr.responseURL || String(url),
              headers: {
                get: function (name) {
                  try { return xhr.getResponseHeader(name); } catch (e) { return null; }
                }
              },
              text: function () { return G.Promise.resolve(body); },
              json: function () {
                return new G.Promise(function (res, rej) {
                  try { res(JSON.parse(body)); } catch (e) { rej(e); }
                });
              }
            });
          };
          xhr.onerror = function () { reject(new TypeError("Network request failed")); };
          xhr.ontimeout = function () { reject(new TypeError("Network request timed out")); };
          xhr.send(opts.body !== undefined ? opts.body : null);
        } catch (e) {
          reject(e);
        }
      });
    };
  }


  /* 4.37.1: tag every request to the home proxy with nfdev=jake BEFORE any app script runs.
     backup.js restores profiles at load time, before nf437.js could add the tag, so an untagged
     GET /backup/profiles returned the main TV's Nick/Celia backup. */
  try {
    var _xo = XMLHttpRequest.prototype.open;
    XMLHttpRequest.prototype.open = function (method, url) {
      try {
        var u = String(url);
        if (/^https?:\/\/[^\/]+:8765\/(backup|slot|live|movie|series|vod|dl|chk)(\b|\/|\?|$)/.test(u) && !/[?&]nfdev=/.test(u)) {
          var args = Array.prototype.slice.call(arguments);
          args[1] = u + (u.indexOf("?") >= 0 ? "&" : "?") + "nfdev=jake";
          return _xo.apply(this, args);
        }
      } catch (e0) {}
      return _xo.apply(this, arguments);
    };
  } catch (e1) {}


  /* 4.37.1 perf (Tizen 2.4 only): debounce poster/backdrop loads while the user is pressing keys,
     so image decoding does not stall focus movement. Images are held briefly and released once
     no key has arrived for 140 ms (or after 700 ms at most). Layout is unchanged. */
  try {
    var proto = G.HTMLImageElement && G.HTMLImageElement.prototype;
    var desc = proto && G.Object.getOwnPropertyDescriptor && Object.getOwnPropertyDescriptor(proto, "src");
    if (desc && desc.set && desc.get) {
      var Q = [], lastKey = 0, timer = null, firstHold = 0, held = 0, released = 0;
      var now = function () { return Date.now(); };
      var flush = function () {
        timer = null;
        var t = now();
        if (t - lastKey < 140 && t - firstHold < 700) { timer = setTimeout(flush, 60); return; }
        var batch = Q; Q = [];
        for (var i = 0; i < batch.length; i++) {
          var im = batch[i];
          try { if (im._nfWant && im._nfWant !== desc.get.call(im) && im.parentNode) { desc.set.call(im, im._nfWant); released++; } } catch (e) {}
          im._nfPend = false;
        }
      };
      G.addEventListener("keydown", function () { lastKey = now(); }, true);
      Object.defineProperty(proto, "src", {
        configurable: true, enumerable: desc.enumerable,
        get: function () { return this._nfPend && this._nfWant ? this._nfWant : desc.get.call(this); },
        set: function (v) {
          var id = this.id || "";
          var t = now();
          // only delay while keys are being pressed; logos/avatars and immediate loads pass through
          if (t - lastKey < 140 && id !== "nav-av" && /^https?:/i.test(String(v))) {
            this._nfWant = String(v);
            if (!this._nfPend) { this._nfPend = true; Q.push(this); held++; }
            if (!Q.length) Q.push(this);
            if (timer === null) { firstHold = t; timer = setTimeout(flush, 60); }
            return;
          }
          this._nfPend = false; this._nfWant = null;
          return desc.set.call(this, v);
        }
      });
      G.NF_T24_IMGQ = function () { return { held: held, released: released, queued: Q.length }; };
    }
  } catch (eImg) {}

  /* 4.37.1: key latency. Per key: handler time (sync keydown dispatch, measured at the end of the event via setTimeout 0)
     and key-to-paint (until the frame after). Reports avg/max of the last 10 keys plus the slowest handler to /diag. */
  try {
    var KL = { n: 0, hs: [], ps: [], slow: "", slowMs: 0, t0: 0, h: -1, p: -1, pend: 0 };
    G.NF_T24_KEYS = KL;
    var nowMs = function () { return (G.performance && performance.now) ? performance.now() : Date.now(); };
    var report = function () {
      if (KL.hs.length < 10) return;
      var ah = 0, mh = 0, ap = 0, mp = 0, i;
      for (i = 0; i < KL.hs.length; i++) { ah += KL.hs[i]; if (KL.hs[i] > mh) mh = KL.hs[i]; }
      for (i = 0; i < KL.ps.length; i++) { ap += KL.ps[i]; if (KL.ps[i] > mp) mp = KL.ps[i]; }
      _t24Diag("keys n=" + KL.n + " handler avg=" + Math.round(ah / KL.hs.length) + "ms max=" + Math.round(mh) + "ms paint avg=" + Math.round(ap / KL.ps.length) + "ms max=" + Math.round(mp) + "ms slow=" + KL.slow);
      KL.hs = []; KL.ps = []; KL.slow = ""; KL.slowMs = 0;
    };
    G.addEventListener("keydown", function (e) {
      var t0 = nowMs(); KL.t0 = t0; KL.h = -1; KL.p = -1; KL.pend = 2; KL.n++;
      var code = e.keyCode;
      setTimeout(function () {
        var h = nowMs() - t0; KL.hs.push(h);
        if (h > KL.slowMs) { KL.slowMs = h; KL.slow = String(code) + "@" + ((G.V && V.view) || "?") + "/" + ((G.V && V.zone) || "?"); }
        if (--KL.pend === 0) report();
      }, 0);
      var paint = function () {
        KL.ps.push(nowMs() - t0);
        if (--KL.pend === 0) report();
      };
      if (G.requestAnimationFrame) G.requestAnimationFrame(function () { setTimeout(paint, 0); });
      else setTimeout(paint, 16);
    }, true);
  } catch (e2) {}

  /* 4.37.1: playback start timing on Tizen 2.4: from startPlayback until the clock first moves, plus AVPlay state. */
  try {
    var PBW = { t0: 0, title: "", done: true, timer: null };
    var hookPlay = function () {
      if (typeof G.startPlayback !== "function" || G.startPlayback._t24) return;
      var orig = G.startPlayback;
      var wrapped = function () {
        var r = orig.apply(this, arguments);
        try {
          PBW.t0 = Date.now(); PBW.done = false; PBW.title = String((G.P && P.title) || "").slice(0, 40);
          _t24Diag("play-open " + PBW.title + " vod=" + !!(G.P && P.vod) + " url=" + String((G.P && P.urls && P.urls[0]) || "").replace(/\/(movie|series|live)\/[^\/]+\/[^\/]+\//, "/$1/*/*/").replace(/^https?:\/\/[^\/]+/, "").slice(-60));
          clearInterval(PBW.timer);
          PBW.timer = setInterval(function () {
            try {
              if (!G.P || !P.open) { clearInterval(PBW.timer); if (!PBW.done) { PBW.done = true; _t24Diag("play-closed-before-start " + PBW.title + " after " + (Date.now() - PBW.t0) + "ms"); } return; }
              var st = "", t = 0;
              try { if (P.useAV && G.webapis && webapis.avplay) { st = webapis.avplay.getState(); t = webapis.avplay.getCurrentTime() || 0; } else { var v = document.getElementById("video"); st = v.paused ? "PAUSED" : "PLAYING"; t = v.currentTime * 1000; } } catch (eS) { st = "err"; }
              if (t > 0) { PBW.done = true; clearInterval(PBW.timer); _t24Diag("play-started " + PBW.title + " in " + (Date.now() - PBW.t0) + "ms state=" + st + " av=" + !!P.useAV); }
              else if (Date.now() - PBW.t0 > 90000) { PBW.done = true; clearInterval(PBW.timer); _t24Diag("play-nostart " + PBW.title + " 90s state=" + st + " started=" + !!P.started); }
            } catch (eT) { clearInterval(PBW.timer); }
          }, 500);
        } catch (eP) {}
        return r;
      };
      wrapped._t24 = true;
      G.startPlayback = wrapped;
    };
    hookPlay();
    setTimeout(hookPlay, 3000);
  } catch (e3) {}

  /* 4.37.0: Tizen 2.4 boot + error diagnostic beacon to local proxy /diag */
  function _t24Diag(msg) {
    try {
      var L = (G.NF_CONFIG && G.NF_CONFIG.proxyUrls && G.NF_CONFIG.proxyUrls.length) ? G.NF_CONFIG.proxyUrls : ["http://192.168.1.70:8765"];
      var u = L[0];
      for (var q = 0; q < L.length; q++) if (String(L[q]).indexOf("192.168.1.70") >= 0) u = L[q];   // 4.37.1: proxyUrls[0] (192.168.1.84) is unreachable, so beacons never arrived
      var x = new XMLHttpRequest();
      x.open("POST", String(u).replace(/\/+$/, "") + "/diag", true);
      try { x.timeout = 3000; } catch (eT) {}
      x.setRequestHeader("Content-Type", "text/plain");
      x.send("t24 " + String(msg).slice(0, 260));
    } catch (e) {}
  }
  G._t24Diag = _t24Diag;
  try {
    var _prevErr = G.onerror;
    G.onerror = function (msg, src, line, col) {
      _t24Diag("js-error " + (src ? String(src).split("/").pop() : "?") + ":" + line + ":" + (col || 0) + " " + msg);
      if (typeof _prevErr === "function") return _prevErr.apply(this, arguments);
    };
    setTimeout(function () {
      try {
        var pn = (G.profiles && G.profiles.list) ? G.profiles.list.map(function (p) { return p.name; }).join("/") : "none";
        var lp = G.document && G.document.documentElement && G.document.documentElement.className.indexOf("nf-lowpower") >= 0;
        var mv = (G.CAT && G.CAT.movies) ? G.CAT.movies.length : -1;
        var lv = (G.CH && G.CH.all) ? G.CH.all.length : -1;
        _t24Diag("boot ua=" + String(navigator.userAgent || "").slice(0, 70) + " dev=" + (G.NF437 ? G.NF437.dev : "?") + " lp=" + lp + " prof=" + pn + " mv=" + mv + " lv=" + lv);
      } catch (e2) { _t24Diag("boot-chk-err " + e2); }
      try {
        var act = (G.PF && G.PF.name) || "?";
        var kids = (G.PD && G.PD.st && G.PD.st.kids === true);
        var tabs = G.document.querySelectorAll("#tabs .tab"), tops = {}, sameRow = true, t0 = null;
        for (var i = 0; i < tabs.length; i++) { var rr = tabs[i].getBoundingClientRect(); if (t0 === null) t0 = Math.round(rr.top); if (Math.abs(Math.round(rr.top) - t0) > 4) sameRow = false; }
        var flexOk = false; try { flexOk = G.CSS && CSS.supports ? (CSS.supports("display", "-webkit-flex") || CSS.supports("display", "flex")) : false; } catch (e3) {}
        _t24Diag("state active=" + act + " kids=" + kids + " navOneRow=" + sameRow + " tabs=" + tabs.length + " flex=" + flexOk);
      } catch (e4) { _t24Diag("state-err " + e4); }
    }, 12000);
  } catch (e) {}

  /* 4.37.2: measure Jake TV download speed from the home proxy spool, independent of AVPlay. */
  try {
    setTimeout(function () {
      try {
        if (typeof P !== "undefined" && P && P.open) { _t24Diag("t24-speed skip playback-open"); return; }
        if (typeof base !== "function" || typeof cred !== "function" || typeof pxHost !== "function") { _t24Diag("t24-speed skip no-url"); return; }
        var host = pxHost();
        if (!host) { _t24Diag("t24-speed skip no-proxy"); return; }
        var url = host + "/series/" + cred() + "/2114203.mkv?nfdev=jake";
        var x = new XMLHttpRequest();
        x.open("GET", url, true);
        try { x.responseType = "arraybuffer"; } catch (eR) {}
        x.setRequestHeader("Range", "bytes=0-20971519");
        var t0 = Date.now();
        x.onload = function () {
          var dt = Math.max(1, Date.now() - t0);
          var n = 0;
          try { n = x.response && x.response.byteLength ? x.response.byteLength : (x.responseText ? x.responseText.length : 0); } catch (eN) {}
          var mbps = (n / 1048576) / (dt / 1000);
          _t24Diag("t24-speed status=" + x.status + " bytes=" + n + " ms=" + dt + " MBps=" + mbps.toFixed(2));
        };
        x.onerror = function () { _t24Diag("t24-speed error"); };
        x.ontimeout = function () { _t24Diag("t24-speed timeout"); };
        try { x.timeout = 60000; } catch (eT) {}
        x.send();
      } catch (eS) { _t24Diag("t24-speed ex " + eS); }
    }, 18000);
  } catch (eSp) {}

  /* 4.37.2: report text overflow and overlapping text boxes on the current screen. */
  try {
    var scanN = 0;
    var scan = function () {
      scanN++;
      try {
        function hidden(el) {
          while (el && el !== document.body) {
            var s = G.getComputedStyle ? getComputedStyle(el) : el.style;
            if (s && (s.display === "none" || s.visibility === "hidden")) return true;
            el = el.parentNode;
          }
          return false;
        }
        var nodes = [], all = document.body.getElementsByTagName("*"), i, j;
        for (i = 0; i < all.length; i++) {
          var el = all[i], txt = "", c;
          for (c = el.firstChild; c; c = c.nextSibling) if (c.nodeType === 3) txt += c.nodeValue;
          txt = txt.replace(/\s+/g, " ").replace(/^ | $/g, "");
          if (!txt || hidden(el)) continue;
          var r = el.getBoundingClientRect();
          if (r.width < 2 || r.height < 2 || r.bottom < 0 || r.top > 1080) continue;
          nodes.push({ el: el, txt: txt.slice(0, 28), r: r });
        }
        var ov = [], hits = [];
        for (i = 0; i < nodes.length; i++) {
          var n = nodes[i];
          if (n.el.scrollWidth > n.el.clientWidth + 3 || n.el.scrollHeight > n.el.clientHeight + 4) {
            var cs = getComputedStyle(n.el);
            ov.push(n.txt + " sw" + n.el.scrollWidth + "/cw" + n.el.clientWidth + " sh" + n.el.scrollHeight + "/ch" + n.el.clientHeight + " clamp" + (cs.webkitLineClamp || cs.getPropertyValue("-webkit-line-clamp") || "-"));
          }
        }
        for (i = 0; i < nodes.length; i++) for (j = i + 1; j < nodes.length; j++) {
          var a = nodes[i], b = nodes[j];
          if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
          var x = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left);
          var y = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
          if (x > 6 && y > 6) hits.push(a.txt + " <> " + b.txt + " " + Math.round(x) + "x" + Math.round(y));
        }
        var view = (typeof V !== "undefined" && V && V.view) ? V.view : "?";
        _t24Diag("t24-ui view=" + view + " texts=" + nodes.length + " overflow=" + ov.length + " hits=" + hits.length + " | " + ov.slice(0, 4).join(" ; ") + " || " + hits.slice(0, 5).join(" ; "));
      } catch (eU) { _t24Diag("t24-ui err " + eU); }
      if (scanN < 40) setTimeout(scan, 8000);
    };
    setTimeout(scan, 16000);
  } catch (eSc) {}


  try {
    var lastClock = -1, playSeen = 0;
    setInterval(function () {
      try {
        if (typeof P === "undefined" || !P || !P.open) { lastClock = -1; return; }
        var st = "", t = 0;
        try { if (P.useAV && G.webapis && webapis.avplay) { st = webapis.avplay.getState(); t = webapis.avplay.getCurrentTime() || 0; } } catch (e1) { st = "err"; }
        playSeen++;
        if (playSeen % 4 === 1 || t !== lastClock) {
          _t24Diag("t24-clock t=" + Math.round(t/1000) + "s state=" + st + " started=" + !!P.started + " vod=" + !!P.vod + " " + String(P.title || "").slice(0, 36));
        }
        lastClock = t;
      } catch (e2) {}
    }, 2000);
  } catch (e3) {}
})(typeof window !== "undefined" ? window : this);
