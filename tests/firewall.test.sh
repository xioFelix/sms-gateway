#!/usr/bin/env bash
# smsf-fw.sh: by default only loopback may reach port 5000 (Tailscale userspace mode);
# /data/adb/smsf-fw.conf can allow more interfaces or source IPs. Re-running is idempotent,
# the v1 rule is cleaned up, and "remove" undoes everything.
set -u
# shellcheck source=tests/lib.sh
. "$(dirname "$0")/lib.sh"
trap cleanup EXIT
FW="$ROOT/android/service.d/smsf-fw.sh"
rules() { grep -v '^#chain' "$SANDBOX/state/$1.rules" | sort; }

echo "firewall: default (loopback only)"
new_sandbox
export SMSF_FW_CONF="$SANDBOX/smsf-fw.conf"
EXPECTED=$'INPUT -p tcp --dport 5000 -j SMSF_FW\nSMSF_FW -i lo -j RETURN\nSMSF_FW -j DROP'
sh "$FW" now
assert_eq "iptables: jump + lo + drop"  "$(rules iptables)"  "$EXPECTED"
assert_eq "ip6tables: jump + lo + drop" "$(rules ip6tables)" "$EXPECTED"
assert_eq "DROP is the last rule in the chain" "$(grep '^SMSF_FW' "$SANDBOX/state/iptables.rules" | tail -1)" "SMSF_FW -j DROP"
sh "$FW" now; sh "$FW"
assert_eq "idempotent (one jump in INPUT)" "$(count "$SANDBOX/state/iptables.rules" "INPUT -p tcp --dport 5000 -j SMSF_FW")" "1"
assert_eq "idempotent (chain rebuilt, not duplicated)" "$(rules iptables)" "$EXPECTED"
assert_contains "logs to logcat" "$(cat "$SANDBOX/calls")" "log -t smsf-fw"
cleanup

echo "firewall: upgrade from v1"
new_sandbox
export SMSF_FW_CONF="$SANDBOX/smsf-fw.conf"
echo "INPUT -p tcp --dport 5000 ! -i lo -j DROP" > "$SANDBOX/state/iptables.rules"
echo "INPUT -p tcp --dport 5000 ! -i lo -j DROP" > "$SANDBOX/state/ip6tables.rules"
sh "$FW" now
assert_eq "v1 rule removed (iptables)"  "$(count "$SANDBOX/state/iptables.rules" '! -i lo -j DROP')"  "0"
assert_eq "v1 rule removed (ip6tables)" "$(count "$SANDBOX/state/ip6tables.rules" '! -i lo -j DROP')" "0"
cleanup

echo "firewall: without Tailscale (config file)"
new_sandbox
export SMSF_FW_CONF="$SANDBOX/smsf-fw.conf"
printf 'ALLOW_IFACES="lo tun0"\nALLOW_SRC="192.168.1.23 fd00::23"\nPORT=5001\n' > "$SMSF_FW_CONF"
sh "$FW" now
assert_eq "iptables: extra interface and IPv4 source" "$(rules iptables)" \
  $'INPUT -p tcp --dport 5001 -j SMSF_FW\nSMSF_FW -i lo -j RETURN\nSMSF_FW -i tun0 -j RETURN\nSMSF_FW -j DROP\nSMSF_FW -s 192.168.1.23 -j RETURN'
assert_eq "ip6tables: IPv6 source only" "$(rules ip6tables)" \
  $'INPUT -p tcp --dport 5001 -j SMSF_FW\nSMSF_FW -i lo -j RETURN\nSMSF_FW -i tun0 -j RETURN\nSMSF_FW -j DROP\nSMSF_FW -s fd00::23 -j RETURN'
assert_eq "allow rules come before DROP" "$(grep '^SMSF_FW' "$SANDBOX/state/iptables.rules" | tail -1)" "SMSF_FW -j DROP"

echo "firewall: remove"
sh "$FW" remove >/dev/null
assert_eq "nothing left (iptables)"  "$(rules iptables)"  ""
assert_eq "nothing left (ip6tables)" "$(rules ip6tables)" ""

summary
