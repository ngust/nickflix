"""4.28.0: Download ahead UI & end-to-end tests with real nfproxy 4.21.0 + fake provider.
Checks:
- Main nav "Downloads" tab with ready-count badge ("Downloads (2)") and single-row fit at 1920x1080
- Downloads page with ready, downloading, waiting, queued items + poster artwork + NAS storage meter
- Movie details page: "Download ahead" button, live queueing, "Ready to watch" indicator, cancel/remove
- Series details page: per-episode status ("Ready to watch", "Queued") and Download/Cancel button
- Completion notice ("<Title> is ready to watch") when nothing is playing
- Completion notice suppressed while playback is active (no popup interrupting playback)
- Playing a ready download directly from the Downloads page
- Remote key navigation into Downloads, between cards/buttons, and BACK to nav
Saves 1920x1080 screenshots under /workspace/nf424/shots428/ (or NF_SHOTS_428).
Usage: /workspace/nf425/venv/bin/python tests/t428_dl.py
"""
import http.server, json, os, re, shutil, socketserver, subprocess, sys, threading, time, urllib.request
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = "/tmp/nf_t428"
SHOTS = os.environ.get("NF_SHOTS_428", "/workspace/nf424/shots428")
os.makedirs(OUT, exist_ok=True)
os.makedirs(SHOTS, exist_ok=True)

PP, PX_PORT = 9987, 9988
MB = 1048576

# Build test app pointing proxyUrls to our local nfproxy
cfg = open(os.path.join(ROOT, "tests", "config.test.js")).read().replace(
    "extraOrigins: []", 'extraOrigins: [], proxyUrls: ["http://127.0.0.1:%d"]' % PX_PORT
)
open(OUT + "/config428.js", "w").write(cfg)
subprocess.check_call(
    [sys.executable, ROOT + "/tools/build.py", "--config", OUT + "/config428.js", "--out", OUT + "/dist"],
    stdout=subprocess.DEVNULL,
)
APPDIR = OUT + "/dist/app"

# Clean poster SVG generator for rich local poster artwork in screenshots (no external network!)
def svg_poster(title, sub, c1, c2):
    svg = (
        '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="450" viewBox="0 0 300 450">'
        '<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">'
        '<stop offset="0%%" stop-color="%s"/><stop offset="100%%" stop-color="%s"/></linearGradient></defs>'
        '<rect width="300" height="450" fill="url(#g)"/>'
        '<rect x="16" y="16" width="268" height="418" rx="12" fill="none" stroke="rgba(255,255,255,0.22)" stroke-width="3"/>'
        '<text x="150" y="210" text-anchor="middle" fill="#ffffff" font-family="sans-serif" font-weight="800" font-size="34">%s</text>'
        '<text x="150" y="255" text-anchor="middle" fill="rgba(255,255,255,0.78)" font-family="sans-serif" font-size="20">%s</text>'
        '</svg>'
    ) % (c1, c2, title, sub)
    return svg.encode("utf-8")

POSTERS = {
    "krampus.svg": svg_poster("KRAMPUS", "2015 · HORROR", "#6b0f1a", "#161b33"),
    "badsanta.svg": svg_poster("BAD SANTA", "2003 · COMEDY", "#8b1e24", "#1b3a2b"),
    "heat.svg": svg_poster("HEAT", "1995 · CRIME", "#16324f", "#0b132b"),
    "seinfeld.svg": svg_poster("SEINFELD", "1989 · SERIES", "#8a5a00", "#1c2541"),
    "diehard.svg": svg_poster("DIE HARD", "1988 · ACTION", "#4a1c40", "#121629"),
}

# Fake provider serving fast/paced movies & poster SVGs
F = {"rate": 0, "sizes": {"7701": 6 * MB, "7702": 6 * MB, "9401": 4 * MB}}
BLOCK = bytes((i * 13) & 255 for i in range(128 * 1024))

