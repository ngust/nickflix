"""4.24.1: series episodes when the provider's get_series_info answers {} (Dec 14, 2026 outage on the real account):
retry, last good episode list cached per show (nf_si5), plain note + Retry + Resume from the saved episode + TVmaze guide,
background retry; provider show names like "Seinfeld (US)_msub" match TVmaze; real episode title on the pause screen for an
episode started from Continue Watching (no details page open); Buffer screen hint and tank alignment.
Run: python3 tests/t4241.py (from the repo root). Network is not used."""
import json, os, re, subprocess, sys, threading, time, http.server, socketserver
from playwright.sync_api import sync_playwright
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); OUT = "/tmp/nf_t4241"; SHOTS = os.environ.get("NF_SHOTS", "/tmp")
os.makedirs(OUT, exist_ok=True); os.makedirs(SHOTS, exist_ok=True)
cfg = open(os.path.join(ROOT, "tests", "config.test.js")).read().replace("extraOrigins: []", 'extraOrigins: [], proxyUrls: ["http://127.0.0.1:9944"]')
open(OUT + "/config4241.js", "w").write(cfg)
subprocess.check_call([sys.executable, ROOT + "/tools/build.py", "--config", OUT + "/config4241.js", "--out", OUT + "/dist"], stdout=subprocess.DEVNULL)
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
MODE = {"si": "empty", "calls": 0}
def route_api(route):
    u = route.request.url
    if "get_series_info" in u:
        MODE["calls"] += 1
        good = MODE["si"] == "good" and ("series_id=9500" in u or "series_id=3164" in u)
        return route.fulfill(status=200, content_type="application/json", headers={"Access-Control-Allow-Origin": "*"}, body=json.dumps(sein_eps() if good else {}))
    if False: return route.fulfill(status=200, content_type="application/json", headers={"Access-Control-Allow-Origin": "*"}, body=json.dumps(sein_eps()))
    if "get_vod_info" in u and "vod_id=7700" in u:
        return route.fulfill(status=200, content_type="application/json", headers={"Access-Control-Allow-Origin": "*"}, body=json.dumps({"info": {"plot": "Hunters and their prey - Neil and his professional criminal crew hunt to score big money targets (banks, vaults, armored cars) and are, in turn, hunted by Lt. Vincent Hanna and his team of cops in the Robbery/Homicide police division.", "genre": "Crime, Drama, Action", "cast": "Al Pacino, Robert De Niro, Val Kilmer, Jon Voight", "director": "Michael Mann", "duration": "02:50:00", "releasedate": "1995-12-15", "tmdb_id": "949", "rating": 7.9, "age": "R", "backdrop_path": ["http://bd.local/heat.jpg"]}}))
    return route.continue_()
ok = True
def chk(name, cond, info=""):
    global ok; ok = ok and bool(cond); print(("PASS " if cond else "FAIL ") + name, str(info)[:400], flush=True)
SEIN = '{t:"series",id:9500,n:"Seinfeld",y:"1989",ic:"http://bd.local/sein.jpg",bd:"http://bd.local/sein.jpg",r:8.3,tm:"1400",genre:"Comedy"}'
HEAT = '{t:"movies",id:7700,n:"Heat",y:"1995",ic:"http://bd.local/heat.jpg",ext:"mkv"}'

