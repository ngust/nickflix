"""4.24.3: the pause menu always clears by itself once the show plays again after any buffer fill.
Checks: menu drawn while SC.paused is false; AVPlay state stuck at PAUSED while the clock advances; outage hold that reopens the
title with the pause menu up; older pause-and-refill end; AVPlay buffering end; P.vod false; BACK on a drawn-but-unflagged menu;
a real pause is left alone; reserve build end still clears.
Run: python3 tests/t4243.py [app-dir]   (app-dir lets the same checks run against an older build). Network is not used."""
import json, os, re, subprocess, sys, threading, time, http.server, socketserver
from playwright.sync_api import sync_playwright
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); OUT = "/tmp/nf_t4243"; SHOTS = os.environ.get("NF_SHOTS", "/tmp")
os.makedirs(OUT, exist_ok=True); os.makedirs(SHOTS, exist_ok=True)
APPDIR = sys.argv[1] if len(sys.argv) > 1 else None
cfg = open(os.path.join(ROOT, "tests", "config.test.js")).read().replace("extraOrigins: []", 'extraOrigins: [], proxyUrls: ["http://127.0.0.1:9946"]')
open(OUT + "/config4243.js", "w").write(cfg)
if not APPDIR:
    subprocess.check_call([sys.executable, ROOT + "/tools/build.py", "--config", OUT + "/config4243.js", "--out", OUT + "/dist"], stdout=subprocess.DEVNULL)
    APPDIR = OUT + "/dist/app"
subprocess.call("pkill -f 'tools/mock.py'", shell=True); time.sleep(0.5)
mock = subprocess.Popen([sys.executable, ROOT + "/tools/mock.py"], env=dict(os.environ, NF_APP=APPDIR, ), stdout=subprocess.DEVNULL, stderr=subprocess.STDOUT); time.sleep(1.5)
FP = {"vod": {"file": "/series/*/*/9503.mkv", "clients": 1, "state": "full", "ahead_s": 1420.0, "ahead_mb": 2950.0, "stored_mb": 3900.0, "ratio": 3.1, "eta_s": 0, "intake_mbps": 48.0, "bitrate_mbps": 15.5, "play_mbps": 15.5, "target_s": 1500}, "holds": 0}
class PXH(http.server.BaseHTTPRequestHandler):
    def log_message(s, *a): pass
    def out(s, code, obj):
        b = json.dumps(obj).encode(); s.send_response(code); s.send_header("Content-Type", "application/json"); s.send_header("Access-Control-Allow-Origin", "*")
        s.send_header("Content-Length", str(len(b))); s.end_headers(); s.wfile.write(b)
    def do_OPTIONS(s): s.out(204, {})
    def do_GET(s):
        if s.path == "/health": s.send_response(200); s.send_header("Access-Control-Allow-Origin", "*"); s.send_header("Content-Length", "2"); s.end_headers(); s.wfile.write(b"ok"); return
        if s.path == "/chk/dead": return s.out(200, {"ok": True, "v": 1, "ts": 1, "dead": []})
        if s.path == "/status": return s.out(200, {"version": "4.20.0", "missing": [], "vod": FP["vod"], "spool": {"on": True, "ok": True}})
        if s.path.startswith("/vod/hold"): FP["holds"] += 1; return s.out(200, {"ok": True, "held": True, "vod": FP["vod"]})
        if s.path.startswith("/series/") or s.path.startswith("/movie/"):
            s.send_response(200); s.send_header("Content-Type", "video/mp4"); s.send_header("Access-Control-Allow-Origin", "*"); s.send_header("Content-Length", "0"); s.end_headers(); return
        s.out(404, {})
    def do_POST(s): s.rfile.read(int(s.headers.get("Content-Length") or 0)); s.out(200, {"ok": True})
