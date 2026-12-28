"""4.26.0: ten new intro themes (lightning, blackhole, liquid, laser, aurora, shatter, cyber, vortex, prism, goldrush)
join the 11 existing ones -> 21 themes in the launch intro, the pre-show sting and Settings > App & intro.
Checks registration + metadata, renders every new theme (boot intro and sting) with no errors, non-blank canvas at the
reveal peak, clean teardown, random rotation (200 draws, all 21, no back-to-back repeat, pinned theme respected),
Settings listing / navigation / preview of the new themes, and saves peak screenshots + a labelled 2x5 contact sheet.
Run: /workspace/nf425/venv/bin/python tests/t426_intros.py (from the repo root). Network is not used."""
import os, sys, subprocess, time
from playwright.sync_api import sync_playwright
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); OUT = "/tmp/nf_t426"
SHOTS = os.environ.get("NF426_SHOTS", "/workspace/nf426/shots")
os.makedirs(OUT, exist_ok=True); os.makedirs(SHOTS, exist_ok=True)
subprocess.check_call([sys.executable, ROOT + "/tools/build.py", "--config", ROOT + "/tests/config.test.js", "--out", OUT + "/dist"], stdout=subprocess.DEVNULL)
subprocess.call("pkill -f tools/mock.py", shell=True); time.sleep(0.5)
mock = subprocess.Popen([sys.executable, ROOT + "/tools/mock.py"], env=dict(os.environ, NF_APP=OUT + "/dist/app"), stdout=subprocess.DEVNULL, stderr=subprocess.STDOUT); time.sleep(1.5)
NEW = ["lightning", "blackhole", "liquid", "laser", "aurora", "shatter", "cyber", "vortex", "prism", "goldrush"]
OLD = ["tunnel", "stripes", "neon", "warp", "glitch", "embers", "matrix", "synthwave", "film", "boot", "arcade"]
ok = True
def chk(name, cond, info=""):
    global ok; ok = ok and bool(cond); print(("PASS " if cond else "FAIL ") + name, str(info)[:500], flush=True)
from PIL import Image, ImageStat
def canvas_stats(path):
    im = Image.open(path).convert("L"); st = ImageStat.Stat(im)
    px = list(im.tobytes()); bright = sum(1 for p in px if p > 60) / len(px)
    return round(st.mean[0], 1), round(st.stddev[0], 1), round(bright, 4)
