"""4.35.1: the live pause screen owns the remote keys while all other live-player handlers are loaded. Local mock only."""
import signal
import json, os, subprocess, sys, time, threading, http.server, socketserver
from playwright.sync_api import sync_playwright
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); OUT = "/tmp/nf_t4351"; SHOTS = os.environ.get("NF_SHOTS", "/tmp")
os.makedirs(OUT, exist_ok=True)
cfg = open(os.path.join(ROOT, "tests", "config.test.js")).read().replace("extraOrigins: []", 'extraOrigins: [], proxyUrls: ["http://127.0.0.1:9944"]')
open(OUT + "/config.js", "w").write(cfg)
subprocess.check_call([sys.executable, ROOT + "/tools/build.py", "--config", OUT + "/config.js", "--out", OUT + "/dist"], stdout=subprocess.DEVNULL)
signal.signal(signal.SIGTERM, lambda *a: sys.exit(1))
mock = subprocess.Popen([sys.executable, ROOT + "/tools/mock.py"], env=dict(os.environ, NF_APP=OUT + "/dist/app"), stdout=subprocess.DEVNULL, stderr=subprocess.STDOUT); time.sleep(1.5)
CMDS = []
TS = {"on": True, "paused": False, "disk": True, "ahead_s": 0.0, "ahead_mb": 0.0, "stored_s": 6.0, "cap_min": 30, "cap_mb": 3072}
class PXH(http.server.BaseHTTPRequestHandler):
    def log_message(s, *a): pass
    def out(s, code, obj):
        b = json.dumps(obj).encode(); s.send_response(code); s.send_header("Content-Type", "application/json"); s.send_header("Access-Control-Allow-Origin", "*")
        s.send_header("Content-Length", str(len(b))); s.end_headers(); s.wfile.write(b)
    def do_OPTIONS(s): s.out(204, {})
    def do_GET(s):
        if s.path == "/health":
            b = b"ok"; s.send_response(200); s.send_header("Access-Control-Allow-Origin", "*")
            s.send_header("Content-Length", str(len(b))); s.end_headers(); s.wfile.write(b); return
        if s.path == "/chk/dead": return s.out(200, {"ok": True, "v": 1, "ts": 1, "dead": []})
        if s.path == "/status":
            return s.out(200, {"version": "4.26.0", "live": {"stream": "/live/*/*/5.ts", "mode": "ts", "clients": 1, "cushion_s": 5.8, "ring_s": 5.8, "kbps": 2500, "drops": 0, "reconnects": 0, "send_mbps": 3.2, "ts": TS}})
        if s.path.startswith("/live/ts"):
            from urllib.parse import urlsplit, parse_qs
            q = parse_qs(urlsplit(s.path).query); c = (q.get("cmd") or ["status"])[0]; CMDS.append(c)
            if c == "pause": TS["paused"] = True; TS["ahead_s"] = 12.0; TS["ahead_mb"] = 3.4
            if c == "resume": TS["paused"] = False
            if c == "live": TS["paused"] = False; TS["ahead_s"] = 4.0
            if TS["paused"]: TS["ahead_s"] = min(40.0, TS["ahead_s"] + 1.0); TS["ahead_mb"] += 0.3
            o = dict(TS); o["ok"] = True; o["cmd"] = c; return s.out(200, o)
        s.out(404, {})
socketserver.ThreadingTCPServer.allow_reuse_address = True
pxs = socketserver.ThreadingTCPServer(("127.0.0.1", 9944), PXH); threading.Thread(target=pxs.serve_forever, daemon=True).start()
FAKE = open(os.path.join(ROOT, "tests", "tpb.py"), encoding="utf-8").read().split("FAKE = r'''")[1].split("'''")[0]
ok = True
def chk(name, cond, info=""):
    global ok; ok = ok and bool(cond); print(("PASS " if cond else "FAIL ") + name, str(info)[:300], flush=True)
