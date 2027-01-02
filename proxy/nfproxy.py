#!/usr/bin/env python3
"""NickFlix home buffering proxy (nfproxy) - stdlib only, Python 3.7+.

The TV talks only to this proxy on the LAN; this proxy is the ONLY client that talks to the IPTV provider
(1-connection accounts). Stream paths keep the Xtream layout, so the TV just swaps the host:

    TV  ->  http://<nas>:8765/live/<user>/<pass>/<id>.ts      (also .m3u8 is accepted; always answered as TS)
    TV  ->  http://<nas>:8765/movie/<user>/<pass>/<id>.<ext>  (Range supported)
    TV  ->  http://<nas>:8765/series/<user>/<pass>/<id>.<ext>
    proxy -> NF_UPSTREAM + same path                          (credentials stay in the TV's request; nothing stored here)

Live:  one upstream reader fills a RAM ring buffer (default 96 MB, ~60-90 s of HD). A TV connecting gets a burst of
       the last NF_LEAD seconds, so its own buffer fills at once and it plays NF_LEAD s behind live. If the provider
       drops, the reader reconnects with backoff (TS, falling back to the HLS playlist after repeated failures) while
       the TV keeps playing out of the ring - it only stalls if the outage is longer than the cushion.
       A TV reconnect to the same channel re-uses the running upstream (no new provider connection).
VOD:   resilient read-ahead: one upstream download runs ahead of the TV (NF_VOD_AHEAD MB); upstream drops are
       resumed with a Range request at the exact byte, invisible to the TV.
Single upstream: switching channel / starting a movie closes the old upstream first and waits NF_GAP seconds.
Idle:  upstream closes NF_IDLE seconds after the last TV client leaves (NF_VOD_IDLE for movies/episodes).
4.18:  RAM caps (NF_MEM_CAP_MB), chunked windows (no big copies), every upstream read has a watchdog (NF_UP_TIMEOUT) and is
       resumed at the exact byte, provider opens are throttled (NF_OPEN_GAP) so TV retry storms cannot open parallel or
       rapid provider connections, backups run off the event loop, /status shows loop lag, cushion seconds and reconnects,
       TV pushes playback events to POST /diag (read with GET /diag).
4.18.1: fixed-size 256 KB blocks for live ring + VOD window (RSS stays near the window size, freed blocks go back to the OS,
       malloc_trim when idle), live cushion_s = how far the TV is behind live (was: ring size), VOD keeps 32 MB behind the TV,
       seeks: only the newest TV request may move the window, 300 ms debounce during seek bursts, 416 past the end, redirect hop not throttled, proxy-side upstream
       errors in GET /diag (tagged "px").

4.19:  subtitles - /subs/status, /subs/find, /subs/best, /subs/srt (OpenSubtitles.com, key in private/opensubtitles.key, cached in
       subs-cache/), /subs/nas (sidecar .srt via NF_MEDIA_MAP). See the "4.19 subtitles" block below.

4.19.3: a TV that comes back after the idle close (or a pause) always gets the provider reopened: a window that is not being fed
       (no upstream task) no longer counts as "near" (it used to for the first 2 MB, so a re-open served from a small probe copy
       sat at 0 intake until the TV gave up), and any waiting client may restart an unfed window, not only the newest one.
       Read-behind is 128 MB (was 32; memory cap 384 MB, was 256), so the TV jumping back ~100 MB is served from the window.

4.19.2: the last title's head/tail probe copies are kept 30 min after its window closes (re-open after a pause = 1 provider open, not 3);
       head zone 16 MB so a header read past 8 MB no longer counts as a seek and throws the playing window away.

4.19.1: buffering. AVPlay re-reads the file header and index (head, tail, head) on every open, seek and recovery; the proxy used to
       restart its single upstream for each of those and throw away the whole read-ahead window (a stall of 4-6 s every time).
       Probes are now answered from small pinned head/tail copies or one short side fetch, and the window stays; the window
       follows the connection that is really playing; read-ahead 192 MB (cap 256 MB incl. 12 MB of probe copies); per-client
       open/close lines (served MB, longest wait, longest send block) in the log; a title whose provider host keeps failing is
       retried less aggressively and (NF_ALT_UPSTREAMS) on other provider hosts; live waits for a small start cushion (NF_LIVE_MIN_MB).

4.20.0: the proxy is the buffer. VOD is spooled to disk (NF_SPOOL_DIR, default <this dir>/spool): the single provider connection
       keeps reading at full speed up to NF_SPOOL_MB (4096) ahead of the TV, RAM only keeps the newest NF_SPOOL_RAM_MB as a hot cache
       (the OS page cache does the rest). Jumps into bytes already on disk are served from the spool without a provider reopen, and
       a title's spool is kept NF_SPOOL_KEEP_H (6) hours for resume; all spools together are capped at NF_SPOOL_CAP_MB (20480),
       oldest first. A disk error or a full disk turns the spool off and the title continues from RAM as before (4.19.x).
       Provider outages are retried for NF_OUTAGE_S (900 s) instead of giving up after 30 failures. /status vod has state
       (filling | full | paced | outage | missing), ahead_s, stored_mb, ratio (provider speed / playback speed), target_s, eta_s.
       A title the provider has no file for is answered 404 with "X-NF-Missing: 1" (and listed in /status missing).
       Live: the checker counts a stream that ends within NF_CHK_SECS as dead, and a channel whose stream ends within
       NF_LIVE_EARLY_S (8) seconds NF_LIVE_LEARN_N (3) times in 10 minutes while someone watches is learned as dead.
       The per-burst "TV was not reading" lines are folded into one summary line per minute.

GET /health -> ok        GET /status -> JSON (no credentials)

4.12 profile backup (NickFlix keeps its own copy on the TV; this is the off-TV backup):
    GET  /backup/profiles               -> latest backup JSON (404 if none)
    GET  /backup/profiles?file=<name>   -> one older rotated copy
    GET  /backup/profiles/list          -> metadata of all kept copies
    PUT|POST /backup/profiles[?force=1] -> store {"keys": {nf_*: "<raw localStorage string>"}, ...}
Files: NF_BACKUP_DIR (default <this dir>/backups/profiles): latest.json + profiles-YYYYmmdd-HHMMSS-mmm.json,
newest NF_BACKUP_KEEP (12) kept plus always the fullest one. A "default" state (one profile, no history) is never
stored over a real backup (409 default_over_real); a copy with fewer profiles and < 1/4 of the data is refused
(409 downgrade) unless ?force=1.
"""
import asyncio, bisect, hashlib, json, os, re, ssl, struct, sys, time, urllib.error, urllib.parse, urllib.request
VERSION = "4.28.3"

def env(k, d): return (os.environ.get(k, d) or d).split(" #")[0].strip() or d   # tolerate inline comments from env files
CFG = {
    "listen": env("NF_LISTEN", "0.0.0.0"), "port": int(env("NF_PORT", "8765")),
    "upstream": env("NF_UPSTREAM", "").rstrip("/"),          # e.g. http://provider.example:8080  (set in nfproxy.env, never committed)
    "lead": float(env("NF_LEAD", "20")),                     # seconds behind live handed to the TV as an initial burst
    "ring_mb": float(env("NF_RING_MB", "48")),
    "vod_ahead_mb": float(env("NF_VOD_AHEAD_MB", "192")),
    "mem_cap_mb": float(env("NF_MEM_CAP_MB", "384")),            # hard cap for the live ring and for VOD ahead+back, whatever the env says (QNAP RAM)
    "vod_back_mb": float(env("NF_VOD_BACK_MB", "128")),          # keep this much already-played data (TV reconnects / small seeks are served from RAM)
    "up_timeout": float(env("NF_UP_TIMEOUT", "12")),            # no upstream data for this long -> drop and reconnect at the exact byte
    "vod_idle": float(env("NF_VOD_IDLE", "20")),                # keep a paused/stopped title's window this long before closing the provider connection
    "open_gap": float(env("NF_OPEN_GAP", "0.5")),               # never open provider connections faster than this (retry-storm guard)
    "alts": [x.strip().rstrip("/") for x in env("NF_ALT_UPSTREAMS", "x").split(",") if x.strip().startswith("http")],   # 4.19.1: other provider hosts tried when a title keeps failing (comma separated)
    "live_min": float(env("NF_LIVE_MIN_MB", "3")) * 1048576, "live_wait": float(env("NF_LIVE_WAIT", "5")), "live_secs": float(env("NF_LIVE_SECS", "4")),   # 4.19.1: live start cushion: wait for this much data (or this many seconds) before the TV is served
    "gap": float(env("NF_GAP", "1.5")), "idle": float(env("NF_IDLE", "10")),
    "prefer": env("NF_PREFER", "ts"),                        # upstream format first: ts | hls
    "hls_variant": env("NF_HLS_VARIANT", "highest"),         # highest | lowest (when the provider playlist has several)
    "client_stall": float(env("NF_CLIENT_STALL", "75")),     # give up on a TV client if no data for this long
    "seek_debounce": float(env("NF_SEEK_DEBOUNCE", "0.3")),    # out-of-window seek while older TV requests are still open: wait this long so a burst of seeks opens the provider once
    "ua": env("NF_UA", ""), "log": env("NF_LOG", "info"),
    "primary_clients": [x.strip().lower() for x in env("NF_PRIMARY_CLIENTS", "192.168.1.75,main").split(",") if x.strip()],   # 4.27.0: primary TV IPs / device IDs that always win the iBoostv slot
    "primary_clients_strict": env("NF_PRIMARY_CLIENTS_STRICT", "0") == "1",   # 4.27.0: when 1, loopback without nfdev is not auto-primary
    "dead_ttl": float(env("NF_DEAD_TTL", "90")),                # 4.19.4: a title the provider has no file for is answered 502 at once for this long (no provider open per TV retry)
    "chk": env("NF_CHK", "1") != "0",                            # 4.19.4: dead live channel checker (/chk/*), only while nothing plays
    "chk_bytes": int(float(env("NF_CHK_KB", "192")) * 1024), "chk_secs": float(env("NF_CHK_SECS", "3")), "chk_gap": float(env("NF_CHK_GAP", "1.2")), "chk_retry": float(env("NF_CHK_RETRY", "60")),
    "chk_quiet": float(env("NF_CHK_QUIET", "900")),             # nightly re-check only after this many s without any TV stream request
    "chk_night": env("NF_CHK_NIGHT", "1-6"), "chk_budget": int(env("NF_CHK_BUDGET", "1500")),
    "chk_refuse_check": int(env("NF_CHK_REFUSE_CHECK", "3")),   # 4.19.5: after this many refusals in a row, one account-status call (stop only if the account is not active)
    "chk_host_dead": int(env("NF_CHK_HOST_DEAD", "5")),         # 4.19.5: this many refusals in a row from one stream host = on the retry pass its channels are marked refused without the retry probe (0 = off)
    "backup_dir": env("NF_BACKUP_DIR", os.path.join(os.path.dirname(os.path.abspath(__file__)), "backups", "profiles")),
    "outage_s": float(env("NF_OUTAGE_S", "900")),               # 4.20.0: keep retrying a failing provider this long (was: give up after 30 failures)
    "target_s": float(env("NF_TARGET_S", "180")),               # 4.20.0: cushion (seconds of playback) the proxy aims for; /status eta_s is the time to reach it
    "live_early_s": float(env("NF_LIVE_EARLY_S", "8")), "live_learn_n": int(env("NF_LIVE_LEARN_N", "3")),   # 4.20.0: live stream ending this fast this often while watched = dead
    "backup_keep": int(env("NF_BACKUP_KEEP", "12")), "backup_max": int(env("NF_BACKUP_MAX_MB", "8")) * 1048576,
    "dl_quiet": float(env("NF_DL_QUIET", "5")),                 # 4.21.0: seconds after TV playback ends before background download resumes
    "host_cooldown": float(env("NF_HOST_COOLDOWN", "360")),     # 4.22.0: seconds to skip a timed-out/failed host before retrying it
    "failover_timeout": float(env("NF_FAILOVER_TIMEOUT", "6")), # 4.22.0: connect/header timeout when backup hosts are configured
    "rd_token": env("NF_RD_TOKEN", ""),                         # 4.23.0: Real-Debrid API private token (never logged/committed)
    "rd_timeout": float(env("NF_RD_TIMEOUT", "15")),             # 4.25.0: max seconds to resolve a title on Real-Debrid before falling back (was 5)
    "rd_primary_budget": float(env("NF_RD_PRIMARY_BUDGET", "3")),  # 4.28.3: primary TV RD wait before provider fallback
    "rd_ttl": float(env("NF_RD_TTL", "7200")),                  # 4.23.0: seconds to cache resolved Real-Debrid direct CDN URLs in RAM
    "rd_max_gb": float(env("NF_RD_MAX_GB", "25")),              # 4.23.0: skip multi-GB remuxes larger than this
    "rd_api": env("NF_RD_API", "https://api.real-debrid.com/rest/1.0").rstrip("/"),
    "rd_cinemeta": env("NF_RD_CINEMETA", "https://v3-cinemeta.strem.io").rstrip("/"),
    "rd_torrentio": env("NF_RD_TORRENTIO", "https://torrentio.strem.fun").rstrip("/"),
    "cache_on_pause": env("NF_CACHE_ON_PAUSE", "1") != "0",     # 4.23.0: keep spooling active VOD to NAS disk while TV is paused
    "pause_cache_max_s": float(env("NF_PAUSE_CACHE_MAX_S", "7200")),
    "overnight_prefetch": env("NF_OVERNIGHT_PREFETCH", "1") != "0",   # 4.23.0: auto-prefetch My List + next 2 episodes overnight
    "prefetch_start_h": int(env("NF_PREFETCH_START_H", "1")),
    "prefetch_end_h": int(env("NF_PREFETCH_END_H", "6")),
    "prefetch_quiet": float(env("NF_PREFETCH_QUIET", "900")),
    "prefetch_max_items": int(env("NF_PREFETCH_MAX_ITEMS", "6")),
    "prefetch_next_eps": int(env("NF_PREFETCH_NEXT_EPS", "2")),
}
CHUNK = 128 * 1024
CFG["vod_back_mb"] = min(CFG["vod_back_mb"], CFG["mem_cap_mb"] / 2); PIN_MB = 20   # head + tail probe copies (HEAD_Z + TAIL_Z)
CFG["ring_mb"] = min(CFG["ring_mb"], CFG["mem_cap_mb"]); CFG["vod_ahead_mb"] = min(CFG["vod_ahead_mb"], CFG["mem_cap_mb"] - CFG["vod_back_mb"] - PIN_MB)
BLK = 256 * 1024   # 4.18.1: storage block (fixed size -> no heap fragmentation; above the mmap threshold, so freeing returns RAM)
TS = 188
def now(): return time.monotonic()
def redact(p): return re.sub(r"^/(live|movie|series)/[^/]+/[^/]+/", r"/\1/*/*/", p)
def log(*a):
    print(time.strftime("%Y-%m-%d %H:%M:%S"), *a, flush=True)
def tune(w):
    """TCP_NODELAY + keepalive on a stream writer's socket (dead peers are noticed, small writes are not delayed)"""
    try:
        import socket
        so = w.get_extra_info("socket")
        if so is None: return
        so.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1); so.setsockopt(socket.SOL_SOCKET, socket.SO_KEEPALIVE, 1)
        for name, val in (("TCP_KEEPIDLE", 30), ("TCP_KEEPINTVL", 10), ("TCP_KEEPCNT", 3)):
            if hasattr(socket, name): so.setsockopt(socket.IPPROTO_TCP, getattr(socket, name), val)
    except Exception: pass
OPEN = {"next": 0.0}   # earliest time the next provider connection may be opened (global retry-storm throttle)
DIAG = []          # 4.17.1: events pushed by the TV app (stalls, reopens, errors) - GET /diag
T24CMD = {"seq": 0, "cmd": ""}
LAG = {"max": 0.0, "n250": 0, "win": []}   # event-loop lag monitor: (t, lag) of the last 60 s
def pdiag(*a):
    """4.18.1: proxy-side event -> log + the GET /diag ring (tagged px)"""
    msg = " ".join(str(x) for x in a); log(msg)
    DIAG.append("%s px %s" % (time.strftime("%H:%M:%S"), msg[:300])); del DIAG[:-300]
def transient_err(e):
    """4.21.1: a timeout, refused/reset connection, DNS failure or provider 5xx/429 says nothing about whether the title
    exists: the provider (or this host) is just not answering right now. Only a real 'no file' answer counts as missing."""
    if isinstance(e, (asyncio.TimeoutError, TimeoutError, ConnectionError)): return True
    s = str(e)
    m = re.search(r"HTTP (\d{3})", s)
    if m:
        c = int(m.group(1)); return c >= 500 or c in (408, 429)
    if isinstance(e, OSError) and getattr(e, "errno", None) is not None: return True   # refused, unreachable, DNS failure
    return "timed out" in s.lower()

def nofile_err(e, delivered):
    """4.21.1: genuine 'no file' evidence: HTTP 404/410, or a 200/206 answer that ended with an empty/tiny body"""
    if transient_err(e): return False
    s = str(e)
    m = re.search(r"HTTP (\d{3})", s)
    if m: return int(m.group(1)) in (404, 410)
    return delivered < 65536 and ("upstream ended early" in s or "no stream" in s or "bad status line" in s or s == "")

def err(e): return "%s: %s" % (type(e).__name__, str(e)[:160]) if str(e) else type(e).__name__
try:
    import ctypes; _LIBC = ctypes.CDLL(None); _LIBC.malloc_trim.argtypes = [ctypes.c_size_t]
except Exception: _LIBC = None
def trim_ram():
    try: return bool(_LIBC and _LIBC.malloc_trim(0))
    except Exception: return False
def rss_mb():
    try:
        with open("/proc/self/status") as f:
            for l in f:
                if l.startswith("VmRSS:"): return round(int(l.split()[1]) / 1024, 1)
    except Exception: return None
FREE = []   # spare blocks for reuse (fewer mmap/munmap + page faults on the NAS CPU); emptied when idle
FREE_MAX = 64   # 16 MB
def blk_new():
    while FREE:
        b = FREE.pop()
        if sys.getrefcount(b) <= 2: return b   # nobody (e.g. a socket send buffer memoryview) still points into it
    return bytearray(BLK)
def blk_free(b):
    if len(FREE) < FREE_MAX: FREE.append(b)
class Blocks:
    """byte stream window [start, end) stored in fixed BLK-sized bytearrays; get() returns zero-copy memoryviews"""
    def __init__(self, off=0): self.reset(off)
    def reset(self, off):
        for x in getattr(self, "b", ()): blk_free(x)
        self.b = []; self.base = self.start = self.end = off
    def add(self, d):
        mv = memoryview(d); i = 0; n = len(d)
        while i < n:
            fill = (self.end - self.base) - BLK * (len(self.b) - 1) if self.b else BLK
            if fill >= BLK: self.b.append(blk_new()); fill = 0
            k = min(BLK - fill, n - i); self.b[-1][fill:fill + k] = mv[i:i + k]; i += k; self.end += k
    def drop_before(self, off):
        while len(self.b) > 1 and self.base + BLK <= off: blk_free(self.b.pop(0)); self.base += BLK
        self.start = self.base
    def get(self, pos, limit=BLK):
        if pos < self.start or pos >= self.end: return b""
        i, o = divmod(pos - self.base, BLK); k = min(BLK - o, self.end - pos, limit)
        return memoryview(self.b[i])[o:o + k]
    def read(self, pos, n):
        out = []; got = 0
        while got < n:
            d = self.get(pos + got, n - got)
            if not d: break
            out.append(bytes(d)); got += len(d)
        return b"".join(out)
STATS = {"started": time.time(), "upstream_opens": 0, "upstream_redirects": 0, "upstream_drops": 0, "client_conns": 0, "hls_fallbacks": 0, "vod_resumes": 0, "vod_restarts": 0, "vod_detours": 0, "pin_cache_hits": 0, "host_switches": 0, "live_start_waits": 0, "live_start_wait_s": 0, "seeks_coalesced": 0, "ram_trims": 0, "last_error": ""}


# ---------------------------------------------------------------- 4.22.0 sticky upstream host manager
HOST_STATE = {"active": 0, "bad_until": {}}

def host_list():
    out = []
    if CFG["upstream"]: out.append(CFG["upstream"])
    for a in CFG["alts"]:
        if a and a not in out: out.append(a)
    return out

def host_open_timeout(default=15.0):
    return min(float(default), CFG["failover_timeout"]) if len(host_list()) > 1 else float(default)

def host_pick(prefer=None):
    hosts = host_list()
    n = len(hosts)
    if n <= 1: return 0
    t = now()
    bad = HOST_STATE["bad_until"]
    if prefer is not None and bad.get(prefer % n, 0.0) <= t:
        return prefer % n
    act = HOST_STATE["active"] % n
    if bad.get(act, 0.0) <= t:
        return act
    for step in range(1, n):
        i = (act + step) % n
        if bad.get(i, 0.0) <= t:
            HOST_STATE["active"] = i
            return i
    # All cooled down: pick the one whose cooldown expires earliest
    best = min(range(n), key=lambda i: bad.get(i, 0.0))
    HOST_STATE["active"] = best
    return best

def host_url(idx, path):
    hosts = host_list()
    if not hosts: return path
    return hosts[idx % len(hosts)] + path

def host_mark_good(idx):
    hosts = host_list()
    if not hosts: return
    i = idx % len(hosts)
    HOST_STATE["active"] = i
    HOST_STATE["bad_until"].pop(i, None)

def host_mark_bad(idx, why=""):
    hosts = host_list()
    n = len(hosts)
    if n <= 1: return 0
    i = idx % n
    t = now()
    HOST_STATE["bad_until"][i] = t + CFG["host_cooldown"]
    # Choose next non-cooled-down host (or next in ring if all are cooled down)
    nxt = (i + 1) % n
    for step in range(1, n):
        c = (i + step) % n
        if HOST_STATE["bad_until"].get(c, 0.0) <= t:
            nxt = c; break
    if nxt != HOST_STATE["active"] % n:
        HOST_STATE["active"] = nxt
        STATS["host_switches"] += 1
        hname = urllib.parse.urlsplit(hosts[nxt]).hostname or ("#%d" % nxt)
        pdiag("host switch -> #%d (%s) after %s" % (nxt, hname, str(why)[:80]))
    return nxt

def host_active_name():
    hosts = host_list()
    if not hosts: return ""
    return urllib.parse.urlsplit(hosts[HOST_STATE["active"] % len(hosts)]).hostname or ""

# ---------------------------------------------------------------- upstream HTTP
class Upstream:
    """One HTTP GET to the provider (follows redirects). Only ever created under GATE."""
    def __init__(self): self.r = self.w = None; self.status = 0; self.headers = {}; self.host = ""
    async def open(self, url, rng=None, timeout=15, rng_end=None):
        try: return await self._open(url, rng, timeout, rng_end)
        except BaseException:   # 4.19.1: a cancelled / failed open must not leave its socket behind (it would count as a second provider connection)
            self.close(); raise
    async def _open(self, url, rng=None, timeout=15, rng_end=None):
        for hop in range(6):
            if hop == 0:   # redirect hops belong to the same logical open (previous socket already closed): not throttled
                t = now(); at = max(t, OPEN["next"]); OPEN["next"] = at + CFG["open_gap"]   # reserve a slot: parallel callers queue behind each other
                if at > t: await asyncio.sleep(at - t)
            u = urllib.parse.urlsplit(url)
            port = u.port or (443 if u.scheme == "https" else 80)
            ctx = ssl.create_default_context() if u.scheme == "https" else None
            self.r, self.w = await asyncio.wait_for(asyncio.open_connection(u.hostname, port, ssl=ctx, limit=1 << 19), timeout); tune(self.w)
            path = (u.path or "/") + ("?" + u.query if u.query else "")
            h = "GET %s HTTP/1.1\r\nHost: %s\r\nConnection: close\r\nAccept: */*\r\n" % (path, u.netloc)
            if CFG["ua"]: h += "User-Agent: %s\r\n" % CFG["ua"]
            if rng is not None: h += ("Range: bytes=%d-%s\r\n" % (rng, "" if rng_end is None else rng_end))
            self.w.write((h + "\r\n").encode()); await self.w.drain()
            line = await asyncio.wait_for(self.r.readline(), timeout)
            m = re.match(rb"HTTP/\d\.\d (\d+)", line or b"")
            if not m: raise IOError("bad status line")
            self.status = int(m.group(1)); self.headers = {}; self.host = u.hostname or ""
            while True:
                l = await asyncio.wait_for(self.r.readline(), timeout)
                if not l or l in (b"\r\n", b"\n"): break
                k, _, v = l.decode("latin-1").partition(":"); self.headers[k.strip().lower()] = v.strip()
            if self.status in (301, 302, 303, 307, 308) and "location" in self.headers:
                STATS["upstream_redirects"] += 1
                url = urllib.parse.urljoin(url, self.headers["location"]); self.close(); continue
            STATS["upstream_opens"] += 1
            if self.status >= 400: self.close(); raise IOError("HTTP %d from %s" % (self.status, u.hostname))
            self.chunked = "chunked" in self.headers.get("transfer-encoding", "").lower()
            return self
        raise IOError("too many redirects")
    async def read(self, n=CHUNK, timeout=20):
        if self.chunked:   # minimal chunked decoding (playlists / some servers)
            l = await asyncio.wait_for(self.r.readline(), timeout)
            size = int(l.strip().split(b";")[0] or b"0", 16)
            if size == 0: return b""
            d = await asyncio.wait_for(self.r.readexactly(size), timeout); await self.r.readline(); return d
        return await asyncio.wait_for(self.r.read(n), timeout)
    async def read_all(self, limit=4 << 20, timeout=20):
        out = b""
        while len(out) < limit:
            d = await self.read(CHUNK, timeout)
            if not d: break
            out += d
        return out
    def close(self):
        try:
            if self.w: self.w.close()
        except Exception: pass
        self.w = self.r = None

GATE = asyncio.Lock() if sys.version_info >= (3, 10) else None   # created in main() for older Pythons

# ---------------------------------------------------------------- 4.26.0 live time-shift (buffer on pause)
# The live ring keeps its newest bytes in RAM. With time-shift on, bytes that fall out of the RAM window are kept on disk
# (segment files under <spool dir>/livets) back to the slowest TV client's position, bounded by NF_LIVE_TS_MIN minutes and
# NF_LIVE_TS_MB. The TV can then pause, the proxy keeps reading the SAME single upstream connection, and playback resumes
# from the pause point (behind live) instead of jumping back to the live edge.
LTS = {"on": env("NF_LIVE_TS", "1") != "0", "min": float(env("NF_LIVE_TS_MIN", "30")), "mb": float(env("NF_LIVE_TS_MB", "3072")),
       "ram_mb": float(env("NF_LIVE_TS_RAM_MB", "12")), "start_s": float(env("NF_LIVE_START_S", "0")),
       "dir": os.path.join(env("NF_SPOOL_DIR", os.path.join(os.path.dirname(os.path.abspath(__file__)), "spool")), "livets"), "seq": 0, "ok": None}
LSEG = 4 * 1048576

def lts_clean_dir():
    try:
        if os.path.isdir(LTS["dir"]):
            for n in os.listdir(LTS["dir"]):
                try: os.remove(os.path.join(LTS["dir"], n))
                except OSError: pass
    except OSError: pass

class LiveStore:
    """byte stream [start, end) = disk segments [start, dend) + RAM tail [dend, end). Same interface as Ring."""
    def __init__(self, owner):
        self.o = owner; self.buf = Blocks(0); self.ev = asyncio.Event()
        self.rate = 0.0; self._rt = now(); self._rb = 0; self.last_data = now()
        self.segs = []          # [seg_start, seg_end, path]
        self.dend = 0           # bytes [0, dend) are on disk (or dropped)
        self.start = 0
        self.disk = False; self.dir = None; self.fds = {}; self.seq = 0
        self.written = 0
    @property
    def end(self): return self.buf.end
    def _open_disk(self):
        if self.disk or LTS["ok"] is False: return self.disk
        try:
            os.makedirs(LTS["dir"], exist_ok=True)
            LTS["seq"] += 1; self.seq = LTS["seq"]; self.dir = LTS["dir"]; self.disk = True; LTS["ok"] = True
        except OSError as e:
            LTS["ok"] = False; log("live time-shift: disk not writable, RAM ring only:", err(e))
        return self.disk
    def _seg_path(self, idx): return os.path.join(LTS["dir"], "s%d-%d.seg" % (self.seq, idx))
    def _spill(self, upto):
        """move RAM bytes [dend, upto) to disk segments"""
        if upto <= self.dend: return
        data = self.buf.read(self.dend, upto - self.dend)
        i = 0
        while i < len(data):
            pos = self.dend + i
            idx = pos // LSEG; off = pos - idx * LSEG
            k = min(len(data) - i, LSEG - off)
            p = self._seg_path(idx)
            fd = os.open(p, os.O_WRONLY | os.O_CREAT)
            try: os.pwrite(fd, data[i:i + k], off)   # absolute offset inside the segment, even if its earlier bytes were dropped
            finally: os.close(fd)
            if self.segs and self.segs[-1][2] == p: self.segs[-1][1] = pos + k
            else: self.segs.append([idx * LSEG, pos + k, p])
            i += k
        self.dend += len(data)   # never claim bytes that were not written
    def add(self, d):
        self.buf.add(d); self.last_data = now(); self._rb += len(d)
        t = now()
        if t - self._rt >= 2:
            inst = self._rb / (t - self._rt); self.rate = inst if self.rate == 0 else self.rate * 0.8 + inst * 0.2
            self._rt = t; self._rb = 0
        keep_from = self.o.keep_from() if LTS["on"] else None
        ram_cap = int(CFG["ring_mb"] * 1048576)
        if keep_from is not None and self._open_disk():
            ram_cap = min(ram_cap, int(LTS["ram_mb"] * MB))
            spill_to = self.end - ram_cap
            if spill_to > self.dend:
                try: self._spill(spill_to)
                except OSError as e:
                    log("live time-shift: disk write failed, RAM ring only:", err(e)); self.disk = False; LTS["ok"] = False
            # retention: keep back to the slowest client, but never more than the cap
            cap_b = int(LTS["mb"] * MB)
            if self.rate > 0: cap_b = min(cap_b, int(self.rate * LTS["min"] * 60))
            new_start = max(self.start, min(keep_from, self.end), self.end - max(cap_b, ram_cap))
            if not self.disk: new_start = max(new_start, self.end - int(CFG["ring_mb"] * 1048576))
        else:
            new_start = max(self.start, self.end - ram_cap)
        if new_start > self.start: self.drop_before(new_start)
        if self.disk and self.dend > self.buf.start:
            self.buf.drop_before(self.dend)          # RAM below dend is safely on disk
        elif self.end - self.buf.start > ram_cap + BLK:
            self.buf.drop_before(max(self.dend, self.end - ram_cap))
        self.ev.set(); self.ev = asyncio.Event()
    def drop_before(self, off):
        off = min(off, self.end)
        while self.segs and self.segs[0][1] <= off:
            s = self.segs.pop(0)
            fd = self.fds.pop(s[2], None)
            if fd is not None:
                try: os.close(fd)
                except OSError: pass
            try: os.remove(s[2])
            except OSError: pass
        if off > self.dend: self.dend = off
        if off > self.buf.start: self.buf.drop_before(off)
        self.start = max(self.start, off)
    def _disk_read(self, pos, n):
        out = []; got = 0
        while got < n:
            p = pos + got; idx = p // LSEG
            path = self._seg_path(idx)
            fd = self.fds.get(path)
            if fd is None:
                try: fd = os.open(path, os.O_RDONLY)
                except OSError: break
                self.fds[path] = fd
            try: d = os.pread(fd, min(n - got, LSEG - (p - idx * LSEG)), p - idx * LSEG)
            except OSError: break
            if not d: break
            out.append(d); got += len(d)
        return b"".join(out)
    def get(self, pos):
        if pos < self.start: return None
        if pos >= self.end: return b""
        if pos >= self.buf.start: return self.buf.get(pos)
        d = self._disk_read(pos, min(CHUNK, self.buf.start - pos))
        return d if d else b""
    def read(self, pos, n):
        out = []; got = 0
        while got < n:
            p = pos + got
            if p >= self.end: break
            if p >= self.buf.start:
                d = bytes(self.buf.get(p, n - got))
            else:
                d = self._disk_read(p, min(n - got, self.buf.start - p))
            if not d: break
            out.append(d); got += len(d)
        return b"".join(out)
    def secs(self): return (self.end - self.start) / self.rate if self.rate > 0 else 0
    def aligned(self, pos):
        pos = max(pos, self.start); c = self.read(pos, 1 << 20); i = c.find(b"\x47")
        while 0 <= i and i + 2 * TS < len(c):
            if c[i + TS] == 0x47 and c[i + 2 * TS] == 0x47: return pos + i
            i = c.find(b"\x47", i + 1)
        return pos
    def disk_mb(self): return max(0, self.dend - self.start) / MB if self.disk else 0.0
    def reset(self):
        self.buf.reset(self.buf.end)
        for fd in self.fds.values():
            try: os.close(fd)
            except OSError: pass
        self.fds = {}
        for s in self.segs:
            try: os.remove(s[2])
            except OSError: pass
        self.segs = []
        if self.dir and os.path.isdir(self.dir):   # segments dropped earlier are already gone; sweep anything of this session left behind
            pre = "s%d-" % self.seq
            for n in os.listdir(self.dir):
                if n.startswith(pre):
                    try: os.remove(os.path.join(self.dir, n))
                    except OSError: pass

