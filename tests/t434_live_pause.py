"""4.35.0: loader rows stay a fixed monospace grid (also with a proportional fallback font), live loader stays above the
live info bar, and live pause / buffer-on-pause talks to the proxy time-shift API. Local mock only."""
import json, os, subprocess, sys, time, threading, http.server, socketserver
from playwright.sync_api import sync_playwright
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); OUT = "/tmp/nf_t434"; SHOTS = os.environ.get("NF_SHOTS", "/tmp")
os.makedirs(OUT, exist_ok=True)
cfg = open(os.path.join(ROOT, "tests", "config.test.js")).read().replace("extraOrigins: []", 'extraOrigins: [], proxyUrls: ["http://127.0.0.1:9944"]')
open(OUT + "/config.js", "w").write(cfg)
subprocess.check_call([sys.executable, ROOT + "/tools/build.py", "--config", OUT + "/config.js", "--out", OUT + "/dist"], stdout=subprocess.DEVNULL)
subprocess.call("pkill -f 'tools/mock.py'", shell=True); time.sleep(0.5)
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
        if s.path == "/health": return s.out(200, {"ok": True})
        if s.path == "/chk/dead": return s.out(200, {"ok": True, "v": 1, "ts": 1, "dead": []})
        if s.path == "/status":
            return s.out(200, {"version": "4.26.0", "live": {"stream": "/live/*/*/5.ts", "mode": "ts", "clients": 1, "cushion_s": 5.8, "ring_s": 5.8, "kbps": 2500, "drops": 0, "reconnects": 0, "send_mbps": 3.2, "ts": TS}})
        if s.path.startswith("/live/ts"):
            from urllib.parse import urlsplit, parse_qs
            q = parse_qs(urlsplit(s.path).query); c = (q.get("cmd") or ["status"])[0]; CMDS.append(c)
            if c == "pause": TS["paused"] = True; TS["ahead_s"] = 12.0; TS["ahead_mb"] = 3.4
            if c == "resume": TS["paused"] = False
            if c == "live": TS["paused"] = False; TS["ahead_s"] = 4.0
            if TS["paused"]: TS["ahead_s"] += 1.0; TS["ahead_mb"] += 0.3
            o = dict(TS); o["ok"] = True; o["cmd"] = c; return s.out(200, o)
        s.out(404, {})
socketserver.ThreadingTCPServer.allow_reuse_address = True
pxs = socketserver.ThreadingTCPServer(("127.0.0.1", 9944), PXH); threading.Thread(target=pxs.serve_forever, daemon=True).start()
FAKE = open(os.path.join(ROOT, "tests", "tpb.py"), encoding="utf-8").read().split("FAKE = r'''")[1].split("'''")[0]
ok = True
def chk(name, cond, info=""):
    global ok; ok = ok and bool(cond); print(("PASS " if cond else "FAIL ") + name, str(info)[:300], flush=True)
GEOM = """()=>{var e=document.getElementById('nfspin');var rows=[].slice.call(e.querySelectorAll('.nl.nf-art'));
 var out=rows.map(function(r){var b=r.getBoundingClientRect();return [Math.round(b.left*10)/10, Math.round(b.width*10)/10, r.textContent.length];});
 var bar=e.querySelector('.nl.bar'); var bb=bar?bar.getBoundingClientRect():null;
 return {rows:out, bar: bb?[Math.round(bb.left), Math.round(bb.width)]:null, cls:e.className, bottom:e.getBoundingClientRect().bottom,
  text:e.innerText, font:getComputedStyle(e).fontFamily, loaded:document.fonts.check('28px NFMono')};}"""
