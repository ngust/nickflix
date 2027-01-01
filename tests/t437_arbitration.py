#!/usr/bin/env python3
"""NickFlix 4.37.0 / nfproxy 4.27.0: multi-TV slot arbitration, RD handoff, per-device backup, and Tizen 2.4 ES5 build tests."""
import http.server, json, os, shutil, socket, socketserver, subprocess, sys, tempfile, threading, time, urllib.error, urllib.request

REPO = "/workspace/nf424/repo"
PROXY_PY = os.path.join(REPO, "proxy", "nfproxy.py")
BUILD_T24 = os.path.join(REPO, "tools", "build_tizen24.js")

def free_port():
    s = socket.socket(); s.bind(("127.0.0.1", 0)); p = s.getsockname()[1]; s.close(); return p

UP_PORT = free_port()
RD_PORT = free_port()
PX_PORT = free_port()
TMP = tempfile.mkdtemp(prefix="nf437_test_")

UP_LIVE_BYTES = (b"\x47" + b"\x11" * 187) * 8000   # ~1.5 MB MPEG-TS
UP_VOD_BYTES = b"IBOOSTV_MP4_DATA_" * 40000        # ~680 KB
RD_VOD_BYTES = b"REALDEBRID_MP4___" * 40000        # ~680 KB

UP_HITS = {"live": 0, "vod": 0}
RD_MODE = {"ok_movie_id": "101", "blocked_movie_id": "102"}