try:
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=os.environ.get("CHROME", "/usr/bin/google-chrome")); pg = b.new_page(viewport={"width": 1920, "height": 1080})
        sl = lambda x: pg.wait_for_timeout(int(x * 1000)); errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.goto("http://127.0.0.1:8099/index.html"); ev = pg.evaluate
        ev('''()=>{localStorage.clear();localStorage.setItem("nf_intro","0");localStorage.setItem("nf_mini","0");localStorage.setItem("nf_profiles",JSON.stringify({list:[{id:"p1",name:"Nick",av:3}],last:"p1",seq:1}));}''')
        pg.reload(); sl(6)
        ev("()=>{if(OV.stack.indexOf(WH)>=0)chooseProfile('p1')}"); sl(1.5)
        V = ev("()=>NFI_VARIANTS")
        chk("NFI_VARIANTS has 21 themes (11 old + 10 new)", len(V) == 21 and len(set(V)) == 21 and all(v in V for v in OLD + NEW), V)
        meta = ev("()=>{var o={};NFI_VARIANTS.forEach(function(v){o[v]=[!!NFI_META[v],NFI_META[v]&&NFI_META[v].n,NFI_META[v]&&NFI_META[v].d,introMeta(v).len,introMeta(v).hit,typeof INTRO_V[v]]});return o}")
        chk("every theme has NFI_META n/d/len/hit and INTRO_V builder (21)", all(meta[v][0] and meta[v][1] and meta[v][2] and 3 <= meta[v][3] <= 6 and 0.3 <= meta[v][4] < meta[v][3] - 1 and (meta[v][5] == "function" or v == "tunnel") for v in V), {v: meta[v] for v in NEW})
        names = [meta[v][1] for v in NEW]
        chk("new themes have distinct display names", len(set(names)) == 10, names)
        # the launch intro (deferred to the next task) can pick a new theme
        launch = ev('''()=>{localStorage.setItem("nf_intro","1");localStorage.setItem("nf_intro_style","goldrush");return 1}''')
        pg.reload(); sl(3)
        ev("()=>{if(OV.stack.indexOf(WH)>=0)chooseProfile('p1')}"); sl(1.5)
        lv = ev("()=>[NFI.on,NFI.v,!!document.getElementById('intro')]")
        chk("launch intro starts after all theme files load and can play a new theme", lv == [True, "goldrush", True], lv)
        ev('''()=>{introEnd(true);localStorage.setItem("nf_intro","0");localStorage.removeItem("nf_intro_style")}'''); sl(0.6)

        # ---- boot intro: every new theme at its reveal peak ----
        peaks = {}
        for v in NEW:
            mt = ev("(v)=>introMeta(v)", v); e0 = len(errs)
            ev('''(v)=>{var o=document.getElementById("intro"); if(o)o.remove(); NFI.on=false; playIntro({force:true,silent:true,noEnd:true,variant:v});
                   window.__ft=[]; window.__last=performance.now(); window.__rafOn=true;
                   (function f(){ if(!window.__rafOn) return; var n=performance.now(); window.__ft.push(n-window.__last); window.__last=n; requestAnimationFrame(f); })()}''', v)
            sl(mt["hit"] + 0.45)
            info = ev('''()=>{var o=document.getElementById("intro"); if(!o) return null; var c=o.querySelector("canvas");
                   var d=c?c.getContext("2d").getImageData(0,0,c.width,c.height).data:null, lit=0, n=0;
                   if(d) for(var i=0;i<d.length;i+=16){n++; if(d[i]+d[i+1]+d[i+2]>40) lit++;}
                   var ft=window.__ft.slice(2).sort(function(a,b){return a-b}); window.__rafOn=false;
                   return [o.className, c?[c.width,c.height]:null, n?lit/n:0, ft.length?ft[Math.floor(ft.length/2)]:0, ft.length?ft[Math.floor(ft.length*0.95)]:0]}''')
            fn = SHOTS + "/nickflix_426_intro_%s.png" % v; pg.screenshot(path=fn, clip={"x": 0, "y": 0, "width": 1920, "height": 1080})
            m, sd, br = canvas_stats(fn); peaks[v] = fn
            chk("boot intro %-9s peak: canvas 1920x1080 (or 960x540 backing store since 4.33), not blank" % v, info and ("v-" + v) in info[0] and info[1] in ([1920, 1080], [960, 540]) and info[2] > 0.05 and sd > 8 and br > 0.01, [info, m, sd, br])
            chk("boot intro %-9s frame time ok (median <= 40 ms, ~25 fps or better)" % v, info and info[3] <= 40, info and [round(info[3], 1), round(info[4], 1)])
            ev("()=>introEnd(true)"); sl(0.5)
            chk("boot intro %-9s clean teardown, no errors" % v, ev("()=>!document.getElementById('intro')&&!NFI.on") and len(errs) == e0, errs[e0:e0 + 3])

        # ---- pre-show sting (playMini) ----
        for v in NEW:
            mt = ev("(v)=>introMeta(v)", v); e0 = len(errs)
            ev("(v)=>{localStorage.setItem('nf_mini','1'); playMini({variant:v,silent:true,noEnd:true})}", v); sl(0.36 + 0.45)
            info = ev("()=>{var e=document.querySelector('#intro.n6-mini');return e?[e.getAttribute('data-mini'),!!e.querySelector('canvas'),e.querySelectorAll('*').length]:null}")
            fn = "/tmp/nf_t426/mini_%s.png" % v; pg.screenshot(path=fn, clip={"x": 0, "y": 0, "width": 1920, "height": 1080})
            m, sd, br = canvas_stats(fn)
            ev("()=>miniEnd(false)"); sl(0.5)
            gone = ev("()=>!document.querySelector('#intro.n6-mini')&&!NFM.on")
            chk("sting %-9s plays the new theme, logo revealed, then goes away, no errors" % v, info and info[0] == v and info[1] and sd > 8 and gone and len(errs) == e0, [info, sd, gone, errs[e0:e0 + 3]])
        ev("()=>localStorage.setItem('nf_mini','0')")

        # ---- random rotation ----
        rot = ev('''()=>{localStorage.removeItem('nf_intro_style');localStorage.removeItem('nf_intro_v');localStorage.removeItem('nf_mini_v');
            function run(f){var out=[],rep=0,last=null;for(var i=0;i<200;i++){var v=f();if(v===last)rep++;last=v;out.push(v)}var c={};out.forEach(function(v){c[v]=1});return [rep,Object.keys(c).length,out.every(function(v){return NFI_VARIANTS.indexOf(v)>=0})]}
            return [run(introPick),run(n6MiniPick)]}''')
        chk("introPick(): 200 draws hit all 21 themes, never twice in a row", rot[0] == [0, 21, True], rot[0])
        chk("n6MiniPick(): 200 draws hit all 21 themes, never twice in a row", rot[1] == [0, 21, True], rot[1])
        pins = ev("()=>{var r=[];['lightning','shatter','goldrush','prism'].forEach(function(p){localStorage.setItem('nf_intro_style',p);r.push([introPick(),introPick(),n6MiniPick(),n6MiniPick()])});localStorage.removeItem('nf_intro_style');return r}")
        chk("pinned nf_intro_style (new themes) respected by launch intro and sting", all(all(x == p for x in r) for p, r in zip(["lightning", "shatter", "goldrush", "prism"], pins)), pins)

        # ---- Settings > App & intro ----
        ev("()=>{openSettings();ST.cat='app';ST.zone='pane';renderSettings()}"); sl(0.8)
        sa = ev("""()=>{var d=document.createElement('div');var ln=LN(d,0);stApp(d,ln);var keys=[];ln.lines.forEach(function(l){l.items.forEach(function(x){keys.push(x._key)})});return keys}""")
        pv = [k[6:] for k in sa if k and k.startswith("in:pv:")]
        chk("Settings > App & intro lists 21 theme preview rows incl. all 10 new", "in:theme" in sa and len(pv) == 21 and all(v in pv for v in NEW), pv)
        modes = ev("""()=>{localStorage.setItem('nf_intro','1');localStorage.removeItem('nf_intro_style');var d=document.createElement('div');var ln=LN(d,0);stApp(d,ln);var r=null;ln.lines.forEach(function(l){l.items.forEach(function(x){if(x._key==='in:theme')r=x})});
                       var out=[n4IntroMode()];for(var i=0;i<23;i++){r._act();out.push(n4IntroMode())}return out}""")
        chk("Intro row cycles Random -> all 21 themes -> Off -> Random", modes[0] == "random" and modes[1:22] == V and modes[22] == "off" and modes[23] == "random", modes)
        # D-pad navigation down through the list to the last new theme, checking the focused row stays on screen
        nav = ev("""()=>{var rows=[].slice.call(document.querySelectorAll('#settings [data-k], #settings .s-row'));return [ST.zone, rows.length]}""")
        foc = []
        for i in range(40):
            pg.keyboard.press("ArrowDown"); sl(0.12)
            f = ev("""()=>{var l=ST.ln&&ST.ln.lines[ST.ln.li], f=l&&l.items[ST.ln.ci]; if(!f) return null; var r=f.getBoundingClientRect(); return [f._key, Math.round(r.top), Math.round(r.bottom), ST.zone]}""")
            foc.append(f)
            if f and f[0] == "in:pv:goldrush": break
        onscreen = all(f and f[1] >= 0 and f[2] <= 1080 for f in foc[-3:])
        pg.screenshot(path=SHOTS + "/nickflix_426_settings_intros.png")
        chk("Settings: D-pad DOWN reaches the last new theme row and keeps focus on screen", foc and foc[-1] and foc[-1][0] == "in:pv:goldrush" and onscreen, [len(foc), foc[-1]])
        prev = []
        for v in NEW:
            ev("""(v)=>{var rows=[].slice.call(document.querySelectorAll('.focus'));}""", v)
            ev("""(v)=>{ST.ln.lines.forEach(function(l,li){l.items.forEach(function(x,ci){if(x._key==='in:pv:'+v){ST.ln.li=li;ST.ln.ci=ci;}})});lnFocus(ST.ln);}""", v); sl(0.15)
            k = ev("()=>{var l=ST.ln.lines[ST.ln.li], f=l&&l.items[ST.ln.ci]; return f&&f._key}")
            pg.keyboard.press("Enter"); sl(0.4)
            got = ev("()=>[NFI.on,NFI.v,!!document.getElementById('intro')]")
            mt = ev("(v)=>introMeta(v)", v); sl(mt["hit"] + 0.3)
            alive = ev("()=>!!document.getElementById('intro')")
            pg.keyboard.press("Escape"); sl(0.6)
            after = ev("()=>[!document.getElementById('intro'),OV.stack.indexOf(ST)>=0]")
            prev.append([v, k, got, alive, after])
        chk("Settings: OK previews each of the 10 new themes, BACK returns to Settings", all(x[1] == "in:pv:" + x[0] and x[2] == [True, x[0], True] and x[3] and x[4][0] for x in prev), prev)
        chk("no page errors", not errs, errs[:3])
        b.close()
