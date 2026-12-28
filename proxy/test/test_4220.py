"""nfproxy 4.22.0: sticky fast upstream failover + cooldown + TV-off download-ahead auth persistence & auto-resume.
usage: test_4220.py <nfproxy.py>"""
import asyncio, importlib.util, json, os, shutil, socket, stat, subprocess, sys, tempfile, threading, time, urllib.request

PX = sys.argv[1]
spec = importlib.util.spec_from_file_location("nfp", PX)
nfp = importlib.util.module_from_spec(spec)
spec.loader.exec_module(nfp)

fails = []
def check(name, cond, detail=""):
    print(("PASS " if cond else "FAIL ") + name + ((" (" + detail + ")") if detail else ""))
    if not cond: fails.append(name)

# 1. Version & error classification (regression from 4.21.1)
check("version is 4.22.0", nfp.VERSION == "4.22.0", nfp.VERSION)
check("timeout is transient", nfp.transient_err(asyncio.TimeoutError()) and not nfp.nofile_err(asyncio.TimeoutError(), 0))
check("HTTP 502 transient", nfp.transient_err(IOError("HTTP 502 from h")) and not nfp.nofile_err(IOError("HTTP 502 from h"), 0))
check("HTTP 404 is nofile", nfp.nofile_err(IOError("HTTP 404 from h"), 0))
check("tiny body is nofile", nfp.nofile_err(IOError("upstream ended early"), 5))

DATA = bytes(range(256)) * 2048  # 512 KB
HITS = {}

