# Deploying nfproxy 4.18 to the QNAP (192.168.1.70:8765)

What changes: only `proxy/nfproxy.py` (and the `nfproxy.env.example` comments). `qnap_update.sh` already does everything
needed and does not have to change: it backs up, stages, compiles, swaps only when no stream is active, restarts, checks
/health and rolls back by itself. `nfproxy.env` does **not** need editing: `NF_MEM_CAP_MB` (default 128) clamps an older
`NF_VOD_AHEAD_MB=160` automatically. Do not print nfproxy.env (it holds the provider login).

1. Pick a quiet moment (nobody watching: `curl http://192.168.1.70:8765/status` shows `"live":null,"vod":null` or no streams).
2. Build the payload on any machine with the repo: `tar czf - -C proxy nfproxy.py nfproxy.sh nflaunch.py keepalive.sh | base64 -w0 > payload.tgz.b64`.
3. Copy `payload.tgz.b64` into `/share/General/nfproxy/` on the QNAP (SSH as `ngust`, password typed by Nick), then run
   `ssh ngust@192.168.1.70 "cd /share/General/nfproxy && bash -s" < proxy/qnap_update.sh`.
   It prints `backup_dir=/share/General/nfproxy/bak-<timestamp>` (old nfproxy.py and nfproxy.sh are copied there first),
   `BUSY ...` if a stream is active (files are staged, nothing restarts; re-run later), and `health=ok` after the restart.
4. Verify: `curl -s http://192.168.1.70:8765/health` -> `ok`; `curl -s http://192.168.1.70:8765/status` -> `"version":"4.18"`, `loop_lag`, `config.effective` (ring 48, vod 96, cap 128).
5. Rollback (if /health is not ok it happens automatically, `ROLLBACK` in the log). By hand:
   `cd /share/General/nfproxy && cp -p bak-<ts>/nfproxy.py nfproxy.py && cp -p bak-<ts>/nfproxy.sh nfproxy.sh && ./nfproxy.sh restart && ./nfproxy.sh health`.
6. Afterwards: watch `/status` during one movie: `vod.cushion_s` should climb to 60+ s in the first minute, `loop_lag.max60_ms` stay under about 100,
   `vod.reconnects` count provider drops that the TV never noticed.
