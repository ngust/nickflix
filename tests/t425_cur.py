"""4.25: seasonal curated categories (Christmas Movies / Christmas Shows & Specials), the Settings > Curation
"Seasonal categories" toggle (localStorage nf_seasonal, default On), and Search > "Categories" (curated category search).
Run: python3 tests/t425_cur.py [fixtures_dir]   (from the repo root). Uses Nick's real catalogue dump when one is found
(/workspace/nf420-cache or the given dir), otherwise a small generated catalogue with Christmas titles.
Own mock on 127.0.0.1:8199 (never touches a mock on 8099). Network is not used."""
import json, os, re, subprocess, sys, time
from playwright.sync_api import sync_playwright
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); OUT = "/tmp/nf_t425cur"; SHOTS = os.environ.get("NF_SHOTS", "/workspace/nf425_cur/shots")
PORT = 8199
os.makedirs(OUT, exist_ok=True); os.makedirs(SHOTS, exist_ok=True)
FX = sys.argv[1] if len(sys.argv) > 1 else next((d for d in ["/workspace/nf420-cache"] if os.path.exists(os.path.join(d, "vod_streams.json"))), None)
if not FX:
    FX = OUT + "/fx"; os.makedirs(FX, exist_ok=True)
    json.dump([{"category_id": "101", "category_name": "EN - ACTION"}, {"category_id": "102", "category_name": "EN - COMEDY"}, {"category_id": "103", "category_name": "|EN| CHRISTMAS"}], open(FX + "/vod_cats.json", "w"))
    json.dump([{"category_id": "201", "category_name": "EN - DRAMA SERIES"}, {"category_id": "202", "category_name": "EN - COMEDY SERIES"}], open(FX + "/series_cats.json", "w"))
    mv = ["Home Alone", "Elf", "The Polar Express", "Love Actually", "Die Hard", "Klaus", "National Lampoon's Christmas Vacation", "The Santa Clause", "Jingle All the Way", "Scrooged"]
    vod = [{"name": "EN - %s (%d)" % (n, 1988 + i), "stream_id": 5000 + i, "stream_icon": "http://localhost:%d/img/icon.png" % PORT, "rating": "7.2", "added": "1700000000", "tmdb": str(7000 + i), "container_extension": "mkv", "category_id": "103" if i % 2 else "102"} for i, n in enumerate(mv)]
    vod += [{"name": "EN - A Christmas Story (%d)" % (2000 + i), "stream_id": 5100 + i, "stream_icon": "http://localhost:%d/img/icon.png" % PORT, "rating": "6.9", "added": "1700000000", "container_extension": "mkv", "category_id": "101"} for i in range(3)]
    vod += [{"name": "EN - Movie %d (%d)" % (i, 2015 + i % 8), "stream_id": 6000 + i, "stream_icon": "http://localhost:%d/img/icon.png" % PORT, "rating": "7.0", "added": "1700000000", "container_extension": "mkv", "category_id": "101"} for i in range(40)]
    json.dump(vod, open(FX + "/vod_streams.json", "w"))
    sh = ["Dash & Lily", "The Santa Clauses", "Christmas Cookie Challenge", "Sugar Rush Christmas", "Home for Christmas", "Three Days of Christmas", "Mistletoe Murders"]
    ser = [{"name": n, "series_id": 8000 + i, "cover": "http://localhost:%d/img/icon.png" % PORT, "plot": "A Christmas story.", "genre": "Comedy", "releaseDate": "2020-01-01", "rating": "7", "last_modified": "1700000000", "category_id": "202"} for i, n in enumerate(sh)]
    ser += [{"name": "EN - Show %d (2021)" % i, "series_id": 8500 + i, "cover": "http://localhost:%d/img/icon.png" % PORT, "plot": "A plot.", "genre": "Drama", "releaseDate": "2021-01-01", "rating": "7", "last_modified": "1700000000", "category_id": "201"} for i in range(30)]
    json.dump(ser, open(FX + "/series.json", "w"))

cfg = open(os.path.join(ROOT, "tests", "config.test.js")).read().replace("8099", str(PORT))
open(OUT + "/config.js", "w").write(cfg)
subprocess.check_call([sys.executable, ROOT + "/tools/build.py", "--config", OUT + "/config.js", "--out", OUT + "/dist"], stdout=subprocess.DEVNULL)
mocksrc = open(os.path.join(ROOT, "tools", "mock.py")).read().replace("8099", str(PORT))
open(OUT + "/mock.py", "w").write(mocksrc)
subprocess.call("pkill -f %s/mock.py" % OUT, shell=True); time.sleep(0.5)
mock = subprocess.Popen([sys.executable, OUT + "/mock.py"], env=dict(os.environ, NF_APP=OUT + "/dist/app", NF_FIXTURES=FX), stdout=subprocess.DEVNULL, stderr=subprocess.STDOUT); time.sleep(2)
FAKE = open(os.path.join(ROOT, "tests", "tpb.py"), encoding="utf-8").read().split("FAKE = r'''")[1].split("'''")[0]
ok = True
def chk(name, cond, info=""):
    global ok; ok = ok and bool(cond); print(("PASS " if cond else "FAIL ") + name, str(info)[:500], flush=True)

