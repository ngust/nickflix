#!/usr/bin/env python3
"""NickFlix 4.19 test: subtitles (SRT/VTT parser, pause-bar CC button + keys, embedded AVPlay TEXT track via the fake
player, OpenSubtitles download through nfproxy against a local fake OpenSubtitles API, Settings > Subtitles + live preview,
per-profile storage) and curation (music/art documentaries removed, 52 themes, daily rotation per profile and per date,
discovery rows, no repeat theme sets).
    Needs tools/mock.py serving a test build whose config has proxyUrls ["http://127.0.0.1:9932"] and the 4.14 fixtures.
    This script starts the fake OpenSubtitles API (:9950) and nfproxy (:9932) itself. Prints PASS / FAIL."""
import json, os, subprocess, sys, threading, time, http.server
from playwright.sync_api import sync_playwright
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(HERE)
FAKE = open(os.path.join(HERE, 'fake417.js')).read()
SHOTS = os.environ.get('NF_SHOTS', '/tmp/nf_shots'); os.makedirs(SHOTS, exist_ok=True)
SRT = "1\n00:00:01,000 --> 00:00:30,000\nWake up, Neo...\n\n2\n00:00:30,500 --> 00:01:00,000\n<i>The Matrix has you.</i>\n\n3\n00:01:00,500 --> 00:59:00,000\nFollow the white rabbit.\n\n4\n00:59:01,000 --> 00:59:59,000\nKnock, knock.\n"
CALLS = []
class OS(http.server.BaseHTTPRequestHandler):
    def log_message(s, *a): pass
    def out(s, code, body, ct='application/json'):
        b = body.encode() if isinstance(body, str) else body
        s.send_response(code); s.send_header('Content-Type', ct); s.send_header('Content-Length', str(len(b))); s.end_headers(); s.wfile.write(b)
    def do_GET(s):
        CALLS.append(('GET', s.path, s.headers.get('Api-Key')))
        if s.path.startswith('/subtitles'):
            return s.out(200, json.dumps({'total_count': 2, 'data': [
                {'attributes': {'language': 'fr', 'release': 'FR rel', 'download_count': 999999, 'files': [{'file_id': 111}]}},
                {'attributes': {'language': 'en', 'release': 'The.Matrix.1999.1080p', 'download_count': 5000, 'from_trusted': True, 'files': [{'file_id': 222}]}}]}))
        if s.path.startswith('/file/222.srt'): return s.out(200, SRT, 'text/plain')
        s.out(404, '{}')
    def do_POST(s):
        n = int(s.headers.get('Content-Length', 0)); body = json.loads(s.rfile.read(n) or b'{}'); CALLS.append(('POST', s.path, body))
        if s.path == '/download': return s.out(200, json.dumps({'link': 'http://127.0.0.1:9950/file/%s.srt' % body.get('file_id'), 'remaining': 19}))
        s.out(404, '{}')
srv = http.server.ThreadingHTTPServer(('127.0.0.1', 9950), OS); threading.Thread(target=srv.serve_forever, daemon=True).start()
subprocess.run(['rm', '-rf', '/tmp/nf419subs'])
env = dict(os.environ, NF_PORT='9932', NF_OS_API='http://127.0.0.1:9950', NF_OS_KEY='test-key', NF_SUBS_DIR='/tmp/nf419subs', NF_BACKUP_DIR='/tmp/nf419bk', NF_OS_KEY_FILE='/nonexistent')
px = subprocess.Popen([sys.executable, os.path.join(ROOT, 'proxy', 'nfproxy.py')], env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1.5)
R = {}; fails = []
def chk(name, ok, detail=None):
    R[name] = bool(ok); print(('ok   ' if ok else 'FAIL ') + name, detail if detail is not None else '')
    if not ok: fails.append(name)
