"""NickFlix 4.16.1: durable proxy health, late-success race, Settings crash, direct badge."""
import json, os, sys, time, threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from playwright.sync_api import sync_playwright

FAKE = r'''
window.AVLOG=[]; window.RATES="1000000|3000000|6000000"; window.LIVEWIN="0|120000";
(function(){
  var st="NONE", L=null, t=0, timer=null, url="";
  function log(x){AVLOG.push(x);}
  window.webapis={avplay:{
    open:function(u){url=u;st="IDLE";t=0;log("open "+u.replace(/^https?:\/\/[^\/]+/,"").replace(/^\/(live|movie|series)\/[^\/]+\/[^\/]+\//,"$1/")+" @"+u.split("/")[2]);},
    close:function(){log("close");st="NONE";clearInterval(timer);},
    stop:function(){if(st!=="NONE")st="IDLE";clearInterval(timer);},
    setListener:function(l){L=l;}, setDisplayRect:function(){}, setDisplayMethod:function(){},
    setBufferingParam:function(a,b,c){log("buf "+a.replace("PLAYER_BUFFER_FOR_","")+" "+c);}, setTimeoutForBuffering:function(s){log("bto "+s);},
    setStreamingProperty:function(k,v){log("prop "+k+" "+v);},
    getStreamingProperty:function(k){return k==="AVAILABLE_BITRATE"?RATES:k==="GET_LIVE_DURATION"?LIVEWIN:"";},
    prepareAsync:function(ok,err){var u=url;setTimeout(function(){ if(u!==url||st!=="IDLE")return; st="READY";ok();},200);},
    play:function(){st="PLAYING";log("play");clearInterval(timer);timer=setInterval(function(){if(st==="PLAYING")t+=500;},500);},
    pause:function(){st="PAUSED";log("pause");}, getState:function(){return st;}, getCurrentTime:function(){return t;}, getDuration:function(){return 7200000;},
    seekTo:function(ms,ok){t=ms;ok&&ok();}, jumpForward:function(){}, jumpBackward:function(){},
    _L:function(){return L;}
  }};
})();
'''

# ports unused by mock (8099) / t412 (9932, 9939)
PORT_SLOW = 9941   # /health after 3.2 s
PORT_LATE = 9944   # /health after 7 s (after the 6 s timeout)
PORT_DEAD = 9942   # nothing listens
PORT_OK = 9943     # /health immediately
PORT_OK2 = 9945

def start_health(port, delay=0.0, body=b"ok"):
    class H(BaseHTTPRequestHandler):
        def do_GET(self):
            if delay:
                time.sleep(delay)
            def cors():
                self.send_header("Access-Control-Allow-Origin", "*")
                self.send_header("Access-Control-Allow-Methods", "GET, OPTIONS")
                self.send_header("Access-Control-Allow-Headers", "Content-Type")
            if self.path.split("?", 1)[0] in ("/health", "/health/"):
                self.send_response(200)
                self.send_header("Content-Type", "text/plain")
                self.send_header("Content-Length", str(len(body)))
                cors()
                self.end_headers()
                self.wfile.write(body)
            else:
                self.send_response(404)
                cors()
                self.end_headers()
        def do_OPTIONS(self):
            self.send_response(204)
            self.send_header("Access-Control-Allow-Origin", "*")
            self.send_header("Access-Control-Allow-Methods", "GET, OPTIONS")
            self.send_header("Access-Control-Allow-Headers", "Content-Type")
            self.send_header("Content-Length", "0")
            self.end_headers()
        def log_message(self, *a):
            pass
    httpd = ThreadingHTTPServer(("127.0.0.1", port), H)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd

