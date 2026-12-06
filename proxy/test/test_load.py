"""4.18 load/resilience test: mock provider that drops connections at random and throttles, 1-connection rule enforced,
simulated TV clients read at play rate. Checks byte-exact data across upstream drops, no client disconnects,
responsive /health under load, reconnect-from-cache, Range seeks, live relay continuity, loop lag.
usage: python3 test_load.py [seconds_per_phase]"""
import asyncio, json, os, random, socket, statistics, subprocess, sys, threading, time, urllib.request
D = os.path.dirname(os.path.abspath(__file__)); P = os.path.dirname(D)
SECS = float(sys.argv[1]) if len(sys.argv) > 1 else 30
PORT_UP, PORT_PX = 9941, 9942
PAT = bytes(((i * 7) ^ (i >> 8) ^ (i >> 16)) & 255 for i in range(1048573))
VSIZE = 400 * 1048576
def vbytes(off, n):
    out = bytearray(); L = len(PAT)
    while n > 0:
        k = off % L; c = PAT[k:k + min(n, L - k)]; out += c; off += len(c); n -= len(c)
    return bytes(out)
# ------------------------------------------------------------ mock provider (own process)
def provider():
    import re
    cur = {"n": 0, "max": 0, "opens": 0, "drops": 0}
    async def h(r, w):
        req = b""
        while b"\r\n\r\n" not in req:
            d = await r.read(4096)
            if not d: return
            req += d
        line = req.split(b"\r\n")[0].decode(); path = line.split()[1]
        if path == "/__stats":
            w.write(("HTTP/1.1 200 OK\r\nContent-Length: %d\r\n\r\n" % len(json.dumps(cur))).encode() + json.dumps(cur).encode()); await w.drain(); w.close(); return
        cur["n"] += 1; cur["opens"] += 1; cur["max"] = max(cur["max"], cur["n"])
        try:
            if "/movie/" in path:
                m = re.search(rb"Range: bytes=(\d+)-", req); off = int(m.group(1)) if m else 0
                w.write(("HTTP/1.1 206 Partial Content\r\nContent-Range: bytes %d-%d/%d\r\nContent-Length: %d\r\nConnection: close\r\n\r\n" % (off, VSIZE - 1, VSIZE, VSIZE - off)).encode())
                budget = random.randint(1, 8) * 1048576; sent = 0; rate = random.choice([2.5, 4, 6, 12]) * 1048576
                t0 = time.time()
                while off < VSIZE and sent < budget and not r.at_eof():
                    n = min(65536, VSIZE - off); w.write(vbytes(off, n)); off += n; sent += n; await w.drain()
                    ahead = sent / rate - (time.time() - t0)
                    while ahead > 0 and not r.at_eof(): await asyncio.sleep(min(ahead, 0.05)); ahead -= 0.05
                    if random.random() < 0.002:   # provider hiccup (sliced so a closed client is noticed at once)
                        hz = random.uniform(0.5, 2.5)
                        while hz > 0 and not r.at_eof(): await asyncio.sleep(0.02); hz -= 0.02
                if off < VSIZE: cur["drops"] += 1
            elif "/live/" in path:
                w.write(b"HTTP/1.1 200 OK\r\nContent-Type: video/mp2t\r\nConnection: close\r\n\r\n")
                t0 = time.time(); life = random.uniform(4, 12); cc = 0; n = 0
                while time.time() - t0 < life and not r.at_eof():
                    pkt = bytearray(188 * 7 * 6); 
                    for i in range(0, len(pkt), 188):
                        pkt[i] = 0x47; pkt[i + 1] = 0x01; pkt[i + 2] = 0x00; pkt[i + 3] = 0x10 | (cc & 15); cc += 1
                    w.write(bytes(pkt)); await w.drain(); n += len(pkt)
                    await asyncio.sleep(len(pkt) / (250000 * 1.5))      # 1.5x real time of a 2 Mbps stream
                cur["drops"] += 1
        except Exception: pass
        finally:
            cur["n"] -= 1
            try: w.close()
            except Exception: pass
    async def main():
        s = await asyncio.start_server(h, "127.0.0.1", PORT_UP)
        async with s: await s.serve_forever()
    asyncio.run(main())
