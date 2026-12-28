"""nfproxy 4.21.1: timeouts must not mark a title missing; real 'no file' answers still do; timeouts rotate hosts.
usage: test_4211.py <nfproxy.py>"""
import asyncio, importlib.util, os, socket, subprocess, sys, threading, time, json, urllib.request
PX = sys.argv[1]
spec = importlib.util.spec_from_file_location("nfp", PX); nfp = importlib.util.module_from_spec(spec); spec.loader.exec_module(nfp)
fails = []
def check(name, cond):
    print(("PASS " if cond else "FAIL ") + name)
    if not cond: fails.append(name)

# 1. classification
T = asyncio.TimeoutError()
check("timeout is transient", nfp.transient_err(T) and not nfp.nofile_err(T, 0))
check("connection refused is transient", nfp.transient_err(ConnectionRefusedError(111, "refused")) and not nfp.nofile_err(ConnectionRefusedError(111, "refused"), 0))
check("reset is transient", not nfp.nofile_err(ConnectionResetError(104, "reset"), 0))
check("HTTP 502 transient", not nfp.nofile_err(IOError("HTTP 502 from h"), 0))
check("HTTP 429 transient", not nfp.nofile_err(IOError("HTTP 429 from h"), 0))
check("HTTP 404 is no-file", nfp.nofile_err(IOError("HTTP 404 from h"), 0))
check("HTTP 410 is no-file", nfp.nofile_err(IOError("HTTP 410 from h"), 0))
check("tiny body is no-file", nfp.nofile_err(IOError("upstream ended early"), 5))
check("version", nfp.VERSION == "4.21.1")

DATA = bytes(range(256)) * 4096   # 1 MB
HITS = {}
def mk(port, mode):
    HITS[port] = 0
    async def h(r, w):
        req = b""
        while b"\r\n\r\n" not in req:
            d = await r.read(4096)
            if not d: return
            req += d
        HITS[port] += 1
        if mode == "hang":
            await asyncio.sleep(60); w.close(); return
        if mode == "tiny":
            w.write(b"HTTP/1.1 200 OK\r\nConnection: close\r\n\r\nerror"); await w.drain(); w.close(); return
        if mode == "404":
            w.write(b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"); await w.drain(); w.close(); return
        w.write(("HTTP/1.1 200 OK\r\nContent-Type: video/x-matroska\r\nContent-Length: %d\r\nConnection: close\r\n\r\n" % len(DATA)).encode() + DATA)
        await w.drain(); w.close()
    async def m():
        s = await asyncio.start_server(h, "127.0.0.1", port); await s.serve_forever()
    asyncio.run(m())
def start_prov(port, mode):
    threading.Thread(target=mk, args=(port, mode), daemon=True).start(); time.sleep(0.4)

def start_px(port, up, alts=None, spool=None):
    env = dict(os.environ, NF_UPSTREAM=up, NF_PORT=str(port), NF_ALT_UPSTREAMS=alts or "x")
    if spool: env["NF_SPOOL_DIR"] = spool
    p = subprocess.Popen([sys.executable, PX], env=env, stdout=subprocess.DEVNULL, stderr=subprocess.STDOUT); time.sleep(1.2); return p

def get(port, path, timeout=40):
    t = time.time(); s = socket.create_connection(("127.0.0.1", port)); s.settimeout(timeout)
    s.sendall(("GET %s HTTP/1.1\r\nHost: x\r\nRange: bytes=0-\r\n\r\n" % path).encode())
    b = b""
    try:
        while True:
            d = s.recv(65536)
            if not d: break
            b += d
    except socket.timeout: pass
    s.close()
    head, _, body = b.partition(b"\r\n\r\n")
    return head.split(b"\r\n")[0].decode(errors="replace"), len(body), round(time.time() - t, 1), head

def status(port):
    return json.loads(urllib.request.urlopen("http://127.0.0.1:%d/status" % port, timeout=5).read())

# 2. hanging provider, no alternates: must NOT be declared missing
start_prov(18971, "hang")
p = start_px(18972, "http://127.0.0.1:18971")
try:
    r = get(18972, "/series/u/p/2178011.mkv", 36)
    st = status(18972)
    print("  hang:", r[:3], "missing:", st.get("missing"))
    check("timeout is not answered as missing", b"X-NF-Missing" not in r[3] and "404" not in r[0])
    check("timeout not listed as missing", not st.get("missing"))
    check("timeout kept retrying", HITS[18971] >= 2)
finally:
    p.terminate(); p.wait()

# 3. tiny body still declared missing (old behaviour kept)
start_prov(18973, "tiny")
p = start_px(18974, "http://127.0.0.1:18973")
try:
    r = get(18974, "/series/u/p/9.mkv", 40)
    time.sleep(1); st = status(18974)
    print("  tiny:", r[:3], "missing:", st.get("missing"))
    check("tiny body still missing", bool(st.get("missing")) or "404" in r[0])
finally:
    p.terminate(); p.wait()

# 4. HTTP 404 still declared missing
start_prov(18975, "404")
p = start_px(18976, "http://127.0.0.1:18975")
try:
    r = get(18976, "/series/u/p/10.mkv", 40)
    time.sleep(1); st = status(18976)
    print("  404:", r[:3], "missing:", st.get("missing"))
    check("HTTP 404 still missing", bool(st.get("missing")) or "404" in r[0])
finally:
    p.terminate(); p.wait()

# 5. primary hangs, backup serves: rotate and play
start_prov(18977, "hang"); start_prov(18978, "ok")
p = start_px(18979, "http://127.0.0.1:18977", "http://127.0.0.1:18978")
try:
    r = get(18979, "/series/u/p/2174799.mkv", 45)
    st = status(18979)
    print("  failover:", r[:3], "backup hits", HITS[18978], "host_switches", st.get("host_switches"), "missing", st.get("missing"))
    check("failover delivered data", r[1] > 100000)
    check("failover used backup", HITS[18978] >= 1)
    check("failover not missing", not st.get("missing"))
    check("alt_hosts reported", st["config"]["effective"]["alt_hosts"] == 1)
finally:
    p.terminate(); p.wait()

print("ALL PASS" if not fails else "FAILED: %s" % fails)
sys.exit(1 if fails else 0)