# ---------------------------------------------------------------- live ring buffer
class Ring:
    def __init__(self, cap):
        self.cap = cap; self.buf = Blocks(0); self.ev = asyncio.Event()
        self.rate = 0.0; self._rt = now(); self._rb = 0; self.last_data = now()
    @property
    def start(self): return self.buf.start
    @property
    def end(self): return self.buf.end
    def add(self, d):
        self.buf.add(d); self.last_data = now(); self._rb += len(d)
        t = now()
        if t - self._rt >= 2:
            inst = self._rb / (t - self._rt); self.rate = inst if self.rate == 0 else self.rate * 0.8 + inst * 0.2
            self._rt = t; self._rb = 0
        if self.end - self.start > self.cap + BLK: self.buf.drop_before(self.end - self.cap)
        self.ev.set(); self.ev = asyncio.Event()
    def secs(self): return (self.end - self.start) / self.rate if self.rate > 0 else 0
    def get(self, pos):
        if pos < self.start: return None
        if pos >= self.end: return b""
        return self.buf.get(pos)
    def aligned(self, pos):
        """first TS sync position >= pos (0x47 every 188 bytes, checked 3 times)"""
        pos = max(pos, self.start); c = self.buf.read(pos, 1 << 20); i = c.find(b"\x47")
        while 0 <= i and i + 2 * TS < len(c):
            if c[i + TS] == 0x47 and c[i + 2 * TS] == 0x47: return pos + i
            i = c.find(b"\x47", i + 1)
        return pos

class Live:
    def __init__(self, key, path, owner="main", owner_primary=True):
        self.owner = owner; self.owner_primary = owner_primary; self.key = key; self.path = path; self.ring = LiveStore(self) if LTS["on"] else Ring(int(CFG["ring_mb"] * 1048576))
        self.clients = 0; self.idle_since = now(); self.task = None; self.mode = CFG["prefer"]; self.fails = 0
        self.up = None; self.closed = False; self.drops = 0; self.opened = time.time(); self.sent = 0; self.reconnects = 0; self.send_rate = 0.0
        self.cpos = {}   # client id -> current position (4.18.1: cushion = how far the TV is behind live)
        # 4.26.0 time-shift state
        self.paused = False; self.pause_pos = None; self.last_pos = None; self.hold_until = 0.0; self.pause_hold_until = 0.0; self.jump_live = False
        self.session = "%x" % int(time.time() * 1000)
        self.host = host_pick()
    def behind(self):
        R = self.ring
        if not self.cpos or R.rate <= 0: return 0.0
        return (R.end - min(self.cpos.values())) / R.rate
    def keep_from(self):
        """oldest byte the time-shift buffer must keep: the slowest connected client, or the pause point while paused"""
        pts = list(self.cpos.values())
        if self.paused and self.pause_pos is not None: pts.append(self.pause_pos)
        if not pts and self.last_pos is not None and (self.paused or now() < self.hold_until): pts.append(self.last_pos)
        if not pts: return max(0, self.ring.end - int(CFG["ring_mb"] * 1048576))   # nobody attached: behave like the plain ring
        return max(0, min(pts) - 2 * TS)
    def ts_status(self):
        R = self.ring; rate = R.rate
        pos = None
        if self.paused and self.pause_pos is not None: pos = self.pause_pos   # banked since the pause point (socket buffers may still drain)
        elif self.cpos: pos = min(self.cpos.values())
        elif self.pause_pos is not None: pos = self.pause_pos
        elif self.last_pos is not None: pos = self.last_pos
        ahead_b = max(0, R.end - pos) if pos is not None else 0
        return {"on": bool(LTS["on"]), "paused": bool(self.paused), "disk": bool(getattr(R, "disk", False)),
                "ahead_s": round(ahead_b / rate, 1) if rate > 0 else 0.0, "ahead_mb": round(ahead_b / MB, 1),
                "stored_s": round(R.secs(), 1), "stored_mb": round((R.end - R.start) / MB, 1), "disk_mb": round(R.disk_mb(), 1) if hasattr(R, "disk_mb") else 0.0,
                "cap_min": LTS["min"], "cap_mb": LTS["mb"], "clients": self.clients}
    def urls(self):
        base = host_url(self.host, re.sub(r"\.(ts|m3u8)$", "", self.path))
        return base + ".ts", base + ".m3u8"
    async def run(self):
        backoff = [0.2, 0.5, 1, 2, 3, 5, 8]
        while not self.closed:
            self.t_open = now()
            try:
                if self.mode == "hls": await self.run_hls()
                else: await self.run_ts()
                raise IOError("upstream ended")
            except asyncio.CancelledError:
                raise
            except Exception as e:
                if self.closed: break
                self.fails += 1; self.drops += 1; self.reconnects += 1; STATS["upstream_drops"] += 1; STATS["last_error"] = "live %s: %s" % (self.mode, err(e))
                pdiag("live", redact(self.path), self.mode, "drop:", err(e), "| behind %.1fs ring %.1fs clients %d" % (self.behind(), self.ring.secs(), self.clients))
                live_learn(self, now() - self.t_open)
                if len(host_list()) > 1 and transient_err(e):
                    self.host = host_mark_bad(self.host, err(e))
                if self.fails % 3 == 0:   # 3 failures in a row on one format -> try the other
                    self.mode = "hls" if self.mode == "ts" else "ts"; STATS["hls_fallbacks"] += self.mode == "hls"
                    log("live switch upstream format ->", self.mode)
                await asyncio.sleep(backoff[min(self.fails - 1, len(backoff) - 1)])
            finally:
                if self.up: self.up.close(); self.up = None
    async def run_ts(self):
        self.up = await Upstream().open(self.urls()[0], timeout=host_open_timeout(15))
        got = 0
        while not self.closed:
            d = await self.up.read(CHUNK, CFG["up_timeout"])
            if not d: return
            if got == 0: host_mark_good(self.host)
            self.ring.add(d); got += len(d)
            if got > 256 << 10 and now() - self.t_open > CFG["live_early_s"]: self.fails = 0; LEARN.pop(int((re.search(r"/(\d+)$", self.key) or [0, 0])[1] or 0), None)   # real data flowed: a later drop is a network drop, not a bad format
    async def run_hls(self):
        url = self.urls()[1]; seen = set(); first = True
        while not self.closed:
            up = await Upstream().open(url, timeout=host_open_timeout(15)); txt = (await up.read_all()).decode("utf-8", "replace"); up.close(); host_mark_good(self.host)
            if "#EXT-X-STREAM-INF" in txt:   # master playlist -> pick a variant
                vs = re.findall(r"#EXT-X-STREAM-INF:([^\n]*)\n([^\n#][^\n]*)", txt)
                vs = sorted(vs, key=lambda v: int((re.search(r"BANDWIDTH=(\d+)", v[0]) or [0, 0])[1]))
                if not vs: raise IOError("empty master playlist")
                url = urllib.parse.urljoin(url, (vs[-1] if CFG["hls_variant"] == "highest" else vs[0])[1].strip()); continue
            td = float((re.search(r"#EXT-X-TARGETDURATION:(\d+)", txt) or [0, 6])[1])
            segs = [urllib.parse.urljoin(url, l.strip()) for l in txt.splitlines() if l.strip() and not l.startswith("#")]
            if first: segs = segs[-3:]; first = False   # start near the live edge (the ring provides the delay)
            new = [s for s in segs if s not in seen]
            for s in new:
                seen.add(s)
                self.up = await Upstream().open(s)
                while True:
                    d = await self.up.read(CHUNK, 20)
                    if not d: break
                    self.ring.add(d)
                self.up.close(); self.up = None; self.fails = 0
            if len(seen) > 500: seen = set(segs)
            await asyncio.sleep(max(1.0, td / 2 if new else td / 3))
    def close(self):
        self.closed = True
        if self.task: self.task.cancel()
        if getattr(self, "tail_task", None): self.tail_task.cancel()
        if self.up: self.up.close()
        if hasattr(self.ring, "reset"): self.ring.reset()
        else: self.ring.buf.reset(self.ring.buf.end)   # 4.18.1: release the ring now

STATE = {"live": None, "vod": None, "vod_sec": None, "dl": None}
SLOT_MSG = "Unavailable while the other TV is using the connection"
SLOT = {"handoffs": {}, "denies": {}, "handoff_seq": 0, "handoff_count": 0, "deny_count": 0, "sim_busy_until": 0.0}
def client_info(w, headers, query=""):
    """4.27.0: identify calling TV by nfdev param / X-NF-Device header or remote IP"""
    peer = w.get_extra_info("peername") if w is not None else None
    ip = str(peer[0]) if peer else ""
    q = urllib.parse.parse_qs(query or "")
    dev = (q.get("nfdev") or [headers.get("x-nf-device", "")])[0].strip()
    prim = set(CFG["primary_clients"])
    if dev:
        is_primary = dev.lower() in prim
    else:
        is_primary = (ip.lower() in prim) or (ip in ("127.0.0.1", "::1") and not CFG["primary_clients_strict"])
    cid = (dev or ip or "unknown").lower()
    return {"ip": ip, "dev": dev, "id": cid, "primary": is_primary}
def primary_slot_busy():
    """4.27.0: True when primary TV currently holds the single iBoostv upstream slot"""
    if SLOT["sim_busy_until"] > now(): return True
    L = STATE["live"]
    if L and not L.closed and getattr(L, "owner_primary", True):
        return True
    V = STATE["vod"]
    if V and not V.closed and getattr(V, "owner_primary", True) and V.source != "real-debrid":
        if V.clients > 0 or V.feeding() or now() < getattr(V, "hold_until", 0) or (now() - V.idle_since < CFG["vod_idle"]):
            return True
    return False
def slot_owner_name():
    if SLOT["sim_busy_until"] > now(): return "primary(sim)"
    L = STATE["live"]
    if L and not L.closed: return "primary" if getattr(L, "owner_primary", True) else L.owner
    V = STATE["vod"]
    if V and not V.closed and V.source != "real-debrid": return "primary"
    VS = STATE["vod_sec"]
    if VS and not VS.closed and VS.source not in ("real-debrid", "spool"): return VS.owner
    return None
def slot_mark_deny(cid, path=""):
    SLOT["deny_count"] += 1
    SLOT["denies"][cid] = {"at": now(), "reason": "slot_busy", "message": SLOT_MSG, "path": redact(path) if path else ""}
def slot_mark_handoff(cid, mode, path="", msg=""):
    SLOT["handoff_seq"] += 1
    if mode == "reopen_rd": SLOT["handoff_count"] += 1
    SLOT["handoffs"][cid] = {"seq": SLOT["handoff_seq"], "mode": mode, "path": redact(path) if path else "", "at": now(), "message": msg}
def reply_slot_busy(w, cid, path=""):
    slot_mark_deny(cid, path)
    reply(w, 503, {"ok": False, "error": "slot_busy", "message": SLOT_MSG}, extra_hdr="X-NF-Reason: slot_busy\r\nAccess-Control-Expose-Headers: X-NF-Reason\r\n")
LEARN = {}   # 4.20.0: live stream id -> times its stream ended within NF_LIVE_EARLY_S while someone watched
def live_learn(L, life):
    m = re.search(r"/(\d+)$", L.key)
    if not m or not CFG["chk"]: return
    sid = int(m.group(1)); t = time.time()
    if life >= CFG["live_early_s"] or L.clients <= 0: return
    LEARN[sid] = [x for x in LEARN.get(sid, []) if t - x < 600] + [t]
    if len(LEARN[sid]) >= CFG["live_learn_n"]:
        LEARN.pop(sid, None)
        if sid not in CHK["dead"]:
            chk_dead_mark(sid, int(t), "ends within %ds while watching" % CFG["live_early_s"]); chk_save()
            STATS["live_learned_dead"] = STATS.get("live_learned_dead", 0) + 1
            pdiag("live channel %d ends within seconds again and again: listed as dead (the nightly check brings it back if it recovers)" % sid)

async def stop_all(reason, for_primary=True):
    """close whatever upstream is open and wait NF_GAP so a 1-connection provider releases the slot"""
    had = False
    if STATE["live"]:
        L = STATE["live"]
        if for_primary and not getattr(L, "owner_primary", True):
            slot_mark_deny(L.owner, L.key)
            slot_mark_handoff(L.owner, "unavailable", L.key, SLOT_MSG)
        L.close(); STATE["live"] = None; had = True
    if for_primary and STATE["vod"]:
        STATE["vod"].close(); STATE["vod"] = None; had = True
    if for_primary and STATE["vod_sec"] and not STATE["vod_sec"].closed and STATE["vod_sec"].source not in ("real-debrid", "spool"):
        # 4.27.0: primary TV preempts secondary TV's iBoostv VOD; immediately release upstream and hand off to RD in background
        VS = STATE["vod_sec"]
        VS.preempt_upstream()
        had = True
        asyncio.ensure_future(VS.handoff_to_rd())
    if STATE["dl"]:
        dl_job = STATE["dl"]; STATE["dl"] = None
        if await dl_stop_job(dl_job, "paused for " + reason): had = True
    if had:
        log("upstream closed:", reason); await asyncio.sleep(CFG["gap"])

async def get_live(path, cli=None):
    key = re.sub(r"\.(ts|m3u8)$", "", path)
    is_primary = (not cli) or cli["primary"]
    owner = (cli["id"] if cli else "main")
    L = STATE["live"]
    if L and L.key == key and not L.closed:
        if is_primary and not getattr(L, "owner_primary", True):
            L.owner_primary = True; L.owner = owner   # primary joins same live channel
        return L
    async with GATE:
        L = STATE["live"]
        if L and L.key == key and not L.closed:
            if is_primary and not getattr(L, "owner_primary", True):
                L.owner_primary = True; L.owner = owner
            return L
        if not is_primary:
            if primary_slot_busy():
                return None
            # Secondary switching from its own iBoostv VOD or live to live
            had = False
            if STATE["live"] and not getattr(STATE["live"], "owner_primary", True):
                STATE["live"].close(); STATE["live"] = None; had = True
            if STATE["vod_sec"] and not STATE["vod_sec"].closed and STATE["vod_sec"].source not in ("real-debrid", "spool"):
                STATE["vod_sec"].close(); STATE["vod_sec"] = None; had = True
            if STATE["dl"]:
                dl_job = STATE["dl"]; STATE["dl"] = None
                if await dl_stop_job(dl_job, "paused for secondary live"): had = True
            if had:
                log("upstream closed: secondary live", redact(key)); await asyncio.sleep(CFG["gap"])
            L = Live(key, path, owner=owner, owner_primary=False); STATE["live"] = L; L.task = asyncio.ensure_future(L.run())
            log("live open (secondary %s)" % owner, redact(key))
            return L
        await stop_all("switch to live " + redact(key), for_primary=True)
        L = Live(key, path, owner=owner, owner_primary=True); STATE["live"] = L; L.task = asyncio.ensure_future(L.run())
        log("live open", redact(key))
        return L

async def serve_live(path, w, query="", cli=None):
    if cli and not cli["primary"] and primary_slot_busy():
        L0 = STATE["live"]
        key0 = re.sub(r"\.(ts|m3u8)$", "", path)
        if not (L0 and L0.key == key0 and not L0.closed):
            reply_slot_busy(w, cli["id"], path); return
    L = await get_live(path, cli=cli)
    if L is None:
        reply_slot_busy(w, cli["id"] if cli else "secondary", path); return
    q = urllib.parse.parse_qs(query or "")
    want = (q.get("nfts") or [""])[0]
    L.clients += 1; STATS["client_conns"] += 1
    try:
        w.write(b"HTTP/1.1 200 OK\r\nContent-Type: video/mp2t\r\nCache-Control: no-cache\r\nConnection: close\r\n\r\n")
        t0 = now()
        while L.ring.end == L.ring.start and now() - t0 < 30 and not L.closed:   # fresh session: wait for first data
            try: await asyncio.wait_for(L.ring.ev.wait(), 1)
            except asyncio.TimeoutError: pass
        R = L.ring; tg = now()
        while R.end - R.start < CFG["live_min"] and not (R.rate > 0 and R.secs() >= CFG["live_secs"]) and not L.closed and now() - tg < CFG["live_wait"]:   # 4.19.1: start cushion - do not hand the TV a near-empty ring
            try: await asyncio.wait_for(R.ev.wait(), 0.25)
            except asyncio.TimeoutError: pass
        if now() - tg > 0.3: STATS["live_start_waits"] += 1; STATS["live_start_wait_s"] = round(now() - tg, 1)
        lead = int(R.rate * CFG["lead"]) if R.rate > 0 else (R.end - R.start)
        if LTS["start_s"] > 0 and R.rate > 0: lead = max(lead, int(R.rate * LTS["start_s"]))
        pos = R.aligned(max(R.start, R.end - lead))
        # 4.26.0: a reconnect while time-shifted (TV reopened the stream after a pause) continues from the pause point
        if LTS["on"] and want != "live" and (L.paused or want == "resume") and L.pause_pos is not None:
            pos = R.aligned(max(R.start, min(L.pause_pos, R.end)))
            log("client live", redact(path), "resume from pause point, %.1fs behind live" % ((R.end - pos) / R.rate if R.rate else 0))
        elif want == "live":
            L.paused = False; L.pause_pos = None
        L.jump_live = False
        log("client live", redact(path), "start %.1fs behind live (cushion %.1fs)" % ((R.end - pos) / R.rate if R.rate else 0, R.secs()))
        quiet = now(); me = object(); L.cpos[id(me)] = pos; maxlag = max(3 * CFG["lead"], 60)
        while not L.closed or pos < R.end:
            d = R.get(pos)
            if d is None:   # fell off the back of the ring (client too slow) -> jump
                pdiag("live client fell off the ring, jump"); pos = R.aligned(R.start); continue
            if L.jump_live:   # 4.26.0: "jump to live" from the TV
                L.jump_live = False; L.paused = False; L.pause_pos = None
                np_ = R.aligned(max(R.start, R.end - lead))
                if np_ > pos: pos = np_; L.cpos[id(me)] = pos
                log("client live: jump to live"); continue
            if d and R.rate > 0 and (R.end - pos) / R.rate > maxlag and not (LTS["on"] and isinstance(R, LiveStore)):   # real backlog (TV reading slower than live): cap it at NF_LEAD
                pdiag("live client %.0fs behind live, jump to %ss" % ((R.end - pos) / R.rate, CFG["lead"])); pos = R.aligned(max(R.start, R.end - int(R.rate * CFG["lead"]))); continue
            if d and LTS["on"] and isinstance(R, LiveStore) and pos < R.start:   # fell behind the time-shift cap
                pos = R.aligned(R.start); continue
            if d:
                w.write(d); pos += len(d); L.cpos[id(me)] = pos; L.last_pos = pos; L.sent += len(d); quiet = now(); await w.drain(); continue
            if now() - quiet > CFG["client_stall"]: log("client live: no data for %ds, closing" % CFG["client_stall"]); break
            ev = R.ev
            try: await asyncio.wait_for(ev.wait(), 2)
            except asyncio.TimeoutError: pass
            if STATE["live"] is not L: break
    except (ConnectionError, asyncio.CancelledError, OSError):
        pass
    finally:
        L.clients -= 1; L.idle_since = now()
        if "me" in locals():
            if L.paused and id(me) in L.cpos: L.pause_pos = L.cpos[id(me)]; L.hold_until = now() + 120
            L.cpos.pop(id(me), None)

# ---------------------------------------------------------------- VOD read-ahead
MB = 1048576
HEAD_Z = 16 * MB    # 4.19.2: 16 MB (was 8) - the TV sometimes reads the head right up to 8 MB and a read past the zone was treated as a seek, which threw the playing window away. 4.19.1: AVPlay reads the container header (head) and index (tail) on every open, seek and recovery
TAIL_Z = 6 * MB
PINCACHE = {}   # 4.19.2: head/tail probe copies of the last title, kept after its window closes (pause > 20 s, stop and press play again)
PINCACHE_TTL = 1800
# ---------------------------------------------------------------- 4.20.0 VOD disk spool
SPOOL = {"dir": env("NF_SPOOL_DIR", os.path.join(os.path.dirname(os.path.abspath(__file__)), "spool")), "on": env("NF_SPOOL", "1") != "0",
         "mb": float(env("NF_SPOOL_MB", "4096")), "cap_mb": float(env("NF_SPOOL_CAP_MB", "20480")), "keep_h": float(env("NF_SPOOL_KEEP_H", "6")),
         "min_free_mb": float(env("NF_SPOOL_MIN_FREE_MB", "10240")), "ram_mb": float(env("NF_SPOOL_RAM_MB", "48")),
         "ok": None, "err": "", "errors": 0, "evicted": 0, "used_mb": 0.0, "titles": 0, "chk_t": 0.0}
def rg_add(R, a, b):
    if b <= a: return R
    if R and R[-1][0] <= a <= R[-1][1] and b >= R[-1][1]: R[-1][1] = b; return R   # the common case: appending to the newest run
    out = []
    for x, y in sorted(R + [[a, b]]):
        if out and x <= out[-1][1]: out[-1][1] = max(out[-1][1], y)
        else: out.append([x, y])
    return out
def rg_find(R, pos):
    i = bisect.bisect_right(R, [pos, float("inf")]) - 1
    if i >= 0 and R[i][0] <= pos < R[i][1]: return R[i]
    return None
def rg_cut_before(R, off): return [[max(a, off), b] for a, b in R if b > off]
def spool_ready():
    """the spool dir exists, is writable and the disk has room (checked at most every 30 s)"""
    if not SPOOL["on"]: return False
    t = now()
    if SPOOL["ok"] is not None and t - SPOOL["chk_t"] < 30: return SPOOL["ok"]
    SPOOL["chk_t"] = t
    try:
        os.makedirs(SPOOL["dir"], exist_ok=True)
        st = os.statvfs(SPOOL["dir"]); free = st.f_bavail * st.f_frsize / MB
        if not os.access(SPOOL["dir"], os.W_OK): raise OSError("spool dir not writable")
        if free < SPOOL["min_free_mb"]: raise OSError("disk nearly full (%.0f MB free)" % free)
        SPOOL["ok"] = True
    except Exception as e:
        if SPOOL["ok"] is not False: pdiag("spool: off -", err(e))
        SPOOL["ok"] = False; SPOOL["err"] = err(e)
    return SPOOL["ok"]
def spool_files():
    out = []
    pinned_keys = dl_pinned_keys()
    try:
        for n in os.listdir(SPOOL["dir"]):
            if not n.endswith(".dat"): continue
            p = os.path.join(SPOOL["dir"], n); k = n[:-4]
            try: st = os.stat(p)
            except OSError: continue
            t = st.st_mtime; pin = k in pinned_keys
            try:
                with open(os.path.join(SPOOL["dir"], k + ".json"), encoding="utf-8") as f:
                    m = json.load(f); t = m.get("t", t); pin = pin or bool(m.get("pinned"))
            except Exception: pass
            out.append((t, k, st.st_blocks * 512 / MB, pin))
    except FileNotFoundError: pass
    return out
def spool_rm(k):
    for ext in (".dat", ".json"):
        try: os.remove(os.path.join(SPOOL["dir"], k + ext))
        except OSError: pass
def spool_evict(keep="", extra_need_mb=0.0):
    """drop non-pinned spools older than NF_SPOOL_KEEP_H, then oldest until all fit NF_SPOOL_CAP_MB (never the playing title or download-ahead titles)"""
    fs = spool_files(); tnow = time.time(); total = sum(x[2] for x in fs)
    for t, k, mb, pin in sorted(fs):
        if k == keep or pin: continue
        if tnow - t > SPOOL["keep_h"] * 3600 or total + extra_need_mb > SPOOL["cap_mb"]:
            spool_rm(k); total -= mb; SPOOL["evicted"] += 1; log("spool: evicted %s (%.0f MB)" % (k, mb))
    fs2 = spool_files()
    SPOOL["used_mb"] = round(sum(x[2] for x in fs2), 1); SPOOL["titles"] = len(fs2)
    return SPOOL["used_mb"]
try:
    _LIBC.fallocate.argtypes = [ctypes.c_int, ctypes.c_int, ctypes.c_longlong, ctypes.c_longlong]
except Exception: pass
class Spool:
    """one title's bytes on disk: a sparse file + the byte ranges it holds (saved next to it, no credentials: the key is a hash of the redacted path)"""
    def __init__(self, path, pinned=False):
        self.name = redact(path); self.key = hashlib.sha1(self.name.encode()).hexdigest()[:20]
        self.dat = os.path.join(SPOOL["dir"], self.key + ".dat"); self.mf = os.path.join(SPOOL["dir"], self.key + ".json")
        self.R = []; self.size = None; self.ctype = None; self.fd = None; self.bad = False; self.dirty = False; self.saved = 0.0; self.wrote = 0
        self.pinned = bool(pinned) or (self.key in dl_pinned_keys())
        try:
            with open(self.mf, encoding="utf-8") as f: m = json.load(f)
            if m.get("pinned"): self.pinned = True
            if m.get("name") == self.name and (self.pinned or time.time() - m.get("t", 0) < SPOOL["keep_h"] * 3600) and os.path.exists(self.dat):
                self.R = [list(x) for x in m.get("R", []) if x[1] > x[0]]; self.size = m.get("size"); self.ctype = m.get("ctype")
        except Exception: pass
        self.fd = os.open(self.dat, os.O_RDWR | os.O_CREAT, 0o644)
        if not self.R: os.ftruncate(self.fd, 0)
    def write(self, off, data):
        if self.bad: return False
        try:
            n = os.pwrite(self.fd, data, off); self.R = rg_add(self.R, off, off + n); self.dirty = True; self.wrote += n
            if self.wrote > 64 * MB:   # every 64 MB: still room on the disk?
                self.wrote = 0; SPOOL["chk_t"] = 0
                if not spool_ready(): raise OSError(SPOOL["err"] or "spool not ready")
            return True
        except OSError as e: self.fail(e); return False
    def read(self, pos, n):
        if self.bad: return b""
        r = rg_find(self.R, pos)
        if not r: return b""
        try: return os.pread(self.fd, min(n, r[1] - pos), pos)
        except OSError as e: self.fail(e); return b""
    def has(self, pos): return not self.bad and rg_find(self.R, pos) is not None
    def run_end(self, pos): r = rg_find(self.R, pos); return r[1] if r else pos
    def stored(self): return sum(b - a for a, b in self.R)
    def reset(self):
        self.R = []; self.dirty = True
        try: os.ftruncate(self.fd, 0)
        except OSError as e: self.fail(e)
    def drop_before(self, off):
        """free disk space behind the TV (hole punch; if the file system cannot, the bytes are only forgotten)"""
        old = self.R; self.R = rg_cut_before(self.R, off); self.dirty = True
        for a, b in old:
            e = min(b, off)
            if e > a:
                try: _LIBC.fallocate(self.fd, 3, a, e - a)   # FALLOC_FL_PUNCH_HOLE | FALLOC_FL_KEEP_SIZE
                except Exception: pass
    def fail(self, e):
        if self.bad: return
        self.bad = True; SPOOL["errors"] += 1; SPOOL["err"] = err(e); SPOOL["ok"] = False; SPOOL["chk_t"] = now()
        pdiag("spool: disk error, this title continues from RAM:", err(e))
        try: os.close(self.fd)
        except Exception: pass
        self.fd = None; spool_rm(self.key)
    def save(self, force=False):
        if self.bad or not self.dirty or (not force and now() - self.saved < 5): return
        self.saved = now(); self.dirty = False
        try:
            tmp = self.mf + ".tmp"
            with open(tmp, "w", encoding="utf-8") as f: json.dump({"v": 1, "name": self.name, "size": self.size, "ctype": self.ctype, "R": self.R, "t": time.time(), "pinned": bool(self.pinned)}, f)
            os.replace(tmp, self.mf)
        except OSError as e: self.fail(e)
    def close(self):
        self.save(True)
        if self.fd is not None:
            try: os.close(self.fd)
            except OSError: pass
            self.fd = None
MISSING = {}   # 4.20.0: redacted path -> time a title was found missing at the provider (for /status and the TV)
BLKS = {"n": 0, "s": 0.0, "max": 0.0, "t": 0.0}   # 4.20.0: TV read pauses, summarised once a minute

# ---------------------------------------------------------------- 4.23.0 Real-Debrid VOD resolver (stdlib only)
RD = {"hits": 0, "misses": 0, "fallbacks": 0, "last_title": "", "last_source": ""}
RD_CACHE = {}   # redacted VOD path -> {url, ctype, filename, filesize, title, imdb, expires}
RD_NEG = {}     # redacted VOD path -> expires (short negative cache so Range seeks don't re-query)
RD_META = {}    # (kind, sid) -> {title, year, imdb, season, episode, expires}
RD_VID_EXTS = (".mp4", ".mkv", ".m4v", ".mov", ".ts", ".avi", ".webm")
RD_451 = {}          # 4.25.0: infohash -> expires; hashes Real-Debrid refused with HTTP 451 (infringing_file), 60 min
RD_451_TTL = 3600.0
RD_TITLE_BLOCK = {}  # 4.28.3: (imdb, season, episode) -> expires; every candidate for this title was 451 infringing_file
RD_TITLE_BLOCK_TTL = 86400.0
RD_TORRENTS = {"at": -1e9, "list": []}   # 4.25.0: short cache (~30 s) of GET /torrents on the account
RD_TRIES = 12        # 4.25.0: candidate attempts per resolve (was 4)

def rd_ctype_for(filename, fallback="video/mp4"):
    low = (filename or "").lower()
    if low.endswith(".mkv"): return "video/x-matroska"
    if low.endswith(".mp4") or low.endswith(".m4v"): return "video/mp4"
    if low.endswith(".ts"): return "video/mp2t"
    if low.endswith(".avi"): return "video/x-msvideo"
    if low.endswith(".mov"): return "video/quicktime"
    if low.endswith(".webm"): return "video/webm"
    return fallback

def rd_clean_title(raw):
    s = str(raw or "").strip()
    if not s: return "", None
    s = re.sub(r"^(?:[A-Z]{2,4}\s*[-|:]+\s*)+", "", s)
    s = re.sub(r"\[(?:4K|UHD|HD|FHD|HDR|1080p|720p|2160p|EN|US|UK|MULTI|CAM|TS)\]", "", s, flags=re.I)
    m_yr = re.search(r"\((\d{4})\)|\b((?:19|20)\d{2})\b", s)
    year = int(m_yr.group(1) or m_yr.group(2)) if m_yr else None
    if m_yr: s = s[:m_yr.start()] + " " + s[m_yr.end():]
    s = re.sub(r"[\[\(]?\b(?:S\d{1,2}E\d{1,2}|4K|2160p|1080p|720p|HDR|HEVC|x265|x264)\b.*", "", s, flags=re.I)
    s = re.sub(r"[._|]+", " ", s)
    s = re.sub(r"\s+", " ", s).strip(" -:([")
    return s, year

def rd_http_json(url, method="GET", headers=None, data=None, timeout=5.0):
    hdr = {"User-Agent": "Mozilla/5.0 (compatible; nfproxy/%s)" % VERSION, "Accept": "application/json"}
    if headers: hdr.update(headers)
    body = urllib.parse.urlencode(data).encode("utf-8") if isinstance(data, dict) else data
    req = urllib.request.Request(url, data=body, headers=hdr, method=method)
    with urllib.request.urlopen(req, timeout=max(0.5, float(timeout))) as r:
        raw = r.read()
        return r.status, (json.loads(raw.decode("utf-8", "replace")) if raw else None)

