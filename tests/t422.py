"""4.22.0: dead live channels hidden from the proxy list (+ ids posted for checking), proxy-aware long-buffering wait,
4K cushion, terminal-style loader with real buffer numbers. Run: python3 tests/t422.py (from the repo root; builds its own test app).
Needs python3 + playwright + Chrome. Screenshot: $NF_SHOTS/t422_loader.png (default /tmp)."""
import json, os, re, subprocess, sys, threading, time, urllib.request, http.server, socketserver
from playwright.sync_api import sync_playwright
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); OUT = "/tmp/nf_t422"; SHOTS = os.environ.get("NF_SHOTS", "/tmp")
cfg = open(os.path.join(ROOT, "tests", "config.test.js")).read().replace("extraOrigins: []", 'extraOrigins: [], proxyUrls: ["http://127.0.0.1:9942"]')
os.makedirs(OUT, exist_ok=True); open(OUT + "/config422.js", "w").write(cfg)
subprocess.check_call([sys.executable, ROOT + "/tools/build.py", "--config", OUT + "/config422.js", "--out", OUT + "/dist"], stdout=subprocess.DEVNULL)
subprocess.call("pkill -f tools/mock.py", shell=True); time.sleep(0.5)
mock = subprocess.Popen([sys.executable, ROOT + "/tools/mock.py"], env=dict(os.environ, NF_APP=OUT + "/dist/app"), stdout=subprocess.DEVNULL, stderr=subprocess.STDOUT); time.sleep(1.5)
live = json.loads(urllib.request.urlopen("http://127.0.0.1:8099/player_api.php?username=test&password=test&action=get_live_streams").read())
DEAD = [int(live[0]["stream_id"]), int(live[1]["stream_id"])]; ALIVE = int(live[2]["stream_id"])
FP = {"ahead": 118.4, "posts": [], "dead_gets": 0}
class PXH(http.server.BaseHTTPRequestHandler):
    def log_message(s, *a): pass
    def out(s, code, obj):
        b = json.dumps(obj).encode(); s.send_response(code); s.send_header("Content-Type", "application/json"); s.send_header("Access-Control-Allow-Origin", "*")
        s.send_header("Access-Control-Allow-Headers", "Content-Type"); s.send_header("Content-Length", str(len(b))); s.end_headers(); s.wfile.write(b)
    def do_OPTIONS(s): s.out(204, {})
    def do_GET(s):
        if s.path == "/health": b = b"ok"; s.send_response(200); s.send_header("Access-Control-Allow-Origin", "*"); s.send_header("Content-Length", "2"); s.end_headers(); s.wfile.write(b); return
        if s.path == "/chk/dead": FP["dead_gets"] += 1; return s.out(200, {"ok": True, "v": 1, "ts": 1, "dead": DEAD})
        if s.path == "/status": return s.out(200, {"version": "4.19.4", "vod": {"file": "/movie/*/*/1.mkv", "clients": 1, "ahead_mb": FP["ahead"], "intake_mbps": 41.7, "send_mbps": 18.2, "cushion_s": 52.3, "play_mbps": 18.0}})
        s.out(404, {})
    def do_POST(s):
        n = int(s.headers.get("Content-Length") or 0); body = s.rfile.read(n)
        if s.path == "/chk/ids": FP["posts"].append(json.loads(body)); return s.out(200, {"ok": True})
        s.out(404, {})
socketserver.ThreadingTCPServer.allow_reuse_address = True
pxs = socketserver.ThreadingTCPServer(("127.0.0.1", 9942), PXH); threading.Thread(target=pxs.serve_forever, daemon=True).start()
FAKE = open(os.path.join(ROOT, "tests", "tpb.py"), encoding="utf-8").read().split("FAKE = r'''")[1].split("'''")[0]
ok = True
def chk(name, cond, info=""):
    global ok; ok = ok and bool(cond); print(("PASS " if cond else "FAIL ") + name, info)