try:
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=os.environ.get("CHROME", "/usr/bin/google-chrome"),
                                               args=["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1"]); pg = b.new_page(viewport={"width": 1920, "height": 1080})
        errs = []; pg.on("pageerror", lambda e: errs.append(str(e))); pg.add_init_script(FAKE)
        pg.goto("http://127.0.0.1:8099/index.html"); ev = pg.evaluate
        ev('''()=>{localStorage.clear();localStorage.setItem("nf_intro","0");localStorage.setItem("nf_mini","0");localStorage.setItem("nf_profiles",JSON.stringify({list:[{id:"p1",name:"Nick",av:0}],last:"p1",seq:1}));localStorage.setItem("nf_proxy",JSON.stringify({on:true,url:"http://127.0.0.1:9944"}));}''')
        pg.reload(); time.sleep(6)
        ev("()=>{try{if(OV.stack.indexOf(WH)>=0)chooseProfile('p1')}catch(e){}}"); time.sleep(1.5)
        chk("all live-player remote handlers are loaded", ev("""()=>['nf424k','subkeys','scrub','livetv417','livetv418','nf4242','nf430_info','nf434_live'].every(n=>[...document.scripts].some(s=>s.src.endsWith('/js/'+n+'.js')))"""))
        def wait_for(fn, seconds=12):
            end = time.time() + seconds
            while time.time() < end:
                if fn(): return True
                time.sleep(0.2)
            return bool(fn())
        def settle():
            wait_for(lambda: ev("()=>!P.open || webapis.avplay.getState()==='PLAYING' || webapis.avplay.getState()==='PAUSED'"), 8)
        def open_live():
            ev("""()=>{lvPanelClose();P.item={t:"live",id:5,n:"TSN 1 FHD"};P.ep=null;P.list=[{t:"live",id:5,n:"TSN 1 FHD"},{t:"live",id:6,n:"TSN 2 FHD"}];P.idx=0;startPlayback("TSN 1 FHD",["http://127.0.0.1:9944/live/u/p/5.ts"],false,0);}""")
            time.sleep(0.7)
            settle()
            ev("()=>{P.started=true; var l=webapis.avplay._L(); if(l) l.onbufferingcomplete();}"); time.sleep(0.8)
        # Tizen remote events carry keyCode and may have no key name.
        def key(c, name=None):
            r = ev("""a=>{var e=new KeyboardEvent('keydown',{bubbles:true,cancelable:true});
              if(a.c!==null){Object.defineProperty(e,'keyCode',{get:function(){return a.c}});Object.defineProperty(e,'which',{get:function(){return a.c}});}
              else {Object.defineProperty(e,'keyCode',{get:function(){return 0}});Object.defineProperty(e,'which',{get:function(){return 0}});}
              Object.defineProperty(e,'key',{get:function(){return a.name===null?undefined:a.name}});
              document.body.dispatchEvent(e);return {key:e.key===undefined?null:e.key,prevented:e.defaultPrevented};}""", {"c": c, "name": name})
            time.sleep(0.12)
            return r
        def state():
            return ev("""()=>{var bs=[...document.querySelectorAll('#nf434-lp .lp-btn')];
              return {open:!!P.open,id:P.item&&P.item.id,paused:!!NF434.paused,focus:NF434.focus,build:!!NF434.build,
              visible:!!NF434.el&&NF434.el.className!=='off',panel:lvPanelIsOpen(),
              foc:bs.map((b,i)=>b.classList.contains('foc')?i:-1).filter(i=>i>=0),
              white:bs.map((b,i)=>getComputedStyle(b).backgroundColor==='rgb(255, 255, 255)'?i:-1).filter(i=>i>=0),
              av:webapis.avplay.getState(),url:String(P.curURL||'').replace(/^.*nfts=/,'nfts=').replace(/^http.*/,'direct')};}""")
        def focused(i):
            t=state(); return t["paused"] and t["visible"] and t["focus"]==i and t["foc"]==[i] and t["white"]==[i] and not t["panel"]
        open_live()
        ev("""()=>{window.T435={leaks:[],zap:[],epg:0,panel:0};
          document.addEventListener('keydown',function(e){T435.leaks.push(e.keyCode||e.key)},false);
          var z=zap; zap=function(){T435.zap.push(arguments[0]);return z.apply(this,arguments);};
          var o=osdEpg; osdEpg=function(){T435.epg++;return o.apply(this,arguments);};
          var p=lvPanelOpen; lvPanelOpen=function(){T435.panel++;return p.apply(this,arguments);};
        }""")
        key(13); time.sleep(1.1)
        chk("OK on live pauses and shows the pause screen", focused(0), state())

        ev("()=>{T435.leaks=[];T435.zap=[];T435.epg=0;T435.panel=0}")
        rr=key(39); ra=state()
        chk("Right (39, no key name) moves focus to Build buffer and repaints", focused(1) and rr["key"] is None and rr["prevented"], ra)
        key(13); time.sleep(0.4)
        t=state()
        chk("OK (13, no key name) starts Build buffer", t["paused"] and t["build"] and "Building" in ev("()=>NF434.el.innerText"), t)
        time.sleep(1.1)
        chk("buffer polling keeps the selected button highlighted", focused(1), state())
        pg.screenshot(path=SHOTS + "/t4351_live_pause_keys.png")
        side=ev("()=>T435")
        chk("other live handlers do not act while paused", side["leaks"]==[] and side["zap"]==[] and side["epg"]==0 and side["panel"]==0 and state()["panel"]==False, side)

        def reset_pause(fresh=False):
            settle()
            ev("()=>lvPanelClose()")
            if fresh or not ev("()=>P.open && (NF434.paused || webapis.avplay.getState()==='PLAYING')"):
                open_live()
            if not ev("()=>NF434.paused"):
                ev("()=>{P.started=true}")
                key(13); wait_for(lambda: ev("()=>NF434.paused"), 2); time.sleep(0.5)
            ev("()=>{NF434.focus=0;NF434.build=false;nf434Draw()}")
            TS["ahead_s"]=12.0

        reset_pause()
        key(37)
        chk("Left wraps from Resume to Jump to live without opening the channel list", focused(2), state())
        key(39)
        chk("Right wraps from Jump to live back to Resume", focused(0), state())

        reset_pause()
        ev("()=>{T435.leaks=[];T435.zap=[];T435.epg=0;T435.panel=0}")
        results=[key(c)["prevented"] for c in [38,40,19]]
        t=state()
        chk("Up, Down and Pause are consumed without changing channel", t["paused"] and t["id"]==5 and all(results) and ev("()=>T435.leaks.length===0 && T435.zap.length===0"), t)
        key(None,"ArrowRight")
        chk("named ArrowRight event also moves focus", focused(1), state())
        key(None,"ArrowLeft")
        chk("named ArrowLeft event also moves focus", focused(0), state())

        # An already open channel list must not steal the paused screen's keys either.
        ev("()=>lvPanelOpen()")
        key(39); a=ev("()=>NF434.focus"); key(13)
        chk("pause screen wins over an open channel list", a==1 and ev("()=>NF434.paused && NF434.build"), state())
        ev("()=>lvPanelClose()")

        reset_pause()
        CMDS.clear()
        key(37); key(13)
        wait_for(lambda: ev("()=>String(P.curURL||'').indexOf('nfts=live')>=0 && webapis.avplay.getState()==='PLAYING'"), 12)
        t=state()
        chk("OK on Jump to live returns to the live edge", not t["paused"] and not t["visible"] and "live" in CMDS and "resume" not in CMDS and t["url"]=="nfts=live", (t,CMDS[-5:]))

        for c,label in [(13,"OK on Resume"),(10009,"Back"),(415,"Play"),(10252,"PlayPause"),(413,"Stop")]:
            reset_pause()
            if c!=13 and ev("()=>NF434.paused"):
                key(39)   # Back / Play must resume even when another button is focused
            before=state()
            CMDS.clear()
            key(c); wait_for(lambda: "resume" in CMDS, 3); time.sleep(0.3)
            t=state()
            if not (before["paused"] and before["av"]=="PAUSED"):
                chk(label+" starts from a paused state", False, before)
            chk(label+" resumes from the buffer and leaves the player open", not t["paused"] and not t["visible"] and t["open"] and CMDS.count("resume")==1 and "pause" not in CMDS and t["av"]=="PLAYING", (t,CMDS[-5:]))

        reset_pause()
        ev("()=>{T435.leaks=[]}")
        key(415); time.sleep(0.5)
        ev("()=>{T435.leaks=[];T435.epg=0;T435.panel=0}")
        key(39)
        chk("after closing, Right shows the live info again", not ev("()=>NF434.paused") and ev("()=>T435.epg")>=1 and ev("()=>T435.panel")==0, ev("()=>T435"))
        key(37)
        chk("after closing, Left opens the channel list", ev("()=>lvPanelIsOpen()"), state())
        key(10009)
        chk("after closing, Back closes the channel list", not ev("()=>lvPanelIsOpen()") and ev("()=>P.open"), state())
        key(13); time.sleep(0.5)
        chk("after closing, OK pauses live TV again", focused(0), state())
        chk("no page errors", not errs, errs[:3])
        b.close()
finally:
    mock.terminate()
    try: mock.wait(timeout=3)
    except subprocess.TimeoutExpired: mock.kill(); mock.wait()
    pxs.shutdown(); pxs.server_close()
print("PASS" if ok else "FAIL"); sys.exit(0 if ok else 1)
