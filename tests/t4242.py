"""4.24.2: (1) the pause menu never sticks after a 4.23 reserve build (resync on reserve end + watchdog, Play/Pause during a
reserve = play now, BACK on a stale menu only dismisses it, buffer screen closes when playback resumes); (2) the sting before
shows rotates through the 11 intro themes, never the same twice in a row (pinned theme respected).
Run: python3 tests/t4242.py (from the repo root). Network is not used."""
import json, os, re, subprocess, sys, threading, time, http.server, socketserver
from playwright.sync_api import sync_playwright
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); OUT = "/tmp/nf_t4242"; SHOTS = os.environ.get("NF_SHOTS", "/tmp")
os.makedirs(OUT, exist_ok=True); os.makedirs(SHOTS, exist_ok=True)
cfg = open(os.path.join(ROOT, "tests", "config.test.js")).read().replace("extraOrigins: []", 'extraOrigins: [], proxyUrls: ["http://127.0.0.1:9944"]')
open(OUT + "/config4242.js", "w").write(cfg)
subprocess.check_call([sys.executable, ROOT + "/tools/build.py", "--config", OUT + "/config4242.js", "--out", OUT + "/dist"], stdout=subprocess.DEVNULL)
subprocess.call("pkill -f tools/mock.py", shell=True); time.sleep(0.5)
mock = subprocess.Popen([sys.executable, ROOT + "/tools/mock.py"], env=dict(os.environ, NF_APP=OUT + "/dist/app"), stdout=subprocess.DEVNULL, stderr=subprocess.STDOUT); time.sleep(1.5)
FX = json.load(open(os.path.join(ROOT, "tests", "t424_meta.json")))
try:
    from PIL import Image, ImageDraw, ImageFilter
    im = Image.new("RGB", (1280, 720)); d = ImageDraw.Draw(im)
    for y in range(720):
        d.line([(0, y), (1280, y)], fill=(int(40 + 60 * y / 720), int(30 + 25 * y / 720), int(60 + 20 * (1 - y / 720))))
    for i in range(14): d.ellipse([90 * i - 40, 300 + (i % 3) * 60, 90 * i + 140, 520 + (i % 4) * 40], fill=(120 + i * 6, 70 + i * 4, 60))
    im.filter(ImageFilter.GaussianBlur(18)).save(OUT + "/bd.jpg", quality=80)
except Exception: open(OUT + "/bd.jpg", "wb").write(b"")
BD = open(OUT + "/bd.jpg", "rb").read()
FP = {"vod": {"file": "/series/*/*/9502.mkv", "clients": 1, "state": "full", "ahead_s": 1420.0, "ahead_mb": 2950.0, "stored_mb": 3900.0, "ratio": 3.1, "eta_s": 0, "intake_mbps": 48.0, "bitrate_mbps": 15.5, "play_mbps": 15.5, "target_s": 1500}, "holds": 0, "status": 0}
class PXH(http.server.BaseHTTPRequestHandler):
    def log_message(s, *a): pass
    def out(s, code, obj):
        b = json.dumps(obj).encode(); s.send_response(code); s.send_header("Content-Type", "application/json"); s.send_header("Access-Control-Allow-Origin", "*")
        s.send_header("Content-Length", str(len(b))); s.end_headers(); s.wfile.write(b)
    def do_OPTIONS(s): s.out(204, {})
    def do_GET(s):
        if s.path == "/health": s.send_response(200); s.send_header("Access-Control-Allow-Origin", "*"); s.send_header("Content-Length", "2"); s.end_headers(); s.wfile.write(b"ok"); return
        if s.path == "/chk/dead": return s.out(200, {"ok": True, "v": 1, "ts": 1, "dead": []})
        if s.path == "/status": FP["status"] += 1; return s.out(200, {"version": "4.20.0", "missing": [], "vod": FP["vod"], "spool": {"on": True, "ok": True}})
        if s.path.startswith("/vod/hold"): FP["holds"] += 1; return s.out(200, {"ok": True, "held": True, "vod": FP["vod"]})
        if s.path.startswith("/series/") or s.path.startswith("/movie/"):
            s.send_response(200); s.send_header("Content-Type", "video/mp4"); s.send_header("Access-Control-Allow-Origin", "*"); s.send_header("Content-Length", "0"); s.end_headers(); return
        s.out(404, {})
    def do_POST(s): s.rfile.read(int(s.headers.get("Content-Length") or 0)); s.out(200, {"ok": True})
