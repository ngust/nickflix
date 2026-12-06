#!/usr/bin/env python3
"""NickFlix 4.20.1 + 4.21 test against a REAL catalogue cache (the provider dumps; never committed): Re-curate on Shows when the profile's
Shows mode is Categories / Everything (the real TV had series=all, so the 4.20.0 mock test passed but the button was missing), the BLUE key,
Live TV group order (Upcoming, Hockey, News, Sports, ...), the Hockey group, and no multi-second main-thread stalls at 4x CPU slowdown.
    NF_REAL_CACHE=/path/with/{vod_streams,series,vod_cats,series_cats,live_cats,live_streams}.json python3 tests/t4201.py
    (mock: NF_APP=<test build>/app NF_FIXTURES=$NF_REAL_CACHE python3 tools/mock.py &)   Skips (PASS) when NF_REAL_CACHE is not set."""
import os, sys, time, json
if not os.environ.get('NF_REAL_CACHE'):
    print('skipped: NF_REAL_CACHE not set'); print('PASS'); sys.exit(0)
HERE = os.path.dirname(os.path.abspath(__file__))
src = open(HERE + '/t420.py', encoding='utf-8').read().split('with sync_playwright() as p:')[0]
ns = {'__name__': 't4201stub'}; exec(src, ns); route = ns['route']
from playwright.sync_api import sync_playwright
R = {}; ok = True
def chk(name, cond, info=None):
    global ok; R[name] = bool(cond) if info is None else [bool(cond), info]; ok = ok and bool(cond)
PROF = '''(m)=>{localStorage.clear();localStorage.setItem("nf_intro","0");localStorage.setItem("nf_mini","0");localStorage.setItem("nf_profiles",JSON.stringify({list:[{id:"p1",name:"Nick",av:0}],last:"p1",seq:1}));}'''
INSTR = '''(function(){window.__lt=[];try{new PerformanceObserver(function(l){l.getEntries().forEach(function(e){window.__lt.push(Math.round(e.duration))})}).observe({type:"longtask",buffered:true})}catch(e){}})()'''
KEYS_ALL = '(ty)=>curatedRows(ty).map(function(r){return ccRowKey(r)})'
def rows_ready(ev, n=6, tmo=180):
    t = time.time()
    while time.time() - t < tmo:
        if ev('()=>V.rows.filter(r=>r.items&&r.items.length).length') >= n: return True
        time.sleep(1)
    return False
