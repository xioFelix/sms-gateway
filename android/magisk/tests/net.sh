#!/system/bin/sh
set -eu
# Run only in a disposable network namespace. Synthetic addresses only.
here=$(cd "${0%/*}" && pwd)
mod=$here/../module/scripts
[ "$(readlink /proc/self/ns/net)" != "$(readlink /proc/1/ns/net)" ] || exit 23
[ "$(iptables -S INPUT)" = '-P INPUT ACCEPT' ] || exit 24
tmp=$(mktemp -d /data/local/tmp/xio-test.XXXXXX)
cd "$tmp"
cp "$mod/net.sh" "$mod/common.sh" .
sed -i "s|^D=.*|D=$tmp|" common.sh
grep -qx "D=$tmp" common.sh
# Synthetic peers in the isolated test namespace.
prefix=100.64.1
phone=$prefix.2
gateway=$prefix.3
other=$prefix.4
printf 'peer=%s\nlocalip=%s\n' "$phone" "$gateway" >access.conf
ip link set lo up
iptables -A INPUT -p tcp --dport 12345 -j DROP
iptables -t mangle -A INPUT -p tcp --dport 12345 -j RETURN
sh "$tmp/net.sh" once
[ "$(sh "$tmp/net.sh" once)" = healthy ]
echo "boot and repeat OK"
unshare -n /system/bin/sleep 60 &
peer=$!
trap 'kill "$peer" 2>/dev/null || true; if [ -n "${server:-}" ]; then kill "$server" 2>/dev/null || true; fi; rm net.sh common.sh access.conf; cd /; rmdir "$tmp"' EXIT
sleep 0.2
[ "$(readlink /proc/$peer/ns/net)" != "$(readlink /proc/self/ns/net)" ]
ip link add tailscale0 type veth peer name client0
ip link set client0 netns "$peer"
ip addr add "$gateway"/10 dev tailscale0
ip link set tailscale0 up
client() { nsenter -t "$peer" -n -- "$@"; }
client ip link set lo up
client ip addr add "$phone"/10 dev client0
client ip addr add "$other"/32 dev client0
client ip link set client0 up
nc -4 -L -p 5000 /system/bin/echo health &
server=$!
sleep 0.3
sleep 0.25
ok() { client ip route replace "$gateway"/32 dev client0 src "$phone"; [ "$(client timeout 2 nc -s "$phone" -w 1 "$gateway" 5000)" = health ]; }
blocked() { client ip route replace "$gateway"/32 dev client0 src "$1"; if client timeout 2 nc -s "$1" -w 1 "$gateway" 5000 2>/dev/null|grep -q health; then iptables -t mangle -nvL SMSF_GATE; echo 'unexpected access'; exit 1; fi; }
ok
blocked "$other"
echo "iPhone allowed and Mac blocked"
iptables -N ts-input
iptables -A ts-input -i tailscale0 -j ACCEPT
iptables -I INPUT 1 -j ts-input
blocked "$other"
ok
[ "$(sh "$tmp/net.sh" once)" = repaired ]
[ "$(sh "$tmp/net.sh" once)" = healthy ]
echo "ts-input reordering OK"
iptables -D INPUT 1
if ok; then exit 25; fi
[ "$(sh "$tmp/net.sh" once)" = repaired ]
ok
echo "missing allow repaired"
iptables -t mangle -F SMSF_GATE
ip6tables -t mangle -D INPUT 1
ip6tables -D INPUT 1
[ "$(sh "$tmp/net.sh" once)" = repaired ]
[ "$(sh "$tmp/net.sh" once)" = healthy ]
ip6tables -C INPUT ! -i lo -p tcp --dport 5000 -j DROP
iptables -C INPUT -p tcp --dport 12345 -j DROP
iptables -t mangle -C INPUT -p tcp --dport 12345 -j RETURN
ok
blocked "$other"
echo "v4/v6 restored and unrelated rules retained"
ip link set tailscale0 down
ip link set tailscale0 name wlan0
ip link set wlan0 up
blocked "$phone"
ip link set wlan0 down
ip link set wlan0 name tailscale0
ip link set tailscale0 up
ok
echo "wrong interface denied, tunnel reconnected"
iptables -t mangle -nvL SMSF_GATE
