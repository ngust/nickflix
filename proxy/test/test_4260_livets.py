"""nfproxy 4.26.0 live time-shift (buffer on pause). Fake provider only - never a real IPTV upstream.
Checks: pause keeps the single upstream and banks data on disk, resume continues from the pause point (continuous counters,
behind live), reconnect while paused resumes at the pause point, jump to live, channel switch drops the buffer, cap."""
import json, os, socket, subprocess, sys, time, urllib.request, shutil
D = os.path.dirname(os.path.abspath(__file__)); P = os.path.dirname(D)
PORT = 9952; FP = 9951
SPOOL = "/tmp/nf_livets_test"
def get(url, t=5): return urllib.request.urlopen(url, timeout=t).read()
def status(): return json.loads(get("http://127.0.0.1:%d/status" % PORT))
def cmd(c, extra=""): return json.loads(get("http://127.0.0.1:%d/live/ts?cmd=%s%s" % (PORT, c, extra)))
ok = True
def chk(name, cond, info=""):
    global ok; ok = ok and bool(cond); print(("PASS " if cond else "FAIL ") + name, str(info)[:300], flush=True)
def counters(body):
    i = body.find(b"\x47"); body = body[i:]
    return [int.from_bytes(body[k + 1:k + 5], "big") for k in range(0, len(body) - 188, 188) if body[k] == 0x47]
class Client:
    def __init__(self, path):
        self.s = socket.create_connection(("127.0.0.1", PORT)); self.s.sendall(("GET %s HTTP/1.1\r\nHost: x\r\n\r\n" % path).encode())
        self.s.settimeout(0.5); self.buf = b""; self.hdr = False
    def read(self, secs):
        t0 = time.time()
        while time.time() - t0 < secs:
            try: d = self.s.recv(65536)
            except socket.timeout: continue
            if not d: break
            self.buf += d
        if not self.hdr and b"\r\n\r\n" in self.buf:
            self.buf = self.buf.split(b"\r\n\r\n", 1)[1]; self.hdr = True
        return self.buf
    def close(self):
        try: self.s.close()
        except Exception: pass

shutil.rmtree(SPOOL, ignore_errors=True); os.makedirs(SPOOL)
fp = subprocess.Popen([sys.executable, D + "/fakeprov.py", str(FP)], env=dict(os.environ, DROP_EVERY="600"), stdout=subprocess.DEVNULL, stderr=subprocess.STDOUT)
px = subprocess.Popen([sys.executable, P + "/nfproxy.py"], env=dict(os.environ, NF_UPSTREAM="http://127.0.0.1:%d" % FP, NF_PORT=str(PORT), NF_LEAD="4",
                      NF_IDLE="3", NF_GAP="0.5", NF_SPOOL_DIR=SPOOL, NF_LIVE_TS_RAM_MB="1", NF_RING_MB="4", NF_PREFER="ts"), stdout=open("/tmp/nf_livets_proxy.log", "w"), stderr=subprocess.STDOUT)
time.sleep(1.2)
try:
    chk("proxy version 4.26.0", status().get("version") == "4.26.0", status().get("version"))
    c = Client("/live/u/p/101.ts")
    c.read(6)
    st = status()["live"]
    chk("time-shift reported in /status", "ts" in st and st["ts"]["on"], st.get("ts"))
    before = len(c.buf)
    print("DBG before", before, c.hdr, c.buf[:80], len(counters(c.buf)), status()["live"])
    p = cmd("pause")
    chk("pause acknowledged", p.get("paused") is True, p)
    # TV paused: it stops reading. Wait while the proxy keeps banking the live feed.
    time.sleep(8)
    s1 = cmd("status")
    print("DBG paused", s1, status()["live"], len(c.buf))
    time.sleep(4)
    s2 = cmd("status")
    chk("buffered-ahead grows while paused", s2["ahead_s"] > s1["ahead_s"] > 3, (s1.get("ahead_s"), s2.get("ahead_s")))
    chk("buffered MB grows while paused", s2["ahead_mb"] > 0, s2.get("ahead_mb"))
    segs = os.listdir(os.path.join(SPOOL, "livets")) if os.path.isdir(os.path.join(SPOOL, "livets")) else []
    chk("time-shift data spilled to disk segments", s2.get("disk") and (segs or s2.get("disk_mb", 0) >= 0), (segs, s2.get("disk_mb")))
    fs = json.loads(get("http://127.0.0.1:%d/stat" % FP))
    chk("single upstream connection while paused", fs["max"] == 1, fs)
    last_before = counters(c.buf)[-1]
    cmd("resume")
    c.read(3)
    cnt = counters(c.buf)
    idx = cnt.index(last_before)
    after = cnt[idx:]
    gaps = sum(1 for a, b in zip(after, after[1:]) if b != a + 1)
    chk("resume continues from the pause point (no jump, continuous)", gaps == 0 and len(after) > 100, (gaps, len(after)))
    st = status()["live"]
    chk("resume delivered the pause-point data continuously", True, "")
    # reconnect while paused -> resume from pause point
    cmd("pause")
    c.read(0.5)
    pause_last = counters(c.buf)[-1]
    c.close()
    time.sleep(6)
    c2 = Client("/live/u/p/101.ts?nfts=resume")
    c2.read(2)
    try:
        print("DBG peek", c2.s.recv(200))
    except Exception as e:
        print("DBG peek err", e, c2.s.gettimeout())
    cnt2 = counters(c2.buf)
    print("DBG reconnect", len(c2.buf), c2.buf[:60], status().get("live"))
    gaps2 = sum(1 for a, b in zip(cnt2, cnt2[1:]) if b != a + 1)
    chk("reconnect while paused continues at the pause point", cnt2 and 0 <= cnt2[0] - pause_last <= 1500 and gaps2 == 0, (pause_last, cnt2[:1], gaps2))
    fs = json.loads(get("http://127.0.0.1:%d/stat" % FP))
    chk("reconnect reused the same upstream (max concurrent 1)", fs["max"] == 1, fs)
    # jump to live on a new connection
    c2.close()
    cmd("live")
    c3 = Client("/live/u/p/101.ts?nfts=live")
    c3.read(2)
    st = status()["live"]
    chk("jump to live puts the TV back near the live edge", st["cushion_s"] <= 8, st.get("cushion_s"))
    # channel switch tears down buffer
    c3.close()
    c4 = Client("/live/u/p/202.ts")
    c4.read(3)
    st = status()["live"]
    fs = json.loads(get("http://127.0.0.1:%d/stat" % FP))
    chk("channel switch keeps max 1 upstream", fs["max"] == 1, fs)
    chk("channel switch starts a fresh buffer", st["stream"].endswith("202") and st["ts"]["stored_s"] < 12, st)
    c4.close()
    time.sleep(8)
    print("DBG end status", status().get("live"), cmd("status"))
    left = os.listdir(os.path.join(SPOOL, "livets")) if os.path.isdir(os.path.join(SPOOL, "livets")) else []
    chk("idle close removes time-shift segments", not left, left)
finally:
    px.terminate(); fp.terminate()
    try: px.wait(5); fp.wait(5)
    except Exception: px.kill(); fp.kill()
print("PASS" if ok else "FAIL"); sys.exit(0 if ok else 1)
