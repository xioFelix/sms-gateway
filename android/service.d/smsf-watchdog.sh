#!/system/bin/sh
# 短信网关看门狗（root，Magisk service.d）
#
# 每分钟检查一次，并把异常记到日志里：
#   1. tailscaled 是否在运行（模块被你在 Magisk 里关掉时不会去拉起；没装 Tailscale 模块就跳过这项）
#   2. SmsForwarder 的服务端是否真的能响应（不只是端口开着——应用被系统冻结时端口还在，但不回应）
# 连续 2 次不正常才动手修复，且同一项 10 分钟内最多修复一次，避免反复重启。
# 启动时还会把 SmsForwarder 加入省电白名单、允许后台运行，减少被系统冻结/休眠。
#
# 安装：放到 /data/adb/service.d/smsf-watchdog.sh 并 chmod 755，开机自动运行
# 立即启动：su -c 'sh /data/adb/service.d/smsf-watchdog.sh &'
# 查看状态：su -c 'sh /data/adb/service.d/smsf-watchdog.sh status'
# 停止：    su -c 'sh /data/adb/service.d/smsf-watchdog.sh stop'

# 下面的 SMSF_WD_* 环境变量只给测试用（tests/watchdog.test.sh），手机上不设置，保持默认值
INTERVAL=${SMSF_WD_INTERVAL:-60}
PORT=5000
PKGS="cn.ppps.forwarder com.idormy.sms.forwarder"
MODDIR=${SMSF_WD_MODDIR:-/data/adb/modules}
TS_MODULES="$MODDIR/magisk-tailscaled $MODDIR/tailscale_xio"
DIR=${SMSF_WD_DIR:-/data/adb/smsf-watchdog}
LOG=$DIR/watchdog.log
PIDF=$DIR/pid
BB=${SMSF_WD_BB:-/data/adb/magisk/busybox}
COOLDOWN=${SMSF_WD_COOLDOWN:-600}
START_DELAY=${SMSF_WD_START_DELAY:-30}

mkdir -p "$DIR"
log() { echo "$(date '+%m-%d %H:%M:%S') $*" >> "$LOG"; }
trim_log() { [ "$(wc -l < "$LOG" 2>/dev/null || echo 0)" -gt 2000 ] && tail -n 1000 "$LOG" > "$LOG.tmp" && mv "$LOG.tmp" "$LOG"; }

find_pkg() { for p in $PKGS; do pm path "$p" >/dev/null 2>&1 && { echo "$p"; return; }; done; }
ts_bin() { command -v tailscale 2>/dev/null || ls "$MODDIR"/*/system/bin/tailscale 2>/dev/null | head -n1; }
ts_svc() { command -v tailscaled.service 2>/dev/null || ls "$MODDIR"/*/system/bin/tailscaled.service 2>/dev/null | head -n1; }
# 重启 tailscaled：Tailscale XIO 模块用 tsctl restart，magisk-tailscaled 用 tailscaled.service restart
ts_restart() {
  if command -v tsctl >/dev/null 2>&1; then echo "tsctl restart"; tsctl restart >/dev/null 2>&1; return; fi
  s=$(ts_svc); [ -n "$s" ] || { echo "找不到重启命令"; return 1; }
  echo "$s restart"; "$s" restart >/dev/null 2>&1
}
# 没装任何 Tailscale 模块（不用 Tailscale 的用法）
ts_absent() { [ -z "$(ts_bin)" ]; }
ts_disabled() { for m in $TS_MODULES; do [ -d "$m" ] && { [ -f "$m/disable" ] || [ -f "$m/remove" ]; } && return 0; done; return 1; }
ts_ok() { b=$(ts_bin); [ -n "$b" ] && "$b" status >/dev/null 2>&1; }

# 服务端能给出任何 HTTP 响应（哪怕是 404/500）就算活着；超时/拒绝连接才算挂
http_ok() {
  out=$("$BB" wget -q -T 5 -O /dev/null "http://127.0.0.1:$PORT/" 2>&1); rc=$?
  [ $rc -eq 0 ] && return 0
  echo "$out" | grep -q "HTTP/" && return 0
  return 1
}
# 端口是否在监听（/proc/net/tcp 里 5000=0x1388，状态 0A=LISTEN）
port_listening() { awk -v p=":$(printf '%04X' $PORT)" '$4=="0A" && substr($2,length($2)-4)==p {f=1} END{exit !f}' /proc/net/tcp /proc/net/tcp6 2>/dev/null; }