def rd_api_call(method, ep, data=None, timeout=5.0):
    tok = CFG["rd_token"]
    if not tok: raise RuntimeError("NF_RD_TOKEN not configured")
    url = CFG["rd_api"] + ep
    return rd_http_json(url, method=method, headers={"Authorization": "Bearer " + tok}, data=data, timeout=timeout)

def rd_cinemeta_imdb(kind, title, year=None, timeout=3.0):
    clean, yr = rd_clean_title(title)
    if not clean: return None, ""
    if year is None: year = yr
    ctype = "series" if kind == "series" else "movie"
    url = "%s/catalog/%s/top/search=%s.json" % (CFG["rd_cinemeta"], ctype, urllib.parse.quote(clean))
    _, d = rd_http_json(url, timeout=timeout)
    metas = (d or {}).get("metas") or []
    if not metas: return None, clean
    def norm(x): return re.sub(r"[^a-z0-9]+", "", str(x or "").lower())
    want = norm(clean)
    best, best_sc = None, -1
    for m in metas[:12]:
        mid = str(m.get("id") or "")
        if not mid.startswith("tt"): continue
        nm = str(m.get("name") or "")
        sc = 0
        if norm(nm) == want: sc += 100
        elif want and want in norm(nm): sc += 50
        rel = str(m.get("releaseInfo") or "")
        if year and str(year) in rel: sc += 40
        elif year and re.search(r"\d{4}", rel):
            try:
                if abs(int(re.search(r"(\d{4})", rel).group(1)) - year) <= 1: sc += 20
            except Exception: pass
        if sc > best_sc: best_sc = sc; best = (mid, nm or clean)
    return best if best else (None, clean)

def rd_parse_vod_path(path):
    m = re.match(r"^/(movie|series)/([^/]+)/([^/]+)/([\w-]+)\.([A-Za-z0-9]+)$", path or "")
    if not m: return None
    return m.group(1), urllib.parse.unquote(m.group(2)), urllib.parse.unquote(m.group(3)), m.group(4), m.group(5)

def rd_backup_meta(kind, sid):
    bks = [bk_read()]
    try:
        parent = os.path.dirname(CFG["backup_dir"])
        for dn in os.listdir(parent):
            if dn.startswith("profiles-"):
                b2 = bk_read("latest.json", bdir=os.path.join(parent, dn))
                if isinstance(b2, dict): bks.append(b2)
    except Exception: pass
    keys = {}
    for bk in bks:
        ks = (bk or {}).get("keys") if isinstance(bk, dict) else None
        if isinstance(ks, dict):
            for k_, v_ in ks.items():
                if k_ not in keys: keys[k_] = v_
    if not keys: return None
    sid_s = str(sid)
    for k, v in keys.items():
        if not k.startswith("nf_p_"): continue
        try: d = json.loads(v) or {}
        except Exception: continue
        if not isinstance(d, dict): continue
        if kind == "movie":
            for arr_k in ("hist", "list", "wl"):
                for entry in (d.get(arr_k) or []):
                    it = entry.get("it") if isinstance(entry, dict) else None
                    if not isinstance(it, dict): continue
                    if str(it.get("id") or "") == sid_s and (it.get("t") in ("movies", "movie") or str(entry.get("k") or "").startswith("movies:")):
                        title, yr = rd_clean_title(it.get("n") or "")
                        return {"title": title or str(it.get("n") or ""), "year": yr, "imdb": it.get("imdb") or ""}
        else:
            pos = d.get("pos") or {}
            if isinstance(pos, dict):
                for pk, pv in pos.items():
                    if not str(pk).startswith("series:") or not isinstance(pv, dict): continue
                    ep = pv.get("ep") if isinstance(pv.get("ep"), dict) else None
                    if ep and str(ep.get("id") or "") == sid_s:
                        ser_id = str(pk).split(":", 1)[1]
                        title = ""
                        for arr_k in ("hist", "list", "wl"):
                            for entry in (d.get(arr_k) or []):
                                it = entry.get("it") if isinstance(entry, dict) else None
                                if isinstance(it, dict) and str(it.get("id") or "") == ser_id:
                                    title = str(it.get("n") or ""); break
                            if title: break
                        clean, yr = rd_clean_title(title)
                        return {"title": clean or title, "year": yr, "series_id": ser_id, "season": ep.get("s"), "episode": ep.get("e")}
    return None

def rd_xtream_meta(kind, u, p, sid, series_id=None, timeout=2.5):
    if not CFG["upstream"] or not u or not p: return None
    qs = urllib.parse.urlencode({
        "username": u, "password": p,
        "action": "get_vod_info" if kind == "movie" else "get_series_info",
        "vod_id" if kind == "movie" else "series_id": str(sid if kind == "movie" else (series_id or "")),
    })
    if kind == "series" and not series_id: return None
    url = host_url(host_pick(), "/player_api.php?" + qs)
    try:
        _, d = rd_http_json(url, timeout=timeout)
    except Exception:
        return None
    if not isinstance(d, dict): return None
    info = d.get("info") if isinstance(d.get("info"), dict) else {}
    mdata = d.get("movie_data") if isinstance(d.get("movie_data"), dict) else {}
    raw_name = info.get("o_name") or info.get("name") or mdata.get("name") or ""
    clean, yr = rd_clean_title(raw_name)
    if yr is None:
        m_y = re.search(r"((?:19|20)\d{2})", str(info.get("releasedate") or info.get("releaseDate") or ""))
        if m_y: yr = int(m_y.group(1))
    imdb = str(info.get("imdb_id") or info.get("imdb") or "").strip()
    if imdb and not imdb.startswith("tt"):
        imdb = ("tt" + imdb) if imdb.isdigit() else ""
    out = {"title": clean or raw_name, "year": yr, "imdb": imdb}
    if kind == "series" and isinstance(d.get("episodes"), dict):
        for snum, eps in d["episodes"].items():
            for ep in (eps or []):
                if isinstance(ep, dict) and str(ep.get("id") or "") == str(sid):
                    out["season"] = int(ep.get("season") or snum)
                    out["episode"] = int(ep.get("episode_num") or 1)
                    break
    return out if (out["title"] or out["imdb"]) else None

def rd_select_candidates(streams, max_gb=None, is_series=False, low_power=False):
    if max_gb is None: max_gb = CFG["rd_max_gb"]
    min_gb = 0.12 if is_series else 0.3
    out = []
    seen = set()
    for s in (streams or []):
        if not isinstance(s, dict): continue
        ih = str(s.get("infoHash") or "").strip().lower()
        if not ih or len(ih) < 32 or ih in seen: continue
        seen.add(ih)
        txt = (str(s.get("name") or "") + " " + str(s.get("title") or "") + " " + str(s.get("description") or ""))
        low = txt.lower()
        if any(bad in low for bad in ("hdcam", "camrip", "telesync", "tsrip", "screener", "workprint", "av1", ".iso", ".rar", ".zip", "3d sbs", "hsbs")):
            continue
        if re.search(r"\bcam\b", low): continue
        if re.search(r"\b(dv|dolby[ ._-]?vision)\b", low) and "hdr" not in low:
            continue
        m_sz = re.search(r"(?:💾|size[: ]+)\s*([\d.]+)\s*(GB|MB|GiB|MiB)", txt, re.I)
        if not m_sz: m_sz = re.search(r"\b([\d.]+)\s*(GB|GiB|MB|MiB)\b", txt, re.I)
        sz_gb = (float(m_sz.group(1)) / (1024.0 if m_sz.group(2).lower().startswith("m") else 1.0)) if m_sz else (2.0 if is_series else 5.0)
        if sz_gb > max_gb or sz_gb < min_gb: continue
        m_sd = re.search(r"👤\s*(\d+)", txt)
        seeds = int(m_sd.group(1)) if m_sd else 0
        is_1080 = "1080p" in low
        is_4k = ("2160p" in low) or ("4k" in low)
        is_720 = "720p" in low
        if not (is_1080 or is_4k or is_720): continue
        if low_power:
            # 4.28.0: 2016 Tizen 2.4 / Wi-Fi friendly profile: prefer <= 1080p H.264/MP4 at moderate bitrate, avoid 4K/HEVC/10-bit/remux
            sc = (100.0 if is_1080 else (88.0 if is_720 else -90.0))
            sc += min(seeds, 100) * 0.40
            # 4.38.2: Jake Wi-Fi sustained ~38.6 Mbps on a local spool, but the provider filled at ~21 Mbps.
            # Cap RD picks near 4-5 Mbps: about 1.5 GB per episode and about 4 GB per movie.
            target_gb = 0.7 if is_series else 2.4
            sc -= abs(sz_gb - target_gb) * 6.0
            lp_cap = 1.5 if is_series else 4.0
            if sz_gb > lp_cap: sc -= (sz_gb - lp_cap) * 40.0
            if is_720: sc += 8.0
            if ".mp4" in low or "mp4" in low: sc += 28.0
            if any(k in low for k in ("x264", "h264", "h.264", "avc")): sc += 28.0
            if any(k in low for k in ("x265", "hevc", "h265", "h.265")): sc -= 40.0
            if any(k in low for k in ("10bit", "10-bit", "hdr", "hdr10", "atmos", "truehd", "dts-hd")): sc -= 25.0
            if any(k in low for k in ("web-dl", "webdl", "webrip", "bluray", "brrip")): sc += 8.0
            if "remux" in low: sc -= 90.0
        else:
            sc = (100.0 if is_1080 else (85.0 if is_4k else 45.0))
            sc += min(seeds, 100) * 0.45
            target_gb = 3.0 if is_series else 6.0
            sc -= abs(sz_gb - target_gb) * 1.8
            if ".mp4" in low or "mp4" in low: sc += 10.0
            if any(k in low for k in ("web-dl", "webdl", "webrip", "bluray", "brrip")): sc += 8.0
            if any(k in low for k in ("x264", "h264", "h.264", "x265", "hevc", "h265", "h.265")): sc += 6.0
            if "remux" in low: sc -= 35.0
        res = "2160p" if is_4k else ("1080p" if is_1080 else "720p")
        kind = "remux" if "remux" in low else ("bluray" if any(k in low for k in ("bluray", "blu-ray", "brrip", "bdrip")) else ("web" if any(k in low for k in ("web-dl", "webdl", "webrip", "web")) else "other"))
        out.append({"score": sc, "infoHash": ih, "fileIdx": s.get("fileIdx"), "sz_gb": sz_gb, "seeds": seeds, "res": res, "kind": kind})
    out.sort(key=lambda x: -x["score"])
    return rd_diversify_candidates(out)

def rd_diversify_candidates(cands):
    """4.25.0: keep the best-scored candidate first, then interleave the other resolution/source groups
    (1080p/2160p/720p x WEB/BluRay/REMUX) so that when one release group or pack is refused with 451,
    the next tries reach different hashes, sizes and resolutions instead of siblings of the same pack."""
    if len(cands) <= 2: return cands
    groups = {}
    for c in cands[1:]:
        groups.setdefault((c.get("res"), c.get("kind")), []).append(c)
    order = sorted(groups, key=lambda g: -groups[g][0]["score"])
    out = [cands[0]]
    while order:
        nxt = []
        for g in order:
            if groups[g]: out.append(groups[g].pop(0))
            if groups[g]: nxt.append(g)
        order = nxt
    return out

def rd_451_cached(ih):
    t = RD_451.get(ih)
    if t is None: return False
    if t <= now(): RD_451.pop(ih, None); return False
    return True

def rd_title_key(imdb_id, season=None, episode=None):
    return (str(imdb_id or "").lower(), None if season is None else int(season), None if episode is None else int(episode))

def rd_title_blocked(imdb_id, season=None, episode=None):
    k = rd_title_key(imdb_id, season, episode)
    t = RD_TITLE_BLOCK.get(k)
    if t is None: return False
    if t <= now(): RD_TITLE_BLOCK.pop(k, None); return False
    return True

def rd_title_block_mark(imdb_id, season=None, episode=None):
    RD_TITLE_BLOCK[rd_title_key(imdb_id, season, episode)] = now() + RD_TITLE_BLOCK_TTL
    if len(RD_TITLE_BLOCK) > 4000:
        for k in [k for k, v in RD_TITLE_BLOCK.items() if v <= now()]: RD_TITLE_BLOCK.pop(k, None)

def rd_451_mark(ih):
    RD_451[ih] = now() + RD_451_TTL
    if len(RD_451) > 5000:
        for k in [k for k, v in RD_451.items() if v <= now()]: RD_451.pop(k, None)

def rd_account_torrents(timeout=2.5, force=False):
    """4.25.0: torrents already on the Real-Debrid account (cached ~30 s)."""
    if not force and now() - RD_TORRENTS["at"] < 30.0:
        return RD_TORRENTS["list"]
    try:
        _, lst = rd_api_call("GET", "/torrents?limit=500", timeout=timeout)
        RD_TORRENTS["list"] = [t for t in (lst or []) if isinstance(t, dict)] if isinstance(lst, list) else []
        RD_TORRENTS["at"] = now()
    except Exception as e:
        pdiag("debrid: could not list account torrents: %s" % err(e))
        RD_TORRENTS["at"] = now() - 20.0   # retry soon, but don't hammer
    return RD_TORRENTS["list"]

def rd_pick_file(files, file_idx=None, season=None, episode=None):
    vids = [f for f in (files or []) if isinstance(f, dict) and any(str(f.get("path") or "").lower().endswith(e) for e in RD_VID_EXTS)]
    if not vids: return None
    if file_idx is not None:
        try:
            idx = int(file_idx)
            if 0 <= idx < len(files):
                f = files[idx]
                if f in vids: return f
        except Exception: pass
    if season is not None and episode is not None:
        pat = re.compile(r"s0*%d[ ._-]*e0*%d\b|\b%dx0*%d\b" % (int(season), int(episode), int(season), int(episode)), re.I)
        matched = [f for f in vids if pat.search(str(f.get("path") or ""))]
        if matched: return max(matched, key=lambda f: int(f.get("bytes") or 0))
    return max(vids, key=lambda f: int(f.get("bytes") or 0))

def rd_delete_quiet(tid, timeout=2.0):
    if not tid: return
    try: rd_api_call("DELETE", "/torrents/delete/" + str(tid), timeout=timeout)
    except Exception: pass

def rd_resolve_imdb_sync(kind, imdb_id, title="", season=None, episode=None, deadline=None, low_power=False):
    if not CFG["rd_token"] or not imdb_id: return None
    if rd_title_blocked(imdb_id, season, episode):
        pdiag("debrid: skip Real-Debrid for %s, title cached as RD blocked (all candidates 451) for 24 h" % imdb_id)
        return None
    if deadline is None: deadline = now() + CFG["rd_timeout"]
    def rem(): return max(0.4, deadline - now())
    is_series = (kind == "series")
    if is_series:
        if season is None or episode is None: return None
        t_url = "%s/stream/series/%s:%d:%d.json" % (CFG["rd_torrentio"], imdb_id, int(season), int(episode))
    else:
        t_url = "%s/stream/movie/%s.json" % (CFG["rd_torrentio"], imdb_id)
    if now() >= deadline: return None
    try:
        _, d = rd_http_json(t_url, timeout=min(3.0, rem()))
    except Exception as e:
        pdiag("debrid: torrentio error for %s: %s" % (imdb_id, err(e)))
        return None
    cands = rd_select_candidates((d or {}).get("streams"), is_series=is_series, low_power=low_power)
    n_all = len(cands)
    cands = [c for c in cands if not rd_451_cached(c["infoHash"])]
    skipped_451 = n_all - len(cands)
    if n_all and not cands:
        rd_title_block_mark(imdb_id, season, episode)
        pdiag("debrid: all %d candidate(s) for %s are cached 451 infringing_file; title marked RD blocked for 24 h" % (n_all, imdb_id))
        return None
    if n_all != len(cands):
        pdiag("debrid: skipping %d candidate(s) for %s cached as 451 infringing_file" % (n_all - len(cands), imdb_id))
    # 4.25.0: reuse torrents already on the account (e.g. a previously resolved or downloaded copy) before adding magnets
    acct = {}
    if cands and now() < deadline - 0.5:
        want = {c["infoHash"] for c in cands}
        for t in rd_account_torrents(timeout=min(2.5, rem())):
            h = str(t.get("hash") or "").strip().lower()
            if h in want and str(t.get("status") or "") not in ("magnet_error", "error", "virus", "dead"):
                prev = acct.get(h)
                if prev is None or (str(t.get("status")) == "downloaded" and str(prev.get("status")) != "downloaded"):
                    acct[h] = t
    if acct:
        # try candidates that are already on the account first (instant, no addMagnet), keeping their relative order
        cands = [c for c in cands if c["infoHash"] in acct] + [c for c in cands if c["infoHash"] not in acct]
    tries = 0
    n451 = skipped_451
    other_fail = 0
    exhausted = True
    for c in cands:
        if tries >= RD_TRIES or now() >= deadline:
            exhausted = False
            break
        if tries >= RD_TRIES or now() >= deadline: break
        tries += 1
        tid = None
        keep_tid = False
        preexisting = False
        try:
            ex = acct.get(c["infoHash"])
            if ex and ex.get("id"):
                tid = ex.get("id"); preexisting = True
                pdiag("debrid: reusing account torrent %s for %s (%s)" % (tid, imdb_id, c["infoHash"][:10]))
            else:
                _, added = rd_api_call("POST", "/torrents/addMagnet", {"magnet": "magnet:?xt=urn:btih:" + c["infoHash"]}, timeout=min(3.0, rem()))
                tid = (added or {}).get("id")
            if not tid or now() >= deadline:
                other_fail += 1
                continue
            _, info = rd_api_call("GET", "/torrents/info/" + str(tid), timeout=min(3.0, rem()))
            best = rd_pick_file((info or {}).get("files"), c.get("fileIdx"), season, episode)
            if not best or now() >= deadline:
                other_fail += 1
                continue
            already = [f for f in ((info or {}).get("files") or []) if isinstance(f, dict) and f.get("selected")]
            if preexisting and (info or {}).get("status") == "downloaded" and (info or {}).get("links") and len(already) == 1 and already[0].get("id") == best.get("id"):
                info2 = info   # already downloaded with exactly this file selected: its link is ready
            else:
                rd_api_call("POST", "/torrents/selectFiles/" + str(tid), {"files": str(best["id"])}, timeout=min(3.0, rem()))
                _, info2 = rd_api_call("GET", "/torrents/info/" + str(tid), timeout=min(3.0, rem()))
            if (info2 or {}).get("status") != "downloaded" or not (info2 or {}).get("links"):
                other_fail += 1
                continue
            _, un = rd_api_call("POST", "/unrestrict/link", {"link": info2["links"][0]}, timeout=min(3.0, rem()))
            dl_url = str((un or {}).get("download") or "")
            if not dl_url.startswith("http"):
                other_fail += 1
                continue
            fname = str((un or {}).get("filename") or best.get("path") or "")
            fsize = int((un or {}).get("filesize") or best.get("bytes") or 0)
            keep_tid = True
            return {
                "url": dl_url, "filename": fname, "filesize": fsize,
                "ctype": rd_ctype_for(fname, "video/mp4"),
                "imdb": imdb_id, "title": title or fname,
                "expires": now() + CFG["rd_ttl"],
            }
        except urllib.error.HTTPError as e:
            if e.code == 451:
                n451 += 1
                rd_451_mark(c["infoHash"])
                pdiag("debrid: candidate 451 infringing_file for %s (%s %s %s), cached 60 min, trying next" % (imdb_id, c["infoHash"][:10], c.get("res", ""), c.get("kind", "")))
            else:
                other_fail += 1
                pdiag("debrid: candidate HTTP %d for %s" % (e.code, imdb_id))
        except Exception as e:
            other_fail += 1
            pdiag("debrid: candidate error for %s: %s" % (imdb_id, err(e)))
        finally:
            if tid and not keep_tid and not preexisting:   # never delete torrents that were already on the account
                rd_delete_quiet(tid, timeout=1.5)
    if cands: pdiag("debrid: no playable Real-Debrid candidate for %s after %d attempt(s)" % (imdb_id, tries))
    if n_all and exhausted and other_fail == 0 and n451 >= n_all:
        rd_title_block_mark(imdb_id, season, episode)
        pdiag("debrid: all %d candidate(s) for %s returned 451 infringing_file; title marked RD blocked for 24 h" % (n_all, imdb_id))
    return None

def rd_resolve_vod_sync(path, meta_hint=None, timeout=None, low_power=False):
    if not CFG["rd_token"]: return None
    parsed = rd_parse_vod_path(path)
    if not parsed: return None
    kind, u, p, sid, ext = parsed
    rpath = redact(path)
    t = now()
    cached = RD_CACHE.get(rpath)
    if cached and cached.get("expires", 0) > t:
        RD["hits"] += 1; RD["last_title"] = cached.get("title") or rpath; RD["last_source"] = "real-debrid"
        return cached
    if RD_NEG.get(rpath, 0) > t:
        RD["misses"] += 1; RD["last_source"] = "upstream"
        return None
    budget = float(timeout if timeout is not None else CFG["rd_timeout"])
    deadline = now() + budget
    meta = dict(meta_hint) if isinstance(meta_hint, dict) else {}
    # 1. Check /dl queue metadata
    _, dl_key = dl_key_for(kind, sid, ext)
    dl_it = DL["by_key"].get(dl_key)
    if dl_it:
        meta.setdefault("title", dl_it.get("title") or "")
        if dl_it.get("season") is not None: meta.setdefault("season", dl_it.get("season"))
        if dl_it.get("episode") is not None: meta.setdefault("episode", dl_it.get("episode"))
        if kind == "series" and dl_it.get("item_id") and str(dl_it.get("item_id")) != str(sid):
            meta.setdefault("series_id", str(dl_it.get("item_id")))
    # 2. Check cached metadata
    mk = (kind, str(sid))
    cm = RD_META.get(mk)
    if cm and cm.get("expires", 0) > t:
        for k_, v_ in cm.items():
            if k_ != "expires" and v_ and not meta.get(k_): meta[k_] = v_
    # 3. Check profile backup
    if not meta.get("title") or (kind == "series" and (meta.get("season") is None or meta.get("episode") is None)):
        bm = rd_backup_meta(kind, sid)
        if bm:
            for k_, v_ in bm.items():
                if v_ is not None and v_ != "" and not meta.get(k_): meta[k_] = v_
    # 4. Check Xtream player_api.php for title/imdb_id
    if (not meta.get("imdb") and (not meta.get("title") or kind == "movie")) and now() < deadline - 1.0:
        xm = rd_xtream_meta(kind, u, p, sid, series_id=meta.get("series_id"), timeout=min(2.0, max(0.5, deadline - now() - 0.5)))
        if xm:
            for k_, v_ in xm.items():
                if v_ is not None and v_ != "" and not meta.get(k_): meta[k_] = v_
    title = str(meta.get("title") or "")
    imdb = str(meta.get("imdb") or "")
    year = meta.get("year")
    if not imdb and title and now() < deadline - 0.6:
        try:
            imdb, norm_title = rd_cinemeta_imdb(kind, title, year=year, timeout=min(2.5, max(0.5, deadline - now() - 0.5)))
            if norm_title: title = norm_title
        except Exception as e:
            pdiag("debrid: cinemeta error for %s: %s" % (title[:60], err(e)))
    if imdb or title:
        RD_META[mk] = {"title": title, "year": year, "imdb": imdb, "season": meta.get("season"), "episode": meta.get("episode"), "expires": now() + 86400}
    if not imdb:
        RD["misses"] += 1; RD["last_title"] = title or rpath; RD["last_source"] = "upstream"
        pdiag("debrid: miss no-imdb for %s (title=%r s=%r e=%r)" % (rpath, title[:40], meta.get("season"), meta.get("episode")))
        RD_NEG[rpath] = now() + 300
        return None
    res = rd_resolve_imdb_sync(kind, imdb, title=title, season=meta.get("season"), episode=meta.get("episode"), deadline=deadline, low_power=low_power)
    if res:
        RD_CACHE[rpath] = res
        RD["hits"] += 1; RD["last_title"] = res.get("title") or title; RD["last_source"] = "real-debrid"
        pdiag("debrid: resolved %s -> %s (%.2f GB)" % (res.get("title") or rpath, urllib.parse.urlsplit(res["url"]).hostname or "rd", (res.get("filesize") or 0) / 1e9))
        return res
    RD["misses"] += 1; RD["fallbacks"] += 1; RD["last_title"] = title or rpath; RD["last_source"] = "upstream"
    RD_NEG[rpath] = now() + 300
    return None

async def rd_resolve_vod(path, meta_hint=None, low_power=False, timeout=None):
    if not CFG["rd_token"]: return None
    budget = float(CFG["rd_timeout"] if timeout is None else timeout)
    loop = asyncio.get_running_loop()
    try:
        return await asyncio.wait_for(loop.run_in_executor(None, rd_resolve_vod_sync, path, meta_hint, budget, low_power), timeout=budget + 0.5)
    except asyncio.TimeoutError:
        RD["misses"] += 1; RD["fallbacks"] += 1; RD["last_source"] = "upstream"
        pdiag("debrid: timed out (%.1fs) for %s -> falling back to upstream" % (budget, redact(path)))
        return None
    except Exception as e:
        RD["misses"] += 1; RD["fallbacks"] += 1; RD["last_source"] = "upstream"
        pdiag("debrid: error for %s -> fallback: %s" % (redact(path), err(e)))
        return None

def rd_status():
    V = STATE["vod"]
    return {
        "enabled": bool(CFG["rd_token"]),
        "active": bool(V and not V.closed and getattr(V, "source", "") == "real-debrid"),
        "hits": RD["hits"],
        "misses": RD["misses"],
        "fallbacks": RD["fallbacks"],
        "last_title": RD["last_title"] or None,
        "last_source": RD["last_source"] or ("upstream" if CFG["upstream"] else None),
    }