ROWS = "()=>V.rows.map(r=>r.spec.title)"
def seasonal_rows(pg, view):
    pg.evaluate("(v)=>{V.vpage=null;buildView(v)}", view); pg.wait_for_timeout(6000)
    return pg.evaluate("()=>V.rows.filter(r=>r.spec.seasonal).map(r=>[r.spec.title, r.spec.tag, r.items ? r.items.length : null, r.items ? r.items.slice(0,6).map(x=>x.n) : []])")
def goto_search(pg):
    pg.evaluate("()=>{if(OV.top())OV.top()&&closeSettings&&OV.stack.indexOf(ST)>=0&&closeSettings();V.navIdx=TAB_VIEWS.indexOf('search');showSearch();V.zone='search';S.pane='kbd';searchFocus()}"); pg.wait_for_timeout(2500)
def set_q(pg, q):
    pg.evaluate("(q)=>{S.q=q;renderQ();runSearch()}", q); pg.wait_for_timeout(1500)
def lines(pg):
    return pg.evaluate("()=>S.res.map(r=>({chips:!!r.chips,cats:!!r.cats,title:(r.el.querySelector('.rtitle')||{}).textContent,items:r.items.map(t=>t.chips?'':(t.n||'')),subs:r.items.map(t=>t.sub||'')}))")
def focus(pg):
    return pg.evaluate("()=>{var r=S.res[S.rl];return [V.view,V.zone,S.pane,S.rl,r?r.col:null,r?(r.chips?'chips':r.cats?'cats':'titles'):null, r&&r.chips?r.items[r.col][0]:(r&&r.items[r.col]?(r.items[r.col].n||''):'')]}")

