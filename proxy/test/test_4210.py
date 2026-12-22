"""4.21.0 tests: download-ahead queue (/dl/*) - full download past per-title spool_mb, complete playback & seeking
from disk with zero provider opens, no credentials on disk, waiting while TV plays, yielding immediately when TV
starts playback and resuming from saved byte offset, channel checker does not compete, persistence across restarts
and retention past 6 h expiry, storage cap failure reporting, cancel/remove, version 4.21.0.
Usage: python3 test_4210.py [path/to/nfproxy.py]"""
import json, os, re, shutil, socket, socketserver, subprocess, sys, threading, time, urllib.request, http.server

D = os.path.dirname(os.path.abspath(__file__))
PX = sys.argv[1] if len(sys.argv) > 1 else os.path.dirname(D) + "/nfproxy.py"
MB = 1048576
PP, PX_PORT = 9985, 9986
TMP = "/tmp/nf4210"
SECRET_U = "supersecretuser99"
SECRET_P = "supersecretpass99"

F = {
    "opens": [], "rate": 0, "sizes": {"1": 24 * MB, "2": 28 * MB, "3": 16 * MB, "4": 64 * MB, "5": 12 * MB},
    "cur": 0, "max_cur": 0, "live_probes": 0, "lock": threading.Lock()
}

def fb(off, n): return bytes(((off + i) * 7) & 255 for i in range(n))
CH = {}
def chunk(off, n):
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
        m_live = re.search(r"/live/[^/]+/[^/]+/(\d+)\.ts$", p)
        if m_live:
            with F["lock"]:
                F["cur"] += 1; F["max_cur"] = max(F["max_cur"], F["cur"]); F["live_probes"] += 1
            try:
                s.send_response(200); s.send_header("Content-Type", "video/mp2t"); s.send_header("Connection", "close"); s.end_headers()
                pk = b"\x47" + bytes(187); t0 = time.time()
                while time.time() - t0 < 20:
                    s.wfile.write(pk * 133); s.wfile.flush(); time.sleep(0.1)
            except Exception: pass
            finally:
                with F["lock"]: F["cur"] -= 1
            return
        m = re.search(r"/(movie|series)/[^/]+/[^/]+/(\d+)\.mkv$", p)
        if not m:
            s.send_response(404); s.send_header("Content-Length", "0"); s.end_headers(); return
        kind, tid = m.group(1), m.group(2)
        if tid not in F["sizes"]:
            s.send_response(404); s.send_header("Content-Length", "0"); s.end_headers(); return
        size = F["sizes"][tid]
        rg = re.match(r"bytes=(\d+)-", s.headers.get("Range", ""))
        off = int(rg.group(1)) if rg else 0
        with F["lock"]:
            F["cur"] += 1; F["max_cur"] = max(F["max_cur"], F["cur"])
            F["opens"].append((kind, tid, off))
        try:
            s.send_response(206 if rg else 200)
            if rg: s.send_header("Content-Range", "bytes %d-%d/%d" % (off, size - 1, size))
            s.send_header("Content-Type", "video/x-matroska")
            s.send_header("Content-Length", str(size - off))
            s.send_header("Connection", "close"); s.end_headers()
            pos = off
            while pos < size:
                k = min(128 * 1024, size - pos)
                s.wfile.write(chunk(pos, k)); s.wfile.flush(); pos += k
                if F["rate"]: time.sleep(k / F["rate"])
        except Exception:
            pass
        finally:
            with F["lock"]: F["cur"] -= 1

socketserver.ThreadingTCPServer.allow_reuse_address = True
class TS(socketserver.ThreadingMixIn, http.server.HTTPServer): daemon_threads = True
srv = TS(("127.0.0.1", PP), H)
threading.Thread(target=srv.serve_forever, daemon=True).start()

def req(path, body=None, t=10):
    url = "http://127.0.0.1:%d%s" % (PX_PORT, path)
    if body is not None:
        r = urllib.request.Request(url, data=json.dumps(body).encode(), headers={"Content-Type": "application/json"}, method="POST")
    else:
        r = urllib.request.Request(url)
    return json.loads(urllib.request.urlopen(r, timeout=t).read().decode())

