#!/usr/bin/env bash
# Install the scripts from this repo onto each device and record which commit each device runs.
#
#   tools/deploy.sh status     compare every device with the repo (changes nothing)
#   tools/deploy.sh ios        copy to the Surge / Scriptable iCloud folders (run on a Mac)
#   tools/deploy.sh android    install on the Android gateway over adb (root), restart the watchdog
#   tools/deploy.sh all        ios + android
#
# After a successful deploy the tags deployed/ios and deployed/android are moved to HEAD, so
#   git log --oneline deployed/android..HEAD
# lists commits that are not on the phone yet.
#
# Override paths with environment variables (e.g. iCloud lives elsewhere on Windows):
#   SURGE_DIR=...  SCRIPTABLE_DIR=...  ADB="adb -s <serial>"
set -euo pipefail
cd "$(dirname "$0")/.."

ICLOUD="$HOME/Library/Mobile Documents"
SURGE_DIR="${SURGE_DIR:-$ICLOUD/iCloud~com~nssurge~inc/Documents}"
SCRIPTABLE_DIR="${SCRIPTABLE_DIR:-$ICLOUD/iCloud~dk~simonbs~Scriptable/Documents}"
ADB="${ADB:-adb}"

# repo file → destination. scriptable-standalone/ has the same file name as scriptable/澳元汇率.js and is not deployed
IOS_FILES=(
  "surge/smsf_gateway.js|surge"
  "surge/aud_watch.js|surge"
  "scriptable/SmsF-网关小组件.js|scriptable"
  "scriptable/SmsF发短信.js|scriptable"
  "scriptable/SmsF-初始化密钥.js|scriptable"
  "scriptable/澳元汇率.js|scriptable"
)
ANDROID_FILES=(
  "android/smsf-fw.sh|/data/adb/service.d/smsf-fw.sh"
  "android/smsf-watchdog.sh|/data/adb/service.d/smsf-watchdog.sh"
)

red()   { printf '\033[31m%s\033[0m\n' "$*"; }
green() { printf '\033[32m%s\033[0m\n' "$*"; }
sha()   { if command -v sha256sum >/dev/null; then sha256sum "$1" | cut -d' ' -f1; else shasum -a 256 "$1" | cut -d' ' -f1; fi; }

# adb shell joins its arguments into one line for the phone's sh, so the whole command goes to su inside single quotes
asu() { $ADB shell "su -c '$1'" | tr -d '\r'; }

ios_target() { [ "$1" = surge ] && echo "$SURGE_DIR" || echo "$SCRIPTABLE_DIR"; }

check_clean() {
  # only committed content is deployed, so whatever runs on a device can always be found in git
  if [ -n "$(git -c core.quotepath=false status --porcelain -- surge scriptable android)" ]; then
    red "uncommitted changes under surge/ scriptable/ android/ — commit first"; git -c core.quotepath=false status --short -- surge scriptable android; exit 1
  fi
}

ios_status() {
  echo "== iOS (iCloud)"
  for item in "${IOS_FILES[@]}"; do
    src="${item%%|*}"; dst="$(ios_target "${item##*|}")/$(basename "$src")"
    if [ ! -d "$(dirname "$dst")" ]; then red "  folder not found: $(dirname "$dst") (set SURGE_DIR / SCRIPTABLE_DIR)"; return; fi
    if [ ! -f "$dst" ]; then red "  missing    $src"
    elif [ "$(sha "$src")" = "$(sha "$dst")" ]; then green "  in sync    $src"
    else red "  differs    $src"; fi
  done
}

ios_deploy() {
  check_clean
  for item in "${IOS_FILES[@]}"; do
    src="${item%%|*}"; dir="$(ios_target "${item##*|}")"
    [ -d "$dir" ] || { red "not found: $dir — enable iCloud sync for Surge / Scriptable on this Mac, or set the path via env var"; exit 1; }
    cp "$src" "$dir/"; echo "  → $src"
  done
  git tag -f deployed/ios >/dev/null
  green "iOS updated. iCloud usually syncs within a minute; Surge picks up the new file on the next script run."
}

android_ready() {
  $ADB get-state >/dev/null 2>&1 || { red "no adb device (connect over USB and allow debugging, or adb connect <ip>:<port>)"; exit 1; }
  asu id 2>/dev/null | grep -q 'uid=0' || { red "no root: grant superuser to Shell in Magisk"; exit 1; }
}

android_status() {
  echo "== Android"
  android_ready
  for item in "${ANDROID_FILES[@]}"; do
    src="${item%%|*}"; dst="${item##*|}"
    remote=$(asu "sha256sum $dst 2>/dev/null" | cut -d' ' -f1)
    if [ -z "$remote" ]; then red "  missing    $src"
    elif [ "$remote" = "$(sha "$src")" ]; then green "  in sync    $src"
    else red "  differs    $src"; fi
  done
}

android_deploy() {
  check_clean; android_ready
  for item in "${ANDROID_FILES[@]}"; do
    src="${item%%|*}"; dst="${item##*|}"; tmp="/data/local/tmp/$(basename "$src")"
    $ADB push "$src" "$tmp" >/dev/null
    asu "cp $tmp $dst && chmod 755 $dst && rm $tmp"
    echo "  → $dst"
  done
  # the firewall script is idempotent; the watchdog is stopped and restarted in the background
  asu "sh /data/adb/service.d/smsf-fw.sh" >/dev/null 2>&1 || true
  asu "sh /data/adb/service.d/smsf-watchdog.sh stop" >/dev/null 2>&1 || true
  asu "nohup sh /data/adb/service.d/smsf-watchdog.sh >/dev/null 2>&1 &" || true
  sleep 2
  asu "sh /data/adb/service.d/smsf-watchdog.sh status" || true
  git tag -f deployed/android >/dev/null
  green "Android updated."
}

pending() {
  for t in ios android; do
    if git rev-parse -q --verify "deployed/$t" >/dev/null; then
      n=$(git rev-list --count "deployed/$t..HEAD")
      echo "deployed/$t: $n commit(s) not deployed$( [ "$n" = 0 ] || printf ': %s' "$(git log --oneline "deployed/$t..HEAD" | head -5 | tr '\n' ';')")"
    else echo "deployed/$t: never deployed with this script"; fi
  done
}

case "${1:-status}" in
  status)  pending; ios_status || true; android_status || true ;;
  ios)     ios_deploy ;;
  android) android_deploy ;;
  all)     ios_deploy; android_deploy ;;
  *) sed -n '2,15p' "$0"; exit 1 ;;
esac
