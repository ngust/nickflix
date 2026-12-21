"""4.25.0: "More Like This" on the show / movie details page (button after More Info, Netflix-style poster grid,
recommendations from NickFlix's own library, OK opens the title, BACK returns to the grid, BACK again to the details page).
Run: python3 tests/t425_mlt.py (from the repo root). Needs python3 + playwright + Chrome. Network is not used: TVmaze / Cinemeta
are served from fixtures below. Screenshots go to $NF_SHOTS (default /tmp).
Ports: the mock and the fake proxy use NF_T425_PORT (default 8099) and NF_T425_PROXY (default 9955), so the test can run beside
another suite. The mock is stopped by its own PID (no global pkill)."""
import json, os, re, subprocess, sys, threading, time, http.server, socketserver, urllib.parse
from playwright.sync_api import sync_playwright
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); OUT = "/tmp/nf_t425"; SHOTS = os.environ.get("NF_SHOTS", "/tmp")
PORT = int(os.environ.get("NF_T425_PORT", "8099")); PX = int(os.environ.get("NF_T425_PROXY", "9955"))
os.makedirs(OUT, exist_ok=True); os.makedirs(SHOTS, exist_ok=True)
FXD = OUT + "/fixtures"; os.makedirs(FXD, exist_ok=True)
cfg = open(os.path.join(ROOT, "tests", "config.test.js")).read().replace("8099", str(PORT)).replace("extraOrigins: []", 'extraOrigins: [], proxyUrls: ["http://127.0.0.1:%d"]' % PX)
open(OUT + "/config425.js", "w").write(cfg)
subprocess.check_call([sys.executable, ROOT + "/tools/build.py", "--config", OUT + "/config425.js", "--out", OUT + "/dist"], stdout=subprocess.DEVNULL)
mocksrc = open(os.path.join(ROOT, "tools", "mock.py")).read().replace("8099", str(PORT))
open(OUT + "/nfmlt_mock.py", "w").write(mocksrc)

