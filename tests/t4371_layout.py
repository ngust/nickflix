#!/usr/bin/env python3
"""NickFlix 4.37.1: the Tizen 2.4 build must lay out the top nav like the main build on an engine that
ignores unprefixed flexbox (Tizen 2.4 WebKit r152340 only supports the 2012 -webkit- flexbox syntax),
and must auto-select the "Jake" profile with Kids content on.

Needs the local mock (tools/mock.py) on 127.0.0.1:8099 and Playwright + Chrome.
"""
import http.server, json, os, re, shutil, socket, socketserver, subprocess, sys, tempfile, threading, urllib.parse

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CHROME = os.environ.get("CHROME", "/usr/bin/google-chrome")
fails = []
def chk(name, ok, detail=""):
    print(("PASS " if ok else "FAIL ") + name + (("  [" + str(detail) + "]") if detail != "" else ""))
    if not ok: fails.append(name)

def free_port():
    s = socket.socket(); s.bind(("127.0.0.1", 0)); p = s.getsockname()[1]; s.close(); return p

FLEXPROPS = ("flex", "flex-direction", "flex-wrap", "flex-grow", "flex-shrink", "flex-basis", "align-items",
             "align-self", "align-content", "justify-content", "order", "inset")
def sim_css(s):
    """Drop what Tizen 2.4 WebKit ignores: unprefixed flexbox and the inset shorthand."""
    def fix(m):
        prop = m.group(1).strip().lower()
        if prop == "display" and m.group(2).strip() in ("flex", "inline-flex"): return ""
        if prop in FLEXPROPS: return ""
        return m.group(0)
    return re.sub(r"([-\w]+)\s*:\s*([^;{}]*)(;|(?=}))", fix, s)

def serve(root, port, sim):
    class H(http.server.SimpleHTTPRequestHandler):
        def __init__(self, *a, **k): super().__init__(*a, directory=root, **k)
        def log_message(self, *a): pass
        def do_GET(self):
            p = urllib.parse.urlsplit(self.path).path
            fp = os.path.join(root, p.lstrip("/"))
            if sim and p.endswith(".css") and os.path.exists(fp):
                b = sim_css(open(fp, encoding="utf-8").read()).encode()
                self.send_response(200); self.send_header("Content-Type", "text/css")
                self.send_header("Content-Length", str(len(b))); self.end_headers(); self.wfile.write(b); return
            return super().do_GET()
    socketserver.ThreadingTCPServer.allow_reuse_address = True
    srv = socketserver.ThreadingTCPServer(("127.0.0.1", port), H)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv

tmp = tempfile.mkdtemp(prefix="nf4371_")
main_app = os.path.join(tmp, "main"); t24_app = os.path.join(tmp, "t24")
subprocess.run([sys.executable, os.path.join(REPO, "tools", "build.py"), "--config", os.path.join(REPO, "tests", "config.test.js"), "--out", os.path.join(tmp, "dist")], check=True, stdout=subprocess.DEVNULL)
shutil.copytree(os.path.join(tmp, "dist", "app"), main_app)
r = subprocess.run(["node", os.path.join(REPO, "tools", "build_tizen24.js"), "--out", t24_app], capture_output=True, text=True)
chk("tizen24 build succeeds (ES5)", r.returncode == 0, r.stdout.strip()[-120:])
shutil.copy(os.path.join(REPO, "tests", "config.test.js"), os.path.join(t24_app, "js", "config.js"))
if not os.path.exists(os.path.join(main_app, "js", "config.js")):
    shutil.copy(os.path.join(REPO, "tests", "config.test.js"), os.path.join(main_app, "js", "config.js"))

css_all = ""
for f in sorted(os.listdir(os.path.join(t24_app, "css"))):
    if f.endswith(".css"): css_all += open(os.path.join(t24_app, "css", f), encoding="utf-8").read()
nav = re.search(r"(?:^|\n)#nav\{([^}]*)\}", open(os.path.join(t24_app, "css", "style.css"), encoding="utf-8").read())
chk("tizen24 #nav has display:-webkit-flex", bool(nav) and "display:-webkit-flex" in nav.group(1))
plain = len(re.findall(r"display:\s*(?:inline-)?flex", css_all))
pref = len(re.findall(r"display:\s*-webkit-(?:inline-)?flex", css_all))
missing = sum(1 for m in re.finditer(r"display:\s*(?:inline-)?flex\s*[;}]", css_all) if not re.search(r"display:\s*-webkit-(?:inline-)?flex\s*;\s*$", css_all[max(0, m.start()-40):m.start()]))
chk("every display:flex in tizen24 CSS is preceded by display:-webkit-flex", plain > 0 and missing == 0, "%d without prefix" % missing)
chk("tizen24 keeps the profile chip right-aligned (#tabs>.ptab margin-left:auto)", "#tabs>.ptab{margin-left:auto}" in css_all)
chk("no inset shorthand left in tizen24 CSS", not re.search(r"[;{\s]inset\s*:", css_all))
chk("nf430_live.css comment not cut by CSS rewrite", "Zero }" not in css_all)

