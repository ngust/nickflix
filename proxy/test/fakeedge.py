"""4.19.5 fake stream host: 407 for REFUSE_IDS, TS data otherwise. /stat reports its connection counts."""
import asyncio, json, os, re, sys
REFUSE = set(int(x) for x in os.environ.get("REFUSE_IDS", "").split(",") if x.strip())
STAT = {"cur": 0, "max": 0, "opens": 0}
async def h(r, w):
    line = (await r.readline()).decode()
    while True:
        l = await r.readline()
        if l in (b"\r\n", b"\n", b""): break
    path = line.split()[1]
    if path == "/stat":
        b = json.dumps(STAT).encode(); w.write(b"HTTP/1.1 200 OK\r\nContent-Length: %d\r\n\r\n" % len(b) + b); await w.drain(); w.close(); return
    STAT["cur"] += 1; STAT["opens"] += 1; STAT["max"] = max(STAT["max"], STAT["cur"])
    try:
        m = re.search(r"/s/(\d+)\.ts", path)
        if m and int(m.group(1)) in REFUSE:
            w.write(b"HTTP/1.1 407 Proxy Authentication Required\r\nContent-Length: 0\r\n\r\n")
        else:
            data = b"".join(b"\x47" + bytes(187) for _ in range(1200))
            w.write(b"HTTP/1.1 200 OK\r\nContent-Type: video/mp2t\r\n\r\n" + data)
        await w.drain()
    except Exception: pass
    finally:
        STAT["cur"] -= 1
        try: w.close()
        except Exception: pass
async def main():
    s = await asyncio.start_server(h, "127.0.0.2", int(sys.argv[1]))
    async with s: await s.serve_forever()
asyncio.run(main())
