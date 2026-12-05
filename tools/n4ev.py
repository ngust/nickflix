#!/usr/bin/env python3
"""4.20 exploration: Live TV Upcoming events (real ESPN / TheSportsDB through the box, mock provider). Screenshots to /tmp/nf4191/shots."""
import sys, time, json, os
from playwright.sync_api import sync_playwright
os.makedirs('/tmp/nf4191/shots', exist_ok=True)
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome')
    pg = b.new_page(viewport={'width': 1920, 'height': 1080}); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.on('console', lambda m: m.type == 'error' and errs.append('C:' + m.text[:120]))
    pg.goto('http://localhost:8099/index.html')
    pg.evaluate('''()=>{localStorage.clear();localStorage.setItem("nf_intro","0");localStorage.setItem("nf_mini","0");localStorage.setItem("nf_profiles",JSON.stringify({list:[{id:"p1",name:"Nick",av:0}],last:"p1",seq:1}));}''')
    pg.reload(); time.sleep(20); pg.keyboard.press('Enter'); time.sleep(4)
    pg.evaluate('()=>{V.navIdx=TAB_VIEWS.indexOf("live");buildView("live")}'); time.sleep(25)
    print('GROUPS', pg.evaluate('()=>LG.groups.map(g=>g.id+":"+g.sub)'))
    print('EVENTS', pg.evaluate('()=>EV4.items.length'), pg.evaluate('()=>(function(){var c={};EV4.items.forEach(function(e){c[e.lg]=(c[e.lg]||0)+1});return c})()'))
    rows = pg.evaluate('()=>LG.rows.slice(0,14).map(r=>r.hdr?("## "+r.title+" "+(r.tag||"")):(r.ev4.title+" | "+ev4Badge(r.ev4)+" | "+r.ev4.lgName+" | "+(r.ev4.venue||"")+" | "+(r.ev4.rec||"")+" | "+(r.ev4.nets||[]).join(",")))')
    print('\n'.join(rows))
    pg.screenshot(path='/tmp/nf4191/shots/ev_live_first.png')
    print('ERR', errs[:6]); b.close()