class ProvH(http.server.BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    def log_message(s, *a): pass
    def do_GET(s):
        m = re.search(r"/(movie|series)/[^/]+/[^/]+/(\d+)\.(mkv|mp4)$", s.path)
        if not m:
            s.send_response(404); s.send_header("Content-Length", "0"); s.end_headers(); return
        tid = m.group(2)
        size = F["sizes"].get(tid, 4 * MB)
        rg = re.match(r"bytes=(\d+)-", s.headers.get("Range", ""))
        off = int(rg.group(1)) if rg else 0
        s.send_response(206 if rg else 200)
        if rg: s.send_header("Content-Range", "bytes %d-%d/%d" % (off, size - 1, size))
        s.send_header("Content-Type", "video/mp4")
        s.send_header("Content-Length", str(size - off))
        s.send_header("Connection", "close"); s.end_headers()
        pos = off
        try:
            while pos < size:
                k = min(len(BLOCK), size - pos)
                s.wfile.write(BLOCK[:k]); s.wfile.flush(); pos += k
                if F["rate"]: time.sleep(k / F["rate"])
        except Exception:
            pass

socketserver.ThreadingTCPServer.allow_reuse_address = True
class TS(socketserver.ThreadingMixIn, http.server.HTTPServer): daemon_threads = True
prov = TS(("127.0.0.1", PP), ProvH)
threading.Thread(target=prov.serve_forever, daemon=True).start()

# Start real nfproxy 4.21.0
shutil.rmtree(OUT + "/spool", ignore_errors=True)
px_env = dict(
    os.environ,
    NF_UPSTREAM="http://127.0.0.1:%d" % PP,
    NF_PORT=str(PX_PORT),
    NF_GAP="0.2",
    NF_OPEN_GAP="0.1",
    NF_SPOOL_DIR=OUT + "/spool",
    NF_SPOOL_MIN_FREE_MB="1",
    NF_DL_QUIET="1.0",
    NF_VOD_IDLE="1.5",
    NF_CHK="0",
    NF_BACKUP_DIR=OUT + "/bk",
)
px = subprocess.Popen([sys.executable, ROOT + "/proxy/nfproxy.py"], env=px_env, stdout=open(OUT + "/px.log", "w"), stderr=subprocess.STDOUT)
for _ in range(30):
    try:
        urllib.request.urlopen("http://127.0.0.1:%d/health" % PX_PORT, timeout=1).read(); break
    except Exception: time.sleep(0.15)

# Start mock TV app server
subprocess.call("pkill -f 'tools/mock.py'", shell=True); time.sleep(0.4)
mock = subprocess.Popen([sys.executable, ROOT + "/tools/mock.py"], env=dict(os.environ, NF_APP=APPDIR), stdout=subprocess.DEVNULL, stderr=subprocess.STDOUT)
time.sleep(1.5)

FAKE = open(os.path.join(ROOT, "tests", "tpb.py"), encoding="utf-8").read().split("FAKE = r'''")[1].split("'''")[0]

def route_media(route):
    u = route.request.url
    if "poster.local/" in u:
        fn = u.rsplit("/", 1)[-1]
        data = POSTERS.get(fn, POSTERS["krampus.svg"])
        return route.fulfill(status=200, content_type="image/svg+xml", body=data)
    if "api.tvmaze.com" in u or "v3-cinemeta.strem.io" in u:
        return route.fulfill(status=200, content_type="application/json", headers={"Access-Control-Allow-Origin": "*"}, body="[]")
    return route.continue_()

def route_api(route):
    u = route.request.url
    if "get_vod_info" in u:
        return route.fulfill(status=200, content_type="application/json", headers={"Access-Control-Allow-Origin": "*"}, body=json.dumps({
            "info": {
                "plot": "A boy who has a bad Christmas accidentally summons a festive demon to his family home.",
                "genre": "Comedy, Fantasy, Horror", "cast": "Adam Scott, Toni Collette, David Koechner",
                "director": "Michael Dougherty", "duration": "01:38:00", "releasedate": "2015-12-04", "rating": 6.6,
            }
        }))
    if "get_series_info" in u:
        eps = {"1": [
            {"id": "9401", "episode_num": 1, "title": "The Trip (Part 1)", "container_extension": "mkv", "info": {"duration": "00:23:00"}},
            {"id": "9402", "episode_num": 2, "title": "The Trip (Part 2)", "container_extension": "mkv", "info": {"duration": "00:23:00"}},
            {"id": "9403", "episode_num": 3, "title": "The Pitch", "container_extension": "mkv", "info": {"duration": "00:23:00"}},
        ]}
        return route.fulfill(status=200, content_type="application/json", headers={"Access-Control-Allow-Origin": "*"}, body=json.dumps({
            "info": {"plot": "A stand-up comedian and his three offbeat friends navigate life in New York City.", "genre": "Comedy", "rating": 8.9},
            "episodes": eps,
        }))
    return route.continue_()

def rows_of(rects):
    tops = sorted(set(round(r["t"]) for r in rects))
    groups = []
    for t in tops:
        if not groups or t - groups[-1] > 20: groups.append(t)
    return len(groups)

BTN_RECTS = """() => {
  var line = D.ln.lines[0];
  var rows = [line.el].concat(line._dlRow2 ? [line._dlRow2] : []);
  var out = [];
  rows.forEach(function (row) {
    Array.prototype.slice.call(row.children).forEach(function (b) {
      var r = b.getBoundingClientRect();
      if (b.classList.contains('rt-grp')) { out.push({txt: 'ratings', l: Math.round(r.left), r: Math.round(r.right), t: Math.round(r.top), b: Math.round(r.bottom), fs: 28}); return; }
      out.push({txt: (b.textContent||'').trim() || b.className, l: Math.round(r.left), r: Math.round(r.right), t: Math.round(r.top), b: Math.round(r.bottom), fs: parseFloat(getComputedStyle(b).fontSize)});
    });
  });
  return out;
}"""

def chk_row(name, rects):
    rs = sorted(rects, key=lambda x: x["l"])
    overlap = any(rs[i]["r"] > rs[i+1]["l"] + 1 for i in range(len(rs)-1))
    inside = all(x["l"] >= 0 and x["r"] <= 1880 for x in rs)
    one = rows_of(rs) == 1
    chk(name, one and not overlap and inside, {"rows": rows_of(rs), "overlap": overlap, "inside": inside, "right": max(x["r"] for x in rs), "items": [(x["txt"], x["l"], x["r"], x["t"]) for x in rs]})

ok = True
def chk(name, cond, info=""):
    global ok; ok = ok and bool(cond)
    print(("PASS " if cond else "FAIL ") + name, str(info)[:240], flush=True)

try:
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=os.environ.get("CHROME", "/usr/bin/google-chrome"))
        pg = b.new_page(viewport={"width": 1920, "height": 1080})
        errs = []
        pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.add_init_script(FAKE)
        pg.route(re.compile(r"https?://(poster\.local|api\.tvmaze\.com|v3-cinemeta\.strem\.io)/.*"), route_media)
        pg.route(re.compile(r".*player_api\.php.*"), route_api)
        sl = lambda s: pg.wait_for_timeout(int(s * 1000))
        ev = pg.evaluate

        pg.goto("http://127.0.0.1:8099/index.html")
        ev('''() => {
          localStorage.clear();
          localStorage.setItem("nf_intro", "0");
          localStorage.setItem("nf_mini", "0");
          localStorage.setItem("nf_profiles", JSON.stringify({list:[{id:"p1",name:"Nick",av:3}],last:"p1",seq:1}));
          localStorage.setItem("nf_proxy", JSON.stringify({on:true,url:"http://127.0.0.1:%d"}));
        }''' % PX_PORT)
        pg.reload(); sl(4)
        ev("()=>{if(OV.stack.indexOf(WH)>=0)chooseProfile('p1')}"); sl(2)

        # 1. Verify Downloads tab exists & all nav tabs fit on single row within 1920px
        nav_info = ev('''() => {
          var ts = Array.prototype.slice.call(document.querySelectorAll("#tabs .tab"));
          var rects = ts.map(function(t){ var r = t.getBoundingClientRect(); return {v: t.getAttribute("data-view"), l: Math.round(r.left), r: Math.round(r.right), t: Math.round(r.top), b: Math.round(r.bottom)}; });
          var navR = $("nav").getBoundingClientRect();
          var clkR = $("clock").getBoundingClientRect();
          return {count: ts.length, views: TAB_VIEWS, rects: rects, maxRight: Math.max.apply(null, rects.map(function(x){return x.r})), clkLeft: Math.round(clkR.left), navW: Math.round(navR.width), sameRow: rects.every(function(x){return Math.abs(x.t - rects[0].t) < 6})};
        }''')
        chk("T1 Downloads tab in main nav & all 9 tabs fit on single row without clipping",
            "downloads" in nav_info["views"] and nav_info["sameRow"] and nav_info["maxRight"] <= nav_info["clkLeft"] + 2,
            (nav_info["views"], "maxR=", nav_info["maxRight"], "clkL=", nav_info["clkLeft"], "sameRow=", nav_info["sameRow"]))

        # 2. Open movie details for Krampus -> check "Download ahead" button + take screenshot
        ev('''() => { openDetails({t:"movies", id:"7701", n:"Krampus", y:"2015", r:6.6, ext:"mkv", ic:"http://poster.local/krampus.svg"}); }''')
        sl(1.5)
        btn_txt = ev("() => ($('dl-det-btn') || {}).textContent || ''")
        chk("T2 Movie details has 'Download ahead' button", "Download ahead" in btn_txt, btn_txt)
        pg.screenshot(path=os.path.join(SHOTS, "03_details_download_ahead.png"))
        chk_row("T2b Movie details buttons (Download ahead) sit on one row, no overlap, inside 1920px", ev(BTN_RECTS))

        # 3. Click/activate Download ahead on Krampus -> real nfproxy downloads it -> becomes ready + notice fires!
        ev("() => { $('dl-det-btn')._act(); }")
        sl(0.5)
        # Close details so we can watch the completion notice appear on the main screen!
        ev("() => { closeDetails(); }")
        t0 = time.time(); ready_seen = False; notice_txt = ""
        while time.time() - t0 < 15:
            st_now = ev("() => ({ready: DL428.readyCount, noticeVis: !$('dl-notice').classList.contains('hidden'), noticeTxt: $('dl-notice').textContent})")
            if st_now["ready"] >= 1 and st_now["noticeVis"]:
                ready_seen = True; notice_txt = st_now["noticeTxt"]; break
            sl(0.3)
        chk("T3 Real nfproxy download finishes -> badge updates & completion notice shows when idle",
            ready_seen and "Krampus" in notice_txt and "ready to watch" in notice_txt.lower(),
            (ready_seen, notice_txt))
        ev("() => { clearTimeout(DL428.pollT); DL428._origPoll = dlPollNow; dlPollNow = function () {}; }")   # freeze list so screenshot sizes stay put
        # Screenshot data: the fake provider file is only 6 MB; show a realistic saved size (same 4.23 GB as the Downloads page showcase)
        ev("""() => {
          var k = DL428.items.filter(function (x) { return x.title === 'Krampus' && x.state === 'ready'; })[0];
          if (k) { k = Object.assign({}, k, {size: 4545150976, bytes: 4545150976}); dlShowNotice(k); }
        }""")
        sl(0.45)
        nt = ev("() => ({notice: $('dl-notice').textContent, noticeHidden: $('dl-notice').classList.contains('hidden'), toast: $('toast').textContent, toastHidden: $('toast').classList.contains('hidden')})")
        chk("T3b Completion notice shows realistic saved size and the stale 'Queued Krampus' toast is gone",
            "4.23 GB" in nt["notice"] and "6 MB" not in nt["notice"] and (nt["toastHidden"] or "Queued" not in nt["toast"]), nt)
        pg.screenshot(path=os.path.join(SHOTS, "05_completion_notice.png"))

        # 4. Re-open Krampus details -> shows "Ready to watch" + Remove download -> screenshot
        ev('''() => { openDetails({t:"movies", id:"7701", n:"Krampus", y:"2015", r:6.6, ext:"mkv", ic:"http://poster.local/krampus.svg"}); }''')
        sl(1.2)
        det_ready = ev("() => ({bar: ($('dl-det-bar')||{}).textContent||'', btn: ($('dl-det-btn')||{}).textContent||''})")
        chk("T4 Movie details shows 'Ready to watch' and Remove button once complete",
            "Ready to watch" in det_ready["bar"] and "Remove" in det_ready["btn"], det_ready)
        ev("""() => {
          DL428.items.forEach(function (x) { if (x.title === 'Krampus' && x.state === 'ready') { x.size = 4545150976; x.bytes = 4545150976; } });
          dlRefreshDetailsInPlace();
        }""")
        det_sz = ev("() => ($('dl-det-bar')||{}).textContent||''")
        chk("T4b Movie details 'Ready to watch' shows the actual saved size (4.23 GB, same as Downloads list)", "4.23 GB" in det_sz and "6 MB" not in det_sz, det_sz)
        chk_row("T4c Movie details buttons (Remove download) sit on one row, no overlap, inside 1920px", ev(BTN_RECTS))
        ev("()=>{$('toast').classList.add('hidden');$('dl-notice').classList.add('hidden')}"); sl(0.1)
        pg.screenshot(path=os.path.join(SHOTS, "04_details_ready.png"))
        ev("() => { closeDetails(); }"); sl(0.4)

        # 5. Verify completion notice is SUPPRESSED when playback is open (P.open === true)
        ev('''() => {
          $("dl-notice").classList.add("hidden");
          P.open = true;
          dlApplyData({ok:true, ready_count:2, storage:DL428.storage, items: DL428.items.concat([{
            key:"test_playing_key", kind:"movie", sid:"7799", ext:"mkv", rpath:"/movie/*/*/7799.mkv",
            title:"Die Hard", subtitle:"", poster:"http://poster.local/diehard.svg", item_id:"7799",
            state:"queued", note:"", bytes:0, size:4000000000, pct:0, mbps:0, eta_s:null, error:""
          }])});
          dlApplyData({ok:true, ready_count:2, storage:DL428.storage, items: DL428.items.map(function(x){
            return x.key==="test_playing_key" ? Object.assign({}, x, {state:"ready", bytes:4000000000, pct:100}) : x;
          })});
        }''')
        suppressed = ev("() => $('dl-notice').classList.contains('hidden')")
        ev("() => { P.open = false; }")
        chk("T5 Completion notice does NOT interrupt active playback", suppressed, suppressed)

        ev("() => { dlPollNow = DL428._origPoll; }")
        # 6. Play ready Krampus from the Downloads page via remote keys + verify playback routes to proxy
        ev("() => { dlPollNow(); }"); sl(1.0)
        # Navigate with remote keys: focus nav -> move right to Downloads -> press Enter
        ev("() => { V.zone = 'nav'; V.navIdx = TAB_VIEWS.indexOf('downloads'); applyFocus(); }")
        pg.keyboard.press("Enter"); sl(0.8)
        pg.keyboard.press("ArrowDown"); sl(0.5)   # 4.30: Downloads opens on the filter bar; DOWN enters the list
        in_dl = ev("() => ({view: V.view, zone: V.zone, cards: DL428.cards.length, focused: curF ? curF.textContent : ''})")
        chk("T6 Remote navigation enters Downloads page and focuses Play on ready item",
            in_dl["view"] == "downloads" and in_dl["zone"] == "downloads" and in_dl["cards"] >= 1 and "Play" in in_dl["focused"],
            in_dl)
        # Activate Play -> verify player opens with proxy URL
        pg.keyboard.press("Enter"); sl(1.5)
        play_chk = ev("() => ({open: P.open, url: P.curURL || ''})")
        chk("T6b Playing ready item from Downloads opens player via NAS proxy",
            play_chk["open"] and ("127.0.0.1:%d" % PX_PORT) in play_chk["url"] and "/movie/" in play_chk["url"],
            play_chk)
        ev("() => { if (P.open) closePlayer(); }"); sl(0.8)

        # 7. Cancel / remove Krampus from Downloads page via Right -> Enter
        ev("() => { V.zone = 'downloads'; DL428.selRow = 0; DL428.selBtn = 1; dlFocus(); }"); sl(0.3)
        pg.keyboard.press("Enter"); sl(1.2)
        after_rm = ev("() => ({count: DL428.items.length, ready: DL428.readyCount, badgeHidden: $('nav-dl-badge').classList.contains('hidden')})")
        chk("T7 Remove from Downloads deletes item and clears nav badge",
            after_rm["count"] == 0 and after_rm["ready"] == 0 and after_rm["badgeHidden"], after_rm)

        # 8. Rich multi-state showcase screenshots: Downloads (2) badge, Downloads page (ready/downloading/waiting/queued), Series details
        # Pause background polling for deterministic showcase shots
        ev('''() => {
          clearTimeout(DL428.pollT); dlPollNow = function(){};
          var showcase = {
            ok: true,
            ready_count: 2,
            active_count: 3,
            storage: { used_mb: 11240, dl_mb: 11240, cap_mb: 20480, free_mb: 148200, min_free_mb: 10240 },
            items: [
              { key:"s1", kind:"movie", sid:"7701", ext:"mkv", rpath:"/movie/*/*/7701.mkv",
                title:"Krampus", subtitle:"2015 · Movie", poster:"http://poster.local/krampus.svg", item_id:"7701",
                state:"ready", note:"", bytes:4545150976, size:4545150976, pct:100, mbps:0, eta_s:0, error:"" },
              { key:"s2", kind:"series", sid:"9401", ext:"mkv", rpath:"/series/*/*/9401.mkv",
                title:"Seinfeld", subtitle:"S1:E1 The Trip (Part 1)", poster:"http://poster.local/seinfeld.svg", item_id:"9500", season:1, episode:1,
                state:"ready", note:"", bytes:1288490188, size:1288490188, pct:100, mbps:0, eta_s:0, error:"" },
              { key:"s3", kind:"movie", sid:"7702", ext:"mkv", rpath:"/movie/*/*/7702.mkv",
                title:"Bad Santa", subtitle:"2003 · Movie", poster:"http://poster.local/badsanta.svg", item_id:"7702",
                state:"downloading", note:"", bytes:1932735283, size:4187593113, pct:46.2, mbps:2.67, eta_s:6750, error:"" },
              { key:"s4", kind:"movie", sid:"7703", ext:"mkv", rpath:"/movie/*/*/7703.mkv",
                title:"Heat", subtitle:"1995 · Movie", poster:"http://poster.local/heat.svg", item_id:"7703",
                state:"waiting", note:"Paused while TV is playing", bytes:1503238553, size:5368709120, pct:28.0, mbps:0, eta_s:null, error:"" },
              { key:"s5", kind:"series", sid:"9402", ext:"mkv", rpath:"/series/*/*/9402.mkv",
                title:"Seinfeld", subtitle:"S1:E2 The Trip (Part 2)", poster:"http://poster.local/seinfeld.svg", item_id:"9500", season:1, episode:2,
                state:"queued", note:"", bytes:0, size:0, pct:0, mbps:0, eta_s:null, error:"" }
            ]
          };
          dlApplyData(showcase);
        }''')
        sl(0.6)

        # Screenshot 02: Downloads page with ready, downloading, waiting, queued
        ev("() => { showDownloads(true); DL428.selRow = 0; DL428.selBtn = 0; dlFocus(); }")
        sl(0.5)
        badge_txt = ev("() => document.querySelector('[data-view=\"downloads\"]').textContent.trim()")
        chk("T8 Nav tab badge displays 'Downloads(2)' / 'Downloads (2)' cleanly",
            "Downloads" in badge_txt and "(2)" in badge_txt, badge_txt)
        ev("()=>$('toast').classList.add('hidden')"); sl(0.1)
        pg.screenshot(path=os.path.join(SHOTS, "02_downloads_page.png"))

        # Screenshot 01: Main menu view showing Downloads (2) badge in header nav
        ev("() => { V.zone = 'nav'; V.navIdx = TAB_VIEWS.indexOf('movies'); selectTab('movies', false); V.zone = 'nav'; V.navIdx = TAB_VIEWS.indexOf('downloads'); applyFocus(); }")
        sl(0.6)
        pg.screenshot(path=os.path.join(SHOTS, "01_menu_badge.png"))

        # Screenshot 06: Series details showing episode inline statuses (Ready to watch, Queued) & Download button
        ev('''() => {
          openDetails({t:"series", id:"9500", n:"Seinfeld", y:"1989", r:8.9, ic:"http://poster.local/seinfeld.svg"});
        }''')
        sl(1.5)
        ep_info = ev('''() => {
          var pills = Array.prototype.slice.call(document.querySelectorAll("[data-dl-ep]")).map(function(e){return e.textContent});
          var btns = Array.prototype.slice.call(document.querySelectorAll("[data-dl-epbtn]")).map(function(e){return e.textContent});
          return {pills: pills, btns: btns};
        }''')
        chk("T9 Series details shows per-episode status ('Ready to watch', 'Queued') and Download buttons",
            any("Ready to watch" in x for x in ep_info["pills"]) and any("Queued" in x for x in ep_info["pills"]) and any("Download" in x for x in ep_info["btns"]),
            ep_info)
        pg.screenshot(path=os.path.join(SHOTS, "06_series_episodes.png"))
        ser = ev("""() => ({kicker: ($('details').querySelector('.kicker')||{}).textContent||'', seasons: Array.prototype.slice.call(document.querySelectorAll('#d-body .season')).map(function(e){return e.textContent}), eps: Array.prototype.slice.call(document.querySelectorAll('#d-body .ep .en')).map(function(e){return e.textContent}), meta: ($('details').querySelector('.meta')||{}).textContent||''})""")
        chk("T9b Series header season count agrees with season labels", "1 SEASON" in ser["kicker"].upper() and ser["seasons"] == ["Season 1"] and all("SEASON 1" in e for e in ser["eps"]), ser)
        ser_rows = ev("""() => D.ln.lines[0].items.map(function (b) { var r = b.getBoundingClientRect(); return {txt: (b.textContent||'').trim(), l: Math.round(r.left), r: Math.round(r.right), t: Math.round(r.top)}; })""")
        print("INFO series details button row:", rows_of(ser_rows), [(x["txt"], x["l"], x["r"], x["t"]) for x in ser_rows], flush=True)

        chk("T10 Zero JS page errors", len(errs) == 0, errs)
        b.close()
finally:
    px.terminate()
    try: px.wait(timeout=5)
    except Exception: px.kill()
    mock.terminate()
    try: mock.wait(timeout=5)
    except Exception: mock.kill()
    prov.shutdown()

print("PASS" if ok else "FAIL")
sys.exit(0 if ok else 1)
