#!/usr/bin/env bash
# 把仓库里的脚本装到各个设备上，并记录「每台设备装的是哪个版本」
#
#   tools/deploy.sh status     各设备上的文件和仓库是否一致（不改任何东西）
#   tools/deploy.sh ios        复制到 iCloud 里 Surge / Scriptable 的文件夹（Mac 上用）
#   tools/deploy.sh android    通过 adb 装到安卓网关（需要 root），并重启看门狗
#   tools/deploy.sh all        ios + android
#
# 每次部署成功后打一个标签 deployed/ios、deployed/android，
# 以后用  git log --oneline deployed/android..HEAD  就能看到「改了但还没装到手机」的提交。
#
# 路径可以用环境变量覆盖（比如 Windows 的 iCloud 路径不同）：
#   SURGE_DIR=...  SCRIPTABLE_DIR=...  ADB="adb -s 序列号"
set -euo pipefail
cd "$(dirname "$0")/.."

ICLOUD="$HOME/Library/Mobile Documents"
SURGE_DIR="${SURGE_DIR:-$ICLOUD/iCloud~com~nssurge~inc/Documents}"
SCRIPTABLE_DIR="${SCRIPTABLE_DIR:-$ICLOUD/iCloud~dk~simonbs~Scriptable/Documents}"
ADB="${ADB:-adb}"

# 仓库文件 → 目标位置。scriptable-standalone/ 是 Scriptable 独立版，和 scriptable/澳元汇率.js 同名，默认不部署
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

# adb shell 会把参数拼成一行交给手机的 sh，所以整条命令要放进一对单引号里交给 su
asu() { $ADB shell "su -c '$1'" | tr -d '\r'; }

ios_target() { [ "$1" = surge ] && echo "$SURGE_DIR" || echo "$SCRIPTABLE_DIR"; }

check_clean() {
  # 只部署已提交的内容，保证「手机上的版本」一定能在 git 里找到
  if [ -n "$(git status --porcelain -- surge scriptable android)" ]; then
    red "surge/ scriptable/ android/ 里有未提交的改动，先 git commit 再部署"; git status --short -- surge scriptable android; exit 1
  fi
}

ios_status() {
  echo "== iOS（iCloud）=="
  for item in "${IOS_FILES[@]}"; do
    src="${item%%|*}"; dst="$(ios_target "${item##*|}")/$(basename "$src")"
    if [ ! -d "$(dirname "$dst")" ]; then red "  找不到文件夹 $(dirname "$dst")（用 SURGE_DIR / SCRIPTABLE_DIR 指定）"; return; fi
    if [ ! -f "$dst" ]; then red "  未安装  $src"
    elif [ "$(sha "$src")" = "$(sha "$dst")" ]; then green "  一致    $src"
    else red "  不一致  $src"; fi
  done
}

ios_deploy() {
  check_clean
  for item in "${IOS_FILES[@]}"; do
    src="${item%%|*}"; dir="$(ios_target "${item##*|}")"
    [ -d "$dir" ] || { red "找不到 $dir —— 在 Mac 上打开一次 Surge / Scriptable 的 iCloud 同步，或用环境变量指定路径"; exit 1; }
    cp "$src" "$dir/"; echo "  → $src"
  done
  git tag -f deployed/ios >/dev/null
  green "iOS 已更新（iCloud 同步到手机通常要几秒到一分钟）。Surge 会在下次运行脚本时用上新文件。"
}

android_ready() {
  $ADB get-state >/dev/null 2>&1 || { red "adb 没连上手机（USB 连接并允许调试，或 adb connect IP:端口）"; exit 1; }
  asu id 2>/dev/null | grep -q 'uid=0' || { red "拿不到 root：在 Magisk 里给 Shell 授予超级用户"; exit 1; }
}

android_status() {
  echo "== Android =="
  android_ready
  for item in "${ANDROID_FILES[@]}"; do
    src="${item%%|*}"; dst="${item##*|}"
    remote=$(asu "sha256sum $dst 2>/dev/null" | cut -d' ' -f1)
    if [ -z "$remote" ]; then red "  未安装  $src"
    elif [ "$remote" = "$(sha "$src")" ]; then green "  一致    $src"
    else red "  不一致  $src"; fi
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
  # 防火墙规则是幂等的，重跑一遍即可；看门狗先停再在后台启动
  asu "sh /data/adb/service.d/smsf-fw.sh" >/dev/null 2>&1 || true
  asu "sh /data/adb/service.d/smsf-watchdog.sh stop" >/dev/null 2>&1 || true
  asu "nohup sh /data/adb/service.d/smsf-watchdog.sh >/dev/null 2>&1 &" || true
  sleep 2
  asu "sh /data/adb/service.d/smsf-watchdog.sh status" || true
  git tag -f deployed/android >/dev/null
  green "Android 已更新"
}

pending() {
  for t in ios android; do
    if git rev-parse -q --verify "deployed/$t" >/dev/null; then
      n=$(git rev-list --count "deployed/$t..HEAD")
      echo "deployed/$t 之后还有 $n 个提交没装：$( [ "$n" = 0 ] && echo 无 || git log --oneline "deployed/$t..HEAD" | head -5 | tr '\n' ';')"
    else echo "deployed/$t：还没用本脚本部署过"; fi
  done
}

case "${1:-status}" in
  status)  pending; ios_status || true; android_status || true ;;
  ios)     ios_deploy ;;
  android) android_deploy ;;
  all)     ios_deploy; android_deploy ;;
  *) sed -n '2,13p' "$0"; exit 1 ;;
esac
