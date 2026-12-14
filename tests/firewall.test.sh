#!/usr/bin/env bash
# smsf-fw.sh: adds exactly one DROP rule for port 5000 (non-loopback) to iptables and ip6tables,
# and stays idempotent when run again (it runs at every boot and on every deploy).
set -u
# shellcheck source=tests/lib.sh
. "$(dirname "$0")/lib.sh"
trap cleanup EXIT
echo "firewall"
new_sandbox

RULE="INPUT -p tcp --dport 5000 ! -i lo -j DROP"
sh "$ROOT/android/service.d/smsf-fw.sh"
assert_eq "iptables rule added"  "$(cat "$SANDBOX/state/iptables.rules")"  "$RULE"
assert_eq "ip6tables rule added" "$(cat "$SANDBOX/state/ip6tables.rules")" "$RULE"

sh "$ROOT/android/service.d/smsf-fw.sh"; sh "$ROOT/android/service.d/smsf-fw.sh"
assert_eq "idempotent (iptables)"  "$(count "$SANDBOX/state/iptables.rules" "$RULE")"  "1"
assert_eq "idempotent (ip6tables)" "$(count "$SANDBOX/state/ip6tables.rules" "$RULE")" "1"
assert_contains "logs to logcat" "$(cat "$SANDBOX/calls")" "log -t smsf-fw"

summary
