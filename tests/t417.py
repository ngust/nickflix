#!/usr/bin/env python3
"""NickFlix 4.17 test: pause bar (time left), hold-to-seek acceleration (one seek on release, FF/RW media keys, lost
key-up safety), Live TV "Now on" dock + player info card + channel list, search ranking (typos, accents, prefix >
word > contains), search UI (voice key -> native input, recents), Samsung voice-interaction hook (mocked), intro
styles shuffle (no immediate repeat), version 4.17.0.
    Needs tools/mock.py serving a test build with the 4.14 fixtures (tests/run_all.sh does this). Prints PASS / FAIL."""
import json, os, re, time
from playwright.sync_api import sync_playwright
HERE = os.path.dirname(os.path.abspath(__file__))
FAKE = open(os.path.join(HERE, 'fake417.js')).read()
SHOTS = os.environ.get('NF_SHOTS', '/tmp/nf_shots'); os.makedirs(SHOTS, exist_ok=True)
R = {}; fails = []
def chk(name, ok, detail=None):
    R[name] = {'ok': bool(ok), 'detail': detail}
    print(('ok   ' if ok else 'FAIL ') + name, detail if detail is not None else '')
    if not ok: fails.append(name)
with sync_playwright() as p:
    b = p.chromium.launch(executable_path=os.environ.get('CHROME', '/usr/bin/google-chrome')); pg = b.new_page(viewport={'width': 1920, 'height': 1080})
    errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.add_init_script(FAKE); ev = pg.evaluate
    pg.goto('http://localhost:8099/index.html')
    ev('''()=>{localStorage.clear();localStorage.setItem("nf_intro","0");localStorage.setItem("nf_mini","0");localStorage.setItem("nf_profiles",JSON.stringify({list:[{id:"p1",name:"Nick",av:0}],last:"p1",seq:1}));}''')
    pg.reload(); time.sleep(6); pg.keyboard.press('Enter'); time.sleep(3)
    seeks = lambda: [x for x in ev('()=>AVLOG') if x.startswith('seek')]
    sc = lambda: ev('()=>{var e=document.getElementById("nf-scrub");return e?[e.style.display,e.className,e.innerText]:null}')

    # --- A: ramp logic ---
    sim = {h: ev('(h)=>scSimulate(h)', h) for h in (300, 1000, 2000, 4000, 6000)}
    lv = [ev('(h)=>[scLevel(h),scStepFor(h)]', h) for h in (0, 1300, 2600, 4100, 6100)]
    chk('A_levels', [x[1] for x in lv] == [10000, 30000, 60000, 120000, 300000], lv)
    chk('A_tap_10s', sim[300] == 10000, sim)
    half = next(h for h in range(0, 20000, 100) if ev('(h)=>scSimulate(h)', h) >= 1800000)
    chk('A_half_hour_under_7s', half <= 7000, 'hold %d ms skips 30 min' % half)
    chk('A_monotonic', sim[1000] < sim[2000] < sim[4000] < sim[6000], sim)

    # --- B: pause bar ---
    ev('()=>{AVLOG.length=0;playItem({t:"movies",id:777,n:"The Life Aquatic",ext:"mkv"},null,0)}'); time.sleep(5)
    pg.keyboard.press('Enter'); time.sleep(1.2)
    s1 = sc(); chk('B_pause_bar_shown', ev('()=>webapis.avplay.getState()') == 'PAUSED' and s1 and s1[0] == 'block' and 'sc-pz' in s1[1] and 'left' in s1[2] and 'ends' in s1[2], s1)
    pg.screenshot(path=SHOTS + '/v417_pause_bar.png')
    time.sleep(6); chk('B_stays_while_paused', sc()[0] == 'block')
    # --- C: hold to seek while paused: one seek on release, stays paused ---
    ev('()=>{AVLOG.length=0}'); st = ev('()=>webapis.avplay.getCurrentTime()')
    pg.keyboard.down('ArrowRight')
    for i in range(50): ev('()=>window.dispatchEvent(new KeyboardEvent("keydown",{key:"ArrowRight",keyCode:39,repeat:true,bubbles:true}))'); time.sleep(0.1)
    moved = (ev('()=>SC.pos') - st) / 60000.0
    spd = ev('()=>document.querySelector("#nf-scrub .sc-spd").innerText')
    pg.screenshot(path=SHOTS + '/v417_hold_seek.png')
    chk('C_hold_5s_accelerates', moved >= 15, '%.1f min, %r' % (moved, spd))
    chk('C_no_seek_while_held', seeks() == [], seeks())
    pg.keyboard.up('ArrowRight'); time.sleep(1)
    chk('C_one_seek_on_release', len(seeks()) == 1, seeks())
    chk('C_still_paused_bar', ev('()=>[webapis.avplay.getState(),SC.paused]') == ['PAUSED', True] and sc()[0] == 'block')
    pg.keyboard.press('Enter'); time.sleep(0.8)
    chk('B_resume_bar_lingers', ev('()=>webapis.avplay.getState()') == 'PLAYING' and sc()[0] == 'block')
    time.sleep(3.2); chk('B_hides_after_resume', sc()[0] == 'none', sc()[0])
    # --- D: FF media key hold + tap accumulation + lost key-up ---
    ev('()=>{AVLOG.length=0}'); st = ev('()=>webapis.avplay.getCurrentTime()')
    ev('()=>window.dispatchEvent(new KeyboardEvent("keydown",{keyCode:417,bubbles:true}))')
    for i in range(25): ev('()=>window.dispatchEvent(new KeyboardEvent("keydown",{keyCode:417,repeat:true,bubbles:true}))'); time.sleep(0.1)
    ev('()=>window.dispatchEvent(new KeyboardEvent("keyup",{keyCode:417,bubbles:true}))'); time.sleep(0.8)
    s = seeks(); chk('D_ff_hold_one_seek', len(s) == 1 and int(s[0].split()[1]) - st >= 150000, (s, st))
    ev('()=>{AVLOG.length=0}'); time.sleep(0.5); st = ev('()=>webapis.avplay.getCurrentTime()')
    for i in range(3): pg.keyboard.press('ArrowRight'); time.sleep(0.3)
    time.sleep(1.6); s = seeks()
    chk('D_taps_add_up', len(s) == 1 and 28000 <= int(s[0].split()[1]) - st <= 34000, (s, st))
    ev('()=>{AVLOG.length=0}')
    ev('()=>window.dispatchEvent(new KeyboardEvent("keydown",{keyCode:412,bubbles:true}))')
    for i in range(10): ev('()=>window.dispatchEvent(new KeyboardEvent("keydown",{keyCode:412,repeat:true,bubbles:true}))'); time.sleep(0.1)
    time.sleep(2.2)
    chk('D_lost_keyup_stops', len(seeks()) == 1 and ev('()=>[SC.on,SC.down]') == [False, False], seeks())
    pg.keyboard.press('ArrowLeft'); time.sleep(0.2); pg.keyboard.press('Escape'); time.sleep(1)
    chk('D_back_cancels', ev('()=>[P.open,SC.on]') == [True, False])
    ev('()=>closePlayer()'); time.sleep(1.5)

    # --- E: Live TV dock / info card / channel list ---
    ev('()=>{V.navIdx=TAB_VIEWS.indexOf("live"); selectTab("live", true)}'); time.sleep(4)
    ev('()=>{for(var i=0;i<V.rows.length;i++){var r=V.rows[i]; if(r.items&&r.items[0]&&r.items[0].t==="live"&&r.items[0].id!=null){V.zone="rows";V.r=i;r.col=1;applyFocus();break;}}}'); time.sleep(3)
    dock = ev('()=>{var d=document.getElementById("lv-dock");return d?[d.className,d.innerText]:null}')
    chk('E_dock_now_next', dock and 'hidden' not in dock[0] and 'LIVE' in dock[1] and 'UP NEXT' in dock[1] and 'left' in dock[1] and re.search(r'\d:\d\d [AP]M', dock[1]), dock)
    pg.screenshot(path=SHOTS + '/v417_live_dock.png')
    ev('()=>{V.zone="nav";applyFocus()}'); time.sleep(0.3)
    chk('E_dock_hides_off_channel', 'hidden' in ev('()=>document.getElementById("lv-dock").className'))
    ev('()=>{for(var i=0;i<V.rows.length;i++){var r=V.rows[i]; if(r.items&&r.items[0]&&r.items[0].t==="live"&&r.items[0].id!=null){V.zone="rows";V.r=i;r.col=1;applyFocus();activate(r.items[1],r.items,1);break;}}}'); time.sleep(4)
    card = ev('()=>{var c=document.getElementById("osd-live");return [c.style.display,c.innerText,document.getElementById("osd").className]}')
    chk('E_player_card', card[0] != 'none' and 'LIVE' in card[1] and '/' in card[1] and 'lvmode' in card[2], card)
    chk('E_dock_hidden_in_player', ev('()=>getComputedStyle(document.getElementById("lv-dock")).display') == 'none')
    pg.screenshot(path=SHOTS + '/v417_live_card.png')
    ev('()=>{AVLOG.length=0}'); name0 = ev('()=>P.item.n'); idx0 = ev('()=>P.idx')
    pg.keyboard.press('ArrowLeft'); time.sleep(1.2)
    chk('E_panel_opens', ev('()=>LV.panel.className') == 'open' and 'WATCHING' in ev('()=>LV.panel.innerText'))
    pg.screenshot(path=SHOTS + '/v417_live_panel.png')
    pg.keyboard.press('ArrowDown'); time.sleep(0.2); pg.keyboard.press('ArrowDown'); time.sleep(0.2); pg.keyboard.press('Enter'); time.sleep(3)
    log = ev('()=>AVLOG.slice()'); opens = [x for x in log if x.startswith('open')]
    chk('E_panel_tunes_one_connection', ev('()=>P.idx') == idx0 + 2 and len(opens) == 1 and log.index(opens[0]) > log.index('close'), log)
    pg.keyboard.press('ArrowLeft'); time.sleep(0.5); pg.keyboard.press('Escape'); time.sleep(0.5)
    chk('E_back_closes_panel_only', ev('()=>[P.open, LV.panel.className]') == [True, ''])
    ev('()=>closePlayer()'); time.sleep(1.5)

    # --- F: search ranking ---
    rk = ev("""()=>{var L=["Breaking Bad","Bad Boys","Breaking Away","Amélie","Spider-Man: No Way Home","Star Wars","Lone Star","Dark Stars","Rockstar","CA| CBC NEWS HD","The Office (US)","Mission: Impossible"].map(function(n){return {n:n}});
      function top(q){return sRank(L,q).map(function(x){return x[1].n})}
      return {bb:top("breking bad"),am:top("amelie"),sp:top("spiderman"),st:top("star"),cbc:top("cbc news"),off:top("the ofice"),mi:top("mision imposible"),no:top("zzzz")}}""")
    chk('F_typo', rk['bb'][:1] == ['Breaking Bad'] and rk['off'][:1] == ['The Office (US)'] and rk['mi'][:1] == ['Mission: Impossible'], rk)
    chk('F_accents', rk['am'][:1] == ['Amélie'], rk['am'])
    chk('F_punct_compact', rk['sp'][:1] == ['Spider-Man: No Way Home'], rk['sp'])
    chk('F_prefix_word_contains_order', rk['st'] == ['Star Wars', 'Lone Star', 'Dark Stars', 'Rockstar'] or rk['st'] == ['Star Wars', 'Dark Stars', 'Lone Star', 'Rockstar'], rk['st'])
    chk('F_channel_prefix_ignored', rk['cbc'][:1] == ['CA| CBC NEWS HD'] and ev('()=>stitle("CA| CBC NEWS HD")') == 'cbc news', rk['cbc'])
    chk('F_no_false_hits', rk['no'] == [], rk['no'])
    # --- G: search UI ---
    ev('()=>{V.navIdx=TAB_VIEWS.indexOf("search"); selectTab("search", true)}'); time.sleep(8)
    for ch in 'breking': pg.keyboard.press(ch); time.sleep(0.05)
    time.sleep(1)
    res = ev('()=>S.res.map(function(r){return [r.el.querySelector(".rtitle").textContent, r.items.map(function(i){return i.n})]})')
    chk('G_grouped_typo_results', any('Breaking Bad' in r[1] for r in res), res)
    pg.screenshot(path=SHOTS + '/v417_search.png')
    chk('G_voice_key_top', ev('()=>S.kln.lines[0].items[0].textContent').find('Voice') >= 0)
    ev('()=>{S.pane="kbd";S.kln.li=0;S.kln.ci=0;searchFocus()}'); time.sleep(0.3); pg.keyboard.press('Enter'); time.sleep(0.5)
    chk('G_voice_opens_native_input', ev('()=>document.activeElement.id') == 'search-inp')
    pg.keyboard.press('Control+a'); pg.keyboard.type('the office'); time.sleep(0.8)
    chk('G_input_drives_search', ev('()=>S.q') == 'the office' and ev('()=>S.res.length') >= 1)
    pg.keyboard.press('Escape'); time.sleep(0.8)
    chk('G_ime_done_goes_to_results', ev('()=>[document.activeElement.tagName,S.pane,V.zone]') == ['BODY', 'res', 'search'])
    pg.keyboard.press('Enter'); time.sleep(1.5); pg.keyboard.press('Escape'); time.sleep(1)
    chk('G_recent_saved', ev('()=>sRecent()')[:1] == ['the office'], ev('()=>sRecent()'))
    ev('()=>{if(D.open)closeDetails(); S.q="";renderQ();runSearch();}'); time.sleep(0.5)
    chk('G_recent_chips', ev('()=>S.res.length&&!!S.res[0].chips&&S.res[0].items[0]') == 'the office')
    pg.screenshot(path=SHOTS + '/v417_search_recent.png')
    # --- H: voice interaction (mocked webapis.voiceinteraction) ---
    chk('H_vi_registered', ev('()=>[SR.vi, VI.listen>0, typeof VI.cb.ontitleselection, typeof VI.cb.onsearch]') == ['on', True, 'function', 'function'])
    ev('()=>{V.navIdx=TAB_VIEWS.indexOf("movies"); selectTab("movies", true)}'); time.sleep(2)
    vf = ev('()=>[VI.cb.ontitleselection("breaking bad"), V.view, S.q, S.pane, VI.cb.onupdatestate()]')
    chk('H_voice_title_fills_search', vf == [True, 'search', 'breaking bad', 'res', 'Search'], vf)

    # --- I: intro styles ---
    ev('()=>localStorage.removeItem("nf_intro_v")')
    pk = ev('()=>{var out=[],last=null,rep=0;for(var i=0;i<300;i++){var v=introPick();if(v===last)rep++;last=v;out.push(v)}var c={};out.forEach(function(v){c[v]=(c[v]||0)+1});return [rep,c]}')
    chk('I_shuffle_no_repeat_all_used', pk[0] == 0 and len(pk[1]) == 6, pk)
    ev('()=>localStorage.setItem("nf_intro_style","neon")'); chk('I_pin_style', ev('()=>introPick()') == 'neon'); ev('()=>localStorage.removeItem("nf_intro_style")')
    built = {}
    for v in ['tunnel', 'stripes', 'neon', 'warp', 'glitch', 'embers']:
        ev('(v)=>{var o=document.getElementById("intro"); if(o)o.remove(); NFI.on=false; playIntro({force:true,silent:true,noEnd:true,variant:v})}', v)
        time.sleep(1.0); pg.screenshot(path=SHOTS + '/v417_intro_%s.png' % v)
        built[v] = ev('()=>{var o=document.getElementById("intro");return o?[o.className,o.querySelectorAll("*").length]:null}')
        ev('()=>introEnd(true)'); time.sleep(0.4)
    chk('I_all_styles_build', all(built[v] and ('v-' + v) in built[v][0] and built[v][1] > 4 for v in built), built)
    ev('()=>{localStorage.setItem("nf_intro","0")}'); ev('()=>playIntro()'); chk('I_toggle_off_respected', 'disabled' in (ev('()=>localStorage.getItem("nf_intro_last")') or ''))
    # --- J: version ---
    chk('J_version_about', 'NickFlix 4.17.0' in open(os.path.join(HERE, '..', 'app', 'js', 'screens.js')).read())
    xml = open(os.path.join(HERE, '..', 'app', 'config.xml')).read()
    chk('J_config_version_privilege', 'version="4.17.0"' in xml and 'developer.samsung.com/privilege/voicecontrol' in xml)
    chk('Z_no_page_errors', not errs, errs[:5])
    b.close()
print(json.dumps(R, indent=1, default=str)[:3000])
print('FAIL ' + ', '.join(fails) if fails else 'PASS')
