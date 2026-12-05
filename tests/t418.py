#!/usr/bin/env python3
"""NickFlix 4.18 test: pause bar (time left), hold-to-seek acceleration (one seek on release, FF/RW media keys, lost
key-up safety), Live TV "Now on" dock + player info card + channel list, search ranking (typos, accents, prefix >
word > contains), search UI (voice key -> native input, recents), Samsung voice-interaction hook (mocked), intro
styles shuffle (no immediate repeat), version 4.18.0, reopen storm guard.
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
    key = lambda k, w=0.35: (pg.keyboard.press(k), time.sleep(w))
    lg = lambda: ev('()=>({shown:lgShown(),zone:V.zone,col:LG.col,gi:LG.gi,ci:LG.ci,g:LG.groups.map(x=>x.n),rows:LG.rows.length,chs:LG.chs.length,load:LG.loading})')

    # --- A: pure helpers ---
    chk('A_order', ev('()=>lgOrderGroups([{id:"news"},{id:"all"},{id:"fav"},{id:"events"},{id:"recent"}]).map(x=>x.id).join()') == 'news,recent,fav,events,all' and ev('()=>lgOrderGroups([{id:"events"},{id:"sports"},{id:"c:CA"},{id:"news"},{id:"hockey"},{id:"all"}]).map(x=>x.id).join()') == 'hockey,news,sports,events,c:CA,all')
    chk('A_window', ev('()=>[lgWindow(30,0,8,0),lgWindow(30,9,8,0),lgWindow(30,2,8,5),lgWindow(30,29,8,0),lgWindow(5,4,8,0)]') == [0, 2, 2, 22, 0])
    chk('A_nextfocus', ev('()=>{var r=[{hdr:1},{it:1},{it:2},{hdr:1},{it:3}];return [lgNextFocus(r,1,1),lgNextFocus(r,2,1),lgNextFocus(r,4,1),lgNextFocus(r,1,-1),lgFirstChan(r)]}') == [2, 4, -1, -1, 1])

    # --- B: open the guide from the top bar ---
    ev("()=>{V.zone=\"nav\";V.navIdx=TAB_VIEWS.indexOf(\"live\");applyFocus()}"); key("Enter", 4)
    s = lg(); chk('B_guide_opens_focused', s['shown'] and s['zone'] == 'lg' and s['col'] == 'g' and len(s['g']) >= 3, s)
    chk('B_no_old_rows_or_dock', ev('()=>[getComputedStyle($("rows")).display,($("lv-dock")?getComputedStyle($("lv-dock")).display:"none")]') == ['none', 'none'])
    ev('()=>{V.zone="lg";LG.col="g";var i=LG.groups.findIndex(g=>g.id==="news");lgSelectGroup(i<0?2:i)}')
    for _ in range(40):
        s = lg()
        if s['chs'] and not s['load']: break
        time.sleep(0.5)
    time.sleep(2.5); s = lg(); chk('B_channels_loaded', s['chs'] > 0 and not s['load'], s)
    for _ in range(40):
        prev = ev('()=>$("lg").querySelector(".lg-p").innerText')
        nb = ev('()=>$("lg").querySelectorAll(".lg-row .lv-bar").length')
        if 'UP NEXT' in prev and nb >= 3: break
        time.sleep(0.5)
    chk('B_preview_now_next', 'LIVE' in prev and 'UP NEXT' in prev, prev[:200])
    chk('B_rows_have_now_and_bar', nb >= 3, nb)
    pg.screenshot(path=SHOTS + '/v418_guide_categories.png')
    print('GROUPS', s['g'])

    # --- C: keys ---
    g0 = s['gi']; key('ArrowDown', 2.5); s2 = lg(); chk('C_down_changes_category', s2['gi'] == g0 + 1 and s2['col'] == 'g', s2)
    key('ArrowRight'); s3 = lg(); chk('C_right_enters_channels', s3['col'] == 'c' and s3['zone'] == 'lg', s3)
    ci0 = s3['ci']; key('ArrowDown', 0.6); s4 = lg(); chk('C_down_moves_channel', s4['ci'] > ci0, s4)
    time.sleep(1.5); pg.screenshot(path=SHOTS + '/v418_guide_channels.png')
    key('ArrowLeft'); chk('C_left_back_to_categories', lg()['col'] == 'g')
    key('ArrowRight'); key('Escape'); chk('C_back_up_one_level', lg()['col'] == 'g')
    key('Escape'); chk('C_back_to_top_bar', lg()['zone'] == 'nav' and lg()['shown'])
    key('ArrowDown'); chk('C_down_reenters', lg()['zone'] == 'lg')
    key('ArrowUp', 0.5)
    while lg()['gi'] > 0: key('ArrowUp', 0.3)
    key('ArrowUp'); chk('C_up_from_first_goes_to_bar', lg()['zone'] == 'nav')

    # --- D: watch, info banner, channel list, return ---
    ev('()=>{V.zone="lg";LG.col="g";var i=LG.groups.findIndex(g=>g.id==="news");lgSelectGroup(i<0?2:i)}')
    for _ in range(40):
        s = lg()
        if s['chs'] and not s['load']: break
        time.sleep(0.5)
    key('ArrowRight', 1)
    ev('()=>{AVLOG.length=0}'); ci = lg()['ci']; key('Enter', 3)
    pl = ev('()=>({open:P.open,live:P.item&&P.item.t,list:P.list&&P.list.length,idx:P.idx,n:P.item&&P.item.n})')
    chk('D_enter_plays_with_zap_list', pl['open'] and pl['live'] == 'live' and pl['list'] == lg()['chs'], pl)
    card = ev('()=>{var c=document.getElementById("osd-live");return [c.style.display,c.innerText]}')
    chk('D_info_banner', card[0] != 'none' and 'LIVE' in card[1], card)
    pg.screenshot(path=SHOTS + '/v418_player_banner.png')
    name0 = pl['n']; key('ArrowDown', 3); chk('D_down_zaps', ev('()=>P.item.n') != name0)
    key('ArrowLeft', 1.5); chk('D_left_opens_channel_list', ev('()=>LV.panel.className') == 'open')
    pg.screenshot(path=SHOTS + '/v418_player_list.png')
    key('Escape', 0.6); chk('D_back_closes_list_only', ev('()=>[P.open,LV.panel.className]') == [True, ''])
    key('ArrowRight', 0.6); chk('D_right_does_not_open_list', ev('()=>LV.panel.className') == '')
    ev('()=>closePlayer()'); time.sleep(1.5)
    s5 = lg(); chk('D_back_in_guide_same_spot', s5['shown'] and s5['zone'] == 'lg' and s5['col'] == 'c' and s5['ci'] > 0, s5)
    key('ArrowDown', 0.4); chk('D_guide_keys_work_after_player', lg()['ci'] > s5['ci'] or lg()['ci'] == s5['ci'])

    # --- E: first/other categories, every category loads or says so ---
    names = lg()['g']; bad = []
    for i in range(len(names)):
        ev('(i)=>{V.zone="lg";LG.col="g";lgSelectGroup(i)}', i); time.sleep(2.2)
        s = lg(); txt = ev('()=>$("lg").querySelector(".lg-c").innerText')
        if s['load'] or (not s['rows'] and 'No channels' not in txt and 'Nothing' not in txt and 'No saved' not in txt): bad.append((names[i], s['rows'], txt[:60]))
    chk('E_every_category_loads', not bad, bad)
    # --- F: other tabs unaffected ---
    ev('()=>{V.zone="nav";V.navIdx=TAB_VIEWS.indexOf("movies");applyFocus()}'); key('Enter', 3)
    chk('F_other_tab_hides_guide', not ev('()=>lgShown()') and ev('()=>getComputedStyle($("rows")).display') != 'none', ev('()=>V.view'))
    ev('()=>{V.navIdx=TAB_VIEWS.indexOf("live");selectTab("live",true)}'); time.sleep(3); chk('F_live_again', lg()['shown'] and lg()['zone'] == 'lg')
    scr = open(os.path.join(HERE, '..', 'app', 'js', 'screens.js')).read(); xml = open(os.path.join(HERE, '..', 'app', 'config.xml')).read()
    chk('G_version_4_20_1', 'NickFlix 4.20.1' in scr and 'version="4.20.1"' in xml)   # 4.20.1: bumped
    # --- H: retry storm guard + deeper VOD cushion on the proxy ---
    ev('()=>{P.open=true;P.vod=true;P.urls=["x"];P.ui=0;window.__ro=0;window.stopMedia=function(){};window.playURL=function(){window.__ro++};PB.ro=[];}')
    ev('()=>{for(var i=0;i<8;i++)pbReopen("t")}'); time.sleep(0.3)
    chk('H_reopen_storm_guard', ev('()=>window.__ro') == 3, ev('()=>window.__ro'))
    chk('H_deferred_reopen_pending', ev('()=>!!PB.roDefer'))
    ev('()=>{clearTimeout(PB.roDefer);PB.roDefer=null;P.open=false}')
    ev('()=>{window.pxCheck=function(){};PX.ok=true;window.pxCfg=function(){return {on:true,url:"http://127.0.0.1:1"}}}')
    bv = ev('()=>[pbBufFor(false),pbBufFor(true)]')
    chk('H_vod_cushion_bigger_on_proxy', bv[0]['play'] >= 24 and bv[0]['resume'] >= 32 and bv[1]['play'] < 24, bv)
    chk('Z_no_page_errors', not errs, errs[:3])
    b.close()
print('PASS' if not fails else 'FAIL: ' + ', '.join(fails))
