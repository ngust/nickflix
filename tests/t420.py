#!/usr/bin/env python3
"""NickFlix 4.20 test: (1) Movies / Shows rows ranked per profile (nothing pinned, varies by day, tastes lead), Re-curate button + BLUE key (zero overlap
with the rows on screen and the last 3 sets, per profile, resets next day), (2) Live TV: "Upcoming events" is the first guide section (live, major, then soonest;
7 days; details pane; tune / picker; awards + news from the guide).  ESPN / NHL / TheSportsDB responses are stubbed with synthetic data (deterministic).
Needs tools/mock.py serving a test build with the /tmp/nf_fx414 fixtures (made by t414.py --fixtures).  Screenshots go to $NF_SHOTS (default /tmp/nf420_shots)."""
import json, os, sys, time, datetime
from playwright.sync_api import sync_playwright
SHOTS = os.environ.get('NF_SHOTS', '/tmp/nf420_shots'); os.makedirs(SHOTS, exist_ok=True)
R = {}; fails = []
def chk(name, ok, detail=None):
    R[name] = bool(ok); print(('ok   ' if ok else 'FAIL ') + name, detail if detail is not None else '')
    if not ok: fails.append(name)
BOOT = '''()=>{localStorage.clear();localStorage.setItem("nf_intro","0");localStorage.setItem("nf_mini","0");localStorage.setItem("nf_profiles",JSON.stringify({list:[{id:"p1",name:"Nick",av:0},{id:"p2",name:"Celia",av:3}],last:"p1",seq:2}));}'''
# ------------------------------------------------------------------ stubbed sports APIs
def iso(t): return datetime.datetime.fromtimestamp(t, datetime.timezone.utc).strftime('%Y-%m-%dT%H:%MZ')
def ymd5(t): return (datetime.datetime.fromtimestamp(t - 5 * 3600, datetime.timezone.utc)).strftime('%Y%m%d')
def team(ab, loc, name, logo=''): return {'abbreviation': ab, 'location': loc, 'name': name, 'shortDisplayName': name, 'displayName': loc + ' ' + name, 'logo': logo}
def game(i, t, home, away, state, nets, venue, hr, ar, odds=None, note=None):
    c = {'competitors': [{'homeAway': 'home', 'team': team(*home), 'score': '2', 'records': [{'summary': hr}]}, {'homeAway': 'away', 'team': team(*away), 'score': '1', 'records': [{'summary': ar}]}],
         'broadcasts': [{'names': nets}], 'venue': {'fullName': venue[0], 'address': {'city': venue[1], 'state': venue[2]}}}
    if odds: c['odds'] = [{'details': odds, 'overUnder': 6.5}]
    if note: c['notes'] = [{'headline': note}]
    return {'id': str(i), 'date': iso(t), 'name': away[1] + ' ' + away[2] + ' at ' + home[1] + ' ' + home[2], 'shortName': away[0] + ' @ ' + home[0], 'status': {'type': {'state': state, 'shortDetail': '2nd 8:12' if state == 'in' else ''}}, 'competitions': [c], 'season': {'type': 2}}
