"""4.20.0 tests: disk spool (fills far past the RAM window while the TV does not read, jumps into spooled bytes need no provider
reopen, resume after the idle close continues after the spooled bytes, oldest-first eviction, RAM fallback when the spool cannot be used),
outage backoff (the title survives a provider outage and /status says outage), missing title answered 404 + X-NF-Missing at once,
/status VOD telemetry (state, ahead_s, ratio, stored_mb, paced), live: a stream that ends after a short burst is learned as dead while
watched and fails the checker. Usage: python3 test_4200.py [path/to/nfproxy.py]"""
import json, os, shutil, socket, subprocess, sys, threading, time, urllib.request, http.server, socketserver, re
D = os.path.dirname(os.path.abspath(__file__)); PX = sys.argv[1] if len(sys.argv) > 1 else os.path.dirname(D) + "/nfproxy.py"
MB = 1048576; PP, PX_PORT = 9981, 9982; TMP = "/tmp/nf4200"
F = {"opens": [], "rate": 0, "down_until": 0.0, "sizes": {"1": 64 * MB, "2": 48 * MB, "3": 48 * MB, "4": 48 * MB, "5": 32 * MB}, "live_cur": 0, "live_max": 0}
def fb(off, n): return bytes(((off + i) * 7) & 255 for i in range(n))
CH = {}
def chunk(off, n):   # cached pattern blocks (the pattern repeats every 256 bytes)
    k = off % 256; b = CH.get(n)
    if b is None: b = CH[n] = fb(0, n + 256)
    return b[k:k + n]
