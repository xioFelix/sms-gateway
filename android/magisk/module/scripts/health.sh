#!/system/bin/sh
. "${0%/*}/common.sh"
cd "$D/health" || exit 1
pkg=cn.ppps.forwarder
listener="$pkg/$pkg.service.NotificationService"
logline() {
    if [ -f events.log ] && [ "$(stat -c %s events.log)" -gt 65536 ]; then
        mv -f events.log events.old
    fi
    echo "$(date '+%F %T') $*" >>events.log
}
ready() {
    [ "$(getprop sys.boot_completed)" = 1 ] &&
    [ "$(getprop sys.user.0.ce_available)" = true ] &&
    [ "$(timeout 8 am get-started-user-state 0)" = RUNNING_UNLOCKED ]
}
probe() {
    state=unknown
    pid=-
    services=$(timeout 8 dumpsys -t 6 activity services "$pkg") || return
    # Require user 0, an attached app process and actual service flags.
    line=$(printf '%s\n' "$services" | awk '
      /^ACTIVITY MANAGER SERVICES/ {ok=1}
      /^  \* ServiceRecord/ {
        n=($3=="u0" && $4=="cn.ppps.forwarder/.service.NotificationService")
        f=($3=="u0" && $4=="cn.ppps.forwarder/.service.ForegroundService")
        a=0
      }
      /app=ProcessRecord.*:cn\.ppps\.forwarder\/u0a41}/ {
        a=1; split($2,p,":"); if(f || n) pid=p[1]
      }
      n && a && /received=true hasBound=true/ {bound=1}
      f && a && /isForeground=true/ {fg=1}
      END {
        if (!ok) print "unknown -"
        else if (!fg && !bound) print "both_missing -"
        else if (!fg) print "foreground_missing",pid
        else if (!bound) print "listener_missing",pid
        else print "healthy",pid
      }')
    state=${line%% *}
    pid=${line##* }
    case "$pid" in ''|*[!0-9]*) pid=-;; esac
}
permitted() {
    active && [ ! -f "$D/monitor-only" ] && ready || return 1
    [ "$(stat -c %u /data/user_de/0/$pkg)" = 10041 ] || return 1
    timeout 8 dumpsys -t 6 package "$pkg" | grep -E '^ +User 0: .*installed=true hidden=false suspended=false .*stopped=false .*enabled=[01] ' >/dev/null || return 1
    timeout 8 settings --user 0 get secure enabled_notification_listeners |
        tr ':' '\n' | grep -Fxq "$listener"
}
repair() {
    permitted || { logline "skip paused_stopped_or_unavailable"; return; }
    probe
    case "$state" in
        healthy|unknown) return;;
        foreground_missing|both_missing)
            logline "request foreground reason=$state"
            timeout 10 am start-foreground-service --user 0 -a START -n "$pkg/.service.ForegroundService" >/dev/null 2>&1 || logline "foreground request failed"
            sleep 8
            probe;;
    esac
    case "$state" in
        listener_missing|both_missing)
            permitted || return
            logline "request listener reason=$state"
            CLASSPATH="$S/repair.dex" timeout 12 app_process /system/bin ListenerRepair rebind >/dev/null 2>&1 || logline "listener request failed"
            sleep 6
            probe;;
    esac
    logline "after_request state=$state pid=$pid"
}
case "$1" in
    check)
        ready || { echo waiting_for_unlock; exit 1; }
        probe
        echo "state=$state pid=$pid"
        permitted && echo "eligible=yes" || echo "eligible=no"
        exit 0;;
    run) ;;
    *) exit 2;;
esac
{
flock -n 9 || exit 0
[ ! -f disabled ] || exit 0
echo $$ > guard.pid
trap 'rm -f guard.pid' EXIT
trap 'exit 0' TERM INT
logline 'started waiting_for_unlock'
until ready; do active || exit 0; sleep 10; done
logline 'unlocked'
last= count=0 strikes=0 cooldown=0 attempts=0
while active; do
    if [ "$(getprop sys.user.0.ce_available)" = true ]; then probe; else state=unknown; pid=-; fi
    if [ "$state/$pid" != "$last" ] || [ $((count % 15)) -eq 0 ] || [ -e audit ]; then
        logline "check state=$state pid=$pid"
        last="$state/$pid"
    fi
    if [ -f "$D/monitor-only" ]; then strikes=0; sleep 60; continue; fi
    case "$state" in
        healthy) attempts=0; cooldown=0; strikes=0;;
        unknown) strikes=0;;
        *)
            strikes=$((strikes + 1))
            if [ "$cooldown" -gt 0 ]; then cooldown=$((cooldown - 1))
            elif [ "$strikes" -ge 2 ]; then
                repair
                attempts=$((attempts + 1))
                case "$attempts" in 1) cooldown=1;; 2) cooldown=4;; 3) cooldown=14;; *) cooldown=59;; esac
                strikes=0
            fi;;
    esac
    count=$((count + 1))
    sleep 60
done
logline 'disabled'
} 9>instance.lock
