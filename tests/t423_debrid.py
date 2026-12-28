#!/usr/bin/env python3
"""nfproxy 4.23.0 unit + live-API verification tests:
  1. Real-Debrid VOD resolution, candidate selection, caching, uncached cleanup, 451 fallback, live TV exclusion
  2. Always-cache-on-pause (spool continues filling while TV is paused; releases on title switch)
  3. Overnight My List + next-2-episodes auto-prefetch
  4. Live Real-Debrid API verification (token read privately from /workspace/nf424/private/rd_token, NEVER printed)
"""
import asyncio, importlib.util, json, os, shutil, socket, subprocess, sys, tempfile, threading, time, urllib.parse, urllib.request
from http.server import BaseHTTPRequestHandler, HTTPServer

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PX = os.path.join(REPO, "proxy", "nfproxy.py")
TOKEN_FILE = "/workspace/nf424/private/rd_token"

fails = []
def check(name, cond, detail=""):
    print(("PASS " if cond else "FAIL ") + name + ((" (" + str(detail) + ")") if detail else ""), flush=True)
    if not cond:
        fails.append((name, detail))

def free_port():
    s = socket.socket()
    s.bind(("127.0.0.1", 0))
    p = s.getsockname()[1]
    s.close()
    return p

# ---- Load nfproxy module for unit tests
spec = importlib.util.spec_from_file_location("nfp423", PX)
nfp = importlib.util.module_from_spec(spec)
spec.loader.exec_module(nfp)

check("version_is_4.23.0", nfp.VERSION == "4.23.0", nfp.VERSION)
check("rd_clean_title", nfp.rd_clean_title("EN - Paris, Texas (1984) [1080p]") == ("Paris, Texas", 1984), nfp.rd_clean_title("EN - Paris, Texas (1984) [1080p]"))
check("rd_ctype_mkv", nfp.rd_ctype_for("movie.mkv") == "video/x-matroska")
check("rd_ctype_mp4", nfp.rd_ctype_for("movie.mp4") == "video/mp4")

# Candidate filtering test
sample_streams = [
    {"infoHash": "a" * 40, "name": "Torrentio\n4k", "title": "Movie.2024.2160p.DV.MKV\n👤 200 💾 12.0 GB"},          # DV-only -> reject
    {"infoHash": "b" * 40, "name": "Torrentio\n4k", "title": "Movie.2024.2160p.Remux\n👤 100 💾 55.0 GB"},           # >25GB -> reject
    {"infoHash": "c" * 40, "name": "Torrentio\n1080p", "title": "Movie.2024.1080p.HDCAM\n👤 300 💾 2.0 GB"},          # CAM -> reject
    {"infoHash": "d" * 40, "name": "Torrentio\n1080p", "title": "Movie.2024.1080p.AV1\n👤 300 💾 2.0 GB"},            # AV1 -> reject
    {"infoHash": "e" * 40, "name": "Torrentio\n1080p", "title": "Movie.2024.1080p.BluRay.x264.mp4\n👤 80 💾 4.5 GB"}, # best
    {"infoHash": "f" * 40, "name": "Torrentio\n4k", "title": "Movie.2024.2160p.HDR.DV.HEVC.mkv\n👤 50 💾 11.0 GB"},   # DV+HDR ok
]
cands = nfp.rd_select_candidates(sample_streams)
hashes = [c["infoHash"] for c in cands]
check("candidate_filter_rejects_bad", len(hashes) == 2 and hashes[0] == "e" * 40 and hashes[1] == "f" * 40, hashes)

# Prefetch window test
orig_sh, orig_eh = nfp.CFG["prefetch_start_h"], nfp.CFG["prefetch_end_h"]
nfp.CFG["prefetch_start_h"], nfp.CFG["prefetch_end_h"] = 1, 6
check("prefetch_window_normal", nfp.prefetch_window_str() == "01:00-06:00" and nfp.prefetch_in_window(3) and not nfp.prefetch_in_window(12))
nfp.CFG["prefetch_start_h"], nfp.CFG["prefetch_end_h"] = 23, 4
check("prefetch_window_wrap", nfp.prefetch_in_window(23) and nfp.prefetch_in_window(2) and not nfp.prefetch_in_window(10))
nfp.CFG["prefetch_start_h"], nfp.CFG["prefetch_end_h"] = orig_sh, orig_eh

