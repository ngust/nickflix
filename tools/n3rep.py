import json,sys
d=json.load(open(sys.argv[1]))['res']
def ok(r,k): return (r.get(k) or {}).get('n',0)
rows=[]; 
for tid,r in d.items():
    best=max(ok(r,'movies'),ok(r,'series'))
    rows.append((best,tid,r))
tot=len(rows); good=sum(1 for b,_,_ in rows if b>=8)
print('themes',tot,'>=8 titles:',good,'  <8:',tot-good)
low=[(b,t,r) for b,t,r in rows if b<8]
for b,t,r in sorted(low): print(' LOW',t,'m',ok(r,'movies'),'s',ok(r,'series'),r['title'][:40], 'n3' if r['n3'] else 'old')
if len(sys.argv)>2:
    for b,t,r in sorted(rows,reverse=True)[:0]: pass