def pstats(): return json.loads(urllib.request.urlopen("http://127.0.0.1:%d/__stats" % PORT_UP, timeout=3).read())
def pxget(p, t=5): return urllib.request.urlopen("http://127.0.0.1:%d%s" % (PORT_PX, p), timeout=t).read()
HL = []; HSTOP = False
def health_probe():
    while not HSTOP:
        t = time.perf_counter()
        try: pxget("/health", 10); HL.append((time.perf_counter() - t) * 1000)
        except Exception: HL.append(99999)
        time.sleep(0.05)
def req(path, rng=None):
    s = socket.create_connection(("127.0.0.1", PORT_PX)); s.settimeout(20)
    s.sendall(("GET %s HTTP/1.1\r\nHost: x\r\n%s\r\n" % (path, ("Range: bytes=%d-\r\n" % rng) if rng is not None else "")).encode())
    buf = b""
    while b"\r\n\r\n" not in buf: buf += s.recv(65536)
    head, _, rest = buf.partition(b"\r\n\r\n"); return s, head.decode(), rest
def read_vod(secs, off=0, rate=1.1 * 1048576, burst_s=3):
    """TV: unthrottled for burst_s, then play rate; verifies content. returns dict"""
    t0 = time.time(); s, head, rest = req("/movie/u/p/1.mkv", off if off else None)
    ttfb = time.time() - t0; pos = off; bad = 0; maxgap = 0; last = time.time(); first = None; data = rest
    gaps = []; tstart = None; played = 0; stalls = 0; buffered = 0
    def check(d):
        nonlocal pos, bad
        if d != vbytes(pos, len(d)): bad += 1
        pos += len(d)
    if data: check(data)
    t1 = time.time(); consumed_t = None
    while time.time() - t1 < secs:
        try: d = s.recv(1 << 20)
        except socket.timeout: d = None
        if d is None: stalls += 1; continue
        if not d: break
        now = time.time(); g = now - last; last = now
        if now - t1 > burst_s: gaps.append(g)
        check(d)
        if now - t1 > burst_s:   # play-rate consumption
            time.sleep(min(1.0, len(d) / rate))
    closed_early = time.time() - t1 < secs - 1
    s.close()
    return {"ttfb_s": round(ttfb, 3), "bytes_mb": round((pos - off) / 1048576, 1), "bad_chunks": bad, "closed_early": closed_early,
            "max_gap_s": round(max(gaps or [0]), 2), "recv_timeouts": stalls}
def read_live(secs, rate=250000):
    s, head, rest = req("/live/u/p/5.ts"); buf = rest; t1 = time.time(); last = time.time(); gap = 0; first = None; ttfb = None
    total = len(rest); cc_err = 0; lastcc = None; pend = bytearray(rest); t0 = t1; closed = False
    s.settimeout(10)
    while time.time() - t1 < secs:
        try: d = s.recv(65536)
        except socket.timeout: continue
        if not d: closed = True; break
        if ttfb is None: ttfb = time.time() - t0; last = time.time()   # 4.19.1: the gap clock starts at the first byte (the proxy now holds a live start cushion back to 4 s)
        now = time.time(); gap = max(gap, now - last) if now - t1 > 3 else gap; last = now; total += len(d); pend += d
        while len(pend) >= 188:
            if pend[0] != 0x47: i = pend.find(b"\x47"); pend = pend[i:] if i >= 0 else bytearray(); break
            lastcc = pend[3] & 15; pend = pend[188:]
        if now - t1 > 3: time.sleep(len(d) / rate / 2)   # consume faster than 1x so the test is bounded
    s.close()
    return {"ttfb_s": round(ttfb or -1, 3), "mb": round(total / 1048576, 1), "closed_early": closed, "max_gap_s": round(gap, 2)}