def main():
    R = {}
    fails = []
    servers = []
    def check(name, ok, detail=None):
        R[name] = {"ok": bool(ok), "detail": detail}
        if not ok:
            fails.append(name)
            print("FAIL", name, detail)
        else:
            print("ok  ", name, detail if detail is not None else "")

    servers.append(start_health(PORT_SLOW, 3.2))
    servers.append(start_health(PORT_LATE, 7.0))
    servers.append(start_health(PORT_OK, 0))
    servers.append(start_health(PORT_OK2, 0))

    chrome = os.environ.get("CHROME", "/usr/bin/google-chrome")
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=chrome)
        pg = b.new_page(viewport={"width": 1920, "height": 1080})
        errs = []
        pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.add_init_script(FAKE)
        ev = lambda s, *a: pg.evaluate(s, *a)

        pg.goto("http://localhost:8099/index.html")
        ev('''(ls)=>{localStorage.clear();localStorage.setItem("nf_intro","0");localStorage.setItem("nf_mini","0");localStorage.setItem("nf_profiles",JSON.stringify({list:[{id:"p1",name:"Nick",av:0}],last:"p1",seq:1}));for(var k in ls)localStorage.setItem(k,ls[k]);}''',
           {"nf_st_cat": json.dumps("app")})
        pg.reload()
        time.sleep(6)
        pg.keyboard.press("Enter")
        time.sleep(4)
        ev('()=>{window.IT=[{t:"live",id:1000,n:"UK: SKY SPORTS F1 FHD",c:"1"}];CH.all=[{id:1000,n:"UK: SKY SPORTS F1 FHD"}];}')

        # --- A: Settings > App & intro must not recurse when no backup URL ---
        ev('''()=>{
          NF_CONFIG.backupUrls = [];
          NF_CONFIG.proxyUrls = [];
          BK.remote = null; BK.url = "";
          localStorage.setItem("nf_st_cat", JSON.stringify("app"));
          openSettings(); ST.cat="app"; ST.page=null; renderSettings();
        }''')
        time.sleep(1.2)
        about = ev('''()=>{
          var notes=Array.from(document.querySelectorAll("#settings-inner .s-note,#settings-inner .s-h1,#settings-inner .s-sec")).map(function(e){return e.textContent;});
          return {about:notes.join(" | "), cat:ST.cat, remote:!!BK.remote, notes:notes};
        }''')
        rec_errs = [e for e in errs if "Maximum call stack" in e or "too much recursion" in e.lower()]
        check("A_no_recursion", not rec_errs and about.get("cat") == "app", {"about": about, "rec": rec_errs, "pageerrors": errs[-3:]})
        check("A_version", bool(__import__("re").search(r"NickFlix 4\.(1[6-9]|[2-9]\d)", about.get("about") or "")), about.get("about"))

        # --- B: pdiag is in the backup key set, quietly ---
        bk = ev('()=>({key:BK_KEY.test("nf_pdiag"), quiet:BK_QUIET.test("nf_pdiag"), play:BK_KEY.test("nf_play")})')
        check("B_pdiag_backup", bk["key"] and bk["quiet"] and bk["play"], bk)

        # close settings
        ev('()=>{try{ovClose(ST);}catch(e){}}')

        # --- C: late /health success after 3.2 s (old 2.5 s timeout would have ignored it) ---
        ev('''(u)=>{NF_CONFIG.proxyUrls=[u];NF_CONFIG.backupUrls=[u];
            localStorage.setItem("nf_proxy",JSON.stringify({on:true,url:u}));
            PX.ok=null;PX.url="";PX.fails=0;PX.lastFail={};clearTimeout(PX.rt);pxCheck();}''',
           "http://127.0.0.1:%d" % PORT_SLOW)
        time.sleep(4.8)
        c = ev('()=>({ok:PX.ok,url:PX.url})')
        check("C_late_success_3s", c["ok"] is True, c)

        # --- D: late success AFTER the 6 s timeout must still flip PX.ok true ---
        ev('''(u)=>{NF_CONFIG.proxyUrls=[u];
            localStorage.setItem("nf_proxy",JSON.stringify({on:true,url:u}));
            PX.ok=null;PX.url="";PX.fails=0;PX.lastFail={};clearTimeout(PX.rt);pxCheck();}''',
           "http://127.0.0.1:%d" % PORT_LATE)
        time.sleep(6.5)
        mid = ev('()=>PX.ok')
        time.sleep(2.0)
        late = ev('()=>({ok:PX.ok,url:PX.url})')
        check("D_late_success_after_timeout", late["ok"] is True, {"mid": mid, "late": late})

        # --- E: a failed check is not permanent; a later pxCheck can bring it back ---
        ev('''(u)=>{NF_CONFIG.proxyUrls=[u];
            localStorage.setItem("nf_proxy",JSON.stringify({on:true,url:u}));
            PX.ok=null;PX.url="";PX.fails=0;PX.lastFail={};clearTimeout(PX.rt);pxCheck();}''',
           "http://127.0.0.1:%d" % PORT_DEAD)
        time.sleep(6.8)
        down = ev('()=>PX.ok')
        ev('''(u)=>{NF_CONFIG.proxyUrls=[u];
            localStorage.setItem("nf_proxy",JSON.stringify({on:true,url:u}));
            PX.ok=false;PX.url="";clearTimeout(PX.rt);pxCheck();}''',
           "http://127.0.0.1:%d" % PORT_OK)
        time.sleep(1.2)
        up = ev('()=>({ok:PX.ok,url:PX.url})')
        check("E_not_permanent_down", up["ok"] is True, {"down": down, "up": up})

        # --- F: last-known-good / saved address is tried first ---
        ev('''(pair)=>{var a=pair[0],b=pair[1];NF_CONFIG.proxyUrls=[a,b];
            localStorage.setItem("nf_proxy",JSON.stringify({on:true,url:b}));
            PX.ok=null;PX.url="";PX.fails=0;PX.lastFail={};clearTimeout(PX.rt);pxCheck();}''',
           ["http://127.0.0.1:%d" % PORT_OK, "http://127.0.0.1:%d" % PORT_OK2])
        time.sleep(1.2)
        f = ev('()=>({ok:PX.ok,url:PX.url,saved:JSON.parse(localStorage.nf_proxy).url})')
        check("F_saved_first", f["ok"] is True and (":%d" % PORT_OK2) in (f["url"] or ""), f)

        # --- G: dead first address is skipped; working second is saved ---
        ev('''(pair)=>{var a=pair[0],b=pair[1];NF_CONFIG.proxyUrls=[a,b];
            localStorage.setItem("nf_proxy",JSON.stringify({on:true,url:a}));
            PX.ok=null;PX.url="";PX.fails=0;PX.lastFail={};clearTimeout(PX.rt);pxCheck();}''',
           ["http://127.0.0.1:%d" % PORT_DEAD, "http://127.0.0.1:%d" % PORT_OK])
        time.sleep(7.2)  # 6 s timeout on dead, then immediate ok
        g = ev('()=>({ok:PX.ok,url:PX.url,saved:JSON.parse(localStorage.nf_proxy).url,order:pxOrder()})')
        check("G_skip_dead_first", g["ok"] is True and (":%d" % PORT_OK) in (g["url"] or "") and (":%d" % PORT_OK) in (g["saved"] or ""), g)

        # --- H: larger buffer when proxy is on but down ---
        ev('''(u)=>{NF_CONFIG.proxyUrls=[u];localStorage.setItem("nf_proxy",JSON.stringify({on:true,url:u}));}''',
           "http://127.0.0.1:%d" % PORT_OK)
        buf = ev('''()=>{
          var up, down;
          PX.ok=true; up=pbBufFor(false).play;
          PX.ok=false; down=pbBufFor(false).play;
          PX.ok=true;
          return {up:up,down:down};
        }''')
        check("H_direct_buffer_larger", buf["down"] > buf["up"], buf)

        # --- I: playing direct shows the badge; mid-play proxy-up switches over (close then open) ---
        ev('''(u)=>{
          NF_CONFIG.proxyUrls=[u];
          localStorage.setItem("nf_proxy",JSON.stringify({on:true,url:u}));
          PX.ok=false; PX.url=""; PX.flipping=false; clearTimeout(PX.rt);
        }''', "http://127.0.0.1:%d" % PORT_DEAD)
        ev('()=>{AVLOG.length=0;playItem(IT[0],IT,0);}')
        time.sleep(1.6)
        i1 = ev('''()=>{
          var b=document.getElementById("nf-px");
          return {open:!!P.open, cur:(P.curURL||""), badge:b?b.style.display:"", text:b?b.textContent:"", ok:PX.ok, log:AVLOG.slice()};
        }''')
        # curURL should be the mock provider, not the proxy, and badge visible
        on_proxy = (":%d" % PORT_OK) in (i1.get("cur") or "") or (":%d" % PORT_DEAD) in (i1.get("cur") or "")
        badge_on = i1.get("badge") == "block"
        check("I_direct_badge", i1.get("open") and (not on_proxy) and badge_on, i1)

        # proxy is actually up: re-check and it should flip mid-play
        ev('''(u)=>{NF_CONFIG.proxyUrls=[u];localStorage.setItem("nf_proxy",JSON.stringify({on:true,url:u}));AVLOG.length=0;PX.ok=null;PX.flipping=false;clearTimeout(PX.rt);pxCheck();}''', "http://127.0.0.1:%d" % PORT_OK)
        time.sleep(3.5)
        i2 = ev('''()=>{
          var b=document.getElementById("nf-px");
          return {ok:PX.ok, cur:(P.curURL||""), badge:b?b.style.display:"", log:AVLOG.slice(), open:!!P.open};
        }''')
        switched = (":%d" % PORT_OK) in (i2.get("cur") or "")
        closed_first = "close" in " ".join(i2.get("log") or [])
        check("I_midplay_switch", i2.get("ok") is True and switched and closed_first and i2.get("open"), i2)

        ev('()=>{try{closePlayer();}catch(e){}}')
        time.sleep(0.4)

        # pxActive is optimistic while ok is null
        act = ev('''()=>{
          NF_CONFIG.proxyUrls=["http://127.0.0.1:%d"];
          localStorage.setItem("nf_proxy",JSON.stringify({on:true,url:NF_CONFIG.proxyUrls[0]}));
          PX.ok=null; var a=pxActive();
          PX.ok=false; var b=pxActive();
          PX.ok=true; var c=pxActive();
          return {nul:a, down:b, up:c};
        }''' % PORT_OK)
        check("J_pxActive_optimistic", act["nul"] is True and act["down"] is False and act["up"] is True, act)

        R["errors"] = errs
        if errs and not rec_errs:
            # leftover page errors after the recursion test
            leftover = [e for e in errs if e not in rec_errs]
            if leftover:
                print("pageerrors", leftover)

        b.close()

    for s in servers:
        try:
            s.shutdown()
        except Exception:
            pass

    if fails:
        print("FAIL", len(fails), ":" , ", ".join(fails))
        print(json.dumps(R, indent=1, default=str))
        sys.exit(1)
    print("PASS")
    print(json.dumps(R, indent=1, default=str))

if __name__ == "__main__":
    main()