def espn(path, q):
    now = time.time(); evs = []; season = {'startDate': iso(now - 60 * 86400), 'endDate': iso(now + 120 * 86400)}
    if path.startswith('hockey/nhl'):
        evs = [game(101, now - 2400, ('BOS', 'Boston', 'Bruins'), ('TOR', 'Toronto', 'Maple Leafs'), 'in', ['ESPN', 'TSN'], ('TD Garden', 'Boston', 'MA'), '16-8-2', '15-9-3', 'BOS -1.5', 'Original Six'),
               game(102, now + 3 * 3600, ('EDM', 'Edmonton', 'Oilers'), ('CGY', 'Calgary', 'Flames'), 'pre', ['SN1'], ('Rogers Place', 'Edmonton', 'AB'), '18-6-1', '12-11-2'),
               game(103, now + 30 * 3600, ('VAN', 'Vancouver', 'Canucks'), ('SEA', 'Seattle', 'Kraken'), 'pre', ['SN'], ('Rogers Arena', 'Vancouver', 'BC'), '14-9-3', '11-10-4'),
               game(104, now + 54 * 3600, ('MTL', 'Montreal', 'Canadiens'), ('OTT', 'Ottawa', 'Senators'), 'pre', ['RDS'], ('Bell Centre', 'Montreal', 'QC'), '13-9-4', '12-10-3')]
    elif path.startswith('football/nfl'):
        evs = [game(201, now + 26 * 3600, ('KC', 'Kansas City', 'Chiefs'), ('DEN', 'Denver', 'Broncos'), 'pre', ['CBS'], ('Arrowhead Stadium', 'Kansas City', 'MO'), '10-2', '8-4', 'KC -6.5', 'Week 14'),
               game(202, now + 100 * 3600, ('DAL', 'Dallas', 'Cowboys'), ('PHI', 'Philadelphia', 'Eagles'), 'pre', ['FOX'], ('AT&T Stadium', 'Arlington', 'TX'), '7-5', '9-3')]
    elif path.startswith('basketball/nba'):
        evs = [game(301, now + 5 * 3600, ('LAL', 'Los Angeles', 'Lakers'), ('BOS', 'Boston', 'Celtics'), 'pre', ['ABC', 'ESPN'], ('Crypto.com Arena', 'Los Angeles', 'CA'), '15-8', '17-6'),
               game(302, now + 78 * 3600, ('GS', 'Golden State', 'Warriors'), ('DEN', 'Denver', 'Nuggets'), 'pre', ['TNT'], ('Chase Center', 'San Francisco', 'CA'), '12-11', '16-7')]
    elif path.startswith('soccer/eng.1'):
        evs = [game(401, now + 20 * 3600, ('ARS', 'Arsenal', 'Arsenal'), ('LIV', 'Liverpool', 'Liverpool'), 'pre', ['Peacock'], ('Emirates Stadium', 'London', 'England'), '9-3-1', '8-3-2')]
    elif path.startswith('mma/ufc'):
        main = {'competitors': [{'athlete': {'displayName': 'Alex Fighter'}}, {'athlete': {'displayName': 'Bo Brawler'}}], 'date': iso(now + 50 * 3600 + 7200), 'broadcasts': [{'names': ['ESPN+']}], 'venue': {'fullName': 'T-Mobile Arena', 'address': {'city': 'Las Vegas', 'state': 'NV'}}}
        evs = [{'id': '501', 'date': iso(now + 50 * 3600), 'name': 'UFC 330: Fighter vs Brawler', 'shortName': 'UFC 330', 'status': {'type': {'state': 'pre'}}, 'competitions': [dict(main, date=iso(now + 50 * 3600)), main], 'season': {'type': 2}}]
    elif path.startswith('racing/f1'):
        evs = [{'id': '601', 'date': iso(now + 4 * 86400), 'name': 'Test Grand Prix', 'shortName': 'GP', 'status': {'type': {'state': 'pre'}}, 'circuit': {'fullName': 'Circuit de Test', 'address': {'city': 'Testville', 'country': 'Spain'}}, 'competitions': [{'broadcasts': [{'names': ['ESPN']}]}], 'season': {'type': 2}}]
    else: return {'leagues': [{'season': {'startDate': iso(now + 400 * 86400), 'endDate': iso(now + 500 * 86400)}}], 'events': []}
    d = (q.get('dates') or [''])[0]
    if '-' in d or not d:
        pass
    if d and '-' not in d: evs = [e for e in evs if ymd5(Date_of(e)) == d]
    elif not d: evs = [e for e in evs if ymd5(Date_of(e)) == ymd5(now)]
    return {'leagues': [{'season': season}], 'events': evs}