# ---- Mock servers for full end-to-end proxy test (Real-Debrid + Cinemeta + Torrentio + Upstream + CDN)
RD_PAYLOAD = b"RD_FAST_CDN_DATA_" * 32768   # ~544 KB
UP_PAYLOAD = b"UPSTREAM_FALLBACK_" * 32768 # ~576 KB
LIVE_PAYLOAD = b"\x47" + b"L" * 187

mock_state = {
    "rd_adds": [], "rd_deletes": [], "cdn_hits": 0, "up_vod_hits": 0, "up_live_hits": 0,
    "torrentio_hits": 0, "mode_451": False, "slow_upstream": False,
}

class MockHandler(BaseHTTPRequestHandler):
    def log_message(self, fmt, *args): pass
    def _send_json(self, code, obj):
        body = json.dumps(obj).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)
    def _serve_bytes(self, data, ctype, slow=False):
        rng = self.headers.get("Range", "")
        off, end = 0, len(data) - 1
        status = 200
        if rng.startswith("bytes="):
            p = rng[6:].split("-")
            off = int(p[0]) if p[0] else 0
            end = int(p[1]) if len(p) > 1 and p[1] else len(data) - 1
            end = min(end, len(data) - 1)
            status = 206
        chunk = data[off:end + 1]
        self.send_response(status)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(chunk)))
        if status == 206:
            self.send_header("Content-Range", f"bytes {off}-{end}/{len(data)}")
        self.end_headers()
        if slow:
            step = 16384
            for i in range(0, len(chunk), step):
                try:
                    self.wfile.write(chunk[i:i + step])
                    self.wfile.flush()
                    time.sleep(0.06)
                except Exception:
                    break
        else:
            try: self.wfile.write(chunk)
            except Exception: pass

    def do_GET(self):
        u = urllib.parse.urlsplit(self.path)
        p = u.path
        qs = urllib.parse.parse_qs(u.query)
        # Xtream player_api.php
        if p == "/player_api.php":
            act = (qs.get("action") or [""])[0]
            if act == "get_vod_info":
                vid = (qs.get("vod_id") or [""])[0]
                if vid == "101":
                    return self._send_json(200, {"info": {"name": "Mock Movie (2024)", "imdb_id": "tt1111111"}})
                if vid == "102":
                    return self._send_json(200, {"info": {"name": "Blocked Movie (2026)", "imdb_id": "tt2222222"}})
                return self._send_json(200, {"info": {"name": "Pause Movie (2025)"}})
            if act == "get_series_info":
                return self._send_json(200, {"info": {"name": "Dexter"}, "episodes": {"1": [
                    {"id": "701", "season": 1, "episode_num": 1, "container_extension": "mp4", "title": "Ep1"},
                    {"id": "702", "season": 1, "episode_num": 2, "container_extension": "mp4", "title": "Ep2"},
                    {"id": "703", "season": 1, "episode_num": 3, "container_extension": "mp4", "title": "Ep3"},
                    {"id": "704", "season": 1, "episode_num": 4, "container_extension": "mp4", "title": "Ep4"},
                ]}})
            return self._send_json(404, {})
        # Torrentio mock
        if p.startswith("/stream/movie/"):
            mock_state["torrentio_hits"] += 1
            if "tt1111111" in p:
                return self._send_json(200, {"streams": [
                    {"infoHash": "1" * 40, "name": "Torrentio\n1080p", "title": "Uncached.1080p.mp4\n👤 99 💾 5.0 GB"},
                    {"infoHash": "2" * 40, "name": "Torrentio\n1080p", "title": "Cached.1080p.mp4\n👤 80 💾 4.0 GB"},
                ]})
            if "tt2222222" in p:
                return self._send_json(200, {"streams": [
                    {"infoHash": "3" * 40, "name": "Torrentio\n1080p", "title": "Flagged.1080p.mp4\n👤 90 💾 5.0 GB"},
                ]})
            return self._send_json(200, {"streams": []})
        # RD torrents/info
        if p.startswith("/rd/torrents/info/"):
            tid = p.rsplit("/", 1)[-1]
            if tid == "T_UNCACHED":
                return self._send_json(200, {"id": tid, "status": "downloading", "files": [{"id": 1, "path": "/movie.mp4", "bytes": len(RD_PAYLOAD)}], "links": []})
            if tid == "T_CACHED":
                return self._send_json(200, {"id": tid, "status": "downloaded", "files": [{"id": 1, "path": "/Mock.Movie.1080p.mp4", "bytes": len(RD_PAYLOAD)}], "links": ["https://real-debrid.com/d/MOCKOK"]})
            if tid == "T_451":
                return self._send_json(200, {"id": tid, "status": "downloaded", "files": [{"id": 1, "path": "/Flagged.mp4", "bytes": len(RD_PAYLOAD)}], "links": ["https://real-debrid.com/d/MOCK451"]})
            return self._send_json(404, {})
        # RD CDN direct download
        if p == "/cdn/mock.mp4":
            mock_state["cdn_hits"] += 1
            return self._serve_bytes(RD_PAYLOAD, "application/force-download")
        # Upstream fallback VOD
        if p.startswith("/movie/"):
            mock_state["up_vod_hits"] += 1
            return self._serve_bytes(UP_PAYLOAD, "video/mp4", slow=("103.mp4" in p))
        if p.startswith("/live/"):
            mock_state["up_live_hits"] += 1
            self.send_response(200)
            self.send_header("Content-Type", "video/mp2t")
            self.end_headers()
            try:
                for _ in range(200):
                    self.wfile.write(LIVE_PAYLOAD * 32)
                    self.wfile.flush()
                    time.sleep(0.02)
            except Exception:
                pass
            return
        self._send_json(404, {})

    def do_POST(self):
        n = int(self.headers.get("Content-Length") or 0)
        body = self.rfile.read(n).decode("utf-8", "replace")
        qs = urllib.parse.parse_qs(body)
        if self.path == "/rd/torrents/addMagnet":
            mag = (qs.get("magnet") or [""])[0]
            mock_state["rd_adds"].append(mag)
            if "1" * 40 in mag: return self._send_json(201, {"id": "T_UNCACHED"})
            if "2" * 40 in mag: return self._send_json(201, {"id": "T_CACHED"})
            if "3" * 40 in mag: return self._send_json(201, {"id": "T_451"})
            return self._send_json(400, {"error": "unknown"})
        if self.path.startswith("/rd/torrents/selectFiles/"):
            self.send_response(204); self.end_headers(); return
        if self.path == "/rd/unrestrict/link":
            lnk = (qs.get("link") or [""])[0]
            if "MOCK451" in lnk:
                return self._send_json(451, {"error": "infringing_file", "error_code": 35})
            return self._send_json(200, {
                "filename": "Mock.Movie.1080p.mp4", "filesize": len(RD_PAYLOAD),
                "download": f"http://127.0.0.1:{mock_port}/cdn/mock.mp4",
            })
        self._send_json(404, {})

    def do_DELETE(self):
        if self.path.startswith("/rd/torrents/delete/"):
            mock_state["rd_deletes"].append(self.path.rsplit("/", 1)[-1])
            self.send_response(204); self.end_headers(); return
        self._send_json(404, {})

