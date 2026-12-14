#!/system/bin/sh
# SmsForwarder 端口防火墙 v2：5000 端口只放行你指定的来源，其余一律丢弃
#
# 默认只放行本机回环（lo）。Tailscale 用 userspace 模式（Tailscale XIO 模块、magisk-tailscaled）时，
# tailnet 进来的连接会被转到 127.0.0.1:5000，所以默认设置下 Tailscale 能用，Wi-Fi / 蜂窝网络上的访问全部被丢弃。
#
# 不用 Tailscale，或者用的是别的组网方式，就在手机上建 /data/adb/smsf-fw.conf（不放进仓库），例如：
#   ALLOW_IFACES="lo tun0"          # 再放行一个网卡：官方 Tailscale App、ZeroTier、WireGuard 等（名字用 ip addr 查）
#   ALLOW_SRC="192.168.1.23"        # 再放行某个 IP：只在家里 Wi-Fi 用时，填 iPhone 的固定局域网地址（可写多个，空格分隔）
#   PORT=5000                       # SmsForwarder 服务端端口
# 改完配置后重新运行本脚本即可生效，不用重启。
#
# 安装：放到 /data/adb/service.d/smsf-fw.sh 并 chmod 755，开机由 Magisk 自动执行
# 撤销：删除本文件后重启；或立即执行  sh smsf-fw.sh remove

CONF=${SMSF_FW_CONF:-/data/adb/smsf-fw.conf}   # SMSF_FW_CONF 只给测试用
PORT=5000
ALLOW_IFACES="lo"
ALLOW_SRC=""
# shellcheck disable=SC1090
[ -f "$CONF" ] && . "$CONF"

CHAIN=SMSF_FW

# 删掉 v1 版本加的那条规则（v1 直接在 INPUT 里插 DROP）
remove_legacy() {
  for IPT in iptables ip6tables; do
    while $IPT -C INPUT -p tcp --dport "$PORT" ! -i lo -j DROP 2>/dev/null; do
      $IPT -D INPUT -p tcp --dport "$PORT" ! -i lo -j DROP
    done
  done
}

remove_all() {
  remove_legacy
  for IPT in iptables ip6tables; do
    while $IPT -C INPUT -p tcp --dport "$PORT" -j "$CHAIN" 2>/dev/null; do
      $IPT -D INPUT -p tcp --dport "$PORT" -j "$CHAIN"
    done
    $IPT -F "$CHAIN" 2>/dev/null
    $IPT -X "$CHAIN" 2>/dev/null
  done
}

apply() {
  remove_legacy
  for IPT in iptables ip6tables; do
    $IPT -N "$CHAIN" 2>/dev/null      # 已存在就沿用
    $IPT -F "$CHAIN"                  # 每次重建，改了配置也能生效
    for i in $ALLOW_IFACES; do $IPT -A "$CHAIN" -i "$i" -j RETURN; done
    for s in $ALLOW_SRC; do
      case "$s" in
        *:*) [ "$IPT" = ip6tables ] && $IPT -A "$CHAIN" -s "$s" -j RETURN ;;
        *)   [ "$IPT" = iptables ]  && $IPT -A "$CHAIN" -s "$s" -j RETURN ;;
      esac
    done
    $IPT -A "$CHAIN" -j DROP
    # INPUT 里只挂一条跳转，重复运行不会重复添加
    $IPT -C INPUT -p tcp --dport "$PORT" -j "$CHAIN" 2>/dev/null || $IPT -I INPUT -p tcp --dport "$PORT" -j "$CHAIN"
  done
  log -t smsf-fw "port $PORT allowed from: ifaces=[$ALLOW_IFACES] src=[$ALLOW_SRC]"
}

case "$1" in
  remove) remove_all; echo "removed"; exit 0 ;;
  now) ;;                              # 手动立即应用，不等开机完成
  *)
    while [ "$(getprop sys.boot_completed)" != "1" ]; do sleep 2; done
    sleep 5 ;;
esac
apply
