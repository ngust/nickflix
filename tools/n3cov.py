#!/usr/bin/env python3
"""Coverage of every theme against the real (cached) catalogue: runs the real app in headless Chrome against tools/mock.py
(NF_FIXTURES=<cached catalogue>) and calls thItems() for every theme. No provider streams are touched.
usage: n3cov.py <profile name> <out.json>"""
import sys, time, json
from playwright.sync_api import sync_playwright
prof = sys.argv[1] if len(sys.argv) > 1 else 'Nick'; out = sys.argv[2] if len(sys.argv) > 2 else '/tmp/nf4191/cov.json'
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome'); pg = b.new_page(viewport={'width': 1920, 'height': 1080}); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.goto('http://localhost:8099/index.html')
    pg.evaluate('''(n)=>{localStorage.clear();localStorage.setItem("nf_intro","0");localStorage.setItem("nf_mini","0");localStorage.setItem("nf_profiles",JSON.stringify({list:[{id:"p1",name:n,av:0}],last:"p1",seq:1}));}''', prof)
    pg.reload(); time.sleep(25); pg.keyboard.press('Enter'); time.sleep(5)
    r = pg.evaluate('''async()=>{ var res={}; var ids=THEMES.map(function(t){return t.id});
      for (var i=0;i<THEMES.length;i++){ var t=THEMES[i]; res[t.id]={title:t.title,n3:!!t.n3,w:!!t.w,eu:!!t.eu,uk:!!t.uk,d:!!t.d,types:t.types};
        for (var ty of ["movies","series"]) { if(!thTypeOK(t,ty)) continue; try { var l=await thItems(t,ty); res[t.id][ty]={n:l.length,ol:l.filter(function(x){return x.ol}).length,s:l.slice(0,6).map(function(x){return x.n+(x.y?" ("+x.y+")":"")+(x.ol?" *":"")})}; } catch(e){ res[t.id][ty]={err:String(e)} } } }
      return res; }''')
    json.dump({'errs': errs[:5], 'res': r}, open(out, 'w'), ensure_ascii=False, indent=0)
    print('errors', errs[:3], 'themes', len(r))
