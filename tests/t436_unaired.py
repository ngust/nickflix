"""4.36.0: unaired episodes (badge, dimmed row, "Not out yet" message with Try anyway) and stuck VOD starts that stop
with a clear error (Retry / Back). Local mock only; TVmaze is served from the test. Dexter: Resurrection S02E10 metadata as the
provider sent it on Dec 31, 2026 (info.air_date 2027-01-03) and as TVmaze lists it (airdate 2027-01-01).
Run: python3 tests/t436_unaired.py (from the repo root). Screenshots: $NF_SHOTS (default /tmp)."""
import json, os, re, signal, subprocess, sys, threading, time, http.server, socketserver
from playwright.sync_api import sync_playwright
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); OUT = "/tmp/nf_t436"; SHOTS = os.environ.get("NF_SHOTS", "/tmp")
os.makedirs(OUT, exist_ok=True); os.makedirs(SHOTS, exist_ok=True)
cfg = open(os.path.join(ROOT, "tests", "config.test.js")).read().replace("extraOrigins: []", 'extraOrigins: [], proxyUrls: ["http://127.0.0.1:9946"]')
open(OUT + "/config436.js", "w").write(cfg)
subprocess.check_call([sys.executable, ROOT + "/tools/build.py", "--config", OUT + "/config436.js", "--out", OUT + "/dist"], stdout=subprocess.DEVNULL)
signal.signal(signal.SIGTERM, lambda *a: sys.exit(1))
mock = subprocess.Popen([sys.executable, ROOT + "/tools/mock.py"], env=dict(os.environ, NF_APP=OUT + "/dist/app"), stdout=subprocess.DEVNULL, stderr=subprocess.STDOUT); time.sleep(1.5)
FP = {"ahead": 0.0, "intake": 0.0, "state": "filling", "missing": [], "diag": [], "source": "upstream"}
class PXH(http.server.BaseHTTPRequestHandler):
    def log_message(s, *a): pass
    def out(s, code, obj):
        b = json.dumps(obj).encode(); s.send_response(code); s.send_header("Content-Type", "application/json"); s.send_header("Access-Control-Allow-Origin", "*")
        s.send_header("Content-Length", str(len(b))); s.end_headers(); s.wfile.write(b)
    def do_OPTIONS(s): s.out(204, {})
    def do_GET(s):
        if s.path == "/health": s.send_response(200); s.send_header("Access-Control-Allow-Origin", "*"); s.send_header("Content-Length", "2"); s.end_headers(); s.wfile.write(b"ok"); return
        if s.path == "/chk/dead": return s.out(200, {"ok": True, "v": 1, "ts": 1, "dead": []})
        if s.path == "/status":
            return s.out(200, {"version": "4.26.0", "missing": FP["missing"], "debrid": {"enabled": True, "active": False, "last_source": "upstream"},
                               "vod": {"file": FP.get("file", "/series/*/*/2179244.mp4"), "clients": 1, "state": FP["state"], "ahead_s": None, "ahead_mb": FP["ahead"], "stored_mb": 0.0, "intake_mbps": FP["intake"], "send_mbps": 0.0, "source": FP["source"]}})
        if s.path == "/diag": return s.out(200, {"ok": True, "events": FP["diag"]})
        if s.path.startswith("/vod/hold"): return s.out(200, {"ok": True, "held": True})
        if s.path.startswith("/series/") or s.path.startswith("/movie/"):
            s.send_response(200); s.send_header("Content-Type", "video/mp4"); s.send_header("Access-Control-Allow-Origin", "*"); s.send_header("Content-Length", "0"); s.end_headers(); return
        s.out(404, {})
    def do_POST(s): s.rfile.read(int(s.headers.get("Content-Length") or 0)); s.out(200, {"ok": True})