# ---- library fixtures: categories with genre names, titles with genres / cast / directors ----
VC = [("300", "EN - ACTION"), ("301", "EN - COMEDY"), ("302", "EN - DRAMA"), ("303", "EN - DOCUMENTARY"), ("304", "EN - HORROR"), ("305", "EN - NEW RELEASES")]
SC = [("400", "EN - DRAMA SERIES"), ("401", "EN - COMEDY SERIES"), ("402", "EN - DOCUSERIES"), ("403", "EN - CRIME SERIES")]
json.dump([{"category_id": c, "category_name": n} for c, n in VC], open(FXD + "/vod_cats.json", "w"))
json.dump([{"category_id": c, "category_name": n} for c, n in SC], open(FXD + "/series_cats.json", "w"))
POSTER = "http://127.0.0.1:%d/img/icon.png" % PORT
MOVIES = {  # id, name, year, rating, genre, cast, director
 "300": [(3001, "Mad Max: Fury Road", 2015, 8.1, "Action, Adventure, Science Fiction", "Tom Hardy, Charlize Theron", "George Miller"),
         (3002, "John Wick", 2014, 7.4, "Action, Thriller", "Keanu Reeves", "Chad Stahelski"),
         (3003, "Gladiator", 2000, 8.5, "Action, Drama, Adventure", "Russell Crowe", "Ridley Scott"),
         (3004, "Die Hard", 1988, 8.2, "Action, Thriller", "Bruce Willis", "John McTiernan"),
         (3005, "Mad Max: Fury Road 4K", 2015, 8.1, "Action, Adventure", "Tom Hardy", "George Miller"),
         (3006, "The Road Warrior", 1981, 7.6, "Action, Adventure", "Mel Gibson", "George Miller")],
 "301": [(3011, "Superbad", 2007, 7.6, "Comedy", "Jonah Hill, Michael Cera", "Greg Mottola"),
         (3012, "The Hangover", 2009, 7.7, "Comedy", "Bradley Cooper", "Todd Phillips"),
         (3013, "Groundhog Day", 1993, 8.0, "Comedy, Fantasy, Romance", "Bill Murray", "Harold Ramis"),
         (3014, "Step Brothers", 2008, 6.9, "Comedy", "Will Ferrell", "Adam McKay")],
 "302": [(3021, "The Shawshank Redemption", 1994, 9.3, "Drama", "Tim Robbins, Morgan Freeman", "Frank Darabont"),
         (3022, "Heat", 1995, 8.3, "Action, Crime, Drama", "Al Pacino, Robert De Niro", "Michael Mann"),
         (3023, "Heat", 1995, 8.0, "Crime, Drama", "Al Pacino", "Michael Mann"),
         (3024, "Forrest Gump", 1994, 8.8, "Drama, Romance", "Tom Hanks", "Robert Zemeckis"),
         (3025, "Collateral", 2004, 7.5, "Crime, Drama, Thriller", "Tom Cruise, Jamie Foxx", "Michael Mann")],
 "303": [(3031, "Planet Earth", 2006, 9.4, "Documentary", "", ""), (3032, "Free Solo", 2018, 8.1, "Documentary", "", ""),
         (3033, "Jiro Dreams of Sushi", 2011, 7.8, "Documentary", "", "")],
 "304": [(3041, "The Conjuring", 2013, 7.5, "Horror, Thriller", "Patrick Wilson", "James Wan"), (3042, "Hereditary", 2018, 7.3, "Horror, Drama", "Toni Collette", "Ari Aster"),
         (3043, "Get Out", 2017, 7.7, "Horror, Mystery", "Daniel Kaluuya", "Jordan Peele")],
 "305": [(3051, "Dune: Part Two", 2024, 8.5, "Science Fiction, Adventure", "Timothee Chalamet", "Denis Villeneuve"),
         (3052, "Oppenheimer", 2023, 8.3, "Drama, History", "Cillian Murphy", "Christopher Nolan"),
         (3053, "Furiosa: A Mad Max Saga", 2024, 7.6, "Action, Adventure, Science Fiction", "Anya Taylor-Joy, Chris Hemsworth", "George Miller")],
}
SHOWS = {
 "400": [(4001, "Breaking Bad", 2008, 9.5, "Drama, Crime, Thriller"), (4002, "The Crown", 2016, 8.6, "Drama, History"), (4003, "Mad Men", 2007, 8.6, "Drama")],
 "401": [(4011, "Seinfeld", 1989, 8.8, "Comedy"), (4012, "Friends", 1994, 8.5, "Comedy, Romance"), (4013, "The Office", 2005, 8.6, "Comedy")],
 "402": [(4021, "Planet Earth II", 2016, 9.4, "Documentary"), (4022, "Making a Murderer", 2015, 8.5, "Documentary, Crime")],
 "403": [(4031, "Better Call Saul", 2015, 9.0, "Crime, Drama"), (4032, "The Wire", 2002, 9.3, "Crime, Drama, Thriller"), (4033, "Fargo", 2014, 8.8, "Crime, Drama, Thriller"),
         (4034, "Breaking Bad", 2008, 9.4, "Crime, Drama")],
}
json.dump([{"name": "EN - %s (%d)" % (m[1], m[2]), "stream_id": m[0], "stream_icon": POSTER, "rating": str(m[3]), "added": "1700000000", "category_id": c, "container_extension": "mkv"}
           for c, L in MOVIES.items() for m in L], open(FXD + "/vod_streams.json", "w"))
json.dump([{"name": "EN - %s" % s[1], "series_id": s[0], "cover": POSTER, "plot": "A plot.", "genre": s[4], "releaseDate": "%d-01-01" % s[2], "rating": str(s[3]),
            "last_modified": "1700000000", "category_id": c} for c, L in SHOWS.items() for s in L], open(FXD + "/series.json", "w"))
