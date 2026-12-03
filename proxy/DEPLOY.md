# Updating nfproxy in place

Use this after the first install (`INSTALL.md`) when you want to replace the
proxy on a NAS without losing `nfproxy.env` or backups. Do it while nobody is
watching: the script will refuse to swap files if a stream is active.

Addresses and usernames below are placeholders. The example host
`192.168.1.50` is the same one used in `nfproxy.env.example` and
`app/js/config.example.js`. Do not print `nfproxy.env` (it can hold a
provider login).

## Payload

From the repo root, pack the current proxy files:

```bash
tar czf - -C proxy nfproxy.py nfproxy.sh nflaunch.py keepalive.sh nfsuper.sh \
  | base64 -w0 > payload.tgz.b64
```

Copy `payload.tgz.b64` into the proxy directory on the NAS (for example
`/share/General/nfproxy/`).

## Run the updater

SSH as the account that owns the proxy directory:

```bash
ssh <user>@<NAS_IP> "bash -s" < proxy/qnap_update.sh
```

`qnap_update.sh` backs up the running files to `bak-<timestamp>/`, stages and
syntax-checks the new ones, swaps them only when `/status` shows no live or
VOD stream, restarts the proxy (and its supervisor), checks `/health`, and
rolls back by itself if that check fails. It prints `BUSY ...` and leaves the
new files staged if a stream is active — wait until the TV is idle and run
it again.

An SSH key is optional. If you use one:

```bash
ssh -i <path-to-key> -o IdentitiesOnly=yes <user>@<NAS_IP>
```

Some NAS SSH daemons need a specific MAC, for example `-o MACs=hmac-sha2-256`.

## Verify

```bash
curl -s http://<NAS_IP>:8765/health     # -> ok
curl -s http://<NAS_IP>:8765/status     # -> "version" matches the release, plus rss_mb / config.effective
ssh <user>@<NAS_IP> '/share/General/nfproxy/nfproxy.sh status'
```

The status command should show both the proxy pid and a supervisor pid. After
a NAS reboot the proxy will not come back unless you have set up the one-time
admin hook in `AUTOSTART.md`.

## Rollback

Automatic if `/health` fails. By hand:

```bash
ssh <user>@<NAS_IP>
cd /share/General/nfproxy
./nfproxy.sh stop
cp -p bak-<timestamp>/* .
./nfproxy.sh start
```