class H(http.server.BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    def log_message(s, *a): pass
    def do_GET(s):
        p = s.path
        if "player_api.php" in p:
            b = json.dumps({"user_info": {"auth": 1, "status": "Active", "active_cons": "0", "max_connections": "1"}}).encode()
            s.send_response(200); s.send_header("Content-Length", str(len(b))); s.send_header("Connection", "close"); s.end_headers(); s.wfile.write(b); return
        m = re.search(r"/live/[^/]+/[^/]+/(\d+)\.ts$", p)
        if m:
            sid = int(m.group(1)); F["live_cur"] += 1; F["live_max"] = max(F["live_max"], F["live_cur"])
            try:
                s.send_response(200); s.send_header("Content-Type", "video/mp2t"); s.send_header("Connection", "close"); s.end_headers()
                pk = b"\x47" + bytes(187); t0 = time.time()
                if sid == 555:   # burst of ~300 KB, then the stream ends
                    s.wfile.write(pk * 1600); s.wfile.flush(); time.sleep(0.2); return
                while time.time() - t0 < 30:
                    s.wfile.write(pk * 133); s.wfile.flush(); time.sleep(0.1)
            except Exception: pass
            finally: F["live_cur"] -= 1
            return
        m = re.search(r"/movie/[^/]+/[^/]+/(\d+)\.mkv$", p)
        if not m: s.send_response(404); s.send_header("Content-Length", "0"); s.end_headers(); return
        tid = m.group(1)
        if tid == "99":   # the provider has no file: 200 + 5 bytes
            F["opens"].append(("99", 0)); s.close_connection = True; s.wfile.write(b"HTTP/1.1 200 OK\r\nConnection: close\r\n\r\nerror"); return
        size = F["sizes"][tid]; rg = re.match(r"bytes=(\d+)-", s.headers.get("Range", "")); off = int(rg.group(1)) if rg else 0
        F["opens"].append((tid, off))
        if time.time() < F["down_until"]: s.close_connection = True; s.wfile.write(b"HTTP/1.1 503 Down\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"); return
        s.send_response(206 if rg else 200)
        if rg: s.send_header("Content-Range", "bytes %d-%d/%d" % (off, size - 1, size))
        s.send_header("Content-Type", "video/x-matroska"); s.send_header("Content-Length", str(size - off)); s.send_header("Connection", "close"); s.end_headers()
        pos = off
        try:
            while pos < size:
                if time.time() < F["down_until"]: return   # outage: cut the connection
                k = min(256 * 1024, size - pos); s.wfile.write(chunk(pos, k)); pos += k
                if F["rate"]: time.sleep(k / F["rate"])
        except Exception: pass
socketserver.ThreadingTCPServer.allow_reuse_address = True
class TS(socketserver.ThreadingMixIn, http.server.HTTPServer): daemon_threads = True
srv = TS(("127.0.0.1", PP), H); threading.Thread(target=srv.serve_forever, daemon=True).start()
def get(path, t=5): return urllib.request.urlopen("http://127.0.0.1:%d%s" % (PX_PORT, path), timeout=t).read()
def st(): return json.loads(get("/status"))
procs = []
def start(**env):
    stop()
    e = dict(os.environ, NF_UPSTREAM="http://127.0.0.1:%d" % PP, NF_PORT=str(PX_PORT), NF_GAP="0.2", NF_OPEN_GAP="0.1", NF_SPOOL_DIR=TMP + "/spool", NF_SPOOL_MIN_FREE_MB="1",
             NF_CHK_FILE=TMP + "/deadch.json", NF_CHK_NIGHT="0-0", NF_RATE_WIN="3", NF_BACKUP_DIR=TMP + "/bk")
    e.update({k: str(v) for k, v in env.items()})
    p = subprocess.Popen([sys.executable, PX], env=e, stdout=open(D + "/proxy4200.log", "a"), stderr=subprocess.STDOUT); procs.append(p); time.sleep(1.0); return p
def stop():
    while procs: p = procs.pop(); p.terminate(); p.wait()
class Client:
    def __init__(self, tid, off):
        self.s = socket.create_connection(("127.0.0.1", PX_PORT)); self.off = off
        self.s.sendall(("GET /movie/u/p/%s.mkv HTTP/1.1\r\nHost: x\r\nRange: bytes=%d-\r\n\r\n" % (tid, off)).encode()); self.s.settimeout(1); self.buf = b""; self.hdr = None
    def read(self, n, secs):
        t0 = time.time()
        while (self.hdr is None or len(self.buf) < n) and time.time() - t0 < secs:
            try: d = self.s.recv(1 << 20)
            except socket.timeout: continue
            if not d: break
            self.buf += d
            if self.hdr is None and b"\r\n\r\n" in self.buf: self.hdr, self.buf = self.buf.split(b"\r\n\r\n", 1)
        return len(self.buf)
    def ok(self): return all(self.buf[i] == ((self.off + i) * 7) & 255 for i in range(0, len(self.buf), 4099))
    def close(self): self.s.close()
res = {}; allok = True
def chk(name, cond, info=""):
    global allok; allok = allok and bool(cond); res[name] = {"pass": bool(cond), "info": info}; print(("PASS " if cond else "FAIL ") + name, info, flush=True)
shutil.rmtree(TMP, ignore_errors=True); os.makedirs(TMP)
try:
    # T1-T3: spool fills while the TV does not read; jump inside the spool; resume after idle close
    start(NF_SPOOL_MB=40, NF_SPOOL_RAM_MB=4, NF_VOD_AHEAD_MB=2, NF_VOD_IDLE=2); F["opens"].clear()
    c = Client("1", 0); c.read(1 * MB, 10)
    t0 = time.time(); s0 = {}
    while time.time() - t0 < 20:
        s0 = st().get("vod") or {}
        if s0.get("stored_mb", 0) >= 38: break
        time.sleep(0.5)
    chk("T1 spool fills ~40 MB ahead while the TV is not reading (RAM window 2 MB)", s0.get("stored_mb", 0) >= 38 and s0.get("spool") is True, {k: s0.get(k) for k in ("stored_mb", "ahead_mb", "state", "window_mb")})
    chk("T1b state 'full' at the spool target", s0.get("state") == "full" or st()["vod"]["state"] == "full", st()["vod"]["state"])
    files = os.listdir(TMP + "/spool"); chk("T1c spool files have no credentials in their names", files and all(re.match(r"^[0-9a-f]{20}\.(dat|json)(\.tmp)?$", f) for f in files), files)
    meta = [json.load(open(TMP + "/spool/" + f)) for f in files if f.endswith(".json")]
    chk("T1d spool meta stores the redacted path only", meta and meta[0]["name"] == "/movie/*/*/1.mkv", meta and meta[0]["name"])
    n_open = len(F["opens"]); r0 = st()["vod_restarts"]
    c2 = Client("1", 30 * MB); n2 = c2.read(4 * MB, 10)
    chk("T2 jump 30 MB ahead into the spool: served, correct bytes, no provider reopen", n2 >= 4 * MB and c2.ok() and len(F["opens"]) == n_open and st()["vod_restarts"] == r0, (n2, c2.ok(), len(F["opens"]) - n_open))
    c2.close(); c.close(); time.sleep(5)
    chk("T3a idle close after the TV left", not st().get("vod"), "")
    n_open = len(F["opens"]); c3 = Client("1", 20 * MB); t = time.time(); n3 = c3.read(2 * MB, 10); dt = time.time() - t
    time.sleep(1.5); new = F["opens"][n_open:]
    chk("T3b resume after the idle close: served from disk at once, the provider continues after the spooled bytes", n3 >= 2 * MB and c3.ok() and dt < 3 and (all(o >= 38 * MB for _, o in new if _ == "1") if new else (st().get("vod") or {}).get("stored_mb", 0) >= 63.9), (n3, round(dt, 2), [round(o / MB, 1) for _, o in new], (st().get("vod") or {}).get("state")))
    c3.close()
    # T4 eviction: cap 100 MB, titles 1 (~40+ MB), 2, 3 (40 MB each) -> opening 4 evicts the oldest (1)
    stop(); start(NF_SPOOL_MB=40, NF_SPOOL_RAM_MB=4, NF_SPOOL_CAP_MB=100, NF_VOD_IDLE=1)
    keys = {}
    for tid in ("2", "3"):
        cc = Client(tid, 0); cc.read(MB, 10); t0 = time.time()
        while time.time() - t0 < 15 and (st().get("vod") or {}).get("stored_mb", 0) < 38: time.sleep(0.5)
        cc.close(); time.sleep(3)
    before = sorted(f for f in os.listdir(TMP + "/spool") if f.endswith(".dat"))
    cc = Client("4", 0); cc.read(MB, 10); time.sleep(1)
    after = sorted(f for f in os.listdir(TMP + "/spool") if f.endswith(".dat"))
    import hashlib
    k1 = hashlib.sha1(b"/movie/*/*/1.mkv").hexdigest()[:20] + ".dat"; k2 = hashlib.sha1(b"/movie/*/*/2.mkv").hexdigest()[:20] + ".dat"
    chk("T4 oldest spool evicted when the cap is reached, newer ones kept", k1 not in after and k2 in after and st()["spool"]["evicted"] >= 1, (len(before), len(after), st()["spool"]))
    cc.close()
    # T5 RAM fallback: spool dir unusable
    stop(); open(TMP + "/notadir", "w").write("x"); start(NF_SPOOL_DIR=TMP + "/notadir/spool", NF_VOD_AHEAD_MB=8)
    c5 = Client("5", 0); n5 = c5.read(20 * MB, 20); s5 = st()
    chk("T5 spool unusable -> RAM read-ahead as before (bytes correct, /status spool.ok false)", n5 >= 20 * MB and c5.ok() and s5["spool"]["ok"] is False and s5["vod"]["spool"] is False, (n5, s5["spool"]["err"]))
    c5.close()
    # T6 outage: provider down for 9 s mid-title; title survives, /status says outage
    stop(); start(NF_SPOOL_MB=6, NF_SPOOL_RAM_MB=2); F["rate"] = 4 * MB
    c6 = Client("5", 0); c6.read(8 * MB, 10); F["down_until"] = time.time() + 9; states = set(); t0 = time.time()
    while time.time() - t0 < 40 and len(c6.buf) < 32 * MB:
        c6.read(len(c6.buf) + 2 * MB, 0.5)
        v = st().get("vod") or {}; states.add(v.get("state"))
    chk("T6 provider outage of 9 s: whole title still delivered, correct bytes, state 'outage' seen", len(c6.buf) >= 32 * MB and c6.ok() and "outage" in states, (round(len(c6.buf) / MB, 1), sorted(x for x in states if x)))
    c6.close(); F["rate"] = 0
    # T7 missing title
    n_open = len(F["opens"]); c7 = Client("99", 0); t = time.time(); c7.read(1, 15); dt = time.time() - t; h7 = (c7.hdr or b"").decode()
    c7.close(); n_mid = len(F["opens"]); c8 = Client("99", 0); t = time.time(); c8.read(1, 5); dt2 = time.time() - t; h8 = (c8.hdr or b"").decode(); c8.close(); s7 = st()
    chk("T7 missing title: 404 + X-NF-Missing within a few s, retry answered at once without a provider open, listed in /status", h7.startswith("HTTP/1.1 404") and "X-NF-Missing: 1" in h7 and h8.startswith("HTTP/1.1 404") and dt2 < 1 and len(F["opens"]) == n_mid and "/movie/*/*/99.mkv" in s7.get("missing", []) and (s7.get("vod") or {}).get("state") == "missing", (h7.split("\r\n")[0], round(dt, 1), round(dt2, 2), n_mid - n_open, len(F["opens"]) - n_mid))
    # T8 telemetry while paced
    stop(); start(NF_SPOOL_MB=200); F["rate"] = int(1.0 * MB)
    c9 = Client("1", 0); t0 = time.time()
    while time.time() - t0 < 26: c9.read(len(c9.buf) + MB, 0.5)
    v = st()["vod"]
    chk("T8 /status telemetry: paced provider (speed ratio ~1) -> state 'paced', ratio, ahead_s, eta fields", v.get("state") == "paced" and v.get("ratio") is not None and 0.5 < v["ratio"] < 1.3 and "ahead_s" in v and "eta_s" in v and v.get("target_s") == 180, {k: v.get(k) for k in ("state", "ratio", "ahead_s", "eta_s", "bitrate_mbps", "stored_mb")})
    c9.close(); F["rate"] = 0
    # T9 live: burst-then-end channel learned dead while watched; checker fails it too
    stop(); start(NF_LIVE_LEARN_N=3, NF_CHK_SECS=1, NF_CHK_RETRY=1, NF_CHK_GAP=0.1, NF_CHK_QUIET=1)
    s = socket.create_connection(("127.0.0.1", PX_PORT)); s.sendall(b"GET /live/u/p/555.ts HTTP/1.1\r\nHost: x\r\n\r\n"); s.settimeout(1); t0 = time.time(); dead = []
    while time.time() - t0 < 25:
        try: s.recv(1 << 16)
        except socket.timeout: pass
        except OSError: break
        dead = json.loads(get("/chk/dead")).get("dead", [])
        if 555 in dead: break
    s.close()
    chk("T9 live channel whose stream ends after a short burst (3x while watched) is learned as dead", 555 in dead, dead)
    stop(); os.remove(TMP + "/deadch.json"); start(NF_CHK_SECS=1.5, NF_CHK_RETRY=1, NF_CHK_GAP=0.1, NF_CHK_QUIET=1); time.sleep(1)
    urllib.request.urlopen(urllib.request.Request("http://127.0.0.1:%d/chk/ids" % PX_PORT, data=json.dumps({"ids": [555, 556], "u": "u", "p": "p", "scan": 1, "quiet": 0}).encode(), method="POST", headers={"Content-Type": "application/json"}), timeout=5).read()
    t0 = time.time(); dd = {}
    while time.time() - t0 < 40:
        dd = json.loads(get("/chk/dead")); cs = json.loads(get("/chk/status"))["chk"]
        if 555 in dd.get("dead", []) and cs["state"] in ("idle", "stopped"): break
        time.sleep(0.5)
    chk("T10 checker: burst-then-end channel dead, a steady channel stays", 555 in dd.get("dead", []) and 556 not in dd.get("dead", []), (dd.get("dead"), json.loads(get("/chk/status"))["chk"]))
    chk("T11 never more than one provider live connection at once", F["live_max"] <= 1, F["live_max"])
    # T13 /vod/hold keeps a title open and filling after the TV closed its connection
    stop(); start(NF_SPOOL_MB=60, NF_VOD_IDLE=2); F["rate"] = 4 * MB
    c13 = Client("1", 0); c13.read(MB, 10); c13.close(); hj = json.loads(get("/vod/hold?s=10")); time.sleep(5); v13 = st().get("vod") or {}
    chk("T13 /vod/hold: title kept open past the idle close and still filling", hj.get("held") and v13 and v13.get("stored_mb", 0) > 15, (hj.get("held"), v13.get("stored_mb"), v13.get("state")))
    time.sleep(8); chk("T13b closed again after the hold ran out", not st().get("vod"), ""); F["rate"] = 0
    v = st(); chk("T12 version 4.20.0 and spool block in /status", v["version"] == "4.20.0" and "spool" in v and v["config"]["effective"]["outage_s"] == 900, v["spool"])
finally:
    stop(); srv.shutdown()
print("PASS" if allok else "FAIL"); sys.exit(0 if allok else 1)
