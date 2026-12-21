#!/usr/bin/env bash
# smsf-watchdog.sh: repairs only after 2 consecutive failures, honours the cooldown,
# leaves a disabled Tailscale module alone, and its status / stop sub-commands work.
set -u
# shellcheck source=tests/lib.sh
. "$(dirname "$0")/lib.sh"
WD="$ROOT/android/service.d/smsf-watchdog.sh"

start_wd() {   # $1 = cooldown seconds
  export SMSF_WD_DIR="$SANDBOX/wd" SMSF_WD_MODDIR="$SANDBOX/modules" SMSF_WD_BB=busybox \
         SMSF_WD_INTERVAL=0.1 SMSF_WD_START_DELAY=0 SMSF_WD_COOLDOWN="${1:-600}"
  sh "$WD"
  wait_for "$SANDBOX/wd/watchdog.log" "启动" || nok "watchdog started"
}
stop_wd() { sh "$WD" stop >/dev/null; /bin/sleep 0.2; }
finish() { stop_wd 2>/dev/null; cleanup; }
trap finish EXIT
LOG() { cat "$SANDBOX/wd/watchdog.log"; }

echo "watchdog: healthy"
new_sandbox
start_wd
/bin/sleep 1
assert_contains "whitelists SmsForwarder on start" "$(cat "$SANDBOX/calls")" "dumpsys deviceidle whitelist +cn.ppps.forwarder"
assert_eq "no restarts while healthy" "$(count "$SANDBOX/calls" "am force-stop")" "0"
assert_contains "status shows running" "$(sh "$WD" status)" "运行中"
assert_contains "status shows server ok" "$(sh "$WD" status)" "服务端：能响应"
stop_wd
assert_contains "stop works" "$(sh "$WD" status)" "看门狗进程：未运行"
cleanup

echo "watchdog: SmsForwarder stops answering"
new_sandbox
echo down > "$SANDBOX/state/http"
start_wd 600
wait_for "$SANDBOX/calls" "am force-stop" || true
/bin/sleep 1.5
assert_eq "restarted exactly once (cooldown holds)" "$(count "$SANDBOX/calls" "am force-stop cn.ppps.forwarder")" "1"
assert_contains "logs the failure count before acting" "$(LOG)" "服务端不正常（第 2 次）"
assert_contains "starts the foreground service" "$(cat "$SANDBOX/calls")" "am start-foreground-service -n cn.ppps.forwarder/.service.ForegroundService"
echo up > "$SANDBOX/state/http"
wait_for "$SANDBOX/wd/watchdog.log" "服务端恢复" && ok "logs recovery" || nok "logs recovery"
stop_wd; cleanup

echo "watchdog: tailscaled down (magisk-tailscaled module)"
new_sandbox
echo down > "$SANDBOX/state/ts"
start_wd 600
wait_for "$SANDBOX/calls" "tailscaled.service restart" && ok "restarts tailscaled after 2 failures" || nok "restarts tailscaled after 2 failures"
assert_eq "only once within cooldown" "$(count "$SANDBOX/calls" "tailscaled.service restart")" "1"
stop_wd; cleanup

echo "watchdog: tailscaled down (Tailscale XIO module)"
new_sandbox
echo down > "$SANDBOX/state/ts"
printf '#!/bin/sh\necho "tsctl $*" >> %s/calls\n' "$SANDBOX" > "$SANDBOX/bin/tsctl"; chmod +x "$SANDBOX/bin/tsctl"
start_wd 600
wait_for "$SANDBOX/calls" "tsctl restart" && ok "uses tsctl restart" || nok "uses tsctl restart"
assert_eq "does not call tailscaled.service" "$(count "$SANDBOX/calls" "tailscaled.service")" "0"
assert_contains "logs the command it used" "$(LOG)" "重启 tailscaled：tsctl restart"
stop_wd; cleanup

echo "watchdog: no Tailscale installed (LAN-only setup)"
new_sandbox
rm -f "$SANDBOX/bin/tailscale" "$SANDBOX/bin/tailscaled.service"
# A host-installed tailscale must never satisfy this simulated Android lookup.
saved_path=$PATH
for utility in sh mkdir date wc tail mv ls head grep awk cat rm; do
  ln -s "$(command -v "$utility")" "$SANDBOX/bin/$utility"
done
export PATH="$SANDBOX/bin"
start_wd 600
/bin/sleep 1
assert_eq "never tries to restart Tailscale" "$(count "$SANDBOX/calls" "restart")" "0"
assert_eq "no Tailscale errors in the log" "$(count "$SANDBOX/wd/watchdog.log" "tailscaled 不正常")" "0"
assert_contains "status explains it" "$(sh "$WD" status)" "没装 Tailscale 模块"
echo down > "$SANDBOX/state/http"
wait_for "$SANDBOX/calls" "am force-stop" && ok "still repairs SmsForwarder" || nok "still repairs SmsForwarder"
stop_wd
export PATH="$saved_path"
cleanup

echo "watchdog: Tailscale module disabled in Magisk"
new_sandbox
echo down > "$SANDBOX/state/ts"
touch "$SANDBOX/modules/magisk-tailscaled/disable"
start_wd 600
/bin/sleep 1.5
assert_eq "does not touch a disabled module" "$(count "$SANDBOX/calls" "tailscaled.service")" "0"
assert_contains "status explains why" "$(sh "$WD" status)" "模块已在 Magisk 里关闭"
stop_wd

summary
