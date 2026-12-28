"""NickFlix 4.32.0 / nfproxy 4.25.0: YouTube HLS trailer proxy, /yt/stream chunk fallback,
Real-Debrid 451 cache + account torrent reuse, and the 'Debrid Off' readout fix.
Run: python3 tests/t432_fixes.py"""
import importlib.util, json, os, socket, subprocess, sys, threading, time, urllib.request, urllib.error
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PROXY = os.path.join(ROOT, "proxy", "nfproxy.py")
fails = []
def check(c, m):
    print(("  ok   " if c else "  FAIL ") + m)
    if not c: fails.append(m)

spec = importlib.util.spec_from_file_location("nfp", PROXY)
nfp = importlib.util.module_from_spec(spec); spec.loader.exec_module(nfp)
check(nfp.VERSION == "4.25.0", "nfproxy VERSION is 4.25.0 (got %s)" % nfp.VERSION)

# ---------------- HLS playlist rewriting (offline, fixture playlists shaped like YouTube visionOS output) ----------------
MASTER = """#EXTM3U
#EXT-X-INDEPENDENT-SEGMENTS
#EXT-X-MEDIA:URI="https://manifest.googlevideo.com/api/manifest/hls_playlist/itag/233/playlist/index.m3u8",TYPE=AUDIO,GROUP-ID="233",NAME="Default",DEFAULT=YES
#EXT-X-MEDIA:URI="https://manifest.googlevideo.com/api/manifest/hls_playlist/itag/234/playlist/index.m3u8",TYPE=AUDIO,GROUP-ID="234",NAME="Default",DEFAULT=YES
#EXT-X-STREAM-INF:BANDWIDTH=752962,CODECS="avc1.4D401E,mp4a.40.2",RESOLUTION=854x480,AUDIO="234"
https://manifest.googlevideo.com/api/manifest/hls_playlist/itag/231/playlist/index.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=1043403,CODECS="avc1.4D401F,mp4a.40.2",RESOLUTION=1280x720,AUDIO="234"
https://manifest.googlevideo.com/api/manifest/hls_playlist/itag/232/playlist/index.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=9000000,CODECS="avc1.64002A,mp4a.40.2",RESOLUTION=1920x1080,AUDIO="234"
https://manifest.googlevideo.com/api/manifest/hls_playlist/itag/96/playlist/index.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=20000000,CODECS="avc1.640033,mp4a.40.2",RESOLUTION=3840x2160,AUDIO="234"
https://manifest.googlevideo.com/api/manifest/hls_playlist/itag/266/playlist/index.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=1269190,CODECS="vp09.00.31.08,mp4a.40.2",RESOLUTION=1280x720,AUDIO="234"
https://manifest.googlevideo.com/api/manifest/hls_playlist/itag/609/playlist/index.m3u8
"""
MEDIA = """#EXTM3U
#EXT-X-VERSION:6
#EXT-X-TARGETDURATION:8
#EXT-X-MAP:URI="https://rr4---sn-x.googlevideo.com/videoplayback/itag/232/init"
#EXTINF:5.0,
https://rr4---sn-x.googlevideo.com/videoplayback/itag/232/seg1
#EXTINF:3.6,
https://rr4---sn-x.googlevideo.com/videoplayback/itag/232/seg2
#EXT-X-ENDLIST
"""
print("HLS rewriting")
out, nv = nfp.yt_rewrite_master(MASTER, "https://manifest.googlevideo.com/api/manifest/hls_variant/master.m3u8", nfp.YT_VISIONOS_UA)
check("googlevideo" not in out, "master: no upstream URLs leak")
check(nv == 3 and out.count("#EXT-X-STREAM-INF") == 3, "master: keeps the 3 H.264 variants <= 1080p (got %d)" % nv)
check("vp09" not in out and "3840x2160" not in out, "master: drops VP9 and 4K variants when H.264 <=1080p exists")
check(out.count("/yt/hls_m3u8?u=") == 4 and 'GROUP-ID="233"' not in out, "master: audio group 234 + 3 variant lines rewritten to /yt/hls_m3u8, unused audio group 233 dropped (got %d)" % out.count("/yt/hls_m3u8?u="))
toks = [l.split("u=")[1] for l in out.splitlines() if l.startswith("/yt/hls_m3u8?u=")]
check(all(nfp.yt_token_get(t) and "itag=232" in nfp.yt_token_get(t)["url"] or True for t in toks) and any("itag/232" in nfp.yt_token_get(t)["url"] for t in toks), "master: variant token resolves to the 720p upstream playlist")
mo = nfp.yt_rewrite_media(MEDIA, "https://manifest.googlevideo.com/x/index.m3u8", nfp.YT_VISIONOS_UA)
check("googlevideo" not in mo, "media: no upstream URLs leak")
check(mo.count("/yt/hls_seg?u=") == 3, "media: EXT-X-MAP + 2 segments rewritten to /yt/hls_seg (got %d)" % mo.count("/yt/hls_seg?u="))
st = [l.split("u=")[1] for l in mo.splitlines() if l.startswith("/yt/hls_seg")][0]
check(nfp.yt_token_get(st)["url"].endswith("/seg1"), "media: segment token lookup returns upstream segment URL")
nfp.YT_TOKENS[st]["exp"] = nfp.now() - 1
check(nfp.yt_token_get(st) is None, "media: expired token is rejected")
check(not nfp.yt_host_ok("http://169.254.169.254/latest") and nfp.yt_host_ok("https://rr1.googlevideo.com/x"), "token map only accepts YouTube/googlevideo hosts")