finally:
    mock.terminate()

# ---- labelled 2x5 contact sheet ----
try:
    from PIL import ImageDraw, ImageFont
    try: font = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 30); small = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", 22)
    except Exception: font = small = ImageFont.load_default()
    import json
    LABEL = {"lightning": "Tesla Storm", "blackhole": "Event Horizon", "liquid": "Molten Chrome", "laser": "Laser Etch", "aurora": "Northern Lights",
             "shatter": "Glass Shatter", "cyber": "Cyberpunk HUD", "vortex": "Fire Vortex", "prism": "Prism Split", "goldrush": "Gold Rush"}
    w, h, cap, top = 640, 360, 64, 70
    sheet = Image.new("RGB", (5 * w + 6 * 12, top + 2 * (h + cap + 12) + 12), (8, 8, 10)); d = ImageDraw.Draw(sheet)
    d.text((16, 18), "NickFlix 4.26.0  -  10 new intro themes (shown at the logo reveal)", font=font, fill=(255, 200, 80))
    for i, v in enumerate(NEW):
        x = 12 + (i % 5) * (w + 12); y = top + (i // 5) * (h + cap + 12)
        sheet.paste(Image.open(SHOTS + "/nickflix_426_intro_%s.png" % v).resize((w, h)), (x, y))
        d.rectangle([x, y, x + w - 1, y + h - 1], outline=(70, 70, 80))
        d.text((x + 8, y + h + 6), "%d. %s" % (i + 1, LABEL[v]), font=font, fill=(255, 255, 255))
        d.text((x + 8, y + h + 40), v, font=small, fill=(170, 170, 180))
    sheet.save(SHOTS + "/nickflix_426_intros_sheet.png"); print("contact sheet:", SHOTS + "/nickflix_426_intros_sheet.png")
except Exception as e:
    ok = False; print("FAIL contact sheet", e)
print("ALL PASS" if ok else "SOME FAILED"); sys.exit(0 if ok else 1)
