#!/bin/sh
# nfproxy supervisor (4.18.1). Started detached by "nfproxy.sh start". Every 10 s: if the proxy process is gone it is
# restarted at once; every 60 s /health is checked and 2 failures in a row restart it. A deliberate "nfproxy.sh stop"
# (file nfproxy.stopped) is respected. Only one supervisor runs (nfsuper.pid). Log: keepalive.log.
# It does NOT survive a NAS reboot by itself (the ngust account cannot use cron/autorun); see AUTOSTART.md.
DIR="$(cd "$(dirname "$0")" && pwd)"; SP="$DIR/nfsuper.pid"; PID="$DIR/nfproxy.pid"
[ -f "$SP" ] && kill -0 "$(tr -dc '0-9' < "$SP")" 2>/dev/null && exit 0
echo $$ > "$SP"
say() { echo "$(date '+%Y-%m-%d %H:%M:%S') supervisor: $1" >> "$DIR/keepalive.log"; }
restart() { say "$1, starting"; NF_NO_SUPER=1 "$DIR/nfproxy.sh" start >> "$DIR/keepalive.log" 2>&1; bad=0; }
say "up (pid $$)"
i=0; bad=0
while :; do
  sleep 10; i=$((i + 1))
  [ "$(tr -dc '0-9' < "$SP" 2>/dev/null)" = "$$" ] || { say "replaced, exit"; exit 0; }
  [ -f "$DIR/nfproxy.stopped" ] && { bad=0; continue; }
  if ! { [ -f "$PID" ] && kill -0 "$(tr -dc '0-9' < "$PID")" 2>/dev/null; }; then restart "proxy process not running"; continue; fi
  [ $((i % 6)) -eq 0 ] || continue
  if [ "$("$DIR/nfproxy.sh" health)" = "ok" ]; then bad=0; else bad=$((bad + 1)); [ $bad -ge 2 ] && restart "health failed twice"; fi
done