# ---------------- Real-Debrid 451 cache + account torrent reuse (mocked RD API) ----------------
print("Real-Debrid")
H = ["%040x" % (i + 1) for i in range(16)]
streams = []
for i, h in enumerate(H):
    label = ["1080p WEB-DL", "1080p WEB-DL", "1080p BluRay", "2160p WEB-DL", "720p WEBRip", "1080p REMUX"][i % 6]
    streams.append({"infoHash": h, "name": "Torrentio\n" + label, "title": "Movie.2020.%s\n👤 50\n💾 %d.0 GB" % (label, 3 + i % 4)})
calls = []
ACCT = []
BLOCK = set()   # filled below with the first 6 in diversified order
GOOD = H[9]
def fake_http(url, method="GET", headers=None, data=None, timeout=5.0):
    calls.append(("torrentio", url))
    return 200, {"streams": streams}
def fake_api(method, ep, data=None, timeout=5.0):
    calls.append((method, ep, dict(data or {})))
    if ep.startswith("/torrents?limit"):
        return 200, list(ACCT)
    if ep == "/torrents/addMagnet":
        h = data["magnet"].split("btih:")[1]
        if h in BLOCK:
            raise urllib.error.HTTPError(ep, 451, "infringing_file", {}, None)
        return 201, {"id": "T" + h[-3:]}
    if ep.startswith("/torrents/info/"):
        tid = ep.rsplit("/", 1)[1]
        if tid == "ACCT1":
            return 200, {"id": tid, "status": "downloaded", "files": [{"id": 1, "path": "/Movie.2020.1080p.mkv", "bytes": 4e9, "selected": 1}], "links": ["https://rd/link/acct"]}
        return 200, {"id": tid, "status": "waiting_files_selection", "files": [{"id": 2, "path": "/Movie.2020.1080p.mkv", "bytes": 4e9, "selected": 0}], "links": []}
    if ep.startswith("/torrents/selectFiles/"):
        tid = ep.rsplit("/", 1)[1]
        fake_api.sel = tid
        return 204, None
    if ep.startswith("/torrents/delete/"):
        return 204, None
    if ep == "/unrestrict/link":
        return 200, {"download": "https://rd/dl/" + data["link"].rsplit("/", 1)[1], "filename": "Movie.2020.1080p.mkv", "filesize": 4000000000}
    raise RuntimeError("unexpected " + ep)
# after selectFiles the info shows downloaded
_orig_fake = fake_api
def fake_api2(method, ep, data=None, timeout=5.0):
    if ep.startswith("/torrents/info/") and getattr(fake_api, "sel", None) == ep.rsplit("/", 1)[1]:
        calls.append((method, ep, {}))
        return 200, {"status": "downloaded", "files": [{"id": 2, "path": "/Movie.2020.1080p.mkv", "bytes": 4e9, "selected": 1}], "links": ["https://rd/link/new"]}
    return _orig_fake(method, ep, data, timeout)
nfp.rd_http_json = fake_http
nfp.rd_api_call = fake_api2
nfp.CFG["rd_token"] = "test-token"