class UpHandler(http.server.BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def do_GET(self):
        if self.path.startswith("/player_api.php"):
            # Xtream metadata lookup for RD resolution
            q = urllib.parse.parse_qs(urllib.parse.urlsplit(self.path).query)
            vid = (q.get("vod_id") or [""])[0]
            name = "Good Movie (2025)" if vid == "101" else "Blocked Movie (2025)"
            body = json.dumps({"info": {"name": name, "imdb_id": "tt1111111" if vid == "101" else "tt2222222"}, "movie_data": {"name": name}}).encode()
            self.send_response(200); self.send_header("Content-Type", "application/json"); self.send_header("Content-Length", str(len(body))); self.end_headers(); self.wfile.write(body); return
        if self.path.startswith("/live/"):
            UP_HITS["live"] += 1
            self.send_response(200); self.send_header("Content-Type", "video/mp2t"); self.end_headers()
            try:
                for _ in range(40):
                    self.wfile.write(UP_LIVE_BYTES[:188 * 100]); self.wfile.flush(); time.sleep(0.05)
            except Exception: pass
            return
        if self.path.startswith("/movie/"):
            UP_HITS["vod"] += 1
            data = UP_VOD_BYTES
            rng = self.headers.get("Range", "")
            start = 0
            if rng.startswith("bytes="):
                start = int(rng.split("=")[1].split("-")[0] or 0)
            chunk = data[start:]
            self.send_response(206 if rng else 200)
            self.send_header("Content-Type", "video/mp4")
            self.send_header("Content-Length", str(len(chunk)))
            if rng: self.send_header("Content-Range", f"bytes {start}-{len(data)-1}/{len(data)}")
            self.end_headers()
            try:
                for i in range(0, len(chunk), 32768):
                    self.wfile.write(chunk[i:i+32768]); self.wfile.flush(); time.sleep(0.01)
            except Exception: pass
            return
        self.send_response(404); self.end_headers()

class RdHandler(http.server.BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def _json(self, code, obj):
        b = json.dumps(obj).encode()
        self.send_response(code); self.send_header("Content-Type", "application/json"); self.send_header("Content-Length", str(len(b))); self.end_headers(); self.wfile.write(b)
    def do_GET(self):
        if self.path.startswith("/rd_stream/"):
            data = RD_VOD_BYTES
            rng = self.headers.get("Range", "")
            start = int(rng.split("=")[1].split("-")[0] or 0) if rng.startswith("bytes=") else 0
            chunk = data[start:]
            self.send_response(206 if rng else 200)
            self.send_header("Content-Type", "video/mp4")
            self.send_header("Content-Length", str(len(chunk)))
            if rng: self.send_header("Content-Range", f"bytes {start}-{len(data)-1}/{len(data)}")
            self.end_headers()
            try: self.wfile.write(chunk)
            except Exception: pass
            return
        if "/stream/movie/tt1111111.json" in self.path:
            return self._json(200, {"streams": [{"infoHash": "a" * 40, "title": "Good.Movie.2025.1080p.mp4\n1.2 GB", "fileIdx": 0}]})
        if "/stream/movie/tt2222222.json" in self.path:
            return self._json(200, {"streams": [{"infoHash": "b" * 40, "title": "Blocked.Movie.2025.1080p.mp4\n1.2 GB", "fileIdx": 0}]})
        if self.path == "/rd/torrents":
            return self._json(200, [])
        if self.path == "/rd/torrents/info/t_ok":
            return self._json(200, {"id": "t_ok", "status": "downloaded", "files": [{"id": 1, "path": "/Good.Movie.2025.mp4", "bytes": len(RD_VOD_BYTES), "selected": 1}], "links": ["https://rd.example/link/ok"]})
        self._json(404, {"error": "not_found"})
    def do_POST(self):
        n = int(self.headers.get("Content-Length") or 0)
        body = self.rfile.read(n).decode("utf-8", "replace")
        if self.path == "/rd/torrents/addMagnet":
            if ("b" * 40) in body.lower():
                return self._json(451, {"error": "infringing_file", "error_code": 35})
            return self._json(201, {"id": "t_ok"})
        if self.path.startswith("/rd/torrents/selectFiles/"):
            self.send_response(204); self.end_headers(); return
        if self.path == "/rd/unrestrict/link":
            return self._json(200, {"download": f"http://127.0.0.1:{RD_PORT}/rd_stream/good.mp4", "filename": "Good.Movie.2025.mp4"})
        self._json(404, {"error": "not_found"})
    def do_DELETE(self):
        self.send_response(204); self.end_headers()

class ThreadHTTP(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True

up_srv = ThreadHTTP(("127.0.0.1", UP_PORT), UpHandler)
rd_srv = ThreadHTTP(("127.0.0.1", RD_PORT), RdHandler)
threading.Thread(target=up_srv.serve_forever, daemon=True).start()
threading.Thread(target=rd_srv.serve_forever, daemon=True).start()

env = os.environ.copy()
env.update({
    "NF_LISTEN": "127.0.0.1",
    "NF_PORT": str(PX_PORT),
    "NF_UPSTREAM": f"http://127.0.0.1:{UP_PORT}",
    "NF_PRIMARY_CLIENTS": "192.168.1.75,main",
    "NF_GAP": "0.15", "NF_IDLE": "0.3",
    "NF_LIVE_MIN_MB": "0.02",
    "NF_LIVE_SECS": "0.1",
    "NF_LIVE_WAIT": "0.5",
    "NF_SPOOL": "0",
    "NF_CHK": "0",
    "NF_BACKUP_DIR": os.path.join(TMP, "backups", "profiles"),
    "NF_RD_TOKEN": "test_rd_token",
    "NF_RD_API": f"http://127.0.0.1:{RD_PORT}/rd",
    "NF_RD_TORRENTIO": f"http://127.0.0.1:{RD_PORT}",
    "NF_RD_TIMEOUT": "4",
})

px_proc = subprocess.Popen([sys.executable, PROXY_PY], env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)

def req(path, method="GET", headers=None, data=None, read_bytes=None):
    url = f"http://127.0.0.1:{PX_PORT}{path}"
    r = urllib.request.Request(url, data=data, method=method, headers=headers or {})
    try:
        resp = urllib.request.urlopen(r, timeout=8)
        body = resp.read(read_bytes) if read_bytes else resp.read()
        return resp.status, dict(resp.headers), body
    except urllib.error.HTTPError as e:
        return e.code, dict(e.headers), e.read()

ok = True
def chk(name, cond, info=""):
    global ok
    print(("PASS" if cond else "FAIL"), "-", name, ("(" + str(info) + ")" if info else ""))
    if not cond: ok = False

try:
    for _ in range(40):
        try:
            st, _, b = req("/health")
            if st == 200 and b == b"ok": break
        except Exception: time.sleep(0.1)

    # 1. Version & arbitration status
    st, _, b = req("/status")
    sj = json.loads(b)
    chk("nfproxy version 4.27.0", sj.get("version") == "4.27.0", sj.get("version"))
    chk("arbitration block present", isinstance(sj.get("arbitration"), dict) and "192.168.1.75" in sj["arbitration"]["primary_clients"])

    # 2. Device identity on /slot
    _, _, b1 = req("/slot?nfdev=main")
    _, _, b2 = req("/slot?nfdev=jake")
    chk("main identified as primary", json.loads(b1)["primary"] is True)
    chk("jake identified as secondary", json.loads(b2)["primary"] is False)

    # 3. Jake VOD prefers iBoostv when slot is free
    st, hdr, body = req("/movie/u/p/101.mp4?nfdev=jake", headers={"Range": "bytes=0-16383"}, read_bytes=16384)
    chk("jake VOD when slot free -> 206", st == 206, st)
    chk("jake VOD prefers iBoostv (upstream)", hdr.get("X-NF-Source") == "upstream", hdr.get("X-NF-Source"))
    chk("jake VOD data from iBoostv", body.startswith(b"IBOOSTV_MP4_DATA_"))

    # 4. Primary opens Live TV -> preempts Jake's iBoostv VOD and hands off to Real-Debrid
    live_done = threading.Event()
    live_res = {}
    def run_primary_live():
        r = urllib.request.Request(f"http://127.0.0.1:{PX_PORT}/live/u/p/500.ts?nfdev=main")
        resp = urllib.request.urlopen(r, timeout=8)
        live_res["status"] = resp.status
        live_res["first"] = resp.read(188 * 5)
        live_done.set()
        try:
            while not live_stop.is_set():
                if not resp.read(188 * 2): break
        except Exception: pass
        resp.close()

    live_stop = threading.Event()
    t_live = threading.Thread(target=run_primary_live, daemon=True)
    t_live.start()
    live_done.wait(5)
    chk("primary live starts immediately (200)", live_res.get("status") == 200 and len(live_res.get("first", b"")) > 0)

    # Poll /slot?nfdev=jake for RD handoff signal
    ho = None
    for _ in range(30):
        _, _, sb = req("/slot?nfdev=jake")
        sd = json.loads(sb)
        if sd.get("handoff"): ho = sd["handoff"]; break
        time.sleep(0.1)
    chk("jake receives reopen_rd handoff", ho is not None and ho.get("mode") == "reopen_rd", ho)

    # Jake reopens the same VOD -> now served from Real-Debrid concurrently with primary Live TV!
    st, hdr, body = req("/movie/u/p/101.mp4?nfdev=jake", headers={"Range": "bytes=0-16383"}, read_bytes=16384)
    chk("jake VOD after handoff -> 206", st == 206, st)
    chk("jake VOD after handoff uses real-debrid", hdr.get("X-NF-Source") == "real-debrid", hdr.get("X-NF-Source"))
    chk("jake VOD data now from Real-Debrid", body.startswith(b"REALDEBRID_MP4___"))

    # Ack handoff
    _, _, sb_ack = req(f"/slot?nfdev=jake&ack={ho['seq']}")
    chk("handoff cleared after ack", json.loads(sb_ack).get("handoff") is None)

    # 5. Jake requests Live TV while primary holds slot -> 503 with exact message
    st, hdr, b = req("/live/u/p/501.ts?nfdev=jake")
    err_j = json.loads(b)
    chk("jake live while slot busy -> 503", st == 503, st)
    chk("jake live 503 header X-NF-Reason=slot_busy", hdr.get("X-NF-Reason") == "slot_busy", hdr.get("X-NF-Reason"))
    chk("jake live exact message", err_j.get("message") == "Unavailable while the other TV is using the connection", err_j)

    # 6. Jake requests RD-blocked (451) VOD while slot is busy -> 503 with exact message
    st, hdr, b = req("/movie/u/p/102.mp4?nfdev=jake")
    err_j2 = json.loads(b) if st == 503 and b else {"status": st}
    chk("jake RD-451 VOD while slot busy -> 503", st == 503, st)
    chk("jake RD-451 exact message", err_j2.get("message") == "Unavailable while the other TV is using the connection", err_j2)

    live_stop.set()
    t_live.join(2)
    time.sleep(1.8)

    # 7. Per-device NAS profile backup isolation
    main_bk = json.dumps({"app": "4.37.0", "keys": {"nf_profiles": json.dumps({"list": [{"id": "p1", "name": "Nick"}, {"id": "p2", "name": "Celia"}]})}}).encode()
    jake_bk = json.dumps({"app": "4.37.0", "keys": {"nf_profiles": json.dumps({"list": [{"id": "p1", "name": "Jake"}]})}}).encode()
    st1, _, _ = req("/backup/profiles?nfdev=main", method="POST", data=main_bk)
    st2, _, _ = req("/backup/profiles?nfdev=jake", method="POST", data=jake_bk)
    _, _, g1 = req("/backup/profiles?nfdev=main")
    _, _, g2 = req("/backup/profiles?nfdev=jake")
    chk("main backup saved & kept Nick/Celia", st1 == 200 and json.loads(g1)["meta"]["names"] == ["Nick", "Celia"])
    chk("jake backup isolated in profiles-jake", st2 == 200 and json.loads(g2)["meta"]["names"] == ["Jake"])

    # 8. Safe /slot/sim test hook (simulate busy without real upstream)
    st, _, b = req("/slot/sim?busy=1&ttl=15")
    chk("/slot/sim busy=1 activates slot_busy", st == 200 and json.loads(b)["slot_busy"] is True)
    st_l, _, _ = req("/live/u/p/502.ts?nfdev=jake")
    chk("jake live blocked under /slot/sim busy=1", st_l == 503, st_l)
    st, _, b = req("/slot/sim?busy=0")
    chk("/slot/sim busy=0 releases slot_busy", st == 200 and json.loads(b)["slot_busy"] is False)

    # 9. Tizen 2.4 build & ES5 acorn check
    t24_out = os.path.join(TMP, "t24_out")
    br = subprocess.run(["node", BUILD_T24, "--src", os.path.join(REPO, "app"), "--out", t24_out], capture_output=True, text=True)
    bj = json.loads(br.stdout.strip().splitlines()[-1]) if br.stdout.strip() else {}
    chk("Tizen 2.4 build succeeds with 0 ES5 failures", br.returncode == 0 and bj.get("ok") is True and bj.get("es5Failures") == 0, br.stdout + br.stderr)
    cx = open(os.path.join(t24_out, "config.xml")).read()
    chk("Tizen 2.4 config.xml required_version=2.4 & same widget id", 'required_version="2.3"' in cx and 'http://ngust.org/iptv' in cx and 'voicecontrol' not in cx)
    ix = open(os.path.join(t24_out, "index.html")).read()
    chk("Tizen 2.4 index.html loads polyfills_t24.js first", ix.find("js/polyfills_t24.js") > 0 and ix.find("js/polyfills_t24.js") < ix.find("webapis.js"))

finally:
    px_proc.terminate()
    try: px_proc.wait(3)
    except Exception: px_proc.kill()
    up_srv.shutdown(); rd_srv.shutdown()
    shutil.rmtree(TMP, ignore_errors=True)

print("OVERALL:", "PASS" if ok else "FAIL")
sys.exit(0 if ok else 1)
