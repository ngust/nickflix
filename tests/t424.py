"""4.24.0: drawn rating icons (centered, equal, no overlap), real episode titles + season (TVmaze fill for generic provider titles),
show info page redesign + More Info (show + movie), pause screen redesign, Buffer screen from the pause menu (read-only),
intro themes (matrix, synthwave, film, boot, arcade + the 6 older ones; Random / one / Off; previews).
Run: python3 tests/t424.py (from the repo root). Needs python3 + playwright + Chrome. Network is not used: TVmaze / Cinemeta are
served from tests/t424_meta.json. Screenshots go to $NF_SHOTS (default /tmp)."""
import json, os, re, subprocess, sys, threading, time, http.server, socketserver
from playwright.sync_api import sync_playwright
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); OUT = "/tmp/nf_t424"; SHOTS = os.environ.get("NF_SHOTS", "/tmp")
os.makedirs(OUT, exist_ok=True); os.makedirs(SHOTS, exist_ok=True)
cfg = open(os.path.join(ROOT, "tests", "config.test.js")).read().replace("extraOrigins: []", 'extraOrigins: [], proxyUrls: ["http://127.0.0.1:9944"]')
open(OUT + "/config424.js", "w").write(cfg)
subprocess.check_call([sys.executable, ROOT + "/tools/build.py", "--config", OUT + "/config424.js", "--out", OUT + "/dist"], stdout=subprocess.DEVNULL)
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
        ev('''()=>{localStorage.clear();localStorage.setItem("nf_intro","0");localStorage.setItem("nf_profiles",JSON.stringify({list:[{id:"p1",name:"Nick",av:3}],last:"p1",seq:1}));localStorage.setItem("nf_proxy",JSON.stringify({on:true,url:"http://127.0.0.1:9944"}));}''')
        pg.reload(); sl(7)
        ev("()=>{if(OV.stack.indexOf(WH)>=0)chooseProfile('p1')}"); sl(1.5)
        chk("profile chosen, home showing", ev("()=>OV.stack.indexOf(WH)<0"))
        # ---- 0. title cleaning (pure) ----
        cases = [["DSTV - S04E01", "Seinfeld", ""], ["Episode 5", "X", ""], ["S05E02", "X", ""], ["E05", "X", ""], ["Seinfeld", "Seinfeld", ""], ["Seinfeld.S05E02.720p.WEB-DL.mkv", "Seinfeld", ""],
                 ["Show - S01E01 - Pilot 0", "Show", "Pilot 0"], ["Seinfeld S05E02 The Puffy Shirt", "Seinfeld", "The Puffy Shirt"], ["The Puffy Shirt", "Seinfeld", "The Puffy Shirt"], ["5x02 - The Puffy Shirt", "Seinfeld", "The Puffy Shirt"], ["Ep 0", "Show", ""]]
        got = ev("(c)=>c.map(function(x){return n4Clean(x[0],x[1])})", cases)
        chk("generic provider titles are recognised, real ones kept", got == [c[2] for c in cases], list(zip([c[0] for c in cases], got)))
        # ---- 1+3+6. show page: rating row, episodes with real titles, redesign ----
        ev("(s)=>{window.__s=eval('('+s+')');openDetails(window.__s)}", SEIN); sl(3)
        chk("TVmaze looked up once for the show (generic titles)", calls["tvm"] >= 1, calls)
        ev("()=>{D.season='5';renderDetails('')}"); sl(0.6)
        eps = ev("()=>Array.prototype.map.call(document.querySelectorAll('#d-body .ep'),function(e){var t=e.querySelector('.et'),d=e.querySelector('.ep-desc'),n=e.querySelector('.en');return [n?n.textContent:'',t?t.textContent:'',d?d.textContent:'']})")
        chk("Seinfeld S5:E2 shows 'The Puffy Shirt' with its season, not 'DSTV - S05E02'", len(eps) == 12 and eps[1][1] == "The Puffy Shirt" and "SEASON 5" in eps[1][0] and eps[0][1] == "The Mango" and not any("DSTV" in e[1] for e in eps), eps[:3])
        chk("missing descriptions filled from TVmaze", "Kramer" in eps[1][2] or len(eps[1][2]) > 20, eps[1][2][:120])
        chk("flat list (player titles) uses the real titles", ev("()=>D.flat.filter(function(f){return f.s===5&&f.e===2})[0].title") == "The Puffy Shirt")
        ev("()=>{D.season='4';renderDetails('')}"); sl(0.3)
        e4 = ev("()=>[D.eps['4'][0]._n4t||'',epTitle(D.eps['4'][0]),n3EpPlot(D.eps['4'][0])]")
        chk("provider description kept when it has one; title still filled", e4[1] == "The Trip (1)" and e4[2].startswith("Jerry and George look for Kramer"), e4)
        chk("cached for the next visit (localStorage nf_tvm4)", "seinfeld" in (ev("()=>localStorage.getItem('nf_tvm4')") or "") and "The Puffy Shirt" in ev("()=>localStorage.getItem('nf_tvm4')"))
        ev("()=>{D.season='5';D.ln.li=0;D.ln.ci=0;renderDetails('')}"); sl(0.4)
        row = ev("""()=>{var l=D.ln.lines[0];return l.items.map(function(b){var r=b.getBoundingClientRect();return [b.className,(b.textContent||'').trim(),Math.round(r.left),Math.round(r.top),Math.round(r.width),Math.round(r.height)]})}""")
        labels = [r[1] for r in row]
        chk("button row: Play, Episodes, More Info, My List, 4 ratings, Back", any("Play" in x for x in labels[:1]) and any("Episodes" in x for x in labels) and any("More Info" in x for x in labels) and any("My List" in x for x in labels) and labels[-1].endswith("Back") and len([r for r in row if "rate" in r[0]]) == 4, labels)
        rr = [r for r in row if "rate" in r[0]]
        chk("rating buttons: same size, round (square box)", len(set((r[4], r[5]) for r in rr)) == 1 and rr[0][4] == rr[0][5], [(r[4], r[5]) for r in rr])
        cen = ev("""()=>Array.prototype.map.call(document.querySelectorAll('#d-body .btn.rate'),function(b){var r=b.getBoundingClientRect(),s=b.querySelector('svg'),q=s?s.getBoundingClientRect():null;
                    if(!q)return null;var bb=s.getBBox(),m=s.getScreenCTM();var cx=m.a*(bb.x+bb.width/2)+m.e,cy=m.d*(bb.y+bb.height/2)+m.f;return [+(cx-(r.left+r.width/2)).toFixed(2),+(cy-(r.top+r.height/2)).toFixed(2)]})""")
        chk("icons are drawn SVG and optically centred in their circles (<= 2 px)", all(c and abs(c[0]) <= 2 and abs(c[1]) <= 2 for c in cen), cen)
        back = row[-1]; last = rr[-1]
        chk("Back is on screen and does not overlap the rating capsule", back[2] >= last[2] + last[4] + 8 and back[2] + back[4] <= 1900, (last, back))
        widths = []
        for i, r in enumerate(row):
            if "rate" in r[0]:
                ev("(i)=>{D.ln.li=0;D.ln.ci=i;lnFocus(D.ln)}", i); sl(0.15)
                widths.append(ev("()=>{var l=D.ln.lines[0];var b=l.items[l.items.length-1].getBoundingClientRect();return Math.round(b.left)}"))
        chk("focusing a rating button never moves Back (label is a tooltip)", len(set(widths)) == 1 and widths[0] == back[2], widths)
        ev("()=>{var l=D.ln.lines[0];for(var i=0;i<l.items.length;i++)if(l.items[i]._rv===2){D.ln.ci=i;lnFocus(D.ln)}}"); sl(0.3)
        pg.screenshot(path=SHOTS + "/t424_rating_row.png", clip={"x": 60, "y": 380, "width": 1800, "height": 330})
        ev("()=>{D.ln.li=0;D.ln.ci=0;lnFocus(D.ln)}"); sl(0.3)
        pg.screenshot(path=SHOTS + "/t424_show_page.png")
        ev("()=>{var l=D.ln.lines[0];for(var i=0;i<l.items.length;i++)if(/Episodes/.test(l.items[i].textContent)){D.ln.ci=i;lnFocus(D.ln);detailsKey('enter')}}"); sl(0.4)
        chk("Episodes button jumps to the episode list", ev("()=>D.ln.li>=1&&D.ln.lines[D.ln.li].items[0].classList.contains('ep')"), ev("()=>D.ln.li"))
        ev("()=>{detailsKey('down')}"); sl(0.4)
        pg.screenshot(path=SHOTS + "/t424_episodes.png")
        # ---- More Info: show ----
        ev("()=>{D.ln.li=0;D.ln.ci=0;lnFocus(D.ln);var l=D.ln.lines[0];for(var i=0;i<l.items.length;i++)if(/More Info/.test(l.items[i].textContent)){D.ln.ci=i;lnFocus(D.ln);detailsKey('enter')}}"); sl(2)
        mt = ev("()=>document.getElementById('nf-more').innerText")
        chk("More Info (show): plot, ratings, creators, network, years, seasons, episodes, status, cast + characters",
            (ev("()=>MI.open") and "show about nothing" in mt.lower() and "IMDb" in mt and "8.8" in mt and "TVmaze" in mt and "Larry David" in mt and "NBC" in mt and "1989" in mt and "Ended" in mt and "George Costanza" in mt and "2 seasons" in mt and "24 episodes" in mt), mt[:500])
        chk("More Info (show): cast photos", ev("()=>document.querySelectorAll('#nf-more .mi-ph[style*=background-image]').length") >= 3)
        pg.screenshot(path=SHOTS + "/t424_moreinfo_show.png")
        ev("()=>{detailsKey('down');detailsKey('right');detailsKey('right')}"); sl(0.5)
        chk("More Info is D-pad navigable (DOWN to cast, RIGHT moves)", ev("()=>[MI.si,MI.ci,document.querySelector('#nf-more .mi-c.f')?document.querySelector('#nf-more .mi-c.f').innerText:'']")[:2] == [1, 2], ev("()=>[MI.si,MI.ci]"))
        pg.screenshot(path=SHOTS + "/t424_moreinfo_show_cast.png")
        ev("()=>detailsKey('back')"); sl(0.3)
        chk("BACK closes More Info and returns to the show page", ev("()=>!MI.open&&D.open&&document.getElementById('nf-more').className==='off'"))
        # ---- More Info: movie ----
        ev("()=>closeDetails()"); sl(0.4)
        ev("(s)=>{window.__m=eval('('+s+')');openDetails(window.__m)}", HEAT); sl(2.5)
        mrow = ev("()=>D.ln.lines[0].items.map(function(b){return (b.textContent||'').trim()})")
        chk("movie page: More Info button, no Episodes", any("More Info" in x for x in mrow) and not any("Episodes" in x for x in mrow), mrow)
        pg.screenshot(path=SHOTS + "/t424_movie_page.png")
        ev("()=>n4MoreOpen(D.item)"); sl(2)
        mt = ev("()=>document.getElementById('nf-more').innerText")
        chk("More Info (movie): director, writers, cast, rating, runtime, certification, genres", "Michael Mann" in mt and "Writers" in mt and "Robert De Niro" in mt and "IMDb" in mt and "8.3" in mt and "TMDB" not in mt and "2h 50m" in mt and "R" in mt and "Crime" in mt and "1995" in mt, mt[:500])
        pg.screenshot(path=SHOTS + "/t424_moreinfo_movie.png")
        ev("()=>detailsKey('back')"); sl(0.2); ev("()=>closeDetails()"); sl(0.3)
        # More Info with nothing found anywhere
        ev("()=>{openDetails({t:'movies',id:7799,n:'Zzqx Unknown Film',y:'2031'})}"); sl(2); ev("()=>n4MoreOpen(D.item)"); sl(1.5)
        chk("More Info degrades gracefully when nothing is found", ev("()=>MI.open") and "Zzqx" in ev("()=>document.getElementById('nf-more').innerText") and not errs, errs[:2])
        ev("()=>detailsKey('back')"); ev("()=>closeDetails()"); sl(0.3)
        # ---- 2+4. pause screen + buffer screen ----
        ev("()=>openDetails(window.__s)"); sl(2.5)
        ev("()=>{var i=epIndex(5,2);playFlat(i,0)}"); sl(3)
        chk("player title uses the real episode name", "The Puffy Shirt" in ev("()=>P.title"), ev("()=>P.title"))
        ev("()=>webapis.avplay.seekTo(431000)"); sl(0.3)
        # stand-in for the video picture in headless screenshots (the AVPlay <object> renders a "plugin" placeholder here)
        ev("()=>{var s=document.createElement('style');s.textContent='object,embed{visibility:hidden!important}#nf-fakevid{position:fixed;inset:0;z-index:55;background:url(http://bd.local/sein.jpg) center/cover}';document.head.appendChild(s);var d=document.createElement('div');d.id='nf-fakevid';document.getElementById('player').appendChild(d)}")
        ev("()=>playerKey('enter')"); sl(1.4)
        pz = ev("()=>[SC.paused,document.querySelector('#nf-scrub .n4-show').textContent,document.querySelector('#nf-scrub .n4-ep').textContent,document.querySelector('#nf-scrub .sc-ps').textContent,getComputedStyle(document.querySelector('#nf-scrub .n4-top')).display,document.querySelector('#nf-scrub .n4-desc').textContent]")
        chk("pause screen: show name, 'S5:E2 \u00b7 The Puffy Shirt', time left, description", pz[0] and pz[1] == "Seinfeld" and pz[2] == "S5:E2  \u00b7  The Puffy Shirt" and "Paused" in pz[3] and pz[4] == "block" and len(pz[5]) > 20, pz)
        chk("pause screen: key hints + Buffer screen chip + CC chip shown", ev("()=>[getComputedStyle(document.querySelector('#nf-scrub .n4-keys')).display,getComputedStyle(document.querySelector('#nf-scrub .n4-bc')).display,getComputedStyle(document.querySelector('#nf-scrub .sb-cc')).display]") == ["flex", "flex", "flex"])
        pg.screenshot(path=SHOTS + "/t424_pause.png")
        st0 = ev("()=>[webapis.avplay.getState(),AVLOG.length,webapis.avplay.getCurrentTime()]"); h0 = FP["holds"]
        pg.keyboard.press("ArrowUp"); sl(0.2); pg.keyboard.press("ArrowUp"); sl(0.2)
        chk("UP UP focuses the Buffer screen chip", ev("()=>[N4.bcF,SB.ccF,document.querySelector('#nf-scrub .n4-bc').classList.contains('f')]") == [True, False, True])
        pg.keyboard.press("Enter"); sl(2.2)
        bt = ev("()=>document.getElementById('nfbuf').innerText")
        print(bt)
        chk("OK opens the buffer screen with live proxy stats", ev("()=>BV.open") and "buffer screen" in bt and "PROVIDER" in bt and "NAS spool" in bt and "reserve full" in bt and "3.1\u00D7 playback" in bt and "BACK closes" in bt, "")
        st1 = ev("()=>[webapis.avplay.getState(),AVLOG.length,webapis.avplay.getCurrentTime()]")
        chk("opening it changes nothing: still paused, no player calls, no /vod/hold (no refill)", st1[0] == "PAUSED" and st1[0] == st0[0] and st1[1] == st0[1] and FP["holds"] == h0, (st0, st1, FP["holds"] - h0))
        pg.screenshot(path=SHOTS + "/t424_bufscreen.png")
        pg.keyboard.press("Escape"); sl(0.4)
        chk("BACK closes the buffer screen, player stays open and paused", ev("()=>[BV.open,P.open,webapis.avplay.getState(),document.getElementById('nfbuf').className]") == [False, True, "PAUSED", "off"])
        ev("()=>window.dispatchEvent(new KeyboardEvent('keydown',{keyCode:406,which:406,bubbles:true}))"); sl(0.4)
        chk("BLUE key opens it directly while paused", ev("()=>BV.open"))
        pg.keyboard.press("Escape"); sl(0.3)
        ev("()=>{rpOpen();for(var i=0;i<6;i++)rpKey('right')}"); sl(0.2)
        chk("player Rate panel reaches all four choices and uses the drawn icons", ev("()=>[RP.sel,document.querySelectorAll('#nf-rate .ri4 svg').length]") == [3, 4])
        ev("()=>rpClose()"); ev("()=>closePlayer()"); sl(0.4); ev("()=>closeDetails()"); sl(0.3)
        # ---- 5. intros ----
        ev('()=>localStorage.removeItem("nf_intro_v")')
        pk = ev('()=>{var out=[],last=null,rep=0;for(var i=0;i<400;i++){var v=introPick();if(v===last)rep++;last=v;out.push(v)}var c={};out.forEach(function(v){c[v]=(c[v]||0)+1});return [rep,c]}')
        chk("random intro: never the same twice in a row, all themes used", pk[0] == 0 and len(pk[1]) == ev("()=>NFI_VARIANTS.length"), pk)
        built = {}
        for v in ev("()=>NFI_VARIANTS"):
            mt_ = ev("(v)=>introMeta(v)", v)
            ev('(v)=>{var o=document.getElementById("intro"); if(o)o.remove(); NFI.on=false; playIntro({force:true,silent:true,noEnd:true,variant:v})}', v)
            tm = max(0.45, mt_["hit"] * 0.65); sl(tm); pg.screenshot(path=SHOTS + "/t424_intro_%s_mid.png" % v)
            sl(min(mt_["len"] - 0.6, mt_["hit"] + 0.9) - tm); pg.screenshot(path=SHOTS + "/t424_intro_%s.png" % v)
            built[v] = ev('()=>{var o=document.getElementById("intro");return o?[o.className,o.querySelectorAll("*").length,!!o.querySelector("canvas")]:null}')
            ev('()=>introEnd(true)'); sl(0.4)
        chk("every intro theme builds (new ones: matrix, synthwave, film, boot, arcade)", all(built[v] and ("v-" + v) in built[v][0] and built[v][1] >= 1 for v in built) and all(v in built for v in ["matrix", "synthwave", "film", "boot", "arcade", "tunnel"]), built)
        chk("intro lengths 3-6 s", all(3 <= ev("(v)=>introMeta(v).len", v) <= 6 for v in built))
        ev('()=>{var o=document.getElementById("intro"); if(o)o.remove(); NFI.on=false; playIntro({force:true,silent:true,variant:"matrix"})}'); sl(1.0)
        pg.keyboard.press("ArrowDown"); sl(0.6)
        chk("any key skips an intro", ev("()=>!NFI.on&&!document.getElementById('intro')"))
        sa = ev("""()=>{var d=document.createElement('div');var ln=LN(d,0);stApp(d,ln);var keys=[];ln.lines.forEach(function(l){l.items.forEach(function(x){keys.push(x._key)})});return keys}""")
        chk("Settings: Intro (Random / theme / Off) row + a preview row per theme", "in:theme" in sa and "tog:intro" not in sa and len([k for k in sa if k.startswith("in:pv:")]) == len(ev("()=>NFI_VARIANTS")) and "tog:epdesc" in sa, sa)
        modes = ev("""()=>{localStorage.setItem('nf_intro','1');localStorage.removeItem('nf_intro_style');var d=document.createElement('div');var ln=LN(d,0);stApp(d,ln);var r=null;ln.lines.forEach(function(l){l.items.forEach(function(x){if(x._key==='in:theme')r=x})});
                       var out=[n4IntroMode()];for(var i=0;i<NFI_VARIANTS.length+2;i++){r._act();out.push(n4IntroMode())}return [out,localStorage.getItem('nf_intro'),introEnabled()]}""")
        chk("Intro row cycles Random -> each theme -> Off (saved; Off disables the intro)", modes[0][0] == "random" and modes[0][1] == "tunnel" and modes[0][7] == "matrix" and modes[0][22] == "off" and modes[0][23] == "random" and modes[1] == "1", modes)
        ev("()=>{localStorage.setItem('nf_intro','1');localStorage.setItem('nf_intro_style','film')}")
        chk("a picked theme always plays", ev("()=>[introPick(),introPick()]") == ["film", "film"])
        ev("()=>{localStorage.setItem('nf_intro','0');localStorage.removeItem('nf_intro_style')}")
        chk("no page errors", not errs, errs[:3])
        b.close()
finally:
    pxs.shutdown(); mock.terminate()
print("ALL PASS" if ok else "SOME FAILED"); sys.exit(0 if ok else 1)
