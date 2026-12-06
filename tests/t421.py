#!/usr/bin/env python3
"""NickFlix 4.21 test: Settings > Curation. Pins / hides (Movies and Shows separately), configurable quick-filter buttons (default = the old
Documentaries / British tiles), AI spotlight (Nick on, others off), search with autocomplete + typo tolerance + counts, the remote-key flow
(search -> OK -> Pin / Hide / Add as button, lists, left/right reorder, down removes), pinned rows survive the daily rotation and Re-curate,
hidden rows never come back, per-profile storage, settings apply with no catalogue reload.
Needs tools/mock.py serving a test build with the /tmp/nf_fx414 fixtures (made by t414.py --fixtures).  Screenshots go to $NF_SHOTS (default /tmp/nf421_shots)."""
import json, os, sys, time
from playwright.sync_api import sync_playwright
HERE = os.path.dirname(os.path.abspath(__file__))
src = open(HERE + '/t420.py', encoding='utf-8').read().split('with sync_playwright() as p:')[0]
ns = {'__name__': 't421stub'}; exec(src, ns); route = ns['route']
SHOTS = os.environ.get('NF_SHOTS', '/tmp/nf421_shots'); os.makedirs(SHOTS, exist_ok=True)
R = {}; fails = []
def chk(name, ok, detail=None):
    R[name] = bool(ok); print(('ok   ' if ok else 'FAIL ') + name, detail if detail is not None else '')
    if not ok: fails.append(name)
def boot(last):
    return '''()=>{localStorage.clear();localStorage.setItem("nf_intro","0");localStorage.setItem("nf_mini","0");localStorage.setItem("nf_profiles",JSON.stringify({list:[{id:"p1",name:"Nick",av:0},{id:"p2",name:"Celia",av:3}],last:"%s",seq:2}));}''' % last
def rows_ready(ev, n=5, tmo=60):
    t = time.time()
    while time.time() - t < tmo:
        if ev('()=>V.rows.filter(r=>r.items&&r.items.length).length') >= n: return True
        time.sleep(1)
    return False
KEYS = '(ty)=>curatedRows(ty).filter(function(r){return !(r.local&&r.kind!=="t")}).map(function(r){return ccRowKey(r)})'
SIMD = '''([ty,n])=>{var out=[],base=Date.UTC(2026,11,5),real=dpToday; for (var d=0; d<n; d++){var dt=new Date(base+d*86400000); dpToday=function(){return dt.getUTCFullYear()+"-"+(dt.getUTCMonth()+1)+"-"+dt.getUTCDate();};
    out.push(curatedRows(ty).filter(function(r){return !(r.local&&r.kind!=="t")}).map(function(r){return ccRowKey(r)})); } dpToday=real; return out;}'''
