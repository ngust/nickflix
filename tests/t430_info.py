"""4.30.0: Details / More Info redesign - IMDb first, Rotten Tomatoes / Metacritic, Reviews & Reception (Wikipedia),
cast face shots (Wikipedia for missing photos), Trailer button + overlay. Run: python3 tests/t430_info.py"""
import json, os, re, subprocess, sys, threading, time, http.server, socketserver, urllib.parse
from playwright.sync_api import sync_playwright
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); OUT = "/tmp/nf_t430i"; SHOTS = os.environ.get("NF_SHOTS", "/tmp")
os.makedirs(OUT, exist_ok=True); os.makedirs(SHOTS, exist_ok=True)
cfg = open(os.path.join(ROOT, "tests", "config.test.js")).read().replace("extraOrigins: []", 'extraOrigins: [], proxyUrls: ["http://127.0.0.1:9944"]')
open(OUT + "/config.js", "w").write(cfg)
subprocess.check_call([sys.executable, ROOT + "/tools/build.py", "--config", OUT + "/config.js", "--out", OUT + "/dist"], stdout=subprocess.DEVNULL)
subprocess.call("pkill -f tools/mock.py", shell=True); time.sleep(0.5)
mock = subprocess.Popen([sys.executable, ROOT + "/tools/mock.py"], env=dict(os.environ, NF_APP=OUT + "/dist/app"), stdout=subprocess.DEVNULL, stderr=subprocess.STDOUT); time.sleep(1.5)
FX = json.load(open(os.path.join(ROOT, "tests", "t424_meta.json")))
try:
    from PIL import Image
    Image.new("RGB", (300, 450), (90, 60, 70)).save(OUT + "/bd.jpg")
    Image.new("RGB", (200, 200), (200, 170, 120)).save(OUT + "/face.jpg")
except Exception:
    open(OUT + "/bd.jpg", "wb").write(b""); open(OUT + "/face.jpg", "wb").write(b"")
BD = open(OUT + "/bd.jpg", "rb").read(); FACE = open(OUT + "/face.jpg", "rb").read()
class PXH(http.server.BaseHTTPRequestHandler):
    def log_message(s, *a): pass
    def out(s, code, obj):
        b = json.dumps(obj).encode(); s.send_response(code); s.send_header("Content-Type", "application/json"); s.send_header("Access-Control-Allow-Origin", "*")
        s.send_header("Content-Length", str(len(b))); s.end_headers(); s.wfile.write(b)
    def do_OPTIONS(s): s.out(204, {})
    def do_GET(s):
        if s.path == "/health": s.send_response(200); s.send_header("Access-Control-Allow-Origin", "*"); s.send_header("Content-Length", "2"); s.end_headers(); s.wfile.write(b"ok"); return
        if s.path == "/chk/dead": return s.out(200, {"ok": True, "v": 1, "ts": 1, "dead": []})
        if s.path == "/status": return s.out(200, {"version": "4.20.0", "missing": [], "vod": {}})
        if s.path.startswith("/series/") or s.path.startswith("/movie/"):
            s.send_response(200); s.send_header("Content-Type", "video/mp4"); s.send_header("Access-Control-Allow-Origin", "*"); s.send_header("Content-Length", "0"); s.end_headers(); return
        s.out(404, {})
    def do_POST(s): s.rfile.read(int(s.headers.get("Content-Length") or 0)); s.out(200, {"ok": True})
socketserver.ThreadingTCPServer.allow_reuse_address = True
pxs = socketserver.ThreadingTCPServer(("127.0.0.1", 9944), PXH); threading.Thread(target=pxs.serve_forever, daemon=True).start()
FAKE = open(os.path.join(ROOT, "tests", "tpb.py"), encoding="utf-8").read().split("FAKE = r'''")[1].split("'''")[0]

HEAT_TXT = ("Heat (1995 film)\n\n== Critical response ==\nOn Rotten Tomatoes, the film holds an approval rating of 83% based on 86 reviews, with an average rating of 7.60/10. "
            "The website's critics consensus reads: \"Though Al Pacino and Robert De Niro share but two scenes together, Heat is an engrossing crime drama that draws viewers into the complex lives of its characters.\" "
            "Metacritic, which uses a weighted average, assigned the film a score of 76 out of 100, based on 22 critics, indicating \"generally favorable reviews\".\n\n== Home media ==\n")