class Vod:
    def __init__(self, path, owner="main", owner_primary=True):
        self.owner = owner; self.owner_primary = owner_primary; self.preempted = False; self.handoff_pending = False; self.path = path; self.url = CFG["upstream"] + path; self.size = None; self.ctype = "video/mp4"
        self.buf = Blocks(0); self.want = 0; self.seq = 0; self.active = set(); self.last_start = 0.0; self.task = None; self.closed = False; self.up = None
        self.ev = asyncio.Event(); self.err = None; self.clients = 0; self.idle_since = now(); self.paused = False
        self.sent = 0; self.got = 0; self.reconnects = 0; self.restarts = 0; self.send_rate = 0.0; self.intake_rate = 0.0; self.cons_rate = 0.0
        self.sp = None; self.fails = 0; self.fail_t0 = 0.0; self.last_data = 0.0; self.br = 0.0   # 4.20.0
        self.err_at = 0.0; self.up_rate = 0.0; self.up_t = 0.0; self.up_b = 0; self.pins = []; self.cl = {}; self.head_done = False; self.detours = 0; self.pin_hits = 0; self.host = host_pick(); self.zero = 0; self.nofile = 0; self.detouring = 0
        self.rd_url = None; self.rd_ctype = None; self.rd_title = ""; self.source = "upstream"; self.rd_fails = 0   # 4.23.0
        self.tail_task = None; self.tail_started = False   # 4.28.0: parallel MKV/MP4 tail prefetch on RD
    # 4.18.1: the read-ahead window is fixed 256 KB blocks (Blocks): no big copies (4.17.1) and no heap fragmentation.
    def sp_on(self): return self.sp is not None and not self.sp.bad
    def sp_has(self, o): return self.sp_on() and self.sp.has(o)
    def sp_attach(self):
        """4.20.0: open (or re-open, for a resume) this title's disk spool"""
        if not spool_ready(): return
        try:
            self.sp = Spool(self.path)
            if self.sp.size: self.size = self.sp.size; self.ctype = self.sp.ctype or self.ctype
            spool_evict(self.sp.key)
            if self.sp.R: pdiag("vod spool: resume with %.0f MB already on disk" % (self.sp.stored() / MB))
        except Exception as e:
            SPOOL["errors"] += 1; SPOOL["err"] = err(e); self.sp = None; pdiag("spool: could not open, RAM only:", err(e))
    def ahead_cap(self): return (min(SPOOL["mb"], SPOOL["cap_mb"]) if self.sp_on() else CFG["vod_ahead_mb"]) * MB
    def caching_on_pause(self):
        """4.23.0: True while TV is paused (clients==0) and spool continues pulling ahead into local NAS cache"""
        if not CFG["cache_on_pause"] or not self.sp_on() or self.closed or self.err: return False
        if self.clients > 0 or not self.feeding(): return False
        if self.size is not None and self.we >= self.size: return False
        if (self.we - self.want) >= self.ahead_cap(): return False
        if self.sp.stored() >= SPOOL["cap_mb"] * MB: return False
        if now() - self.idle_since >= CFG["pause_cache_max_s"]: return False
        return True
    def preempt_upstream(self):
        """4.27.0: immediately drop iBoostv upstream so primary TV gets the slot with zero delay"""
        self.preempted = True; self.handoff_pending = True
        if self.task: self.task.cancel(); self.task = None
        if self.up: self.up.close(); self.up = None
        self.notify()
    async def handoff_to_rd(self):
        """4.27.0: resolve Real-Debrid for a preempted secondary VOD session so the app can reopen at the same timestamp"""
        try:
            self.buf.reset(0); self.size = None; self.pins = []; self.want = 0; self.err = None
            if self.sp is not None:
                try: self.sp.close()
                except Exception: pass
                self.sp = None
            ok = False
            if CFG["rd_token"]:
                ok = await self.resolve_debrid()
            if ok and not self.closed:
                self.preempted = False; self.handoff_pending = False
                slot_mark_handoff(self.owner, "reopen_rd", self.path)
                log("slot handoff -> real-debrid for %s: %s" % (self.owner, redact(self.path)))
                await self.start(0)
            else:
                self.err = "slot_busy"; self.handoff_pending = False
                slot_mark_deny(self.owner, self.path)
                slot_mark_handoff(self.owner, "unavailable", self.path, SLOT_MSG)
                log("slot handoff unavailable for %s: %s" % (self.owner, redact(self.path)))
                self.close()
                if STATE["vod_sec"] is self: STATE["vod_sec"] = None
        except Exception as e:
            log("handoff_to_rd error:", err(e))
            self.err = "slot_busy"; self.handoff_pending = False
            slot_mark_deny(self.owner, self.path)
            slot_mark_handoff(self.owner, "unavailable", self.path, SLOT_MSG)
            self.close()
            if STATE["vod_sec"] is self: STATE["vod_sec"] = None
    async def resolve_debrid(self, meta_hint=None):
        # 4.28.3: primary (main TV) waits at most ~3 s for Real-Debrid, then falls back to the provider.
        # Secondary / Jake keeps the full RD timeout so debrid-only can still finish a real RD lookup.
        budget = None
        if self.owner_primary:
            budget = float(CFG.get("rd_primary_budget", 3.0))
        res = await rd_resolve_vod(self.path, meta_hint=meta_hint, low_power=(not self.owner_primary), timeout=budget)
        if res and res.get("url"):
            self.rd_url = res["url"]; self.rd_ctype = res.get("ctype") or "video/mp4"
            self.rd_title = res.get("title") or ""; self.source = "real-debrid"
            return True
        self.rd_url = None; self.source = "upstream"
        return False
    @property
    def ws(self):
        s = self.buf.start
        if self.sp_on():   # the window starts where the contiguous spooled run that ends at the newest byte starts
            p = self.buf.end - 1 if self.buf.end > self.buf.start else self.buf.start - 1
            r = rg_find(self.sp.R, p) if p >= 0 else None
            if r and r[1] >= self.buf.start: s = min(s, r[0])
        return s
    @property
    def we(self): return self.buf.end
    def reset(self, off): self.buf.reset(off)
    def add(self, d):
        o = self.buf.end; self.buf.add(d); self.last_data = now()
        if self.sp is not None and not self.sp.bad:
            if self.size and self.sp.size != self.size: self.sp.size = self.size; self.sp.ctype = self.ctype
            self.sp.write(o, d); self.sp.save()
    def trim(self, keep):
        if self.sp_on(): keep = max(keep, self.buf.end - int(SPOOL["ram_mb"] * MB))   # 4.20.0: RAM is only the hot cache of the newest bytes
        self.buf.drop_before(keep)
    def get(self, pos, limit=BLK):
        d = self.buf.get(pos, limit)
        if d: return d
        if self.sp_on(): return self.sp.read(pos, limit)
        return b""
    def notify(self): self.ev.set(); self.ev = asyncio.Event()
    def near(self, o):
        """in RAM, or arriving soon (a fresh provider burst of tens of MB/s beats a 1.7 s reopen for a seek a few MB ahead)"""
        if self.sp_has(o): return True   # 4.20.0: on disk
        if not self.closed and not self.detouring and not self.feeding(): return self.ws <= o < self.we   # 4.19.3: nothing is arriving (idle-closed / probe-only window): nothing is "soon"
        r = self.up_rate if now() - self.up_t < 0.6 else 0.0
        return self.ws <= o <= self.we + 2 * MB + int(max(self.intake_rate, min(r * 1.5, 48 * MB)))
    def feeding(self): return self.task is not None and not self.task.done()
    def url_now(self):
        return self.rd_url if self.rd_url else host_url(self.host, self.path)
    # ---- 4.19.1: head/tail probe copies. The window (the thing that keeps the TV fed) is never thrown away for a probe.
    def pin_add(self, start, data):
        if data and self.sp_on() and self.size: self.sp.write(start, data)   # 4.20.0: probe copies also land on disk
        segs = sorted(self.pins + [(start, bytes(data))], key=lambda x: x[0]); out = []
        for s, d in segs:
            if out and s <= out[-1][0] + len(out[-1][1]):
                ps, pd = out[-1]; cut = ps + len(pd) - s
                if cut < len(d): out[-1] = (ps, pd + d[cut:])
            else: out.append((s, d))
        self.pins = out
    def pin_get(self, pos, limit=BLK):
        for s, d in self.pins:
            if s <= pos < s + len(d): o = pos - s; return memoryview(d)[o:o + min(limit, len(d) - o)]
        return None
    def zone(self, o):
        """size of the head/tail probe fetch if o lies in a probe zone, else 0"""
        if o < HEAD_Z: return HEAD_Z - o
        if self.size and o >= self.size - TAIL_Z: return self.size - o
        return 0
    def valuable(self): return (self.we - self.ws >= 3 * MB) and not (self.size and self.ws >= self.size - TAIL_Z)
    def harvest(self):
        """copy the head / tail parts of the window into pins before the window moves or is trimmed away"""
        if self.sp_on(): return   # 4.20.0: the spool already holds them
        ws, we = self.ws, self.we
        if we <= ws: return
        if ws < HEAD_Z and we - ws >= 16384: self.pin_add(ws, self.buf.read(ws, min(we, HEAD_Z) - ws))
        if self.size and we > self.size - TAIL_Z:
            s = max(ws, self.size - TAIL_Z)
            if we - s >= 1: self.pin_add(s, self.buf.read(s, we - s))
    def note(self, seq, pos, n):
        """a TV connection read n bytes of the window and is now at pos; the window follows the connection that is really
        playing (longest-running reader that moved in the last 6 s), not whichever connection was opened last (4.19.1)"""
        t = now(); c = self.cl.get(seq)
        if c is None: c = self.cl[seq] = [pos, 0, t]
        c[0] = pos; c[1] += n; c[2] = t
        best = None
        for s, x in self.cl.items():
            if t - x[2] < 6 and (best is None or (x[1], s) > (best[1], best[3])): best = (x[0], x[1], x[2], s)
        if best: self.want = best[0]
    def pause_up(self):
        was = self.task is not None and not self.task.done()
        if self.task: self.task.cancel()
        if self.up: self.up.close(); self.up = None
        return was
    async def _stop_task(self):
        """4.28.0: cancel and await the old upstream task so two provider connections never overlap (prevents HTTP 458)"""
        t = self.task; self.task = None
        had = (t is not None and not t.done()) or (self.up is not None)
        if t and not t.done(): t.cancel()
        if self.up: self.up.close(); self.up = None
        if t:
            try: await asyncio.wait_for(asyncio.shield(t), timeout=1.5)
            except BaseException: pass
        return had
    def _maybe_prefetch_tail(self):
        """4.28.0: on RD (parallel-safe CDN), prefetch last TAIL_Z bytes of MKV/MP4 in parallel with head so Cues/moov seek is instant"""
        if self.tail_started or self.closed or not self.rd_url or not self.size: return
        if self.size <= HEAD_Z + TAIL_Z: return
        if not self.path.lower().endswith((".mkv", ".mp4", ".m4v", ".mov")): return
        tail_off = self.size - TAIL_Z
        if self.pin_get(tail_off, 1) is not None or self.sp_has(tail_off):
            self.tail_started = True; return
        self.tail_started = True
        self.tail_task = asyncio.ensure_future(self._prefetch_tail(tail_off, TAIL_Z))
    async def _prefetch_tail(self, off, n):
        t0 = now(); up = None
        try:
            up = await Upstream().open(self.rd_url, rng=off, timeout=10)
            if up.status not in (200, 206): return
            got = bytearray()
            while len(got) < n and not self.closed:
                d = await up.read(CHUNK, 8.0)
                if not d: break
                got += d
            if got and not self.closed:
                self.pin_add(off, bytes(got[:n]))
                pdiag("vod tail prefetch %.2f-%.2f MB pinned in %.2fs (rd)" % (off / MB, (off + len(got)) / MB, now() - t0))
        except asyncio.CancelledError:
            pass
        except Exception as e:
            pdiag("vod tail prefetch failed:", err(e))
        finally:
            if up: up.close()
    def resume_up(self):
        if self.closed or self.size is None or self.we >= self.size: return
        if self.task is None or self.task.done(): self.task = asyncio.ensure_future(self.run())
    async def detour(self, off, n):
        """4.19.1: fetch [off, off+n) for a head/tail probe WITHOUT touching the read-ahead window. The account allows one
        provider connection, so the window's upstream is paused meanwhile and resumed at the exact byte afterwards."""
        if self.rd_url and self.size and off >= self.size - TAIL_Z and self.tail_task and not self.tail_task.done():
            try: await asyncio.wait_for(asyncio.shield(self.tail_task), timeout=8.0)
            except BaseException: pass
            if self.pin_get(off, 1) is not None: return
        self.detours += 1; STATS["vod_detours"] += 1
        if self.size and off >= self.size - TAIL_Z and off >= HEAD_Z: off = self.size - TAIL_Z; n = TAIL_Z   # tail probe: take the whole tail zone once, later probes at any offset in it hit
        n = max(1, min(n, TAIL_Z)); was = await self._stop_task(); t0 = now(); self.detouring += 1
        try:
            if was and not self.rd_url: await asyncio.sleep(min(CFG["gap"], float(env("NF_SEEK_GAP", "0.6"))))
            up = await Upstream().open(self.url_now(), rng=off)   # open-ended on purpose: the provider paces a closed range at real time (8 MB took 7-40 s) but bursts an open one; we just stop reading after n bytes
            try:
                if up.status != 206 and off != 0: raise IOError("provider ignores Range")
                got = bytearray()
                while len(got) < n:
                    d = await up.read(CHUNK, CFG["up_timeout"])
                    if not d: break
                    got += d
            finally: up.close()
            if got: self.pin_add(off, bytes(got[:n]))
            pdiag("vod probe %.2f-%.2f MB served from side fetch (%.1fs), window %.1f-%.1f kept" % (off / MB, (off + len(got)) / MB, now() - t0, self.ws / MB, self.we / MB))
        except Exception as e:
            pdiag("vod probe fetch failed:", err(e))
        finally:
            if was: await asyncio.sleep(0.3)
            self.resume_up(); self.detouring -= 1
    async def start(self, off):
        self.harvest()
        had = await self._stop_task()
        self.restarts += 1; STATS["vod_restarts"] += 1; self.last_start = now()
        if had and not self.rd_url: await asyncio.sleep(min(CFG["gap"], float(env("NF_SEEK_GAP", "0.6"))))   # 4.28.0: let provider close old socket (1 connection)
        at = off
        if self.sp_has(off): at = self.sp.run_end(off)   # 4.20.0: bytes already on disk - the provider continues after them
        self.reset(at); self.want = off; self.err = None; self.cl = {}
        if self.size and at >= self.size: self.task = None; self.notify(); return   # the whole rest is on disk: no provider connection
        self.task = asyncio.ensure_future(self.run())
    async def run(self):
        backoff = [0.2, 0.5, 1, 2, 4, 6, 8, 10, 12, 15]; fails = 0; gotmark = 0
        while not self.closed:
            try:
                if self.size is not None and self.we >= self.size: return
                g0 = self.got
                self.up = await Upstream().open(self.url_now(), rng=self.we, timeout=host_open_timeout(15))
                h = self.up.headers; ct = h.get("content-type", self.ctype)
                if self.rd_url and ct.lower().split(";")[0].strip() in ("application/force-download", "application/octet-stream", ""):
                    ct = self.rd_ctype or self.ctype
                self.ctype = ct
                m = re.search(r"/(\d+)", h.get("content-range", ""))
                nsz = None
                if m: nsz = int(m.group(1))
                elif self.up.status == 200 and "content-length" in h:
                    if self.we != 0: raise IOError("provider ignores Range")
                    nsz = int(h["content-length"])
                if nsz is not None:
                    if self.size is not None and nsz != self.size:
                        self.pins = []   # 4.19.2: cached probe copies belong to a different file
                        if self.sp_on(): self.sp.reset(); pdiag("vod spool: provider file changed size, spool cleared")
                    self.size = nsz
                    self._maybe_prefetch_tail()
                skip = None
                while not self.closed:
                    ahead = self.we - self.want; ahead_cap = self.ahead_cap()
                    if self.clients <= 0 and CFG["cache_on_pause"] and self.sp_on():
                        if self.sp.stored() >= SPOOL["cap_mb"] * MB or ahead >= ahead_cap or (now() - self.idle_since >= CFG["pause_cache_max_s"]):
                            self.up.close(); self.up = None; self.notify(); return
                    if ahead > ahead_cap:   # far enough ahead: let TCP backpressure hold the provider
                        await asyncio.sleep(0.1); continue
                    d = await self.up.read(CHUNK, CFG["up_timeout"] if ahead >= 32 * MB else min(6.0, CFG["up_timeout"]))   # 4.19.1: thin window -> do not sit 12 s on a stuck provider connection
                    if not d: break
                    if self.got == g0: host_mark_good(self.host)
                    self.add(d); self.got += len(d)
                    t_ = now()
                    if self.up_t == 0 or t_ - self.up_t > 2: self.up_t = t_; self.up_b = self.we - len(d); self.up_rate = 0.0   # new burst
                    elif t_ - self.up_t >= 0.4: self.up_rate = (self.we - self.up_b) / (t_ - self.up_t); self.up_t = t_; self.up_b = self.we
                    if self.got - gotmark > 1 << 20: fails = 0; gotmark = self.got; self.zero = 0; self.nofile = 0; self.fails = 0
                    if self.sp_on() and self.sp.has(self.we) and (self.size is None or self.we < self.size):   # 4.20.0: reached bytes that are on disk already: jump over them
                        skip = self.sp.run_end(self.we); self.notify(); break
                    if not self.head_done and self.ws == 0 and self.we >= HEAD_Z: self.harvest(); self.head_done = True   # keep the file header before it is trimmed
                    self.trim(self.want - int(CFG["vod_back_mb"] * MB))   # drop what the TV has already played (keep NF_VOD_BACK_MB for reconnects / small seeks back)
                    self.notify()
                self.up.close(); self.up = None
                if skip is not None:
                    if self.size is not None and skip >= self.size: self.buf.reset(skip); self.notify(); return
                    self.buf.reset(skip); continue
                if self.size is not None and self.we >= self.size: self.notify(); return
                raise IOError("upstream ended early")
            except asyncio.CancelledError:
                raise
            except Exception as e:
                if self.closed: return
                fails += 1; self.fails = fails; self.reconnects += 1
                if fails == 1: self.fail_t0 = now()
                STATS["vod_resumes"] += 1; STATS["upstream_drops"] += 1; STATS["last_error"] = "vod: %s" % err(e)
                if self.got - g0 < 65536: self.zero += 1   # this attempt delivered (almost) nothing: refused, timeout, empty or 5-byte body
                if self.got - g0 < 65536 and nofile_err(e, self.got - g0): self.nofile += 1   # 4.21.1: only real 'no file' answers
                elif self.got - g0 >= 65536: self.nofile = 0
                pdiag("vod", redact(self.path), "drop at %.1f MB (ahead %.1f MB, fail %d, host %d):" % (self.we / MB, (self.we - self.want) / MB, fails, self.host % (1 + len(CFG["alts"]))), err(e))
                if self.up: self.up.close(); self.up = None
                if self.rd_url:
                    self.rd_fails += 1
                    if self.rd_fails >= 2 or any(code in str(e) for code in ("HTTP 403", "HTTP 404", "HTTP 410", "HTTP 451")):
                        if not self.owner_primary and primary_slot_busy():
                            self.err = "slot_busy"; slot_mark_deny(self.owner, self.path); self.notify(); return
                        pdiag("debrid: CDN error on %s (%s) -> falling back to upstream" % (redact(self.path), err(e)))
                        self.rd_url = None; self.source = "upstream"; RD_CACHE.pop(redact(self.path), None)
                        RD["fallbacks"] += 1; RD["last_source"] = "upstream"
                        fails = 0; self.fails = 0; self.zero = 0; self.nofile = 0
                        await asyncio.sleep(0.2); continue
                if fails > 30 and now() - self.fail_t0 > CFG["outage_s"]: self.err = err(e); self.err_at = now(); pdiag("vod gave up after %d failures in %.0f s" % (fails, now() - self.fail_t0)); self.notify(); return
                if (not self.owner_primary) and (not self.rd_url) and self.size is None and self.fail_t0 and now() - self.fail_t0 >= 11.0 and fails >= 2:
                    self.err = "provider has no stream for this title: " + err(e); self.err_at = now()
                    pdiag("vod", redact(self.path), "source unavailable after %.0f s of provider errors - telling the TV" % (now() - self.fail_t0))
                    self.notify(); return
                if self.size is None and self.nofile >= 3:   # 4.19.1: the provider never gave a real file (200 + a few bytes, empty body): tell the TV at once instead of after 30 s of retries. 4.21.1: timeouts / connection errors / 5xx are not counted
                    self.err = "provider has no stream for this title: " + err(e); self.err_at = now(); MISSING[redact(self.path)] = time.time(); del_sp = self.sp; self.sp = None
                    if del_sp is not None:
                        try: del_sp.close(); spool_rm(del_sp.key)
                        except Exception: pass
                    pdiag("vod", redact(self.path), "unavailable at the provider (no file after 3 tries) - telling the TV"); self.notify(); return
                es = str(e)
                is_458 = "HTTP 458" in es
                is_429 = "HTTP 429" in es
                if self.clients <= 0 and (is_458 or is_429 or (not self.owner_primary and self.size is None and fails >= 2)):
                    pdiag("vod %s stopping background retries on %s (no clients)" % (redact(self.path), "458" if is_458 else "429"))
                    return
                if not self.rd_url and len(host_list()) > 1 and self.zero >= 1 and ((not is_458 and not is_429 and transient_err(e)) or (is_458 and fails >= 3 and fails % 3 == 0) or (is_429 and self.zero >= 2 and self.zero % 2 == 0)):
                    self.host = host_mark_bad(self.host, err(e))
                if is_458:
                    wait_s = min(12.0, 2.5 * fails)
                elif is_429:
                    wait_s = min(20.0, 3.5 * fails)
                else:
                    wait_s = max(backoff[min(fails - 1, len(backoff) - 1)], min(2.0 * self.zero, 6.0) if self.zero >= 2 else 0)
                await asyncio.sleep(wait_s)
    def close(self):
        self.closed = True
        if self.task: self.task.cancel()
        if self.up: self.up.close()
        if self.sp is not None:
            try: self.sp.close()
            except Exception: pass
        try:
            if self.size and not self.err:
                self.harvest()
                if self.pins: PINCACHE.clear(); PINCACHE[self.path] = (now(), self.pins, self.size, self.ctype)   # 4.19.2: only the last title's copies (<= 20 MB)
        except Exception: pass
        self.buf.reset(self.buf.end)   # 4.18.1: release the window now (do not wait for the garbage collector)
        self.pins = []
        self.notify()

def _vod_meta_hint(query):
    if not query: return None
    qs = urllib.parse.parse_qs(query, keep_blank_values=False)
    mh = {}
    if qs.get("nf_t"): mh["title"] = qs["nf_t"][0][:140]
    if qs.get("nf_im"): mh["imdb"] = qs["nf_im"][0][:32]
    if qs.get("nf_y"):
        try: mh["year"] = int(qs["nf_y"][0][:4])
        except Exception: pass
    if qs.get("nf_s"):
        try: mh["season"] = int(qs["nf_s"][0])
        except Exception: pass
    if qs.get("nf_e"):
        try: mh["episode"] = int(qs["nf_e"][0])
        except Exception: pass
    return mh or None



JAKE_WIFI = {"too_large": False, "mbps": None, "path": ""}
JAKE_RDONLY = {"blocked": False, "path": "", "log_at": 0.0}

def _mkv_duration_s(data):
    scale = 1000000
    j = data.find(b"\x2a\xd7\xb1")
    if j >= 0 and j + 4 < len(data):
        sl = data[j + 3] & 0x7f
        if 1 <= sl <= 8 and j + 4 + sl <= len(data):
            scale = int.from_bytes(data[j + 4:j + 4 + sl], "big") or 1000000
    pos = 0
    while True:
        i = data.find(b"\x44\x89", pos)
        if i < 0 or i + 3 >= len(data):
            return None
        b = data[i + 2]
        if b in (0x84, 0x88):
            ln = b & 0x7f
            if i + 3 + ln <= len(data):
                raw = data[i + 3:i + 3 + ln]
                dur = struct.unpack(">f", raw)[0] if ln == 4 else struct.unpack(">d", raw)[0]
                sec = dur * scale / 1e9
                if 60 < sec < 36000:
                    return sec
        pos = i + 2

def _mp4_duration_s(data):
    i = 0
    while True:
        j = data.find(b"mvhd", i)
        if j < 4:
            return None
        ver = data[j + 4]
        try:
            if ver == 1 and j + 32 <= len(data):
                ts = struct.unpack(">I", data[j + 24:j + 28])[0]
                du = struct.unpack(">Q", data[j + 28:j + 36])[0]
            else:
                ts = struct.unpack(">I", data[j + 16:j + 20])[0]
                du = struct.unpack(">I", data[j + 20:j + 24])[0]
            if ts > 0 and du > 0:
                sec = du / ts
                if sec > 1:
                    return sec
        except Exception:
            pass
        i = j + 4

def jake_source_mbps(V):
    """Bitrate of the file Jake would play, from container duration and size."""
    try:
        if not V or not V.size or V.size < 1000000:
            return None
        head = b""
        tail = b""
        if V.sp_on() and V.sp:
            if V.sp.has(0):
                head = V.sp.read(0, min(V.size, 2 * MB))
            if V.size > 2 * MB and V.sp.has(V.size - 1):
                tail = V.sp.read(max(0, V.size - 6 * MB), min(V.size, 6 * MB))
        if not head:
            try:
                g = V.get(0, min(V.size, 2 * MB))
                if g:
                    head = bytes(g)
            except Exception:
                pass
        sec = None
        if head.startswith(b"\x1a\x45\xdf\xa3"):
            sec = _mkv_duration_s(head)
        elif b"ftyp" in head[:64] or b"moov" in head[:64]:
            sec = _mp4_duration_s(head) or (_mp4_duration_s(tail) if tail else None)
        else:
            sec = _mkv_duration_s(head) or _mp4_duration_s(head) or (_mp4_duration_s(tail) if tail else None)
        if not sec:
            is_ser = "/series/" in (V.path or "")
            if V.size > (4.5e9 if is_ser else 11.0e9):
                sec = 2700.0 if is_ser else 7200.0
            else:
                return None
        return V.size * 8.0 / sec / 1e6
    except Exception:
        return None

def jake_too_large(V):
    if not V or getattr(V, "owner_primary", True):
        return False
    if getattr(V, "source", "") == "real-debrid":
        JAKE_WIFI.update(too_large=False, mbps=None, path=redact(V.path))
        return False
    mbps = jake_source_mbps(V)
    too = bool(mbps and mbps > 12.0)
    JAKE_WIFI.update(too_large=too, mbps=round(mbps, 1) if mbps else None, path=redact(V.path))
    if too:
        pdiag("jake wifi: only source is %.1f Mbps, too large for this TV" % mbps)
    return too

async def serve_vod(path, headers, w, r=None, cli=None, query=""):
    is_primary = (not cli) or cli["primary"]
    owner = (cli["id"] if cli else "main")
    state_key = "vod" if is_primary else "vod_sec"
    meta_hint = _vod_meta_hint(query)
    m = re.match(r"bytes=(\d*)-(\d*)", headers.get("range", ""))
    off = int(m.group(1)) if m and m.group(1) else 0
    endreq = int(m.group(2)) if m and m.group(2) else None
    V = STATE[state_key]; myseq = None; cs = None
    if V and V.path == path and not V.closed and not getattr(V, "handoff_pending", False):
        V.seq += 1; myseq = V.seq; V.active.add(myseq)
        if not V.near(off) and V.pin_get(off, 1) is None and not V.sp_has(off) and CFG["seek_debounce"] > 0 and len(V.active) > 1:
            await asyncio.sleep(CFG["seek_debounce"])
            if V.seq != myseq: STATS["seeks_coalesced"] += 1
    try:
        # If a secondary handoff is currently resolving RD, wait briefly for it to settle
        if not is_primary and STATE["vod_sec"] and STATE["vod_sec"].path == path and getattr(STATE["vod_sec"], "handoff_pending", False):
            tw = now()
            while STATE["vod_sec"] and STATE["vod_sec"].path == path and getattr(STATE["vod_sec"], "handoff_pending", False) and now() - tw < 12:
                await asyncio.sleep(0.15)
        async with GATE:
            V2 = STATE[state_key]
            if V2 and V2.path == path and V2.err and now() - V2.err_at > (CFG["dead_ttl"] if V2.err.startswith("provider has no stream") else 8):
                V2.close(); STATE[state_key] = None; V2 = None
            if not V2 or V2.path != path or V2.closed:
                if is_primary:
                    await stop_all("switch to vod " + redact(path), for_primary=True)
                    V2 = Vod(path, owner=owner, owner_primary=True); STATE["vod"] = V2; V2.sp_attach()
                    has_spool = bool(V2.sp_on() and V2.size and V2.sp.run_end(0) >= min(V2.size, 50 * MB))
                    if CFG["rd_token"] and not has_spool:
                        if await V2.resolve_debrid(meta_hint=meta_hint):
                            if V2.sp_on() and V2.sp.stored() > 0: V2.sp.reset(); V2.size = None
                else:
                    # 4.28.2: Secondary VOD; when rd_only is set, try Real-Debrid first, then fully-spooled/downloaded local copy, NEVER open provider upstream
                    rd_only = ("nf_rdonly=1" in (query or "")) or (headers.get("x-nf-debrid-only") == "1")
                    JAKE_WIFI.update(too_large=False, mbps=None, path="")
                    JAKE_RDONLY.update(blocked=False, path="")
                    V2 = Vod(path, owner=owner, owner_primary=False); V2.sp_attach()
                    has_spool = bool(V2.sp_on() and V2.size and V2.sp.run_end(0) >= min(V2.size, 50 * MB))
                    fully_spooled = bool(V2.sp_on() and V2.size and V2.sp.run_end(0) >= V2.size)
                    rd_ok = False
                    huge_spool = bool(has_spool and V2.size and V2.size > ((1.5e9) if "/series/" in path else (4.0e9)))
                    if CFG["rd_token"] and (rd_only or not has_spool or huge_spool):
                        rd_ok = await V2.resolve_debrid(meta_hint=meta_hint)
                        if huge_spool and not rd_only:
                            pdiag("debrid: secondary huge spool %.2f GB, RD %s" % (V2.size / 1e9, "chosen" if rd_ok else "unavailable, keeping spool"))
                        if rd_ok and V2.sp_on() and V2.sp.stored() > 0:
                            V2.sp.reset(); V2.size = None
                    if rd_only and not rd_ok and not fully_spooled:
                        V2.close()
                        rp = redact(path)
                        if JAKE_RDONLY.get("path") != rp or now() - JAKE_RDONLY.get("log_at", 0) > 10:
                            JAKE_RDONLY["log_at"] = now()
                            pdiag("debrid-only: blocked upstream for %s" % rp)
                        JAKE_RDONLY.update(blocked=True, path=rp)
                        body = b"Not available on Real-Debrid right now"
                        w.write(b"HTTP/1.1 503 Service Unavailable\r\nContent-Type: text/plain\r\nContent-Length: %d\r\nX-NF-Reason: rd_only\r\nAccess-Control-Allow-Origin: *\r\nConnection: close\r\n\r\n" % len(body) + body)
                        return
                    if rd_ok or fully_spooled or has_spool:
                        if fully_spooled and not rd_ok: V2.source = "spool"
                        if STATE["vod_sec"] and not STATE["vod_sec"].closed:
                            STATE["vod_sec"].close()
                        STATE["vod_sec"] = V2
                    elif primary_slot_busy():
                        V2.close()
                        reply_slot_busy(w, owner, path); return
                    else:
                        had = False
                        if STATE["vod_sec"] and not STATE["vod_sec"].closed:
                            if STATE["vod_sec"].source != "real-debrid": had = True
                            STATE["vod_sec"].close(); STATE["vod_sec"] = None
                        if STATE["live"] and not getattr(STATE["live"], "owner_primary", True):
                            STATE["live"].close(); STATE["live"] = None; had = True
                        if STATE["dl"]:
                            dl_job = STATE["dl"]; STATE["dl"] = None
                            if await dl_stop_job(dl_job, "paused for secondary vod"): had = True
                        if had:
                            log("upstream closed: secondary vod", redact(path)); await asyncio.sleep(CFG["gap"])
                        STATE["vod_sec"] = V2
                        V2.source = "upstream"
                pc = PINCACHE.pop(path, None)
                if pc and now() - pc[0] < PINCACHE_TTL and pc[2] and off < pc[2]:
                    V2.pins = list(pc[1]); V2.size = pc[2]; V2.ctype = pc[3]
                if V2.pin_get(off, 1) is not None:   # 4.19.2: the TV is re-reading the header / index of a title we just had: answer from the copies, no provider open until it asks for real data
                    STATS["pin_cache_hits"] = STATS.get("pin_cache_hits", 0) + 1; V2.want = off
                elif V2.sp_has(off):   # 4.20.0: resume from the disk spool (size known from it); the provider continues after the spooled bytes
                    STATS["spool_resumes"] = STATS.get("spool_resumes", 0) + 1; V2.pins = []; await V2.start(off)
                else:
                    V2.pins = []
                    if not V2.sp_on() or not V2.sp.R: V2.size = None
                    await V2.start(off)
                if V is not None and myseq is not None: V.active.discard(myseq)
                V2.seq += 1; myseq = V2.seq; V2.active.add(myseq)
            elif myseq is None:
                V2.seq += 1; myseq = V2.seq; V2.active.add(myseq)
            V = V2
            if (not is_primary) and V.size and jake_too_large(V):
                body = b"This title's only source is too large for this TV's Wi-Fi"
                w.write(b"HTTP/1.1 503 Service Unavailable\r\nContent-Type: text/plain\r\nContent-Length: %d\r\nX-NF-Reason: jake-too-large\r\nAccess-Control-Allow-Origin: *\r\nConnection: close\r\n\r\n" % len(body) + body)
                return
            if V.err and V.err.startswith("provider has no stream"):   # 4.19.4: known-missing title - answer 502 below, never reopen the provider for each TV retry
                STATS["dead_title_hits"] = STATS.get("dead_title_hits", 0) + 1
            elif not V.near(off) and V.pin_get(off, 1) is None and not V.sp_has(off):
                z = V.zone(off)
                if z and (V.valuable() or (V.ws == 0 and V.size and off >= V.size - TAIL_Z)):
                    await V.detour(off, z)   # probe: keep the window (never kill byte-0 on tail probe)
                elif V.seq == myseq:
                    pdiag("vod seek to %.1f MB outside window %.1f-%.1f MB: restart upstream" % (off / MB, V.ws / MB, V.we / MB))
                    await V.start(off)   # seek outside the window: restart the single upstream at the new offset
    except BaseException:
        if V and myseq is not None: V.active.discard(myseq)
        raise
    def newest(): return not any(s > myseq for s in V.active)
    V.clients += 1; STATS["client_conns"] += 1
    cs = {"t0": now(), "sent": 0, "pin": 0, "starve": 0.0, "drain": 0.0, "why": "eof", "off": off}
    try:
        t0 = now()
        while V.size is None and V.err is None and now() - t0 < 30:
            try: await asyncio.wait_for(V.ev.wait(), 1)
            except asyncio.TimeoutError: pass
        if V.err and V.err.startswith("provider has no stream"):   # 4.20.0: unmistakable for the TV app: 404 + X-NF-Missing (and /status missing)
            cs["why"] = "404 missing"; MISSING[redact(path)] = time.time()
            w.write(b"HTTP/1.1 404 Not Found\r\nX-NF-Missing: 1\r\nAccess-Control-Allow-Origin: *\r\nAccess-Control-Expose-Headers: X-NF-Missing\r\nConnection: close\r\nContent-Length: 0\r\n\r\n"); return
        if V.err or V.size is None:
            cs["why"] = "502"; w.write(b"HTTP/1.1 502 Bad Gateway\r\nConnection: close\r\nContent-Length: 0\r\n\r\n"); return
        if off >= V.size:
            cs["why"] = "416"; w.write(("HTTP/1.1 416 Range Not Satisfiable\r\nContent-Range: bytes */%d\r\nContent-Length: 0\r\nConnection: close\r\n\r\n" % V.size).encode()); return
        last = min(endreq if endreq is not None else V.size - 1, V.size - 1)
        n = last - off + 1
        if m: hdr = "HTTP/1.1 206 Partial Content\r\nContent-Range: bytes %d-%d/%d\r\n" % (off, last, V.size)
        else: hdr = "HTTP/1.1 200 OK\r\n"
        w.write((hdr + "Content-Type: %s\r\nContent-Length: %d\r\nAccept-Ranges: bytes\r\nX-NF-Source: %s\r\nAccess-Control-Allow-Origin: *\r\nAccess-Control-Expose-Headers: X-NF-Source\r\nConnection: %s\r\n\r\n" % (V.ctype, n, V.source, "keep-alive" if getattr(w, "_nf_want_ka", False) else "close")).encode())
        pos = off; quiet = now(); wait0 = None; nodetour = 0.0
        chunk = (1024 * 1024) if endreq is None else BLK
        first_byte = None
        peer = ""
        try:
            pn = w.get_extra_info("peername"); peer = pn[0] if pn else ""
        except Exception:
            pass
        while pos <= last and not V.closed and not getattr(V, "preempted", False):
            d = V.get(pos, min(chunk, last + 1 - pos)) if (V.ws <= pos < V.we or V.sp_has(pos)) else b""
            if d:
                if wait0 is not None:
                    st = now() - wait0; wait0 = None; cs["starve"] = max(cs["starve"], st)
                    if st > 1.5: pdiag("vod client waited %.1fs for data at %.1f MB (window %.1f-%.1f MB)" % (st, pos / MB, V.ws / MB, V.we / MB))
                if first_byte is None: first_byte = now()
                w.write(d); pos += len(d); V.sent += len(d); cs["sent"] += len(d); quiet = now(); V.note(myseq, pos, len(d))
                if (not V.owner_primary) and V.sp_on() and V.size and not V.feeding() and not V.detouring and not primary_slot_busy():
                    try:
                        frontier = V.sp.run_end(pos)
                    except Exception:
                        frontier = 0
                    if frontier and frontier < V.size and now() - getattr(V, "fill_try", 0) > 8:
                        V.fill_try = now()
                        pdiag("vod spool: fill ahead from %.1f MB" % (frontier / MB))
                        await V.start(frontier)
                t1 = now(); await w.drain(); dd = now() - t1
                if dd > cs["drain"]: cs["drain"] = dd
                if dd > 3: BLKS["n"] += 1; BLKS["s"] += dd; BLKS["max"] = max(BLKS["max"], dd)   # 4.20.0: summarised once a minute (AVPlay reads in bursts)
                continue
            pd = V.pin_get(pos, min(BLK, last + 1 - pos))
            if pd is not None:   # head/tail probe copy
                w.write(pd); pos += len(pd); cs["pin"] += len(pd); V.pin_hits += 1; quiet = now(); await w.drain(); continue
            if r is not None and r.at_eof(): break   # the TV closed this connection
            if wait0 is None: wait0 = now()
            if pos < V.ws or pos > V.we + 2 * MB + int(V.intake_rate) or (not V.feeding() and not V.detouring):   # window is elsewhere (or nothing is feeding it)
                z = V.zone(pos)
                is_tail_probe = bool(V.size and pos >= V.size - TAIL_Z and V.ws == 0 and V.we >= 512 * 1024)
                if z and (V.valuable() or is_tail_probe) and now() > nodetour:   # probe read past its pinned copy: side fetch again, window stays
                    await asyncio.sleep(0.3)   # a probe that was only reading a little has usually closed by now (the proxy runs ahead of it by the socket buffers)
                    if r is not None and r.at_eof(): break
                    if V.pin_get(pos, 1) is not None or V.near(pos): continue
                    async with GATE:
                        if STATE[state_key] is V and not V.closed and not V.near(pos) and V.pin_get(pos, 1) is None: await V.detour(pos, z)
                    if V.pin_get(pos, 1) is None: nodetour = now() + 5
                    continue
                if V.sp_has(pos): continue   # 4.20.0
                if newest() or (not V.feeding() and not V.detouring):   # 4.19.3: an unfed window is restarted by whichever client is waiting, not only the newest
                    async with GATE:
                        if STATE[state_key] is V and not getattr(V, "preempted", False) and (newest() or not V.feeding()) and not V.near(pos):
                            pdiag("vod client at %.1f MB is newest again: move upstream" % (pos / MB)); await V.start(pos)
            if V.err or now() - quiet > CFG["client_stall"]: cs["why"] = "err" if V.err else "no data %ds" % CFG["client_stall"]; break
            ev = V.ev
            try: await asyncio.wait_for(ev.wait(), 1)
            except asyncio.TimeoutError: pass
    except (ConnectionError, asyncio.CancelledError, OSError) as e:
        cs["why"] = type(e).__name__
    finally:
        if cs is not None and V is not None:
            V.clients -= 1; V.idle_since = now(); V.active.discard(myseq); V.cl.pop(myseq, None)
            dur = now() - cs["t0"]
        else:
            if V is not None and myseq is not None: V.active.discard(myseq)
            dur = 0; cs = {"off": 0, "sent": 0, "pin": 0, "starve": 0, "drain": 0, "why": "early"}
        if dur > 3 or cs["sent"] > MB:
            log("vod client %s off=%.1fMB served=%.1fMB (+%.1fMB probe copy) in %.1fs, longest wait %.1fs, longest send block %.1fs, ended: %s" % (redact(path), cs["off"] / MB, cs["sent"] / MB, cs["pin"] / MB, dur, cs["starve"], cs["drain"], cs["why"]))
        try:
            want = bool(getattr(w, "_nf_want_ka", False))
            body_n = (last - off + 1) if "last" in locals() and last >= off else 0
            got = cs.get("sent", 0) + cs.get("pin", 0)
            if want and body_n > 0 and got >= body_n and not w.is_closing():
                w._nf_reuse = True
            ttfb = (first_byte - cs["t0"]) if "first_byte" in locals() and first_byte is not None else -1.0
            who = ""
            try:
                who = peer if "peer" in locals() else ""
            except Exception:
                who = ""
            if str(who).endswith(".79") or (cli and cli.get("id") == "jake"):
                log("vod range %s conn=%d %s conn=%s range=%s off=%d len=%d sent=%d ttfb=%.3fs total=%.3fs reuse=%s ended=%s" % (
                    who, getattr(w, "_nf_conn", 0), getattr(w, "_nf_ver", "?"), headers.get("connection", "-"),
                    headers.get("range", "-"), off, body_n, got, ttfb, dur, bool(getattr(w, "_nf_reuse", False)), cs.get("why")))
        except Exception as e:
            if CFG["log"] == "debug": log("vod ka:", e)

