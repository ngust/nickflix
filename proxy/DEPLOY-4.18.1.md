# Deploying nfproxy 4.18.1 to the QNAP (192.168.1.70:8765)

Files: `nfproxy.py`, `nfproxy.sh`, `nflaunch.py`, `keepalive.sh`, **new** `nfsuper.sh`. `qnap_update.sh` handles them all
(backup to `bak-<ts>/`, stage + compile + `sh -n`, swap only when no stream is active, stop the old supervisor, restart,
/health check, automatic rollback). `nfproxy.env` needs no edit (defaults: cap 160 MB, VOD back 32 MB, ahead 128 MB).

1. Quiet moment: `curl -s http://192.168.1.70:8765/status` has no `"live": {` / `"vod": {`.
2. Payload: `tar czf - -C proxy nfproxy.py nfproxy.sh nflaunch.py keepalive.sh nfsuper.sh | base64 -w0 > payload.tgz.b64`,
   copy it to `/share/General/nfproxy/`, then `ssh ngust@192.168.1.70 "bash -s" < proxy/qnap_update.sh`.
   SSH: the PC has a deploy key (`C:\Users\ngust\.ssh\nfqnap_ed25519`, in ngust's `~/.ssh/authorized_keys` on the QNAP),
   so no password is needed: `ssh -i C:\Users\ngust\.ssh\nfqnap_ed25519 -o IdentitiesOnly=yes -o MACs=hmac-sha2-256 ngust@192.168.1.70`.
   (`-o MACs=hmac-sha2-256` is required from the PC: the default umac MAC fails with "Corrupted MAC on input".)
3. Verify: `/health` -> `ok`; `/status` -> `"version": "4.18.1"`, `rss_mb` ~25 idle, `config.effective` ring 96 / vod ahead 128 / back 32 / cap 160;
   `./nfproxy.sh status` on the NAS shows the proxy pid and `supervisor pid ...`.
4. Rollback: `cd /share/General/nfproxy && ./nfproxy.sh stop && cp -p bak-<ts>/* . && ./nfproxy.sh start`.
5. Staying up: see `AUTOSTART.md` (supervisor installed; NAS-reboot autostart needs a one-time admin step).
