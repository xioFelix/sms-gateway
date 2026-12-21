#!/usr/bin/env bash
# Install this project's files onto devices, as listed in tools/deploy.conf,
# and record which commit each device runs.
#
#   tools/deploy.sh status     compare devices with the repo (changes nothing)
#   tools/deploy.sh ios        copy to the Surge / Scriptable iCloud folders (run on a Mac)
#   tools/deploy.sh android    install on the Android phone over adb (root)
#   tools/deploy.sh all        every target this project has
#
# After a successful deploy the tag deployed/<target> is moved to HEAD, so
#   git log --oneline deployed/ios..HEAD
# lists commits that are not on the device yet.
#
# Environment overrides: SURGE_DIR, SCRIPTABLE_DIR (iCloud folders), ADB="adb -s <serial>"
set -euo pipefail
cd "$(dirname "$0")/.." || exit 1

ICLOUD="$HOME/Library/Mobile Documents"
SURGE_DIR="${SURGE_DIR:-$ICLOUD/iCloud~com~nssurge~inc/Documents}"
SCRIPTABLE_DIR="${SCRIPTABLE_DIR:-$ICLOUD/iCloud~dk~simonbs~Scriptable/Documents}"
ADB="${ADB:-adb}"
CONF=tools/deploy.conf
GIT="git -c core.quotepath=false"

red()   { printf '\033[31m%s\033[0m\n' "$*"; }
green() { printf '\033[32m%s\033[0m\n' "$*"; }
sha()   { if command -v sha256sum >/dev/null; then sha256sum "$1" | cut -d' ' -f1; else shasum -a 256 "$1" | cut -d' ' -f1; fi; }
# adb shell joins its arguments into one line for the phone's sh, so the command goes to su in single quotes
asu()   { $ADB shell "su -c '$1'" | tr -d '\r'; }

# entries <target>  →  "src|dst" lines;  posts <target>  →  commands
entries() { grep -vE '^\s*(#|$)' "$CONF" | awk -v t="$1" '$1==t {print $2"|"$3}'; }
posts()   { grep -vE '^\s*(#|$)' "$CONF" | awk -v t="post-$1" '$1==t {sub(/^[^ \t]+[ \t]+/, ""); print}'; }
targets() { grep -vE '^\s*(#|$)' "$CONF" | awk '$1!~/^post-/ {print $1}' | sort -u; }

ios_dir() { case "$1" in surge) echo "$SURGE_DIR";; scriptable) echo "$SCRIPTABLE_DIR";; *) red "unknown iOS folder '$1' in $CONF"; exit 1;; esac; }

check_clean() {
  # only committed content is deployed, so whatever runs on a device can always be found in git
  local paths; paths=$(entries "$1" | cut -d'|' -f1)
  # shellcheck disable=SC2086
  if [ -n "$($GIT status --porcelain -- $paths)" ]; then
    red "uncommitted changes in files to deploy — commit first"; $GIT status --short -- $paths; exit 1
  fi
}

ios_status() {
  echo "== iOS (iCloud)"
  entries ios | while IFS='|' read -r src folder; do
    dst="$(ios_dir "$folder")/$(basename "$src")"
    if [ ! -d "$(dirname "$dst")" ]; then red "  folder not found: $(dirname "$dst") (set SURGE_DIR / SCRIPTABLE_DIR)"; continue; fi
    if [ ! -f "$dst" ]; then red "  missing    $src"
    elif [ "$(sha "$src")" = "$(sha "$dst")" ]; then green "  in sync    $src"
    else red "  differs    $src"; fi
  done
}

ios_deploy() {
  check_clean ios
  entries ios | while IFS='|' read -r src folder; do
    dir="$(ios_dir "$folder")"
    [ -d "$dir" ] || { red "not found: $dir — enable iCloud Drive for the app on this Mac, or set the path via env var"; exit 1; }
    cp "$src" "$dir/"; echo "  → $src"
  done
  git tag -f deployed/ios >/dev/null
  green "iOS updated. iCloud usually syncs within a minute; Surge uses the new file on the next run."
}

android_ready() {
  $ADB get-state >/dev/null 2>&1 || { red "no adb device (connect over USB and allow debugging, or adb connect <ip>:<port>)"; exit 1; }
  asu id 2>/dev/null | grep -q 'uid=0' || { red "no root: grant superuser to Shell in Magisk"; exit 1; }
}

# Classic service.d files share an entry name with the XIO migration.
# Check before the first write, including before the iOS leg of "all".
android_layout() {
  asu 'if [ -e /data/adb/modules/sms_gateway_xio/module.prop ] || [ -e /data/adb/modules_update/sms_gateway_xio/module.prop ]; then echo module; elif [ -f /data/adb/smsf-net/guard.sh ] || [ -f /data/adb/smsf-health/guard.sh ]; then echo migration; else echo classic; fi'
}

require_classic() {
  local layout
  layout=$(android_layout) || { red "Cannot determine Android layout"; exit 1; }
  if [ "$layout" != classic ]; then
    red "Android layout: $layout. Refusing to overwrite gateway guards. See android/magisk/README.md."
    exit 1
  fi
}

android_status() {
  echo "== Android"
  android_ready
  local layout
  layout=$(android_layout) || return 1
  if [ "$layout" != classic ]; then
    echo "  Android layout: $layout. Use the Magisk workflow in android/magisk/README.md."
    return 0
  fi
  entries android | while IFS='|' read -r src dst; do
    remote=$(asu "sha256sum $dst 2>/dev/null" | cut -d' ' -f1)
    if [ -z "$remote" ]; then red "  missing    $src"
    elif [ "$remote" = "$(sha "$src")" ]; then green "  in sync    $src"
    else red "  differs    $src"; fi
  done
}

android_deploy() {
  check_clean android; android_ready; require_classic
  entries android | while IFS='|' read -r src dst; do
    tmp="/data/local/tmp/$(basename "$src")"
    $ADB push "$src" "$tmp" >/dev/null
    asu "mkdir -p $(dirname "$dst") && cp $tmp $dst && chmod 755 $dst && rm $tmp"
    echo "  → $dst"
  done
  posts android | while IFS= read -r cmd; do echo "  \$ $cmd"; asu "$cmd" || true; done
  git tag -f deployed/android >/dev/null
  green "Android updated."
}

pending() {
  for t in $(targets); do
    if git rev-parse -q --verify "deployed/$t" >/dev/null; then
      n=$(git rev-list --count "deployed/$t..HEAD")
      echo "deployed/$t: $n commit(s) not deployed$( [ "$n" = 0 ] || printf ': %s' "$(git log --oneline "deployed/$t..HEAD" | head -5 | tr '\n' ';')")"
    else echo "deployed/$t: never deployed with this script"; fi
  done
}

has() { targets | grep -qx "$1"; }

case "${1:-status}" in
  status)  pending; if has ios; then ios_status || true; fi; if has android; then android_status || true; fi ;;
  ios)     has ios || { red "this project has no iOS files"; exit 1; }; ios_deploy ;;
  android) has android || { red "this project has no Android files"; exit 1; }; android_deploy ;;
  all)     if has android; then android_ready; require_classic; fi; if has ios; then ios_deploy; fi; if has android; then android_deploy; fi ;;
  *) sed -n '2,16p' "$0"; exit 1 ;;
esac