NASV = [("Mad Max 2 The Road Warrior style", None)]
nas = []
for i, (t, y, fold) in enumerate([("Ronin.1998.1080p", 1998, "Movies"), ("Heat.1995.2160p", 1995, "Movies"), ("Sicario.2015.1080p", 2015, "Movies"),
                                  ("The.Grand.Budapest.Hotel.2014.1080p", 2014, "Movies"), ("Superbad.2007.720p", 2007, "Movies"),
                                  ("Fargo.S01E01.1080p", 2014, "Movies"), ("Fargo.S01E02.1080p", 2014, "Movies"), ("Seinfeld.S02E01.720p", 1989, "Movies"), ("The.Sopranos.S01E01.1080p", 1999, "Movies"), ("The.Sopranos.S01E02.1080p", 1999, "Movies")]):
    nas.append({"title": t, "filename": "/mnt/array1/%s/%s/%s.mkv" % (fold, t, t), "link": "http://localhost:%d/nas/disk/%d.mkv" % (PORT, i),
                "duration": "1:50:00", "contentsize": "3000000000", "resolution": "1920x1080", "modificationTime": str(1700000000 - i * 86400), "nodeType": "leaf", "objType": "V"})
json.dump(nas, open(FXD + "/nas_videos.json", "w"))
MINFO = {}
for c, L in MOVIES.items():
    for m in L: MINFO[str(m[0])] = {"plot": "%s plot." % m[1], "genre": m[4], "cast": m[5], "director": m[6], "releasedate": "%d-05-01" % m[2], "rating": str(m[3]), "backdrop_path": []}
SINFO = {}
for c, L in SHOWS.items():
    for s in L: SINFO[str(s[0])] = {"plot": "%s plot." % s[1], "genre": s[4], "releaseDate": "%d-01-01" % s[2], "rating": str(s[3])}
NASMETA = {"m:ronin1998": {"n": "Ronin", "y": 1998, "r": 7.3, "g": ["Action", "Thriller", "Crime"], "cast": "Robert De Niro", "dir": "John Frankenheimer"},
           "m:sicario2015": {"n": "Sicario", "y": 2015, "r": 7.6, "g": ["Action", "Crime", "Drama"], "cast": "Emily Blunt, Benicio Del Toro", "dir": "Denis Villeneuve"},
           "m:thegrandbudapesthotel2014": {"n": "The Grand Budapest Hotel", "y": 2014, "r": 8.1, "g": ["Comedy", "Drama"]},
           "s:sopranos": {"n": "The Sopranos", "y": 1999, "r": 9.2, "g": ["Crime", "Drama"]}}

class PXH(http.server.BaseHTTPRequestHandler):
    def log_message(s, *a): pass
    def out(s, code, obj):
        b = json.dumps(obj).encode(); s.send_response(code); s.send_header("Content-Type", "application/json"); s.send_header("Access-Control-Allow-Origin", "*")
        s.send_header("Content-Length", str(len(b))); s.end_headers(); s.wfile.write(b)
    def do_OPTIONS(s): s.out(204, {})
    def do_GET(s):
        if s.path == "/health": s.send_response(200); s.send_header("Access-Control-Allow-Origin", "*"); s.send_header("Content-Length", "2"); s.end_headers(); s.wfile.write(b"ok"); return
        if s.path == "/chk/dead": return s.out(200, {"ok": True, "v": 1, "ts": 1, "dead": []})
        if s.path == "/status": return s.out(200, {"version": "4.20.0", "missing": [], "vod": {}, "spool": {"on": True, "ok": True}})
        s.out(404, {})
    def do_POST(s): s.rfile.read(int(s.headers.get("Content-Length") or 0)); s.out(200, {"ok": True})
socketserver.ThreadingTCPServer.allow_reuse_address = True
pxs = socketserver.ThreadingTCPServer(("127.0.0.1", PX), PXH); threading.Thread(target=pxs.serve_forever, daemon=True).start()
mock = subprocess.Popen([sys.executable, OUT + "/nfmlt_mock.py"], env=dict(os.environ, NF_APP=OUT + "/dist/app", NF_FIXTURES=FXD), stdout=subprocess.DEVNULL, stderr=subprocess.STDOUT)
time.sleep(1.5)

