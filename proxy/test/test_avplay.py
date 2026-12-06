"""4.19.1 AVPlay-pattern check: head/tail/head probes on open and on every seek, skip-back inside the window, probes while a
connection is playing, a held-open idle connection. Fake provider: 1.3 s to open, 1 connection max (counted), 40 MB/s burst for the first
150 MB then ~real time. usage: test_avplay.py <nfproxy.py> [label] [play offset MB, default 400]   (run it on the old and the new file to compare)"""
import asyncio, json, os, re, socket, subprocess, sys, threading, time, urllib.request
PX = sys.argv[1]; LABEL = sys.argv[2] if len(sys.argv) > 2 else PX
PU, PP = 9961, 9962; SIZE = 900 * 1048576; MB = 1048576; OPEN_LAT = 1.3
import random
_T = bytes(random.Random(7).randrange(256) for _ in range(4093))   # prime period: any slice can be rebuilt from its offset alone
_T2 = _T * 520
def byte_at(off, n):
    o = off % 4093; return (_T2[o:o + n] if o + n <= len(_T2) else (_T * (n // 4093 + 2))[o:o + n])
ST = {"cur": 0, "max": 0, "opens": 0}
async def h(r, w):
    req = b""
    while b"\r\n\r\n" not in req:
        d = await r.read(4096)
        if not d: return
        req += d
    path = req.split()[1].decode()
    if path == "/__st":
        b = json.dumps(ST).encode(); w.write(b"HTTP/1.1 200 OK\r\nContent-Length: %d\r\n\r\n" % len(b) + b); await w.drain(); w.close(); return
    if not path.startswith("/cdn"):
        w.write(("HTTP/1.1 302 Found\r\nLocation: http://127.0.0.1:%d/cdn%s\r\nContent-Length: 0\r\n\r\n" % (PU, path)).encode()); await w.drain(); w.close(); return
    ST["cur"] += 1; ST["opens"] += 1; ST["max"] = max(ST["max"], ST["cur"])
    try:
        await asyncio.sleep(OPEN_LAT)
        m = re.search(rb"Range: bytes=(\d+)-(\d*)", req); off = int(m.group(1)) if m else 0; end = int(m.group(2)) if m and m.group(2) else SIZE - 1
        w.write(("HTTP/1.1 206 Partial Content\r\nContent-Range: bytes %d-%d/%d\r\nContent-Length: %d\r\n\r\n" % (off, end, SIZE, end - off + 1)).encode())
        t0 = time.time(); sent = 0
        while off <= end and not r.at_eof():
            n = min(65536, end - off + 1); w.write(byte_at(off, n)); off += n; sent += n; await w.drain()
            rate = 40e6 if sent < 150e6 else 1.4e6
            ah = sent / rate - (time.time() - t0)
            if ah > 0: await asyncio.sleep(min(ah, 0.05))
    except Exception: pass
    finally: ST["cur"] -= 1
def prov():
    async def m():
        s = await asyncio.start_server(h, "127.0.0.1", PU); await s.serve_forever()
    asyncio.run(m())
threading.Thread(target=prov, daemon=True).start(); time.sleep(0.5)
env = dict(os.environ, NF_UPSTREAM="http://127.0.0.1:%d" % PU, NF_PORT=str(PP), NF_RING_MB="96", NF_VOD_IDLE="6")
p = subprocess.Popen([sys.executable, PX], env=env, stdout=open("/tmp/avtest_px.log", "w"), stderr=subprocess.STDOUT); time.sleep(1)
V = "/movie/u/p/1.mkv"
def pst(): return json.loads(urllib.request.urlopen("http://127.0.0.1:%d/__st" % PU).read())
def stat(): return json.loads(urllib.request.urlopen("http://127.0.0.1:%d/status" % PP).read())
class Conn:
    def __init__(s, off):
        s.off = off; s.t0 = time.time(); s.s = socket.create_connection(("127.0.0.1", PP)); s.s.settimeout(12)
        s.s.sendall(("GET %s HTTP/1.1\r\nHost: x\r\nRange: bytes=%d-\r\n\r\n" % (V, off)).encode())
        b = b""
        while b"\r\n\r\n" not in b: b += s.s.recv(65536)
        s.head, _, rest = b.partition(b"\r\n\r\n"); s.buf = rest; s.pos = off; s.bad = 0; s.ttfb = None
        if rest: s.ttfb = time.time() - s.t0; s.chk(rest)
    def chk(s, d):
        if d != byte_at(s.pos, len(d)): s.bad += 1
        s.pos += len(d)
    def read(s, n):
        got = 0
        while got < n:
            try: d = s.s.recv(min(1 << 20, n - got))
            except socket.timeout: s.timeouts = getattr(s, "timeouts", 0) + 1; break
            if not d: break
            if s.ttfb is None: s.ttfb = time.time() - s.t0
            s.chk(d); got += len(d)
        return got
    def close(s):
        try: s.s.close()
        except Exception: pass
out = {"label": LABEL}; bad = 0
import atexit; atexit.register(lambda: p.terminate())
def probe_set(tail_off, head_n=300 * 1024):
    """AVPlay open pattern: tail read, head read, head read again. returns seconds"""
    global bad
    t = time.time()
    c = Conn(tail_off); c.read(min(65536, SIZE - tail_off)); bad += c.bad; c.close()
    c = Conn(0); c.read(head_n); bad += c.bad; c.close()
    c = Conn(0); c.read(head_n); bad += c.bad; c.close()
    return time.time() - t
# 1. first open: probes then play position X
t0 = time.time(); out["open_probes_s"] = round(probe_set(SIZE - 65536), 2)
X = int(sys.argv[3] if len(sys.argv) > 3 else 400) * MB; c = Conn(X); c.read(4 * MB); out["open_first_data_at_X_s"] = round(time.time() - t0, 2); bad += c.bad
# 2. play 12 s at 1.4 MB/s in a thread-less loop, recording longest gap
gaps = []; last = time.time(); end = time.time() + 12; played = 0
while time.time() < end:
    n = c.read(1 * MB); played += n; now_ = time.time(); gaps.append(now_ - last); last = now_
    time.sleep(1 * MB / (1.4 * MB))
bad += c.bad; out["play_longest_read_s"] = round(max(gaps), 2); at = c.pos
# 3. skip back 14 MB (inside the window): AVPlay closes the old connection, probes, then asks for the new position
def skip(back_mb):
    global bad
    t = time.time(); c.close(); tgt = at - back_mb * MB
    probe_set(SIZE - 65536); c2 = Conn(tgt); c2.read(2 * MB); bad += c2.bad
    return round(time.time() - t, 2), c2
s1, c2 = skip(14); out["skip_back_1_s"] = s1
st = stat()["vod"]; out["after_skip1"] = {k: st.get(k) for k in ("restarts", "detours", "probe_hits", "window_mb", "pins_mb")}
at = c2.pos; c2.close()
c3 = Conn(at); c3.read(1 * MB)   # new "playing" connection
t = time.time(); pk = Conn(SIZE - 70000); pk.read(60000); out["tail_probe_while_playing_s"] = round(time.time() - t, 2); bad += pk.bad; pk.close()
g = []; last = time.time()
for i in range(8):
    c3.read(1 * MB); g.append(time.time() - last); last = time.time(); time.sleep(0.5)
out["play_gap_after_probe_s"] = round(max(g), 2); bad += c3.bad
# 4. an idle connection opened later inside the window (AVPlay readers that do not read): playing must continue
idle = Conn(c3.pos + 60 * MB); idle.read(64 * 1024)   # held open, not read any more
g = []; last = time.time()
for i in range(20):
    c3.read(1 * MB); g.append(time.time() - last); last = time.time(); time.sleep(0.4)
out["play_gap_with_idle_conn_s"] = round(max(g), 2); bad += c3.bad; idle.close()
# 4b. (4.19.2) a head reader that reads past the old 8 MB zone while c3 plays: the window must survive
r0 = stat().get("vod_restarts"); t = time.time(); hc = Conn(0); got = hc.read(12 * MB); out["head12_read_mb"] = round(got / MB, 1); out["head12_s"] = round(time.time() - t, 2); bad += hc.bad; hc.close()
out["head12_restarts"] = stat().get("vod_restarts") - r0
g = []; last = time.time()
for i in range(6):
    c3.read(1 * MB); g.append(time.time() - last); last = time.time(); time.sleep(0.4)
out["play_gap_after_head12_s"] = round(max(g), 2); bad += c3.bad
# 5. real far seek
t = time.time(); c3.close(); c4 = Conn(100 * MB); c4.read(2 * MB); out["far_seek_s"] = round(time.time() - t, 2); bad += c4.bad; c4.close()
# 6. (4.19.2) stop, wait for the vod to go idle (6 s here, 20 s live), then press play again at the same title
time.sleep(9); t = time.time(); pst0 = pst()["opens"]; out["reopen_probes_s"] = round(probe_set(SIZE - 65536), 2)
c5 = Conn(250 * MB); c5.read(2 * MB); out["reopen_first_data_s"] = round(time.time() - t, 2); bad += c5.bad; out["reopen_provider_opens"] = pst()["opens"] - pst0; c5.close()
out["byte_errors"] = bad; out["provider"] = pst(); time.sleep(1)
try:
    st = stat(); out["restarts"] = st.get("vod_restarts"); out["detours"] = st.get("vod_detours"); out["rss_mb"] = st.get("rss_mb")
except Exception as e: out["status_err"] = str(e)
print(json.dumps(out)); p.terminate()