SEIN_TXT = "== Reception ==\nSeinfeld has received widespread acclaim from critics and is frequently ranked among the greatest television series of all time.\n"
WIKI = {
  "Heat": ("Heat", "1995 film by Michael Mann", HEAT_TXT),
  "Seinfeld": ("Seinfeld", "American television sitcom (1989-1998)", SEIN_TXT),
}
calls = {"wiki": 0, "face": 0, "cm": 0}
def route_meta(route):
    u = route.request.url
    if "api.tvmaze.com" in u:
        body = FX["tvm_search"] if "/search/shows" in u and "seinfeld" in u.lower() else FX["tvm_show"] if "/shows/530" in u else []
        return route.fulfill(status=200, content_type="application/json", headers={"Access-Control-Allow-Origin": "*"}, body=json.dumps(body))
    if "v3-cinemeta.strem.io" in u:
        calls["cm"] += 1
        body = FX["cm_series"] if "tt0098904" in u else FX["cm_movie"] if "tt0113277" in u else FX["cm_search_heat"] if "search=Heat" in u else {"metas": []}
        return route.fulfill(status=200, content_type="application/json", headers={"Access-Control-Allow-Origin": "*"}, body=json.dumps(body))
    if "wikipedia.org" in u:
        q = urllib.parse.parse_qs(urllib.parse.urlparse(u).query)
        if "/api/rest_v1/page/summary/" in u:
            calls["face"] += 1
            name = urllib.parse.unquote(u.split("/summary/")[1]).replace("_", " ")
            if name in ("Al Pacino", "Robert De Niro", "Val Kilmer"):
                return route.fulfill(status=200, content_type="application/json", headers={"Access-Control-Allow-Origin": "*"},
                    body=json.dumps({"type": "standard", "title": name, "description": "American actor", "thumbnail": {"source": "http://bd.local/face.jpg"}}))
            return route.fulfill(status=404, content_type="application/json", headers={"Access-Control-Allow-Origin": "*"}, body="{}")
        calls["wiki"] += 1
        if q.get("list") == ["search"]:
            term = q.get("srsearch", [""])[0]
            res = [{"title": v[0]} for k, v in WIKI.items() if term.lower().startswith(k.lower())]
            return route.fulfill(status=200, content_type="application/json", headers={"Access-Control-Allow-Origin": "*"}, body=json.dumps({"query": {"search": res}}))
        titles = q.get("titles", [""])[0].split("|")
        pages = {}
        for i, t in enumerate(titles):
            hit = [v for v in WIKI.values() if v[0] == t]
            pg = {"pageid": i + 1, "title": t}
            if hit:
                pg["pageprops"] = {"wikibase-shortdesc": hit[0][1]}
                if "extracts" in q.get("prop", [""])[0]: pg["extract"] = hit[0][2]
            else: pg["missing"] = ""
            pages[str(i + 1)] = pg
        return route.fulfill(status=200, content_type="application/json", headers={"Access-Control-Allow-Origin": "*"}, body=json.dumps({"query": {"pages": pages}}))
    if "youtube" in u:
        return route.fulfill(status=200, content_type="text/html", body="<html><body>embed</body></html>")
    if "bd.local" in u:
        return route.fulfill(status=200, content_type="image/jpeg", body=FACE if "face" in u else BD)
    return route.fulfill(status=404, body="")
ok = True
def chk(name, cond, info=""):
    global ok; ok = ok and bool(cond); print(("PASS " if cond else "FAIL ") + name, str(info)[:400], flush=True)