socketserver.ThreadingTCPServer.allow_reuse_address = True
pxs = socketserver.ThreadingTCPServer(("127.0.0.1", 9946), PXH); threading.Thread(target=pxs.serve_forever, daemon=True).start()
FAKE = open(os.path.join(ROOT, "tests", "tpb.py"), encoding="utf-8").read().split("FAKE = r'''")[1].split("'''")[0]

def dexter():
    s2 = [("2123451", 1, "Risky Business", "mkv", "2026-11-01"), ("2138967", 2, "Fallen", "ts", "2026-11-08"), ("2178011", 8, "Rule Number One", "mkv", "2026-12-20"),
          ("2179243", 9, "Credit Where Credit is Due", "mp4", "2026-12-27"), ("2179244", 10, "Now You See Me", "mp4", "2027-01-03"), ("2179999", 11, "No Date Yet", "mp4", None)]
    eps = [{"id": i, "episode_num": n, "season": 2, "title": "Dexter: Resurrection (2025)_eng - S02E%02d - %s" % (n, t), "container_extension": x, "added": "1798036950",
            "info": dict({"duration": "00:52:39"}, **({"air_date": a} if a else {}))} for i, n, t, x, a in s2]
    return {"info": {"name": "Dexter: Resurrection (2025)_eng", "releaseDate": "2025-07-13", "tmdb": "259909"}, "episodes": {"2": eps}}
TVM_SEARCH = [{"score": 1, "show": {"id": 78665, "name": "Dexter: Resurrection", "premiered": "2025-07-11"}}]
TVM_SHOW = {"id": 78665, "name": "Dexter: Resurrection", "premiered": "2025-07-11", "status": "Running", "summary": "<p>Dexter</p>", "genres": ["Drama"],
            "_embedded": {"episodes": [{"season": 2, "number": n, "name": t, "airdate": a, "summary": ""} for n, t, a in
                          [(1, "Risky Business", "2026-10-30"), (2, "Fallen", "2026-11-06"), (8, "Rule Number One", "2026-12-18"), (9, "Credit Where Credit Is Due", "2026-12-25"), (10, "Now You See Me", "2027-01-01")]],
                          "cast": [], "crew": []}}
def route_meta(route):
    u = route.request.url
    if "api.tvmaze.com" in u:
        body = TVM_SEARCH if "/search/shows" in u else TVM_SHOW if "/shows/78665" in u else []
        return route.fulfill(status=200, content_type="application/json", headers={"Access-Control-Allow-Origin": "*"}, body=json.dumps(body))
    return route.fulfill(status=404, body="")
def route_api(route):
    u = route.request.url
    if "get_series_info" in u and "series_id=38779" in u:
        return route.fulfill(status=200, content_type="application/json", headers={"Access-Control-Allow-Origin": "*"}, body=json.dumps(dexter()))
    return route.continue_()
ok = True
def chk(name, cond, info=""):
    global ok; ok = ok and bool(cond); print(("PASS " if cond else "FAIL ") + name, str(info)[:400], flush=True)
