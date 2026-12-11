"""4.19.4 tests: (1) a title the provider has no file for is answered 502 at once on every TV retry, without reopening the provider;
(2) dead live channel checker: ids posted by the app are probed one at a time (never 2 provider connections), a channel that fails
twice is listed in /chk/dead, working ones are not; (3) a TV stream request stops a running check at once.
Usage: python3 test_4194.py [path/to/nfproxy.py]"""
import asyncio, json, os, socket, subprocess, sys, threading, time, urllib.request
D = os.path.dirname(os.path.abspath(__file__)); PX = sys.argv[1] if len(sys.argv) > 1 else os.path.dirname(D) + "/nfproxy.py"
def get(url, t=5): return urllib.request.urlopen(url, timeout=t).read()
def post(url, obj): return json.loads(urllib.request.urlopen(urllib.request.Request(url, data=json.dumps(obj).encode(), method="POST", headers={"Content-Type": "application/json"}), timeout=5).read())
res = {}
# (1) negative cache for a missing title
PU, PP = 9981, 9982; HITS = {"n": 0}
async def h(r, w):
    req = b""
    while b"\r\n\r\n" not in req:
        d = await r.read(4096)
        if not d: return
        req += d
    HITS["n"] += 1; w.write(b"HTTP/1.1 200 OK\r\nConnection: close\r\n\r\nerror"); await w.drain(); w.close()
def prov():
    async def m():
        s = await asyncio.start_server(h, "127.0.0.1", PU); await s.serve_forever()
    asyncio.run(m())
threading.Thread(target=prov, daemon=True).start(); time.sleep(0.5)
p = subprocess.Popen([sys.executable, PX], env=dict(os.environ, NF_UPSTREAM="http://127.0.0.1:%d" % PU, NF_PORT=str(PP), NF_CHK="0"), stdout=subprocess.DEVNULL, stderr=subprocess.STDOUT); time.sleep(1)
def tv():
    t = time.time(); s = socket.create_connection(("127.0.0.1", PP)); s.settimeout(40); s.sendall(b"GET /series/u/p/9.ts HTTP/1.1\r\nHost: x\r\nRange: bytes=0-\r\n\r\n")
    b = s.recv(4096); s.close(); return b.split(b"\r\n")[0].decode(), round(time.time() - t, 2)
try:
    first = tv(); h0 = HITS["n"]; retries = [tv() for _ in range(12)]; h1 = HITS["n"]
    res["T1_dead_title"] = dict(first=first, retry_codes=sorted(set(r[0] for r in retries)), retry_max_s=max(r[1] for r in retries), provider_hits_first=h0, provider_hits_after_12_retries=h1,
                               passed=first[0].endswith(("502 Bad Gateway", "404 Not Found")) and all(r[0].endswith(("502 Bad Gateway", "404 Not Found")) for r in retries) and h1 == h0 and max(r[1] for r in retries) < 1.0)
finally: p.terminate(); p.wait()
# (2)+(3) channel checker against the fake provider
env = dict(os.environ, DEAD_IDS="3,7", MUTE_IDS="5")
fp = subprocess.Popen([sys.executable, D + "/fakeprov.py", "9921"], env=env, stdout=subprocess.DEVNULL, stderr=subprocess.STDOUT)
chkf = "/tmp/nf_chk_test.json"
try: os.remove(chkf)
except FileNotFoundError: pass
px = subprocess.Popen([sys.executable, PX], env=dict(os.environ, NF_UPSTREAM="http://127.0.0.1:9921", NF_PORT="9922", NF_GAP="0.3", NF_CHK_GAP="0.2", NF_CHK_RETRY="3", NF_CHK_SECS="1.5", NF_CHK_FILE=chkf, NF_CHK_NIGHT="0-0"),
                      stdout=open(D + "/proxy4194.log", "a"), stderr=subprocess.STDOUT)
time.sleep(1)
try:
    r = post("http://127.0.0.1:9922/chk/ids", {"ids": list(range(1, 11)), "u": "u", "p": "p", "scan": 1, "quiet": 0})
    t0 = time.time(); st = {}
    while time.time() - t0 < 90:
        st = json.loads(get("http://127.0.0.1:9922/chk/status"))["chk"]
        if st["state"] == "idle" and st["checked"] >= 10: break
        time.sleep(1)
    dead = json.loads(get("http://127.0.0.1:9922/chk/dead"))["dead"]; ps = json.loads(get("http://127.0.0.1:9921/stat"))
    saved = json.load(open(chkf))
    res["T2_checker"] = dict(dead=dead, state=st, provider_max_conns=ps["max"], creds_on_disk=("\"u\"" in json.dumps(saved) and "acct" in json.dumps(saved)), secs=round(time.time() - t0, 1),
                             passed=dead == [3, 5, 7] and ps["max"] == 1 and st["state"] == "idle" and "acct" not in saved)
    # (3) a TV request stops a running check
    post("http://127.0.0.1:9922/chk/ids", {"ids": list(range(11, 200)), "u": "u", "p": "p"})
    r = post("http://127.0.0.1:9922/chk/ids", {"ids": [], "scan": 1, "quiet": 0})
    t2 = time.time(); before = {}
    while time.time() - t2 < 20:
        before = json.loads(get("http://127.0.0.1:9922/chk/status"))["chk"]
        if before["state"] == "running" and before["done"] >= 3: break
        time.sleep(0.5)
    s = socket.create_connection(("127.0.0.1", 9922)); s.settimeout(10); s.sendall(b"GET /live/u/p/1.ts HTTP/1.1\r\nHost: x\r\n\r\n")
    got = 0; t1 = time.time()
    while got < 400000 and time.time() - t1 < 15:
        d = s.recv(65536)
        if not d: break
        got += len(d)
    time.sleep(2); after = json.loads(get("http://127.0.0.1:9922/chk/status"))["chk"]; time.sleep(3); after2 = json.loads(get("http://127.0.0.1:9922/chk/status"))["chk"]
    s.close(); ps = json.loads(get("http://127.0.0.1:9921/stat"))
    res["T3_tv_stops_check"] = dict(before=before["state"], after=after["state"], probes_after=after["probes"], probes_later=after2["probes"], tv_bytes=got, provider_max_conns=ps["max"],
                                    passed=before["state"] == "running" and after["state"] == "paused" and after2["probes"] == after["probes"] and got >= 400000 and ps["max"] == 1)
finally:
    px.terminate(); px.wait(); fp.terminate(); fp.wait()
print(json.dumps(res, indent=1))
allp = all(v["passed"] for v in res.values())
print("PASS" if allp else "FAIL"); sys.exit(0 if allp else 1)
