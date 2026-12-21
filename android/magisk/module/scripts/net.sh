#!/system/bin/sh
. "${0%/*}/common.sh"
family() {
    tool=$1
    allow=""
    [ "$tool" = iptables ] && allow="-s $peer/32 -d $localip/32 -i tailscale0 -p tcp -m tcp --dport 5000 -j ACCEPT"
    drop="! -i lo -p tcp -m tcp --dport 5000 -j DROP"
    # This pre-filter blocks other peers even when Tailscale reinserts
    # its own broad ts-input ACCEPT before the normal filter rules.
    hook="-p tcp -m tcp --dport 5000 -j SMSF_GATE"
    want="-A SMSF_GATE -i lo -j RETURN"
    if [ "$tool" = iptables ]; then
        want="$want
-A SMSF_GATE -s $peer/32 -d $localip/32 -i tailscale0 -j RETURN"
    fi
    want="$want
-A SMSF_GATE -j DROP"
    m=$("$tool" -w 3 -t mangle -S) || return 1
    got=$(printf '%s\n' "$m" | grep '^-A SMSF_GATE ')
    first=$(printf '%s\n' "$m" | grep '^-A INPUT ' | head -1)
    if [ "$got" != "$want" ] || [ "$first" != "-A INPUT $hook" ]; then
        [ "$mode" != audit ] || return 1
        # Atomic per table. Flush only our dedicated chain. Match hooks
        # by specification, never delete another service's numbered rule.
        {
            echo '*mangle'
            echo ':SMSF_GATE - [0:0]'
            printf '%s\n' "$m" | grep -Fx -- "-A INPUT $hook" | sed 's/^-A /-D /'
            echo "$want"
            echo "-I INPUT 1 $hook"
            echo COMMIT
        } | "$tool-restore" -w 3 -n || return 1
        changed=1
    fi
    f=$("$tool" -w 3 -S INPUT) || return 1
    target="-A INPUT $drop"
    if [ -n "$allow" ]; then
        target="-A INPUT $allow
$target"
    fi
    top=$(printf '%s\n' "$f" | grep '^-A INPUT ' | head -n "$2")
    if [ "$top" != "$target" ]; then
        [ "$mode" != audit ] || return 1
        {
            echo '*filter'
            printf '%s\n' "$f" | grep -Fx -- "-A INPUT $drop" | sed 's/^-A /-D /'
            if [ -n "$allow" ]; then
                printf '%s\n' "$f" | grep -Fx -- "-A INPUT $allow" | sed 's/^-A /-D /'
            fi
            echo "-I INPUT 1 $drop"
            [ -z "$allow" ] || echo "-I INPUT 1 $allow"
            echo COMMIT
        } | "$tool-restore" -w 3 -n || return 1
        changed=1
    fi
}
check() {
    mode=$1
    changed=0
    load || { echo invalid_config; return 1; }
    family iptables 2; v4=$?
    family ip6tables 1; v6=$?
    [ "$v4" = 0 ] && [ "$v6" = 0 ] || { echo "error v4=$v4 v6=$v6"; return 1; }
    if [ "$changed" = 1 ]; then echo repaired; else echo healthy; fi
}
case "$1" in
    once|audit) check "$1"; exit $? ;;
    run) ;;
    *) exit 2 ;;
esac
cd "$D/net" || exit 1
exec 0>instance.lock
flock -n 0 || exit 0
echo $$ >pid
trap 'rm -f pid' EXIT
trap 'exit 0' TERM INT
prev=
while active; do
    state=$(check 2>&1)
    rc=$?
    if [ "$state" != "$prev" ] || [ "$state" = repaired ]; then
        [ ! -f events.log ] || [ "$(stat -c %s events.log)" -lt 32768 ] || mv events.log events.old
        printf '%s %.300s\n' "$(date '+%F %T')" "$state" >>events.log
        prev=$state
    fi
    if [ "$rc" != 0 ] || [ "$(getprop sys.boot_completed)" != 1 ]; then sleep 5; else sleep 60; fi
done
