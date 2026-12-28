"""4.23.0: proxy is the buffer (small AVPlay buffer through a 4.20 proxy, no pause-refill while the proxy has plenty), hold + one
reopen at the saved position when the proxy is in an outage, reserve build (pause on purpose, OK plays now), missing title (no
retries), the reserve-build ASCII display, episode titles + descriptions (toggle in Settings), scrollable fun profile stats.
Run: python3 tests/t423.py (from the repo root). Needs python3 + playwright + Chrome.
Screenshots ($NF_SHOTS, default /tmp): t423_reserve.png, t423_loader422.png, t423_episodes.png, t423_profile.png, t423_profile2.png"""
import json, os, re, subprocess, sys, threading, time, urllib.request, http.server, socketserver
from playwright.sync_api import sync_playwright
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); OUT = "/tmp/nf_t423"; SHOTS = os.environ.get("NF_SHOTS", "/tmp")
cfg = open(os.path.join(ROOT, "tests", "config.test.js")).read().replace("extraOrigins: []", 'extraOrigins: [], proxyUrls: ["http://127.0.0.1:9943"]')
os.makedirs(OUT, exist_ok=True); os.makedirs(SHOTS, exist_ok=True); open(OUT + "/config423.js", "w").write(cfg)
subprocess.check_call([sys.executable, ROOT + "/tools/build.py", "--config", OUT + "/config423.js", "--out", OUT + "/dist"], stdout=subprocess.DEVNULL)
subprocess.call("pkill -f tools/mock.py", shell=True); time.sleep(0.5)
mock = subprocess.Popen([sys.executable, ROOT + "/tools/mock.py"], env=dict(os.environ, NF_APP=OUT + "/dist/app"), stdout=subprocess.DEVNULL, stderr=subprocess.STDOUT); time.sleep(1.5)
FP = {"ver": "4.20.0", "vod": {"file": "/movie/*/*/1.mkv", "clients": 1, "state": "full", "ahead_s": 120.0, "ahead_mb": 300.0, "stored_mb": 2400.0, "ratio": 2.6, "eta_s": 0, "intake_mbps": 41.7, "bitrate_mbps": 16.0, "play_mbps": 16.0, "target_s": 180}, "holds": 0, "missing": []}
class PXH(http.server.BaseHTTPRequestHandler):
    def log_message(s, *a): pass
    def out(s, code, obj):
        b = json.dumps(obj).encode(); s.send_response(code); s.send_header("Content-Type", "application/json"); s.send_header("Access-Control-Allow-Origin", "*")
        s.send_header("Access-Control-Allow-Headers", "Content-Type"); s.send_header("Content-Length", str(len(b))); s.end_headers(); s.wfile.write(b)
    def do_OPTIONS(s): s.out(204, {})
    def do_GET(s):
        if s.path == "/health": s.send_response(200); s.send_header("Access-Control-Allow-Origin", "*"); s.send_header("Content-Length", "2"); s.end_headers(); s.wfile.write(b"ok"); return
        if s.path == "/chk/dead": return s.out(200, {"ok": True, "v": 1, "ts": 1, "dead": []})
        if s.path == "/status":
            o = {"version": FP["ver"], "missing": FP["missing"], "vod": FP["vod"]}
            if FP["ver"] >= "4.20": o["spool"] = {"on": True, "ok": True}
            return s.out(200, o)
        if s.path.startswith("/vod/hold"): FP["holds"] += 1; return s.out(200, {"ok": True, "held": True, "vod": FP["vod"]})
        s.out(404, {})
    def do_POST(s): s.rfile.read(int(s.headers.get("Content-Length") or 0)); s.out(200, {"ok": True})
socketserver.ThreadingTCPServer.allow_reuse_address = True
pxs = socketserver.ThreadingTCPServer(("127.0.0.1", 9943), PXH); threading.Thread(target=pxs.serve_forever, daemon=True).start()
FAKE = open(os.path.join(ROOT, "tests", "tpb.py"), encoding="utf-8").read().split("FAKE = r'''")[1].split("'''")[0]
ok = True
def chk(name, cond, info=""):
    global ok; ok = ok and bool(cond); print(("PASS " if cond else "FAIL ") + name, str(info)[:300], flush=True)