from http.server import ThreadingHTTPServer
mock_port = free_port()
mock_srv = ThreadingHTTPServer(("127.0.0.1", mock_port), MockHandler)
threading.Thread(target=mock_srv.serve_forever, daemon=True).start()

# Launch nfproxy.py subprocess against mock server
tmp = tempfile.mkdtemp(prefix="nf423_test_")
px_port = free_port()
env_p = dict(os.environ)
env_p.update({
    "NF_PORT": str(px_port),
    "NF_UPSTREAM": f"http://127.0.0.1:{mock_port}",
    "NF_SPOOL_DIR": os.path.join(tmp, "spool"),
    "NF_BACKUP_DIR": os.path.join(tmp, "backups"),
    "NF_DL_FILE": os.path.join(tmp, "downloads.json"),
    "NF_DL_AUTH_FILE": os.path.join(tmp, ".dl_auth.json"),
    "NF_SPOOL_MIN_FREE_MB": "10",
    "NF_SPOOL_MB": "128",
    "NF_SPOOL_CAP_MB": "256",
    "NF_VOD_IDLE": "1",
    "NF_GAP": "0.1",
    "NF_OPEN_GAP": "0.05",
    "NF_CHK": "0",
    "NF_RD_TOKEN": "FAKE_UNIT_TEST_TOKEN_NOT_REAL",
    "NF_RD_API": f"http://127.0.0.1:{mock_port}/rd",
    "NF_RD_TORRENTIO": f"http://127.0.0.1:{mock_port}",
    "NF_RD_CINEMETA": f"http://127.0.0.1:{mock_port}",
    "NF_RD_TIMEOUT": "4",
    "NF_CACHE_ON_PAUSE": "1",
    "NF_OVERNIGHT_PREFETCH": "1",
    "NF_PREFETCH_START_H": "1",
    "NF_PREFETCH_END_H": "6",
})