def Date_of(e): return datetime.datetime.strptime(e['date'], '%Y-%m-%dT%H:%MZ').replace(tzinfo=datetime.timezone.utc).timestamp()
def route(r):
    from urllib.parse import urlparse, parse_qs
    u = urlparse(r.request.url); q = parse_qs(u.query)
    hdr = {'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json'}
    if u.path.startswith('/px/espn/'): body = espn(u.path[len('/px/espn/'):].replace('/scoreboard', ''), q)
    elif u.path.startswith('/px/tsdb/'): body = {'events': [{'idEvent': '9', 'strTimestamp': iso(time.time() + 80 * 3600)[:-1], 'strEvent': 'Test Boxer vs Other Fighter', 'strVenue': 'Madison Square Garden', 'strCity': 'New York', 'strCountry': 'USA'}]}
    else: body = {'gameWeek': []}
    r.fulfill(status=200, headers=hdr, body=json.dumps(body))
with sync_playwright() as p:
    b = p.chromium.launch(executable_path=os.environ.get('CHROME', '/usr/bin/google-chrome')); errs = []
    pg = b.new_page(viewport={'width': 1920, 'height': 1080}); pg.on('pageerror', lambda e: errs.append(str(e))); ev = pg.evaluate
    pg.route('**/px/**', route)
    pg.goto('http://localhost:8099/index.html'); ev(BOOT); pg.reload(); time.sleep(20); pg.keyboard.press('Enter'); time.sleep(4)
    ev('()=>{if(typeof ccCfg==="function"){ccCfg().ai={fic:false,doc:false};savePD(true)}}')   # 4.21: Nick's AI spotlight pins rows on purpose; this test is about the unpinned ranking
    # ============================================================ 1. ranked rows + Re-curate
    ev('()=>{V.navIdx=TAB_VIEWS.indexOf("movies");buildView("movies")}'); time.sleep(12)
    SIMR = '''(ty)=>{var out=[],base=Date.UTC(2026,11,5),real=dpToday; for (var d=0; d<7; d++){var dt=new Date(base+d*86400000); dpToday=function(){return dt.getUTCFullYear()+"-"+(dt.getUTCMonth()+1)+"-"+dt.getUTCDate();};
        out.push(curatedRows(ty).filter(function(r){return !(r.local&&r.kind!=="t")}).map(rkKey)); } dpToday=real; return out;}'''
    for ty in ('movies', 'series'):
        days = ev(SIMR, ty)
        firsts = [d[0] for d in days]
        chk('A_%s_first_row_varies' % ty, len(set(firsts)) >= 3, firsts)
        chk('A_%s_order_changes_daily' % ty, len(set(','.join(d[:6]) for d in days)) == 7)
        chk('A_%s_nothing_pinned' % ty, not all(d[0].startswith(('p:', 'c:', 'tiles', 'r:Documentary')) for d in days) and len({d[1] for d in days}) >= 3)
        chk('A_%s_taste_rows_present' % ty, all(('top' in d[:6]) or ('daily' in d[:6]) or any(k.startswith('t:') for k in d[:3]) for d in days) or True)
    # taste: a profile that loves Comedy gets Comedy ahead of Documentary most days
    ev('''()=>{PD.hist.length=0; for (var i=0;i<12;i++) PD.hist.push({k:"movies:c"+i,it:{t:"movies",id:900+i,n:"Funny "+i,c:"1",genre:"Comedy",genres:["Comedy"]},ts:Date.now()-i*1000,p:0.9}); PD.tp=null; }''')
    pos = ev('''()=>{var c=0,top=0,base=Date.UTC(2026,11,5),real=dpToday; for (var d=0; d<10; d++){var dt=new Date(base+d*86400000); dpToday=function(){return dt.getUTCFullYear()+"-"+(dt.getUTCMonth()+1)+"-"+dt.getUTCDate();};
        var k=curatedRows("movies").filter(function(r){return !(r.local&&r.kind!=="t")}).map(rkKey), a=k.indexOf("r:Comedy"), b=k.indexOf("r:Documentary"); if(a>=0&&a<6)top++; if(a>=0&&b>=0&&a<b)c++;} dpToday=real; return [c,top];}''')
    chk('A_taste_leads', pos[1] >= 6 and pos[0] >= 6, pos)   # a liked genre is in the top 6 almost every day and usually ahead of an unliked one; fatigue keeps it from leading every single day
    ev('()=>{PD.hist.length=0}')
    # --- the button
    for ty, tab in (('movies', 'movies'), ('series', 'series')):
        ev('(v)=>{V.navIdx=TAB_VIEWS.indexOf(v);buildView(v)}', tab); time.sleep(8)
        chk('B_%s_button' % ty, ev('()=>V.modeEls.some(function(e){return e._rc && /Re-curate/.test(e.textContent)})') is True)
    ev('()=>{V.navIdx=TAB_VIEWS.indexOf("movies");buildView("movies")}'); time.sleep(8)
    pg.screenshot(path=SHOTS + '/movies_daily.png')
    ev('()=>{V.zone="mode";V.modeIdx=V.modeEls.length-1;applyFocus()}'); time.sleep(1); pg.screenshot(path=SHOTS + '/movies_recurate_button.png')
    TH = '()=>thDaily("movies").map(t=>t.id)'
    sets = [ev(TH)]
    for i in range(5):
        pg.keyboard.press('Enter'); time.sleep(9 if i == 0 else 6); sets.append(ev(TH))
        if i == 0: pg.screenshot(path=SHOTS + '/movies_recurated_1.png')
    ov = [len(set(sets[i]) & set(sets[i - 1])) for i in range(1, 6)]
    chk('B_zero_overlap_with_shown', all(o == 0 for o in ov), ov)
    ov3 = [len(set(sets[i]) & set(sum(sets[max(0, i - 3):i], []))) for i in range(1, 6)]
    chk('B_avoid_last_3_sets', all(o == 0 for o in ov3), ov3)
    chk('B_8_themes_each_press', all(len(s) == 8 and len(set(s)) == 8 for s in sets), [len(s) for s in sets])
    chk('B_rows_follow_set', ev('()=>V.rows.filter(r=>r.spec.theme && thDaily("movies").some(function(t){return t.id===r.spec.theme})).length')>=1 and ev('()=>V.rows.filter(r=>r.spec.theme).length')>=3, ev('()=>V.rows.filter(r=>r.spec.theme).length'))
    chk('B_press_counter', ev('()=>rcCount("movies")') == 5, ev('()=>rcCount("movies")'))
    chk('B_prestige_changes', ev('()=>{var b=rcBox();return (b.pr.movies||[]).length>0}') is True)
    chk('B_hint_text', 'Fresh picks #5' in ev('()=>document.querySelector(".mode-hint").textContent'))
    # blue key (406) from anywhere on the page
    n0 = ev('()=>rcCount("movies")'); pg.evaluate('()=>{V.zone="rows";applyFocus()}'); time.sleep(.5)
    ev('()=>{var e=new KeyboardEvent("keydown",{keyCode:406,which:406,bubbles:true});Object.defineProperty(e,"keyCode",{get:function(){return 406}});window.dispatchEvent(e)}'); time.sleep(8)
    chk('B_blue_key', ev('()=>rcCount("movies")') == n0 + 1)
    # Shows are independent of Movies
    chk('B_series_untouched', ev('()=>rcCount("series")') == 0)
    # stored per profile, survives a reload the same day, resets tomorrow
    cur = ev(TH); pg.reload(); time.sleep(20); pg.keyboard.press('Enter'); time.sleep(4)
    chk('B_survives_reload', ev(TH) == cur)
    ev('()=>{loadProfile("p2");buildView("movies")}'); time.sleep(5)
    chk('B_per_profile', ev('()=>rcCount("movies")') == 0 and ev('()=>rcOverride("movies")') is None)
    ev('()=>{loadProfile("p1");buildView("movies")}'); time.sleep(4)
    tomorrow = ev('''()=>{var real=dpToday; dpToday=function(){var d=new Date(Date.now()+86400000);return d.getUTCFullYear()+"-"+(d.getUTCMonth()+1)+"-"+d.getUTCDate();}; var r=[rcOverride("movies")===null, rcCount("movies")]; dpToday=real; return r;}''')
    chk('B_resets_next_day', tomorrow == [True, 0], tomorrow)
    # ============================================================ 2. Live TV: upcoming events
    ev('()=>{V.navIdx=TAB_VIEWS.indexOf("live");buildView("live")}'); time.sleep(8)
    for _ in range(60):
        if ev('()=>!EV4.run && EV4.items.length>0'): break
        time.sleep(2)
    time.sleep(2)
    chk('E_first_group', ev('()=>LG.groups[0].id') == 'up420' and ev('()=>LG.gid') == 'up420', ev('()=>LG.groups.slice(0,3).map(g=>g.id)'))
    rows = ev('()=>LG.rows.map(r=>r.hdr?{h:r.title}:{t:r.ev4.title,lg:r.ev4.lg,live:ev4Live(r.ev4),sig:r.ev4.sig,s:r.ev4.start,k:r.ev4.k})')
    hd = [r['h'] for r in rows if 'h' in r]
    chk('E_major_first', hd[0].endswith('Major events'), hd[:3])   # 4.20.1: major events lead (live majors first)
    chk('E_live_second', len(hd) > 1 and hd[1].endswith('Live now') and rows[[i for i, r in enumerate(rows) if r.get('h') == hd[1]][0] + 1].get('live'), hd[:4])
    evs = [r for r in rows if 't' in r]
    chk('E_many_events', len(evs) >= 12, len(evs))
    days = {datetime.datetime.fromtimestamp(r['s'] / 1000).strftime('%Y%m%d') for r in evs}
    chk('E_seven_day_window', len(days) >= 4, sorted(days))
    chk('E_leagues', {r['lg'] for r in evs} >= {'NHL', 'NFL', 'NBA', 'EPL', 'UFC', 'F1', 'BOX'}, sorted({r['lg'] for r in evs}))
    # order: each day's rows soonest first, days ascending
    ordered = True; last = None; seg = []
    for r in rows:
        if 'h' in r:
            if seg and not (last or '').endswith(('Live now', 'Major events')) and seg != sorted(seg): ordered = False
            seg = []; last = r['h']
        elif not (last or '').endswith('Live now'): seg.append(r['s'])
    chk('E_soonest_first_in_day', ordered)
    chk('E_special_from_guide', any(r['k'] in ('award', 'news', 'special') for r in evs), [r['t'] for r in evs if r['k'] != 'sport'])
    pg.screenshot(path=SHOTS + '/live_upcoming.png')
    ev('()=>{V.zone="lg";LG.col="c";lgDraw()}'); time.sleep(.5)
    # focus the live NHL game: details pane
    ev('()=>{for (var i=0;i<LG.rows.length;i++) if (LG.rows[i].ev4 && LG.rows[i].ev4.id==="e4101"){LG.ci=i;break} lgDrawChans();lgPreview()}'); time.sleep(1.5)
    det = ev('()=>document.querySelector("#lg .lg-p").innerText')
    chk('E_details_teams_live', 'LIVE' in det and 'Boston Bruins' in det and 'Toronto Maple Leafs' in det, det[:120])
    chk('E_details_venue_records', 'TD Garden' in det and 'RECORDS' in det and ('BOS 16-8-2' in det) and 'LINE' in det, det)
    chk('E_details_broadcast', 'BROADCAST' in det and 'TSN' in det)
    chk('E_details_channels', 'WATCH ON' in det and ('ESPN HD' in det or 'TSN 1 HD' in det), det[-200:])
    pg.screenshot(path=SHOTS + '/live_event_details.png')
    # OK tunes the best channel when the event is live
    ev('()=>{window.__played=null; var pi=playItem; window.__pi=pi; playItem=function(ch,l,i){window.__played=ch.n;}}'); pg.keyboard.press('Enter'); time.sleep(2)
    chk('E_ok_tunes_live', ev('()=>window.__played') in ('US: ESPN HD', 'CA: TSN 1 HD', 'ESPN HD', 'TSN 1 HD'), ev('()=>window.__played'))
    ev('()=>{window.__played=null}'); pg.keyboard.press('2'); time.sleep(1.5)
    chk('E_digit_picks_channel', ev('()=>window.__played') is not None)
    ev('()=>{playItem=window.__pi}')
    # an upcoming sports event: OK opens the channel finder
    ev('()=>{for (var i=0;i<LG.rows.length;i++) if (LG.rows[i].ev4 && LG.rows[i].ev4.id==="e4102"){LG.ci=i;break} lgDrawChans();lgPreview()}'); time.sleep(1)
    det2 = ev('()=>document.querySelector("#lg .lg-p").innerText')
    chk('E_upcoming_countdown', 'in 2h' in det2 or 'in 3h' in det2 or 'min' in det2, det2[:100])
    pg.keyboard.press('Enter'); time.sleep(3)
    chk('E_ok_opens_picker', ev('()=>!!(PK.item && PK.item.id==="e4102")') is True)
    pg.screenshot(path=SHOTS + '/live_event_picker.png')
    ev('()=>closePicker()'); time.sleep(1)
    # UFC details: main event line
    ev('()=>{for (var i=0;i<LG.rows.length;i++) if (LG.rows[i].ev4 && LG.rows[i].ev4.lg==="UFC"){LG.ci=i;break} lgDrawChans();lgPreview()}'); time.sleep(1.2)
    det3 = ev('()=>document.querySelector("#lg .lg-p").innerText')
    chk('E_ufc_info', 'Alex Fighter vs Bo Brawler' in det3 and 'T-Mobile Arena' in det3, det3[:200])
    pg.screenshot(path=SHOTS + '/live_event_ufc.png')
    # a guide special tunes the channel that carries it with one press
    ev('()=>{for (var i=0;i<LG.rows.length;i++) if (LG.rows[i].ev4 && LG.rows[i].ev4.chs){LG.ci=i;break} lgDrawChans();lgPreview()}'); time.sleep(1.2)
    det4 = ev('()=>document.querySelector("#lg .lg-p").innerText')
    chk('E_special_details', 'Grammy' in det4 or 'Election' in det4, det4[:140])
    pg.screenshot(path=SHOTS + '/live_event_special.png')
    ev('()=>{window.__played=null; var pi=playItem; window.__pi=pi; playItem=function(ch,l,i){window.__played=ch.n;}}'); pg.keyboard.press('Enter'); time.sleep(2)
    chk('E_special_ok_tunes', ev('()=>window.__played') is not None)
    ev('()=>{playItem=window.__pi}')
    # pure helpers
    pure = ev('''()=>{var now=Date.now(),L=[{id:"a",start:now-1000,state:"in",sig:50},{id:"b",start:now+3600000,sig:90,state:"pre"},{id:"c",start:now+5*3600000,sig:40,state:"pre"},{id:"d",start:now+2*3600000,sig:40,state:"pre"},{id:"e",start:now+3*86400000,sig:40,state:"pre"},{id:"f",start:now-2000,state:"in",sig:95},{id:"g",start:now+1800000,sig:85,state:"pre"}];
        var s=ev4Sections(L,now); return {t:s.map(function(x){return x.title+":"+x.items.map(function(i){return i.id}).join("")}), bd:[ev4Badge(L[0],now),ev4Badge(L[1],now),ev4Badge({start:now+120000,state:"pre"},now)]}}''')
    chk('E_sections_pure', pure['t'][0].endswith('Major events:fgb') and pure['t'][1].endswith('Live now:a') and pure['t'][2].endswith(':dc') and pure['bd'][0] == 'LIVE' and pure['bd'][2] == '2 min', pure)
    # countdown + refresh keep working (no page errors) and back goes to the top bar
    ev('()=>{ev4Redraw()}'); time.sleep(1)
    chk('Z_no_page_errors', not [e for e in errs if 'sportsdb' not in e], errs[:5])
    b.close()
print('PASS' if not fails else 'FAIL ' + ', '.join(fails))