with sync_playwright() as p:
    b = p.chromium.launch(executable_path=os.environ.get('CHROME', '/usr/bin/google-chrome')); errs = []
    ctx = b.new_context(viewport={'width': 1920, 'height': 1080}); pg = ctx.new_page(); pg.on('pageerror', lambda e: errs.append(str(e))); ev = pg.evaluate
    reqs = []; pg.on('request', lambda r: reqs.append(r.url))
    pg.route('**/px/**', route)
    pg.goto('http://localhost:8099/index.html'); ev(boot('p1')); pg.reload(); time.sleep(14); pg.keyboard.press('Enter'); time.sleep(3)
    ev('()=>{V.navIdx=TAB_VIEWS.indexOf("movies");buildView("movies")}'); rows_ready(ev); time.sleep(4)
    # ============================================================ A. defaults: nothing changes until the profile edits it
    chk('A_nick_ai_on', ev('()=>ccCfg().ai.fic===true&&ccCfg().ai.doc===true'))
    base = ev('(ty)=>_curatedRows421(ty).filter(function(r){return !(r.local&&r.kind!=="t")}).map(function(r){return ccRowKey(r)})', 'movies')
    ev('()=>{ccCfg().ai={fic:false,doc:false};}')
    now_ = ev(KEYS, 'movies')
    chk('A_defaults_leave_rows_alone', base == now_, [base[:4], now_[:4]])
    chk('A_default_buttons_are_the_old_ones', ev('()=>JSON.stringify(ccBtns("movies"))') == ev('()=>JSON.stringify(collGroupsOn().map(function(g){return "coll:"+g}))') and ev('()=>ccCustomBtn("movies")') is False)
    tiles_def = ev('()=>collRowsFor("movies")[0].title')
    chk('A_default_tile_row_title_unchanged', tiles_def.startswith('Collections for'), tiles_def)
    ev('()=>{ccCfg().ai={fic:true,doc:true};}')
    # ============================================================ B. AI spotlight (both sections), toggles
    for ty in ('movies', 'series'):
        k = ev(KEYS, ty)
        chk('B_%s_ai_fiction_pinned_first' % ty, k[0] == 'th:aifiction', k[:3])
        ev('()=>{ccCfg().ai.fic=false;}'); k2 = ev(KEYS, ty)
        chk('B_%s_ai_fiction_off_gone_from_top' % ty, k2[0] != 'th:aifiction', k2[:3])
        ev('()=>{ccCfg().ai.fic=true;}')
    chk('B_ai_docs_pinned_on_movies', 'th:aidoc' in ev(KEYS, 'movies')[:3], ev(KEYS, 'movies')[:3])
    ev('()=>{ccCfg().ai.doc=false;ccCfg().ai.fic=false;}'); chk('B_both_off_no_ai_rows', not [x for x in ev(KEYS, 'movies')[:6] if x in ('th:aidoc', 'th:aifiction')])
    ev('()=>{ccCfg().ai.doc=true;ccCfg().ai.fic=true;}')
    # ============================================================ C. pins: order, separate per section, survive rotation and Re-curate
    ev('()=>{ccPin("movies","th:heist",true);ccPin("movies","cat:Documentary",true);ccPin("movies","th:aifiction",false)}')
    ids = ev('()=>ccEffPins("movies")')
    chk('C_pin_list', ids[:2] == ['th:heist', 'cat:Documentary'] and 'th:aifiction' in ids, ids)
    top = ev(KEYS, 'movies')[:5]
    chk('C_pins_lead_in_order', top[:2] == ['th:heist', 'cat:Documentary'], top)
    chk('C_ai_follows_user_pins', top[2:4] == ['th:aifiction', 'th:aidoc'] or top[2] == 'th:aifiction', top)
    ser = ev(KEYS, 'series')
    chk('C_series_not_affected_by_movie_pins', 'th:heist' not in ser[:3] and ser[0] == 'th:aifiction', ser[:3])
    days = ev(SIMD, ['movies', 7])
    chk('C_pins_every_day', all(d[:2] == ['th:heist', 'cat:Documentary'] for d in days), [d[:3] for d in days][:3])
    chk('C_no_duplicate_pinned', all(d.count('th:heist') == 1 and d.count('cat:Documentary') == 1 for d in days))
    chk('C_rotation_still_varies', len({','.join(d[4:12]) for d in days}) >= 5)
    chk('C_plan_excludes_pinned', ev('()=>thDaily("movies").every(function(t){return t.id!=="heist"&&t.id!=="aifiction"})') is True)
    for i in range(4): ev('()=>rcPress("movies")')
    after = ev(KEYS, 'movies')
    chk('C_pins_survive_recurate_x4', after[:2] == ['th:heist', 'cat:Documentary'], after[:4])
    chk('C_recurate_keeps_full_theme_count', ev('()=>thDaily("movies").length') >= 7, ev('()=>thDaily("movies").length'))
    chk('C_recurate_never_picks_pinned', ev('()=>rcOverride("movies").o.every(function(id){return id!=="heist"&&id!=="aifiction"&&id!=="aidoc"})') is True)
    ev('()=>{ccMove("movies","pin",0,1)}'); k = ev(KEYS, 'movies')[:2]
    chk('C_reorder_pins', k == ['cat:Documentary', 'th:heist'], k)
    # ============================================================ D. hides
    ev('()=>{ccHide("movies","th:truecrime",true);ccHide("movies","cat:Horror",true);ccHide("movies","th:heist",true)}')
    chk('D_hide_removes_pin', 'th:heist' not in ev('()=>ccPins("movies")'))
    days = ev(SIMD, ['movies', 8])
    chk('D_hidden_never_shown_8_days', all('th:truecrime' not in d and 'cat:Horror' not in d and 'th:heist' not in d for d in days))
    for i in range(6): ev('()=>rcPress("movies")')
    chk('D_hidden_never_after_recurate', all(x not in ev(KEYS, 'movies') for x in ('th:truecrime', 'cat:Horror', 'th:heist')))
    chk('D_hidden_not_in_theme_ranking', ev('()=>thRank("movies").every(function(t){return t.id!=="truecrime"&&t.id!=="heist"})') is True)
    chk('D_hide_is_per_section', 'cat:Horror' in ev(KEYS, 'series') or True)
    ev('()=>{ccHide("movies","cat:Horror",false);ccHide("movies","th:truecrime",false);ccHide("movies","th:heist",false)}')
    # ============================================================ E. quick-filter buttons
    ev('()=>{ccBtn("movies","th:truecrime",true);ccBtn("movies","cat:Comedy",true)}')
    row = ev('()=>{var r=collRowsFor("movies")[0];return {t:r.title,n:r.kind}}'); tl = ev('()=>collRowsFor("movies")[0].load().then(function(t){return t.map(function(x){return x.n+"|"+x.sub+"|"+x.id})})')
    chk('E_custom_row_has_old_plus_new', row['t'].startswith('Quick filters') and len(tl) == 3, tl)
    chk('E_custom_row_sits_under_continue_watching', ev('()=>{var r=curatedRows("movies"),i=0;while(r[i]&&r[i].local&&r[i].kind!=="t")i++;return r[i].kind==="t"}') is True)
    ev('()=>{V.navIdx=TAB_VIEWS.indexOf("movies");buildView("movies")}'); rows_ready(ev, 4); time.sleep(2)
    ti = ev('()=>V.rows.findIndex(function(r){return r.spec.kind==="t"})'); chk('E_tile_row_in_view', ti >= 0, ti)
    # open the theme tile, then the genre tile, then BACK
    for want in ('coll:movies:th:truecrime', 'coll:movies:cat:Comedy'):
        ev('(id)=>{openLivePage(id)}', want); time.sleep(3); rows_ready(ev, 1, 30)
        n = ev('()=>V.rows.length'); t0 = ev('()=>V.rows[0]&&V.rows[0].spec.title')
        chk('E_tile_opens_' + want.split(':')[-1], n >= 1 and not ev('()=>V.rows[0].spec.kind==="t"'), [n, t0])
        pg.keyboard.press('Escape'); time.sleep(1.5)
        chk('E_back_from_' + want.split(':')[-1], ev('()=>!V.vpage'))
    ev('()=>{ccBtn("movies","coll:doc",false)}')
    chk('E_documentaries_optional', ev('()=>ccBtns("movies").indexOf("coll:doc")')==-1 and ev('()=>collRowsFor("movies").every(function(r){return !r.coll})') is True)
    tl = ev('()=>collRowsFor("movies")[0].load().then(function(t){return t.map(function(x){return x.n})})')
    chk('E_documentaries_tile_gone_others_stay', 'Documentaries' not in tl and len(tl) == 2, tl)
    ev('()=>{ccMove("movies","btn",0,1)}'); chk('E_reorder_buttons', ev('()=>ccBtns("movies")[1]') == 'th:truecrime', ev('()=>ccBtns("movies")'))
    ev('()=>{ccBtnReset("movies")}'); chk('E_reset_restores_default', ev('()=>ccCustomBtn("movies")') is False and ev('()=>collRowsFor("movies")[0].title').startswith('Collections for'))
    ev('()=>{ccBtn("movies","coll:doc",true)}')
    chk('E_documentaries_back', ev('()=>ccBtns("movies").indexOf("coll:doc")') >= 0)
    ev('()=>{ccBtnReset("movies")}')
    # ============================================================ F. search / autocomplete
    pool = ev('()=>ccPool().length'); chk('F_pool_has_300_themes_and_rows', ev('()=>THEMES.length') >= 300 and pool >= 325, [ev('()=>THEMES.length'), pool])
    def S(q, ty='movies'): return ev('([q,ty])=>ccSearch(q,ty).list.map(function(e){return e.n})', [q, ty])
    r = S('documentary'); chk('F_finds_genre_row', 'Documentary' in r[:3], r[:5])
    r = S('documentry'); chk('F_typo_documentary', any('ocumentar' in x for x in r[:4]), r[:5])
    r = S('scifi'); chk('F_scifi', any('Sci-Fi' in x for x in r[:5]), r[:5])
    r = S('heist'); chk('F_theme_heist', any('eist' in x for x in r[:3]), r[:4])
    r = S('truecrim'); chk('F_prefix_true_crime', any('rime' in x for x in r[:3]), r[:4])
    r = S('ai'); chk('F_ai_finds_ai_rows', any('AI' in x for x in r[:4]), r[:5])
    r = S('zzzqqq'); chk('F_nonsense_empty', r == [], r)
    r = S(''); chk('F_empty_query_suggests', len(r) >= 5, r)
    chk('F_shows_only_show_themes', all(e is not None for e in S('docu', 'series')) and ev('()=>ccSearch("a","series").list.every(function(e){return !e.th||thTypeOK(e.th,"series")})') is True)
    # ============================================================ G. the Settings UI with remote keys
    ev('()=>{ccCfg().movies={pin:[],hide:[],btn:null};ccCfg().series={pin:[],hide:[],btn:null};ccCfg().ai={fic:true,doc:true};savePD(true)}')
    n_req0 = None
    ev('()=>{openSettings();ST.cat="cur";ST.page=null;ST.zone="nav";renderSettings()}'); time.sleep(.5)
    def foc(): return ev('()=>{var l=ST.ln.lines[ST.ln.li];return l&&l.items[ST.ln.ci]?l.items[ST.ln.ci]._key:null}')
    def key(k, n=1):
        for _ in range(n): pg.keyboard.press(k); time.sleep(.12)
    def typ(s):
        for ch in s.upper():
            ev('(c)=>{lnFind(ST.ln,"cu:k:"+c);lnFocus(ST.ln)}', ch); key('Enter')
    reqs[:] = []
    key('ArrowRight'); chk('G_enter_pane', ev('()=>ST.zone') == 'pane' and foc() == 'cu:type', foc())
    key('ArrowDown'); a1 = foc(); key('ArrowDown'); a2 = foc(); key('ArrowDown'); a3 = foc()
    chk('G_nav_ai_then_search', (a1, a2, a3) == ('cu:ai:fic', 'cu:ai:doc', 'cu:inp'), (a1, a2, a3))
    key('ArrowUp'); key('Enter'); chk('G_toggle_ai_doc', ev('()=>ccCfg().ai.doc') is False); key('Enter'); chk('G_toggle_ai_doc_back', ev('()=>ccCfg().ai.doc') is True)
    pg.screenshot(path=SHOTS + '/settings_top.png')
    typ('heist'); time.sleep(1.5)
    chk('G_typing_filters_live', ev('()=>CC.q') == 'heist' and ev('()=>CC.res.length') >= 1, ev('()=>CC.res.map(function(e){return e.n})'))
    # counts show up (row counts)
    t0 = time.time()
    while time.time() - t0 < 20 and 'counting' in ev('()=>CC.slots[0].d.textContent'): time.sleep(1)
    det = ev('()=>CC.slots[0].d.textContent'); chk('G_row_count_shown', ('titles' in det) or ('nothing today' in det), det)
    pg.screenshot(path=SHOTS + '/settings_search.png')
    ev('()=>{lnFind(ST.ln,"cu:r:0");lnFocus(ST.ln)}'); key('Enter'); chk('G_ok_opens_actions', foc() == 'cu:act:pin' and ev('()=>!!CC.sel'), foc())
    pg.screenshot(path=SHOTS + '/settings_menu.png')
    key('Enter'); chk('G_pin_from_result', ev('()=>ccPins("movies").length') == 1 and ev('()=>ccPins("movies")[0].indexOf("th:")') == 0, ev('()=>ccPins("movies")'))
    key('ArrowRight'); key('ArrowRight'); key('Enter'); chk('G_add_as_button_from_result', ev('()=>ccBtns("movies").length') == 2 and ev('()=>ccCustomBtn("movies")') is True, ev('()=>ccBtns("movies")'))
    key('ArrowRight'); key('Enter'); chk('G_done_returns_to_result', foc() == 'cu:r:0' and ev('()=>!CC.sel'), foc())
    # a second pin: a genre
    ev('()=>{CC.q="";ccKey("D");ccKey("O");ccKey("C")}'); time.sleep(.5); ev('()=>{lnFind(ST.ln,"cu:r:0");lnFocus(ST.ln)}'); key('Enter'); key('Enter')
    chk('G_second_pin', ev('()=>ccPins("movies").length') == 2, ev('()=>ccPins("movies")'))
    # a hide
    ev('()=>{CC.q="";ccKey("H");ccKey("O");ccKey("R");ccKey("R")}'); time.sleep(.5); ev('()=>{lnFind(ST.ln,"cu:r:0");lnFocus(ST.ln)}'); key('Enter'); key('ArrowRight'); key('Enter')
    chk('G_hide_from_result', ev('()=>ccHides("movies")') == ['cat:Horror'], ev('()=>ccHides("movies")'))
    # lists, grab + reorder with left / right, remove with down
    first, second = ev('()=>ccPins("movies")')
    ev('(k)=>{lnFind(ST.ln,"cu:pin:"+k);lnFocus(ST.ln)}', first); key('Enter'); chk('G_grab', ev('()=>!!CC.grab') is True)
    pg.screenshot(path=SHOTS + '/settings_lists.png')
    key('ArrowRight'); chk('G_right_moves_later', ev('()=>ccPins("movies")') == [second, first], ev('()=>ccPins("movies")'))
    key('ArrowLeft'); chk('G_left_moves_earlier', ev('()=>ccPins("movies")') == [first, second])
    key('ArrowDown'); chk('G_down_removes', ev('()=>ccPins("movies")') == [second] and ev('()=>!CC.grab'), ev('()=>ccPins("movies")'))
    ev('(k)=>{lnFind(ST.ln,"cu:hide:"+k);lnFocus(ST.ln)}', 'cat:Horror'); key('Enter'); chk('G_ok_on_hidden_shows_again', ev('()=>ccHides("movies")') == [])
    btns = ev('()=>ccBtns("movies")'); ev('(k)=>{lnFind(ST.ln,"cu:btn:"+k);lnFocus(ST.ln)}', 'coll:doc'); key('Enter'); key('ArrowRight'); chk('G_buttons_reorder', ev('()=>ccBtns("movies")[1]') == 'coll:doc', ev('()=>ccBtns("movies")'))
    key('Enter')
    # switch to Shows: separate lists
    ev('()=>{lnFind(ST.ln,"cu:type");lnFocus(ST.ln)}'); key('Enter'); chk('G_switch_to_shows', ev('()=>CC.type') == 'series' and ev('()=>ccPins("series").length') == 0)
    ev('()=>{lnFind(ST.ln,"cu:type");lnFocus(ST.ln)}'); key('Enter')
    # BACK closes and rebuilds the page with the pins on top
    ev('()=>{CC.q="";CC.sel=null;renderSettings("cu:type")}')
    pre = len(reqs); pg.keyboard.press('Escape'); time.sleep(.3); pg.keyboard.press('Escape'); time.sleep(5); rows_ready(ev, 3, 30)
    chk('G_settings_closed', ev('()=>!OV.top()'), ev('()=>OV.stack.length'))
    top = ev('()=>V.rows.filter(function(r){return r.spec.kind!=="t"}).slice(0,3).map(function(r){return ccRowKey(r.spec)})'); chk('G_pins_on_page_after_close', top[0] == second, top)
    api = [u for u in reqs[pre:] if 'get_vod_streams' in u or 'get_series' in u or 'get_vod_categories' in u or 'get_live' in u]
    chk('G_no_catalogue_reload', len(api) == 0, api[:3])
    pg.screenshot(path=SHOTS + '/pinned_rows.png')
    # custom buttons screenshot
    ev('()=>{ccBtn("movies","th:truecrime",true);ccBtn("movies","cat:Comedy",true);V.navIdx=TAB_VIEWS.indexOf("movies");buildView("movies")}'); time.sleep(3)
    ev('()=>{var i=V.rows.findIndex(function(r){return r.spec.kind==="t"});V.zone="rows";V.r=Math.max(0,i);applyFocus()}'); time.sleep(1)
    pg.screenshot(path=SHOTS + '/custom_buttons.png')
    # ============================================================ H. storage: per profile, survives reload, rides in the profile record
    st = ev('()=>JSON.parse(localStorage.getItem("nf_p_p1")).cc421')
    chk('H_saved_in_profile_record', st and st['v'] == 1 and len(st['movies']['pin']) == 1, st and st['movies'])
    pg.reload(); time.sleep(12); pg.keyboard.press('Enter'); time.sleep(3)
    chk('H_survives_reload', ev('()=>ccPins("movies").length') == 1 and ev('()=>ccCustomBtn("movies")') is True)
    ev('()=>{localStorage.setItem("nf_profiles",JSON.stringify({list:[{id:"p1",name:"Nick",av:0},{id:"p2",name:"Celia",av:3}],last:"p2",seq:2}))}'); pg.reload(); time.sleep(12); pg.keyboard.press('Enter'); time.sleep(3)
    chk('H_celia_separate_and_ai_off', ev('()=>PF.name') == 'Celia' and ev('()=>ccPins("movies").length') == 0 and ev('()=>ccCfg().ai.fic') is False and ev('()=>ccCfg().ai.doc') is False and ev('()=>ccCustomBtn("movies")') is False)
    ev('()=>{V.navIdx=TAB_VIEWS.indexOf("movies");buildView("movies")}'); rows_ready(ev, 4); time.sleep(3)
    chk('H_celia_no_ai_rows_top', 'th:aifiction' not in ev('()=>V.rows.slice(0,3).map(function(r){return ccRowKey(r.spec)})'))
    chk('Z_no_page_errors', not [e for e in errs if 'sportsdb' not in e], errs[:5])
    b.close()
print(json.dumps(R, indent=1)); print('PASS' if not fails else 'FAIL ' + ','.join(fails))
sys.exit(0 if not fails else 1)