# ---------------------------------------------------------------- 4.12 profile backup
BK_KEY = re.compile(r"^nf_[A-Za-z0-9_]{1,80}$")
BK_FILE = re.compile(r"^profiles-\d{8}-\d{6}-\d{3}\.json$")
CORS = "Access-Control-Allow-Origin: *\r\nAccess-Control-Allow-Methods: GET, PUT, POST, OPTIONS\r\nAccess-Control-Allow-Headers: Content-Type, X-NF-Device\r\n"
def bk_info(keys):
    """same rule as NickFlix backup.js bkInfo: how much real user data a key set holds"""
    try: pl = (json.loads(keys.get("nf_profiles") or "null") or {}).get("list") or []
    except Exception: pl = []
    content = 0
    for k, v in keys.items():
        if not k.startswith("nf_p_"): continue
        try: d = json.loads(v) or {}
        except Exception: continue
        if not isinstance(d, dict): continue
        st = d.get("stats") or {}
        content += len(d.get("hist") or []) + len(d.get("wl") or []) + len(d.get("list") or []) + len(d.get("pos") or {}) + (1 if isinstance(st, dict) and (st.get("sec") or 0) > 0 else 0) + (len(d.get("rt") or {}) if isinstance(d.get("rt"), dict) else 0)
    names = [str(p.get("name", ""))[:40] for p in pl if isinstance(p, dict)]
    return {"profiles": len(pl), "names": names, "score": content + 5 * max(0, len(pl) - 1), "default": len(pl) <= 1 and content == 0}
BKC = {"t": 0.0, "v": {}}   # cached backup meta for /status (no disk reads per poll)
def bk_dir_for(cli=None):
    if not cli or cli["primary"] or not cli.get("dev"): return CFG["backup_dir"]
    safe = re.sub(r"[^a-zA-Z0-9_-]+", "_", cli["dev"])[:32] or "secondary"
    return os.path.join(os.path.dirname(CFG["backup_dir"]), "profiles-" + safe)
def bk_read(name="latest.json", bdir=None):
    try:
        with open(os.path.join(bdir or CFG["backup_dir"], name), "r", encoding="utf-8") as f: return json.load(f)
    except Exception: return None
def bk_write_atomic(path, data):
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f: f.write(data); f.flush(); os.fsync(f.fileno())
    os.replace(tmp, path)
def bk_files(bdir=None):
    try: return sorted(n for n in os.listdir(bdir or CFG["backup_dir"]) if BK_FILE.match(n))
    except Exception: return []
def bk_rotate(bdir=None):
    d = bdir or CFG["backup_dir"]
    names = bk_files(d)
    keep = set(names[-CFG["backup_keep"]:])
    best, bs = None, -1
    for n in names:
        m = (bk_read(n, d) or {}).get("meta") or {}
        if not m.get("default") and m.get("score", 0) >= bs: best, bs = n, m.get("score", 0)
    if best: keep.add(best)
    for n in names:
        if n not in keep:
            try: os.remove(os.path.join(d, n))
            except Exception: pass
def bk_put(body, force, bdir=None):
    d = bdir or CFG["backup_dir"]
    try: data = json.loads(body.decode("utf-8"))
    except Exception: return 400, {"ok": False, "reason": "bad_json"}
    keys = data.get("keys") if isinstance(data, dict) else None
    if not isinstance(keys, dict) or "nf_profiles" not in keys: return 400, {"ok": False, "reason": "no_keys"}
    keys = {k: v for k, v in keys.items() if isinstance(k, str) and BK_KEY.match(k) and isinstance(v, str) and k != "nf_account"}
    info = bk_info(keys)
    h = hashlib.sha256(json.dumps(keys, sort_keys=True, separators=(",", ":")).encode()).hexdigest()[:16]
    latest = bk_read("latest.json", d); lm = (latest or {}).get("meta") or {}
    if latest and lm.get("hash") == h: return 200, {"ok": True, "unchanged": True, "meta": lm}
    if latest and not lm.get("default"):
        if info["default"] or data.get("default") is True and lm.get("score", 0) > 0:
            return 409, {"ok": False, "reason": "default_over_real", "latest": lm}
        if not force and info["profiles"] < lm.get("profiles", 0) and info["score"] * 4 < lm.get("score", 0):
            return 409, {"ok": False, "reason": "downgrade", "latest": lm}
    t = time.time()
    name = time.strftime("profiles-%Y%m%d-%H%M%S", time.localtime(t)) + "-%03d.json" % int((t % 1) * 1000)
    meta = dict(info, ts=int(t * 1000), iso=time.strftime("%Y-%m-%dT%H:%M:%S%z", time.localtime(t)), hash=h, file=name,
                app=str(data.get("app", ""))[:10], client_default=bool(data.get("default")), forced=bool(force))
    tf = data.get("tvfile")
    if isinstance(tf, dict):   # the TV's own second copy (shared storage), as the app reported it
        meta["tvfile"] = {k: (str(tf.get(k))[:200] if k in ("path", "err") else tf.get(k)) for k in ("ok", "ts", "path", "err", "api") if k in tf}
    doc = json.dumps({"v": 1, "meta": meta, "keys": keys}, separators=(",", ":"))
    os.makedirs(d, exist_ok=True)
    bk_write_atomic(os.path.join(d, name), doc)
    bk_write_atomic(os.path.join(d, "latest.json"), doc)
    bk_rotate(d)
    log("backup stored", name, "profiles=%d score=%d default=%s" % (info["profiles"], info["score"], info["default"]))
    return 200, {"ok": True, "meta": meta}
def reply(w, code, obj=None, raw=None, extra_hdr=""):
    body = raw if raw is not None else json.dumps(obj).encode()
    txt = {200: "OK", 204: "No Content", 400: "Bad Request", 404: "Not Found", 409: "Conflict", 413: "Payload Too Large", 500: "Internal Server Error", 503: "Service Unavailable"}.get(code, "OK")
    w.write(("HTTP/1.1 %d %s\r\nContent-Type: application/json\r\n%s%sCache-Control: no-store\r\nContent-Length: %d\r\nConnection: close\r\n\r\n" % (code, txt, CORS, extra_hdr, len(body))).encode() + body)
async def serve_backup(meth, target, headers, r, w):
    u = urllib.parse.urlsplit(target); q = urllib.parse.parse_qs(u.query)
    if meth == "OPTIONS": w.write(("HTTP/1.1 204 No Content\r\n%sContent-Length: 0\r\nConnection: close\r\n\r\n" % CORS).encode()); return
    cli = client_info(w, headers, u.query); bdir = bk_dir_for(cli)
    if u.path == "/backup/profiles/list" and meth == "GET":
        lst = await asyncio.get_event_loop().run_in_executor(None, lambda: [dict((bk_read(n, bdir) or {}).get("meta") or {}, file=n) for n in bk_files(bdir)])
        return reply(w, 200, {"ok": True, "dir": bdir, "files": lst})
    if u.path != "/backup/profiles": return reply(w, 404, {"ok": False})
    if meth == "GET":
        f = (q.get("file") or ["latest.json"])[0]
        if f != "latest.json" and not BK_FILE.match(f): return reply(w, 404, {"ok": False})
        try:
            def rd():
                with open(os.path.join(bdir, f), "rb") as fh: return fh.read()
            return reply(w, 200, raw=await asyncio.get_event_loop().run_in_executor(None, rd))
        except FileNotFoundError: return reply(w, 404, {"ok": False, "reason": "none"})
    if meth in ("PUT", "POST"):
        n = int(headers.get("content-length") or 0)
        if n <= 0 or n > CFG["backup_max"]: return reply(w, 413 if n > 0 else 400, {"ok": False, "reason": "size"})
        body = await asyncio.wait_for(r.readexactly(n), 30)
        try:
            code, obj = await asyncio.get_event_loop().run_in_executor(None, bk_put, body, (q.get("force") or ["0"])[0] == "1", bdir)
            if cli["primary"]: BKC["t"] = 0
        except Exception as e:
            log("backup error:", type(e).__name__, e); code, obj = 500, {"ok": False, "reason": "server"}
        return reply(w, code, obj)
    return reply(w, 404, {"ok": False})

# ---------------------------------------------------------------- 4.19 subtitles (/subs/*)
# OpenSubtitles.com REST API v1, fetched + cached here so the API key never reaches the TV or git.
# Key: NF_OS_KEY, or the first line of NF_OS_KEY_FILE (default <this dir>/private/opensubtitles.key, chmod 600).
# Optional login for a bigger daily download quota: NF_OS_USER / NF_OS_PASS (or private/opensubtitles.env with OS_USER= / OS_PASS=).
# Sidecar .srt files: NF_MEDIA_MAP="/mnt/array1=/share/Media;..." maps the TV's file paths to folders this proxy can read.
#   GET /subs/status                     -> {"enabled": bool, "media": bool, ...}
#   GET /subs/find?imdb=&tmdb=&parent_imdb=&parent_tmdb=&q=&year=&season=&episode=&type=&lang=en,fr&hi=0  -> candidates
#   GET /subs/best?<same>                -> SRT text of the best match (X-Sub-Lang, X-Sub-Release, X-Sub-File); 404 none, 503 disabled
#   GET /subs/srt?file_id=N              -> SRT text (download once, then served from the disk cache)
#   GET /subs/nas?f=<path>&lang=en,fr    -> sidecar <name>.<lang>.srt / <name>.srt
HERE = os.path.dirname(os.path.abspath(__file__))
SUBS = {"api": env("NF_OS_API", "https://api.opensubtitles.com/api/v1").rstrip("/"), "dir": env("NF_SUBS_DIR", os.path.join(HERE, "subs-cache")),
        "keyfile": env("NF_OS_KEY_FILE", os.path.join(HERE, "private", "opensubtitles.key")), "ua": "NickFlix v4.19.0",
        "token": None, "token_t": 0.0, "base": None, "remaining": None, "reset": None, "last_error": "", "searches": 0, "downloads": 0, "hits": 0, "mem": {}}
def subs_key():
    k = os.environ.get("NF_OS_KEY", "").strip()
    if not k:
        try:
            with open(SUBS["keyfile"]) as f: k = f.readline().strip()
        except Exception: k = ""
    return k
def subs_login_cfg():
    u, p = os.environ.get("NF_OS_USER", ""), os.environ.get("NF_OS_PASS", "")
    if not u:
        try:
            for l in open(os.path.join(os.path.dirname(SUBS["keyfile"]), "opensubtitles.env")):
                a, _, b = l.strip().partition("=")
                if a == "OS_USER": u = b.strip()
                if a == "OS_PASS": p = b.strip()
        except Exception: pass
    return u, p
def subs_media_map():
    out = []
    for part in env("NF_MEDIA_MAP", "").split(";"):
        a, _, b = part.partition("=")
        if a.strip() and b.strip(): out.append((a.strip().rstrip("/"), b.strip().rstrip("/")))
    return out
def subs_http(method, url, body=None, auth=True, raw=False):
    import urllib.request
    h = {"User-Agent": SUBS["ua"], "Accept": "application/json" if not raw else "*/*"}
    if auth: h["Api-Key"] = subs_key()
    if auth and SUBS["token"]: h["Authorization"] = "Bearer " + SUBS["token"]
    data = None
    if body is not None: data = json.dumps(body).encode(); h["Content-Type"] = "application/json"
    req = urllib.request.Request(url, data=data, headers=h, method=method)
    with urllib.request.urlopen(req, timeout=20, context=ssl.create_default_context()) as r:
        b = r.read(4 * 1048576)
        return b if raw else json.loads(b.decode("utf-8", "replace") or "{}")
def subs_login():
    u, p = subs_login_cfg()
    if not u or not p or (SUBS["token"] and time.time() - SUBS["token_t"] < 12 * 3600): return
    try:
        j = subs_http("POST", SUBS["api"] + "/login", {"username": u, "password": p})
        SUBS["token"] = j.get("token"); SUBS["token_t"] = time.time()
        if j.get("base_url"): SUBS["base"] = "https://" + j["base_url"].replace("https://", "").rstrip("/") + "/api/v1"
    except Exception as e: SUBS["last_error"] = "login " + err(e)
def subs_params(q):
    langs = ",".join(sorted(set(x.strip().lower() for x in (q.get("lang") or "en").split(",") if re.match(r"^[a-z]{2}(-[a-z]{2})?$", x.strip().lower()))) or "en")
    p = {"languages": langs}
    def num(v): v = re.sub(r"\D", "", str(v or "")); return str(int(v)) if v else ""
    imdb, tmdb, pimdb, ptmdb = num(q.get("imdb")), num(q.get("tmdb")), num(q.get("parent_imdb")), num(q.get("parent_tmdb"))
    season, ep = num(q.get("season")), num(q.get("episode"))
    if season and ep:
        p["type"] = "episode"; p["season_number"] = season; p["episode_number"] = ep
        if pimdb or imdb: p["parent_imdb_id"] = pimdb or imdb
        elif ptmdb or tmdb: p["parent_tmdb_id"] = ptmdb or tmdb
        elif q.get("q"): p["query"] = q["q"].lower()[:100]
    else:
        if imdb: p["imdb_id"] = imdb
        elif tmdb: p["tmdb_id"] = tmdb
        elif q.get("q"):
            p["query"] = q["q"].lower()[:100]
            if num(q.get("year")): p["year"] = num(q.get("year"))
        if q.get("type") in ("movie", "episode") and "query" in p: p["type"] = q["type"]
    if not any(k in p for k in ("imdb_id", "tmdb_id", "parent_imdb_id", "parent_tmdb_id", "query")): return None
    return p
def subs_search(q):
    p = subs_params(q)
    if p is None: return []
    key = urllib.parse.urlencode(sorted(p.items()))
    hit = SUBS["mem"].get(key)
    if hit and time.time() - hit[0] < 6 * 3600: return hit[1]
    cf = os.path.join(SUBS["dir"], "q-" + hashlib.sha1(key.encode()).hexdigest()[:16] + ".json")
    try:
        if time.time() - os.path.getmtime(cf) < 3 * 86400:
            with open(cf) as f: out = json.load(f)
            SUBS["mem"][key] = (time.time(), out); return out
    except Exception: pass
    j = subs_http("GET", SUBS["api"] + "/subtitles?" + key); SUBS["searches"] += 1
    out = []
    for d in j.get("data") or []:
        a = d.get("attributes") or {}; files = a.get("files") or []
        if not files: continue
        out.append({"file_id": files[0].get("file_id"), "lang": a.get("language") or "", "release": (a.get("release") or "")[:120], "downloads": a.get("download_count") or 0,
                    "hi": bool(a.get("hearing_impaired")), "trusted": bool(a.get("from_trusted")), "ai": bool(a.get("ai_translated") or a.get("machine_translated")), "fps": a.get("fps") or 0})
    try:
        os.makedirs(SUBS["dir"], exist_ok=True)
        with open(cf, "w") as f: json.dump(out, f)
    except Exception: pass
    SUBS["mem"][key] = (time.time(), out); 
    if len(SUBS["mem"]) > 300: SUBS["mem"].clear()
    return out
def subs_rank(cands, q):
    langs = [x.strip().lower() for x in (q.get("lang") or "en").split(",") if x.strip()]
    want_hi = str(q.get("hi") or "0") == "1"
    def score(c):
        l = (c.get("lang") or "").lower(); li = langs.index(l) if l in langs else (langs.index(l[:2]) if l[:2] in langs else 99)
        return (li, 1 if c.get("ai") else 0, 0 if c.get("hi") == want_hi else 1, 0 if c.get("trusted") else 1, -int(c.get("downloads") or 0))
    return sorted([c for c in cands if c.get("file_id")], key=score)
def subs_get(fid):
    fid = int(fid); os.makedirs(SUBS["dir"], exist_ok=True); p = os.path.join(SUBS["dir"], "%d.srt" % fid)
    if os.path.exists(p) and os.path.getsize(p) > 20:
        SUBS["hits"] += 1
        with open(p, "rb") as f: return f.read()
    subs_login()
    api = SUBS["base"] or SUBS["api"]
    j = subs_http("POST", api + "/download", {"file_id": fid, "sub_format": "srt"})
    SUBS["remaining"] = j.get("remaining"); SUBS["reset"] = j.get("reset_time_utc") or j.get("reset_time")
    link = j.get("link")
    if not link: raise IOError("no link: " + str(j.get("message") or "")[:120])
    b = subs_http("GET", link, auth=False, raw=True); SUBS["downloads"] += 1
    if not b or b"-->" not in b[:20000]: raise IOError("not a subtitle file")
    try: b = b.decode("utf-8").encode("utf-8")
    except UnicodeDecodeError: b = b.decode("cp1252", "replace").encode("utf-8")
    tmp = p + ".tmp"
    with open(tmp, "wb") as f: f.write(b)
    os.replace(tmp, p)
    return b
def subs_best(q):
    cands = subs_rank(subs_search(q), q)
    langs = [x.strip().lower() for x in (q.get("lang") or "en").split(",") if x.strip()]
    for c in cands[:3]:
        if (c.get("lang") or "").lower()[:2] not in [l[:2] for l in langs]: break
        try: return c, subs_get(c["file_id"])
        except Exception as e:
            SUBS["last_error"] = "download " + err(e)
            if "406" in str(e) or "quota" in str(e).lower(): break
    return None, None
def subs_nas(q):
    f = q.get("f") or ""; langs = [x.strip().lower() for x in (q.get("lang") or "en").split(",") if x.strip()]
    for a, b in subs_media_map():
        if f.startswith(a + "/"):
            local = os.path.normpath(b + f[len(a):])
            if not local.startswith(b + "/"): return None, None
            stem = os.path.splitext(local)[0]
            for l in langs + [""]:
                for ext in (".srt", ".vtt"):
                    c = stem + ("." + l if l else "") + ext
                    if os.path.isfile(c):
                        with open(c, "rb") as fh: data = fh.read(4 * 1048576)
                        try: data.decode("utf-8")
                        except UnicodeDecodeError: data = data.decode("cp1252", "replace").encode("utf-8")
                        return (l or langs[0]), data
    return None, None
def subs_status():
    return {"enabled": bool(subs_key()), "media": bool(subs_media_map()), "login": bool(subs_login_cfg()[0]), "remaining": SUBS["remaining"], "reset": SUBS["reset"],
            "searches": SUBS["searches"], "downloads": SUBS["downloads"], "cache_hits": SUBS["hits"], "last_error": SUBS["last_error"][:160],
            "cached": len([n for n in (os.listdir(SUBS["dir"]) if os.path.isdir(SUBS["dir"]) else []) if n.endswith(".srt")])}
def text_reply(w, code, body, extra=""):
    txt = {200: "OK", 404: "Not Found", 503: "Service Unavailable", 400: "Bad Request", 502: "Bad Gateway"}.get(code, "OK")
    h = "HTTP/1.1 %d %s\r\nContent-Type: text/plain; charset=utf-8\r\n%sAccess-Control-Expose-Headers: X-Sub-Lang, X-Sub-Release, X-Sub-File\r\n%sCache-Control: no-store\r\nContent-Length: %d\r\nConnection: close\r\n\r\n" % (code, txt, CORS, extra, len(body))
    w.write(h.encode("latin-1", "replace") + body)
async def serve_subs(path, target, w):
    q = dict(urllib.parse.parse_qsl(urllib.parse.urlsplit(target).query))
    loop = asyncio.get_event_loop()
    try:
        if path == "/subs/status": return reply(w, 200, subs_status())
        if path == "/subs/nas":
            lang, data = await loop.run_in_executor(None, subs_nas, q)
            return text_reply(w, 200, data, "X-Sub-Lang: %s\r\n" % lang) if data else text_reply(w, 404, b"")
        if not subs_key(): return text_reply(w, 503, b"subtitle downloads are not set up (no API key)")
        if path == "/subs/find":
            c = await loop.run_in_executor(None, lambda: subs_rank(subs_search(q), q)); return reply(w, 200, {"ok": True, "items": c[:30]})
        if path == "/subs/srt":
            if not re.match(r"^\d+$", q.get("file_id", "")): return text_reply(w, 400, b"")
            b = await loop.run_in_executor(None, subs_get, q["file_id"]); return text_reply(w, 200, b, "X-Sub-File: %s\r\n" % q["file_id"])
        if path == "/subs/best":
            c, b = await loop.run_in_executor(None, subs_best, q)
            if not b: return text_reply(w, 404, b"")
            rel = re.sub(r"[^\x20-\x7e]", "", c.get("release") or "")[:100]
            return text_reply(w, 200, b, "X-Sub-Lang: %s\r\nX-Sub-Release: %s\r\nX-Sub-File: %s\r\n" % (re.sub(r"[^a-zA-Z-]", "", c.get("lang") or ""), rel, c.get("file_id")))
        return text_reply(w, 404, b"")
    except Exception as e:
        SUBS["last_error"] = err(e); log("subs:", err(e))
        return text_reply(w, 502, b"")

# ---------------------------------------------------------------- 4.19.4 dead live channels (/chk/*)
# The TV app posts the live channel ids it can show (+ the account, kept in RAM only, never on disk) to POST /chk/ids.
# While nothing plays, channels are probed one at a time on the single provider connection (a few hundred KB or ~3 s each,
# closed fully, NF_CHK_GAP between them); a channel that fails twice (second try at least a minute later) is listed in
# GET /chk/dead, which the app uses to hide it. Nightly (NF_CHK_NIGHT hours, NAS clock) the dead ones and the oldest-checked
# rest (NF_CHK_BUDGET) are re-checked, so channels come back by themselves. Any TV stream request stops a run at once.
ACT = {"t": 0.0}
CHKF = env("NF_CHK_FILE", os.path.join(HERE, "deadch.json"))
CHK = {"ids": {}, "dead": {}, "ok": {}, "fail1": {}, "f1h": {}, "ts": 0, "acct": None, "job": None, "state": "idle", "note": "", "done": 0, "todo": 0, "night": 0.0, "runs": 0, "probes": 0, "full": 0}
def chk_load():
    try:
        with open(CHKF, encoding="utf-8") as f: d = json.load(f)
        CHK["ids"] = {int(k): v for k, v in (d.get("ids") or {}).items()}; CHK["dead"] = {int(k): v for k, v in (d.get("dead") or {}).items()}
        CHK["ok"] = {int(k): v for k, v in (d.get("ok") or {}).items()}; CHK["ts"] = d.get("ts", 0);
        CHK["fail1"] = {int(k): v[0] for k, v in (d.get("fail1") or {}).items()}; CHK["f1h"] = {int(k): v[1] for k, v in (d.get("fail1") or {}).items()}   # 4.19.5: [time, host]
        CHK["night"] = d.get("night", 0.0); CHK["full"] = d.get("full", 0)
    except FileNotFoundError: pass
    except Exception as e: log("chk: could not read", CHKF, err(e))
def chk_save():
    d = {"v": 1, "ts": CHK["ts"], "night": CHK["night"], "full": CHK["full"], "ids": {str(k): v for k, v in CHK["ids"].items()}, "dead": {str(k): v for k, v in CHK["dead"].items()}, "ok": {str(k): v for k, v in CHK["ok"].items()}, "fail1": {str(k): [v, CHK["f1h"].get(k, "")] for k, v in CHK["fail1"].items()}}
    try:
        tmp = CHKF + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f: json.dump(d, f, separators=(",", ":"))
        os.replace(tmp, CHKF)
    except Exception as e: log("chk: could not save", err(e))
def chk_busy(quiet): return bool(STATE["live"] or STATE["vod"] or (STATE["vod_sec"] and STATE["vod_sec"].source not in ("real-debrid", "spool")) or STATE["dl"] or dl_has_pending()) or now() - ACT["t"] < quiet
def chk_summary():
    return {"state": CHK["state"], "note": CHK["note"], "ids": len(CHK["ids"]), "dead": len(CHK["dead"]), "checked": len(CHK["ok"]) + len(CHK["dead"]), "done": CHK["done"], "todo": CHK["todo"], "acct": CHK["acct"] is not None, "probes": CHK["probes"], "last_change": CHK["ts"], "full_scan": CHK["full"]}