def mk_prov(port, mode):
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
        if mode == "404":
            w.write(b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n")
            await w.drain(); w.close(); return
        w.write(("HTTP/1.1 200 OK\r\nContent-Type: video/mp4\r\nContent-Length: %d\r\nConnection: close\r\n\r\n" % len(DATA)).encode() + DATA)
        await w.drain(); w.close()
    async def m():
        s = await asyncio.start_server(h, "127.0.0.1", port); await s.serve_forever()
    asyncio.run(m())

def start_prov(port, mode):
    threading.Thread(target=mk_prov, args=(port, mode), daemon=True).start(); time.sleep(0.3)

def start_px(port, up, alts, spool, auth_file, extra=None):
    env = dict(os.environ,
        NF_UPSTREAM=up, NF_PORT=str(port), NF_ALT_UPSTREAMS=alts,
        NF_SPOOL_DIR=spool, NF_DL_AUTH_FILE=auth_file,
        NF_FAILOVER_TIMEOUT="2", NF_HOST_COOLDOWN="120", NF_DL_QUIET="1", NF_GAP="0.2", NF_OPEN_GAP="0.1",
    )
    if extra: env.update(extra)
    p = subprocess.Popen([sys.executable, PX], env=env, stdout=subprocess.DEVNULL, stderr=subprocess.STDOUT)
    for _ in range(30):
        try:
            if urllib.request.urlopen("http://127.0.0.1:%d/health" % port, timeout=1).read() == b"ok":
                return p
        except Exception:
            time.sleep(0.15)
    raise RuntimeError("proxy did not start on port %d" % port)

def req_json(port, path, body=None):
    url = "http://127.0.0.1:%d%s" % (port, path)
    if body is not None:
        r = urllib.request.Request(url, data=json.dumps(body).encode(), headers={"Content-Type": "application/json"}, method="POST")
    else:
        r = urllib.request.Request(url)
    with urllib.request.urlopen(r, timeout=10) as resp:
        return json.loads(resp.read().decode())

def get_stream(port, path, timeout=15):
    t0 = time.monotonic()
    s = socket.create_connection(("127.0.0.1", port), timeout=timeout)
    s.settimeout(timeout)
    s.sendall(("GET %s HTTP/1.1\r\nHost: x\r\nRange: bytes=0-\r\n\r\n" % path).encode())
    b = b""
    try:
        while True:
            d = s.recv(65536)
            if not d: break
            b += d
    except Exception:
        pass
    s.close()
    head, _, body = b.partition(b"\r\n\r\n")
    return head.decode("latin-1", "replace").splitlines()[0] if head else "", len(body), time.monotonic() - t0

tmp = tempfile.mkdtemp(prefix="nf4220_")
procs = []
try:
    start_prov(19801, "hang")
    start_prov(19802, "ok")
    spool = os.path.join(tmp, "spool")
    auth_file = os.path.join(tmp, ".dl_auth.json")
    os.makedirs(spool, exist_ok=True)

    # 2. Sticky host failover + fast second title
    p1 = start_px(19810, "http://127.0.0.1:19801", "http://127.0.0.1:19802", spool, auth_file)
    procs.append(p1)

    st1, n1, dt1 = get_stream(19810, "/movie/u/p/1001.mp4")
    check("first title fails over quickly from hanging primary", "200" in st1 or "206" in st1, f"{st1} bytes={n1} dt={dt1:.2f}s")
    check("first title got full payload", n1 == len(DATA), f"{n1}/{len(DATA)}")
    hits_hang_after_1 = HITS[19801]

    st2, n2, dt2 = get_stream(19810, "/movie/u/p/1002.mp4")
    check("second title uses sticky working backup immediately", ("200" in st2 or "206" in st2) and n2 == len(DATA) and dt2 < 2.0, f"{st2} bytes={n2} dt={dt2:.2f}s")
    check("hanging primary NOT hit again during cooldown", HITS[19801] == hits_hang_after_1, f"hang hits {hits_hang_after_1} -> {HITS[19801]}")

    status1 = req_json(19810, "/status")
    check("status reports active host and bad host count", status1.get("hosts", {}).get("bad") == 1 and status1.get("hosts", {}).get("total") == 2, str(status1.get("hosts")))

    # 3. TV-off Download Ahead: persist credentials chmod 600 + auto-resume across proxy restart with ZERO TV calls
    hello = req_json(19810, "/dl/hello", {"u": "testuser", "p": "testpass"})
    check("/dl/hello ok", hello.get("ok") is True)
    check(".dl_auth.json created", os.path.exists(auth_file))
    mode = stat.S_IMODE(os.stat(auth_file).st_mode)
    check(".dl_auth.json is chmod 600", mode == 0o600, oct(mode))

    # Stop proxy 1, write a queued item into downloads.json (simulating TV queued & turned off, then NAS/proxy restarted)
    p1.terminate(); p1.wait(timeout=5); procs.remove(p1)
    dl_file = os.path.join(spool, "downloads.json")
    rpath, key = nfp.dl_key_for("movie", "2001", "mp4")
    with open(dl_file, "w") as f:
        json.dump({"v": 1, "items": [{
            "key": key, "kind": "movie", "sid": "2001", "ext": "mp4", "rpath": rpath,
            "title": "TV-Off Movie", "subtitle": "", "poster": "", "item_id": "2001",
            "season": None, "episode": None, "state": "queued", "bytes": 0, "size": 0,
            "error": "", "added_at": time.time(), "done_at": 0
        }]}, f)

    # Start fresh proxy 2 with working upstream; do NOT call /dl/hello!
    p2 = start_px(19811, "http://127.0.0.1:19802", "http://127.0.0.1:19801", spool, auth_file)
    procs.append(p2)

    ready = False
    for _ in range(40):
        lst = req_json(19811, "/dl/list")
        if lst.get("ready_count") == 1:
            ready = True; break
        time.sleep(0.25)
    check("queued download auto-resumed & completed after restart with TV off (no /dl/hello)", ready)
    st_after = req_json(19811, "/status")
    check("status shows dl.auth_saved == True", st_after.get("dl", {}).get("auth_saved") is True, str(st_after.get("dl")))
finally:
    for p in procs:
        try: p.terminate(); p.wait(timeout=3)
        except Exception: pass
    shutil.rmtree(tmp, ignore_errors=True)

if fails:
    print("FAILED:", fails)
    sys.exit(1)
print("ALL 4.22.0 TESTS PASSED")
