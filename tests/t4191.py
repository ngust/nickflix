#!/usr/bin/env python3
"""NickFlix 4.19.1 test: 300 themes (AI documentaries + AI fiction), strict matcher, outlier path for highly rated subtitled
foreign originals, daily rotation (8 rows, 2 discovery, stable per day, cooldown), Nick + Celia world-cinema weighting and Celia's
British pick near the top.  Needs tools/mock.py serving a test build (any fixtures). Prints PASS / FAIL."""
import json, os, sys, time
from playwright.sync_api import sync_playwright
R = {}; fails = []
def chk(name, ok, detail=None):
    R[name] = bool(ok); print(('ok   ' if ok else 'FAIL ') + name, detail if detail is not None else '')
    if not ok: fails.append(name)
BOOT = '''(n)=>{localStorage.clear();localStorage.setItem("nf_intro","0");localStorage.setItem("nf_mini","0");localStorage.setItem("nf_profiles",JSON.stringify({list:[{id:"p1",name:n,av:0}],last:"p1",seq:1}));}'''
SIM = '''(ty)=>{ var base=Date.UTC(2026,11,5), real=dpToday, res=[];
  for (var d=0; d<21; d++){ var dt=new Date(base+d*86400000); dpToday=function(){return dt.getUTCFullYear()+"-"+(dt.getUTCMonth()+1)+"-"+dt.getUTCDate();};
    var l=thDaily(ty), l2=thDaily(ty); res.push({o:l.map(function(t){return t.id}), same:l.map(function(t){return t.id}).join()===l2.map(function(t){return t.id}).join(), w:l.filter(function(t){return t.w}).length, uk3:l.slice(0,3).filter(function(t){return t.uk}).length, disc:l.filter(function(t){return cuIsDisc(ty,t.id)}).length}); }
  dpToday=real; return res; }'''