socketserver.ThreadingTCPServer.allow_reuse_address = True
pxs = socketserver.ThreadingTCPServer(("127.0.0.1", 9944), PXH); threading.Thread(target=pxs.serve_forever, daemon=True).start()
FAKE = open(os.path.join(ROOT, "tests", "tpb.py"), encoding="utf-8").read().split("FAKE = r'''")[1].split("'''")[0]
# provider series info like the real one for Seinfeld: generic "DSTV - S05E02" titles, some without plots
def sein_eps():
    eps = {}
    for s_ in (4, 5):
        eps[str(s_)] = [{"id": "9%d%02d" % (s_, i + 1), "episode_num": i + 1, "title": "DSTV - S%02dE%02d" % (s_, i + 1), "container_extension": "mkv",
                         "info": {"duration": "00:23:00", **({"plot": "Jerry and George look for Kramer in Hollywood."} if (s_, i) == (4, 0) else {})}} for i in range(12)]
    return {"info": {"plot": "A stand-up comedian and his three offbeat friends weather the pitfalls and payoffs of life in New York City in the '90s. It's a show about nothing.", "genre": "Comedy", "cast": "Jerry Seinfeld, Julia Louis-Dreyfus, Michael Richards, Jason Alexander", "director": "", "releaseDate": "1989-07-05", "rating": "8.3", "tmdb": "1400", "backdrop_path": ["http://bd.local/sein.jpg"]}, "episodes": eps}
calls = {"tvm": 0, "cm": 0}
def route_meta(route):
    u = route.request.url
    if "api.tvmaze.com" in u:
        calls["tvm"] += 1
        body = FX["tvm_search"] if "/search/shows" in u and "seinfeld" in u.lower() else FX["tvm_show"] if "/shows/530" in u else []
        return route.fulfill(status=200, content_type="application/json", headers={"Access-Control-Allow-Origin": "*"}, body=json.dumps(body))
    if "v3-cinemeta.strem.io" in u:
        calls["cm"] += 1
        body = FX["cm_series"] if "tt0098904" in u else FX["cm_movie"] if "tt0113277" in u else FX["cm_search_heat"] if "search=Heat" in u else {"metas": []}
        return route.fulfill(status=200, content_type="application/json", headers={"Access-Control-Allow-Origin": "*"}, body=json.dumps(body))
    if "bd.local" in u: return route.fulfill(status=200, content_type="image/jpeg", body=BD)
    return route.fulfill(status=404, body="")
def route_api(route):
    u = route.request.url
    if "get_series_info" in u and "series_id=9500" in u: return route.fulfill(status=200, content_type="application/json", headers={"Access-Control-Allow-Origin": "*"}, body=json.dumps(sein_eps()))
    if "get_vod_info" in u and "vod_id=7700" in u:
        return route.fulfill(status=200, content_type="application/json", headers={"Access-Control-Allow-Origin": "*"}, body=json.dumps({"info": {"plot": "Hunters and their prey - Neil and his professional criminal crew hunt to score big money targets (banks, vaults, armored cars) and are, in turn, hunted by Lt. Vincent Hanna and his team of cops in the Robbery/Homicide police division.", "genre": "Crime, Drama, Action", "cast": "Al Pacino, Robert De Niro, Val Kilmer, Jon Voight", "director": "Michael Mann", "duration": "02:50:00", "releasedate": "1995-12-15", "tmdb_id": "949", "rating": 7.9, "age": "R", "backdrop_path": ["http://bd.local/heat.jpg"]}}))
    return route.continue_()
ok = True
def chk(name, cond, info=""):
    global ok; ok = ok and bool(cond); print(("PASS " if cond else "FAIL ") + name, str(info)[:400], flush=True)