proc = subprocess.Popen([sys.executable, PX], env=env_p, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
try:
    # Wait for /health
    for _ in range(50):
        try:
            with urllib.request.urlopen(f"http://127.0.0.1:{px_port}/health", timeout=1) as r:
                if r.read() == b"ok": break
        except Exception:
            time.sleep(0.1)

    def get_status():
        with urllib.request.urlopen(f"http://127.0.0.1:{px_port}/status", timeout=3) as r:
            return json.loads(r.read().decode())

    st0 = get_status()
    check("status_version_4.23.0", st0.get("version") == "4.23.0", st0.get("version"))
    check("status_debrid_schema", isinstance(st0.get("debrid"), dict) and st0["debrid"]["enabled"] is True, st0.get("debrid"))
    check("status_prefetch_schema", isinstance(st0.get("prefetch"), dict) and st0["prefetch"]["enabled"] is True and st0["prefetch"]["window"] == "01:00-06:00", st0.get("prefetch"))
    check("status_cache_on_pause_cfg", st0["config"]["effective"].get("cache_on_pause") is True)

    # Test 1: Real-Debrid resolution + uncached cleanup + CDN Range serve + Content-Type normalization + cache hit
    req = urllib.request.Request(f"http://127.0.0.1:{px_port}/movie/u/p/101.mp4", headers={"Range": "bytes=0-65535"})
    with urllib.request.urlopen(req, timeout=8) as r:
        b1 = r.read()
        ct1 = r.headers.get("Content-Type", "")
    check("rd_vod_served_from_cdn", b1 == RD_PAYLOAD[:65536] and ct1 == "video/mp4", f"len={len(b1)} ct={ct1}")
    check("rd_uncached_deleted", "T_UNCACHED" in mock_state["rd_deletes"], mock_state["rd_deletes"])

    # Second Range seek on same title -> must hit RD_CACHE (no extra Torrentio call!)
    th_before = mock_state["torrentio_hits"]
    req2 = urllib.request.Request(f"http://127.0.0.1:{px_port}/movie/u/p/101.mp4", headers={"Range": "bytes=131072-196607"})
    with urllib.request.urlopen(req2, timeout=8) as r:
        b2 = r.read()
    check("rd_vod_seek_cached", b2 == RD_PAYLOAD[131072:196608] and mock_state["torrentio_hits"] == th_before, f"t_hits={mock_state['torrentio_hits']}")
    st1 = get_status()
    check("rd_status_active_and_hits", st1["debrid"]["hits"] >= 1 and st1["debrid"]["last_source"] == "real-debrid", st1["debrid"])

    # Test 2: HTTP 451 -> transparent fallback to upstream!
    req3 = urllib.request.Request(f"http://127.0.0.1:{px_port}/movie/u/p/102.mp4", headers={"Range": "bytes=0-32767"})
    with urllib.request.urlopen(req3, timeout=8) as r:
        b3 = r.read()
    st2 = get_status()
    check("rd_451_deleted_and_fallback_upstream", b3 == UP_PAYLOAD[:32768] and "T_451" in mock_state["rd_deletes"] and st2["debrid"]["fallbacks"] >= 1, st2["debrid"])

    # Test 3: Live TV NEVER uses Real-Debrid
    th_before_live = mock_state["torrentio_hits"]
    req_live = urllib.request.Request(f"http://127.0.0.1:{px_port}/live/u/p/99.ts")
    with urllib.request.urlopen(req_live, timeout=5) as r:
        lb = r.read(4096)
    check("live_never_uses_debrid", len(lb) > 0 and mock_state["up_live_hits"] >= 1 and mock_state["torrentio_hits"] == th_before_live)

    # Test 4: Always-cache-on-pause (movie 103.mp4 is slowly streamed from upstream; client reads 32KB and disconnects/pauses)
    # Wait > NF_VOD_IDLE (1s) and verify spool keeps pulling the ENTIRE 576KB movie to disk while TV is paused!
    req_pause = urllib.request.Request(f"http://127.0.0.1:{px_port}/movie/u/p/103.mp4", headers={"Range": "bytes=0-32767"})
    with urllib.request.urlopen(req_pause, timeout=8) as r:
        bp = r.read()
    check("pause_initial_read", bp == UP_PAYLOAD[:32768])
    time.sleep(2.5)   # > NF_VOD_IDLE (1s), movie takes ~2.1s to finish at 16KB/0.06s
    # Now read the very end of the file — it should already be 100% cached on disk without another upstream open!
    up_hits_before = mock_state["up_vod_hits"]
    req_tail = urllib.request.Request(f"http://127.0.0.1:{px_port}/movie/u/p/103.mp4", headers={"Range": f"bytes={len(UP_PAYLOAD)-4096}-{len(UP_PAYLOAD)-1}"})
    with urllib.request.urlopen(req_tail, timeout=8) as r:
        bt = r.read()
    check("cache_on_pause_banked_full_file", bt == UP_PAYLOAD[-4096:] and mock_state["up_vod_hits"] == up_hits_before, f"up_hits={mock_state['up_vod_hits']} vs {up_hits_before}")

finally:
    proc.terminate()
    try: proc.wait(timeout=5)
    except Exception: proc.kill()
    mock_srv.shutdown()

# ---- Test 5: Overnight My List + next-2-episodes auto-prefetch (in-process unit test)
bk_dir = os.path.join(tmp, "bk_unit")
sp_dir = os.path.join(tmp, "sp_unit")
os.makedirs(bk_dir, exist_ok=True)
os.makedirs(sp_dir, exist_ok=True)
nfp.CFG["backup_dir"] = bk_dir
nfp.SPOOL["dir"] = sp_dir
nfp.SPOOL["min_free_mb"] = 10
nfp.SPOOL["ok"] = None
nfp.DL["items"] = []
nfp.DL["by_key"] = {}
nfp.DLF = os.path.join(tmp, "dl_unit.json")
nfp.PREFETCH["queued"] = 0
nfp.PREFETCH["last_run"] = 0.0

backup_doc = {
    "meta": {"profiles": 1, "score": 10, "default": False},
    "keys": {
        "nf_profiles": json.dumps({"list": [{"id": "p1", "name": "Nick"}]}),
        "nf_p_p1": json.dumps({
            "pos": {
                "series:77": {"t": 48 * 60000, "d": 50 * 60000, "ep": {"s": 1, "e": 1, "id": 701}},
                "movies:5002": {"t": 95 * 60000, "d": 100 * 60000},
            },
            "hist": [
                {"k": "series:77", "it": {"t": "series", "id": 77, "n": "Dexter"}, "ts": 2000},
                {"k": "movies:5002", "it": {"t": "movies", "id": 5002, "n": "Already Watched"}, "ts": 1500},
            ],
            "list": [
                {"k": "movies:5001", "it": {"t": "movies", "id": 5001, "n": "Paris, Texas", "ext": "mp4"}, "ts": 3000},
                {"k": "movies:5002", "it": {"t": "movies", "id": 5002, "n": "Already Watched", "ext": "mp4"}, "ts": 1000},
            ],
        }),
    },
}
with open(os.path.join(bk_dir, "latest.json"), "w") as f:
    json.dump(backup_doc, f)

def fake_series_fetcher(ser_id):
    if str(ser_id) == "77":
        return [
            {"id": "701", "season": 1, "episode": 1, "ext": "mp4"},
            {"id": "702", "season": 1, "episode": 2, "ext": "mp4"},
            {"id": "703", "season": 1, "episode": 3, "ext": "mp4"},
            {"id": "704", "season": 1, "episode": 4, "ext": "mp4"},
        ]
    return []

added1 = asyncio.run(nfp.prefetch_run_once(force=True, series_fetcher=fake_series_fetcher))
queued_sids = [(it["kind"], it["sid"], it["subtitle"]) for it in nfp.DL["items"]]
check("prefetch_queues_next2_eps_and_unwatched_mylist", added1 == 3 and queued_sids == [("series", "702", "S01E02"), ("series", "703", "S01E03"), ("movie", "5001", "My List")], queued_sids)
added2 = asyncio.run(nfp.prefetch_run_once(force=True, series_fetcher=fake_series_fetcher))
check("prefetch_avoids_duplicates", added2 == 0 and nfp.prefetch_status()["queued"] == 3, nfp.prefetch_status())

shutil.rmtree(tmp, ignore_errors=True)

# ---- Test 6: Live Real-Debrid API verification (NEVER prints the token!)
if os.path.exists(TOKEN_FILE):
    with open(TOKEN_FILE) as f:
        live_tok = f.read().strip()
    nfp.CFG["rd_token"] = live_tok
    nfp.CFG["rd_api"] = "https://api.real-debrid.com/rest/1.0"
    nfp.CFG["rd_cinemeta"] = "https://v3-cinemeta.strem.io"
    nfp.CFG["rd_torrentio"] = "https://torrentio.strem.fun"
    nfp.CFG["rd_timeout"] = 8.0
    nfp.RD_CACHE.clear(); nfp.RD_NEG.clear(); nfp.RD_META.clear()

    # 6a. /user check
    st_u, uinfo = nfp.rd_api_call("GET", "/user", timeout=6.0)
    check("live_rd_user_premium", st_u == 200 and uinfo.get("type") == "premium", f"user={uinfo.get('username')} exp={uinfo.get('expiration')}")

    # 6b. Live movie 1: Paris, Texas (1984)
    t0 = time.monotonic()
    res1 = nfp.rd_resolve_vod_sync("/movie/u/p/90001.mp4", meta_hint={"title": "Paris, Texas", "year": 1984}, timeout=8.0)
    dt1 = time.monotonic() - t0
    ok1 = bool(res1 and res1.get("url", "").startswith("https://") and "download.real-debrid.com" in res1["url"])
    if ok1:
        # Real Range read test (256 KB)
        t1 = time.monotonic()
        r_req = urllib.request.Request(res1["url"], headers={"Range": "bytes=0-262143"})
        with urllib.request.urlopen(r_req, timeout=10) as rr:
            chunk = rr.read()
            dt_r = max(0.001, time.monotonic() - t1)
            mbps = len(chunk) * 8 / dt_r / 1e6
        host1 = urllib.parse.urlsplit(res1["url"]).hostname
        check("live_rd_paris_texas", rr.status == 206 and len(chunk) == 262144,
              f"resolved in {dt1:.2f}s host={host1} file={res1.get('filename')} size={res1.get('filesize',0)/1e9:.2f}GB ctype={res1.get('ctype')} range256KB={mbps:.1f}Mb/s")
    else:
        check("live_rd_paris_texas", False, f"res={bool(res1)} dt={dt1:.2f}s")

    # 6c. Live movie 2: The Only Living Pickpocket in New York (2026) — either resolves to RD CDN or cleanly falls back within timeout
    t0 = time.monotonic()
    res2 = nfp.rd_resolve_vod_sync("/movie/u/p/90002.mp4", meta_hint={"title": "The Only Living Pickpocket in New York", "year": 2026}, timeout=5.0)
    dt2 = time.monotonic() - t0
    if res2 and "download.real-debrid.com" in res2.get("url", ""):
        host2 = urllib.parse.urlsplit(res2["url"]).hostname
        check("live_rd_pickpocket", True, f"resolved in {dt2:.2f}s host={host2} file={res2.get('filename')}")
    else:
        check("live_rd_pickpocket_clean_fallback", res2 is None and dt2 <= 8.5, f"clean fallback in {dt2:.2f}s (RD 451/uncached -> upstream)")
else:
    print("SKIP live RD tests (no token file)")

print(f"\nSUMMARY: {len(fails)} failure(s)")
if fails:
    sys.exit(1)
