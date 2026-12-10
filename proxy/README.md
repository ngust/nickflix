# nfproxy – NickFlix home buffering proxy

A tiny always-on service for a NAS on the home network. The TV streams from the NAS; the NAS is the **only**
client of the IPTV provider (fits 1-connection accounts) and absorbs provider drops with a big local buffer.

```
TV (NickFlix 4.10, Settings > Playback > Home buffering proxy: On)
  └─ http://<nas>:8765/live|movie|series/<user>/<pass>/<id>.<ext>   (LAN)
       nfproxy  ── one connection ──>  provider (NF_UPSTREAM)
```

## What it does
| | |
|---|---|
| **Live** | One upstream reader fills a RAM ring (default 96 MB ≈ 60–90 s HD). A TV that connects gets the last `NF_LEAD` (20) s as an instant burst, so its own buffer is full at once and it plays ~20 s behind live. Provider drop → reconnect with backoff (0.5…10 s) while the TV keeps playing out of the ring. 3 failures in a row on TS → switch upstream to HLS (segments are fed into the same TS stream), and back. TV reconnects to the same channel re-use the running upstream. |
| **VOD** | Read-ahead download (`NF_VOD_AHEAD_MB`, 192 MB) ahead of the TV; 4.19.1: head/tail probes (AVPlay reads the file header and index on every open/seek) are answered from small pinned copies or one side fetch and never replace the window; upstream drops resume with `Range` at the exact byte; TV seeks inside the window are served locally, seeks outside restart the single upstream. |
| **1 connection** | Global lock: switching channel / starting a movie closes the old upstream, waits `NF_GAP`, then opens the new one. Idle `NF_IDLE` s after the TV leaves → upstream closed. Nothing is fetched until the TV asks. |
| **Safety** | Only `/live/`, `/movie/`, `/series/` paths to the fixed `NF_UPSTREAM` host are relayed (not an open proxy). Credentials are part of the TV's request path and are never written to disk or logged (logs show `/live/*/*/<id>`); 4.19.4: the dead channel checker keeps the account the app sends in RAM only. |
| **Status** | `GET /health` → `ok`; `GET /status` → JSON (cushion seconds, kbps, drops, mode, clients). |

Stdlib-only Python 3.7+, single file. Memory ≈ ring + VOD read-ahead + ~30 MB.

## Install
* **Container Station (preferred):** copy this folder to the NAS (e.g. `/share/Container/nfproxy`), create
  `nfproxy.env` from `nfproxy.env.example`, then `docker compose up -d --build` (or Container Station →
  Applications → Create → paste `docker-compose.yml`).
* **Native:** Python3 QPKG/Entware python3 → `./nfproxy.sh start`. First-time steps: `INSTALL.md`.
  In-place updates: `DEPLOY.md`. Crash / hang restarts and reboot hooks: `AUTOSTART.md`.

Then in NickFlix put the address in `config.js` → `proxyUrls: ["http://<nas>:8765"]`, rebuild, and switch
**Settings › Playback › Home buffering proxy** to On. If the proxy stops answering, NickFlix plays direct.

## Test (no real IPTV)
`python3 test/test_proxy.py` – fake provider that drops live every 12 s and VOD every 6 MB, enforces/records
concurrent connections. Expect: continuous live stream, ≤1 provider connection, exact VOD bytes, HLS fallback.

## Profile backup (NickFlix 4.12)
NickFlix copies its profiles and settings here as a backup (the TV keeps the primary copy).

| Request | |
|---|---|
| `GET /backup/profiles` | latest copy (404 if none); `?file=profiles-…json` for an older one |
| `GET /backup/profiles/list` | metadata of all kept copies (time, profiles, names, score, default) |
| `PUT` / `POST /backup/profiles[?force=1]` | store `{"keys": {"nf_…": "<raw localStorage string>"}}` |

Stored in `NF_BACKUP_DIR` (default `backups/profiles/` next to `nfproxy.py`): `latest.json` + rotated
`profiles-YYYYmmdd-HHMMSS-mmm.json` (newest `NF_BACKUP_KEEP`=12, plus always the fullest). A default state
(one profile, no history) is refused over a real backup (409); `nf_account` is never stored.

## Dead live channels (4.19.4)
The TV app (4.22+) posts the live channel ids it can show to `POST /chk/ids` (with the account, kept in RAM only). While nothing
plays, the proxy probes them one at a time (a few hundred KB or ~3 s each, connection closed fully, `NF_GAP` + `NF_CHK_GAP` between),
retries a failure once a minute or more later, and lists channels that failed twice at `GET /chk/dead` (the app hides them).
Any TV stream request stops a run at once. Nightly (`NF_CHK_NIGHT`, default 1-6 on the NAS clock, after `NF_CHK_QUIET` = 900 s of quiet)
the dead ones and the `NF_CHK_BUDGET` (1500) oldest-checked channels are re-checked. `GET /chk/status` shows progress and the latest dead
channels; results are kept in `deadch.json` (ids and times only). `NF_CHK=0` turns it off.
4.19.5: a stream host refusing a channel (401, 403, 407, 451) is a failure like no data, so the channel is dead after its retry. After
`NF_CHK_REFUSE_CHECK` (3) refusals in a row one account-status call decides: account active = keep going, otherwise stop. On the retry pass, channels of a
stream host that refused `NF_CHK_HOST_DEAD` (5) times in a row are marked refused without a retry probe.

## Keep-alive / autostart (native QTS)
`keepalive.sh` starts the proxy only when `/health` does not answer. Run it from cron every 5 minutes:
`*/5 * * * * /share/<share>/nfproxy/keepalive.sh >/dev/null 2>&1 # nfproxy-keepalive`
(admin: add to `/etc/config/crontab`, then `crontab /etc/config/crontab && /etc/init.d/crond.sh restart`).
Undo: delete that line. `nfproxy.sh start|stop|status|restart|health`.

## Subtitles (4.19)

The proxy can fetch subtitles from the OpenSubtitles.com REST API v1 and cache them on the NAS, so the API key never
reaches the TV or git.

- Key: first line of `private/opensubtitles.key` next to `nfproxy.py` (create the folder, `chmod 700`, the file `chmod 600`),
  or `NF_OS_KEY` in `nfproxy.env`. Without a key `/subs/status` reports `"enabled": false` and the app quietly uses only
  subtitles inside the video. Restart is not needed (the key is read on each request).
- Optional login for a bigger daily download quota (anonymous key-only downloads are limited to about 5 a day):
  `private/opensubtitles.env` with `OS_USER=...` and `OS_PASS=...` (or `NF_OS_USER` / `NF_OS_PASS`).
- Cache: `subs-cache/` (`NF_SUBS_DIR`): `<file_id>.srt` downloaded once, searches cached 3 days.
- Sidecar `.srt` for NAS media: `NF_MEDIA_MAP="/mnt/array1=/share/Media"` maps the paths the TV sees to folders the proxy
  can read; `/subs/nas` then serves `<name>.<lang>.srt` or `<name>.srt`.

| Endpoint | |
|---|---|
| `GET /subs/status` | enabled, media map, downloads left today, cache stats |
| `GET /subs/best?imdb=&tmdb=&q=&year=&season=&episode=&parent_imdb=&parent_tmdb=&lang=en,fr&hi=0` | best SRT (headers `X-Sub-Lang`, `X-Sub-Release`, `X-Sub-File`); 404 none, 503 no key |
| `GET /subs/find?...` | ranked candidates (JSON) |
| `GET /subs/srt?file_id=N` | one subtitle file |
| `GET /subs/nas?f=<path>&lang=en` | sidecar file |