async def chk_probe(sid):
    u, p = CHK["acct"]; t0 = now(); got = 0; first = b""; why = ""
    up = Upstream(); r0 = STATS["upstream_redirects"]
    try:
        await up.open(CFG["upstream"] + "/live/%s/%s/%d.ts" % (urllib.parse.quote(u, safe=""), urllib.parse.quote(p, safe=""), sid), timeout=4)
        while now() - t0 < CFG["chk_secs"] and got < 8 * MB:   # 4.20.0: the stream must keep going for NF_CHK_SECS (some channels send a burst, then end)
            d = await up.read(CHUNK, max(0.5, CFG["chk_secs"] + 1 - (now() - t0)))
            if not d:
                if got >= 32768: why = "ended after %.1fs (%d KB)" % (now() - t0, got // 1024)
                break
            if not first: first = d[:1]
            got += len(d)
    except asyncio.TimeoutError: why = "timeout"
    except Exception as e: why = err(e)
    finally:
        up.close(); CHK["probes"] += 1
        OPEN["next"] = max(OPEN["next"], now() + CFG["gap"])   # the provider sees the close before anybody opens again (1 connection)
    code = 0; m = re.search(r"HTTP (\d+)", why)
    if m: code = int(m.group(1))
    ok = got >= 32768 and not why
    if not ok and not why: why = "only %d KB" % (got // 1024) if got else "no data"
    return ok, why, code, got, up.host, STATS["upstream_redirects"] - r0
REFUSE = (401, 403, 407, 451)   # 4.19.5: a channel's stream host refusing = the channel is unavailable (Nick, Dec 10)
LIMITS = (429, 456, 458, 509)   # provider-wide limits: never counted as a dead channel by themselves
def chk_dead_mark(sid, t, why):
    CHK["fail1"].pop(sid, None); CHK["ok"].pop(sid, None)
    if sid not in CHK["dead"]: CHK["ts"] = t
    CHK["dead"][sid] = [t, why[:60]]
async def chk_account():
    """one player_api call before a run: account active and the connection free (never probe while another device uses it)"""
    u, p = CHK["acct"]; up = Upstream()
    try:
        async with GATE:
            await up.open(CFG["upstream"] + "/player_api.php?username=%s&password=%s" % (urllib.parse.quote(u, safe=""), urllib.parse.quote(p, safe="")), timeout=10)
            body = await up.read_all(1 << 20, 15)
    except Exception as e: return False, "account check failed: " + err(e)
    finally: up.close(); OPEN["next"] = max(OPEN["next"], now() + 0.5)
    try: ui = json.loads(body.decode("utf-8", "replace")).get("user_info") or {}
    except Exception: return False, "account check: bad answer"
    if str(ui.get("auth")) != "1" or str(ui.get("status", "")).lower() != "active": return False, "account not active"
    try:
        if int(ui.get("active_cons") or 0) >= int(ui.get("max_connections") or 1): return False, "connection in use elsewhere"
    except ValueError: pass
    return True, ""
def chk_night_now():
    try: a, b = [int(x) for x in CFG["chk_night"].split("-")]
    except Exception: return False
    h = time.localtime().tm_hour
    return a <= h < b if a <= b else (h >= a or h < b)
async def chk_run(job):
    ids = [i for i in CHK["ids"] if (job["only"] is None or i in job["only"])]
    ids = [i for i in ids if max(CHK["ok"].get(i, 0), (CHK["dead"].get(i) or [0])[0]) < job["t0"]]   # not checked yet in this run (a stopped run resumes)
    ids.sort(key=lambda i: (0 if i in CHK["dead"] else 1, CHK["ok"].get(i, 0)))
    CHK["state"] = "running"; CHK["todo"] = len(ids) + len(CHK["fail1"]); CHK["done"] = 0; CHK["note"] = job["kind"]
    run_fail = 0; refused = 0; streak_host = ""; hstreak = 0
    q = list(ids); last_save = now(); second = False
    while q or CHK["fail1"]:
        if not q:   # second pass: channels that failed once, at least a minute after their first try
            due = [i for i, t in CHK["fail1"].items() if time.time() - t >= CFG["chk_retry"]]
            if not due:
                await asyncio.sleep(2)
                if chk_busy(job["quiet"]) or job is not CHK["job"]: break
                continue
            q = due; second = True
        sid = q.pop(0)
        if chk_busy(job["quiet"]) or job is not CHK["job"]: q.insert(0, sid); CHK["state"] = "paused"; CHK["note"] = "stopped: the TV is using the proxy"; log("chk: paused (TV active)"); break
        # 4.19.5: retry of a channel whose stream host refused NF_CHK_HOST_DEAD times in a row: refused without probing (counts as its second failure)
        if second and CFG["chk_host_dead"] > 0 and streak_host and hstreak >= CFG["chk_host_dead"] and CHK["f1h"].get(sid) == streak_host:
            t = int(time.time()); CHK["done"] += 1
            chk_dead_mark(sid, t, "host %s refuses (no retry probe)" % streak_host)
            if now() - last_save > 30: chk_save(); last_save = now()
            continue
        async with GATE:
            if chk_busy(job["quiet"]): q.insert(0, sid); CHK["state"] = "paused"; CHK["note"] = "stopped: the TV is using the proxy"; break
            ok, why, code, got, host, hops = await chk_probe(sid)
        t = int(time.time()); CHK["done"] += 1
        edge = host if hops > 0 else ""   # stream host reached by a redirect from the portal (the portal itself is never treated as a host)
        stop = ""
        if ok:
            run_fail = 0; refused = 0; hstreak = 0; streak_host = ""
            CHK["ok"][sid] = t; CHK["fail1"].pop(sid, None); CHK["f1h"].pop(sid, None)
            if CHK["dead"].pop(sid, None) is not None: CHK["ts"] = t; log("chk: channel %d is back" % sid)
        else:
            refusal = code in REFUSE
            limit = code in LIMITS or "max" in why.lower()
            if sid in CHK["fail1"] and not limit:
                chk_dead_mark(sid, t, why); CHK["f1h"].pop(sid, None)
            elif sid not in CHK["fail1"] and not limit:
                CHK["fail1"][sid] = t; CHK["f1h"][sid] = edge; CHK["todo"] += 1
            if refusal:
                refused += 1
                if edge and edge == streak_host: hstreak += 1
                else: streak_host = edge; hstreak = 1 if edge else 0
            else:
                refused = 0
                if not limit: run_fail += 1
            if limit: refused = max(refused, CFG["chk_refuse_check"])   # a provider-wide limit: check the account now
            if (CFG["chk_refuse_check"] > 0 and refused >= CFG["chk_refuse_check"]) or run_fail >= 40:
                good, awhy = await chk_account()
                if not good: stop = "stopped: %s (after %d refusals / %d failures in a row)" % (awhy, refused, run_fail)
                else: refused = 0; run_fail = 0
        if stop:
            CHK["state"] = "stopped"; CHK["note"] = stop + " - not retrying until the next run"; log("chk:", CHK["note"]); CHK["job"] = None; break
        if now() - last_save > 30: chk_save(); last_save = now()
        await asyncio.sleep(CFG["chk_gap"])
    else:
        CHK["state"] = "idle"; CHK["note"] = "%s run finished" % job["kind"]; CHK["job"] = None; CHK["runs"] += 1
        if job["kind"] == "full": CHK["full"] = int(time.time())
        log("chk: %s run finished, %d channels, %d dead" % (job["kind"], len(CHK["ids"]), len(CHK["dead"])))
    chk_save()
async def chk_loop():
    while True:
        await asyncio.sleep(5)
        try:
            if not CHK["acct"] or not CHK["ids"] or not CFG["upstream"]: continue
            j = CHK["job"]
            if j is None and chk_night_now() and time.time() - CHK["night"] > 18 * 3600 and not chk_busy(CFG["chk_quiet"]):
                only = set(list(CHK["dead"]) + sorted((i for i in CHK["ids"] if i not in CHK["dead"]), key=lambda i: CHK["ok"].get(i, 0))[:CFG["chk_budget"]])
                if not CHK["full"]: only = None   # never fully checked: check everything
                j = CHK["job"] = {"kind": "full" if only is None else "nightly", "t0": time.time(), "only": only, "quiet": CFG["chk_quiet"]}; CHK["night"] = time.time()
            if j is None or chk_busy(j["quiet"]): continue
            if j.get("acct_ok", 0) < time.time() - 600:
                good, why = await chk_account()
                if not good: CHK["state"] = "waiting"; CHK["note"] = why; await asyncio.sleep(120); continue
                j["acct_ok"] = time.time()
            await chk_run(j)
        except asyncio.CancelledError: raise
        except Exception as e: log("chk loop error:", err(e)); await asyncio.sleep(30)
async def serve_chk(meth, path, headers, r, w):
    if meth == "OPTIONS": w.write(("HTTP/1.1 204 No Content\r\n%sContent-Length: 0\r\nConnection: close\r\n\r\n" % CORS).encode()); return
    if path == "/chk/dead" and meth == "GET":
        return reply(w, 200, {"ok": True, "v": 1, "ts": CHK["ts"], "full": CHK["full"], "dead": sorted(CHK["dead"]), "chk": chk_summary()})
    if path == "/chk/status" and meth == "GET":
        ex = sorted(CHK["dead"].items(), key=lambda kv: -kv[1][0])[:40]
        return reply(w, 200, {"ok": True, "chk": chk_summary(), "job": None if not CHK["job"] else {k: v for k, v in CHK["job"].items() if k != "only"}, "dead_examples": [[k] + v for k, v in ex], "fail_once": len(CHK["fail1"])})
    if path == "/chk/ids" and meth in ("POST", "PUT"):
        n = int(headers.get("content-length") or 0)
        if n <= 0 or n > (2 << 20): return reply(w, 413, {"ok": False})
        try: d = json.loads((await asyncio.wait_for(r.readexactly(n), 30)).decode("utf-8"))
        except Exception: return reply(w, 400, {"ok": False})
        t = int(time.time()); add = 0
        for i in d.get("ids") or []:
            try: i = int(i)
            except (TypeError, ValueError): continue
            if i not in CHK["ids"]: add += 1
            CHK["ids"][i] = t
        for i in [i for i, v in CHK["ids"].items() if t - v > 14 * 86400]:   # not shown by any profile for two weeks
            CHK["ids"].pop(i, None); CHK["ok"].pop(i, None); CHK["dead"].pop(i, None)
        if d.get("u") and d.get("p"): CHK["acct"] = (str(d["u"]), str(d["p"]))   # RAM only
        if d.get("scan") and CHK["job"] is None:
            CHK["job"] = {"kind": "full", "t0": time.time(), "only": None, "quiet": float(d.get("quiet") or 60)}; CHK["fail1"] = {}
        if add: chk_save()
        return reply(w, 200, {"ok": True, "added": add, "ids": len(CHK["ids"]), "chk": chk_summary()})
    return reply(w, 404, {"ok": False})

# ---------------------------------------------------------------- 4.21.0 download-ahead queue (/dl/*)
# Queued movies and episodes are downloaded in full to the NAS disk spool while nothing is playing on the TV,
# using the single provider connection. Any TV stream request pauses the download immediately and resumes it
# later from the saved byte position. Credentials stay in RAM only (never written to downloads.json, spool files, or logs).
DLF = env("NF_DL_FILE", os.path.join(SPOOL["dir"], "downloads.json"))
DL_AUTH = env("NF_DL_AUTH_FILE", os.path.join(os.path.dirname(os.path.abspath(__file__)), ".dl_auth.json"))
DL = {"items": [], "by_key": {}, "acct": None, "wake": None, "active_key": None, "mbps": 0.0, "eta_s": None}

def dl_auth_load():
    try:
        with open(DL_AUTH, encoding="utf-8") as f: d = json.load(f)
        u, p = str(d.get("u") or ""), str(d.get("p") or "")
        if u and p: DL["acct"] = (u, p)
    except FileNotFoundError:
        pass
    except Exception as e:
        log("dl: could not load saved auth:", err(e))

def dl_auth_save(u, p):
    if not u or not p: return
    if DL["acct"] == (u, p) and os.path.exists(DL_AUTH): return
    DL["acct"] = (u, p)
    try:
        os.makedirs(os.path.dirname(os.path.abspath(DL_AUTH)), exist_ok=True)
        tmp = DL_AUTH + ".tmp"
        fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
        try:
            with os.fdopen(fd, "w", encoding="utf-8") as f:
                json.dump({"u": u, "p": p}, f)
        except Exception:
            try: os.close(fd)
            except Exception: pass
            raise
        os.chmod(tmp, 0o600)
        os.replace(tmp, DL_AUTH)
        os.chmod(DL_AUTH, 0o600)
    except Exception as e:
        log("dl: could not save auth:", err(e))

def dl_pinned_keys():
    return set(DL["by_key"].keys())

def dl_has_pending():
    return any(it.get("state") in ("queued", "waiting", "downloading") for it in DL["items"])

def dl_acct():
    return DL["acct"] or CHK["acct"]

def dl_wake():
    ev = DL.get("wake")
    if ev is not None: ev.set()

def dl_key_for(kind, sid, ext):
    rpath = "/%s/*/*/%s.%s" % (kind, sid, ext)
    return rpath, hashlib.sha1(rpath.encode()).hexdigest()[:20]

def dl_save():
    try:
        os.makedirs(os.path.dirname(os.path.abspath(DLF)), exist_ok=True)
        out = []
        for it in DL["items"]:
            out.append({k: it.get(k) for k in ("key", "kind", "sid", "ext", "rpath", "title", "subtitle", "poster",
                                               "item_id", "season", "episode", "state", "bytes", "size", "error", "added_at", "done_at")})
        tmp = DLF + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f: json.dump({"v": 1, "items": out}, f, indent=1)
        os.replace(tmp, DLF)
    except Exception as e:
        log("dl: could not save queue:", err(e))

def dl_sync_spool(it):
    """reconcile a queue item with whatever bytes are already saved in its disk spool"""
    if not SPOOL["on"]: return
    try:
        os.makedirs(SPOOL["dir"], exist_ok=True)
        sp = Spool(it["rpath"], pinned=True)
        try:
            stored = sp.stored()
            if sp.size: it["size"] = sp.size
            it["bytes"] = stored
            if sp.size and sp.run_end(0) >= sp.size:
                it["state"] = "ready"; it["bytes"] = sp.size; it["error"] = ""
                if not it.get("done_at"): it["done_at"] = time.time()
                if not sp.pinned: sp.pinned = True; sp.dirty = True; sp.save(True)
            elif it.get("state") == "ready":
                # spool disappeared or incomplete on disk -> re-queue
                it["state"] = "queued"; it["done_at"] = 0
        finally:
            sp.close()
    except Exception:
        pass

def dl_load():
    dl_auth_load()
    DL["items"] = []; DL["by_key"] = {}
    try:
        with open(DLF, encoding="utf-8") as f: d = json.load(f)
        for raw in (d.get("items") or []):
            if not isinstance(raw, dict): continue
            kind = raw.get("kind"); sid = str(raw.get("sid") or ""); ext = str(raw.get("ext") or "mp4")
            if kind not in ("movie", "series") or not re.match(r"^[\w-]+$", sid) or not re.match(r"^[A-Za-z0-9]{1,8}$", ext): continue
            rpath, key = dl_key_for(kind, sid, ext)
            st = raw.get("state") or "queued"
            if st in ("downloading", "waiting"): st = "queued"
            if st not in ("queued", "ready", "failed"): st = "queued"
            it = {
                "key": key, "kind": kind, "sid": sid, "ext": ext, "rpath": rpath,
                "title": str(raw.get("title") or sid)[:160],
                "subtitle": str(raw.get("subtitle") or "")[:160],
                "poster": str(raw.get("poster") or "")[:500],
                "item_id": str(raw.get("item_id") or sid)[:64],
                "season": raw.get("season"), "episode": raw.get("episode"),
                "state": st, "note": "", "bytes": int(raw.get("bytes") or 0), "size": int(raw.get("size") or 0),
                "error": str(raw.get("error") or "")[:200],
                "added_at": float(raw.get("added_at") or time.time()), "done_at": float(raw.get("done_at") or 0),
            }
            dl_sync_spool(it)
            DL["items"].append(it); DL["by_key"][key] = it
        if DL["items"]: log("dl: loaded %d item(s) (%d ready)" % (len(DL["items"]), sum(1 for x in DL["items"] if x["state"] == "ready")))
    except FileNotFoundError:
        pass
    except Exception as e:
        log("dl: could not load queue:", err(e))

def dl_storage():
    fs = spool_files()
    used = sum(x[2] for x in fs)
    dl_mb = sum(x[2] for x in fs if x[3])
    free_mb = 0.0
    try:
        os.makedirs(SPOOL["dir"], exist_ok=True)
        st = os.statvfs(SPOOL["dir"]); free_mb = st.f_bavail * st.f_frsize / MB
    except Exception:
        pass
    return {"used_mb": round(used, 1), "dl_mb": round(dl_mb, 1), "cap_mb": round(SPOOL["cap_mb"], 1),
            "free_mb": round(free_mb, 1), "min_free_mb": round(SPOOL["min_free_mb"], 1)}

def dl_check_space(key, total_bytes, already_bytes):
    if not SPOOL["on"]: return False, "Disk spool is turned off on the proxy"
    SPOOL["chk_t"] = 0
    if not spool_ready(): return False, "Disk spool unavailable: " + (SPOOL["err"] or "check NAS storage")
    need_total_mb = total_bytes / MB
    rem_mb = max(0.0, (total_bytes - already_bytes) / MB)
    spool_evict(keep=key, extra_need_mb=rem_mb)
    fs = spool_files()
    other_pinned_mb = sum(mb for _, k, mb, pin in fs if pin and k != key)
    if other_pinned_mb + need_total_mb > SPOOL["cap_mb"]:
        avail_mb = max(0.0, SPOOL["cap_mb"] - other_pinned_mb)
        return False, "Title (%.2f GB) exceeds %.1f GB download storage cap (%.2f GB available)" % (need_total_mb / 1024.0, SPOOL["cap_mb"] / 1024.0, avail_mb / 1024.0)
    try:
        st = os.statvfs(SPOOL["dir"]); free_mb = st.f_bavail * st.f_frsize / MB
        if free_mb - rem_mb < SPOOL["min_free_mb"]:
            return False, "Not enough free disk space on NAS (needs %.2f GB more, %.2f GB free, %.1f GB reserve)" % (rem_mb / 1024.0, free_mb / 1024.0, SPOOL["min_free_mb"] / 1024.0)
    except OSError as e:
        return False, "Could not check NAS disk space: " + err(e)
    return True, ""

def dl_busy():
    if STATE["live"] or STATE["vod"] or now() - ACT["t"] < CFG["dl_quiet"]:
        return True, "Waiting for connection (TV is playing)"
    if CHK["state"] == "running":
        return True, "Waiting for channel check to finish"
    if not dl_acct():
        return True, "Waiting for TV app to connect"
    if not CFG["upstream"]:
        return True, "Proxy upstream not configured"
    return False, ""

def dl_item_view(it, busy_reason=""):
    st = it["state"]; note = it.get("note") or ""
    active = (DL["active_key"] == it["key"] and st == "downloading")
    if st == "queued" and busy_reason:
        st = "waiting"; note = busy_reason
    sz = int(it.get("size") or 0); bt = int(it.get("bytes") or 0)
    pct = 100.0 if st == "ready" else (round(min(99.9, 100.0 * bt / sz), 1) if sz > 0 else 0.0)
    return {
        "key": it["key"], "kind": it["kind"], "sid": it["sid"], "ext": it["ext"], "rpath": it["rpath"],
        "title": it["title"], "subtitle": it["subtitle"], "poster": it["poster"], "item_id": it["item_id"],
        "season": it["season"], "episode": it["episode"],
        "state": st, "note": note, "bytes": bt, "size": sz, "pct": pct,
        "mbps": round(DL["mbps"], 2) if active else 0.0,
        "eta_s": DL["eta_s"] if active else None,
        "error": it.get("error") or "",
        "added_at": it.get("added_at") or 0, "done_at": it.get("done_at") or 0,
    }

def dl_list_payload():
    busy, reason = dl_busy()
    items = [dl_item_view(it, reason if busy else "") for it in DL["items"]]
    ready = sum(1 for x in items if x["state"] == "ready")
    active = sum(1 for x in items if x["state"] in ("queued", "waiting", "downloading"))
    return {"ok": True, "items": items, "ready_count": ready, "active_count": active, "storage": dl_storage()}

def dl_summary():
    busy, reason = dl_busy()
    items = [dl_item_view(it, reason if busy else "") for it in DL["items"]]
    act = next((x for x in items if x["state"] == "downloading"), None)
    return {
        "ready": sum(1 for x in items if x["state"] == "ready"),
        "queued": sum(1 for x in items if x["state"] == "queued"),
        "waiting": sum(1 for x in items if x["state"] == "waiting"),
        "downloading": 1 if act else 0,
        "failed": sum(1 for x in items if x["state"] == "failed"),
        "active": act["title"] if act else None,
        "mbps": act["mbps"] if act else 0.0,
        "pct": act["pct"] if act else 0.0,
    }

class DlJob:
    def __init__(self, it):
        self.it = it; self.up = None; self.task = None; self.stopped = False; self.reason = ""
    def abort(self, reason):
        self.stopped = True; self.reason = reason
        if self.up: self.up.close(); self.up = None
        if self.task and not self.task.done(): self.task.cancel()

async def dl_stop_job(job, reason):
    had = bool(job.up or (job.task and not job.task.done()))
    job.abort(reason)
    if job.task and not job.task.done():
        try: await asyncio.wait_for(asyncio.shield(job.task), 2.0)
        except BaseException: pass
    return had

async def dl_run_one(it):
    key = it["key"]
    dl_sync_spool(it)
    if it["state"] == "ready":
        dl_save(); return
    if not SPOOL["on"] or not spool_ready():
        it["state"] = "failed"; it["error"] = "Disk spool unavailable: " + (SPOOL["err"] or "disabled"); dl_save(); return
    acct = dl_acct()
    if not acct: return
    u, p = acct
    path = "/%s/%s/%s/%s.%s" % (it["kind"], urllib.parse.quote(u, safe=""), urllib.parse.quote(p, safe=""), it["sid"], it["ext"])
    hosts = [CFG["upstream"]] + CFG["alts"]
    job = DlJob(it); job.task = asyncio.current_task()
    sp = None; fails = 0; zero = 0; nofile = 0; host_i = host_pick(); backoff = [0.5, 1, 2, 4, 6, 8, 10]
    rd_url = None; rd_ctype = None; rd_fails = 0
    if CFG["rd_token"]:
        meta_hint = {"title": it.get("title") or "", "season": it.get("season"), "episode": it.get("episode")}
        if it.get("kind") == "series" and it.get("item_id") and str(it.get("item_id")) != str(it.get("sid")):
            meta_hint["series_id"] = str(it.get("item_id"))
        rd_res = await rd_resolve_vod(path, meta_hint=meta_hint)
        if rd_res and rd_res.get("url"):
            rd_url = rd_res["url"]; rd_ctype = rd_res.get("ctype") or "video/mp4"
    try:
        sp = Spool(path, pinned=True)
        if sp.bad:
            it["state"] = "failed"; it["error"] = "Could not open NAS spool file"; dl_save(); return
        while not job.stopped and it["key"] in DL["by_key"]:
            busy, reason = dl_busy()
            if busy:
                it["state"] = "waiting"; it["note"] = reason; DL["active_key"] = None; DL["mbps"] = 0.0; DL["eta_s"] = None; dl_save(); return
            if sp.size and sp.run_end(0) >= sp.size:
                sp.pinned = True; sp.dirty = True; sp.save(True)
                it["state"] = "ready"; it["bytes"] = sp.size; it["size"] = sp.size; it["done_at"] = time.time(); it["error"] = ""; it["note"] = ""
                DL["active_key"] = None; DL["mbps"] = 0.0; DL["eta_s"] = None; dl_save()
                log("dl: ready %s (%.1f MB)" % (it["rpath"], sp.size / MB)); return
            off = sp.run_end(0)
            it["state"] = "downloading"; it["note"] = ""; it["bytes"] = sp.stored()
            if sp.size: it["size"] = sp.size
            DL["active_key"] = key; DL["mbps"] = 0.0; DL["eta_s"] = None
            up = Upstream(); job.up = up
            g0 = 0
            try:
                async with GATE:
                    busy, reason = dl_busy()
                    if busy or job.stopped or it["key"] not in DL["by_key"]:
                        it["state"] = "waiting" if busy else it["state"]; it["note"] = reason if busy else ""; return
                    STATE["dl"] = job
                url = rd_url if rd_url else host_url(host_i, path)
                await up.open(url, rng=off, timeout=host_open_timeout(15))
                h = up.headers; ctype = h.get("content-type", "video/mp4")
                if rd_url and ctype.lower().split(";")[0].strip() in ("application/force-download", "application/octet-stream", ""):
                    ctype = rd_ctype or "video/mp4"
                m = re.search(r"/(\d+)", h.get("content-range", ""))
                nsz = None
                if m: nsz = int(m.group(1))
                elif up.status == 200 and "content-length" in h:
                    if off != 0: raise IOError("provider ignores Range")
                    nsz = int(h["content-length"])
                if not nsz or nsz < 1024:
                    raise IOError("provider has no stream (size=%s)" % nsz)
                if sp.size is not None and nsz != sp.size:
                    sp.reset(); off = 0
                sp.size = nsz; sp.ctype = ctype; sp.pinned = True; it["size"] = nsz
                ok_sp, why_sp = dl_check_space(key, nsz, sp.stored())
                if not ok_sp:
                    up.close(); job.up = None
                    sp.close(); sp = None; spool_rm(key)
                    it["state"] = "failed"; it["error"] = why_sp; it["bytes"] = 0; it["note"] = ""
                    DL["active_key"] = None; DL["mbps"] = 0.0; DL["eta_s"] = None; dl_save()
                    pdiag("dl: %s cannot fit - %s" % (it["rpath"], why_sp)); return
                pos = off; rt0 = now(); rb = 0; last_save = now()
                while not job.stopped and it["key"] in DL["by_key"]:
                    if STATE["live"] or STATE["vod"] or now() - ACT["t"] < CFG["dl_quiet"]:
                        job.abort("paused for TV playback"); break
                    d = await up.read(CHUNK, CFG["up_timeout"])
                    if not d: break
                    if g0 == 0: host_mark_good(host_i)
                    if not sp.write(pos, d):
                        raise IOError("disk write failed: " + (SPOOL["err"] or "spool error"))
                    pos += len(d); g0 += len(d); rb += len(d)
                    it["bytes"] = sp.stored()
                    t_ = now()
                    if t_ - rt0 >= 0.5:
                        bps = rb / max(0.001, t_ - rt0)
                        DL["mbps"] = bps * 8 / 1e6 if DL["mbps"] == 0 else DL["mbps"] * 0.6 + (bps * 8 / 1e6) * 0.4
                        rem = max(0, nsz - it["bytes"])
                        DL["eta_s"] = int(rem / bps) if bps > 1000 else None
                        rt0 = t_; rb = 0
                    if t_ - last_save >= 5:
                        sp.save(); dl_save(); last_save = t_
                    if g0 > MB: fails = 0; zero = 0
                    if sp.has(pos) and pos < nsz:
                        pos = sp.run_end(pos); break
                    if pos >= nsz: break
                up.close(); job.up = None
                if STATE["dl"] is job: STATE["dl"] = None
                if job.stopped:
                    sp.save(True); it["state"] = "waiting"; it["note"] = "Paused for TV playback"; DL["active_key"] = None; DL["mbps"] = 0.0; DL["eta_s"] = None; dl_save(); return
                if sp.size and sp.run_end(0) >= sp.size:
                    sp.pinned = True; sp.dirty = True; sp.save(True)
                    it["state"] = "ready"; it["bytes"] = sp.size; it["size"] = sp.size; it["done_at"] = time.time(); it["error"] = ""; it["note"] = ""
                    DL["active_key"] = None; DL["mbps"] = 0.0; DL["eta_s"] = None; dl_save()
                    log("dl: ready %s (%.1f MB)" % (it["rpath"], sp.size / MB)); return
                if pos < nsz and not sp.has(pos):
                    raise IOError("upstream ended early at %.1f/%.1f MB" % (pos / MB, nsz / MB))
            except asyncio.CancelledError:
                up.close(); job.up = None
                if STATE["dl"] is job: STATE["dl"] = None
                if sp is not None and not sp.bad: sp.save(True)
                if it["key"] in DL["by_key"] and it["state"] != "ready":
                    it["state"] = "waiting"; it["note"] = "Paused for TV playback"; dl_save()
                raise
            except Exception as e:
                up.close(); job.up = None
                if STATE["dl"] is job: STATE["dl"] = None
                if sp is not None and not sp.bad: sp.save(True)
                if job.stopped or it["key"] not in DL["by_key"]: return
                fails += 1
                if g0 < 65536: zero += 1
                if g0 < 65536 and nofile_err(e, g0): nofile += 1   # 4.21.1
                pdiag("dl:", it["rpath"], "fail %d:" % fails, err(e))
                if sp.bad:
                    it["state"] = "failed"; it["error"] = "NAS disk error: " + (SPOOL["err"] or err(e)); dl_save(); return
                if (not sp.size and nofile >= 3) or "HTTP 404" in str(e) or "HTTP 410" in str(e):
                    sp.close(); sp = None; spool_rm(key)
                    it["state"] = "failed"; it["error"] = "Title unavailable from provider"; dl_save(); return
                if rd_url:
                    rd_fails += 1
                    if rd_fails >= 2 or any(code in str(e) for code in ("HTTP 403", "HTTP 404", "HTTP 410", "HTTP 451")):
                        pdiag("dl: debrid failed for %s (%s) -> falling back to upstream" % (it["rpath"], err(e)))
                        rd_url = None; RD_CACHE.pop(redact(path), None); RD["fallbacks"] += 1; RD["last_source"] = "upstream"
                        fails = 0; zero = 0; nofile = 0; continue
                if fails >= 10 and not (transient_err(e) and fails < 40):   # 4.21.1: a provider that is timing out is retried longer (with host rotation) instead of failing the download
                    it["state"] = "failed"; it["error"] = "Download failed: " + err(e); dl_save(); return
                if not rd_url and len(host_list()) > 1 and zero >= 1 and (transient_err(e) or (zero >= 2 and zero % 2 == 0)): host_i = host_mark_bad(host_i, err(e))
                wait = backoff[min(fails - 1, len(backoff) - 1)]
                t_end = now() + wait
                while now() < t_end:
                    if job.stopped or it["key"] not in DL["by_key"] or STATE["live"] or STATE["vod"] or now() - ACT["t"] < CFG["dl_quiet"]:
                        it["state"] = "waiting"; it["note"] = "Paused for TV playback"; dl_save(); return
                    await asyncio.sleep(0.25)
    except asyncio.CancelledError:
        pass
    finally:
        if job.up: job.up.close(); job.up = None
        if STATE["dl"] is job: STATE["dl"] = None
        if sp is not None:
            try: sp.close()
            except Exception: pass
        if DL["active_key"] == key: DL["active_key"] = None; DL["mbps"] = 0.0; DL["eta_s"] = None

async def dl_loop():
    DL["wake"] = asyncio.Event()
    while True:
        try:
            DL["wake"].clear()
            nxt = next((it for it in DL["items"] if it["state"] in ("queued", "waiting", "downloading")), None)
            if nxt is None:
                try: await asyncio.wait_for(DL["wake"].wait(), 5.0)
                except asyncio.TimeoutError: pass
                continue
            busy, reason = dl_busy()
            if busy:
                try: await asyncio.wait_for(DL["wake"].wait(), 1.0)
                except asyncio.TimeoutError: pass
                continue
            await dl_run_one(nxt)
            await asyncio.sleep(0.2)
        except asyncio.CancelledError:
            raise
        except Exception as e:
            log("dl loop error:", err(e)); await asyncio.sleep(3)

async def serve_dl(meth, path, headers, r, w):
    if meth == "OPTIONS":
        w.write(("HTTP/1.1 204 No Content\r\n%sContent-Length: 0\r\nConnection: close\r\n\r\n" % CORS).encode()); return
    if path in ("/dl", "/dl/list") and meth == "GET":
        return reply(w, 200, dl_list_payload())
    if meth not in ("POST", "PUT"):
        return reply(w, 405, {"ok": False, "error": "method not allowed"})
    n = int(headers.get("content-length") or 0)
    if n < 0 or n > (1 << 20): return reply(w, 413, {"ok": False, "error": "body too large"})
    try: d = json.loads((await asyncio.wait_for(r.readexactly(n), 15)).decode("utf-8")) if n else {}
    except Exception: return reply(w, 400, {"ok": False, "error": "invalid json"})
    if d.get("u") and d.get("p"):
        dl_auth_save(str(d["u"]), str(d["p"]))   # 4.22.0: saved chmod 600 on NAS for TV-off resume across restarts
    if path in ("/dl/hello", "/dl/acct"):
        dl_wake()
        return reply(w, 200, {"ok": True, "ready_count": sum(1 for x in DL["items"] if x["state"] == "ready")})
    if path == "/dl/add":
        kind = str(d.get("kind") or "")
        sid = str(d.get("sid") or "")
        ext = str(d.get("ext") or "mp4").lstrip(".")
        if kind not in ("movie", "series") or not re.match(r"^[\w-]+$", sid) or not re.match(r"^[A-Za-z0-9]{1,8}$", ext):
            return reply(w, 400, {"ok": False, "error": "invalid title parameters"})
        rpath, key = dl_key_for(kind, sid, ext)
        it = DL["by_key"].get(key)
        if it:
            if d.get("title"): it["title"] = str(d["title"])[:160]
            if d.get("subtitle") is not None: it["subtitle"] = str(d["subtitle"])[:160]
            if d.get("poster"): it["poster"] = str(d["poster"])[:500]
            if it["state"] == "failed":
                it["state"] = "queued"; it["error"] = ""; it["note"] = ""
        else:
            it = {
                "key": key, "kind": kind, "sid": sid, "ext": ext, "rpath": rpath,
                "title": str(d.get("title") or sid)[:160],
                "subtitle": str(d.get("subtitle") or "")[:160],
                "poster": str(d.get("poster") or "")[:500],
                "item_id": str(d.get("item_id") or sid)[:64],
                "season": d.get("season"), "episode": d.get("episode"),
                "state": "queued", "note": "", "bytes": 0, "size": 0, "error": "",
                "added_at": time.time(), "done_at": 0,
            }
            DL["items"].append(it); DL["by_key"][key] = it
        dl_sync_spool(it)
        dl_save(); dl_wake()
        busy, reason = dl_busy()
        return reply(w, 200, {"ok": True, "item": dl_item_view(it, reason if busy else ""), "ready_count": sum(1 for x in DL["items"] if x["state"] == "ready")})
    if path in ("/dl/cancel", "/dl/remove"):
        key = str(d.get("key") or "")
        if not key and d.get("kind") and d.get("sid"):
            _, key = dl_key_for(str(d["kind"]), str(d["sid"]), str(d.get("ext") or "mp4").lstrip("."))
        it = DL["by_key"].pop(key, None)
        if it is not None:
            DL["items"] = [x for x in DL["items"] if x["key"] != key]
            if STATE["dl"] and STATE["dl"].it["key"] == key:
                job = STATE["dl"]; STATE["dl"] = None
                await dl_stop_job(job, "cancelled")
            if d.get("delete_data", True):
                V = STATE["vod"]
                if V and V.sp and V.sp.key == key:
                    V.sp.pinned = False; V.sp.dirty = True; V.sp.save(True)
                else:
                    spool_rm(key)
            dl_save(); dl_wake()
            if SPOOL["on"]: spool_evict(STATE["vod"].sp.key if STATE["vod"] and STATE["vod"].sp else "")
        return reply(w, 200, {"ok": True, "removed": it is not None, "ready_count": sum(1 for x in DL["items"] if x["state"] == "ready")})
    return reply(w, 404, {"ok": False, "error": "unknown /dl endpoint"})

# ---------------------------------------------------------------- 4.23.0 overnight My List + next-2-episodes auto-prefetch
PREFETCH = {"last_run": 0.0, "queued": 0, "last_added": 0, "last_error": ""}

def prefetch_window_str():
    return "%02d:00-%02d:00" % (CFG["prefetch_start_h"] % 24, CFG["prefetch_end_h"] % 24)

def prefetch_in_window(hour=None):
    h = time.localtime().tm_hour if hour is None else (int(hour) % 24)
    a, b = CFG["prefetch_start_h"] % 24, CFG["prefetch_end_h"] % 24
    if a == b: return True
    return (a <= h < b) if a < b else (h >= a or h < b)

def prefetch_series_episodes(series_id):
    acct = dl_acct()
    if not acct or not CFG["upstream"]: return []
    u, p = acct
    qs = urllib.parse.urlencode({"username": u, "password": p, "action": "get_series_info", "series_id": str(series_id)})
    url = host_url(host_pick(), "/player_api.php?" + qs)
    try:
        _, d = rd_http_json(url, timeout=8.0)
    except Exception:
        return []
    eps_map = (d or {}).get("episodes") if isinstance(d, dict) else None
    if not isinstance(eps_map, dict): return []
    out = []
    for snum, elist in eps_map.items():
        for ep in (elist or []):
            if not isinstance(ep, dict) or not ep.get("id"): continue
            try: s_i = int(ep.get("season") or snum)
            except Exception: s_i = 1
            try: e_i = int(ep.get("episode_num") or 0)
            except Exception: e_i = 0
            out.append({
                "id": str(ep["id"]), "season": s_i, "episode": e_i,
                "ext": str(ep.get("container_extension") or "mp4").lstrip(".") or "mp4",
                "title": str(ep.get("title") or ("S%02dE%02d" % (s_i, e_i)))[:160],
            })
    out.sort(key=lambda x: (x["season"], x["episode"]))
    return out

def prefetch_candidates_from_backup(bk, series_fetcher=None):
    """Extract next-2 unwatched episodes for in-progress series + unwatched My List movies from profile backup."""
    keys = (bk or {}).get("keys") if isinstance(bk, dict) else None
    if not isinstance(keys, dict): return []
    if series_fetcher is None: series_fetcher = prefetch_series_episodes
    watched_movies = set()
    series_prog = {}   # series_id -> {ts, title, poster, season, episode, finished, episodes_hint}
    mylist_movies = [] # (ts, {kind, sid, ext, title, poster, item_id})
    for k, v in keys.items():
        if not k.startswith("nf_p_"): continue
        try: d = json.loads(v) or {}
        except Exception: continue
        if not isinstance(d, dict): continue
        pos = d.get("pos") if isinstance(d.get("pos"), dict) else {}
        hist = d.get("hist") if isinstance(d.get("hist"), list) else []
        # Map item metadata from hist + list + wl
        meta_by_key = {}
        for arr_k in ("hist", "list", "wl"):
            for entry in (d.get(arr_k) or []):
                if not isinstance(entry, dict): continue
                ek = str(entry.get("k") or "")
                it = entry.get("it") if isinstance(entry.get("it"), dict) else {}
                if ek and it: meta_by_key.setdefault(ek, (it, float(entry.get("ts") or 0)))
        for pk, pv in pos.items():
            if not isinstance(pv, dict): continue
            t_ms = float(pv.get("t") or 0); d_ms = float(pv.get("d") or 0)
            finished = (d_ms > 0 and (t_ms / d_ms) >= 0.85)
            if str(pk).startswith("movies:") and finished:
                watched_movies.add(str(pk).split(":", 1)[1])
            elif str(pk).startswith("series:"):
                ser_id = str(pk).split(":", 1)[1]
                ep = pv.get("ep") if isinstance(pv.get("ep"), dict) else {}
                s_i = ep.get("s"); e_i = ep.get("e")
                if s_i is None or e_i is None: continue
                it, ts = meta_by_key.get(pk, ({}, float(pv.get("ts") or 0)))
                cur = series_prog.get(ser_id)
                if cur is None or ts >= cur["ts"]:
                    series_prog[ser_id] = {
                        "ts": ts, "title": str(it.get("n") or ("Series " + ser_id))[:160],
                        "poster": str(it.get("img") or "")[:500],
                        "season": int(s_i), "episode": int(e_i), "finished": finished,
                        "episodes_hint": pv.get("episodes") if isinstance(pv.get("episodes"), list) else None,
                    }
        for arr_k in ("list", "wl"):
            for entry in (d.get(arr_k) or []):
                if not isinstance(entry, dict): continue
                it = entry.get("it") if isinstance(entry.get("it"), dict) else {}
                ek = str(entry.get("k") or "")
                is_mov = (it.get("t") in ("movies", "movie")) or ek.startswith("movies:")
                if not is_mov: continue
                sid = str(it.get("id") or (ek.split(":", 1)[1] if ":" in ek else ""))
                if not sid or not re.match(r"^[\w-]+$", sid): continue
                ext = str(it.get("ext") or "mp4").lstrip(".") or "mp4"
                if not re.match(r"^[A-Za-z0-9]{1,8}$", ext): ext = "mp4"
                mylist_movies.append((float(entry.get("ts") or 0), {
                    "kind": "movie", "sid": sid, "ext": ext,
                    "title": str(it.get("n") or sid)[:160], "subtitle": "My List",
                    "poster": str(it.get("img") or "")[:500], "item_id": sid,
                    "season": None, "episode": None,
                }))
    cands = []
    seen = set()
    # 1. Next N unwatched episodes for in-progress series (most recently watched first)
    for ser_id, info in sorted(series_prog.items(), key=lambda kv: -kv[1]["ts"]):
        eps = info.get("episodes_hint") or series_fetcher(ser_id) or []
        picked = 0
        for ep in eps:
            if not isinstance(ep, dict) or not ep.get("id"): continue
            s_i = int(ep.get("season") or 1); e_i = int(ep.get("episode") or 0)
            if (s_i, e_i) < (info["season"], info["episode"]): continue
            if info["finished"] and (s_i, e_i) == (info["season"], info["episode"]): continue
            sid = str(ep["id"]); ext = str(ep.get("ext") or "mp4").lstrip(".") or "mp4"
            if not re.match(r"^[\w-]+$", sid) or not re.match(r"^[A-Za-z0-9]{1,8}$", ext): continue
            _, key = dl_key_for("series", sid, ext)
            if key in seen: continue
            seen.add(key)
            cands.append({
                "kind": "series", "sid": sid, "ext": ext,
                "title": info["title"], "subtitle": "S%02dE%02d" % (s_i, e_i),
                "poster": info["poster"], "item_id": ser_id,
                "season": s_i, "episode": e_i,
            })
            picked += 1
            if picked >= CFG["prefetch_next_eps"]: break
    # 2. Unwatched My List movies (most recently added first)
    for _, mov in sorted(mylist_movies, key=lambda x: -x[0]):
        if mov["sid"] in watched_movies: continue
        _, key = dl_key_for("movie", mov["sid"], mov["ext"])
        if key in seen: continue
        seen.add(key)
        cands.append(mov)
    return cands

async def prefetch_run_once(force=False, series_fetcher=None):
    if not force and not CFG["overnight_prefetch"]: return 0
    if not force and (STATE["live"] or STATE["vod"] or now() - ACT["t"] < CFG["prefetch_quiet"]): return 0
    if not SPOOL["on"] or not spool_ready(): return 0
    bk = bk_read()
    if not bk: return 0
    # Respect spool_cap_mb headroom
    st = dl_storage()
    if st["dl_mb"] >= SPOOL["cap_mb"] * 0.9: return 0
    loop = asyncio.get_running_loop()
    try:
        cands = await loop.run_in_executor(None, prefetch_candidates_from_backup, bk, series_fetcher)
    except Exception as e:
        PREFETCH["last_error"] = err(e); return 0
    added = 0
    for c in cands:
        if added >= CFG["prefetch_max_items"]: break
        rpath, key = dl_key_for(c["kind"], c["sid"], c["ext"])
        if key in DL["by_key"]: continue
        it = {
            "key": key, "kind": c["kind"], "sid": c["sid"], "ext": c["ext"], "rpath": rpath,
            "title": str(c.get("title") or c["sid"])[:160],
            "subtitle": str(c.get("subtitle") or "")[:160],
            "poster": str(c.get("poster") or "")[:500],
            "item_id": str(c.get("item_id") or c["sid"])[:64],
            "season": c.get("season"), "episode": c.get("episode"),
            "state": "queued", "note": "Overnight prefetch", "bytes": 0, "size": 0, "error": "",
            "added_at": time.time(), "done_at": 0,
        }
        dl_sync_spool(it)
        if it["state"] == "ready": continue   # already completely cached on disk
        DL["items"].append(it); DL["by_key"][key] = it; added += 1
    PREFETCH["last_run"] = time.time(); PREFETCH["last_added"] = added; PREFETCH["queued"] += added; PREFETCH["last_error"] = ""
    if added:
        dl_save(); dl_wake()
        log("prefetch: queued %d overnight item(s)" % added)
    return added

async def prefetch_loop():
    while True:
        try:
            await asyncio.sleep(60)
            if not CFG["overnight_prefetch"]: continue
            if not prefetch_in_window(): continue
            if time.time() - PREFETCH["last_run"] < 43200: continue   # at most once per night
            if STATE["live"] or STATE["vod"] or now() - ACT["t"] < CFG["prefetch_quiet"]: continue
            await prefetch_run_once()
        except asyncio.CancelledError:
            raise
        except Exception as e:
            PREFETCH["last_error"] = err(e); log("prefetch loop error:", err(e)); await asyncio.sleep(60)

def prefetch_status():
    return {
        "enabled": CFG["overnight_prefetch"],
        "window": prefetch_window_str(),
        "last_run": PREFETCH["last_run"] or None,
        "queued": PREFETCH["queued"],
    }


# ---------------------------------------------------------------- 4.24.0 YouTube trailer player & account (stdlib only)
YT_AUTH_FILE = env("NF_YT_AUTH_FILE", os.path.join(os.path.dirname(os.path.abspath(__file__)), ".yt_auth.json"))
YT_COOKIE_FILE = env("NF_YT_COOKIES", os.path.join(os.path.dirname(os.path.abspath(__file__)), ".yt_cookies.txt"))
YT = {
    "account": env("NF_YT_ACCOUNT", "nicholasgust@gmail.com"),
    "enabled": env("NF_YT_ENABLED", "1") != "0",
    "cookies": "",
    "oauth_token": "",
    "method": "none",
    "hits": 0,
    "errors": 0,
}
YT_CACHE = {}   # (vid, use_acct) -> {expires, data}
YT_ID_RE = re.compile(r"^[A-Za-z0-9_-]{6,20}$")

def yt_parse_netscape_cookies(text):
    pairs = []
    for line in (text or "").splitlines():
        line = line.strip()
        if not line or line.startswith("#"): continue
        parts = line.split("\t")
        if len(parts) >= 7:
            dom = parts[0].lower()
            if "youtube.com" in dom or "google.com" in dom:
                pairs.append("%s=%s" % (parts[5], parts[6]))
    return "; ".join(pairs) if pairs else (text.strip() if "=" in (text or "") and "\n" not in (text or "").strip() else "")

def yt_auth_load():
    try:
        if os.path.exists(YT_AUTH_FILE):
            with open(YT_AUTH_FILE, encoding="utf-8") as f: d = json.load(f)
            if isinstance(d, dict):
                if d.get("account"): YT["account"] = str(d["account"]).strip()[:120]
                if "enabled" in d: YT["enabled"] = bool(d["enabled"])
                if d.get("cookies"): YT["cookies"] = yt_parse_netscape_cookies(str(d["cookies"]))
                if d.get("oauth_token"): YT["oauth_token"] = str(d["oauth_token"]).strip()
    except Exception: pass
    try:
        if not YT["cookies"] and os.path.exists(YT_COOKIE_FILE):
            with open(YT_COOKIE_FILE, encoding="utf-8", errors="ignore") as f:
                c = yt_parse_netscape_cookies(f.read())
                if c: YT["cookies"] = c
    except Exception: pass
    YT["method"] = "oauth" if YT["oauth_token"] else ("cookies" if YT["cookies"] else "none")

def yt_auth_save():
    try:
        os.makedirs(os.path.dirname(os.path.abspath(YT_AUTH_FILE)), exist_ok=True)
        tmp = YT_AUTH_FILE + ".tmp"
        fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            json.dump({
                "account": YT["account"],
                "enabled": bool(YT["enabled"]),
                "cookies": YT["cookies"],
                "oauth_token": YT["oauth_token"],
            }, f)
        os.replace(tmp, YT_AUTH_FILE)
        os.chmod(YT_AUTH_FILE, 0o600)
    except Exception as e:
        log("yt auth save err:", e)

def yt_status():
    return {
        "account": YT["account"],
        "enabled": bool(YT["enabled"]),
        "signed_in": bool(YT["cookies"] or YT["oauth_token"]),
        "method": YT["method"],
        "hits": YT["hits"],
        "errors": YT["errors"],
        "cache_count": len(YT_CACHE),
    }

def yt_sapisidhash(cookie_str, origin="https://www.youtube.com"):
    m = re.search(r"(?:^|;\s*)(?:__Secure-3PAPISID|SAPISID)=([^;\s]+)", cookie_str or "")
    if not m: return ""
    ts = str(int(time.time()))
    sig = hashlib.sha1(("%s %s %s" % (ts, m.group(1), origin)).encode("utf-8")).hexdigest()
    return "SAPISIDHASH %s_%s" % (ts, sig)

YT_VISIONOS_UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 15_7_3) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15"
YT_CLIENTS = [
    # 4.25.0: VISIONOS first - with visitorData it returns full adaptive streams AND an HLS manifest (720p H.264 + AAC)
    ("VISIONOS", "1.02", YT_VISIONOS_UA,
     {"deviceMake": "Apple", "deviceModel": "RealityDevice17,1", "osName": "visionOS", "osVersion": "26.5.23O471"}, "101"),
    ("ANDROID", "20.10.38", "com.google.android.youtube/20.10.38 (Linux; U; Android 14) gzip",
     {"androidSdkVersion": 34}, "3"),
    ("IOS", "20.10.4", "com.google.ios.youtube/20.10.4 (iPhone16,2; U; CPU iOS 18_3_2 like Mac OS X;)",
     {"deviceMake": "Apple", "deviceModel": "iPhone16,2", "osName": "iPhone", "osVersion": "18.3.2.22D82"}, "5"),
    ("WEB", "2.20250312.04.00", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36", {}, "1"),
    ("TVHTML5", "7.20250301.00.00", "Mozilla/5.0 (SMART-TV; LINUX; Tizen 6.0) AppleWebKit/537.36", {}, "7"),
]
YT_VISITOR = {"v": "", "at": 0.0, "ttl": 1800.0}   # visitorData scraped from a watch page, cached 30 min
YT_TOKENS = {}      # token -> {"url", "ua", "exp", "kind"}  (HLS sub-playlist / segment upstream URLs, TTL 30 min)
YT_TOKEN_TTL = 1800.0
YT_MASTERS = {}     # vid -> {"text", "ua", "exp"} rewritten master playlist cache (short)
YT_CHUNK = 1 << 20  # bounded upstream chunk for progressive streams

def yt_visitor_data(vid, force=False):
    if not force and YT_VISITOR["v"] and now() - YT_VISITOR["at"] < YT_VISITOR["ttl"]:
        return YT_VISITOR["v"]
    pages = ["https://www.youtube.com/watch?v=" + vid, "https://www.youtube.com/embed/" + vid]   # embed as fallback when the watch page is bot-checked
    for url in pages:
        try:
            req = urllib.request.Request(url, headers={"User-Agent": YT_VISIONOS_UA, "Accept-Language": "en-US,en;q=0.9"})
            with urllib.request.urlopen(req, timeout=8) as resp:
                html = resp.read(3 << 20).decode("utf-8", "replace")
            m = re.search(r'"visitorData"\s*:\s*"([^"]+)"', html)
            if m:
                try: vd = json.loads('"' + m.group(1) + '"')
                except Exception: vd = m.group(1)
                YT_VISITOR["v"] = vd; YT_VISITOR["at"] = now()
                return vd
        except Exception as e:
            log("yt: visitorData fetch failed from %s: %s" % (urllib.parse.urlsplit(url).path, err(e)))
    return YT_VISITOR["v"] if YT_VISITOR["v"] and now() - YT_VISITOR["at"] < 6 * 3600 else ""

def yt_token(url, ua, kind):
    t = now()
    if len(YT_TOKENS) > 20000 or (YT_TOKENS and len(YT_TOKENS) % 500 == 0):
        for k in [k for k, v in YT_TOKENS.items() if v["exp"] <= t]: YT_TOKENS.pop(k, None)
    for k, v in YT_TOKENS.items():
        if v["url"] == url and v["exp"] > t + 60:
            v["exp"] = t + YT_TOKEN_TTL
            return k
    k = hashlib.sha1(("%s|%f|%d" % (url, time.time(), len(YT_TOKENS))).encode()).hexdigest()[:20]
    YT_TOKENS[k] = {"url": url, "ua": ua, "exp": t + YT_TOKEN_TTL, "kind": kind}
    return k

def yt_token_get(tok):
    v = YT_TOKENS.get(tok or "")
    if not v: return None
    if v["exp"] <= now():
        YT_TOKENS.pop(tok, None); return None
    return v

def yt_host_ok(url):
    try:
        h = (urllib.parse.urlsplit(url).hostname or "").lower()
    except Exception:
        return False
    return h.endswith(".googlevideo.com") or h == "googlevideo.com" or h.endswith(".youtube.com") or h == "youtube.com"

def yt_fetch_text(url, ua, timeout=12):
    req = urllib.request.Request(url, headers={"User-Agent": ua or YT_VISIONOS_UA})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.read(8 << 20).decode("utf-8", "replace")

def yt_rewrite_master(text, base, ua):
    """Rewrite a YouTube HLS master playlist so every sub-playlist goes through /yt/hls_m3u8?u=<token>.
    Keeps H.264 (avc1) variants up to 1080p when any exist, so Samsung AVPlay decodes them easily."""
    lines = text.replace("\r\n", "\n").split("\n")
    variants = []   # (inf_line, uri_line_index)
    i = 0
    while i < len(lines):
        if lines[i].startswith("#EXT-X-STREAM-INF"):
            j = i + 1
            while j < len(lines) and (not lines[j].strip() or lines[j].startswith("#")): j += 1
            if j < len(lines): variants.append((i, j))
            i = j
        i += 1
    def height(inf):
        m = re.search(r"RESOLUTION=\d+x(\d+)", inf)
        return int(m.group(1)) if m else 0
    keep = set()
    avc = [(a, b) for a, b in variants if "avc1" in lines[a] and height(lines[a]) <= 1080]
    chosen = avc if avc else variants
    for a, b in chosen: keep.add(a); keep.add(b)
    drop = set()
    for a, b in variants:
        if a not in keep: drop.add(a); drop.add(b)
    groups = set()
    for a, b in chosen:
        m = re.search(r'AUDIO="([^"]+)"', lines[a])
        if m: groups.add(m.group(1))
    out = []
    uri_re = re.compile(r'URI="([^"]+)"')
    for idx, ln in enumerate(lines):
        if idx in drop: continue
        s = ln.strip()
        if not s: continue
        if s.startswith("#EXT-X-MEDIA") and "URI=" in s:
            g = re.search(r'GROUP-ID="([^"]+)"', s)
            if groups and "TYPE=AUDIO" in s and g and g.group(1) not in groups: continue
            def sub(m):
                u = urllib.parse.urljoin(base, m.group(1))
                return 'URI="/yt/hls_m3u8?u=%s"' % yt_token(u, ua, "m3u8") if yt_host_ok(u) else m.group(0)
            out.append(uri_re.sub(sub, s))
        elif s.startswith("#"):
            if "URI=" in s:
                def sub2(m):
                    u = urllib.parse.urljoin(base, m.group(1))
                    return 'URI="/yt/hls_m3u8?u=%s"' % yt_token(u, ua, "m3u8") if yt_host_ok(u) else m.group(0)
                s = uri_re.sub(sub2, s)
            out.append(s)
        else:
            u = urllib.parse.urljoin(base, s)
            out.append("/yt/hls_m3u8?u=%s" % yt_token(u, ua, "m3u8") if yt_host_ok(u) else s)
    return "\n".join(out) + "\n", len(chosen)

def yt_rewrite_media(text, base, ua):
    """Rewrite an HLS media playlist: segment lines and EXT-X-MAP / EXT-X-KEY URIs -> /yt/hls_seg?u=<token>."""
    out = []
    uri_re = re.compile(r'URI="([^"]+)"')
    for ln in text.replace("\r\n", "\n").split("\n"):
        s = ln.strip()
        if not s: continue
        if s.startswith("#"):
            if "URI=" in s and s.startswith(("#EXT-X-MAP", "#EXT-X-KEY", "#EXT-X-PRELOAD-HINT", "#EXT-X-PART")):
                def sub(m):
                    u = urllib.parse.urljoin(base, m.group(1))
                    return 'URI="/yt/hls_seg?u=%s"' % yt_token(u, ua, "seg") if yt_host_ok(u) else m.group(0)
                s = uri_re.sub(sub, s)
            out.append(s)
        else:
            u = urllib.parse.urljoin(base, s)
            out.append("/yt/hls_seg?u=%s" % yt_token(u, ua, "seg") if yt_host_ok(u) else s)
    return "\n".join(out) + "\n"

def yt_pick_streams(sd):
    fmts = [f for f in (sd.get("formats") or []) if f.get("url") and "video/mp4" in str(f.get("mimeType", ""))]
    if fmts:
        fmts.sort(key=lambda f: (1 if f.get("itag") == 22 else 0, int(f.get("height") or 0), int(f.get("bitrate") or 0)), reverse=True)
        best = fmts[0]
        return {"mode": "muxed", "video": best["url"], "audio": "", "vtype": "video/mp4", "atype": "", "quality": best.get("qualityLabel") or ("%sp" % (best.get("height") or "")),
                "vlen": int(best.get("contentLength") or 0), "alen": 0}
    afmts = sd.get("adaptiveFormats") or []
    vids = [f for f in afmts if f.get("url") and str(f.get("mimeType", "")).startswith("video/mp4") and "avc1" in str(f.get("mimeType", ""))]
    if not vids:
        vids = [f for f in afmts if f.get("url") and str(f.get("mimeType", "")).startswith("video/mp4")]
    auds = [f for f in afmts if f.get("url") and str(f.get("mimeType", "")).startswith("audio/mp4")]
    if vids and auds:
        def vscore(f):
            h = int(f.get("height") or 0)
            pref = 3 if h == 720 else (2 if h == 1080 else (1 if 360 <= h <= 720 else 0))
            return (pref, h if h <= 1080 else 0, int(f.get("bitrate") or 0))
        vids.sort(key=vscore, reverse=True)
        auds.sort(key=lambda f: int(f.get("bitrate") or 0), reverse=True)
        bv, ba = vids[0], auds[0]
        return {"mode": "split", "video": bv["url"], "audio": ba["url"], "vtype": "video/mp4", "atype": "audio/mp4", "quality": bv.get("qualityLabel") or ("%sp" % (bv.get("height") or "")),
                "vlen": int(bv.get("contentLength") or 0), "alen": int(ba.get("contentLength") or 0)}
    if sd.get("hlsManifestUrl"):
        return {"mode": "hls", "video": sd["hlsManifestUrl"], "audio": "", "vtype": "application/vnd.apple.mpegurl", "atype": "", "quality": "HLS", "vlen": 0, "alen": 0}
    return None

def yt_resolve_sync(vid, use_account=True):
    if not YT_ID_RE.match(vid or ""):
        return {"ok": False, "error": "invalid video id"}
    signed = bool(use_account and YT["enabled"] and (YT["cookies"] or YT["oauth_token"]))
    ckey = (vid, signed)
    c = YT_CACHE.get(ckey)
    if c and c["expires"] > now():
        return c["data"]
    last_err = "no playable YouTube stream found"
    visitor = yt_visitor_data(vid)
    best_fallback = None
    for cname, cver, ua, extra, cid in YT_CLIENTS:
        client = {"clientName": cname, "clientVersion": cver, "hl": "en", "gl": "US", **extra}
        if visitor: client["visitorData"] = visitor
        payload = {"videoId": vid, "context": {"client": client}, "contentCheckOk": True, "racyCheckOk": True}
        hdrs = {"Content-Type": "application/json", "User-Agent": ua, "X-YouTube-Client-Name": cid, "X-YouTube-Client-Version": cver}
        if visitor: hdrs["X-Goog-Visitor-Id"] = visitor
        if signed:
            if YT["oauth_token"]:
                hdrs["Authorization"] = "Bearer " + YT["oauth_token"]
            elif YT["cookies"]:
                hdrs["Cookie"] = YT["cookies"]
                hdrs["Origin"] = "https://www.youtube.com"
                sh = yt_sapisidhash(YT["cookies"])
                if sh: hdrs["Authorization"] = sh
        try:
            req = urllib.request.Request("https://www.youtube.com/youtubei/v1/player?prettyPrint=false", data=json.dumps(payload).encode("utf-8"), headers=hdrs)
            with urllib.request.urlopen(req, timeout=12) as resp:
                d = json.loads(resp.read().decode("utf-8", "replace"))
            ps = d.get("playabilityStatus") or {}
            if ps.get("status") != "OK":
                last_err = "%s: %s" % (cname, ps.get("reason") or ps.get("status") or "not playable")
                log("yt: %s client %s -> %s" % (vid, cname, last_err))
                if cname == "VISIONOS" and not visitor:
                    visitor = yt_visitor_data(vid, force=True)
                continue
            sd = d.get("streamingData") or {}
            pick = yt_pick_streams(sd)
            hls = sd.get("hlsManifestUrl") or ""
            if not pick and not hls:
                last_err = "%s: no compatible MP4/HLS formats" % cname
                continue
            vd = d.get("videoDetails") or {}
            # 4.25.0: HLS is the primary trailer path (single multiplexed stream that Tizen AVPlay plays reliably)
            if hls:
                mode = "hls"
                prog = pick if pick and pick["mode"] != "hls" else None
                quality = "HLS"
                if prog: quality = prog["quality"] or "HLS"
            else:
                mode = pick["mode"]; prog = pick; quality = pick["quality"]
            res = {
                "ok": True, "id": vid, "title": vd.get("title") or "", "duration": int(vd.get("lengthSeconds") or 0),
                "mode": mode, "quality": quality, "ua": ua,
                "_hls": hls,
                "_video": (prog["video"] if prog else hls), "_audio": (prog["audio"] if prog else ""),
                "_pmode": (prog["mode"] if prog else ""),
                "vtype": (prog["vtype"] if prog else "application/vnd.apple.mpegurl"), "atype": (prog["atype"] if prog else ""),
                "_vlen": (prog.get("vlen", 0) if prog else 0), "_alen": (prog.get("alen", 0) if prog else 0),
                "account": YT["account"] if YT["enabled"] else "", "signed_in": signed, "auth_method": YT["method"] if signed else "none",
                "client": cname,
            }
            if mode == "hls" or cname == "VISIONOS" or best_fallback is None:
                chosen = res
                if mode == "hls":
                    YT["hits"] += 1
                    YT_CACHE[ckey] = {"expires": now() + 900, "data": chosen}
                    yt_cache_trim()
                    return chosen
                if best_fallback is None: best_fallback = res
                # VISIONOS without HLS but with streams: keep looking for an HLS client first
                continue
        except Exception as e:
            last_err = "%s: %s" % (cname, str(e)[:120])
            log("yt: %s client %s error: %s" % (vid, cname, str(e)[:120]))
    if best_fallback is not None:
        YT["hits"] += 1
        YT_CACHE[ckey] = {"expires": now() + 600, "data": best_fallback}
        yt_cache_trim()
        return best_fallback
    YT["errors"] += 1
    log("yt: %s resolve failed: %s" % (vid, last_err))
    return {"ok": False, "id": vid, "error": last_err, "account": YT["account"] if YT["enabled"] else "", "signed_in": signed}

def yt_cache_trim():
    if len(YT_CACHE) > 40:
        oldest = sorted(YT_CACHE.items(), key=lambda kv: kv[1]["expires"])[:10]
        for k0, _ in oldest: YT_CACHE.pop(k0, None)

def yt_public_info(res):
    if not res.get("ok"): return res
    vid = urllib.parse.quote(res["id"])
    out = {k: v for k, v in res.items() if not k.startswith("_") and k != "ua"}
    pm = res.get("_pmode") or res["mode"]
    if res["mode"] == "hls":
        out["hls_url"] = "/yt/hls?v=%s" % vid
    # progressive URLs (fallback): video_url/audio_url keep their old meaning for muxed/split
    if pm == "muxed":
        out["video_url"] = "/yt/stream?v=%s&kind=muxed" % vid
        out["audio_url"] = ""
    elif pm == "split":
        out["video_url"] = "/yt/stream?v=%s&kind=video" % vid
        out["audio_url"] = "/yt/stream?v=%s&kind=audio" % vid
    elif res["mode"] == "hls":
        out["video_url"] = out["hls_url"]
        out["audio_url"] = ""
    else:
        out["video_url"] = "/yt/stream?v=%s&kind=hls" % vid
        out["audio_url"] = ""
    if res["mode"] == "hls": out["fallback_mode"] = pm if pm != "hls" else ""
    return out

def yt_probe_len(url, ua):
    """Total size of a progressive stream via a 1-byte bounded range (HEAD / unranged GET are refused with 403)."""
    req = urllib.request.Request(url, headers={"User-Agent": ua, "Range": "bytes=0-0"})
    with urllib.request.urlopen(req, timeout=15) as resp:
        cr = resp.headers.get("Content-Range") or ""
        resp.read(16)
    m = re.search(r"/(\d+)\s*$", cr)
    return int(m.group(1)) if m else 0

def yt_parse_range(rng, size):
    """-> (start, end, partial, open_ended) ; end inclusive"""
    if not rng: return 0, size - 1, False, True
    m = re.match(r"^\s*bytes\s*=\s*(\d*)\s*-\s*(\d*)\s*$", rng)
    if not m or (not m.group(1) and not m.group(2)): return 0, size - 1, False, True
    if not m.group(1):   # suffix range: last N bytes
        n = int(m.group(2)); start = max(0, size - n); return start, size - 1, True, False
    start = int(m.group(1))
    if not m.group(2): return start, size - 1, True, True
    end = min(int(m.group(2)), size - 1)
    return start, end, True, False

async def yt_send_text(w, code, text, ctype):
    body = text.encode("utf-8")
    txt = {200: "OK", 404: "Not Found", 502: "Bad Gateway"}.get(code, "OK")
    w.write(("HTTP/1.1 %d %s\r\nContent-Type: %s\r\nAccess-Control-Allow-Origin: *\r\nCache-Control: no-store\r\nContent-Length: %d\r\nConnection: close\r\n\r\n" % (code, txt, ctype, len(body))).encode() + body)

async def serve_yt(meth, path, target, headers, r, w):
    if meth == "OPTIONS":
        w.write(("HTTP/1.1 204 No Content\r\n%sContent-Length: 0\r\nConnection: close\r\n\r\n" % CORS).encode()); return
    if path == "/yt/status":
        return reply(w, 200, {"ok": True, **yt_status()})
    if path == "/yt/account":
        if meth not in ("POST", "PUT"):
            return reply(w, 200, {"ok": True, **yt_status()})
        n = min(int(headers.get("content-length", "0") or 0), 65536)
        raw = (await asyncio.wait_for(r.readexactly(n), 8)).decode("utf-8", "replace") if n > 0 else "{}"
        try: d = json.loads(raw)
        except Exception: return reply(w, 400, {"ok": False, "error": "bad json"})
        if isinstance(d, dict):
            if "account" in d: YT["account"] = str(d["account"] or "").strip()[:120]
            if "enabled" in d: YT["enabled"] = bool(d["enabled"])
            if "cookies" in d: YT["cookies"] = yt_parse_netscape_cookies(str(d["cookies"] or ""))
            if "oauth_token" in d: YT["oauth_token"] = str(d["oauth_token"] or "").strip()
            YT["method"] = "oauth" if YT["oauth_token"] else ("cookies" if YT["cookies"] else "none")
            yt_auth_save()
            YT_CACHE.clear()
        return reply(w, 200, {"ok": True, **yt_status()})
    q = urllib.parse.parse_qs(urllib.parse.urlsplit(target).query)
    vid = (q.get("v") or [""])[0].strip()
    use_acct = (q.get("acct") or ["1"])[0] != "0"
    loop = asyncio.get_running_loop()
    if path == "/yt/info":
        t0 = now()
        res = await loop.run_in_executor(None, yt_resolve_sync, vid, use_acct)
        pub = yt_public_info(res)
        if res.get("ok"):
            log("yt/info %s -> ok mode=%s client=%s quality=%s fallback=%s (%.2fs)" % (vid, res.get("mode"), res.get("client"), res.get("quality"), res.get("_pmode") or "-", now() - t0))
        else:
            log("yt/info %s -> failed: %s (%.2fs)" % (vid, res.get("error"), now() - t0))
        return reply(w, 200 if res.get("ok") else 502, pub)
    if path == "/yt/hls":
        res = await loop.run_in_executor(None, yt_resolve_sync, vid, use_acct)
        if not res.get("ok"):
            log("yt/hls %s -> resolve failed: %s" % (vid, res.get("error")))
            return reply(w, 502, {"ok": False, "error": res.get("error") or "resolve failed"})
        if not res.get("_hls"):
            log("yt/hls %s -> no HLS manifest (mode=%s)" % (vid, res.get("mode")))
            return reply(w, 404, {"ok": False, "error": "no HLS manifest for this video"})
        try:
            cm = YT_MASTERS.get(vid)
            if cm and cm["exp"] > now() and cm["src"] == res["_hls"]:
                text, nv = cm["text"], cm["n"]
            else:
                ua = res.get("ua") or YT_VISIONOS_UA
                raw = await loop.run_in_executor(None, yt_fetch_text, res["_hls"], ua)
                text, nv = yt_rewrite_master(raw, res["_hls"], ua)
                YT_MASTERS[vid] = {"text": text, "exp": now() + 600, "src": res["_hls"], "n": nv}
                if len(YT_MASTERS) > 40: YT_MASTERS.pop(next(iter(YT_MASTERS)), None)
            log("yt/hls %s -> master playlist, %d variant(s), client=%s" % (vid, nv, res.get("client")))
            if meth == "HEAD":
                body = text.encode()
                w.write(("HTTP/1.1 200 OK\r\nContent-Type: application/vnd.apple.mpegurl\r\nAccess-Control-Allow-Origin: *\r\nContent-Length: %d\r\nConnection: close\r\n\r\n" % len(body)).encode()); return
            return await yt_send_text(w, 200, text, "application/vnd.apple.mpegurl")
        except urllib.error.HTTPError as e:
            log("yt/hls %s -> upstream HTTP %d, dropping cached resolve" % (vid, e.code))
            YT_CACHE.clear(); YT_MASTERS.pop(vid, None)
            return reply(w, 502, {"ok": False, "error": "HLS manifest HTTP %d" % e.code})
        except Exception as e:
            log("yt/hls %s -> error: %s" % (vid, err(e)))
            return reply(w, 502, {"ok": False, "error": "HLS manifest error"})
    if path == "/yt/hls_m3u8":
        tok = (q.get("u") or [""])[0]
        ent = yt_token_get(tok)
        if not ent:
            log("yt/hls_m3u8 -> unknown or expired token")
            return reply(w, 404, {"ok": False, "error": "unknown or expired playlist token"})
        try:
            raw = await loop.run_in_executor(None, yt_fetch_text, ent["url"], ent["ua"])
            if raw.lstrip().startswith("#EXTM3U") and "#EXT-X-STREAM-INF" in raw:
                text, _ = yt_rewrite_master(raw, ent["url"], ent["ua"])
            else:
                text = yt_rewrite_media(raw, ent["url"], ent["ua"])
            if meth == "HEAD":
                w.write(("HTTP/1.1 200 OK\r\nContent-Type: application/vnd.apple.mpegurl\r\nAccess-Control-Allow-Origin: *\r\nContent-Length: %d\r\nConnection: close\r\n\r\n" % len(text.encode())).encode()); return
            return await yt_send_text(w, 200, text, "application/vnd.apple.mpegurl")
        except Exception as e:
            log("yt/hls_m3u8 -> error: %s" % err(e))
            return reply(w, 502, {"ok": False, "error": "playlist error"})
    if path == "/yt/hls_seg":
        tok = (q.get("u") or [""])[0]
        ent = yt_token_get(tok)
        if not ent:
            log("yt/hls_seg -> unknown or expired token")
            return reply(w, 404, {"ok": False, "error": "unknown or expired segment token"})
        rng = headers.get("range")
        def _get():
            req = urllib.request.Request(ent["url"], headers={"User-Agent": ent["ua"] or YT_VISIONOS_UA})
            return urllib.request.urlopen(req, timeout=20)
        try:
            resp = await loop.run_in_executor(None, _get)
            data = await loop.run_in_executor(None, resp.read)
            ctype = resp.headers.get("Content-Type") or "video/mp4"
            resp.close()
        except urllib.error.HTTPError as e:
            log("yt/hls_seg -> upstream HTTP %d" % e.code)
            w.write(("HTTP/1.1 %d %s\r\nAccess-Control-Allow-Origin: *\r\nContent-Length: 0\r\nConnection: close\r\n\r\n" % (e.code, e.reason)).encode()); return
        except Exception as e:
            log("yt/hls_seg -> error: %s" % err(e))
            w.write(b"HTTP/1.1 502 Bad Gateway\r\nAccess-Control-Allow-Origin: *\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"); return
        total = len(data)
        start, end, partial = 0, total - 1, False
        if rng:
            m = re.match(r"^\s*bytes\s*=\s*(\d*)\s*-\s*(\d*)\s*$", rng)
            if m and (m.group(1) or m.group(2)):
                if not m.group(1):
                    start = max(0, total - int(m.group(2))); end = total - 1
                else:
                    start = int(m.group(1)); end = min(int(m.group(2)), total - 1) if m.group(2) else total - 1
                if start >= total or start > end:
                    w.write(("HTTP/1.1 416 Range Not Satisfiable\r\nContent-Range: bytes */%d\r\nAccess-Control-Allow-Origin: *\r\nContent-Length: 0\r\nConnection: close\r\n\r\n" % total).encode()); return
                partial = True
        body = data[start:end + 1]
        h = ["HTTP/1.1 %s" % ("206 Partial Content" if partial else "200 OK"), "Content-Type: %s" % ctype, "Accept-Ranges: bytes",
             "Access-Control-Allow-Origin: *", "Content-Length: %d" % len(body), "Connection: close"]
        if partial: h.append("Content-Range: bytes %d-%d/%d" % (start, end, total))
        w.write(("\r\n".join(h) + "\r\n\r\n").encode("latin-1"))
        if meth != "HEAD":
            try:
                w.write(body); await w.drain()
            except (ConnectionError, OSError): pass
        return
    if path == "/yt/stream":
        kind = (q.get("kind") or ["muxed"])[0]
        res = await loop.run_in_executor(None, yt_resolve_sync, vid, use_acct)
        if not res.get("ok"):
            log("yt/stream %s -> resolve failed: %s" % (vid, res.get("error")))
            return reply(w, 502, {"ok": False, "error": res.get("error") or "resolve failed"})
        if kind == "audio":
            url, known, ctype0 = res["_audio"], res.get("_alen") or 0, res["atype"] or "audio/mp4"
        elif kind == "hls":
            url, known, ctype0 = res.get("_hls") or "", 0, "application/vnd.apple.mpegurl"
        else:
            url, known, ctype0 = res["_video"], res.get("_vlen") or 0, res["vtype"] or "video/mp4"
        if not url:
            return reply(w, 404, {"ok": False, "error": "stream kind unavailable"})
        ua = res.get("ua") or YT_VISIONOS_UA
        if kind == "hls":   # playlists are small and not range-restricted
            try:
                raw = await loop.run_in_executor(None, yt_fetch_text, url, ua)
                return await yt_send_text(w, 200, raw, ctype0)
            except Exception as e:
                log("yt/stream %s hls -> error %s" % (vid, err(e)))
                return reply(w, 502, {"ok": False, "error": "hls error"})
        size = known
        if not size:
            try: size = await loop.run_in_executor(None, yt_probe_len, url, ua)
            except Exception as e:
                log("yt/stream %s %s -> size probe failed: %s" % (vid, kind, err(e)))
                YT_CACHE.clear()
                w.write(b"HTTP/1.1 502 Bad Gateway\r\nAccess-Control-Allow-Origin: *\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"); return
        start, end, partial, _open = yt_parse_range(headers.get("range"), size)
        if size <= 0 or start >= size or start > end:
            w.write(("HTTP/1.1 416 Range Not Satisfiable\r\nContent-Range: bytes */%d\r\nAccept-Ranges: bytes\r\nAccess-Control-Allow-Origin: *\r\nContent-Length: 0\r\nConnection: close\r\n\r\n" % size).encode()); return
        h = ["HTTP/1.1 %s" % ("206 Partial Content" if partial else "200 OK"), "Content-Type: %s" % ctype0, "Accept-Ranges: bytes",
             "Access-Control-Allow-Origin: *", "Content-Length: %d" % (end - start + 1), "Connection: close"]
        if partial: h.append("Content-Range: bytes %d-%d/%d" % (start, end, size))
        w.write(("\r\n".join(h) + "\r\n\r\n").encode("latin-1"))
        await w.drain()
        if meth == "HEAD": return
        pos = start
        sent = 0
        try:
            while pos <= end:
                ce_ = min(end, pos + YT_CHUNK - 1)
                def _chunk(a=pos, b=ce_):
                    req = urllib.request.Request(url, headers={"User-Agent": ua, "Range": "bytes=%d-%d" % (a, b)})
                    with urllib.request.urlopen(req, timeout=20) as resp:
                        return resp.read()
                try:
                    data = await loop.run_in_executor(None, _chunk)
                except urllib.error.HTTPError as e:
                    if e.code in (403, 410):
                        # expired URL: re-resolve once and continue from the same offset
                        YT_CACHE.clear()
                        res2 = await loop.run_in_executor(None, yt_resolve_sync, vid, use_acct)
                        url2 = (res2.get("_audio") if kind == "audio" else res2.get("_video")) if res2.get("ok") else ""
                        if not url2: raise
                        url = url2; ua = res2.get("ua") or ua
                        data = await loop.run_in_executor(None, _chunk)
                    else:
                        raise
                if not data: break
                w.write(data); await w.drain()
                pos += len(data); sent += len(data)
        except (ConnectionError, asyncio.CancelledError, OSError):
            pass
        except Exception as e:
            log("yt/stream %s %s -> error after %d bytes: %s" % (vid, kind, sent, err(e)))
        return
    return reply(w, 404, {"ok": False, "error": "not found"})

yt_auth_load()

# ---------------------------------------------------------------- HTTP front
async def handle(r, w):
    tune(w)
    w._nf_reuse = False
    w._nf_conn = 0
    try:
        while True:
            w._nf_reuse = False
            w._nf_conn += 1
            keep = await _handle_one(r, w)
            if not keep or w.is_closing():
                break
    except Exception as e:
        if CFG["log"] == "debug": log("handler error:", e)
    finally:
        try: w.close()
        except Exception: pass

async def _handle_one(r, w):
    """One HTTP request. Returns True when the VOD response finished and the client may reuse this TCP connection."""
    try:
        idle = 20 if getattr(w, "_nf_conn", 1) > 1 else 15
        line = await asyncio.wait_for(r.readline(), idle)
        if not line:
            return False
        parts = line.decode("latin-1").split()
        if len(parts) < 2: return False
        meth, target = parts[0], parts[1]
        ver = parts[2] if len(parts) > 2 else "HTTP/1.0"
        headers = {}
        while True:
            l = await asyncio.wait_for(r.readline(), 15)
            if not l or l in (b"\r\n", b"\n"): break
            k, _, v = l.decode("latin-1").partition(":"); headers[k.strip().lower()] = v.strip()
        path = urllib.parse.urlsplit(target).path
        conn_h = headers.get("connection", "").lower()
        # 4.27.1: reuse the TCP connection unless the client asked to close.
        # HTTP/1.1 defaults to keep-alive; HTTP/1.0 only if it asked for keep-alive.
        if "close" in conn_h:
            w._nf_want_ka = False
        elif ver.upper().startswith("HTTP/1.1"):
            w._nf_want_ka = True
        else:
            w._nf_want_ka = False  # 4.28.0: RFC 1945 HTTP/1.0 without Connection: keep-alive expects FIN at EOF (Tizen 2.4 AVPlay hangs 5s waiting for FIN if kept open!)
        w._nf_ver = ver
        if path == "/health":
            body = b"ok"; w.write(b"HTTP/1.1 200 OK\r\nContent-Type: text/plain\r\nAccess-Control-Allow-Origin: *\r\nContent-Length: 2\r\nConnection: close\r\n\r\n" + body); return
        if path == "/status":
            body = json.dumps(status(), indent=1).encode()
            w.write(b"HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nAccess-Control-Allow-Origin: *\r\nContent-Length: %d\r\nConnection: close\r\n\r\n" % len(body) + body); return
        if path == "/t24cmd":
            qp = urllib.parse.parse_qs(urllib.parse.urlsplit(target).query)
            if "set" in qp:
                T24CMD["seq"] = int(T24CMD.get("seq") or 0) + 1
                T24CMD["cmd"] = (qp.get("set") or [""])[0][:240]
                pdiag("t24cmd set", str(T24CMD["seq"]), T24CMD["cmd"][:120])
            return reply(w, 200, {"ok": True, "seq": T24CMD.get("seq") or 0, "cmd": T24CMD.get("cmd") or ""})
        if path == "/diag":
            if meth == "OPTIONS": w.write(("HTTP/1.1 204 No Content\r\n%sContent-Length: 0\r\nConnection: close\r\n\r\n" % CORS).encode()); return
            if meth in ("POST", "PUT"):
                n = min(int(headers.get("content-length", "0") or 0), 4096)
                body = (await asyncio.wait_for(r.readexactly(n), 5)).decode("utf-8", "replace") if n > 0 else ""
                DIAG.append("%s %s" % (time.strftime("%H:%M:%S"), body.replace("\n", " ")[:300])); del DIAG[:-300]
                if "stall" in body or "error" in body: log("tv-diag:", body[:200])
                return reply(w, 200, {"ok": True})
            return reply(w, 200, {"ok": True, "events": DIAG[-300:]})
        if path == "/slot/sim":   # 4.27.0: safe test hook to simulate primary holding the slot without opening a real upstream (auto-expires <= 60s)
            if meth == "OPTIONS": w.write(("HTTP/1.1 204 No Content\r\n%sContent-Length: 0\r\nConnection: close\r\n\r\n" % CORS).encode()); return
            qp = urllib.parse.parse_qs(urllib.parse.urlsplit(target).query)
            busy = (qp.get("busy") or ["0"])[0] in ("1", "true", "on")
            ttl = max(1.0, min(60.0, float((qp.get("ttl") or ["30"])[0]))) if busy else 0.0
            SLOT["sim_busy_until"] = (now() + ttl) if busy else 0.0
            preempted = False
            if busy and (qp.get("preempt") or ["1"])[0] != "0":
                async with GATE:
                    if STATE["live"] and not getattr(STATE["live"], "owner_primary", True):
                        L = STATE["live"]; slot_mark_deny(L.owner, L.key); slot_mark_handoff(L.owner, "unavailable", L.key, SLOT_MSG)
                        L.close(); STATE["live"] = None; preempted = True
                    if STATE["vod_sec"] and not STATE["vod_sec"].closed and STATE["vod_sec"].source != "real-debrid":
                        VS = STATE["vod_sec"]; VS.preempt_upstream(); preempted = True
                        asyncio.ensure_future(VS.handoff_to_rd())
            return reply(w, 200, {"ok": True, "sim_busy": busy, "ttl": ttl, "preempted": preempted, "slot_busy": primary_slot_busy()})
        if path == "/slot":   # 4.27.0: multi-TV slot arbitration status & handoff poll/ack
            if meth == "OPTIONS": w.write(("HTTP/1.1 204 No Content\r\n%sContent-Length: 0\r\nConnection: close\r\n\r\n" % CORS).encode()); return
            q_s = urllib.parse.urlsplit(target).query; cli = client_info(w, headers, q_s); qp = urllib.parse.parse_qs(q_s)
            if "ack" in qp:
                try:
                    aseq = int(qp["ack"][0])
                    ho0 = SLOT["handoffs"].get(cli["id"])
                    if ho0 and ho0.get("seq", 0) <= aseq: SLOT["handoffs"].pop(cli["id"], None)
                except ValueError: pass
            ho = SLOT["handoffs"].get(cli["id"])
            if ho and now() - ho.get("at", 0) > 60: ho = None
            dn = SLOT["denies"].get(cli["id"])
            if dn and now() - dn.get("at", 0) > 30: dn = None
            return reply(w, 200, {"ok": True, "device": cli["id"], "primary": cli["primary"], "slot_busy": primary_slot_busy(), "slot_owner": slot_owner_name(), "handoff": ho, "denied": dn})
        if path == "/live/ts":   # 4.26.0 live time-shift control: cmd=pause|resume|live|status|config
            return reply(w, 200, live_ts_cmd(urllib.parse.parse_qs(urllib.parse.urlsplit(target).query)))
        if path == "/vod/hold":   # 4.20.0: the TV app waits for a cushion (outage / reserve build): keep the title open and filling for up to 120 s per call
            q = urllib.parse.parse_qs(urllib.parse.urlsplit(target).query); V = STATE["vod"]
            try: secs = max(1.0, min(120.0, float((q.get("s") or ["60"])[0])))
            except ValueError: secs = 60.0
            if V and not V.closed:
                V.hold_until = now() + secs; V.idle_since = now()
                if not V.feeding() and not V.err and V.size and V.we < V.size: V.resume_up()
            sv = status().get("vod")
            return reply(w, 200, {"ok": True, "held": bool(V and not V.closed), "vod": sv})
        if path.startswith("/subs/"):
            if meth == "OPTIONS": w.write(("HTTP/1.1 204 No Content\r\n%sContent-Length: 0\r\nConnection: close\r\n\r\n" % CORS).encode()); return
            await serve_subs(path, target, w); return
        if path.startswith("/chk/"):
            await serve_chk(meth, path, headers, r, w); return
        if path == "/dl" or path.startswith("/dl/"):
            await serve_dl(meth, path, headers, r, w); return
        if path.startswith("/backup/") or path == "/backup":
            await serve_backup(meth, target, headers, r, w); return
        if path.startswith("/yt/"):
            await serve_yt(meth, path, target, headers, r, w); return
        if meth == "OPTIONS":
            w.write(("HTTP/1.1 204 No Content\r\n%sContent-Length: 0\r\nConnection: close\r\n\r\n" % CORS).encode()); return
        if meth not in ("GET", "HEAD") or not CFG["upstream"] or not re.match(r"^/(live|movie|series)/[^/]+/[^/]+/[\w.-]+$", path):
            w.write(b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"); return
        ACT["t"] = now()   # 4.19.4: any TV stream request stops the channel checker at once
        q_str = urllib.parse.urlsplit(target).query
        cli = client_info(w, headers, q_str)
        if path.startswith("/live/"): await serve_live(path, w, q_str, cli=cli)
        else: await serve_vod(path, headers, w, r, cli=cli, query=q_str)
        return bool(getattr(w, "_nf_reuse", False))
    except (asyncio.TimeoutError, asyncio.IncompleteReadError, ConnectionError, OSError):
        return False
    except Exception as e:
        log("handler error:", type(e).__name__, e)
        return False

def vod_state(V, ahead):
    """4.20.0: what the proxy is doing for the TV, in one word, plus the numbers the app's loaders show"""
    br = V.br; cap = V.ahead_cap(); t = now()
    if V.err and V.err.startswith("provider has no stream"): st = "missing"
    elif V.size and V.we >= V.size: st = "full"
    elif ahead >= cap - 2 * MB: st = "full"
    elif V.fails >= 2 and t - V.last_data > 4: st = "outage"
    elif br > 20000 and V.intake_rate > 0 and V.intake_rate < 1.3 * br and t - V.last_start > 20: st = "paced"
    else: st = "filling"
    ahead_s = round(ahead / br, 1) if br > 20000 else None
    ratio = round(V.intake_rate / br, 2) if br > 20000 else None
    eta = None
    if br > 20000 and ahead_s is not None and ahead_s < CFG["target_s"]:
        gain = V.intake_rate - br
        if gain > 1000: eta = round((CFG["target_s"] * br - ahead) / gain)
        if V.size and V.we >= V.size: eta = 0
    elif ahead_s is not None: eta = 0
    stored = V.sp.stored() if V.sp_on() else max(0, V.we - V.ws)
    return {"state": st, "ahead_s": ahead_s, "stored_mb": round(stored / MB, 1), "ratio": ratio, "bitrate_mbps": round(br * 8 / 1e6, 2) if br else None,
            "target_s": CFG["target_s"], "eta_s": eta, "spool": V.sp_on(), "outage_s": round(t - V.fail_t0) if st == "outage" else 0, "missing": st == "missing"}
def live_ts_cmd(q):
    cmd = (q.get("cmd") or ["status"])[0]
    if "on" in q: LTS["on"] = q["on"][0] not in ("0", "false", "off")
    for k, key, lo, hi in (("cap_min", "min", 1, 240), ("cap_mb", "mb", 64, 65536), ("start_s", "start_s", 0, 60)):
        if k in q:
            try: LTS[key] = max(lo, min(hi, float(q[k][0])))
            except ValueError: pass
    L = STATE["live"]
    if L and not L.closed:
        if cmd == "pause":
            L.paused = True
            if L.cpos: L.pause_pos = min(L.cpos.values())
            elif L.last_pos is not None: L.pause_pos = L.last_pos
            L.pause_hold_until = now() + LTS["min"] * 60
            log("live time-shift: paused, buffering ahead")
        elif cmd == "resume":
            L.paused = False; L.hold_until = 0.0
            log("live time-shift: resumed")
        elif cmd == "live":
            L.paused = False; L.pause_pos = None; L.jump_live = True; L.hold_until = 0.0
            log("live time-shift: jump to live requested")
    st = L.ts_status() if L and not L.closed and hasattr(L, "ts_status") else {"on": bool(LTS["on"]), "paused": False, "ahead_s": 0.0, "ahead_mb": 0.0}
    st["ok"] = True; st["cmd"] = cmd; st["live"] = bool(L and not L.closed)
    return st

def status():
    L, V = STATE["live"], STATE["vod"]
    s = dict(STATS); s["uptime_s"] = int(time.time() - s.pop("started")); s["upstream_set"] = bool(CFG["upstream"])
    s["config"] = {k: CFG[k] for k in ("lead", "ring_mb", "vod_ahead_mb", "gap", "idle", "prefer", "hls_variant")}
    if now() - BKC["t"] > 120 or not BKC["v"]:
        lm = (bk_read() or {}).get("meta") or {}
        BKC["v"] = {"version": "4.12", "copies": len(bk_files()), "latest_ts": lm.get("ts"), "latest_profiles": lm.get("profiles"), "latest_default": lm.get("default")}; BKC["t"] = now()
    s["backup"] = BKC["v"]
    s["version"] = VERSION; s["rss_mb"] = rss_mb()
    s["jake_wifi"] = dict(JAKE_WIFI)
    s["jake_rdonly"] = {"blocked": bool(JAKE_RDONLY.get("blocked")), "path": JAKE_RDONLY.get("path", "")}
    VS = STATE["vod_sec"]
    s["arbitration"] = {"primary_clients": list(CFG["primary_clients"]), "slot_busy": primary_slot_busy(), "slot_owner": slot_owner_name(), "handoffs": SLOT["handoff_count"], "denies": SLOT["deny_count"],
                        "secondary_vod": ({"stream": redact(VS.path), "owner": VS.owner, "source": VS.source, "clients": VS.clients} if (VS and not VS.closed) else None)}
    try: s["chk"] = chk_summary()
    except Exception: pass
    try: s["subs"] = {"enabled": bool(subs_key()), "downloads": SUBS["downloads"], "remaining": SUBS["remaining"]}
    except Exception: pass
    if L: s["live"] = {"stream": redact(L.key), "mode": L.mode, "clients": L.clients, "cushion_s": round(L.behind(), 1), "ring_s": round(L.ring.secs(), 1), "kbps": int(L.ring.rate * 8 / 1000), "drops": L.drops, "reconnects": L.reconnects, "since_data_s": round(now() - L.ring.last_data, 1), "send_mbps": round(L.send_rate * 8 / 1e6, 2)}
    if L and hasattr(L, "ts_status"): s["live"]["ts"] = L.ts_status()
    elif not L: pass
    s["live_ts"] = {"on": bool(LTS["on"]), "cap_min": LTS["min"], "cap_mb": LTS["mb"], "start_s": LTS["start_s"], "disk_ok": LTS["ok"]}
    t = now(); win = [x for x in LAG["win"] if t - x[0] < 60]; s["loop_lag"] = {"max60_ms": int(max([x[1] for x in win] or [0]) * 1000), "over250ms_60s": sum(1 for x in win if x[1] > 0.25)}
    if V:
        ahead = max(0, V.we - V.want); cons = V.send_rate if V.send_rate > 50000 else 0
        s["vod"] = {"file": redact(V.path), "clients": V.clients, "ahead_mb": round(ahead / 1048576, 1), "size_mb": round((V.size or 0) / 1048576, 1),
                    "send_mbps": round(V.send_rate * 8 / 1e6, 2), "intake_mbps": round(V.intake_rate * 8 / 1e6, 2), "cushion_s": round(ahead / V.cons_rate, 1) if V.cons_rate > 20000 else None,
                    "play_mbps": round(V.cons_rate * 8 / 1e6, 2), "reconnects": V.reconnects, "restarts": V.restarts, "window_mb": round((V.we - V.ws) / 1048576, 1),
                    "detours": V.detours, "probe_hits": V.pin_hits, "pins_mb": round(sum(len(d) for _, d in V.pins) / 1048576, 1), "host": V.host % (1 + len(CFG["alts"])),
                    "source": V.source, "pinned": bool(V.sp and getattr(V.sp, "pinned", False)), "caching_on_pause": V.caching_on_pause()}
        s["vod"].update(vod_state(V, ahead))
    s["spool"] = {"on": SPOOL["on"], "ok": SPOOL["ok"], "used_mb": SPOOL["used_mb"], "cap_mb": SPOOL["cap_mb"], "per_title_mb": SPOOL["mb"], "titles": SPOOL["titles"], "errors": SPOOL["errors"], "err": SPOOL["err"][:120], "evicted": SPOOL["evicted"]}
    s["dl"] = dl_summary()
    s["dl"]["auth_saved"] = bool(dl_acct())
    s["debrid"] = rd_status()
    s["youtube"] = yt_status()
    s["prefetch"] = prefetch_status()
    s["hosts"] = {"active": host_active_name(), "total": len(host_list()), "bad": sum(1 for t in HOST_STATE["bad_until"].values() if t > now())}
    s["missing"] = [k for k, v in MISSING.items() if time.time() - v < 3600][-10:]
    s["config"]["effective"] = {"ring_mb": CFG["ring_mb"], "vod_ahead_mb": CFG["vod_ahead_mb"], "vod_back_mb": CFG["vod_back_mb"], "mem_cap_mb": CFG["mem_cap_mb"], "seek_debounce": CFG["seek_debounce"], "alt_hosts": len(CFG["alts"]), "live_min_mb": round(CFG["live_min"] / 1048576, 1), "outage_s": CFG["outage_s"], "target_s": CFG["target_s"], "spool_mb": SPOOL["mb"], "spool_cap_mb": SPOOL["cap_mb"], "cache_on_pause": CFG["cache_on_pause"]}
    return s

async def lagmon():
    while True:
        t0 = now(); await asyncio.sleep(0.1); lag = now() - t0 - 0.1
        LAG["win"].append((now(), lag)); del LAG["win"][:-1200]

TRIM = {"due": 0.0}
RATE_WIN = float(env("NF_RATE_WIN", "30"))   # seconds over which the TV's playback speed is measured
async def reaper():
    last = {}   # id(obj) -> (t, sent, got)
    cons = {}   # id(vod) -> (t, pos_want) for the TV's average read speed over ~30 s
    while True:
        await asyncio.sleep(1)
        t = now()
        for X in (STATE["live"], STATE["vod"]):
            if not X: continue
            k = id(X); pt, ps, pg = last.get(k, (t, X.sent, getattr(X, "got", 0)))
            dt = max(0.001, t - pt)
            X.send_rate = X.send_rate * 0.7 + ((X.sent - ps) / dt) * 0.3
            if X is STATE["vod"]:
                X.intake_rate = X.intake_rate * 0.7 + ((X.got - pg) / dt) * 0.3
                w0 = cons.get(k)
                if w0 is None or t - w0[0] >= RATE_WIN:
                    if w0 is not None:
                        X.cons_rate = max(0.0, (X.want - w0[1]) / (t - w0[0]))
                        if X.cons_rate > 20000: X.br = X.cons_rate if not X.br else X.br * 0.5 + X.cons_rate * 0.5   # 4.20.0: playback speed (kept while paused)
                    cons[k] = (t, X.want)
            last[k] = (t, X.sent, getattr(X, "got", 0))
        if PINCACHE and any(t - v[0] > PINCACHE_TTL for v in PINCACHE.values()): PINCACHE.clear()   # 4.19.2
        if BLKS["t"] == 0: BLKS["t"] = t
        if t - BLKS["t"] >= 60:
            if BLKS["n"]: log("vod TV read pauses in the last %ds: %d, %.0f s in total, longest %.1f s (normal: AVPlay reads in bursts and stops while its buffer is full or paused)" % (t - BLKS["t"], BLKS["n"], BLKS["s"], BLKS["max"]))
            BLKS.update(n=0, s=0.0, max=0.0, t=t)
            if SPOOL["on"]:
                try: spool_evict(STATE["vod"].sp.key if STATE["vod"] and STATE["vod"].sp else "")
                except Exception: pass
        if TRIM["due"] and t >= TRIM["due"] and not STATE["live"] and not STATE["vod"]:
            TRIM["due"] = 0.0; await asyncio.sleep(0); r0 = rss_mb()
            FREE.clear(); import gc; gc.collect()
            if trim_ram(): STATS["ram_trims"] += 1
            nb = sum(1 for o in gc.get_objects() if type(o) is Blocks)
            log("idle: RAM %s -> %s MB (block stores alive: %d)" % (r0, rss_mb(), nb))
        if len(last) > 8: last = {k: v for k, v in last.items() if k in (id(STATE["live"]), id(STATE["vod"]))}
        for k in ("live", "vod", "vod_sec"):
            X = STATE[k]
            if k in ("vod", "vod_sec") and X and X.caching_on_pause(): continue   # 4.23.0: always-cache-on-pause keeps banking VOD spool to NAS disk
            if X and X.clients <= 0 and now() - X.idle_since > (CFG["vod_idle"] if k in ("vod", "vod_sec") else CFG["idle"]) and now() > getattr(X, "hold_until", 0) and not (k == "live" and getattr(X, "paused", False) and now() < getattr(X, "pause_hold_until", 0)):   # 4.20.0: /vod/hold keeps a title filling while the TV waits
                async with GATE:
                    if STATE[k] is X and X.clients <= 0:
                        X.close(); STATE[k] = None; pdiag(k, "idle %ds, upstream closed" % (CFG["vod_idle"] if k == "vod" else CFG["idle"]))
                        TRIM["due"] = t + 2; dl_wake()

async def main():
    global GATE
    if GATE is None: GATE = asyncio.Lock()
    if not CFG["upstream"]: log("WARNING: NF_UPSTREAM not set - stream requests will 404 (health/status still work)")
    lts_clean_dir()   # 4.26.0: drop live time-shift segments left by a previous run
    srv = await asyncio.start_server(handle, CFG["listen"], CFG["port"])
    log("nfproxy", VERSION, "listening on %s:%d  lead=%ss ring=%sMB vod_ahead=%sMB prefer=%s" % (CFG["listen"], CFG["port"], CFG["lead"], CFG["ring_mb"], CFG["vod_ahead_mb"], CFG["prefer"]))
    asyncio.ensure_future(reaper())
    asyncio.ensure_future(lagmon())
    dl_load(); asyncio.ensure_future(dl_loop())
    if CFG["overnight_prefetch"]: asyncio.ensure_future(prefetch_loop())
    if CFG["chk"]: chk_load(); asyncio.ensure_future(chk_loop())
    async with srv: await srv.serve_forever()

if __name__ == "__main__":
    try: asyncio.run(main())
    except KeyboardInterrupt: pass