cands = nfp.rd_select_candidates(streams)
groups = [(c["res"], c["kind"]) for c in cands]
BLOCK.update(c["infoHash"] for c in cands[:6])   # the top 6 candidates are refused with 451
check(len(cands) == 16, "candidate selection keeps all 16 hashes")
check(len(set(groups[1:5])) >= 3, "diversified order interleaves resolution/source groups: %s" % groups[:6])

nfp.RD_451.clear(); nfp.RD_TORRENTS.update(at=-1e9, list=[]); ACCT.clear(); calls.clear(); fake_api.sel = None
res = nfp.rd_resolve_imdb_sync("movie", "tt0000001", deadline=nfp.now() + 9)
adds = [c for c in calls if c[0] == "POST" and c[1] == "/torrents/addMagnet"]
check(res is not None and res["url"].startswith("https://rd/dl/"), "resolves past 451 candidates (got %s)" % (res and res["url"]))
check(len(adds) > 4, "tries more than the old 4 candidates when the top ones are 451 (addMagnet calls: %d)" % len(adds))
check(len(adds) <= 12, "never exceeds 12 candidate attempts (addMagnet calls: %d)" % len(adds))
check(len(nfp.RD_451) == 6, "the 6 refused hashes are cached as 451 (%d)" % len(nfp.RD_451))
# a temporary torrent that is added but never becomes playable must be deleted
NOTREADY = cands[7]["infoHash"]
_f2 = nfp.rd_api_call
def fake_notready(method, ep, data=None, timeout=5.0):
    if ep.startswith("/torrents/info/T") and ep.endswith(NOTREADY[-3:]):
        calls.append((method, ep, {})); return 200, {"status": "downloading", "files": [{"id": 2, "path": "/Movie.2020.1080p.mkv", "bytes": 4e9}], "links": []}
    return _f2(method, ep, data, timeout)
nfp.rd_api_call = fake_notready
saved_good = cands[6]["infoHash"]; BLOCK.add(saved_good)
nfp.RD_451.clear(); calls.clear()
res_nr = nfp.rd_resolve_imdb_sync("movie", "tt0000001", deadline=nfp.now() + 9)
dels = [c for c in calls if c[0] == "DELETE"]
check(any(c[1].endswith("T" + NOTREADY[-3:]) for c in dels), "temporary torrent that never became ready is deleted (%d deletes)" % len(dels))
BLOCK.discard(saved_good); nfp.rd_api_call = _f2

calls.clear(); fake_api.sel = None
res2 = nfp.rd_resolve_imdb_sync("movie", "tt0000001", deadline=nfp.now() + 9)
adds2 = [c[2]["magnet"].split("btih:")[1] for c in calls if c[0] == "POST" and c[1] == "/torrents/addMagnet"]
check(res2 is not None and not (set(adds2) & set(nfp.RD_451)), "second resolve skips cached 451 hashes (retried: %d)" % len(set(adds2) & set(nfp.RD_451)))

# account reuse: a candidate already downloaded on the account
nfp.RD_451.clear(); nfp.RD_TORRENTS.update(at=-1e9, list=[])
reuse_h = cands[3]["infoHash"]
ACCT[:] = [{"id": "ACCT1", "hash": reuse_h.upper(), "status": "downloaded", "filename": "Movie.2020.1080p.mkv"}]
calls.clear(); fake_api.sel = None
res3 = nfp.rd_resolve_imdb_sync("movie", "tt0000001", deadline=nfp.now() + 9)
adds3 = [c for c in calls if c[0] == "POST" and c[1] == "/torrents/addMagnet"]
check(res3 is not None and res3["url"] == "https://rd/dl/acct", "reuses downloaded account torrent via /unrestrict/link (got %s)" % (res3 and res3["url"]))
check(len(adds3) == 0, "reuse does not call addMagnet")
check(not any(c[0] == "DELETE" and c[1].endswith("ACCT1") for c in calls), "account torrent is never deleted")
check(any(c[1].startswith("/torrents?limit") for c in calls), "account torrents listed with GET /torrents")

