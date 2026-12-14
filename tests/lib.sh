#!/usr/bin/env bash
# Tiny test helpers: a sandbox with stub Android commands on PATH, and assertions.
# Stubs read their behaviour from files in $SANDBOX/state and append calls to $SANDBOX/calls.

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
export ROOT
PASS=0; FAIL=0

new_sandbox() {
  SANDBOX=$(mktemp -d)
  mkdir -p "$SANDBOX/bin" "$SANDBOX/state" "$SANDBOX/modules/magisk-tailscaled"
  : > "$SANDBOX/calls"
  stub() { printf '#!/bin/sh\nS=%s\n%s\n' "$SANDBOX" "$2" > "$SANDBOX/bin/$1"; chmod +x "$SANDBOX/bin/$1"; }
  stub getprop   'echo 1'
  stub log       'echo "log $*" >> $S/calls'
  stub sleep     'exec /bin/sleep 0.05'
  stub pm        '[ "$2" = cn.ppps.forwarder ] && echo package:/data/app/x.apk'
  stub dumpsys   'echo "dumpsys $*" >> $S/calls'
  stub cmd       'echo "cmd $*" >> $S/calls'
  stub monkey    'echo "monkey $*" >> $S/calls'
  stub am        'echo "am $*" >> $S/calls'
  stub tailscale '[ "$(cat $S/state/ts 2>/dev/null)" != down ]'
  stub tailscaled.service 'echo "tailscaled.service $*" >> $S/calls'
  # busybox wget: exit 0 when the HTTP server is "up"
  stub busybox   '[ "$(cat $S/state/http 2>/dev/null)" != down ]'
  # iptables / ip6tables keep "<CHAIN> <rule>" lines in a file; chains are "#chain <NAME>" lines.
  # Supports -N -F -X -A -I -C -D, enough for smsf-fw.sh.
  for t in iptables ip6tables; do
    stub "$t" 'R=$S/state/'"$t"'.rules; touch $R; op=$1; c=$2; shift 2; rule="$c $*"
case $op in
  -N) grep -qxF "#chain $c" $R && exit 1; echo "#chain $c" >> $R ;;
  -F) grep -qxF "#chain $c" $R || exit 1; grep -v "^$c " $R > $R.n; mv $R.n $R ;;
  -X) grep -vxF "#chain $c" $R > $R.n; mv $R.n $R ;;
  -A) echo "$rule" >> $R ;;
  -I) { echo "$rule"; cat $R; } > $R.n; mv $R.n $R ;;
  -C) grep -qxF -- "$rule" $R ;;
  -D) grep -qxF -- "$rule" $R || exit 1; awk -v r="$rule" '"'"'!d && $0==r {d=1; next} {print}'"'"' $R > $R.n; mv $R.n $R ;;
esac'
  done
  export PATH="$SANDBOX/bin:$PATH"
}

cleanup() { [ -n "${SANDBOX:-}" ] && rm -rf "$SANDBOX"; }

ok()   { PASS=$((PASS + 1)); echo "  ok   $1"; }
nok()  { FAIL=$((FAIL + 1)); echo "  FAIL $1"; [ -n "${2:-}" ] && printf '       %s\n' "$2"; }
assert_eq()       { if [ "$2" = "$3" ]; then ok "$1"; else nok "$1" "expected '$3', got '$2'"; fi; }
assert_contains() { if grep -qF -- "$3" <<<"$2"; then ok "$1"; else nok "$1" "missing '$3' in: $(head -c 400 <<<"$2")"; fi; }
count()           { grep -cF -- "$2" "$1" 2>/dev/null || true; }

# wait until a file contains a line matching text (or time out)
wait_for() { local f=$1 text=$2 n=0; until grep -qF -- "$text" "$f" 2>/dev/null; do n=$((n + 1)); [ $n -gt 100 ] && return 1; /bin/sleep 0.05; done; }

summary() { echo "  $PASS passed, $FAIL failed"; [ "$FAIL" = 0 ]; }