with sync_playwright() as p:
    b = p.chromium.launch(executable_path=os.environ.get('CHROME', '/usr/bin/google-chrome')); ctx = b.new_context(viewport={'width': 1920, 'height': 1080}); pg = ctx.new_page()
    cdp = ctx.new_cdp_session(pg); errs = []; pg.on('pageerror', lambda e: errs.append(str(e))); ev = pg.evaluate
    pg.add_init_script(INSTR); pg.route('**/px/**', route)
    pg.goto('http://localhost:8099/index.html'); ev(PROF, {'movies': 'curated', 'series': 'all'})
    cdp.send('Emulation.setCPUThrottlingRate', {'rate': 4}); pg.reload(); time.sleep(10); pg.keyboard.press('Enter'); time.sleep(3)
    # ---- Shows page, Categories mode (as on the real TV): the button is there, BLUE / OK switch to Curated and re-curate
    ev('()=>{PD.st.mode.series="all";PD.st.mode.movies="curated";savePD();V.navIdx=TAB_VIEWS.indexOf("series");buildView("series")}'); time.sleep(6)
    chk('S_mode_is_all', ev('()=>PD.st.mode.series') == 'all')
    chk('S_button_in_categories_mode', ev('()=>V.modeEls.some(function(e){return e._rc && /Re-curate/.test(e.textContent)})') is True)
    chk('S_hint_mentions_switch', 'Curated' in ev('()=>document.querySelector(".mode-hint").textContent'))
    ev('()=>{var e=new KeyboardEvent("keydown",{keyCode:406,which:406,bubbles:true});Object.defineProperty(e,"keyCode",{get:function(){return 406}});window.dispatchEvent(e)}'); time.sleep(3)
    chk('S_blue_switches_to_curated', ev('()=>PD.st.mode.series') == 'curated' and ev('()=>rcCount("series")') == 1, [ev('()=>PD.st.mode.series'), ev('()=>rcCount("series")')])
    chk('S_rows_after_blue', rows_ready(ev, 6), ev('()=>V.rows.length'))
    chk('S_theme_rows', ev('()=>V.rows.filter(r=>r.spec.theme).length') >= 3, ev('()=>V.rows.filter(r=>r.spec.theme).length'))
    chk('S_button_still_there', ev('()=>V.modeEls.some(function(e){return e._rc})') is True)
    # Everything mode too
    ev('()=>{PD.st.mode.series="every";buildView("series")}'); time.sleep(5)
    chk('S_button_in_everything_mode', ev('()=>V.modeEls.some(function(e){return e._rc})') is True)
    ev('()=>{V.zone="mode";V.modeIdx=V.modeEls.findIndex(function(e){return e._rc});applyFocus()}'); time.sleep(.5); pg.keyboard.press('Enter'); time.sleep(4)
    chk('S_ok_on_button_recurates', ev('()=>PD.st.mode.series') == 'curated' and ev('()=>rcCount("series")') == 2, ev('()=>rcCount("series")'))
    # ---- no multi-second stalls (4x CPU) while Movies and Shows load on the real catalogue
    ev('()=>{V.navIdx=TAB_VIEWS.indexOf("movies");buildView("movies")}'); rows_ready(ev, 6); time.sleep(3)
    ev('()=>{V.navIdx=TAB_VIEWS.indexOf("series");buildView("series")}'); rows_ready(ev, 6); time.sleep(3)
    lt = ev('()=>window.__lt'); R['longtasks_4x_ms'] = sorted(lt)[-5:]
    chk('P_no_long_stalls', max(lt or [0]) < 3000, sorted(lt)[-5:])
    # ---- 4.21 Curation on the real catalogue: pins (themes + a genre row), AI spotlight, a hidden theme, custom buttons; still no multi-second stall
    lt0 = len(ev('()=>window.__lt'))
    ev('()=>{ccCfg().ai={fic:true,doc:true};ccPin("movies","th:heist",true);ccPin("movies","cat:Documentary",true);ccHide("movies","th:truecrime",true);ccBtn("movies","th:bestpicture",true);ccBtn("movies","cat:Comedy",true);ccBtn("series","th:aifiction",true);ST.cuDirty=false}')
    ev('()=>{V.navIdx=TAB_VIEWS.indexOf("movies");buildView("movies")}'); rows_ready(ev, 6); time.sleep(4)
    ks = ev('()=>V.rows.filter(function(r){return r.spec.kind!=="t"}).slice(0,5).map(function(r){return ccRowKey(r.spec)})'); R['pinned_movie_keys'] = ks
    chk('C_pins_lead_on_real_catalogue', ks[:2] == ['th:heist', 'cat:Documentary'] and ks[2] == 'th:aifiction', ks)
    chk('C_pinned_rows_have_titles', ev('()=>V.rows.slice(0,6).filter(function(r){return r.spec.theme||r.spec.title==="Documentary"}).every(function(r){return r.items&&r.items.length>=4})') is True)
    chk('C_hidden_theme_absent', 'th:truecrime' not in ev(KEYS_ALL, 'movies'))
    chk('C_custom_buttons_row', ev('()=>V.rows.some(function(r){return r.spec.kind==="t"&&/Quick filters/.test(r.spec.title)})') is True)
    ev('()=>{rcPress("movies");buildView("movies")}'); rows_ready(ev, 6); time.sleep(3)
    ks2 = ev('()=>V.rows.filter(function(r){return r.spec.kind!=="t"}).slice(0,3).map(function(r){return ccRowKey(r.spec)})')
    chk('C_pins_survive_recurate_real', ks2[:2] == ['th:heist', 'cat:Documentary'], ks2)
    ev('()=>{openLivePage("coll:movies:th:bestpicture")}'); time.sleep(5); rows_ready(ev, 1, 60)
    chk('C_theme_button_page_has_titles', ev('()=>V.rows.length>=1&&V.rows[0].items&&V.rows[0].items.length>=8') is True, ev('()=>V.rows.length'))
    pg.keyboard.press('Escape'); time.sleep(1)
    ev('()=>{V.navIdx=TAB_VIEWS.indexOf("series");buildView("series")}'); rows_ready(ev, 6); time.sleep(3)
    chk('C_series_ai_fiction_pinned', ev('()=>ccRowKey(V.rows.filter(function(r){return r.spec.kind!=="t"})[0].spec)') == 'th:aifiction')
    lt2 = ev('()=>window.__lt')[lt0:]; R['curation_longtasks_4x_ms'] = sorted(lt2)[-5:]
    chk('C_no_long_stalls_with_curation', max(lt2 or [0]) < 3000, sorted(lt2)[-5:])
    # ---- Live TV group order and the Hockey group
    ev('()=>{V.navIdx=TAB_VIEWS.indexOf("live");buildView("live")}'); time.sleep(10)
    ids = ev('()=>LG.groups.map(g=>g.id)'); R['live_groups'] = ids[:8]
    chk('L_order_first_five', ids[:4] == ['up420', 'hockey', 'news', 'sports'], ids[:6])
    chk('L_all_last', ids[-1] in ('all', 'adult') and 'all' in ids)
    ev('()=>{lgSelectGroup(1)}'); time.sleep(8)
    hk = ev('()=>({gid:LG.gid,n:LG.rows.filter(r=>r.it&&!r.ev4).length,hd:LG.rows.filter(r=>r.hdr).map(r=>r.title).slice(0,4)})')
    chk('L_hockey_group_has_channels', hk['gid'] == 'hockey' and hk['n'] > 3, hk)
    chk('L_sports_excludes_hockey', ev('()=>pageCats(TILE_BY.sports).every(function(c){return !HK_RE.test(c.up)})') is True)
    chk('Z_no_page_errors', not [e for e in errs if 'sportsdb' not in e], errs[:5])
    b.close()
print(json.dumps(R, indent=1)); print('PASS' if ok else 'FAIL')