pm, pt = free_port(), free_port()
serve(main_app, pm, False); serve(t24_app, pt, True)

from playwright.sync_api import sync_playwright
TABS = """()=>{var t=document.querySelectorAll('#nav .tab, #tabs .tab');var o=[];for(var i=0;i<t.length;i++){var r=t[i].getBoundingClientRect();o.push([Math.round(r.left),Math.round(r.top),Math.round(r.width),Math.round(r.height)])}return o}"""
def boot(b, port, seed=None):
    pg = b.new_page(viewport={"width": 1920, "height": 1080})
    errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.goto("http://127.0.0.1:%d/index.html" % port)
    pg.evaluate("s=>{localStorage.clear();localStorage.setItem('nf_intro','0');localStorage.setItem('nf_mini','0');if(s)localStorage.setItem('nf_profiles',s)}", seed)
    pg.reload(); pg.wait_for_timeout(8000)
    return pg, errs

with sync_playwright() as p:
    b = p.chromium.launch(executable_path=CHROME, args=["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1"])
    pgm, em = boot(b, pm)
    pgm.evaluate("()=>{try{if(OV.stack.indexOf(WH)>=0)chooseProfile(profiles.last)}catch(e){}}"); pgm.wait_for_timeout(1500)
    mt = pgm.evaluate(TABS)
    pgt, et = boot(b, pt)
    tt = pgt.evaluate(TABS)
    st = pgt.evaluate("()=>({prof:PF&&PF.name,kids:kidsOn(),who:OV.stack.indexOf(WH)>=0,lp:document.documentElement.className.indexOf('nf-lowpower')>=0})")
    chk("main build nav has tabs", len(mt) >= 6, len(mt))
    chk("tizen24 (old-engine sim) nav has the same tab count", len(tt) == len(mt), "%d vs %d" % (len(tt), len(mt)))
    tops = sorted(set(t[1] for t in tt))
    chk("tizen24 tabs are on one row", len(tops) == 1, tops)
    chk("tizen24 tabs are not stretched full width", all(t[2] < 400 for t in tt), [t[2] for t in tt])
    same = len(tt) == len(mt) and all(abs(a[0]-c[0]) <= 2 and abs(a[1]-c[1]) <= 2 and abs(a[2]-c[2]) <= 2 and abs(a[3]-c[3]) <= 2 for a, c in zip(mt[:-1], tt[:-1])) and abs(mt[-1][1]-tt[-1][1]) <= 2 and abs((mt[-1][0]+mt[-1][2])-(tt[-1][0]+tt[-1][2])) <= 2   # profile chip is right-aligned; its label differs (Nick / Jake)
    chk("tizen24 tab positions match the main build", same, json.dumps({"main": mt, "t24": tt}) if not same else "")
    pgt.evaluate("()=>{try{selectTab('live', false)}catch(e){}}"); pgt.wait_for_timeout(2500)
    lt = pgt.evaluate(TABS)
    chk("tizen24 tabs stay on one row on Live TV", len(set(t[1] for t in lt)) == 1, sorted(set(t[1] for t in lt)))
    chk("tizen24 fresh install: active profile is Jake", st["prof"] == "Jake", st)
    chk("tizen24 fresh install: Kids content ON", st["kids"] is True, st)
    chk("tizen24 fresh install: Who's watching not left open", st["who"] is False, st)
    chk("tizen24 low-power mode on", st["lp"] is True, st)
    chk("no page errors (main / tizen24)", not em and not et, (em + et)[:3])
    pgt.close()

    seed = json.dumps({"list": [{"id": "p1", "name": "Nick", "av": 0}, {"id": "p2", "name": "Celia", "av": 3}], "last": "p1", "seq": 2})
    pgs, es = boot(b, pt, seed)
    st2 = pgs.evaluate("()=>({prof:PF&&PF.name,kids:kidsOn(),who:OV.stack.indexOf(WH)>=0,last:profiles.last})")
    chk("tizen24 with restored Nick/Celia: Jake is auto-selected", st2["prof"] == "Jake", st2)
    chk("tizen24 with restored Nick/Celia: Kids content ON", st2["kids"] is True, st2)
    pgs.close()
    stm = pgm.evaluate("()=>({list:profiles.list.map(p=>p.name)})")
    chk("main build unaffected: no Jake profile added", "Jake" not in stm["list"], stm)
    pgm.close()
    b.close()

shutil.rmtree(tmp, ignore_errors=True)
print("FAIL" if fails else "PASS", "%d failure(s)" % len(fails) if fails else "")
sys.exit(1 if fails else 0)