SEIN = '{t:"series",id:9500,n:"Seinfeld",y:"1989",ic:"http://bd.local/sein.jpg",bd:"http://bd.local/sein.jpg",r:8.3,tm:"1400",genre:"Comedy"}'
HEAT = '{t:"movies",id:7700,n:"Heat",y:"1995",ic:"http://bd.local/heat.jpg",ext:"mkv"}'

try:
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=os.environ.get("CHROME", "/usr/bin/google-chrome")); pg = b.new_page(viewport={"width": 1920, "height": 1080})
        sl = lambda x: pg.wait_for_timeout(int(x * 1000)); errs = []; pg.on("pageerror", lambda e: errs.append(str(e))); pg.add_init_script(FAKE)
        pg.route(re.compile(r"https?://(api\.tvmaze\.com|v3-cinemeta\.strem\.io|bd\.local)/.*"), route_meta)
        pg.route(re.compile(r".*player_api\.php.*"), route_api)
        pg.goto("http://127.0.0.1:8099/index.html"); ev = pg.evaluate
        ev('''()=>{localStorage.clear();localStorage.setItem("nf_intro","0");localStorage.setItem("nf_mini","0");localStorage.setItem("nf_profiles",JSON.stringify({list:[{id:"p1",name:"Nick",av:3}],last:"p1",seq:1}));localStorage.setItem("nf_proxy",JSON.stringify({on:true,url:"http://127.0.0.1:9944"}));}''')
        pg.reload(); sl(7)
        ev("()=>{if(OV.stack.indexOf(WH)>=0)chooseProfile('p1')}"); sl(1.5)
        chk("profile chosen, home showing", ev("()=>OV.stack.indexOf(WH)<0"))
        ev("(s)=>{window.__s=eval('('+s+')');openDetails(window.__s)}", SEIN); sl(3)
        ev("()=>{var i=epIndex(5,2);playFlat(i,0)}"); sl(3)
        ev("()=>webapis.avplay.seekTo(431000)"); sl(0.3)
        st = lambda: ev("()=>[webapis.avplay.getState(),SC.paused,!!(SC.el&&SC.el.style.display!=='none'&&SC.el.classList.contains('sc-pz')),NF423.res.on,P.open]")
        chk("episode playing", st()[0] == "PLAYING" and st()[4], st())
        # ---- 1a. the stuck menu: pause menu gets drawn while a reserve has the player paused, then the reserve ends ----
        FP["vod"]["state"] = "paced"; FP["vod"]["ahead_s"] = 3.0
        ev("()=>n3Reserve('paced')"); sl(0.4)
        chk("reserve build pauses the player and shows the reserve screen, no pause menu", st()[:4] == ["PAUSED", False, False, True], st())
        ev("()=>{scPauseSync()}"); sl(0.3)
        chk("a pause-sync during the reserve does not raise the pause menu (4.24.1 raised it)", st()[1] is False, st())
        ev("()=>{SC.paused=true;scDraw()}"); sl(0.2)   # force the 4.24.1 state: pause menu up under the reserve
        FP["vod"]["state"] = "full"; FP["vod"]["ahead_s"] = 1420.0
        ev("()=>n3ResDone(false)"); sl(1.2)
        s1 = st()
        chk("reserve ends -> playback resumes and the pause menu disappears", s1[0] == "PLAYING" and s1[1] is False and s1[2] is False and s1[3] is False and s1[4], s1)
        pg.screenshot(path=SHOTS + "/t4242_after_reserve.png")
        # ---- 1b. BACK on a stale pause menu only dismisses it ----
        ev("()=>{SC.paused=true;scDraw()}")
        pg.keyboard.press("Escape"); sl(0.5)
        chk("BACK on a stale pause menu (player playing) dismisses it and stays in the show", st()[1] is False and st()[4] is True, st())
        # ---- 1c. Play/Pause during a reserve = play now ----
        FP["vod"]["state"] = "paced"; FP["vod"]["ahead_s"] = 3.0
        ev("()=>{NF423.res.lastAuto=0;n3Reserve('paced')}"); sl(0.3)
        chk("second reserve running", st()[3] is True, st())
        ev("()=>document.dispatchEvent(new KeyboardEvent('keydown',{keyCode:10252,which:10252,bubbles:true}))"); sl(1.0)
        s2 = st(); FP["vod"]["state"] = "full"; FP["vod"]["ahead_s"] = 1420.0
        chk("Play/Pause during a reserve plays now: reserve closed, playing, no pause menu", s2[0] == "PLAYING" and s2[1] is False and s2[3] is False, s2)
        # ---- 1d. real pause still works; BACK on a real pause still exits as before ----
        ev("()=>playerKey('enter')"); sl(1.0)
        chk("OK pauses: pause menu shows", st()[:3] == ["PAUSED", True, True], st())
        sl(1.2)
        chk("watchdog leaves a real pause alone", st()[:3] == ["PAUSED", True, True], st())
        # ---- 1e. buffer screen open, then playback resumes underneath -> both close ----
        pg.keyboard.press("ArrowUp"); sl(0.2); pg.keyboard.press("ArrowUp"); sl(0.2); pg.keyboard.press("Enter"); sl(0.8)
        chk("UP UP OK opens the buffer screen while paused", ev("()=>BV.open"))
        ev("()=>webapis.avplay.play()"); sl(1.0)
        chk("playback resumes underneath -> buffer screen and pause menu close", ev("()=>[BV.open,SC.paused,document.body.classList.contains('n4bv')]") == [False, False, False] and st()[2] is False, ev("()=>[BV.open,SC.paused]"))
        ev("()=>playerKey('enter')"); sl(0.8)
        pg.keyboard.press("Escape"); sl(0.6)
        chk("BACK on a real pause still leaves the player (unchanged)", ev("()=>P.open") is False)
        ev("()=>{if(D.open)closeDetails()}"); sl(0.3)
        # ---- 2. rotating sting before shows ----
        pk = ev("()=>{localStorage.removeItem('nf_intro_style');var out=[],rep=0,last=null;for(var i=0;i<400;i++){var v=n6MiniPick();if(v===last)rep++;last=v;out.push(v)}var c={};out.forEach(function(v){c[v]=(c[v]||0)+1});return [rep,Object.keys(c).length]}")
        chk("sting pick: never the same twice in a row, all 21 themes used (4.26: 11 + 10 new)", pk == [0, 21], pk)
        ev("()=>localStorage.setItem('nf_intro_style','film')")
        chk("a pinned theme is used for the sting too", ev("()=>[n6MiniPick(),n6MiniPick()]") == ["film", "film"])
        ev("()=>{localStorage.removeItem('nf_intro_style');localStorage.setItem('nf_mini','1')}")
        seen = []
        for i in range(4):
            ev("()=>{openDetails(window.__s)}"); sl(2.5)
            ev("()=>{var i=epIndex(5,1+%d);playFlat(i,0)}" % i); sl(0.9)
            info = ev("()=>{var e=document.querySelector('#intro.n6-mini');return e?[e.getAttribute('data-mini'),getComputedStyle(e).display,getComputedStyle(e).zIndex,document.body.classList.contains('playing'),e.querySelectorAll('*').length]:null}")
            if i == 1: pg.screenshot(path=SHOTS + "/t4242_sting.png")
            seen.append(info); sl(2.2)
            gone = ev("()=>!document.querySelector('#intro.n6-mini')&&!NFM.on")
            ev("()=>closePlayer()"); sl(0.3); ev("()=>{if(D.open)closeDetails()}"); sl(0.3)
            chk("sting %d shows a themed intro over the starting episode, then goes away" % (i + 1), info and info[1] == "block" and info[2] == "600" and info[3] and info[4] >= 1 and gone, info)
        chk("consecutive stings differ", all(seen[i] and seen[i + 1] and seen[i][0] != seen[i + 1][0] for i in range(3)), [x and x[0] for x in seen])
        chk("launch intro still shuffles without repeats", ev("()=>{localStorage.removeItem('nf_intro_style');var r=0,l=null;for(var i=0;i<200;i++){var v=introPick();if(v===l)r++;l=v}return r}") == 0)
        chk("no page errors", not errs, errs[:3])
        b.close()
finally:
    pxs.shutdown(); mock.terminate()
print("ALL PASS" if ok else "SOME FAILED"); sys.exit(0 if ok else 1)