SEIN2 = '{t:"series",id:3164,n:"Seinfeld (US)_msub",y:"1989",ic:"http://bd.local/sein.jpg",r:8,tm:"1400"}'
try:
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=os.environ.get("CHROME", "/usr/bin/google-chrome")); pg = b.new_page(viewport={"width": 1920, "height": 1080})
        sl = lambda x: pg.wait_for_timeout(int(x * 1000)); errs = []; pg.on("pageerror", lambda e: errs.append(str(e))); pg.add_init_script(FAKE)
        pg.route(re.compile(r"https?://(api\.tvmaze\.com|v3-cinemeta\.strem\.io|bd\.local)/.*"), route_meta)
        pg.route(re.compile(r".*player_api\.php.*"), route_api)
        pg.goto("http://127.0.0.1:8099/index.html"); ev = pg.evaluate
        ev('''()=>{localStorage.clear();localStorage.setItem("nf_intro","0");localStorage.setItem("nf_profiles",JSON.stringify({list:[{id:"p1",name:"Nick",av:3}],last:"p1",seq:1}));localStorage.setItem("nf_proxy",JSON.stringify({on:true,url:"http://127.0.0.1:9944"}));}''')
        pg.reload(); sl(7)
        ev("()=>{if(OV.stack.indexOf(WH)>=0)chooseProfile('p1')}"); sl(1.5)
        chk("profile chosen, home showing", ev("()=>OV.stack.indexOf(WH)<0"))
        chk("provider show names match TVmaze names", ev("()=>[n4ShowName('Seinfeld (US)_msub'),n4ShowName('The Office (2005) VP'),n4ShowName('Friends (US)'),n4ShowName('Making of: The Last of Us (2023) MX'),n4ShowName('Seinfeld')]") == ["Seinfeld", "The Office", "Friends", "Making of: The Last of Us", "Seinfeld"])
        # ---- the bug: provider answers {} for get_series_info, nothing cached ----
        MODE["si"] = "empty"; c0 = MODE["calls"]
        ev("(s)=>{window.__s=eval('('+s+')');PD.pos[itemKey(window.__s)]={t:65000,d:1380000,ts:Date.now(),ep:{s:5,e:2,id:'9502',ext:'mkv',title:'DSTV - S05E02'},it:window.__s};openDetails(window.__s)}", SEIN); sl(4)
        st = ev("()=>[D.loaded,D.seasons.length,document.querySelectorAll('#d-body .ep').length,(document.querySelector('#d-body .n5-note')||{}).innerText||'',D.ln.lines[0].items[0].textContent]")
        chk("provider {}: get_series_info asked again (one quick retry)", MODE["calls"] - c0 >= 2, MODE["calls"] - c0)
        chk("provider {}: page says the episode list is unavailable from the provider (was a blank page in 4.24.0)", st[0] and st[1] == 0 and "Episode list unavailable" in st[3] and "provider" in st[3], st)
        chk("provider {}: Resume S5:E2 offered from the saved episode instead of a dead 'Play first episode'", st[4].startswith("\u25B6\u00a0 Resume S5:E2"), st[4])
        gd = ev("()=>Array.prototype.map.call(document.querySelectorAll('#d-body .n5-gep .et'),function(e){return e.textContent})")
        chk("provider {}: TVmaze episode guide shown for the saved season (S5 incl. The Puffy Shirt)", len(gd) >= 10 and "The Puffy Shirt" in gd, gd[:4])
        chk("provider {}: Retry button and guide rows are reachable with the remote", ev("()=>{detailsKey('down');var a=D.ln.lines[D.ln.li].items[0].className;detailsKey('down');detailsKey('down');return [a,D.ln.lines[D.ln.li].items[0].className]}")[0].find("n5-retry") >= 0)
        pg.screenshot(path=SHOTS + "/t4241_provider_empty.png")
        ev("()=>{D.ln.li=0;D.ln.ci=0;lnFocus(D.ln);detailsKey('enter')}"); sl(2)
        chk("Resume plays the saved episode by id without the episode list", ev("()=>[P.open,P.ep&&P.ep.id,String(P.urls[0]).indexOf('/series/')>=0&&String(P.urls[0]).indexOf('9502.mkv')>=0]") == [True, "9502", True], ev("()=>[P.open,P.urls]"))
        ev("()=>closePlayer()"); sl(0.5)
        # ---- provider back: Retry fills the list, the list is cached ----
        ev("()=>{if(!D.open)openDetails(window.__s)}"); sl(3)
        MODE["si"] = "good"; ev("()=>n5Retry(D.item,true)"); sl(3)
        st = ev("()=>[D.seasons.length,D.flat.length,document.querySelectorAll('#d-body .ep').length,!!document.querySelector('#d-body .n5-note:not(.n5-soft)')]")
        chk("provider recovers: Retry loads the real episode list (2 seasons, 24 episodes), note gone", st[0] == 2 and st[1] == 24 and st[2] >= 12 and not st[3], st)
        chk("good episode list cached (nf_si5)", '"9502"' in (ev("()=>localStorage.getItem('nf_si5')") or ""))
        ev("()=>closeDetails()"); sl(0.4)
        # ---- provider {} again: cached list is used ----
        MODE["si"] = "empty"
        ev("()=>openDetails(window.__s)"); sl(4.5)
        st = ev("()=>[D.seasons.length,D.flat.length,document.querySelectorAll('#d-body .ep').length,(document.querySelector('#d-body .n5-note')||{}).innerText||'']")
        chk("provider {} again: episodes still listed from the saved copy, with a small note", st[0] == 2 and st[1] == 24 and st[2] >= 12 and "saved" in st[3], st)
        eps = ev("()=>Array.prototype.map.call(document.querySelectorAll('#d-body .ep .et'),function(e){return e.textContent})")
        chk("cached episodes still get real titles", "The Puffy Shirt" in eps, eps[:3])
        pg.screenshot(path=SHOTS + "/t4241_cached_list.png")
        ev("()=>closeDetails()"); sl(0.4)
        # ---- enrichment failure never hides the provider list ----
        MODE["si"] = "good"
        ev("()=>{window.__n4s=n4Show;n4Show=function(){throw new Error('tvmaze down')};localStorage.removeItem('nf_si5');openDetails(window.__s)}"); sl(3)
        chk("TVmaze failing (throws) still shows the provider episode list", ev("()=>document.querySelectorAll('#d-body .ep').length") >= 12, ev("()=>document.querySelectorAll('#d-body .ep').length"))
        ev("()=>{n4Show=window.__n4s;closeDetails()}"); sl(0.4)
        # ---- pause screen for an episode started from Continue Watching (no details page) ----
        ev("(s)=>{var it=eval('('+s+')');it._resume={t:431000,d:1380000,ep:{s:5,e:2,id:'9502',ext:'mkv',title:'DSTV - S05E02'}};resumeItem(it)}", SEIN2); sl(4)
        ev("()=>{var s=document.createElement('style');s.textContent='object,embed{visibility:hidden!important}#nf-fakevid{position:fixed;inset:0;z-index:55;background:url(http://bd.local/sein.jpg) center/cover}';document.head.appendChild(s);var d=document.createElement('div');d.id='nf-fakevid';document.getElementById('player').appendChild(d)}")
        ev("()=>playerKey('enter')"); sl(1.6)
        pz = ev("()=>[SC.paused,D.open,document.querySelector('#nf-scrub .n4-show').textContent,document.querySelector('#nf-scrub .n4-ep').textContent]")
        chk("pause screen (started from Continue Watching): 'Seinfeld', 'S5:E2 \u00b7 The Puffy Shirt'", pz[0] and not pz[1] and pz[2] == "Seinfeld" and pz[3] == "S5:E2  \u00b7  The Puffy Shirt", pz)
        chk("Buffer screen chip is the concise 4.30 chip", ev("()=>document.querySelector('#nf-scrub .n4-bc').innerText").strip().endswith("Buffer"))
        pg.keyboard.press("ArrowUp"); sl(0.3)
        chk("Subtitles chip (first UP) points on to the Buffer screen", "buffer screen" in ev("()=>document.querySelector('#nf-scrub .sb-ccs').textContent"))
        pg.keyboard.press("ArrowUp"); sl(0.3); pg.keyboard.press("Enter"); sl(2)
        tk = ev("()=>Array.prototype.map.call(document.querySelectorAll('#nfbuf .tk'),function(e){return Math.round(e.getBoundingClientRect().left)})")
        g = ev("()=>{var g=document.querySelector('#nfbuf .n430g');if(!g)return null;var b=g.querySelector('.n430g-body').getBoundingClientRect(),c=g.querySelector('.n430g-cap').getBoundingClientRect(),p=g.querySelector('.n430g-pct').getBoundingClientRect();return [Math.abs((b.left+b.right)/2-(c.left+c.right)/2),Math.abs((b.left+b.right)/2-(p.left+p.right)/2),getComputedStyle(g).display]}")
        chk("UP UP OK opens the Buffer screen; CSS reserve gauge centred (cap, body, % aligned)", ev("()=>BV.open") and g and g[0] <= 1 and g[1] <= 1 and g[2] != "none", g)
        pg.screenshot(path=SHOTS + "/t4241_bufscreen.png")
        pg.keyboard.press("Escape"); sl(0.4)
        chk("BACK closes it, still paused", ev("()=>[BV.open,P.open,webapis.avplay.getState()]") == [False, True, "PAUSED"])
        ev("()=>closePlayer()"); sl(0.3)
        chk("no page errors", not errs, errs[:3])
        b.close()
finally:
    pxs.shutdown(); mock.terminate()
print("ALL PASS" if ok else "SOME FAILED"); sys.exit(0 if ok else 1)