try:
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=os.environ.get("CHROME", "/usr/bin/google-chrome")); pg = b.new_page(viewport={"width": 1920, "height": 1080})
        sl = lambda x: pg.wait_for_timeout(int(x * 1000)); errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.route(re.compile(r"https?://(api\.tvmaze\.com|v3-cinemeta\.strem\.io)/.*"), lambda r: r.fulfill(status=200, content_type="application/json", headers={"Access-Control-Allow-Origin": "*"}, body="[]"))
        pg.add_init_script(FAKE)
        pg.goto("http://127.0.0.1:%d/index.html" % PORT); ev = pg.evaluate
        def fresh():
            ev('''()=>{localStorage.clear();localStorage.setItem("nf_intro","0");localStorage.setItem("nf_mini","0");localStorage.setItem("nf_profiles",JSON.stringify({list:[{id:"p1",name:"Nick",av:3}],last:"p1",seq:1}));}''')
            pg.reload(); sl(8); ev("()=>{if(OV.stack.indexOf(WH)>=0)chooseProfile('p1')}"); sl(2)
        def key(k, n=1, w=0.3):
            for _ in range(n): pg.keyboard.press(k); sl(w)
        fresh()
        chk("app booted with the 4.25 seasonal module", ev("()=>typeof CUR==='object' && CUR_SEASONAL.length===2 && CUR_SEASONAL.every(c=>c.seasonal===true)"))
        chk("Seasonal defaults to On (no nf_seasonal stored)", ev("()=>localStorage.getItem('nf_seasonal')===null && seasonalOn()===true"))
        # ---- 1. Christmas rows on Movies and Shows ----
        m = seasonal_rows(pg, "movies")
        chk("Movies (Curated): 'Christmas Movies' row, tagged Seasonal, with titles", len(m) == 1 and "Christmas Movies" in m[0][0] and m[0][1] == "Seasonal" and (m[0][2] or 0) >= 6, m)
        pg.screenshot(path=SHOTS + "/t425_cur_movies_christmas.png")
        s = seasonal_rows(pg, "series")
        chk("Shows (Curated): 'Christmas Shows & Specials' row, tagged Seasonal, with titles", len(s) == 1 and "Christmas Shows" in s[0][0] and s[0][1] == "Seasonal" and (s[0][2] or 0) >= 4, s)
        top = ev(ROWS)
        chk("seasonal row sits near the top of Shows", any("Christmas Shows" in t for t in top[:4]), top[:5])

        # ---- 2. Settings > Curation toggle, via the D-pad ----
        ev("()=>{openSettings();ST.cat='cur';ST.zone='pane';renderSettings()}"); sl(0.8)
        order = ev("()=>ST.ln.lines.map(L=>L.items.map(e=>e._key||'').join(','))")
        chk("Settings > Curation has the 'Seasonal categories' switch", "cu:seasonal" in order, order[:6])
        chk("switch is On by default", ev("()=>{var r=document.querySelector('[data-k], .s2-row');var x=Array.prototype.find.call(document.querySelectorAll('.s2-row'),e=>e._key==='cu:seasonal');return x?x.querySelector('.s2-swl').textContent:null}") == "On")
        # navigate down from the top of the pane to the switch with the remote
        key("ArrowDown", 1)
        cur = ev("()=>{var L=ST.ln.lines[ST.ln.li];return L.items[ST.ln.ci]._key}")
        chk("D-pad Down from 'Editing' lands on 'Seasonal categories'", cur == "cu:seasonal", cur)
        pg.screenshot(path=SHOTS + "/t425_cur_settings_seasonal.png")
        key("Enter", 1, 0.6)
        chk("OK turns Seasonal Off and stores nf_seasonal=0", ev("()=>[localStorage.getItem('nf_seasonal'), seasonalOn()]") == ["0", False])
        key("Escape", 1, 0.5); key("Escape", 1, 1.0)
        chk("Settings closed", ev("()=>OV.stack.indexOf(ST)<0"))
        m = seasonal_rows(pg, "movies"); s = seasonal_rows(pg, "series")
        chk("Seasonal Off: Christmas rows gone from Movies and Shows right away (no restart)", not m and not s, [m, s])
        chk("Seasonal Off: the daily theme 'Christmas & holiday cheer' is not on screen either", not ev("()=>V.rows.some(r=>r.spec.theme==='christmas')"))
        pg.reload(); sl(8); ev("()=>{if(OV.stack.indexOf(WH)>=0)chooseProfile('p1')}"); sl(2)
        chk("Off persists across reload", ev("()=>localStorage.getItem('nf_seasonal')") == "0")
        m = seasonal_rows(pg, "movies"); s = seasonal_rows(pg, "series")
        chk("after reload with Seasonal Off: still no Christmas rows", not m and not s, [m, s])
        goto_search(pg); set_q(pg, "christmas")
        L = lines(pg)
        chk("Seasonal Off: searching 'christmas' in All shows no seasonal category", not any(l["cats"] and any("Christmas" in n for n in l["items"]) for l in L), [l["items"] for l in L if l["cats"]])
        ev("()=>{CUR.mode='cats';runSearch()}"); sl(1)
        L = lines(pg)
        chk("Seasonal Off: Categories mode lists no seasonal category", not any(l["cats"] and any("Christmas" in n for n in l["items"]) for l in L), [l["items"][:6] for l in L if l["cats"]])
        # back on
        ev("()=>{openSettings();ST.cat='cur';ST.zone='pane';renderSettings()}"); sl(0.8)
        key("ArrowDown", 1); key("Enter", 1, 0.6)
        chk("OK turns Seasonal On again (nf_seasonal=1)", ev("()=>[localStorage.getItem('nf_seasonal'), seasonalOn()]") == ["1", True])
        key("Escape", 1, 0.5); key("Escape", 1, 1.0)
        m = seasonal_rows(pg, "movies"); s = seasonal_rows(pg, "series")
        chk("Seasonal On: Christmas rows are back on Movies and Shows without a restart", len(m) == 1 and len(s) == 1, [m, s])
        pg.reload(); sl(8); ev("()=>{if(OV.stack.indexOf(WH)>=0)chooseProfile('p1')}"); sl(2)
        chk("On persists across reload", ev("()=>localStorage.getItem('nf_seasonal')") == "1" and len(seasonal_rows(pg, "movies")) == 1)

        # ---- 3. Search: Categories option ----
        goto_search(pg)
        L = lines(pg)
        chk("Search shows the 'Search in' chips: All / Movies / Shows / Channels / Categories", L and L[0]["chips"] and ev("()=>S.res[0].items.map(x=>x[1])") == ["All", "Movies", "Shows", "Channels", "Categories"], L[:1])
        key("ArrowRight", 8); f = focus(pg)
        chk("D-pad Right from the keyboard moves to the chips row", f[2] == "res" and f[5] == "chips", f)
        for _ in range(6):
            if focus(pg)[6] == "cats": break
            key("ArrowRight", 1)
        f = focus(pg); chk("D-pad Right reaches the Categories chip", f[6] == "cats", f)
        key("Enter", 1, 2.5); L = lines(pg)
        cats = [l for l in L if l["cats"]]
        chk("OK on Categories (empty box) lists every curated category, Movies and Shows", ev("()=>CUR.mode") == "cats" and len(cats) == 2 and all(l["items"] for l in cats) and sum(len(l["items"]) for l in cats) > 40, [len(l["items"]) for l in cats])
        chk("browsing lists the Christmas categories first, with type + title count", cats and "Christmas Movies" in cats[0]["items"][0] and "Christmas Shows" in cats[1]["items"][0] and cats[0]["subs"][0].startswith("Seasonal"), [c["subs"][:2] for c in cats])
        for _ in range(30):
            sl(2); L = lines(pg); cats = [l for l in L if l["cats"]]
            if cats and all(re.search(r"\d+ titles?$", x) for x in cats[0]["subs"][:4]): break
        subs = ev("""()=>{var r=S.res.filter(r=>r.cats)[0]; return r ? r.els.slice(0,4).map(e=>e.querySelector('.tile-s').textContent) : []}""")
        chk("category tiles show their title counts", len(subs) == 4 and all(re.search(r"\d+ titles?$", x) for x in subs), subs)
        pg.screenshot(path=SHOTS + "/t425_cur_search_categories_browse.png")
        set_q(pg, "christmas"); L = lines(pg); cats = [l for l in L if l["cats"]]
        names = [n for l in cats for n in l["items"]]
        chk("Categories + 'christmas' finds Christmas Movies and Christmas Shows & Specials", any("Christmas Movies" in n for n in names) and any("Christmas Shows" in n for n in names), names)
        pg.screenshot(path=SHOTS + "/t425_cur_search_categories_christmas.png")
        for q, want in [("90s", "90s"), ("comedy", "Comedy"), ("sci-fi", "Sci-Fi"), ("action", "Action")]:
            set_q(pg, q); L = lines(pg); names = [n for l in L if l["cats"] for n in l["items"]]
            chk("Categories + '%s' finds curated categories with '%s'" % (q, want), len(names) >= 1 and all(want.lower() in n.lower() or q == "sci-fi" and "sci" in n.lower() for n in names[:2]), names[:5])
        # open a category with OK and come back with BACK
        set_q(pg, "christmas"); L = lines(pg)
        key("ArrowDown", 1); f = focus(pg)
        chk("D-pad Down moves from the chips to the category tiles", f[5] == "cats", f)
        for _ in range(6):
            if "Christmas Movies" in focus(pg)[6]: break
            key("ArrowRight", 1)
        chk("focus on the Christmas Movies tile", "Christmas Movies" in focus(pg)[6], focus(pg))
        key("Enter", 1, 1.0); sl(6)
        st = ev("()=>[V.view, V.vpage && V.vpage.id, !!document.querySelector('.cur-head'), V.rows.map(r=>r.spec.title), V.rows.map(r=>r.items?r.items.length:null)]")
        chk("OK opens the category page with its titles", st[0] == "movies" and st[1] == "cur425:s:xm_movies" and st[2] and sum(x or 0 for x in st[4]) >= 12, st)
        pg.screenshot(path=SHOTS + "/t425_cur_category_page.png")
        key("Enter", 1, 2.0)
        chk("OK on a title opens its details page", ev("()=>D.open"), ev("()=>D.item && D.item.n"))
        key("Escape", 1, 0.8)
        chk("BACK closes details and stays on the category page", ev("()=>!D.open && V.vpage && V.vpage.id") == "cur425:s:xm_movies")
        key("Escape", 1, 2.0)
        f = focus(pg)
        chk("BACK returns to the same search (Categories, 'christmas')", f[0] == "search" and ev("()=>[S.q, CUR.mode]") == ["christmas", "cats"], f)
        # All mode shows matching categories above the titles
        ev("()=>{CUR.mode='all';runSearch()}"); sl(2); L = lines(pg)
        chk("All + 'christmas': curated categories line above the Movies / Shows results", len(L) >= 3 and L[1]["cats"] and any("Christmas" in n for n in L[1]["items"]), [(l["title"], l["items"][:3]) for l in L])
        set_q(pg, "batman"); L = lines(pg)
        chk("All + a title query still shows the title results", any((not l["chips"]) and (not l["cats"]) for l in L), [l["title"] for l in L])
        # Movies filter chip
        ev("()=>{CUR.mode='movies';runSearch()}"); sl(1.5); L = lines(pg)
        chk("Movies chip keeps only movie results", all(l["chips"] or l["cats"] or l["title"].startswith("Movies") for l in L), [l["title"] for l in L])
        chk("no page errors", not errs, errs[:3])
        b.close()
finally:
    mock.terminate()
print("ALL PASS" if ok else "SOME FAILED"); sys.exit(0 if ok else 1)