whitelist() {
  dumpsys deviceidle whitelist +"$1" >/dev/null 2>&1
  cmd appops set "$1" RUN_ANY_IN_BACKGROUND allow >/dev/null 2>&1
  cmd appops set "$1" RUN_IN_BACKGROUND allow >/dev/null 2>&1
}

restart_smsf() {
  am force-stop "$1"
  sleep 2
  am start-foreground-service -n "$1/.service.ForegroundService" -a START >/dev/null 2>&1 \
    || monkey -p "$1" -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1
  sleep 8
  am startservice -n "$1/.service.HttpServerService" >/dev/null 2>&1
}

status() {
  pkg=$(find_pkg)
  echo "看门狗进程：$( [ -f "$PIDF" ] && kill -0 "$(cat "$PIDF")" 2>/dev/null && echo "运行中 (pid $(cat "$PIDF"))" || echo 未运行)"
  echo "SmsForwarder 包名：${pkg:-未找到}"
  if ts_absent; then echo "tailscaled：没装 Tailscale 模块，不检查"; elif ts_disabled; then echo "tailscaled：模块已在 Magisk 里关闭"; elif ts_ok; then echo "tailscaled：正常"; else echo "tailscaled：没在运行"; fi
  if http_ok; then echo "服务端：能响应"; elif port_listening; then echo "服务端：端口开着但不响应（疑似被系统冻结）"; else echo "服务端：没有在监听 $PORT"; fi
  echo "--- 最近 30 条日志 ---"; tail -n 30 "$LOG" 2>/dev/null
}

case "$1" in
  status) status; exit 0 ;;
  stop) [ -f "$PIDF" ] && kill "$(cat "$PIDF")" 2>/dev/null && rm -f "$PIDF" && echo 已停止; exit 0 ;;
esac

# 单实例
if [ -f "$PIDF" ] && kill -0 "$(cat "$PIDF")" 2>/dev/null; then exit 0; fi

(
  while [ "$(getprop sys.boot_completed)" != "1" ]; do sleep 5; done
  sleep "$START_DELAY"
  [ -x "$BB" ] || BB=busybox
  PKG=$(find_pkg)
  log "启动：包名=${PKG:-未找到}"
  [ -n "$PKG" ] && whitelist "$PKG"

  ts_bad=0; http_bad=0; ts_fix=0; http_fix=0; last_hb=0
  while true; do
    now=$(date +%s)
    [ -z "$PKG" ] && PKG=$(find_pkg) && [ -n "$PKG" ] && whitelist "$PKG"

    # ---- tailscaled ----
    if ts_absent || ts_disabled; then
      ts_bad=0
    elif ts_ok; then
      [ $ts_bad -ge 2 ] && log "tailscaled 恢复"
      ts_bad=0
    else
      ts_bad=$((ts_bad + 1))
      log "tailscaled 不正常（第 $ts_bad 次）"
      if [ $ts_bad -ge 2 ] && [ $((now - ts_fix)) -ge $COOLDOWN ]; then
        log "→ 重启 tailscaled：$(ts_restart)"
        ts_fix=$now
      fi
    fi

    # ---- SmsForwarder 服务端 ----
    if [ -n "$PKG" ]; then
      if http_ok; then
        [ $http_bad -ge 2 ] && log "服务端恢复"
        http_bad=0
      else
        http_bad=$((http_bad + 1))
        if port_listening; then why="端口开着但不响应（疑似被冻结）"; else why="端口没在监听"; fi
        log "服务端不正常（第 $http_bad 次）：$why"
        if [ $http_bad -ge 2 ] && [ $((now - http_fix)) -ge $COOLDOWN ]; then
          log "→ 重启 SmsForwarder"
          restart_smsf "$PKG"; whitelist "$PKG"
          http_fix=$now
        fi
      fi
    fi

    # 每 6 小时记一条心跳，确认看门狗还活着
    if [ $((now - last_hb)) -ge 21600 ]; then log "心跳：tailscaled=$(ts_absent && echo 未安装 || { ts_ok && echo ok || echo bad; }) 服务端=$(http_ok && echo ok || echo bad)"; last_hb=$now; trim_log; fi
    sleep $INTERVAL
  done
) &
echo $! > "$PIDF"
