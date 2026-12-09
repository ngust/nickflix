"""4.19.3 tests: (1) a TV that re-opens after the idle close with only a tiny probe copy cached must get the provider reopened
(no 0-intake hang); (2) a jump back inside NF_VOD_BACK_MB is served from the window (no upstream restart); (3) default read-behind is 128 MB.
Usage: python3 test_vod_4193.py [path/to/nfproxy.py]"""
import json, os, socket, subprocess, sys, time, urllib.request
D = os.path.dirname(os.path.abspath(__file__)); PX = sys.argv[1] if len(sys.argv) > 1 else os.path.dirname(D) + "/nfproxy.py"
def get(url, t=5): return urllib.request.urlopen(url, timeout=t).read()
def start(env_extra):
    fp = subprocess.Popen([sys.executable, D + "/fakeprov.py", "9911"], stdout=subprocess.DEVNULL, stderr=subprocess.STDOUT)
    env = dict(os.environ, NF_UPSTREAM="http://127.0.0.1:9911", NF_PORT="9912", NF_GAP="0.5", **env_extra)
    px = subprocess.Popen([sys.executable, PX], env=env, stdout=open(D + "/proxy4193.log", "a"), stderr=subprocess.STDOUT)
    time.sleep(1.0); return fp, px
def stop(*ps):
    for p in ps: p.terminate(); p.wait()
def rd(off, want, secs, keep=False):
    s = socket.create_connection(("127.0.0.1", 9912)); s.sendall(("GET /movie/u/p/7.mp4 HTTP/1.1\r\nHost: x\r\nRange: bytes=%d-\r\n\r\n" % off).encode()); s.settimeout(1)
    buf = b""; t0 = time.time()
    while len(buf) < want + 400 and time.time() - t0 < secs:
        try: d = s.recv(1 << 20)
        except socket.timeout: continue
        if not d: break
        buf += d
    body = buf.split(b"\r\n\r\n", 1)[1] if b"\r\n\r\n" in buf else b""
    ok = all(body[i] == ((off + i) * 7) & 255 for i in range(0, len(body), 9973))
    if not keep: s.close()
    return len(body), ok, (s if keep else None)
res = {}; MB = 1048576
fp, px = start({"NF_VOD_AHEAD_MB": "0.25", "NF_VOD_IDLE": "3"})
try:
    n, ok, _ = rd(0, int(0.3 * MB), 20); res["T1a_first_client_bytes"] = n
    time.sleep(6); st = json.loads(get("http://127.0.0.1:9912/status")); res["T1b_idle_closed"] = not st.get("vod")
    t = time.time(); n2, ok2, _ = rd(0, 12 * MB, 20); res["T1c_reopen"] = dict(bytes=n2, ok=ok2, secs=round(time.time() - t, 1), passed=(n2 >= 12 * MB and ok2))
finally: stop(px, fp)
fp, px = start({"NF_VOD_AHEAD_MB": "6", "NF_VOD_BACK_MB": "24", "NF_MEM_CAP_MB": "256"})
try:
    n, ok, s = rd(0, 32 * MB, 60, keep=True); st1 = json.loads(get("http://127.0.0.1:9912/status")); r1 = st1["vod_restarts"]
    n2, ok2, _ = rd(12 * MB, 1 * MB, 15); st2 = json.loads(get("http://127.0.0.1:9912/status"))
    res["T2_jump_back_20MB"] = dict(first=n, second=n2, ok=ok and ok2, restarts_before=r1, restarts_after=st2["vod_restarts"], passed=(n2 >= MB and st2["vod_restarts"] == r1)); s.close()
finally: stop(px, fp)
fp, px = start({})
try:
    st = json.loads(get("http://127.0.0.1:9912/status")); e = st["config"]["effective"]
    res["T3_defaults"] = dict(vod_back_mb=e["vod_back_mb"], mem_cap_mb=e["mem_cap_mb"], vod_ahead_mb=e["vod_ahead_mb"], version=st.get("version"), passed=(e["vod_back_mb"] == 128))
finally: stop(px, fp)
print(json.dumps(res, indent=1))
allp = res["T1c_reopen"]["passed"] and res["T1b_idle_closed"] and res["T2_jump_back_20MB"]["passed"] and res["T3_defaults"]["passed"]
print("PASS" if allp else "FAIL"); sys.exit(0 if allp else 1)