socketserver.ThreadingTCPServer.allow_reuse_address = True
pxs = socketserver.ThreadingTCPServer(("127.0.0.1", 9946), PXH); threading.Thread(target=pxs.serve_forever, daemon=True).start()
FX = json.load(open(os.path.join(ROOT, "tests", "t424_meta.json")))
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
BD = b""
FAKE = open(os.path.join(ROOT, "tests", "tpb.py"), encoding="utf-8").read().split("FAKE = r'''")[1].split("'''")[0]
ok = True
def chk(name, cond, info=""):
    global ok; ok = ok and bool(cond); print(("PASS " if cond else "FAIL ") + name, str(info)[:300], flush=True)
SEIN = '{t:"series",id:9500,n:"Seinfeld",y:"1989",r:8.3,tm:"1400",genre:"Comedy"}'
try:
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=os.environ.get("CHROME", "/usr/bin/google-chrome")); pg = b.new_page(viewport={"width": 1920, "height": 1080})
        sl = lambda x: pg.wait_for_timeout(int(x * 1000)); errs = []; pg.on("pageerror", lambda e: errs.append(str(e))); pg.add_init_script(FAKE)
        pg.route(re.compile(r"https?://(api\.tvmaze\.com|v3-cinemeta\.strem\.io|bd\.local)/.*"), route_meta)
        pg.route(re.compile(r".*player_api\.php.*"), route_api)
        pg.goto("http://127.0.0.1:8099/index.html"); ev = pg.evaluate
        ev('''()=>{localStorage.clear();localStorage.setItem("nf_intro","0");localStorage.setItem("nf_mini","0");localStorage.setItem("nf_profiles",JSON.stringify({list:[{id:"p1",name:"Nick",av:3}],last:"p1",seq:1}));localStorage.setItem("nf_proxy",JSON.stringify({on:true,url:"http://127.0.0.1:9946"}));}''')
        pg.reload(); sl(7)
        ev("()=>{if(OV.stack.indexOf(WH)>=0)chooseProfile('p1')}"); sl(1.5)
        menu = lambda: ev("()=>{var e=SC.el;return !!(e&&getComputedStyle(e).display!=='none'&&e.classList.contains('sc-pz')&&!e.classList.contains('sc-on'))}")
        info = lambda: ev("()=>[webapis.avplay.getState(),SC.paused,NF423.res.on,NF423.res.mode,P.open,!!NF423.hold,!!PB.rfT,P.vod]") + [menu()]
        def start():
            ev("(s)=>{window.__s=eval('('+s+')');openDetails(window.__s)}", SEIN); sl(2.5)
            ev("()=>{var i=epIndex(5,3);playFlat(i,0)}"); sl(3)
            ev("()=>webapis.avplay.seekTo(431000)"); sl(0.3)
        def stop():
            ev("()=>{if(P.open)closePlayer()}"); sl(0.4); ev("()=>{if(D.open)closeDetails()}"); sl(0.3)
        def full(): FP["vod"].update(state="full", ahead_s=1420.0)
        chk("profile chosen", ev("()=>OV.stack.indexOf(WH)<0"))
        start(); chk("episode playing", info()[0] == "PLAYING" and info()[4], info())

        # 1. the pause menu is drawn, but the flag SC.paused is false, while the show plays
        ev("()=>{SC.paused=true;scDraw()}"); print("drawn", ev("()=>{var e=SC.el;return [e.style.display,e.className,SC.paused]}")); ev("()=>{SC.paused=false}"); sl(0.05)
        chk("drawn menu with SC.paused=false is on screen (setup)", ev("()=>SC.paused") is False, "drawn as sc-pz before the flag was cleared")
        sl(1.5)
        chk("menu drawn with SC.paused=false over a playing show clears by itself", not menu() and not ev("()=>SC.paused"), info())

        # 2. AVPlay keeps reporting PAUSED although the clock advances
        ev("()=>{window.__gs=webapis.avplay.getState;}")
        ev("()=>playerKey('enter')"); sl(0.8)
        chk("real pause shows the menu", menu() and ev("()=>SC.paused"), info())
        sl(1.5)
        chk("a real pause is left alone", menu() and ev("()=>SC.paused"), info())
        ev("()=>{webapis.avplay.play(); webapis.avplay.getState=function(){return 'PAUSED'}}"); sl(2.5)
        chk("state says PAUSED but playback time advances -> menu clears", not menu() and not ev("()=>SC.paused"), info())
        ev("()=>{webapis.avplay.getState=window.__gs}")
        stop()

        # 3. outage hold reopens the title while the pause menu is up
        start(); ev("()=>playerKey('enter')"); sl(0.8)
        FP["vod"].update(state="outage", ahead_s=1.0, ahead_mb=2.0)
        ev("()=>{var l=webapis.avplay._L();l.onerror('PLAYER_ERROR_CONNECTION_FAILED')}"); sl(3)
        held = info()
        ev("()=>{SC.paused=true;scDraw()}")   # the menu is up while the hold reopens the title
        full()
        for i in range(8):
            sl(1.0)
            if info()[0] == "PLAYING" and not menu(): break
        sl(1.0)
        chk("outage hold -> title reopened and playing -> pause menu gone", held[3] == "hold" and info()[0] == "PLAYING" and not menu() and not ev("()=>SC.paused"), [held, info()])
        stop()

        # 4. older pause-and-refill (direct play) ends and playback resumes with the menu up
        start()
        ev("()=>{window.__np=n3ProxyVod;n3ProxyVod=function(){return false}}")
        ev("()=>pbRefill(PB.gen, 5)"); sl(0.4)
        chk("direct refill paused the player (setup)", ev("()=>!!PB.rfT"), info())
        ev("()=>{SC.paused=true;scDraw()}")
        for i in range(9):
            sl(1.0)
            if not ev("()=>!!PB.rfT"): break
        sl(1.5)
        chk("pause-and-refill ends -> playing -> pause menu gone", info()[0] == "PLAYING" and not ev("()=>!!PB.rfT") and not menu(), info())
        ev("()=>{n3ProxyVod=window.__np}")
        stop()

        # 5. AVPlay buffering ends while the menu is drawn over the playing show
        start()
        ev("()=>{SC.paused=true;scDraw()}"); ev("()=>{SC.paused=false}")
        ev("()=>{var l=webapis.avplay._L(); if(l.onbufferingcomplete) l.onbufferingcomplete()}"); sl(2.0)
        chk("buffering complete -> drawn menu gone", not menu(), info())
        stop()

        # 6. P.vod false
        start()
        ev("()=>{P.vod=false;SC.paused=true;scDraw()}"); sl(1.5)
        chk("P.vod false: stale pause menu over playing media clears", not menu() and not ev("()=>SC.paused"), info())
        ev("()=>{P.vod=true}")
        stop()

        # 7. BACK on a drawn menu whose flag is false only dismisses it
        start()
        ev("()=>{SC.paused=true;scDraw()}"); ev("()=>{SC.paused=false}")
        # stop the watchdog path from clearing first: press BACK right away
        pg.keyboard.press("Escape"); sl(0.6)
        chk("BACK on a stale drawn menu stays in the show", ev("()=>P.open") is True and not menu(), info())
        stop()

        # 8. reserve build end still clears the menu (4.24.2 behaviour kept)
        start()
        FP["vod"].update(state="paced", ahead_s=3.0)
        ev("()=>n3Reserve('paced')"); sl(0.4)
        ev("()=>{SC.paused=true;scDraw()}"); full()
        ev("()=>n3ResDone(false)"); sl(1.5)
        chk("reserve build ends -> pause menu gone", info()[0] == "PLAYING" and not menu() and not ev("()=>SC.paused"), info())
        # 9. real pause after all this still works and BACK still exits
        ev("()=>playerKey('enter')"); sl(1.0)
        chk("OK pauses: menu shows", menu(), info())
        pg.keyboard.press("Escape"); sl(0.6)
        chk("BACK on a real pause leaves the show", ev("()=>P.open") is False)
        chk("no page errors", not errs, errs[:3])
        b.close()
finally:
    pxs.shutdown(); mock.terminate()
print("ALL PASS" if ok else "SOME FAILED"); sys.exit(0 if ok else 1)
