"""local check for 4.18.1: RSS behaviour, seek storm opens, tail-probe (2 clients), byte exactness. usage: memtest.py <nfproxy.py>"""
import asyncio, os, socket, subprocess, sys, threading, time, json, random, urllib.request
PX=sys.argv[1]; PU, PP = 9951, 9952; SIZE=900*1048576
def byte_at(off,n): 
    b=bytearray(n)
    for i in range(0,n,4096):
        k=off+i; b[i:i+8]=k.to_bytes(8,"big")
    return bytes(b)
ST={"cur":0,"max":0,"opens":0}
async def h(r,w):
    req=b""
    while b"\r\n\r\n" not in req:
        d=await r.read(4096)
        if not d: return
        req+=d
    path=req.split()[1].decode()
    if path=="/__st":
        b=json.dumps(ST).encode(); w.write(b"HTTP/1.1 200 OK\r\nContent-Length: %d\r\n\r\n"%len(b)+b); await w.drain(); w.close(); return
    if not path.startswith("/cdn"):
        w.write(("HTTP/1.1 302 Found\r\nLocation: http://127.0.0.1:%d/cdn%s\r\nContent-Length: 0\r\n\r\n"%(PU,path)).encode()); await w.drain(); w.close(); return
    ST["cur"]+=1; ST["opens"]+=1; ST["max"]=max(ST["max"],ST["cur"])
    try:
        import re; m=re.search(rb"Range: bytes=(\d+)-",req); off=int(m.group(1)) if m else 0
        w.write(("HTTP/1.1 206 Partial Content\r\nContent-Range: bytes %d-%d/%d\r\nContent-Length: %d\r\n\r\n"%(off,SIZE-1,SIZE,SIZE-off)).encode())
        t0=time.time(); sent=0
        while off<SIZE and not r.at_eof():
            n=random.choice([1460,8192,30000,65536,131072]); n=min(n,SIZE-off); n-=n%4096 if n>4096 else 0
            w.write(byte_at(off,n) if n%4096==0 else bytes(n)); off+=n; sent+=n; await w.drain()
            rate=40e6 if sent<150e6 else 1.2e6
            ah=sent/rate-(time.time()-t0)
            if ah>0: await asyncio.sleep(min(ah,0.05))
    except Exception: pass
    finally: ST["cur"]-=1
def prov():
    async def m():
        s=await asyncio.start_server(h,"127.0.0.1",PU); await s.serve_forever()
    asyncio.run(m())
threading.Thread(target=prov,daemon=True).start(); time.sleep(0.5)
env=dict(os.environ,NF_UPSTREAM="http://127.0.0.1:%d"%PU,NF_PORT=str(PP),NF_RING_MB="96",NF_VOD_AHEAD_MB="160",NF_VOD_IDLE="4",
         MALLOC_ARENA_MAX="2",MALLOC_MMAP_THRESHOLD_="131072",MALLOC_TRIM_THRESHOLD_="4194304")
p=subprocess.Popen([sys.executable,PX],env=env,stdout=open("/tmp/memtest_px.log","w"),stderr=subprocess.STDOUT); time.sleep(1)
def rss(): return int([l for l in open("/proc/%d/status"%p.pid) if l.startswith("VmRSS")][0].split()[1])//1024
def st(): return json.loads(urllib.request.urlopen("http://127.0.0.1:%d/status"%PP).read())
def pst(): return json.loads(urllib.request.urlopen("http://127.0.0.1:%d/__st"%PU).read())
V="/movie/u/p/1.mkv"
def req(off):
    s=socket.create_connection(("127.0.0.1",PP)); s.sendall(("GET %s HTTP/1.1\r\nRange: bytes=%d-\r\n\r\n"%(V,off)).encode())
    b=b""
    while b"\r\n\r\n" not in b: b+=s.recv(65536)
    h,_,rest=b.partition(b"\r\n\r\n"); return s,rest
def check(off,data):
    bad=0
    for i in range(0,len(data)-8,4096):
        k=off+i
        if k%4096==0 and data[i:i+8]!=k.to_bytes(8,"big") and data[i:i+8]!=bytes(8): bad+=1
    return bad
out={"rss_start":rss()}
# 1. play 60 s, reading at ~4 MB/s
s,b=req(0); got=len(b); t0=time.time(); bad=0; mx=0; buf=bytearray(b)
while time.time()-t0<60:
    d=s.recv(262144)
    if not d: break
    buf+=d; got+=len(d)
    if len(buf)>8<<20: bad+=check(got-len(buf),bytes(buf[:len(buf)//4096*4096])) ; del buf[:len(buf)//4096*4096]
    time.sleep(len(d)/4e6); mx=max(mx,rss())
s.close(); out["play"]={"mb":got>>20,"bad":bad,"rss_peak":mx,"rss_end":rss(),"status_rss":st().get("rss_mb"),"vod":st().get("vod")}
# 2. seek storm 15 quick seeks
o0=pst()["opens"]; r0=st()["vod_restarts"]; T=[]
for i in range(15):
    off=random.randrange(0,SIZE-(4<<20))//4096*4096; t=time.time(); s,b=req(off)
    while len(b)<1<<20:
        d=s.recv(262144)
        if not d: break
        b+=d
    T.append(round((time.time()-t)*1000)); bad+=check(off,b[:len(b)//4096*4096]); s.close(); time.sleep(0.05)
out["seek"]={"ms":T,"provider_opens":pst()["opens"]-o0,"restarts":st()["vod_restarts"]-r0,"bad":bad,"coalesced":st().get("seeks_coalesced")}
# 3. burst: 5 seeks fired without reading (TV scrubbing), then last one read
o0=pst()["opens"]; socks=[]
for i in range(5):
    socks.append(socket.create_connection(("127.0.0.1",PP))); socks[-1].sendall(("GET %s HTTP/1.1\r\nRange: bytes=%d-\r\n\r\n"%(V,(100+i*80)<<20)).encode()); time.sleep(0.05)
for x in socks[:-1]: x.close()
b=b""
while len(b)<2<<20:
    d=socks[-1].recv(262144)
    if not d: break
    b+=d
socks[-1].close(); out["burst"]={"provider_opens":pst()["opens"]-o0,"got_mb":len(b)>>20,"bad":check(420<<20,b.partition(b"\r\n\r\n")[2][:1<<20])}
# 4. tail probe: client A playing at 200MB, client B reads tail 1MB, A must continue
s,b=req(200<<20); a=len(b)
while a<4<<20: a+=len(s.recv(262144))
s2,b2=req(SIZE-(1<<20)); n2=len(b2)
while n2<1<<20:
    d=s2.recv(262144)
    if not d: break
    n2+=len(d)
s2.close(); t=time.time(); s.settimeout(20); a0=a
try:
    while a-a0<8<<20: a+=len(s.recv(262144))
    out["tailprobe"]={"A_continued":True,"s":round(time.time()-t,2)}
except Exception as e: out["tailprobe"]={"A_continued":False,"err":repr(e)}
s.close()
out["provider_max_concurrent"]=pst()["max"]
time.sleep(9); out["rss_idle_after"]=rss(); out["status_end"]={k:st().get(k) for k in ("rss_mb","ram_trims","upstream_opens","upstream_redirects","vod_restarts","seeks_coalesced","version")}
print(json.dumps(out,indent=1)); p.terminate()