def st(): return req("/status")
def dl_list(): return req("/dl/list")

procs = []
LOGF = TMP + "/proxy4210.log"
def start(**env):
    stop()
    e = dict(os.environ, NF_UPSTREAM="http://127.0.0.1:%d" % PP, NF_PORT=str(PX_PORT), NF_GAP="0.25", NF_OPEN_GAP="0.1",
             NF_SPOOL_DIR=TMP + "/spool", NF_SPOOL_MIN_FREE_MB="1", NF_DL_QUIET="1.5", NF_VOD_IDLE="1.5",
             NF_CHK_FILE=TMP + "/deadch.json", NF_CHK_NIGHT="0-0", NF_RATE_WIN="3", NF_BACKUP_DIR=TMP + "/bk")
    e.update({k: str(v) for k, v in env.items()})
    p = subprocess.Popen([sys.executable, PX], env=e, stdout=open(LOGF, "a"), stderr=subprocess.STDOUT)
    procs.append(p)
    for _ in range(30):
        try:
            urllib.request.urlopen("http://127.0.0.1:%d/health" % PX_PORT, timeout=1).read(); break
        except Exception: time.sleep(0.15)
    return p

def stop():
    while procs:
        p = procs.pop(); p.terminate()
        try: p.wait(timeout=5)
        except Exception: p.kill(); p.wait()

class Client:
    def __init__(self, kind, tid, off, end=None):
        self.s = socket.create_connection(("127.0.0.1", PX_PORT)); self.off = off
        rng = "bytes=%d-%s" % (off, "" if end is None else str(end))
        self.s.sendall(("GET /%s/%s/%s/%s.mkv HTTP/1.1\r\nHost: x\r\nRange: %s\r\n\r\n" % (kind, SECRET_U, SECRET_P, tid, rng)).encode())
        self.s.settimeout(1); self.buf = b""; self.hdr = None
    def read(self, n, secs):
        t0 = time.time()
        while (self.hdr is None or len(self.buf) < n) and time.time() - t0 < secs:
            try: d = self.s.recv(1 << 20)
            except socket.timeout: continue
            if not d: break
            self.buf += d
            if self.hdr is None and b"\r\n\r\n" in self.buf: self.hdr, self.buf = self.buf.split(b"\r\n\r\n", 1)
        return len(self.buf)
    def ok(self): return len(self.buf) > 0 and all(self.buf[i] == ((self.off + i) * 7) & 255 for i in range(0, len(self.buf), 4099))
    def close(self):
        try: self.s.close()
        except Exception: pass

allok = True
def chk(name, cond, info=""):
    global allok
    allok = allok and bool(cond)
    print(("PASS " if cond else "FAIL ") + name, info, flush=True)

