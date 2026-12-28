"""Targeted test for nfproxy 4.24.0 YouTube trailer resolver/proxy & /status youtube field."""
import json, os, socket, subprocess, sys, tempfile, time, urllib.request

REPO = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
PROXY = os.path.join(REPO, "proxy", "nfproxy.py")

def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]

def get_json(url, method="GET", body=None):
    data = json.dumps(body).encode() if body is not None else None
    hdrs = {"Content-Type": "application/json"} if data is not None else {}
    req = urllib.request.Request(url, data=data, headers=hdrs, method=method)
    with urllib.request.urlopen(req, timeout=15) as r:
        return r.status, json.loads(r.read().decode())

def main():
    port = free_port()
    with tempfile.TemporaryDirectory() as td:
        env = dict(os.environ)
        env["NF_PORT"] = str(port)
        env["NF_BIND"] = "127.0.0.1"
        env["NF_YT_AUTH_FILE"] = os.path.join(td, ".yt_auth.json")
        env["NF_YT_COOKIES"] = os.path.join(td, ".yt_cookies.txt")
        env["NF_SPOOL"] = "0"
        proc = subprocess.Popen([sys.executable, PROXY], env=env, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        try:
            base = f"http://127.0.0.1:{port}"
            for _ in range(40):
                try:
                    with urllib.request.urlopen(base + "/health", timeout=1) as r:
                        if r.status == 200: break
                except Exception:
                    time.sleep(0.1)
            else:
                raise RuntimeError("nfproxy failed to start")

            # 1. /status includes youtube section with default account
            st, sj = get_json(base + "/status")
            assert st == 200 and "youtube" in sj, "missing youtube in /status"
            assert sj["youtube"]["account"] == "nicholasgust@gmail.com"
            assert sj["youtube"]["enabled"] is True

            # 2. /yt/account updates account & enabled without leaking secrets
            st, aj = get_json(base + "/yt/account", method="POST", body={"account": "nicholasgust@gmail.com", "enabled": False})
            assert st == 200 and aj["enabled"] is False
            st, aj = get_json(base + "/yt/account", method="POST", body={"account": "nicholasgust@gmail.com", "enabled": True})
            assert st == 200 and aj["enabled"] is True
            assert "cookies" not in aj and "oauth_token" not in aj

            # 3. Live /yt/info + /yt/stream 206 Range test
            st, ij = get_json(base + "/yt/info?v=YoHD9XEInc0&acct=1")
            assert st == 200 and ij.get("ok") is True, f"yt/info failed: {ij}"
            assert ij["mode"] in ("muxed", "split", "hls")
            assert ij["video_url"].startswith("/yt/stream?v=YoHD9XEInc0")

            req = urllib.request.Request(base + ij["video_url"], headers={"Range": "bytes=0-2047"})
            with urllib.request.urlopen(req, timeout=15) as r:
                data = r.read()
                assert r.status in (200, 206), f"unexpected status {r.status}"
                assert len(data) == 2048, f"expected 2048 bytes, got {len(data)}"
            print(f"PASS: nfproxy /yt/* (mode={ij['mode']}, quality={ij['quality']}, range=2048B)")
        finally:
            proc.terminate()
            try: proc.wait(timeout=3)
            except Exception: proc.kill()

if __name__ == "__main__":
    main()
