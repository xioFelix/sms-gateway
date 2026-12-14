# 安卓网关

[English](android.md) | **简体中文** · [返回 README](../README.zh-CN.md)

网关是一台插着 SIM 卡、已 root 的安卓手机，一直插着电，上面运行四样东西：

| 组成 | 作用 | 来源 |
|---|---|---|
| **SmsForwarder** | 5000 端口上的 HTTP 接口：发短信、报告电量和设备信息；把收到的每条短信转发到 Bark | App，手动设置 |
| **Tailscale**（Magisk 模块，userspace） | 让手机加入你的 tailnet，iPhone 在哪都能连到它 | Magisk 模块，手动设置 |
| **smsf-fw.sh** | 防火墙：5000 端口只接受从 Tailscale 进来的连接 | 本仓库 `android/service.d/` |
| **smsf-watchdog.sh** | 每分钟检查 Tailscale 是否在线、SmsForwarder 是否响应，卡住就重启 | 本仓库 `android/service.d/` |

## 配置

### 1. Root 和 Tailscale

1. 用 Magisk root，并保持 Magisk 最新。
2. 安装 **Magisk-Tailscaled** 模块（userspace 网络），按它的 README 登录。
3. 检查：`su -c 'tailscale status'` 里能看到这台手机和一个 `100.x.y.z` 地址。记下来，iPhone 上的脚本要用。

### 2. SmsForwarder

在 App 里设置：

| 页面 | 设置 |
|---|---|
| 主动控制 → 服务端 | 打开 · 端口 `5000` · 安全措施选 **SM4加密** · 生成密钥（32 位十六进制）· 打开 远程发短信 和 远程查电量 · 开机自启 |
| 通用设置 | **设备名称**（显示为小组件标题）· SIM1 / SIM2 备注（显示在详情页） |
| 发送通道 / 转发规则 | Bark → 填你的 Bark key。打开 Bark **加密**，让 Bark 服务器只能看到密文 |

在安卓系统设置里，给 SmsForwarder：**关闭**电池优化，**允许**后台运行。（看门狗启动时也会设置一次。）

把 SM4 密钥留着，等下要粘贴到 iPhone 上的 Surge 和 Scriptable 里。

### 3. 防火墙和看门狗

在装有本仓库的电脑上，手机用 USB 连接并打开 USB 调试，在 Magisk 里给 *Shell* 授予超级用户，然后运行：

```bash
tools/deploy.sh android
```

它会把两个脚本复制到 `/data/adb/service.d/`（Magisk 每次开机都会运行），应用防火墙规则并启动看门狗。

没有电脑：用支持 root 的文件管理器把两个文件复制到 `/data/adb/service.d/`，`chmod 755`，然后重启。

## 检查是否正常

- [ ] `su -c 'sh /data/adb/service.d/smsf-watchdog.sh status'` 显示看门狗在运行、tailscaled 正常、服务端能响应
- [ ] `su -c 'iptables -S INPUT | grep 5000'` 能看到 `-A INPUT -p tcp --dport 5000 ! -i lo -j DROP`
- [ ] 从同一 Wi-Fi 下的另一台设备（不走 Tailscale）访问 `http://<手机局域网 IP>:5000`，会超时
- [ ] 给网关发一条短信，iPhone 上能通过 Bark 收到

## 日常操作

| 要做的事 | 方法 |
|---|---|
| 更新脚本 | `tools/deploy.sh android`（只部署已提交的改动） |
| 看看门狗做了什么 | `su -c 'tail -50 /data/adb/smsf-watchdog/watchdog.log'` |
| 停止看门狗 | `su -c 'sh /data/adb/service.d/smsf-watchdog.sh stop'` |
| 去掉防火墙 | 删除 `smsf-fw.sh` 后重启，或运行 `iptables -D INPUT -p tcp --dport 5000 ! -i lo -j DROP`（`ip6tables` 也一样） |
| 安装系统更新 | 重启前在 Magisk 里选 *安装到未使用的槽位（OTA 后）*，root 就不会丢 |

## 故障排查

| 现象 | 原因 | 解决 |
|---|---|---|
| 看门狗日志说 tailscaled 挂了，却一直不重启它 | Tailscale 模块在 Magisk 里被禁用了（模块目录里有 `disable` 文件）。看门狗故意不动被禁用的模块 | 在 Magisk 里启用模块后重启 |
| 看门狗反复重启 SmsForwarder | 安卓把 App 杀掉或冻结了 | 关闭电池优化、允许后台运行，在多任务里锁定 App |
| 系统更新后 root 没了 | 更新替换了 boot 镜像 | 用 Magisk 重新修补；下次用 *安装到未使用的槽位* |
| 在 Wi-Fi 下能访问 5000 端口 | 防火墙没生效 | 运行 `tools/deploy.sh android`，再用 `iptables -S INPUT` 检查 |
| 脚本报 `not found` 或 `syntax error` | 换行符是 Windows 的 CRLF | 从 git 重新部署，仓库强制使用 LF |
| `deploy.sh` 提示 "no root" | Shell 没有超级用户权限 | 在 Magisk 里授予；第一次弹窗时保持手机解锁 |