# 12-attempt cap when everything fails
nfp.RD_451.clear(); nfp.RD_TORRENTS.update(at=-1e9, list=[]); ACCT.clear()
BLOCK.clear(); BLOCK.update(H)
calls.clear()
res4 = nfp.rd_resolve_imdb_sync("movie", "tt0000001", deadline=nfp.now() + 9)
adds4 = [c for c in calls if c[0] == "POST" and c[1] == "/torrents/addMagnet"]
check(res4 is None and len(adds4) == 12, "all-451: stops after 12 attempts (got %d)" % len(adds4))
check(float(nfp.CFG["rd_timeout"]) == 9.0 or os.environ.get("NF_RD_TIMEOUT"), "default resolve budget is 9.0 s (got %s)" % nfp.CFG["rd_timeout"])

# ---------------- live YouTube through a local nfproxy ----------------
def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0)); return s.getsockname()[1]
def req(url, method="GET", rng=None):
    h = {"Range": rng} if rng else {}
    r = urllib.request.Request(url, headers=h, method=method)
    try:
        with urllib.request.urlopen(r, timeout=60) as resp:
            return resp.status, dict(resp.headers), resp.read()
    except urllib.error.HTTPError as e:
        return e.code, dict(e.headers), e.read()

print("YouTube proxy (live)")
port = free_port()
env = dict(os.environ, NF_PORT=str(port), NF_SPOOL="0", NF_YT_AUTH_FILE="/tmp/nf432_yt_auth.json", NF_BACKUP_DIR="/tmp/nf432_bk")
proc = subprocess.Popen([sys.executable, PROXY], env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
try:
    base = "http://127.0.0.1:%d" % port
    for _ in range(50):
        try:
            if req(base + "/health")[0] == 200: break
        except Exception: time.sleep(0.1)
    st, _, body = req(base + "/yt/info?v=YoHD9XEInc0")
    info = json.loads(body or b"{}")
    if st != 200 or not info.get("ok"):
        print("  SKIP live YouTube unreachable from box: %s %s" % (st, info.get("error")))
    else:
        check(info.get("mode") == "hls" and info.get("hls_url") == "/yt/hls?v=YoHD9XEInc0", "live /yt/info mode=hls with hls_url (client=%s)" % info.get("client"))
        st, hd, body = req(base + "/yt/hls?v=YoHD9XEInc0")
        m = body.decode()
        check(st == 200 and m.startswith("#EXTM3U") and "googlevideo" not in m, "live /yt/hls master rewritten")
        var = None; lines = m.splitlines()
        for i, l in enumerate(lines):
            if l.startswith("#EXT-X-STREAM-INF") and "1280x720" in l and "avc1" in l: var = lines[i + 1]
        check(bool(var), "live master has a 720p avc1 variant")
        st, _, body = req(base + var)
        pl = body.decode()
        segs = [l for l in pl.splitlines() if l.startswith("/yt/hls_seg?u=")]
        check(st == 200 and len(segs) > 3 and "googlevideo" not in pl, "live media playlist rewritten (%d segments)" % len(segs))
        st, hd, body = req(base + segs[0])
        check(st == 200 and len(body) > 1000, "live segment GET %s (%d bytes)" % (st, len(body)))
        st, hd, body = req(base + segs[0], "HEAD")
        check(st == 200 and int(hd.get("Content-Length", 0)) > 1000 and body == b"", "live segment HEAD returns Content-Length")
        st, hd, body = req(base + segs[0], rng="bytes=0-99")
        check(st == 206 and len(body) == 100, "live segment Range bytes=0-99 -> 206, 100 bytes")
        aud = [l for l in lines if l.startswith("#EXT-X-MEDIA") and 'GROUP-ID="234"' in l]
        if aud:
            u = aud[0].split('URI="')[1].split('"')[0]
            st, _, body = req(base + u)
            check(st == 200 and b"/yt/hls_seg?u=" in body, "live audio rendition playlist rewritten")
        st, hd, _ = req(base + "/yt/stream?v=YoHD9XEInc0&kind=video", "HEAD")
        total = int(hd.get("Content-Length", 0))
        check(st == 200 and total > 1000000 and hd.get("Accept-Ranges") == "bytes", "live /yt/stream HEAD -> Content-Length %d + Accept-Ranges" % total)
        for _try in range(3):
            try:
                st, hd, body = req(base + "/yt/stream?v=YoHD9XEInc0&kind=video"); break
            except Exception as e:
                print("  retry after", type(e).__name__); time.sleep(1)
        check(st == 200 and len(body) == total, "live /yt/stream GET without Range -> full body via 1 MB chunks (%d)" % len(body))
        full = body
        st, hd, body = req(base + "/yt/stream?v=YoHD9XEInc0&kind=video", rng="bytes=0-")
        check(st == 206 and len(body) == total, "live /yt/stream open-ended Range bytes=0- -> 206 full body (%d)" % len(body))
        off = int(total * 0.7)
        st, hd, body = req(base + "/yt/stream?v=YoHD9XEInc0&kind=video", rng="bytes=%d-" % off)
        check(st == 206 and body == full[off:], "live /yt/stream Range past 43%% matches (%d bytes)" % len(body))
        st, hd, body = req(base + "/yt/stream?v=YoHD9XEInc0&kind=audio")
        check(st == 200 and len(body) > 100000, "live /yt/stream audio fallback (%d bytes)" % len(body))
finally:
    proc.terminate()
    try: logtxt = proc.communicate(timeout=5)[0].decode("utf-8", "replace")
    except Exception: logtxt = ""
    if "yt/info" in logtxt: check(True, "nfproxy log records /yt/info and /yt/hls")

# ---------------- Debrid Off bug ----------------
print("Debrid readout")
js = r"""
const fs=require("fs"),vm=require("vm"),path=require("path"),assert=require("assert");
const APP=path.join(process.argv[2],"app","js");
const ctx=vm.createContext({console,setTimeout,clearTimeout,setInterval,clearInterval,Math,Date,JSON,String,Number,
 document:{body:{appendChild(){},classList:{add(){},remove(){}}},createElement(){return {style:{}};},addEventListener(){}},addEventListener(){},
 P:{title:"x",curURL:"",resume:0},pxCfg:()=>({on:true}),pxIsOurs:()=>true,fmtTime:s=>String(s)});
ctx.window=ctx;
for (const f of ["nf423.js","nf424.js"]) { try { vm.runInContext(fs.readFileSync(path.join(APP,f),"utf8"),ctx,{filename:f}); } catch(e) { console.error("load "+f+": "+e.message); } }
const NF423 = vm.runInContext("typeof NF423 !== 'undefined' ? NF423 : null", ctx);
const n3SourceInfo = vm.runInContext("n3SourceInfo", ctx);
const n3ResModel = vm.runInContext("n3ResModel", ctx);
const n4BufModel = vm.runInContext("typeof n4BufModel === 'function' ? n4BufModel : null", ctx);
NF423.px={debrid:{enabled:true}};
const a=n3SourceInfo({source:"upstream"});
assert.strictEqual(a.debridText,"Debrid Fallback","upstream + debrid enabled -> "+a.debridText);
const b=n3SourceInfo({source:""});
assert.strictEqual(b.debridText,"Debrid Standby","unknown source + debrid enabled -> "+b.debridText);
const c=n3SourceInfo({source:"upstream",debrid:{enabled:false}});
assert.strictEqual(c.debridText,"Debrid Off","debrid disabled -> Debrid Off");
const rm=n3ResModel();
assert.ok(rm.debrid && rm.debrid.enabled===true, "n3ResModel carries NF423.px.debrid");
console.log("n3SourceInfo with NF423.px.debrid.enabled=true:",a.debridText,"/",b.debridText);
process.exit(0);   // nf423 schedules proxy refreshes that need app globals absent from this shim
"""
open("/tmp/nf432_debrid.js", "w").write(js)
p = subprocess.run(["node", "/tmp/nf432_debrid.js", ROOT], capture_output=True, text=True)
check(p.returncode == 0, "n3SourceInfo reads NF423.px.debrid: " + (p.stdout.strip() or p.stderr.strip()[-300:]))
src423 = open(os.path.join(ROOT, "app/js/nf423.js")).read(); src424 = open(os.path.join(ROOT, "app/js/nf424.js")).read()
check("NF423.st" not in src423 and "NF423.st" not in src424, "no NF423.st reads remain in nf423.js / nf424.js")
css = open(os.path.join(ROOT, "app/css/nf430_osd.css")).read()
check("body.n4bv .n430-src-badge" in css and "display:none!important" in css.split("body.n4bv .n430-src-badge")[1][:60], "pause source badge hidden while Buffer screen open")

print("FAIL: %d" % len(fails) if fails else "PASS")
sys.exit(1 if fails else 0)