def main():
    global HSTOP
    pp = os.fork()
    if pp == 0: provider(); os._exit(0)
    time.sleep(0.5)
    env = dict(os.environ, NF_UPSTREAM="http://127.0.0.1:%d" % PORT_UP, NF_PORT=str(PORT_PX), NF_GAP="0.3", NF_IDLE="3", NF_VOD_IDLE="3")
    px = subprocess.Popen([sys.executable, P + "/nfproxy.py"], env=env, stdout=open(D + "/load_proxy.log", "w"), stderr=subprocess.STDOUT)
    time.sleep(1.2); res = {}; ok = True
    th = threading.Thread(target=health_probe); th.start()
    try:
        # 1) VOD from 0 with random provider drops
        res["vod_play"] = read_vod(SECS)
        st = json.loads(pxget("/status")); res["vod_status"] = st.get("vod")
        # 2) TV reconnects mid-title (cache) and seeks
        pos = int(res["vod_play"]["bytes_mb"] * 1048576)
        res["vod_reconnect_in_window"] = read_vod(4, off=max(0, pos - 4 * 1048576), burst_s=1)
        res["vod_seek_far"] = read_vod(6, off=250 * 1048576 + 12345, burst_s=1)
        res["vod_seek_back"] = read_vod(5, off=3 * 1048576 + 7, burst_s=1)
        # 3) retry storm: 40 connects to a fresh offset in 4 s, then one real read
        t0 = time.time(); storm = []
        for i in range(40):
            try:
                s, h, r = req("/movie/u/p/1.mkv", 100 * 1048576); s.close()
            except Exception: pass
            time.sleep(0.1)
        res["storm_provider"] = pstats()
        res["vod_after_storm"] = read_vod(5, off=100 * 1048576, burst_s=1)
        time.sleep(4)   # idle close
        # 4) live relay with provider drops every 4-12 s
        res["live"] = read_live(SECS)
        res["live_status"] = json.loads(pxget("/status")).get("live")
        time.sleep(4)
    finally:
        HSTOP = True; th.join()
        res["provider"] = pstats(); res["proxy_status_end"] = {k: json.loads(pxget("/status")).get(k) for k in ("upstream_opens", "upstream_drops", "vod_resumes", "vod_restarts", "loop_lag", "last_error")}
        px.terminate(); px.wait(); os.kill(pp, 9)
    hs = sorted(HL)
    res["health_ms"] = {"n": len(hs), "p50": round(hs[len(hs) // 2], 1), "p95": round(hs[int(len(hs) * .95)], 1), "p99": round(hs[int(len(hs) * .99)], 1), "max": round(hs[-1], 1), "fails": sum(1 for x in hs if x >= 99999)}
    print(json.dumps(res, indent=1))
    checks = [
        ("vod bytes exact across drops", res["vod_play"]["bad_chunks"] == 0 and not res["vod_play"]["closed_early"]),
        ("vod client never dropped; max gap < 3 s", res["vod_play"]["max_gap_s"] < 3),
        ("mid-title reconnect exact + fast", res["vod_reconnect_in_window"]["bad_chunks"] == 0 and res["vod_reconnect_in_window"]["ttfb_s"] < 1.0),
        ("far seek exact", res["vod_seek_far"]["bad_chunks"] == 0 and res["vod_seek_far"]["bytes_mb"] > 1),
        ("seek back exact", res["vod_seek_back"]["bad_chunks"] == 0 and res["vod_seek_back"]["bytes_mb"] > 1),
        ("after retry storm still exact", res["vod_after_storm"]["bad_chunks"] == 0 and res["vod_after_storm"]["bytes_mb"] > 1),
        ("provider never saw >1 concurrent connection", res["provider"]["max"] <= 1),
        ("live relay continuous (client not dropped, gap < 4 s)", not res["live"]["closed_early"] and res["live"]["max_gap_s"] < 4 and res["live"]["mb"] > 0.5),
        ("health p99 < 100 ms and max < 300 ms, 0 fails", res["health_ms"]["p99"] < 100 and res["health_ms"]["max"] < 300 and res["health_ms"]["fails"] == 0),
        ("loop lag max < 150 ms", (res["proxy_status_end"]["loop_lag"] or {}).get("max60_ms", 0) < 150),
    ]
    for n, c in checks: print(("PASS " if c else "FAIL ") + n); ok &= bool(c)
    sys.exit(0 if ok else 1)
main()