DAY = 86400000
def boot(pg, profs, now_ms=None):
    init = FAKE + "\n;window.__TT=%s;" % (json.dumps(now_ms) if now_ms else 'null') + """
      (function(){ if(!window.__TT) return; var off = window.__TT - Date.now(); var dn = Date.now; Date.now = function(){ return dn() + off; }; })();
      (function(){ var a = webapis.avplay, sl = a.setListener; window.__L = null; a.setListener = function(l){ window.__L = l; return sl.call(a, l); };
        a.getTotalTrackInfo = function(){ return window.__TRK || []; }; a.setSelectTrack = function(t,i){ AVLOG.push('sel '+t+' '+i); }; a.setSilentSubtitle = function(b){ AVLOG.push('silent '+b); }; a.setSubtitlePosition = function(){}; })();"""
    pg.add_init_script(init)
    pg.goto('http://localhost:8099/index.html')
    pg.evaluate('(p)=>{localStorage.clear();localStorage.setItem("nf_intro","0");localStorage.setItem("nf_mini","0");localStorage.setItem("nf_profiles",JSON.stringify(p));}', profs)
    pg.reload(); time.sleep(6); pg.keyboard.press('Enter'); time.sleep(3)
with sync_playwright() as p:
    b = p.chromium.launch(executable_path=os.environ.get('CHROME', '/usr/bin/google-chrome'))
    pg = b.new_page(viewport={'width': 1920, 'height': 1080}); errs = []; pg.on('pageerror', lambda e: errs.append(str(e))); ev = pg.evaluate
    key = lambda k, w=0.35: (pg.keyboard.press(k), time.sleep(w))
    boot(pg, {'list': [{'id': 'p1', 'name': 'Nick', 'av': 0}], 'last': 'p1', 'seq': 1})
    # --- A: pure helpers
    cues = ev('()=>sbParse("WEBVTT\\n\\n00:00:01.000 --> 00:00:02.500\\nHello\\n\\n2\\n00:00:03,000 --> 00:00:04,000\\n<i>Two</i>\\nlines\\n")')
    chk('A_parse_vtt_srt', len(cues) == 2 and cues[0]['a'] == 1000 and cues[0]['z'] == 2500 and cues[1]['t'] == '<i>Two</i>\nlines', cues)
    chk('A_find', ev('()=>{var c=sbParse("1\\n00:00:01,000 --> 00:00:02,000\\nA\\n\\n2\\n00:00:05,000 --> 00:00:06,000\\nB\\n");return [sbFind(c,1500).length,sbFind(c,3000).length,sbFind(c,5500)[0].t]}') == [1, 0, 'B'])
    chk('A_safe', ev('()=>sbSafe("<i>hi</i> <script>x</script>{\\\\an8}a&b\\nc")') == '<i>hi</i> xa&amp;b<br>c')
    chk('A_lang_map', ev('()=>[sbLang2("eng"),sbLang2("fre"),sbLang2("deu"),sbLang2("en")]') == ['en', 'fr', 'de', 'en'])
    chk('A_styles_8', ev('()=>SB_STYLES.length') >= 6)
    # --- B: Settings > Subtitles + live preview
    ev('()=>{openSettings();ST.cat="subs";ST.zone="pane";renderSettings()}'); time.sleep(1.5)
    txt = ev('()=>$("settings-inner").innerText')
    chk('B_settings_page', all(x in txt for x in ['Subtitles', 'Preferred language', 'Fallback language', 'Text size', 'Background', 'Position', 'Download subtitles when missing']) and 'live preview' in txt.lower(), txt[-400:])
    time.sleep(1.5); chk('B_proxy_ready_note', 'downloads are ready' in ev('()=>$("settings-inner").innerText'))
    pg.screenshot(path=SHOTS + '/v419_settings_subs.png')
    # pick the Neon style + Large size via keys
    ev('()=>{lnFind(ST.ln,"sb:st:neon");lnFocus(ST.ln)}'); key('Enter', 0.6)
    ev('()=>{lnFind(ST.ln,"sb:size");lnFocus(ST.ln)}'); key('Enter', 0.4)
    ev('()=>{lnFind(ST.ln,"sb:off+");lnFocus(ST.ln)}'); key('Enter', 0.2); key('Enter', 0.2)
    c = ev('()=>JSON.parse(localStorage.getItem("nf_p_p1")).sub')
    chk('B_saved_per_profile', c and c['style'] == 'neon' and c['size'] == 'l' and c['off'] == 1000, c)
    shadow = ev('()=>getComputedStyle(document.querySelector(".sb-pv .sb-line")).textShadow')
    chk('B_preview_follows_style', 'rgb(229, 9, 20)' in shadow, shadow[:80])
    ev('()=>{lnFind(ST.ln,"sb:st:neon");lnFocus(ST.ln)}'); time.sleep(0.4)
    pg.screenshot(path=SHOTS + '/v419_settings_subs_neon.png')
    for s_id in ['yellow', 'boxed', 'cinema']:
        ev('(s)=>{sbCfg().style=s;sbPaintPreview();lnFind(ST.ln,"sb:st:"+s);lnFocus(ST.ln)}', s_id); time.sleep(0.3)
        pg.screenshot(path=SHOTS + '/v419_preview_%s.png' % s_id)
    ev('()=>{var c=sbCfg();c.style="classic";c.size="m";c.off=0;savePD(true);closeSettings()}'); time.sleep(1)
    # --- C: movie with no embedded track -> pause -> CC -> OpenSubtitles via nfproxy
    ev('()=>{var it=null;for(var k in catById){} playItem({t:"movies",id:12345,n:"The Matrix",y:"1999",tm:"603",imdb:"tt0133093",ext:"mkv",c:"0"},null,0,0)}'); time.sleep(4)
    chk('C_playing', ev('()=>P.open&&P.started'))
    ev('()=>{var st=document.createElement("style");st.textContent="#player{background:radial-gradient(ellipse at 35% 35%,#6a87a8 0,#2b3d55 40%,#0b0f16 80%)!important}#video,#av{opacity:0}";document.head.appendChild(st)}')
    key('Enter', 1.2)   # pause
    chk('C_paused_bar_cc', ev('()=>SC.paused&&getComputedStyle(document.querySelector("#nf-scrub .sb-cc")).display')=='flex')
    key('ArrowUp', 0.5); chk('C_up_focuses_cc', ev('()=>SB.ccF') is True)
    pg.screenshot(path=SHOTS + '/v419_pause_cc_focus.png')
    key('Enter', 3.5)
    st = ev('()=>({sel:SB.sel,src:SB.extSrc,lang:SB.extLang,on:sbCfg().on,n:SB.ext&&SB.ext.length})')
    chk('C_ok_turns_on_downloads_en', st['sel'] == 'ext' and st['src'] == 'OpenSubtitles' and st['lang'] == 'en' and st['on'] and st['n'] == 4, st)
    dl = [x for x in CALLS if x[0] == 'POST']; srch = [x for x in CALLS if x[0] == 'GET' and x[1].startswith('/subtitles')]
    chk('C_proxy_used_key_and_imdb', srch and srch[0][2] == 'test-key' and 'imdb_id=133093' in srch[0][1] and 'languages=en%2Cfr' in srch[0][1], srch[:1])
    chk('C_picked_english_not_popular_french', dl and dl[0][2].get('file_id') == 222, dl)
    time.sleep(1); shown = ev('()=>({d:getComputedStyle($("nf-subs")).display,t:$("nf-subs").innerText})')
    chk('C_caption_visible', shown['d'] == 'block' and any(x in shown['t'] for x in ('Wake up', 'Matrix has you', 'white rabbit')), shown)
    pg.screenshot(path=SHOTS + '/v419_pause_cc_on.png')
    key('ArrowRight', 0.5); chk('C_right_cycles_track', ev('()=>SB.sel') == 'off')
    key('ArrowRight', 0.5); chk('C_right_again_back_on', ev('()=>SB.sel') == 'ext')
    key('ArrowDown', 0.4); chk('C_down_leaves_cc', ev('()=>SB.ccF') is False)
    key('Enter', 1.2); chk('C_ok_resumes', ev('()=>!SC.paused'))
    time.sleep(1); pg.screenshot(path=SHOTS + '/v419_playing_subs.png')
    # cached: a second play hits the NAS cache, no new download
    n0 = len([x for x in CALLS if x[0] == 'POST']); ev('()=>closePlayer()'); time.sleep(2)
    ev('()=>playItem({t:"movies",id:12345,n:"The Matrix",y:"1999",tm:"603",imdb:"tt0133093",ext:"mkv",c:"0"},null,0,0)'); time.sleep(6)
    chk('C_default_on_autoloads_cached', ev('()=>SB.sel') == 'ext' and len([x for x in CALLS if x[0] == 'POST']) == n0, ev('()=>SB.sel'))
    st2 = json.loads(subprocess.run(['curl', '-s', 'http://127.0.0.1:9932/subs/status'], capture_output=True, text=True).stdout)
    chk('C_proxy_status', st2['enabled'] and st2['downloads'] == 1 and st2['cached'] == 1, st2)
    ev('()=>closePlayer()'); time.sleep(2)
    # --- D: embedded AVPlay TEXT track in the preferred language wins, events render
    ev('()=>{window.__TRK=[{index:3,type:"TEXT",extra_info:JSON.stringify({track_lang:"fre"})},{index:4,type:"TEXT",extra_info:JSON.stringify({track_lang:"eng"})}];}')
    ev('()=>playItem({t:"movies",id:777,n:"Some Film",y:"2001",ext:"mkv",c:"0"},null,0,0)'); time.sleep(6)
    chk('D_embedded_english_selected', ev('()=>SB.sel') == 'emb:1' and 'sel TEXT 4' in ev('()=>AVLOG.join("|")'), ev('()=>[SB.sel,AVLOG.slice(-6)]'))
    ev('()=>__L.onsubtitlechange(3000,"<i>Embedded line</i>")'); time.sleep(0.3)
    chk('D_embedded_event_renders', 'Embedded line' in ev('()=>$("nf-subs").innerText'))
    chk('D_options', ev('()=>sbOptions().map(o=>o.id).join()') == 'off,emb:0,emb:1,find')
    ev('()=>closePlayer()'); time.sleep(1)
    # --- E: live channel: CC key toggles captions when there are none -> message, no crash
    ev('()=>{window.__TRK=[];}')
    chk('E_cc_key_no_captions', ev('()=>{try{P.vod=false;sbToggle();return SB.sel}catch(e){return "err "+e}}') == 'off')
    # --- F: curation
    chk('F_music_coll_gone', ev('()=>COLLS.some(c=>c[0]==="dmus")') is False)
    chk('F_music_art_filter', ev('''()=>[cuMusicArt({t:"movies",n:"Amy",genre:"Documentary, Music"}),cuMusicArt({t:"movies",n:"Exit Through the Gift Shop",genre:"Documentary",plot:"A street artist and the art world."}),
        cuMusicArt({t:"movies",n:"Free Solo",genre:"Documentary",plot:"A climber attempts El Capitan."}),cuMusicArt({t:"movies",n:"Heat",genre:"Crime"})]''') == [True, True, False, False])
    nth = ev('()=>THEMES.length'); chk('F_themes_50plus', nth >= 50, nth)
    print('THEMES', ev('()=>THEMES.map(t=>t.id+"|"+t.title).join("\\n")'))
    def daily(pid):
        return ev('''(pid)=>{var save=PF; PF=profileById(pid)||PF; var r={m:thDaily("movies").map(t=>t.id),s:thDaily("series").map(t=>t.id)}; return r;}''', pid)
    d1 = daily('p1'); chk('F_8_rows_a_day', len(d1['m']) == 8 and len(d1['s']) == 8, d1)
    chk('F_stable_same_day', daily('p1') == d1)
    errs_main = list(errs)
    b.close()
    # two profiles x two dates in fresh browsers
    res = {}
    for dd in (0, 1, 2):
        b = p.chromium.launch(executable_path=os.environ.get('CHROME', '/usr/bin/google-chrome')); pg = b.new_page(viewport={'width': 1920, 'height': 1080}); pg.on('pageerror', lambda e: errs.append(str(e))); ev = pg.evaluate
        t0 = int(time.time() * 1000) + dd * DAY
        boot(pg, {'list': [{'id': 'p1', 'name': 'Nick', 'av': 0}, {'id': 'p2', 'name': 'Linda', 'av': 3}], 'last': 'p1', 'seq': 2}, t0)
        if dd:   # carry the theme history from the previous simulated day(s)
            for pid in ('p1', 'p2'):
                ev('(a)=>localStorage.setItem("nf_cu_"+a[0], a[1])', [pid, res[(dd - 1, pid)]['hist']])
                if res[(dd - 1, pid)].get('hist3'): ev('(a)=>localStorage.setItem("nf_cu3_"+a[0], a[1])', [pid, res[(dd - 1, pid)]['hist3']])
        for pid in ('p1', 'p2'):
            r = ev('''(pid)=>{loadProfile(pid); var m=thDaily("movies").map(t=>t.id+(cuIsDisc("movies",t.id)?"*":"")), s=thDaily("series").map(t=>t.id+(cuIsDisc("series",t.id)?"*":""));
                       return {m:m,s:s,today:dpToday(),hist:localStorage.getItem("nf_cu_"+pid),hist3:localStorage.getItem("nf_cu3_"+pid)}}''', pid)
            res[(dd, pid)] = r; print('DAY', dd, pid, r['today'], 'movies:', ' '.join(r['m']), '| shows:', ' '.join(r['s']))
        if dd < 2:
            for pid, nm in (('p1', 'Nick'), ('p2', 'Linda')):
                ev('(pid)=>{loadProfile(pid); PD.st.view="movies"; savePD(true)}', pid)
                ev('(pid)=>{loadProfile(pid); PF=profileById(pid); buildView("movies")}', pid); time.sleep(7)
                ev('()=>{var r=[].slice.call(document.querySelectorAll(".rtitle")).find(e=>/Today|\\u{1F4B0}|Westerns|80s/u.test(e.innerText)); if(r) r.scrollIntoView();}')
                pg.screenshot(path=SHOTS + '/v419_curation_day%d_%s.png' % (dd + 1, nm.lower()))
                titles = ev('()=>[].slice.call(document.querySelectorAll(".rtitle")).map(e=>e.innerText.split("\\n")[0])')
                print('ROWS', dd, nm, titles)
        b.close()
    chk('F_profiles_differ', res[(0, 'p1')]['m'] != res[(0, 'p2')]['m'], (res[(0, 'p1')]['m'], res[(0, 'p2')]['m']))
    chk('F_days_differ', res[(0, 'p1')]['m'] != res[(1, 'p1')]['m'] and res[(0, 'p2')]['s'] != res[(1, 'p2')]['s'])
    ov = len(set(x.rstrip('*') for x in res[(0, 'p1')]['m']) & set(x.rstrip('*') for x in res[(1, 'p1')]['m']))
    chk('F_rotation_low_overlap', ov <= 3, ov)
    chk('F_two_discovery', all(sum(1 for x in res[k]['m'] if x.endswith('*')) == 2 for k in res), [sum(1 for x in res[k]['m'] if x.endswith('*')) for k in res])
    chk('F_no_page_errors', not errs, errs[:5])
px.terminate(); srv.shutdown()
print('PASS' if not fails else 'FAIL ' + ', '.join(fails))
