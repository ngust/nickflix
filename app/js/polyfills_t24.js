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

  /* 4.37.0: Tizen 2.4 boot + error diagnostic beacon to local proxy /diag */
  function _t24Diag(msg) {
    try {
      var u = (G.NF_CONFIG && G.NF_CONFIG.proxyUrls && G.NF_CONFIG.proxyUrls[0]) || "http://192.168.1.70:8765";
      var x = new XMLHttpRequest();
      x.open("POST", String(u).replace(/\/+$/, "") + "/diag", true);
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
    }, 6000);
  } catch (e) {}
})(typeof window !== "undefined" ? window : this);