DEX = '{t:"series",id:38779,n:"Dexter: Resurrection (2025)_eng",y:"2025"}'
try:
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=os.environ.get("CHROME", "/usr/bin/google-chrome"), args=["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1"])
        pg = b.new_page(viewport={"width": 1920, "height": 1080})
        sl = lambda x: pg.wait_for_timeout(int(x * 1000)); errs = []; pg.on("pageerror", lambda e: errs.append(str(e))); pg.add_init_script(FAKE)
        pg.route(re.compile(r"https?://(api\.tvmaze\.com|v3-cinemeta\.strem\.io|bd\.local|image\.tmdb\.org)/.*"), route_meta)
        pg.route(re.compile(r".*player_api\.php.*"), route_api)
        pg.goto("http://127.0.0.1:8099/index.html"); ev = pg.evaluate
        ev('''()=>{localStorage.clear();localStorage.setItem("nf_intro","0");localStorage.setItem("nf_mini","0");localStorage.setItem("nf_profiles",JSON.stringify({list:[{id:"p1",name:"Nick",av:0}],last:"p1",seq:1}));localStorage.setItem("nf_proxy",JSON.stringify({on:true,url:"http://127.0.0.1:9946"}));}''')
        pg.reload(); sl(7)
        ev("()=>{if(OV.stack.indexOf(WH)>=0)chooseProfile('p1')}"); sl(1.5)
        # fixed "today": Thursday Dec 31, 2026
        ev("()=>{window.__RD=Date; window.Date=class extends __RD{constructor(...a){if(a.length)super(...a);else super(2026,11,31,20,0,0);} static now(){return new __RD(2026,11,31,20,0,0).getTime();}};}")
        chk("today is Dec 31, 2026 in the test", ev("()=>n436Today()") == 20261231, ev("()=>n436Today()"))
        def key(c):
            ev("""c=>{var e=new KeyboardEvent('keydown',{bubbles:true,cancelable:true});Object.defineProperty(e,'keyCode',{get:function(){return c}});Object.defineProperty(e,'which',{get:function(){return c}});
                  Object.defineProperty(e,'key',{get:function(){return undefined}});document.body.dispatchEvent(e);}""", c); sl(0.25)
        RIGHT, LEFT, OK, BACK = 39, 37, 13, 10009
        # ---- unaired episode ----
        ev("(s)=>{window.__s=eval('('+s+')');openDetails(window.__s)}", DEX); sl(3.5)
        ev("()=>{D.season='2';renderDetails('')}"); sl(0.8)
        rows = ev("""()=>Array.prototype.map.call(document.querySelectorAll('#d-body .ep'),function(r){var b=r.querySelector('.n436-badge');return {t:(r.querySelector('.et')||{}).textContent,badge:b?b.textContent:null,
                     dim:r.classList.contains('n436-soon'),op:+getComputedStyle(r).opacity}})""")
        print(json.dumps(rows))
        by = {r["t"]: r for r in rows}
        e10 = [r for r in rows if "Now You See Me" in (r["t"] or "")]
        chk("S02E10 shows the badge 'Airs Fri, Jan 1' (TVmaze date)", len(e10) == 1 and e10[0]["badge"] == "Airs Fri, Jan 1", e10)
        chk("S02E10 row is dimmed", len(e10) == 1 and e10[0]["dim"] and e10[0]["op"] < 0.85, e10)
        aired = [r for r in rows if "Credit Where" in (r["t"] or "")]
        chk("aired S02E09 has no badge and is not dimmed", len(aired) == 1 and not aired[0]["badge"] and not aired[0]["dim"], aired)
        nod = [r for r in rows if "No Date Yet" in (r["t"] or "")]
        chk("episode with no air date anywhere is left as is", len(nod) == 1 and not nod[0]["badge"] and not nod[0]["dim"], nod)
        chk("provider air_date kept in the saved episode list", "2027-01-03" in (ev("()=>localStorage.getItem('nf_si5')") or ""))
        # focus the S02E10 row and press OK
        idx = ev("""()=>{var rows=[...document.querySelectorAll('#d-body .ep')],k=rows.findIndex(r=>/Now You See Me/.test(r.textContent));
                 for(var li=0;li<D.ln.lines.length;li++){var j=D.ln.lines[li].items.indexOf(rows[k]); if(j>=0){D.ln.li=li;D.ln.ci=j;lnFocus(D.ln);return k;}} return -1;}""")
        sl(0.3)
        pg.screenshot(path=SHOTS + "/t436_unaired_badge.png")
        ev("()=>{AVLOG.length=0}")
        key(OK); sl(0.4)
        dlg = ev("()=>{var d=document.getElementById('nf436-dlg');return d?{t:d.querySelector('.n436-title').textContent,b:[...d.querySelectorAll('.n436-btn')].map(x=>x.textContent),f:[...d.querySelectorAll('.n436-btn')].findIndex(x=>x.classList.contains('f'))}:null}")
        chk("OK on S02E10 shows 'Not out yet — airs Friday, Jan 1'", dlg and dlg["t"] == "Not out yet \u2014 airs Friday, Jan 1", dlg)
        chk("message offers Back and Try anyway, Back focused", dlg and dlg["b"] == ["Back", "Try anyway"] and dlg["f"] == 0, dlg)
        chk("playback did not start", not ev("()=>P.open") and not any(x[1].startswith("open") for x in ev("()=>AVLOG")), ev("()=>AVLOG"))
        pg.screenshot(path=SHOTS + "/t436_not_out_yet.png")
        key(RIGHT); chk("Right moves focus to Try anyway", ev("()=>[...document.querySelectorAll('#nf436-dlg .n436-btn')].findIndex(x=>x.classList.contains('f'))") == 1)
        key(LEFT); chk("Left moves back to Back", ev("()=>[...document.querySelectorAll('#nf436-dlg .n436-btn')].findIndex(x=>x.classList.contains('f'))") == 0)
        key(OK); sl(0.4)
        chk("Back closes the message without playing", not ev("()=>!!document.getElementById('nf436-dlg')") and not ev("()=>P.open") and ev("()=>D.open"))
        key(OK); sl(0.3); key(BACK); sl(0.3)
        chk("BACK closes the message without playing", not ev("()=>!!document.getElementById('nf436-dlg')") and not ev("()=>P.open") and ev("()=>D.open"))
        key(OK); sl(0.3); key(RIGHT); key(OK); sl(1.5)
        chk("Try anyway starts the episode", ev("()=>P.open") and any("2179244" in x[1] for x in ev("()=>AVLOG")), ev("()=>AVLOG")[:4])
        ev("()=>{if(P.open)closePlayer()}"); sl(0.8)
        # an aired episode still plays straight away
        ev("""()=>{var rows=[...document.querySelectorAll('#d-body .ep')],k=rows.findIndex(r=>/Credit Where/.test(r.textContent));
                 for(var li=0;li<D.ln.lines.length;li++){var j=D.ln.lines[li].items.indexOf(rows[k]); if(j>=0){D.ln.li=li;D.ln.ci=j;lnFocus(D.ln);}}}""")
        key(OK); sl(1.5)
        chk("aired episode plays on OK as before", ev("()=>P.open") and not ev("()=>!!document.getElementById('nf436-dlg')"))
        ev("()=>{if(P.open)closePlayer()}"); sl(0.8)
        # provider air_date alone (no TVmaze date for E11 -> none; use E10 with TVmaze missing)
        prov = ev("()=>{var e=D.eps['2'].filter(x=>x.id==='2179244')[0];var keep=e._n436air;e._n436air='';var v=n436Air(e);e._n436air=keep;return v}")
        chk("provider info.air_date is used when TVmaze has none", prov == 20270103, prov)

        # ---- stuck start ----
        def start_stuck(fail=True):
            ev("()=>{if(P.open)closePlayer()}"); sl(0.6)
            ev("()=>{FAIL_PREP=%s;}" % ("9999" if fail else "0"))
            ev("(s)=>{window.__s=eval('('+s+')');D.item=window.__s;D.flat=[{s:2,e:9,id:'2179243',ext:'mp4',title:'Credit Where Credit is Due'}];D.eps={'2':[{id:'2179243',episode_num:9,title:'x',info:{air_date:'2026-12-27'}}]};playFlat(0,0)}", DEX)
        def err_dlg():
            return ev("()=>{var d=document.getElementById('nf436-dlg');return d?{k:d.className,t:d.querySelector('.n436-title').textContent,b:[...d.querySelectorAll('.n436-btn')].map(x=>x.textContent)}:null}")
        # 1. Dexter S02E10 style: future air date, provider never sends bytes
        FP.update(ahead=0.0, intake=0.0, state="filling", missing=[], diag=["20:01:02 debrid: candidate 451 infringing_file for tt0000001 (abc 1080p web)"])
        ev("()=>{if(P.open)closePlayer()}"); sl(0.6)
        ev("()=>{FAIL_PREP=9999}")
        ev("(s)=>{window.__s=eval('('+s+')');D.item=window.__s;D.flat=[{s:2,e:10,id:'2179244',ext:'mp4',title:'Now You See Me'}];D.eps={'2':[{id:'2179244',episode_num:10,title:'x',info:{air_date:'2027-01-03'},_n436air:'2027-01-01'}]};NF436.force['2179244']=1;playFlat(0,0)}", DEX)
        sl(3)
        chk("stuck start: loader is up while reconnecting", ev("()=>P.open && !P.started"))
        t_start = time.time(); d = None
        while time.time() - t_start < 75:
            d = err_dlg()
            if d: break
            sl(1)
        el = time.time() - t_start
        chk("stuck reconnect gives up within about 45-60 s", d is not None and el < 65, (round(el, 1), d))
        chk("unaired episode: 'This episode may not be released yet (airs Friday, Jan 1)'", d and d["t"] == "This episode may not be released yet (airs Friday, Jan 1)", d)
        chk("error screen offers Retry and Back", d and d["b"] == ["Retry", "Back"], d)
        chk("loader stopped", ev("()=>{var e=document.getElementById('nfspin');return !e||e.className==='off'}"))
        pg.screenshot(path=SHOTS + "/t436_stuck_error.png")
        n_open = len([x for x in ev("()=>AVLOG") if x[1].startswith("open")])
        sl(6)
        chk("no more reconnects after giving up", len([x for x in ev("()=>AVLOG") if x[1].startswith("open")]) == n_open)
        key(RIGHT); key(OK); sl(0.8)
        chk("Back leaves the player", not ev("()=>P.open") and not ev("()=>!!document.getElementById('nf436-dlg')"))
        # 2. provider missing
        FP.update(state="missing", missing=["/series/*/*/2179243.mp4"], diag=[])
        start_stuck(); t_start = time.time(); d = None
        while time.time() - t_start < 75:
            d = err_dlg()
            if d: break
            sl(1)
        chk("missing at the provider: 'Source unavailable from provider'", d and d["t"] == "Source unavailable from provider", d)
        FP.update(state="filling", missing=[])
        ev("()=>{FAIL_PREP=0;AVLOG.length=0}"); key(OK); sl(2.5)
        chk("Retry starts the title again", not ev("()=>!!document.getElementById('nf436-dlg')") and ev("()=>P.open") and any(x[1].startswith("open series/2179243") for x in ev("()=>AVLOG")), ev("()=>[P.open,P.started,AVLOG]"))
        ev("()=>{if(P.open)closePlayer()}"); sl(0.6)
        # 3. Real-Debrid 451, aired title, no progress
        FP.update(state="filling", missing=[], diag=["20:01:02 debrid: candidate 451 infringing_file for tt0000001 (abc 1080p web)"], source="upstream")
        start_stuck(); t_start = time.time(); d = None
        while time.time() - t_start < 75:
            d = err_dlg()
            if d: break
            sl(1)
        chk("Real-Debrid 451 in the proxy diag: 'Real-Debrid blocked this title'", d and d["t"] == "Real-Debrid blocked this title", d)
        key(BACK); sl(0.6)
        chk("BACK on the error screen leaves the player", not ev("()=>P.open"))
        # 4. proxy is receiving bytes -> keep waiting past 45 s
        FP.update(state="filling", missing=[], diag=[], ahead=0.0, intake=3.0)
        start_stuck(fail=False)
        ev("()=>{P.started=false}")
        sl(52)
        chk("bytes arriving at the proxy: no give-up after 45 s", err_dlg() is None and ev("()=>P.open"), err_dlg())
        ev("()=>{if(P.open)closePlayer();FAIL_PREP=0}"); sl(0.5)
        chk("no page errors", not errs, errs[:3])
        b.close()
finally:
    mock.terminate(); pxs.shutdown()
print("ALL PASS" if ok else "SOME FAILED")
sys.exit(0 if ok else 1)
