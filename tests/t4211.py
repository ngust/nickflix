"""4.21.1: VOD error with a broken AVPlay (reports position 0) must resume at the last good position, never 0; gives up with a clear message.
Run from anywhere: python3 t4211.py <app dir (built, with a test config.js)>"""
import sys, time, threading, http.server, socketserver, functools, os, re
from playwright.sync_api import sync_playwright
APP = sys.argv[1]
FAKE = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'tpb.py'), encoding='utf-8').read().split("FAKE = r'''")[1].split("'''")[0]
class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
h = functools.partial(Q, directory=APP); socketserver.TCPServer.allow_reuse_address = True
srv = socketserver.TCPServer(("127.0.0.1", 8097), h); threading.Thread(target=srv.serve_forever, daemon=True).start()
ok = True
def chk(name, cond, info=""):
    global ok; ok = ok and bool(cond); print(("PASS " if cond else "FAIL ") + name, info)
with sync_playwright() as p:
    b = p.chromium.launch(executable_path=os.environ.get('CHROME', '/usr/bin/google-chrome')); pg = b.new_page(viewport={'width': 1920, 'height': 1080})
    errs = []; pg.on('pageerror', lambda e: errs.append(str(e))); pg.add_init_script(FAKE)
    pg.goto('http://127.0.0.1:8097/index.html'); ev = pg.evaluate
    ev('''()=>{localStorage.clear();localStorage.setItem("nf_intro","0");localStorage.setItem("nf_profiles",JSON.stringify({list:[{id:"p1",name:"T",av:0}],last:"p1",seq:1}));}''')
    pg.reload(); time.sleep(5)
    ev('()=>{AVLOG.length=0;startPlayback("Ep",["http://127.0.0.1:8097/series/u/p/1.mkv"],true,0)}'); time.sleep(4)
    ev('()=>webapis.avplay.seekTo(600000)'); time.sleep(6)
    good = ev('()=>PB.goodT'); chk("goodT tracks position", good >= 600000, good)
    # broken AVPlay: position reads 0 and the next 2 opens fail like InvalidAccessError
    ev('()=>{AVLOG.length=0;webapis.avplay.getCurrentTime=function(){return 0};FAIL_PREP=2;webapis.avplay._L().onerror("InvalidAccessError")}')
    t0 = time.time()
    while time.time() - t0 < 40:
        L = [x[1] for x in ev('()=>AVLOG')]
        if any(x.startswith('seek') for x in L): break
        time.sleep(1)
    L = [x[1] for x in ev('()=>AVLOG')]; print("log:", L)
    seeks = [int(x.split()[1]) for x in L if x.startswith('seek')]
    chk("reconnected and resumed near the last good position (not 0)", seeks and all(abs(s - good) < 6000 for s in seeks), seeks)
    chk("each retry closed AVPlay before reopening", L.count('close') >= 2, L.count('close'))
    # hopeless: every open fails -> clear message, not a loop
    ev('()=>{AVLOG.length=0;FAIL_PREP=1000;webapis.avplay._L().onerror("InvalidAccessError")}')
    t0 = time.time()
    while time.time() - t0 < 120 and not ev('()=>!!P.dead'): time.sleep(1)
    dead = ev('()=>!!P.dead'); msg = ev('()=>document.body.innerText').replace("\n", " ")
    chk("gives up after a few tries", dead, "%.0fs" % (time.time() - t0))
    chk("message offers resume at position", "resume at" in msg.lower() or "Playback stopped" in msg, re.findall(r"Playback stopped[^|]{0,80}|OK  resume at [0-9:]+", msg)[:2])
    print("page errors:", errs); b.close()
print("PASS" if ok else "FAIL"); sys.exit(0 if ok else 1)