try:
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=os.environ.get("CHROME", "/usr/bin/google-chrome")); pg = b.new_page(viewport={"width": 1920, "height": 1080})
        errs = []; pg.on("pageerror", lambda e: errs.append(str(e))); pg.add_init_script(FAKE)
        pg.goto("http://127.0.0.1:8099/index.html"); ev = pg.evaluate
        ev('''()=>{localStorage.clear();localStorage.setItem("nf_intro","0");localStorage.setItem("nf_profiles",JSON.stringify({list:[{id:"p1",name:"T",av:0}],last:"p1",seq:1}));localStorage.setItem("nf_proxy",JSON.stringify({on:true,url:"http://127.0.0.1:9942"}));}''')
        pg.reload(); time.sleep(7)
        chk("dead list fetched from the proxy", FP["dead_gets"] >= 1 and ev("()=>NF422.deadN") == 2, (FP["dead_gets"], ev("()=>NF422.deadN")))
        n = ev("()=>ensureIndex().then(a=>a.length)")
        r = ev("(ids)=>{var o={};ids.forEach(function(i){var ch=chanById(i);o[i]=ch?[itemOK(ch),chanOK(ch)]:null});return o}", DEAD + [ALIVE])
        chk("dead channels hidden (itemOK + chanOK)", all(r[str(i)] and not r[str(i)][0] and not r[str(i)][1] for i in DEAD), r)
        chk("live channels still shown", r[str(ALIVE)] and r[str(ALIVE)][0], r[str(ALIVE)])
        ev('()=>{for(var k in localStorage)if(k.indexOf("nf_chk_post_")===0)localStorage.removeItem(k);nf422PostIds()}'); time.sleep(2)
        post = FP["posts"][-1] if FP["posts"] else {}
        ppv = ev("()=>CH.all.filter(function(c){var k=chanCat(c);return k&&k.ltype==='PPV & Events'}).map(function(c){return c.id})")
        chk("visible ids posted to the proxy for checking (no PPV slots, with account)", post.get("ids") and post.get("u") == "test" and not (set(post["ids"]) & set(ppv)), (len(post.get("ids", [])), n, len(ppv)))
        # loader + 4K cushion
        ev('()=>{AVLOG.length=0;startPlayback("The Bikeriders 4K",["http://127.0.0.1:9942/movie/u/p/1.mkv"],true,0)}'); time.sleep(0.32)   # 4.33: AVPlay open is deferred 180 ms under the pre-show sting (was 90 ms)
        st0 = ev("()=>{var e=document.getElementById('nfspin');return e?[e.className,e.innerText]:null}")
        chk("loader shows while the title opens", st0 and st0[0] != "off" and "opening stream" in st0[1].lower(), st0 and st0[1][:120])
        time.sleep(1.5)
        L = [x[1] for x in ev("()=>AVLOG")]
        chk("4K title gets a deeper AVPlay cushion", "buf PLAYER_BUFFER_FOR_PLAY 30" in L and "buf PLAYER_BUFFER_FOR_RESUME 40" in L, [x for x in L if x.startswith("buf")])
        hid = ev("()=>document.getElementById('nfspin').className")
        chk("loader hides once playing", hid == "off", hid)
        ev('()=>{PB.graceUntil=0;var l=webapis.avplay._L();l.onbufferingstart();l.onbufferingprogress(42)}'); time.sleep(2.2)
        txt = ev("()=>document.getElementById('nfspin').innerText")
        print(txt)
        chk("loader shows real percent + proxy MB ahead", "42%" in txt and "118.4 MB ahead" in txt and "refilling buffer" in txt and re.search("[\u2800-\u28ff]", txt) and "\u2588" in txt, "")
        pg.screenshot(path=SHOTS + "/t422_loader.png")
        f1 = ev("()=>NF422.sp.f"); time.sleep(1); f2 = ev("()=>NF422.sp.f")
        chk("loader timer is light (~8 fps)", 5 <= f2 - f1 <= 10, f2 - f1)
        # proxy-aware long buffering: data waiting at the proxy -> no reopen
        ev('()=>{AVLOG.length=0;PB.bufAt=Date.now()-10000;pbRecoverLong(PB.gen)}'); time.sleep(2)
        L = [x[1] for x in ev("()=>AVLOG")]; dg = ev("()=>(lsGet('nf_pdiag',[])||[]).map(function(x){return x.e}).slice(-5)")
        chk("long buffering with 118 MB at the proxy is waited out (no reopen)", not any(x.startswith("open") for x in L) and "buf-wait-proxy" in dg, (L, dg))
        FP["ahead"] = 1.0; ev('()=>{AVLOG.length=0;PB.bufAt=Date.now()-12000;pbRecoverLong(PB.gen)}'); time.sleep(5)
        L = [x[1] for x in ev("()=>AVLOG")]
        chk("proxy has nothing ahead -> reopen as before", any(x.startswith("open") for x in L), L[:4])
        ev('()=>{var l=webapis.avplay._L(); if(l) l.onbufferingcomplete()}'); time.sleep(1)
        ev("()=>closePlayer()"); time.sleep(0.6)
        chk("loader gone after closing the player", ev("()=>{var e=document.getElementById('nfspin');return !e||e.className==='off'}"), "")
        chk("no page errors", not errs, errs[:3])
        b.close()
finally:
    mock.terminate(); pxs.shutdown()
print("PASS" if ok else "FAIL"); sys.exit(0 if ok else 1)