def route_meta(route):
    u = route.request.url
    if "v3-cinemeta.strem.io" in u and "/meta/" in u:
        return route.fulfill(status=200, content_type="application/json", headers={"Access-Control-Allow-Origin": "*"}, body=json.dumps({"meta": {}}))
    return route.fulfill(status=200, content_type="application/json", headers={"Access-Control-Allow-Origin": "*"}, body=json.dumps({"metas": []} if "cinemeta" in u else []))
def route_api(route):
    u = route.request.url; q = dict(urllib.parse.parse_qsl(urllib.parse.urlparse(u).query))
    H = {"Access-Control-Allow-Origin": "*"}
    if q.get("action") == "get_vod_info" and q.get("vod_id") in MINFO:
        return route.fulfill(status=200, content_type="application/json", headers=H, body=json.dumps({"info": MINFO[q["vod_id"]], "movie_data": {}}))
    if q.get("action") == "get_series_info" and q.get("series_id") in SINFO:
        eps = {"1": [{"id": "7%d%d" % (int(q["series_id"]), i), "episode_num": i + 1, "title": "Episode %d" % (i + 1), "container_extension": "mkv"} for i in range(6)]}
        return route.fulfill(status=200, content_type="application/json", headers=H, body=json.dumps({"info": SINFO[q["series_id"]], "episodes": eps}))
    return route.continue_()

ok = True
def chk(name, cond, info=""):
    global ok; ok = ok and bool(cond); print(("PASS " if cond else "FAIL ") + name, str(info)[:500], flush=True)
ROW = """()=>D.ln.lines[0].items.map(function(b){var r=b.getBoundingClientRect();return [(b.textContent||'').trim(),Math.round(r.left),Math.round(r.right),b.classList.contains('f')]})"""
CARDS = """()=>Array.prototype.map.call(document.querySelectorAll('#nf-mlt .ml-card'),function(c){return [c.querySelector('.ml-n').textContent, c.classList.contains('f'),
   (c.querySelector('.ml-pct')||{}).textContent||'', (c.querySelector('.ml-why')||{}).textContent||'', !!c.querySelector('.ml-nas')]})"""
LIST = """()=>MLT.list.map(function(r){return [r.it.n, r.it.t, +r.s.toFixed(2), r.related, !!r.it.nas, String(r.it.c||'')]})"""
def key(pg, k, n=1, wait=0.25):
    for _ in range(n): pg.keyboard.press(k); pg.wait_for_timeout(int(wait * 1000))
def labels(pg): return [r[0] for r in pg.evaluate(ROW)]
def focused_label(pg):
    r = [x[0] for x in pg.evaluate(ROW) if x[3]]; return r[0] if r else ""
def open_item(pg, js, wait=2.0):
    pg.evaluate("(s)=>{window.__s=eval('('+s+')');openDetails(window.__s)}", js); pg.wait_for_timeout(int(wait * 1000))
def nav_to_mlt(pg):
    """D-pad only: from the first button move RIGHT until More Like This is focused"""
    pg.evaluate("()=>{D.ln.li=0;D.ln.ci=0;lnFocus(D.ln)}")
    for _ in range(10):
        if "More Like This" in focused_label(pg): return True
        key(pg, "ArrowRight")
    return "More Like This" in focused_label(pg)