with sync_playwright() as p:
    b = p.chromium.launch(executable_path=os.environ.get('CHROME', '/usr/bin/google-chrome')); errs = []
    for prof in ('Nick', 'Celia'):
        pg = b.new_page(viewport={'width': 1920, 'height': 1080}); pg.on('pageerror', lambda e: errs.append(str(e))); ev = pg.evaluate
        pg.goto('http://localhost:8099/index.html'); ev(BOOT, prof); pg.reload(); time.sleep(20); pg.keyboard.press('Enter'); time.sleep(4)
        if prof == 'Nick':
            ids = ev('()=>THEMES.map(t=>t.id)')
            chk('A_300_themes', len(ids) == 300 and len(set(ids)) == 300, len(ids))
            chk('A_ai_docs', ev('()=>/AI documentaries/.test((TH_BY.aidoc||{}).title||"")') is True)
            chk('A_ai_fiction', ev('()=>/AI fiction/.test((TH_BY.aifiction||{}).title||"")') is True)
            chk('A_world_themes', ev('()=>["koreanthr","japaneseclass","nordicnoir","frenchcinema","europeancrime","europeanperiod","italiancinema","germancinema","turkishdrama"].every(i=>TH_BY[i]&&TH_BY[i].w)') is True)
            chk('A_no_music_art_themes', ev('()=>!THEMES.some(t=>/\\b(music|concert|art)\\b/i.test(t.title)&&!/artificial|martial|party/i.test(t.title)&&/doc/i.test(t.title))') is True)
            m = ev('''()=>[thMatch(TH_BY.aifiction,{t:"movies",n:"Ex Machina",y:"2014",r:7.7,c:"1"}), thMatch(TH_BY.aifiction,{t:"movies",n:"Some Random Comedy",y:"2014",r:7.7,c:"1"}),
                thMatch(TH_BY.aidoc,{t:"movies",n:"Totally Unrelated",genre:"Documentary",plot:"A man cooks dinner.",y:"2020",r:7}), thMatch(TH_BY.aidoc,{t:"movies",n:"AlphaGo",genre:"Documentary",y:"2017",r:7.8}),
                thMatch(TH_BY.aidoc,{t:"movies",n:"Robot Rock Concert",genre:"Documentary, Music",y:"2017",r:7.8})]''')
            chk('B_strict_matcher', m[0] >= 4 and m[1] == 0 and m[2] == 0 and m[3] >= 4 and m[4] == 0, m)
            # outlier path: a primed subtitled-foreign category, one good title, one weak one, one duplicate-dub
            o = ev('''async()=>{ var cat={id:"9901",type:"movies",raw:"NORDIC TEST",up:"\\u272A NORDIC TEST",code:"EN",title:"Nordic test",order:1,genres:["General"],sources:["Other"],fdub:true};
                catById["movies:9901"]=cat; if(cats.movies.indexOf(cat)<0) cats.movies.push(cat);
                function mk(id,n,r,rq,dub){return {t:"movies",id:id,n:n,y:"2012",ic:"http://x/p.jpg",ext:"mp4",r:r,rq:rq,a:1,tm:"",c:"9901",dub:dub||undefined};}
                cache["movies:9901"]=[mk(11,"Nordic Gem Noir A",7.6,3),mk(12,"Nordic Gem Noir B",7.7,3),mk(13,"Nordic Gem Noir C",7.8,3),mk(14,"Nordic Gem Noir D",7.5,3),mk(15,"Nordic Gem Noir E",7.5,3),mk(16,"Nordic Gem Noir F",7.4,3),mk(17,"Nordic Gem Noir G",7.9,3),mk(18,"Nordic Gem Noir H",7.4,3),mk(19,"Nordic Gem Noir I",7.4,3),mk(20,"Nordic Gem Noir J",7.4,3),mk(2,"Nordic Weak Noir",5.1,3),mk(3,"Nordic Dubbed Noir",7.4,3,true)];
                var vis=catVisibleV(cat); var t=TH_BY.nordicnoir; var l=await thItems(t,"movies"); return {vis:vis,names:l.map(function(x){return x.n+(x.ol?"*":"")}).slice(0,30),n:l.length}; }''')
            chk('C_outlier_visible_cat', o['vis'] is True, o)
            names = o['names']
            chk('C_outlier_in', sum(1 for n in names if n.startswith('Nordic Gem Noir')) == 8, names)   # n==0: row short in synthetic catalogue
            chk('C_weak_and_dub_out', not any(n.startswith('Nordic Weak') or n.startswith('Nordic Dubbed') for n in names), names)
        for ty in ('movies', 'series'):
            sim = ev(SIM, ty)
            chk('D_%s_%s_8_rows_stable' % (prof, ty), all(len(d['o']) == 8 and d['same'] for d in sim))
            chk('D_%s_%s_2_discovery' % (prof, ty), all(d['disc'] == 2 for d in sim), [d['disc'] for d in sim])
            chk('D_%s_%s_unique_rows' % (prof, ty), all(len(set(d['o'])) == 8 for d in sim))
            rep3 = sum(1 for i in range(3, len(sim)) for t in sim[i]['o'] if any(t in sim[j]['o'] for j in range(i - 3, i)))
            chk('D_%s_%s_no_repeat_3d' % (prof, ty), rep3 <= 2, rep3)
            rep7 = sum(1 for i in range(7, len(sim)) for t in sim[i]['o'] if any(t in sim[j]['o'] for j in range(i - 7, i)))
            chk('D_%s_%s_rare_repeat_7d' % (prof, ty), rep7 <= 0.06 * 8 * 14, rep7)
            chk('D_%s_%s_world_every_day' % (prof, ty), sum(1 for d in sim if d['w'] > 0) >= 19, [d['w'] for d in sim])
            if prof == 'Celia': chk('D_celia_%s_british_top3' % ty, sum(1 for d in sim if d['uk3'] > 0) >= 11, [d['uk3'] for d in sim])
        pg.close()
    chk('Z_no_page_errors', not errs, errs[:5])
    b.close()
print('PASS' if not fails else 'FAIL ' + ', '.join(fails))
