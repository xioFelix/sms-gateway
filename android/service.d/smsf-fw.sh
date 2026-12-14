#!/system/bin/sh
# SmsForwarder 端口防火墙：只允许本机回环访问 5000 端口
#
# 原理：Magisk-Tailscaled 跑在 userspace 模式，从 tailnet 进来的连接会被 tailscaled
#       转发到 127.0.0.1:5000（走 lo 网卡），所以 Tailscale 照常能用；
#       而宿舍/公司 Wi-Fi、蜂窝网络上直接访问 手机IP:5000 的连接会被丢弃。
#
# 安装：放到 /data/adb/service.d/smsf-fw.sh 并 chmod 755，开机由 Magisk 自动执行
# 撤销：删除本文件后重启；或立即执行
#       iptables -D INPUT -p tcp --dport 5000 ! -i lo -j DROP
#       ip6tables -D INPUT -p tcp --dport 5000 ! -i lo -j DROP

PORT=5000

# 等开机完成
while [ "$(getprop sys.boot_completed)" != "1" ]; do sleep 2; done
sleep 5

for IPT in iptables ip6tables; do
  # 已存在就不重复插入
  if ! $IPT -C INPUT -p tcp --dport "$PORT" ! -i lo -j DROP 2>/dev/null; then
    $IPT -I INPUT -p tcp --dport "$PORT" ! -i lo -j DROP
  fi
done

log -t smsf-fw "port $PORT restricted to loopback"