try:
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=os.environ.get("CHROME", "/usr/bin/google-chrome")); pg = b.new_page(viewport={"width": 1920, "height": 1080})
        errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.route(re.compile(r"https?://(api\.tvmaze\.com|v3-cinemeta\.strem\.io)/.*"), route_meta)
        pg.route(re.compile(r".*player_api\.php.*"), route_api)
        pg.goto("http://localhost:%d/index.html" % PORT); ev = pg.evaluate
        ev('''()=>{localStorage.clear();localStorage.setItem("nf_intro","0");localStorage.setItem("nf_profiles",JSON.stringify({list:[{id:"p1",name:"Nick",av:3}],last:"p1",seq:1}));}''')
        ev("(m)=>{localStorage.setItem('nf_nasmeta', JSON.stringify(m))}", NASMETA)
        pg.reload(); pg.wait_for_timeout(7000)
        ev("()=>{if(OV.stack.indexOf(WH)>=0)chooseProfile('p1')}"); pg.wait_for_timeout(1500)
        chk("profile chosen, home showing", ev("()=>OV.stack.indexOf(WH)<0"))
        chk("nf425_mlt.js loaded", ev("()=>typeof mltRank==='function'&&!!document.querySelector('link[href*=nf425_mlt]')"))

        # ---- 1. movie details page ----
        open_item(pg, '{t:"movies",id:3001,n:"Mad Max: Fury Road",y:"2015",ic:"%s",r:8.1,c:"300"}' % POSTER, 2.5)
        row = labels(pg)
        chk("movie page: 'More Like This' button right after 'More Info'", any("More Like This" in x for x in row) and row.index([x for x in row if "More Like This" in x][0]) == [i for i, x in enumerate(row) if "More Info" in x][0] + 1, row)
        chk("movie page: whole button row on screen (Back fully visible)", pg.evaluate(ROW)[-1][2] <= 1900 and pg.evaluate(ROW)[-1][0].endswith("Back"), pg.evaluate(ROW))
        pg.screenshot(path=SHOTS + "/t425_movie_page_button.png")
        chk("movie page: D-pad RIGHT reaches 'More Like This'", nav_to_mlt(pg), focused_label(pg))
        key(pg, "Enter", wait=1.2)
        chk("OK opens the More Like This grid", ev("()=>MLT.open&&document.getElementById('nf-mlt').classList.contains('on')&&D.open"))
        L = ev(LIST); names = [x[0] for x in L]
        chk("movie grid: only movies", L and all(x[1] == "movies" for x in L), L[:5])
        chk("movie grid: current title excluded", not any(n.startswith("Mad Max: Fury Road") for n in names), names)
        chk("movie grid: alternate version 'Mad Max: Fury Road 4K' excluded", "Mad Max: Fury Road 4K" not in names, names)
        chk("movie grid: duplicate 'Heat' listed once", len([n for n in names if n == "Heat"]) <= 1, names)
        chk("movie grid: Mad Max titles lead (The Road Warrior #1, Furiosa - same franchise, in New Releases - ahead of unrelated titles)", names[0] == "The Road Warrior" and "Furiosa: A Mad Max Saga" in names[:8]
           and all(names.index("Furiosa: A Mad Max Saga") < names.index(u) for u in ("Superbad", "The Hangover", "Planet Earth", "Free Solo") if u in names), names[:8])
        idx = {n: i for i, n in enumerate(names)}
        unrel = [idx[n] for n in names if n in ("Planet Earth", "Free Solo", "Jiro Dreams of Sushi", "Superbad", "The Hangover", "Step Brothers")]
        rel = [idx[n] for n in names if n in ("Furiosa: A Mad Max Saga", "The Road Warrior", "Gladiator", "John Wick", "Die Hard")]
        chk("movie grid: genre/category matches rank above unrelated comedies / documentaries", rel and (not unrel or max(rel) < min(unrel)), {"rel": rel, "unrel": unrel, "names": names})
        cards = ev(CARDS)
        chk("grid: 4 columns, cards show title, match %, year/rating, reason", ev("()=>MLT.cols") == 4 and len(cards) >= 8 and all(c[0] for c in cards) and any("% match" in c[2] for c in cards) and any(c[3] for c in cards), cards[:4])
        cols = ev("()=>{var cs=document.querySelectorAll('#nf-mlt .ml-card');var t=cs[0].offsetTop,n=0;for(var i=0;i<cs.length;i++)if(cs[i].offsetTop===t)n++;return n}")
        chk("grid: first row has 4 cards", cols == 4, cols)
        chk("grid: first card focused", cards[0][1] and ev("()=>MLT.idx") == 0)
        pg.screenshot(path=SHOTS + "/t425_mlt_movie.png")
        key(pg, "ArrowRight"); key(pg, "ArrowRight")
        chk("grid: RIGHT moves focus", ev("()=>MLT.idx") == 2, ev("()=>MLT.idx"))
        key(pg, "ArrowDown")
        chk("grid: DOWN moves one row (4 cards)", ev("()=>MLT.idx") == 6, ev("()=>MLT.idx"))
        key(pg, "ArrowLeft"); key(pg, "ArrowUp")
        chk("grid: LEFT / UP move back", ev("()=>MLT.idx") == 1, ev("()=>MLT.idx"))
        key(pg, "ArrowDown", 6, 0.2)
        sc = ev("()=>document.querySelector('#nf-mlt .ml-grid').style.transform")
        chk("grid: scrolls down with the focused row", ev("()=>MLT.idx") >= 20 and "translateY(-" in sc, (ev("()=>MLT.idx"), sc))
        fbox = ev("()=>{var f=document.querySelector('#nf-mlt .ml-card.f').getBoundingClientRect(),v=document.querySelector('#nf-mlt .ml-view').getBoundingClientRect();return [f.top,f.bottom,v.top,v.bottom]}")
        chk("grid: focused card stays visible after scrolling", fbox[0] >= fbox[2] - 2 and fbox[1] <= fbox[3] + 2, fbox)
        key(pg, "ArrowUp", 8, 0.15)
        chk("grid: UP returns to the top row", ev("()=>MLT.idx") < 4, ev("()=>MLT.idx"))

        # ---- 2. OK on a recommendation opens its details; BACK returns to the grid; BACK returns to the movie ----
        key(pg, "ArrowLeft", 3)
        pick = ev("()=>MLT.list[MLT.idx].it.n"); pickid = ev("()=>String(MLT.list[MLT.idx].it.id)")
        key(pg, "Enter", wait=2.0)
        chk("OK on a recommended movie opens that movie's details page", ev("()=>D.open&&!MLT.open") and str(ev("()=>D.item.id")) == pickid and ev("()=>document.getElementById('details').classList.contains('hidden')") is False, (pick, ev("()=>D.item.n")))
        chk("recommended movie's page also has 'More Like This'", any("More Like This" in x for x in labels(pg)), labels(pg))
        key(pg, "Escape", wait=1.0)
        chk("BACK from the recommended movie returns to the More Like This grid", ev("()=>MLT.open&&D.open&&D.item.id===3001"), (ev("()=>MLT.open"), ev("()=>D.item.n")))
        chk("grid restores focus on the card that was opened", ev("()=>MLT.list[MLT.idx].it.n") == pick, (pick, ev("()=>MLT.list[MLT.idx].it.n")))
        key(pg, "Escape", wait=0.6)
        chk("BACK closes the grid and returns to the movie page", ev("()=>!MLT.open&&D.open&&D.item.id===3001&&!document.getElementById('nf-mlt').classList.contains('on')"))
        chk("focus is back on the 'More Like This' button", "More Like This" in focused_label(pg), focused_label(pg))
        key(pg, "Escape", wait=0.6)
        chk("BACK again leaves the details page (normal Back navigation)", ev("()=>!D.open"))

        # ---- 3. chain: recommendation -> its own More Like This -> BACK unwinds ----
        open_item(pg, '{t:"movies",id:3022,n:"Heat",y:"1995",ic:"%s",r:8.3,c:"302"}' % POSTER, 2.5)
        nav_to_mlt(pg); key(pg, "Enter", wait=1.2)
        L = ev(LIST); names = [x[0] for x in L]
        chk("Heat: crime/action titles rank above comedies (Ronin on the NAS #1, Collateral in the top 8)", names and names[0] == "Ronin" and "Collateral" in names[:8]
           and all(names.index("Collateral") < names.index(u) for u in ("Superbad", "The Hangover", "Step Brothers") if u in names), names[:8])
        chk("Heat: NAS copy of Heat (same title) excluded", not any(x[4] and x[0] == "Heat" for x in L), [(x[0], x[4]) for x in L])
        chk("Heat: NAS titles appear with a NAS badge", any(c[4] for c in ev(CARDS)), ev(CARDS))
        pg.screenshot(path=SHOTS + "/t425_mlt_movie_nas.png")
        key(pg, "Enter", wait=2.0)
        second = ev("()=>D.item.n")
        chk("chain: opened a recommendation of Heat", second != "Heat" and not ev("()=>MLT.open"), second)
        nav_to_mlt(pg); key(pg, "Enter", wait=1.2)
        chk("chain: More Like This of the recommendation opens", ev("()=>MLT.open&&MLT.it===D.item"))
        key(pg, "Escape", wait=0.5); key(pg, "Escape", wait=0.8)
        chk("chain: BACK, BACK returns to Heat's grid", ev("()=>MLT.open&&D.item.n==='Heat'"), (ev("()=>MLT.open"), ev("()=>D.item.n")))
        key(pg, "Escape", wait=0.5)
        chk("chain: BACK returns to Heat's page", ev("()=>!MLT.open&&D.open&&D.item.n==='Heat'&&/More Like This/.test('')===false") and "More Like This" in focused_label(pg), focused_label(pg))
        key(pg, "Escape", wait=0.5)
        chk("chain: BACK leaves details", ev("()=>!D.open"))

        # ---- 4. show details page ----
        open_item(pg, '{t:"series",id:4001,n:"Breaking Bad",y:"2008",ic:"%s",genre:"Drama, Crime, Thriller",r:9.5,c:"400"}' % POSTER, 3.0)
        row = labels(pg)
        chk("show page: 'More Like This' button right after 'More Info'", any("More Like This" in x for x in row) and row.index([x for x in row if "More Like This" in x][0]) == [i for i, x in enumerate(row) if "More Info" in x][0] + 1, row)
        chk("show page: whole button row on screen (Back fully visible)", pg.evaluate(ROW)[-1][2] <= 1900, pg.evaluate(ROW))
        pg.screenshot(path=SHOTS + "/t425_show_page_button.png")
        chk("show page: D-pad RIGHT reaches 'More Like This'", nav_to_mlt(pg), focused_label(pg))
        key(pg, "Enter", wait=1.5)
        chk("show: OK opens the More Like This grid", ev("()=>MLT.open"))
        L = ev(LIST); names = [x[0] for x in L]
        chk("show grid: only series", L and all(x[1] == "series" for x in L), L[:5])
        chk("show grid: current show and its duplicate (other category) excluded", "Breaking Bad" not in names, names)
        idx = {n: i for i, n in enumerate(names)}
        rel = [idx[n] for n in names if n in ("Better Call Saul", "The Wire", "Fargo")]
        unrel = [idx[n] for n in names if n in ("Seinfeld", "Friends", "The Office", "Planet Earth II")]
        chk("show grid: crime dramas rank above comedies / documentaries", rel and max(rel) <= 3 and (not unrel or max(rel) < min(unrel)), {"rel": rel, "unrel": unrel, "names": names})
        chk("show grid: NAS series included (The Sopranos, NAS only) and ranked with the crime dramas", any(x[4] and x[0] == "The Sopranos" for x in L) and "The Sopranos" in names[:5], [(x[0], x[4]) for x in L])
        chk("show grid: NAS copies of shows already in the IPTV library (Fargo, Seinfeld) are not duplicated", len([n for n in names if n in ("Fargo", "Seinfeld")]) == len(set(n for n in names if n in ("Fargo", "Seinfeld"))), names)
        pg.screenshot(path=SHOTS + "/t425_mlt_show.png")
        key(pg, "ArrowDown"); key(pg, "ArrowRight")
        pick = ev("()=>MLT.list[MLT.idx].it.n"); pid = ev("()=>String(MLT.list[MLT.idx].it.id)")
        key(pg, "Enter", wait=2.5)
        chk("show: OK on a recommended show opens that show's details page", ev("()=>D.open&&!MLT.open&&D.item.t==='series'") and str(ev("()=>D.item.id")) == pid, (pick, ev("()=>D.item.n")))
        key(pg, "Escape", wait=1.0)
        chk("show: BACK returns to the grid of Breaking Bad with the same card focused", ev("()=>MLT.open&&D.item.n==='Breaking Bad'") and ev("()=>MLT.list[MLT.idx].it.n") == pick, (ev("()=>D.item.n"), pick))
        key(pg, "Escape", wait=0.6)
        chk("show: BACK closes the grid, focus on 'More Like This'", ev("()=>!MLT.open&&D.open&&D.item.n==='Breaking Bad'") and "More Like This" in focused_label(pg), focused_label(pg))
        key(pg, "ArrowDown", wait=0.4)
        chk("show: DOWN still moves to seasons / episodes after closing the grid", ev("()=>D.ln.li") >= 1, ev("()=>D.ln.li"))
        key(pg, "ArrowUp", wait=0.4)
        key(pg, "Escape", wait=0.6)
        chk("show: BACK leaves details", ev("()=>!D.open"))

        # ---- 5. NAS movie details ----
        ev("()=>nasEnsure().then(function(){window.__nasok=1})"); pg.wait_for_timeout(2500)
        nid = ev("()=>{var x=(NAS.lib&&NAS.lib.items||[]).filter(function(i){return i.n==='Ronin'})[0];return x?x.id:null}")
        chk("NAS library loaded (Ronin)", bool(nid), nid)
        if nid:
            ev("(id)=>openDetails(NAS.lib.by[id])", nid); pg.wait_for_timeout(2.0)
            chk("NAS movie page: 'More Like This' button", any("More Like This" in x for x in labels(pg)), labels(pg))
            nav_to_mlt(pg); key(pg, "Enter", wait=1.5)
            L = ev(LIST); names = [x[0] for x in L]
            chk("NAS movie grid: only movies, Ronin excluded", L and all(x[1] == "movies" for x in L) and "Ronin" not in names, names)
            chk("NAS movie grid: action/crime titles first (Heat, Sicario, Collateral ...)", names and names[0] in ("Heat", "Sicario", "Collateral", "John Wick", "Die Hard"), names[:6])
            key(pg, "Escape", wait=0.5); key(pg, "Escape", wait=0.5)

        # ---- 6. late metadata improves the ranking ----
        open_item(pg, '{t:"movies",id:3052,n:"Oppenheimer",y:"2023",ic:"%s",r:8.3,c:"305"}' % POSTER, 2.5)
        nav_to_mlt(pg); key(pg, "Enter", wait=1.2)
        before = [x[0] for x in ev(LIST)]
        ev("""()=>{var k='movie|oppenheimer|2023';var v={genres:['Documentary'],cast:[],dir:[],at:Date.now()};N4C.mem['nf_cm4'+k]=v;mltRefresh()}"""); pg.wait_for_timeout(800)
        after = [x[0] for x in ev(LIST)]
        chk("grid refreshes when metadata for the current title arrives (documentary metadata lifts documentaries)", ev("()=>MLT.open") and before != after and after.index("Planet Earth") < (before.index("Planet Earth") if "Planet Earth" in before else 99), (before[:6], after[:6]))
        key(pg, "Escape", wait=0.5); key(pg, "Escape", wait=0.5)

        # ---- 7. "Never show" titles are not recommended ----
        open_item(pg, '{t:"series",id:4001,n:"Breaking Bad",y:"2008",ic:"%s",genre:"Drama, Crime, Thriller",r:9.5,c:"400"}' % POSTER, 2.5)
        ev("()=>{var x=null;for(var k in cache)(cache[k]||[]).forEach(function(c){if(c.n==='Better Call Saul')x=c});rtSet(x,-2)}")
        nav_to_mlt(pg); key(pg, "Enter", wait=1.2)
        chk("'Never show' titles are left out", "Better Call Saul" not in [x[0] for x in ev(LIST)], [x[0] for x in ev(LIST)])
        key(pg, "Escape", wait=0.5)
        chk("no page errors", not errs, errs[:3])
        b.close()
finally:
    pxs.shutdown(); mock.terminate()
print("ALL PASS" if ok else "SOME FAILED"); sys.exit(0 if ok else 1)
