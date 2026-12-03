# nfproxy: staying up

**Crash or hang (no admin needed).** `nfproxy.sh start` also starts
`nfsuper.sh`. The supervisor runs detached in its own session under the
same account that started the proxy (`<user>`). Every 10 s it checks that
the proxy process exists and restarts it at once if it does not. Every 60 s
it checks `/health` and restarts the proxy after 2 failures in a row. A
deliberate `./nfproxy.sh stop` leaves `nfproxy.stopped`, which the supervisor
respects; the next `start` removes it. Log: `keepalive.log`.
Check: `./nfproxy.sh status` (shows the proxy and supervisor pids).

**NAS reboot (one-time admin step).** The supervisor itself does not survive
a reboot. A non-admin account often cannot edit cron or `autorun.sh`, so an
administrator needs to add one of the hooks below once.

1. Persistent cron (simplest): SSH in as an admin and run

   ```bash
   echo '*/5 * * * * /share/General/nfproxy/keepalive.sh >/dev/null 2>&1 # nfproxy-keepalive' >> /etc/config/crontab \
     && crontab /etc/config/crontab \
     && /etc/init.d/crond.sh restart
   ```

   Adjust the path if you installed somewhere other than `/share/General/nfproxy`.
   This brings the proxy and its supervisor back within 5 minutes after a boot;
   `keepalive.sh` never restarts a healthy proxy.

2. `autorun.sh`: Control Panel > System > Hardware > General > enable
   "Run user defined processes during startup", then add
   `/share/General/nfproxy/nfproxy.sh start &` to `autorun.sh`
   (QNAP docs: "Running Your Own Application at Startup").
   Note this starts the proxy as root.

Undo: remove the line tagged `nfproxy-keepalive` from `/etc/config/crontab`
and run `crontab /etc/config/crontab`; stop the supervisor with
`kill $(cat /share/General/nfproxy/nfsuper.pid)`.