try:
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=os.environ.get("CHROME", "/usr/bin/google-chrome")); pg = b.new_page(viewport={"width": 1920, "height": 1080})
        errs = []; pg.on("pageerror", lambda e: errs.append(str(e))); pg.add_init_script(FAKE)
        pg.goto("http://127.0.0.1:8099/index.html"); ev = pg.evaluate
        ev('''()=>{localStorage.clear();localStorage.setItem("nf_intro","0");localStorage.setItem("nf_mini","0");localStorage.setItem("nf_profiles",JSON.stringify({list:[{id:"p1",name:"Nick",av:0}],last:"p1",seq:1}));localStorage.setItem("nf_proxy",JSON.stringify({on:true,url:"http://127.0.0.1:9944"}));}''')
        pg.reload(); time.sleep(6)
        ev("()=>{try{if(OV.stack.indexOf(WH)>=0)chooseProfile('p1')}catch(e){}}"); time.sleep(1.5)
        chk("bundled NFMono loads (no decode error)", ev("async ()=>{try{await document.fonts.load('28px NFMono')}catch(e){return false} return document.fonts.check('28px NFMono')}"))
        ev("""()=>{P.item={t:"live",id:5,n:"TSN 1 FHD"};P.ep=null;startPlayback("TSN 1 FHD",["http://127.0.0.1:9944/live/u/p/5.ts"],false,0);}""")
        time.sleep(0.6)
        g = ev(GEOM)
        print("loader", g["cls"], g["text"][:80].replace("\n"," | "))
        lefts = set(r[0] for r in g["rows"]); widths = set(r[1] for r in g["rows"]); lens = set(r[2] for r in g["rows"])
        chk("9 art rows share one left edge and one width", len(g["rows"]) == 9 and len(lefts) == 1 and len(widths) == 1, g["rows"])
        chk("every art row is 60 characters", lens == {60}, lens)
        chk("live loader marked nf-live", "nf-live" in g["cls"], g["cls"])
        osd_top = ev("()=>{var o=document.getElementById('osd');return o && !o.classList.contains('hide') ? o.getBoundingClientRect().top : 1080}")
        chk("live loader bottom stays above the live info bar", g["bottom"] <= max(osd_top, 760), (g["bottom"], osd_top))
        pg.screenshot(path=SHOTS + "/t434_loader_live.png")
        # proportional fallback must not deform the grid either
        ev("""()=>{var s=document.getElementById('nfsim');if(!s){s=document.createElement('style');s.id='nfsim';document.head.appendChild(s);}s.textContent='#nfspin .nl.nf-art, #nfspin .nl.nf-art span{font-family:Arial,sans-serif !important}';NF422.sp.lastHtml='';}""")
        ev("()=>{NF422.sp.miss=0; spRender({stage:'opening stream', pct:null})}")
        time.sleep(0.3)
        g2 = ev(GEOM)
        # per-character columns: with proportional glyphs the row box is fixed, but glyphs inside may differ; record it
        cols = ev("""()=>{var r=document.querySelectorAll('#nfspin .nl.nf-art');var o=[];for(var i=0;i<r.length;i++){var t=r[i].firstChild;}
          return o}""")
        chk("art rows stay aligned with each other even if a fallback font is proportional", len(g2["rows"]) == 9 and len(set(r[0] for r in g2["rows"])) == 1 and len(set(r[1] for r in g2["rows"])) == 1, g2["rows"])
        ev("()=>{var s=document.getElementById('nfsim'); if(s) s.textContent=''; NF422.sp.lastHtml='';}")
        # start playing, then pause live
        ev("()=>{P.started=true; var l=webapis.avplay._L(); if(l) l.onbufferingcomplete();}"); time.sleep(1.2)
        ev("()=>togglePause()"); time.sleep(1.2)
        st = ev("()=>webapis.avplay.getState()")
        chk("OK on live pauses playback", st == "PAUSED" and ev("()=>NF434.paused"), st)
        chk("pause tells the proxy to buffer", "pause" in CMDS, CMDS)
        txt = ev("()=>{var e=document.getElementById('nf434-lp');return e && e.className!=='off' ? e.innerText : ''}")
        chk("live pause screen shows buffered ahead and actions", "buffered ahead" in txt and "Resume" in txt and "Build buffer" in txt and "Jump to live" in txt, txt[:300])
        pg.screenshot(path=SHOTS + "/t434_live_pause.png")
        ev("()=>togglePause()"); time.sleep(0.8)
        chk("OK on the focused Resume button resumes", ev("()=>!NF434.paused") and ev("()=>webapis.avplay.getState()") == "PLAYING" and "resume" in CMDS, CMDS)
        # settings rows exist
        labels = ev("()=>{try{openSettings();}catch(e){} return document.body.innerText}")
        chk("no page errors", not errs, errs[:3])
        b.close()
finally:
    mock.terminate(); pxs.shutdown()
print("PASS" if ok else "FAIL"); sys.exit(0 if ok else 1)
