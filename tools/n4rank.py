#!/usr/bin/env python3
"""4.20 exploration: row order for Movies/Shows over simulated days + Re-curate overlap (real catalogue cache via mock)."""
import sys, time, json
from playwright.sync_api import sync_playwright
who = sys.argv[1] if len(sys.argv) > 1 else 'Nick'
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome')
    pg = b.new_page(viewport={'width': 1920, 'height': 1080}); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.goto('http://localhost:8099/index.html')
    pg.evaluate('''(n)=>{localStorage.clear();localStorage.setItem("nf_intro","0");localStorage.setItem("nf_mini","0");localStorage.setItem("nf_profiles",JSON.stringify({list:[{id:"p1",name:n,av:0}],last:"p1",seq:1}));}''', who)
    pg.reload(); time.sleep(25); pg.keyboard.press('Enter'); time.sleep(5)
    for ty in ('movies', 'series'):
        res = pg.evaluate('''(ty)=>{var out=[],base=Date.UTC(2026,11,5),real=dpToday;
          for (var d=0; d<6; d++){ var dt=new Date(base+d*86400000); dpToday=function(){return dt.getUTCFullYear()+"-"+(dt.getUTCMonth()+1)+"-"+dt.getUTCDate();};
            out.push(curatedRows(ty).map(function(r){return (r.title||"?")}).slice(0,10)); }
          dpToday=real; return out; }''', ty)
        print(ty)
        for i, d in enumerate(res): print(' day', i, ' | '.join(x[:26] for x in d[:8]))
    print('errors', errs[:3]); b.close()