def setv(**kw): FP["vod"].update(kw)
try:
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=os.environ.get("CHROME", "/usr/bin/google-chrome")); pg = b.new_page(viewport={"width": 1920, "height": 1080})
        errs = []; pg.on("pageerror", lambda e: errs.append(str(e))); pg.add_init_script(FAKE)
        pg.goto("http://127.0.0.1:8099/index.html"); ev = pg.evaluate
        ev('''()=>{localStorage.clear();localStorage.setItem("nf_intro","0");localStorage.setItem("nf_profiles",JSON.stringify({list:[{id:"p1",name:"Nick",av:3}],last:"p1",seq:1}));localStorage.setItem("nf_proxy",JSON.stringify({on:true,url:"http://127.0.0.1:9943"}));}''')
        pg.reload(); time.sleep(7)
        ev("()=>{if(OV.stack.indexOf(WH)>=0)chooseProfile('p1')}"); time.sleep(1.5)
        chk("profile chosen, home showing", ev("()=>OV.stack.indexOf(WH)<0"), "")
        chk("4.20 proxy detected (spool)", ev("()=>NF423.cap") is True, ev("()=>[NF423.cap,NF423.ver,PX.ok]"))
        # 1. small AVPlay buffer through the proxy
        ev('()=>{AVLOG.length=0;startPlayback("Poker Face 4K",["http://127.0.0.1:9943/movie/u/p/1.mkv"],true,0)}'); time.sleep(1.6)
        L = [x[1] for x in ev("()=>AVLOG")]
        chk("4K through a 4.20 proxy: AVPlay buffer 8 s / 6 s (was 30 / 40)", "buf PLAYER_BUFFER_FOR_PLAY 8" in L and "buf PLAYER_BUFFER_FOR_RESUME 6" in L, [x for x in L if x.startswith("buf")])
        ev("()=>closePlayer()"); time.sleep(0.6)
        ev('()=>{AVLOG.length=0;startPlayback("Boardwalk Empire  \u2022  S1:E2 Pilot",["http://127.0.0.1:9943/series/u/p/1.mkv"],true,0)}'); time.sleep(3.5)
        L = [x[1] for x in ev("()=>AVLOG")]
        chk("HD through a 4.20 proxy: AVPlay buffer 6 s / 4 s", "buf PLAYER_BUFFER_FOR_PLAY 6" in L and "buf PLAYER_BUFFER_FOR_RESUME 4" in L, [x for x in L if x.startswith("buf")])
        # 2. pause-refill skipped while the proxy has plenty
        ev("()=>n3Refresh()"); time.sleep(1)
        ev("()=>pbRefill(PB.gen,15)"); time.sleep(0.3)
        dg = ev("()=>(lsGet('nf_pdiag',[])||[]).map(function(x){return x.e}).slice(-4)")
        chk("pause-refill skipped while the proxy has 30 s+ ready", ev("()=>PB.rfT") is None and "refill-skip" in dg and ev("()=>webapis.avplay.getState()") == "PLAYING", dg)
        # 3. reserve build when the proxy is paced
        setv(file="/series/*/*/1.mkv", state="paced", ahead_s=4.0, ahead_mb=8.0, stored_mb=96.0, ratio=1.05, eta_s=412, intake_mbps=16.8, bitrate_mbps=16.0)
        ev("()=>{NF423.res.lastAuto=0;NF423.res.skipUntil=0;n3Refresh(function(s){n3Auto(s.vod)})}"); time.sleep(1.6)
        st = ev("()=>[webapis.avplay.getState(),NF423.res.on,NF423.res.why,document.getElementById('nfres').className]")
        txt = ev("()=>document.getElementById('nfres').innerText")
        print(txt)
        chk("paced provider: playback paused on purpose, reserve build shown", st[0] == "PAUSED" and st[1] and st[2] == "paced" and st[3] != "off", st)
        chk("reserve display: quarter spinner, header, pipeline, tank, stats, OK hint, hex ticker",
            re.search("[\u25D0\u25D1\u25D2\u25D3]", txt) and "nickflix \u25B8 reserve build" in txt and "PROVIDER" in txt and "NAS spool" in txt and "\u25B6 TV" in txt and ev("()=>{var g=document.querySelector('#nfres .n430g');return !!g&&getComputedStyle(g).display!=='none'&&/%$/.test(g.querySelector('.n430g-pct').textContent)}") and not ev("()=>Array.prototype.some.call(document.querySelectorAll('#nfres .tk'),function(t){return getComputedStyle(t).visibility!=='hidden'})")
            and "reserve" in txt and "1.1\u00D7 playback" in txt and "ETA 6:52" in txt and "Press OK to play now" in txt and re.search(r"([0-9a-f]{2} ){10}", txt), "")
        chk("4.22 loader is not drawn over the reserve display", ev("()=>{var e=document.getElementById('nfspin');return !e||e.className==='off'}"), "")
        f1 = ev("()=>NF423.res.f"); t1 = ev("()=>document.getElementById('nfres').innerText"); time.sleep(0.5); f2 = ev("()=>NF423.res.f"); t2 = ev("()=>document.getElementById('nfres').innerText")
        chk("reserve display animates (~8 fps, frames change)", 2 <= f2 - f1 <= 6 and t1 != t2, f2 - f1)
        setv(ahead_s=31.0, stored_mb=1210.0, ahead_mb=62.0, eta_s=63); time.sleep(1.8)
        pg.screenshot(path=SHOTS + "/t423_reserve.png")
        ev("()=>playerKey('enter')"); time.sleep(0.4)
        st = ev("()=>[webapis.avplay.getState(),NF423.res.on,document.getElementById('nfres').className,NF423.res.skipUntil>Date.now()]")
        chk("OK plays at once (reserve ends, no automatic reserve for 5 min)", st[0] == "PLAYING" and not st[1] and st[2] == "off" and st[3], st)
        # reserve ends by itself when the target is reached
        ev("()=>{NF423.res.skipUntil=0;n3Reserve('paced')}"); time.sleep(0.5); setv(ahead_s=50.0); time.sleep(2.5)
        chk("reserve ends by itself at the target and playback resumes", ev("()=>[webapis.avplay.getState(),NF423.res.on]") == ["PLAYING", False], ev("()=>[webapis.avplay.getState(),NF423.res.on]"))
        # 4. hold during an outage, then ONE reopen at the saved position
        ev("()=>closePlayer()"); time.sleep(0.5)
        setv(state="full", ahead_s=120.0, ratio=2.6)
        ev('()=>{startPlayback("Boardwalk Empire  \u2022  S1:E2 Pilot",["http://127.0.0.1:9943/series/u/p/1.mkv"],true,0)}'); time.sleep(3)
        setv(state="outage", ahead_s=1.5, ahead_mb=2.0, outage_s=12, ratio=None, eta_s=None)
        ev("()=>webapis.avplay.seekTo(600000)"); time.sleep(0.3)
        ev("()=>{AVLOG.length=0;var l=webapis.avplay._L();PB.goodT=0;l.onerror('PLAYER_ERROR_CONNECTION_FAILED')}"); time.sleep(3)
        L = [x[1] for x in ev("()=>AVLOG")]; h = ev("()=>[!!NF423.hold,NF423.res.on,NF423.res.mode,P.resume,NF423.hold&&NF423.hold.at]")
        txt = ev("()=>document.getElementById('nfres').innerText")
        chk("outage: player stopped, position kept, no reopen while the proxy has no cushion", h[0] and h[1] and h[2] == "hold" and not any(x.startswith("open") for x in L) and h[3] > 0 and "holding your spot" in txt, (h, L[:4]))
        holds0 = FP["holds"]; time.sleep(2); chk("hold keeps the proxy title open (GET /vod/hold polled)", FP["holds"] > holds0, FP["holds"] - holds0)
        pos = h[3]; setv(state="filling", ahead_s=45.0, ahead_mb=90.0, ratio=1.8, eta_s=0); time.sleep(4)
        L = [x[1] for x in ev("()=>AVLOG")]; opens = [x for x in L if x.startswith("open")]; seeks = [x for x in L if x.startswith("seek")]
        chk("provider back: exactly ONE reopen, resumed at the saved position (not 0:00)", len(opens) == 1 and seeks and int(seeks[-1].split()[1]) == pos and pos > 0, (opens, seeks, pos))
        # 5. missing title: message, no retries
        ev("()=>closePlayer()"); time.sleep(0.5)
        setv(state="missing", ahead_s=None, ahead_mb=0.0, file="/series/*/*/77.mkv"); FP["missing"] = ["/series/*/*/77.mkv"]
        ev('()=>{AVLOG.length=0;window.FAIL_PREP=1;startPlayback("The Proof Is Out There  \u2022  S1:E1 X",["http://127.0.0.1:9943/series/u/p/77.mkv"],true,0)}'); time.sleep(5)
        L = [x[1] for x in ev("()=>AVLOG")]; msg = ev("()=>document.getElementById('osd-status').textContent")
        chk("missing title: clear message at once, zero retries", len([x for x in L if x.startswith("open")]) == 1 and "isn't available" in msg and ev("()=>P.dead") is True, (L, msg))
        ev("()=>playerKey('enter')"); time.sleep(0.5); chk("OK on the missing message closes the player", ev("()=>P.open") is False, "")
        setv(state="full", ahead_s=120.0, file="/movie/*/*/1.mkv"); FP["missing"] = []
        # 6. older proxy (4.19.x): 4.22 behaviour kept
        FP["ver"] = "4.19.5"; ev("()=>n3Refresh()"); time.sleep(1)
        ev("()=>n3Refresh()"); time.sleep(0.5)
        ev('()=>{AVLOG.length=0;startPlayback("The Bikeriders 4K",["http://127.0.0.1:9943/movie/u/p/1.mkv"],true,0)}'); time.sleep(1.6)
        L = [x[1] for x in ev("()=>AVLOG")]
        chk("older proxy: 4.22 4K cushion kept (30 / 40 s)", ev("()=>NF423.cap") is False and "buf PLAYER_BUFFER_FOR_PLAY 30" in L and "buf PLAYER_BUFFER_FOR_RESUME 40" in L, [x for x in L if x.startswith("buf")])
        ev('()=>{PB.graceUntil=0;var l=webapis.avplay._L();l.onbufferingstart();l.onbufferingprogress(57)}'); time.sleep(2.2)
        t422 = ev("()=>document.getElementById('nfspin').innerText")
        chk("4.22 terminal loader still shown for normal rebuffering", "57%" in t422 and re.search("[\u2800-\u28ff]", t422), t422[:80])
        pg.screenshot(path=SHOTS + "/t423_loader422.png")
        ev('()=>{var l=webapis.avplay._L(); if(l) l.onbufferingcomplete()}'); ev("()=>closePlayer()"); time.sleep(0.5); FP["ver"] = "4.20.0"; ev("()=>n3Refresh()"); time.sleep(0.8)
        # 7. episode titles + descriptions
        ser = ev('''async()=>{var k=Object.keys(catById).filter(function(x){return x.indexOf("series:")===0})[0];await loadCat(catById[k]);var s=(cache[k]||[])[0]||null;window.__ser=s;return s&&{n:s.n,id:s.id,k:k}}''')
        chk("a series from the mock catalogue", ser is not None, ser and ser.get("n"))
        ev("()=>openDetails(window.__ser)"); time.sleep(2.5)
        eps = ev("()=>Array.prototype.map.call(document.querySelectorAll('#d-body .ep'),function(e){var t=e.querySelector('.et'),d=e.querySelector('.ep-desc');return [t?t.textContent:'',d?d.textContent:'']})")
        chk("episode rows show the episode title and a short description", eps and eps[0][0] == "Pilot 0" and "the crew" in eps[0][1].lower() and len(eps[0][1]) <= 172, eps[:2])
        ev("()=>{for(var i=0;i<4;i++)detailsKey('down')}"); time.sleep(0.6)
        pg.screenshot(path=SHOTS + "/t423_episodes.png")
        set_txt = ev("()=>{var d=document.createElement('div');var ln=LN(d,0);stApp(d,ln);var r=null;ln.lines.forEach(function(l){l.items.forEach(function(x){if(x._key==='tog:epdesc')r=x})});return [d.innerText.indexOf('Episode descriptions')>=0, !!r, ln.lines.length]}")
        chk("Settings > App has the 'Episode descriptions' toggle (default on)", set_txt[0] and set_txt[1] and ev("()=>n3EpDescOn()") is True, set_txt)
        ev("()=>{var d=document.createElement('div');var ln=LN(d,0);stApp(d,ln);ln.lines.forEach(function(l,i){l.items.forEach(function(x,j){if(x._key==='tog:epdesc'){ln.li=i;ln.ci=j}})});lnKey(ln,'enter')}"); time.sleep(0.3)
        off = ev("()=>[n3EpDescOn(), lsGet('nf_epdesc',null)]")
        ev("()=>renderDetails('')"); time.sleep(0.4)
        nd = ev("()=>document.querySelectorAll('#d-body .ep-desc').length")
        chk("toggle off: saved, descriptions hidden, titles kept", off[0] is False and nd == 0 and ev("()=>document.querySelectorAll('#d-body .ep .et').length") > 0, (off, nd))
        ev("()=>{lsSet('nf_epdesc',true);renderDetails('')}"); time.sleep(0.3)
        ev("()=>{AVLOG.length=0;playFlat(0,0)}"); time.sleep(1.5)
        oe = ev("()=>document.getElementById('osd-epg').textContent")
        chk("episode description shown in the player when an episode starts", "the crew" in oe.lower() and "Pilot 0" in ev("()=>document.getElementById('osd-title').textContent"), oe[:90])
        # 7b. time left while paused (t239u): stale scrub duration from another title, AVPlay 0 / stale position while paused, bogus duration
        ev("()=>closePlayer()"); time.sleep(0.6)
        ev('()=>{P.ep=null;P.series=null;P.flatIdx=-1;P.item={t:"movies",id:777,n:"Heat 4K",dur:"02:00:00"};startPlayback("Heat 4K",["http://127.0.0.1:9943/movie/u/p/1.mkv"],true,0)}'); time.sleep(3.5)
        sd = ev("()=>{scPress(1);var d=SC.dur;scRelease();return d}"); time.sleep(1.8)
        chk("scrub in a 2 h movie uses its duration while scrubbing, and it is not kept for the pause bar afterwards", sd == 7200000 and ev("()=>SC.dur") == 0, (sd, ev("()=>SC.dur")))
        ev("()=>closePlayer()"); time.sleep(0.6)
        ev("()=>{var a=webapis.avplay;a._gd=a._gd||a.getDuration;a._gct=a._gct||a.getCurrentTime;a.getDuration=function(){return 2700000};playFlat(0,0)}"); time.sleep(3.5)
        ev("()=>webapis.avplay.seekTo(600000)"); time.sleep(0.6); ev("()=>togglePause()"); time.sleep(1.4)
        ps = ev("()=>document.querySelector('#nf-scrub .sc-ps').textContent"); rem = ev("()=>document.querySelector('#nf-scrub .sc-rem').textContent")
        chk("paused 10:00 into a 45 min episode: 35:00 left (not the last movie's 1:50:00)", "Paused" in ps and "35:00" in rem, (ps, rem))
        ev("()=>{var a=webapis.avplay;a.getCurrentTime=function(){return a.getState()==='PAUSED'?0:a._gct()}}"); time.sleep(1.5)
        ps = ev("()=>document.querySelector('#nf-scrub .sc-ps').textContent")
        rem = ev("()=>document.querySelector('#nf-scrub .sc-rem').textContent")
        chk("AVPlay reports 0 while paused: time left stays right (position frozen at pause)", "35:00" in rem, (ps, rem))
        ev("()=>{scPress(1);scRelease()}"); time.sleep(5)
        ps = ev("()=>document.querySelector('#nf-scrub .sc-ps').textContent"); rem = ev("()=>document.querySelector('#nf-scrub .sc-rem').textContent"); el = ev("()=>document.querySelector('#nf-scrub .sc-el').textContent")
        chk("skip +10 s while paused: 34:50 left and it stays after the 3 s pin (AVPlay still says 0)", "34:50" in rem and re.match(r"10:1[01] / 45:00", el), (ps, el))
        ev("()=>{webapis.avplay.getDuration=function(){return 36000000}}"); time.sleep(1.5)
        ps = ev("()=>document.querySelector('#nf-scrub .sc-ps').textContent")
        rem = ev("()=>document.querySelector('#nf-scrub .sc-rem').textContent")
        chk("bogus player duration (10 h for a 45 min episode): catalogue runtime used", "34:50" in rem, (ps, rem))
        ev("()=>{webapis.avplay.getDuration=function(){return 0}}"); time.sleep(1.5)
        ps = ev("()=>document.querySelector('#nf-scrub .sc-ps').textContent")
        rem = ev("()=>document.querySelector('#nf-scrub .sc-rem').textContent")
        chk("player duration 0: still 34:50 left", "34:50" in rem, (ps, rem))
        ev("()=>togglePause()"); time.sleep(1.2)
        chk("play again continues from the paused spot", ev("()=>[webapis.avplay.getState(), webapis.avplay._gct()>=610000]") == ["PLAYING", True], ev("()=>webapis.avplay._gct()"))
        ev("()=>{var a=webapis.avplay;a.getDuration=a._gd;a.getCurrentTime=a._gct}")
        chk("duration helpers: h:m:s, seconds and ms", ev("()=>[n3ParseDur('00:45:00'),n3ParseDur(2700),n3ParseDur('2700'),n3ParseDur(2700000),n3ParseDur('')]") == [2700000, 2700000, 2700000, 2700000, 0], "")
        ev("()=>closePlayer()"); time.sleep(0.5); ev("()=>closeDetails()"); time.sleep(0.3)
        # 8. profile stats: fun + scrollable
        ev('''()=>{PD.stats={sec:41*3600+1200,titles:{a:1,b:1,c:1,d:1,e:1,f:1,g:1,h:1,i:1,j:1,k:1,l:1,m:1,n:1,o:1,p:1,q:1,r:1,s:1,t:1,u:1,v:1,w:1,x:1,y:1,z:1,aa:1},
           gen:{"Drama":52000,"Crime":31000,"Comedy":20000,"Sci-Fi":12000,"Documentary":9000,"Animation":4000},ch:{"1":9000,"2":3000},chn:{"1":"TSN 1","2":"CBC Vancouver"},
           types:{series:27*3600,movies:8*3600,live:6*3600+1200}};openProfilePage()}'''); time.sleep(1.2)
        pp = ev("()=>[document.querySelector('.pp-persona .pp-pt').textContent,document.querySelectorAll('.pp-badge').length,document.querySelectorAll('.pp-badge.on').length,document.querySelectorAll('.pp-fact').length,PS.ln.lines.length]")
        chk("profile: personality, 9 badges (some unlocked), fun facts", pp[0] == "Binge Captain" and pp[1] == 9 and 3 <= pp[2] < 9 and pp[3] >= 3, pp)
        pg.screenshot(path=SHOTS + "/t423_profile.png")
        ys = []
        for i in range(8):
            ev("()=>PS.key('down')"); time.sleep(0.45); ys.append(ev("()=>{var m=(document.getElementById('profile-inner').style.transform||'').match(/-?[0-9.]+/);return m?+m[0]:0}"))
        pg.screenshot(path=SHOTS + "/t423_profile2.png")
        chk("profile stats scroll with the remote (down moves through every section, smooth transform)", min(ys) < -300 and ev("()=>PS.ln.li") == ev("()=>PS.ln.lines.length-1"), ys)
        ev("()=>PS.key('back')"); time.sleep(0.3)
        chk("no page errors", not errs, errs[:3])
        b.close()
finally:
    mock.terminate(); pxs.shutdown()
print("PASS" if ok else "FAIL"); sys.exit(0 if ok else 1)
