#!/bin/sh
# Native QTS start/stop (no Container Station). Python: system python3, Entware, or the portable runtime in ./runtime.
#   ./nfproxy.sh start|stop|status|restart|health
# 4.18.1: "start" also starts nfsuper.sh (supervisor: restarts the proxy within ~10 s if it dies, 2 min if it hangs);
#         "stop" leaves nfproxy.stopped so the supervisor does not restart a deliberately stopped proxy.
DIR="$(cd "$(dirname "$0")" && pwd)"; PID="$DIR/nfproxy.pid"; LOG="$DIR/nfproxy.log"
PY="${PYTHON:-}"
if [ -z "$PY" ]; then
  for c in "$DIR/runtime/bin/python3.12" "$DIR/runtime/bin/python3" "$(command -v python3 2>/dev/null)" /opt/bin/python3 /usr/local/bin/python3; do
    [ -n "$c" ] && [ -x "$c" ] && { PY="$c"; break; }
  done
fi
health() { "$PY" -c 'import urllib.request,sys
try: print(urllib.request.urlopen("http://127.0.0.1:%s/health" % sys.argv[1], timeout=3).read().decode())
except Exception: print("none")' "${NF_PORT:-8765}" 2>/dev/null; }
superup() { [ -f "$DIR/nfsuper.pid" ] && kill -0 "$(tr -dc '0-9' < "$DIR/nfsuper.pid")" 2>/dev/null; }
super() {   # start the supervisor detached (own session, survives the SSH logout) unless it is already running
  superup && return 0
  [ -f "$DIR/nfsuper.sh" ] || return 0
  "$PY" -c 'import subprocess,sys;subprocess.Popen(["/bin/sh",sys.argv[1]],start_new_session=True,stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)' "$DIR/nfsuper.sh"
  sleep 1; superup && echo "supervisor pid $(cat "$DIR/nfsuper.pid")" || echo "supervisor failed to start"
}
running() { [ -f "$PID" ] && kill -0 "$(tr -dc '0-9' < "$PID")" 2>/dev/null; }
case "$1" in
  start)
    if running && [ "$(health)" = "ok" ]; then echo "already running pid $(cat "$PID")"; exit 0; fi
    if running; then   # alive but not healthy (hung): TERM, then KILL (a stopped/hung process ignores TERM and keeps the port)
      P0="$(tr -dc '0-9' < "$PID")"; kill "$P0" 2>/dev/null; sleep 2; kill -0 "$P0" 2>/dev/null && { kill -9 "$P0" 2>/dev/null; sleep 1; }
    fi
    [ -x "$PY" ] || { echo "python3 not found"; exit 1; }
    [ -f "$LOG" ] && [ "$(wc -c < "$LOG")" -gt 5000000 ] && mv "$LOG" "$LOG.1"
    rm -f "$DIR/nfproxy.stopped"
    cd "$DIR" && "$PY" "$DIR/nflaunch.py" && sleep 2 && echo "health $(health)"
    [ -n "$NF_NO_SUPER" ] || super;;
  stop) touch "$DIR/nfproxy.stopped"; running && kill "$(tr -dc '0-9' < "$PID")" 2>/dev/null; rm -f "$PID"; echo stopped;;
  status) running && echo "running pid $(cat "$PID") health $(health)" || echo "not running"
          superup && echo "supervisor pid $(cat "$DIR/nfsuper.pid")" || echo "supervisor not running";;
  super) super;;
  health) health;;
  restart) "$0" stop; sleep 1; "$0" start;;
  *) echo "usage: $0 start|stop|status|restart|health|super"; exit 1;;
esac
