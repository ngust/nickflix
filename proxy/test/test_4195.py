"""4.19.5 tests: channels whose stream host refuses (HTTP 407 after a redirect) count as failures and are dead after the usual retry;
repeated refusals no longer stop the run while the account is active; if the account is not active the run stops; on the retry pass,
channels of a stream host that refused NF_CHK_HOST_DEAD times in a row are marked refused without a retry probe.
Usage: python3 test_4195.py [path/to/nfproxy.py]"""
import json, os, subprocess, sys, time, urllib.request
D = os.path.dirname(os.path.abspath(__file__)); PX = sys.argv[1] if len(sys.argv) > 1 else os.path.dirname(D) + "/nfproxy.py"
def get(url, t=5): return urllib.request.urlopen(url, timeout=t).read()
def post(url, obj): return json.loads(urllib.request.urlopen(urllib.request.Request(url, data=json.dumps(obj).encode(), method="POST", headers={"Content-Type": "application/json"}), timeout=5).read())
res = {}; procs = []
def start(port_p, port_x, edge, extra, chkf):
    try: os.remove(chkf)
    except FileNotFoundError: pass
    fp = subprocess.Popen([sys.executable, D + "/fakeprov.py", str(port_p)], env=dict(os.environ, REDIR_IDS=",".join(map(str, extra.pop("redir"))), EDGE_PORT=str(edge), ACCT_FILE=extra.get("ACCT_FILE", "/nonexistent")), stdout=subprocess.DEVNULL, stderr=subprocess.STDOUT)
    fe = subprocess.Popen([sys.executable, D + "/fakeedge.py", str(edge)], env=dict(os.environ, REFUSE_IDS=",".join(map(str, extra.pop("refuse")))), stdout=subprocess.DEVNULL, stderr=subprocess.STDOUT)
    px = subprocess.Popen([sys.executable, PX], env=dict(os.environ, NF_UPSTREAM="http://127.0.0.1:%d" % port_p, NF_PORT=str(port_x), NF_GAP="0.2", NF_CHK_GAP="0.1", NF_CHK_RETRY="2", NF_CHK_SECS="1",
                          NF_CHK_FILE=chkf, NF_CHK_NIGHT="0-0", **extra), stdout=open(D + "/proxy4195.log", "a"), stderr=subprocess.STDOUT)
    procs[:] = [px, fe, fp]; time.sleep(1)
    return px, fe, fp
def stopall():
    for p in procs:
        p.terminate()
    for p in procs: p.wait()
def wait_done(port_x, secs):
    t0 = time.time(); st = {}
    while time.time() - t0 < secs:
        st = json.loads(get("http://127.0.0.1:%d/chk/status" % port_x))["chk"]
        if st["state"] in ("idle", "stopped") and st["done"] > 0: break
        time.sleep(0.5)
    return st
ACCT = "/tmp/nf_acct_4195.json"
try: os.remove(ACCT)
except FileNotFoundError: pass
# A: 20 channels; 4..15 are redirected to a stream host that answers 407; account stays active
start(9931, 9932, 9933, {"redir": list(range(4, 16)), "refuse": list(range(4, 16)), "ACCT_FILE": ACCT}, "/tmp/nf_chk_4195a.json")
try:
    post("http://127.0.0.1:9932/chk/ids", {"ids": list(range(1, 21)), "u": "u", "p": "p", "scan": 1, "quiet": 0})
    st = wait_done(9932, 120)
    dead = json.loads(get("http://127.0.0.1:9932/chk/dead"))["dead"]
    ps = json.loads(get("http://127.0.0.1:9931/stat")); es = json.loads(get("http://127.0.0.2:9933/stat"))
    saved = json.load(open("/tmp/nf_chk_4195a.json"))
    res["A_refusals_are_dead_run_continues"] = dict(dead=dead, state=st["state"], note=st["note"], probes=st["probes"], provider_max=ps["max"], edge_max=es["max"], acct_calls=ps.get("acct_calls"),
        passed=dead == list(range(4, 16)) and st["state"] == "idle" and ps["max"] + es["max"] <= 3 and es["max"] <= 1 and ps.get("acct_calls", 0) >= 2 and "fail1" in saved)
finally: stopall()
# B: same, but the account turns inactive -> the run stops
start(9941, 9942, 9943, {"redir": list(range(1, 31)), "refuse": list(range(1, 31)), "ACCT_FILE": ACCT}, "/tmp/nf_chk_4195b.json")
try:
    post("http://127.0.0.1:9942/chk/ids", {"ids": list(range(1, 31)), "u": "u", "p": "p", "scan": 1, "quiet": 0})
    t3 = time.time()
    while time.time() - t3 < 30 and json.loads(get("http://127.0.0.1:9942/chk/status"))["chk"]["probes"] < 2: time.sleep(0.3)
    open(ACCT, "w").write(json.dumps({"user_info": {"auth": 0, "status": "Banned"}}))   # the account gets blocked mid-run
    st = wait_done(9942, 90); time.sleep(3)
    st2 = json.loads(get("http://127.0.0.1:9942/chk/status"))["chk"]
    res["B_account_blocked_stops"] = dict(state=st["state"], note=st["note"], probes=st2["probes"], passed=st["state"] == "stopped" and "account not active" in st["note"] and st2["probes"] < 12)
    dead_b = json.loads(get("http://127.0.0.1:9942/chk/dead"))["dead"]; res["B_account_blocked_stops"]["dead"] = dead_b
finally:
    stopall()
    try: os.remove(ACCT)
    except FileNotFoundError: pass
# C: host-group shortcut on the retry pass: 1..3 ok, 4..40 refused by the edge host
start(9951, 9952, 9953, {"redir": list(range(4, 41)), "refuse": list(range(4, 41)), "ACCT_FILE": ACCT, "NF_CHK_HOST_DEAD": "5"}, "/tmp/nf_chk_4195c.json")
try:
    post("http://127.0.0.1:9952/chk/ids", {"ids": list(range(1, 41)), "u": "u", "p": "p", "scan": 1, "quiet": 0})
    st = wait_done(9952, 150)
    dead = json.loads(get("http://127.0.0.1:9952/chk/dead"))["dead"]; saved = json.load(open("/tmp/nf_chk_4195c.json"))
    grouped = [int(k) for k, v in saved["dead"].items() if "no retry probe" in v[1]]
    res["C_host_group_no_retry_probe"] = dict(dead_n=len(dead), grouped=len(grouped), probes=st["probes"], state=st["state"],
        passed=dead == list(range(4, 41)) and len(grouped) >= 30 and st["probes"] <= 45)
finally: stopall()
print(json.dumps(res, indent=1))
allp = all(v["passed"] for v in res.values())
print("PASS" if allp else "FAIL"); sys.exit(0 if allp else 1)