shutil.rmtree(TMP, ignore_errors=True); os.makedirs(TMP)
try:
    # T1: Queue & full download larger than NF_SPOOL_MB (10 MB per-title limit, 24 MB movie)
    start(NF_SPOOL_MB=10, NF_SPOOL_CAP_MB=120, NF_SPOOL_RAM_MB=4, NF_VOD_AHEAD_MB=2)
    F["opens"].clear(); F["rate"] = 0; F["max_cur"] = 0
    r = req("/dl/add", {"kind": "movie", "sid": "1", "ext": "mkv", "title": "Krampus", "u": SECRET_U, "p": SECRET_P})
    chk("T1a /dl/add queues movie", r.get("ok") and r["item"]["title"] == "Krampus", r.get("item", {}).get("state"))
    t0 = time.time(); it1 = None
    while time.time() - t0 < 15:
        L = dl_list()
        it1 = next((x for x in L["items"] if x["sid"] == "1"), None)
        if it1 and it1["state"] == "ready": break
        time.sleep(0.25)
    chk("T1b downloads full 24 MB (> 10 MB per-title spool_mb) to ready", it1 and it1["state"] == "ready" and it1["bytes"] == 24 * MB and it1["pct"] == 100.0, it1 and (it1["state"], it1["bytes"], it1["pct"]))

    # T2: Complete playback from disk + seeking, ZERO provider opens
    opens_before = len(F["opens"])
    c0 = Client("movie", "1", 0, 2 * MB - 1); n0 = c0.read(2 * MB, 5)
    c1 = Client("movie", "1", 12 * MB, 14 * MB - 1); n1 = c1.read(2 * MB, 5)
    c2 = Client("movie", "1", 23 * MB, 24 * MB - 1); n2 = c2.read(1 * MB, 5)
    c0.close(); c1.close(); c2.close()
    chk("T2 complete playback + seeks served from disk with ZERO provider opens",
        n0 == 2 * MB and c0.ok() and n1 == 2 * MB and c1.ok() and n2 == 1 * MB and c2.ok() and len(F["opens"]) == opens_before,
        (n0, n1, n2, len(F["opens"]) - opens_before))

    # T3: No credentials in spool files, downloads.json, or logs
    leaked = []
    for root, _, files in os.walk(TMP):
        for fn in files:
            if SECRET_U in fn or SECRET_P in fn: leaked.append("filename:" + fn)
            if fn.endswith((".json", ".log")):
                txt = open(os.path.join(root, fn), errors="ignore").read()
                if SECRET_U in txt or SECRET_P in txt: leaked.append("content:" + fn)
    chk("T3 no provider credentials in spool filenames, queue json, or logs", not leaked, leaked)

    # Wait for VOD idle close
    time.sleep(3.5)

    # T4: Waiting while TV playback uses the connection; never > 1 concurrent connection
    F["rate"] = 4 * MB; F["max_cur"] = 0
    tv = Client("movie", "3", 0); tv.read(1 * MB, 5)
    req("/dl/add", {"kind": "series", "sid": "5", "ext": "mkv", "title": "Show Ep 5", "subtitle": "S1:E5", "u": SECRET_U, "p": SECRET_P})
    time.sleep(1.5)
    it5 = next((x for x in dl_list()["items"] if x["sid"] == "5"), None)
    chk("T4 queued download waits while TV is playing", it5 and it5["state"] == "waiting" and it5["bytes"] == 0, it5 and (it5["state"], it5["note"], it5["bytes"]))
    tv.close()
    # Wait for TV idle close + dl_quiet -> ep 5 finishes
    t0 = time.time()
    while time.time() - t0 < 20:
        it5 = next((x for x in dl_list()["items"] if x["sid"] == "5"), None)
        if it5 and it5["state"] == "ready": break
        time.sleep(0.3)
    chk("T4b waiting download starts & completes once TV stops", it5 and it5["state"] == "ready" and F["max_cur"] <= 1, (it5 and it5["state"], "max_cur=", F["max_cur"]))

    # T5: Yielding immediately when TV starts playback, then resuming from saved byte offset
    F["rate"] = 6 * MB; F["opens"].clear(); F["max_cur"] = 0
    req("/dl/add", {"kind": "movie", "sid": "2", "ext": "mkv", "title": "Bad Santa", "u": SECRET_U, "p": SECRET_P})
    # Wait until movie 2 is downloading and has some bytes
    t0 = time.time(); mid_bytes = 0
    while time.time() - t0 < 10:
        it2 = next((x for x in dl_list()["items"] if x["sid"] == "2"), None)
        if it2 and it2["state"] == "downloading" and it2["bytes"] >= 4 * MB:
            mid_bytes = it2["bytes"]; break
        time.sleep(0.15)
    chk("T5a background download actively downloading with progress", mid_bytes >= 4 * MB, round(mid_bytes / MB, 1))
    # Also trigger channel checker while downloading to verify it does not compete!
    F["live_probes"] = 0
    req("/chk/ids", {"ids": [101, 102], "u": SECRET_U, "p": SECRET_P, "scan": True, "quiet": 0.1})
    # Now start TV playback -> background download must yield immediately
    tv2 = Client("movie", "3", 0); n_tv2 = tv2.read(1 * MB, 6)
    time.sleep(0.5)
    it2_paused = next((x for x in dl_list()["items"] if x["sid"] == "2"), None)
    chk("T5b TV playback preempts background download immediately (max 1 connection)",
        n_tv2 >= 1 * MB and it2_paused and it2_paused["state"] == "waiting" and F["max_cur"] <= 1,
        (n_tv2, it2_paused and it2_paused["state"], "max_cur=", F["max_cur"]))
    chk("T5c channel checker did not compete while download-ahead was active/queued", F["live_probes"] == 0, F["live_probes"])
    tv2.close()
    # Wait for resume & completion
    F["rate"] = 0
    t0 = time.time()
    while time.time() - t0 < 20:
        it2 = next((x for x in dl_list()["items"] if x["sid"] == "2"), None)
        if it2 and it2["state"] == "ready": break
        time.sleep(0.25)
    opens_2 = [o for k, tid, o in F["opens"] if tid == "2"]
    chk("T5d resumes from saved byte position (not 0) and completes to ready",
        it2 and it2["state"] == "ready" and len(opens_2) >= 2 and opens_2[-1] > 0 and F["max_cur"] <= 1,
        (it2 and it2["state"], [round(o / MB, 1) for o in opens_2], "max_cur=", F["max_cur"]))

    # T6: Persistence across restart & retention past 6-hour expiry
    # Backdate movie 1's spool .json timestamp by 24 hours
    k1 = it1["key"]
    mf1 = os.path.join(TMP, "spool", k1 + ".json")
    m1 = json.load(open(mf1)); m1["t"] = time.time() - 24 * 3600
    json.dump(m1, open(mf1, "w"))
    stop()
    start(NF_SPOOL_MB=10, NF_SPOOL_CAP_MB=120, NF_SPOOL_KEEP_H=6, NF_VOD_IDLE=1.5)
    L_after = dl_list()
    it1_after = next((x for x in L_after["items"] if x["sid"] == "1"), None)
    opens_before = len(F["opens"])
    c_pers = Client("movie", "1", 5 * MB, 6 * MB - 1); n_pers = c_pers.read(1 * MB, 5); c_pers.close()
    chk("T6 persistence across restart & retention past 6 h (still ready, plays from disk with 0 opens)",
        L_after["ready_count"] == 3 and it1_after and it1_after["state"] == "ready" and n_pers == 1 * MB and c_pers.ok() and len(F["opens"]) == opens_before,
        (L_after["ready_count"], it1_after and it1_after["state"], n_pers, len(F["opens"]) - opens_before))

    # T7: Size / storage cap enforcement (movie 4 is 64 MB, cap is 80 MB with ~64 MB already used -> cannot fit)
    stop()
    start(NF_SPOOL_MB=10, NF_SPOOL_CAP_MB=80, NF_VOD_IDLE=1.5)
    req("/dl/add", {"kind": "movie", "sid": "4", "ext": "mkv", "title": "Huge 4K Movie", "u": SECRET_U, "p": SECRET_P})
    t0 = time.time(); it4 = None
    while time.time() - t0 < 10:
        it4 = next((x for x in dl_list()["items"] if x["sid"] == "4"), None)
        if it4 and it4["state"] == "failed": break
        time.sleep(0.25)
    chk("T7 title exceeding storage cap fails cleanly with clear message",
        it4 and it4["state"] == "failed" and ("cap" in it4["error"].lower() or "exceeds" in it4["error"].lower()),
        it4 and (it4["state"], it4["error"]))

    # T8: Cancel / remove frees spool files
    rc = req("/dl/cancel", {"key": k1})
    L_rem = dl_list()
    chk("T8 /dl/cancel removes item from list and deletes spool data",
        rc.get("ok") and rc.get("removed") and not any(x["key"] == k1 for x in L_rem["items"]) and not os.path.exists(os.path.join(TMP, "spool", k1 + ".dat")),
        (rc, os.path.exists(os.path.join(TMP, "spool", k1 + ".dat"))))

    # T9: Version 4.21.0 and dl block in /status
    s = st()
    chk("T9 version 4.21.0 and dl summary in /status", s.get("version") == "4.21.0" and isinstance(s.get("dl"), dict) and s["dl"].get("ready") == 2, (s.get("version"), s.get("dl")))

finally:
    stop(); srv.shutdown()

print("PASS" if allok else "FAIL")
sys.exit(0 if allok else 1)
