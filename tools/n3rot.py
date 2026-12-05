#!/usr/bin/env python3
"""Rotation spread simulation: 90 simulated days of thDaily() per profile (fresh profile, no watch history)."""
import sys, time, json
from playwright.sync_api import sync_playwright
out = {}
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome')
    for prof in ('Nick', 'Celia', 'Guest'):
        pg = b.new_page(viewport={'width': 1920, 'height': 1080}); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        pg.goto('http://localhost:8099/index.html')
        pg.evaluate('''(n)=>{localStorage.clear();localStorage.setItem("nf_intro","0");localStorage.setItem("nf_mini","0");localStorage.setItem("nf_profiles",JSON.stringify({list:[{id:"p1",name:n,av:0}],last:"p1",seq:1}));}''', prof)
        pg.reload(); time.sleep(25); pg.keyboard.press('Enter'); time.sleep(5)
        r = pg.evaluate('''()=>{ var res={movies:[],series:[]}, base=Date.UTC(2026,11,5); var real=dpToday;
          for (var d=0; d<90; d++){ var dt=new Date(base+d*86400000); dpToday=function(){return dt.getUTCFullYear()+"-"+(dt.getUTCMonth()+1)+"-"+dt.getUTCDate();};
            ["movies","series"].forEach(function(ty){ var l=thDaily(ty); res[ty].push({o:l.map(function(t){return t.id}), w:l.filter(function(t){return t.w}).length, eu:l.filter(function(t){return t.eu}).length, uk3:l.slice(0,3).filter(function(t){return t.uk}).length, disc:l.filter(function(t){return cuIsDisc(ty,t.id)}).length}); }); }
          dpToday=real; return res; }''')
        out[prof] = r
        for ty in ('movies', 'series'):
            days = r[ty]; n = len(days)
            seen = {}; rep7 = rep14 = rep30 = tot = 0
            for i, dd in enumerate(days):
                for t in dd['o']:
                    tot += 1
                    if t in seen:
                        gap = i - seen[t]
                        if gap <= 7: rep7 += 1
                        if gap <= 14: rep14 += 1
                        if gap <= 30: rep30 += 1
                    seen[t] = i
            d30 = len({t for dd in days[:30] for t in dd['o']}); d90 = len(seen)
            print(prof, ty, 'rows/day', len(days[0]['o']), '| distinct themes in 30d', d30, 'in 90d', d90, '| repeats within 7d: %d (%.1f%%), 14d: %d (%.1f%%), 30d: %d (%.1f%%) of %d rows' % (rep7, 100*rep7/tot, rep14, 100*rep14/tot, rep30, 100*rep30/tot, tot),
                  '| days with a world theme: %d/%d' % (sum(1 for dd in days if dd['w'] > 0), n), '| avg world/day %.2f' % (sum(dd['w'] for dd in days)/n), '| days with eu: %d' % sum(1 for dd in days if dd['eu'] > 0), '| days uk in top3: %d' % sum(1 for dd in days if dd['uk3'] > 0), '| disc/day %.1f' % (sum(dd['disc'] for dd in days)/n))
        print(prof, 'errors', errs[:2]); pg.close()
json.dump(out, open('/tmp/nf4191/rot.json', 'w'))
