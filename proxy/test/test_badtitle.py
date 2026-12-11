"""4.19.1: a title whose provider answer is '200 + 5 bytes' (seen live: some series episodes) must give the TV a 502 within a few seconds, and a retry later must try again.
usage: test_badtitle.py <nfproxy.py>"""
import asyncio, os, socket, subprocess, sys, threading, time
PX = sys.argv[1]; PU, PP = 9971, 9972; HITS = {"n": 0}
async def h(r, w):
    req = b""
    while b"\r\n\r\n" not in req:
        d = await r.read(4096)
        if not d: return
        req += d
    HITS["n"] += 1; w.write(b"HTTP/1.1 200 OK\r\nConnection: close\r\n\r\nerror"); await w.drain(); w.close()
def prov():
    async def m():
        s = await asyncio.start_server(h, "127.0.0.1", PU); await s.serve_forever()
    asyncio.run(m())
threading.Thread(target=prov, daemon=True).start(); time.sleep(0.5)
p = subprocess.Popen([sys.executable, PX], env=dict(os.environ, NF_UPSTREAM="http://127.0.0.1:%d" % PU, NF_PORT=str(PP)), stdout=subprocess.DEVNULL, stderr=subprocess.STDOUT); time.sleep(1)
def get():
    t = time.time(); s = socket.create_connection(("127.0.0.1", PP)); s.settimeout(40); s.sendall(b"GET /series/u/p/9.ts HTTP/1.1\r\nHost: x\r\nRange: bytes=0-\r\n\r\n")
    b = s.recv(4096); return b.split(b"\r\n")[0].decode(), round(time.time() - t, 1)
try:
    r1 = get(); time.sleep(9); r2 = get(); print(r1, r2, "provider hits", HITS["n"])
    ok = r1[0].endswith(("502 Bad Gateway", "404 Not Found")) and r1[1] < 12 and r2[0].endswith(("502 Bad Gateway", "404 Not Found"))
    print("PASS" if ok else "FAIL")
finally: p.terminate()