SEIN = '{t:"series",id:9500,n:"Seinfeld",y:"1989",ic:"http://bd.local/sein.jpg",bd:"http://bd.local/sein.jpg",r:8.3,tm:"1400",genre:"Comedy"}'
HEAT = '{t:"movies",id:7700,n:"Heat",y:"1995",ic:"http://bd.local/heat.jpg",bd:"http://bd.local/heat.jpg",r:7.9,tm:"949",ext:"mkv"}'
try:
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=os.environ.get("CHROME", "/usr/bin/google-chrome")); pg = b.new_page(viewport={"width": 1920, "height": 1080})
        sl = lambda x: pg.wait_for_timeout(int(x * 1000)); errs = []; pg.on("pageerror", lambda e: errs.append(str(e))); pg.add_init_script(FAKE)
        pg.route(re.compile(r"https?://(api\.tvmaze\.com|v3-cinemeta\.strem\.io|bd\.local|en\.wikipedia\.org|www\.youtube-nocookie\.com|www\.youtube\.com)/.*"), route_meta)
        pg.goto("http://127.0.0.1:8099/index.html"); ev = pg.evaluate
        ev('''()=>{localStorage.clear();localStorage.setItem("nf_intro","0");localStorage.setItem("nf_profiles",JSON.stringify({list:[{id:"p1",name:"Nick",av:3}],last:"p1",seq:1}));localStorage.setItem("nf_proxy",JSON.stringify({on:true,url:"http://127.0.0.1:9944"}));}''')
        pg.reload(); sl(7)
        ev("()=>{if(OV.stack.indexOf(WH)>=0)chooseProfile('p1')}"); sl(1.5)
        chk("profile chosen, home showing", ev("()=>OV.stack.indexOf(WH)<0"))

        # ---- movie details ----
        ev("(s)=>{window.__m=eval('('+s+')');openDetails(window.__m)}", HEAT); sl(3.5)
        row = ev("()=>D.ln.lines[0].items.map(function(b){return (b.textContent||'').trim()})")
        chk("movie details: Trailer button added before Back", any("Trailer" in x for x in row) and row[-1].endswith("Back") and row.index([x for x in row if "Trailer" in x][0]) == len(row) - 2, row)
        meta = ev("()=>document.querySelector('#details .meta').innerText")
        chk("movie details meta shows IMDb rating (not TMDB)", "IMDb" in meta and "8.3" in meta and "TMDB" not in meta, meta)
        pg.screenshot(path=SHOTS + "/t430_info_movie_details.png")
        # trailer from details
        ev("()=>{var l=D.ln.lines[0];for(var i=0;i<l.items.length;i++)if(/Trailer/.test(l.items[i].textContent)){D.ln.ci=i;lnFocus(D.ln);detailsKey('enter')}}"); sl(1)
        chk("Trailer opens the overlay with the YouTube embed", ev("()=>NF430I.trailerOpen&&/youtube-nocookie\\.com\\/embed\\/14oNcFxiVaQ/.test(document.querySelector('#nf-trailer iframe').src)"))
        pg.screenshot(path=SHOTS + "/t430_info_trailer.png")
        pg.keyboard.press("Escape"); sl(0.4)
        chk("BACK closes the trailer and stays on details", ev("()=>!NF430I.trailerOpen&&D.open&&!MI.open"))

        # ---- movie More Info ----
        ev("()=>n4MoreOpen(D.item)"); sl(4)
        mt = ev("()=>document.getElementById('nf-more').innerText")
        scores = ev("()=>Array.prototype.map.call(document.querySelectorAll('#nf-more .n430-score'),function(s){return s.innerText.replace(/\\s+/g,' ')})")
        chk("More Info (movie): score bar IMDb 8.3, Rotten Tomatoes 83%, Metacritic 76", any("IMDb" in s and "8.3" in s for s in scores) and any("Rotten Tomatoes" in s and "83%" in s for s in scores) and any("Metacritic" in s and "76" in s for s in scores), scores)
        chk("More Info (movie): no TMDB badge when IMDb is known", not any("TMDB" in s for s in scores), scores)
        chk("More Info (movie): Reviews & Reception with RT consensus", "Reviews & Reception" in mt.replace("REVIEWS & RECEPTION", "Reviews & Reception") and "engrossing crime drama" in mt, mt[:600])
        chk("More Info (movie): metadata pills (year, runtime, genres)", ev("()=>document.querySelectorAll('#nf-more .n430-pills span').length") >= 3 and "1995" in mt and ("2h 50m" in mt or "1h 52m" in mt))
        chk("More Info (movie): director, synopsis", "Michael Mann" in mt and "SYNOPSIS" in mt.upper())
        btns = ev("()=>Array.prototype.map.call(document.querySelectorAll('#nf-more .mi-b'),function(b){return b.textContent.trim()})")
        chk("More Info (movie): Play, Trailer, Back buttons", len(btns) == 3 and "Trailer" in btns[1], btns)
        faces = ev("()=>document.querySelectorAll('#nf-more .mi-c .mi-ph[style*=background-image]').length")
        chk("More Info (movie): actor face shots from Wikipedia", faces >= 3, faces)
        pg.screenshot(path=SHOTS + "/t430_info_moreinfo_movie.png")
        # D-pad: right to Trailer, enter opens trailer, back returns to More Info
        ev("()=>{MI.si=0;MI.ci=0;n4MoreKey('right')}"); sl(0.3)
        chk("RIGHT moves focus to Trailer", ev("()=>document.querySelector('#nf-more .mi-b.f').getAttribute('data-a')") == "trailer")
        ev("()=>detailsKey('enter')"); sl(0.8)
        chk("Trailer from More Info opens overlay, More Info stays open underneath", ev("()=>NF430I.trailerOpen&&MI.open"))
        ev("()=>detailsKey('back')"); sl(0.3)
        chk("BACK closes trailer, More Info still open", ev("()=>!NF430I.trailerOpen&&MI.open"))
        ev("()=>detailsKey('down')"); sl(0.4)
        chk("DOWN moves to cast", ev("()=>MI.si") == 1 and ev("()=>!!document.querySelector('#nf-more .mi-c.f')"))
        pg.screenshot(path=SHOTS + "/t430_info_moreinfo_movie_cast.png")
        ev("()=>detailsKey('back')"); sl(0.3)
        chk("BACK closes More Info", ev("()=>!MI.open&&D.open"))
        w1 = calls["wiki"]
        ev("()=>n4MoreOpen(D.item)"); sl(1.5)
        chk("reception cached: reopening More Info makes no new Wikipedia lookup", calls["wiki"] == w1 and "83%" in ev("()=>document.getElementById('nf-more').innerText"), (w1, calls["wiki"]))
        ev("()=>detailsKey('back')"); ev("()=>closeDetails()"); sl(0.3)

        # ---- show: reception without RT/MC -> no badges, reception snippet only ----
        ev("(s)=>{window.__s=eval('('+s+')');openDetails(window.__s)}", SEIN); sl(3)
        srow = ev("()=>D.ln.lines[0].items.map(function(b){return (b.textContent||'').trim()})")
        chk("show details keeps Play, Episodes, More Info, My List, Back", all(any(k in x for x in srow) for k in ["Play", "Episodes", "More Info", "My List", "Back"]), srow)
        smeta = ev("()=>document.querySelector('#details .meta').innerText")
        sl(3); smeta = ev("()=>document.querySelector('#details .meta').innerText")
        chk("show details meta shows IMDb", "IMDb" in smeta, smeta)
        pg.screenshot(path=SHOTS + "/t430_info_show_details.png")
        ev("()=>n4MoreOpen(D.item)"); sl(4)
        mt = ev("()=>document.getElementById('nf-more').innerText")
        scores = ev("()=>Array.prototype.map.call(document.querySelectorAll('#nf-more .n430-score'),function(s){return s.innerText.replace(/\\s+/g,' ')})")
        chk("More Info (show): RT/Metacritic omitted when not found", not any("Rotten" in s or "Metacritic" in s for s in scores) and any("IMDb" in s for s in scores), scores)
        chk("More Info (show): reception snippet shown from real text", "widespread acclaim" in mt, mt[:500])
        chk("More Info (show): TVmaze cast photos kept", ev("()=>document.querySelectorAll('#nf-more .mi-c .mi-ph[style*=background-image]').length") >= 3)
        pg.screenshot(path=SHOTS + "/t430_info_moreinfo_show.png")
        ev("()=>detailsKey('back')"); ev("()=>closeDetails()"); sl(0.3)

        # ---- unknown title: nothing found -> no score placeholders ----
        ev("()=>{openDetails({t:'movies',id:7799,n:'Zzqx Unknown Film',y:'2031'})}"); sl(2); ev("()=>n4MoreOpen(D.item)"); sl(2.5)
        mt = ev("()=>document.getElementById('nf-more').innerText")
        chk("unknown title: no RT / Metacritic / reception placeholders", ev("()=>MI.open") and "Zzqx" in mt and "Rotten" not in mt and "Metacritic" not in mt and "Reception" not in mt and "Trailer" not in mt, mt[:300])
        ev("()=>detailsKey('back')"); ev("()=>closeDetails()")
        chk("no page errors", not errs, errs[:3])
        b.close()
finally:
    mock.terminate(); pxs.shutdown()
print("PASS" if ok else "FAIL")
