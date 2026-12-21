# 安卓网关

> 已有一加 15T 双守护脚本并使用内核 TUN 的设备，请先看[短信网关 XIO 迁移指南](../android/magisk/README.zh-CN.md)。下面的通用脚本默认采用 userspace，切换到 tailscale0 后仅放行回环会阻断隧道请求。

[English](android.md) | **简体中文** · [返回 README](../README.zh-CN.md)

网关是一台插着 SIM 卡、一直插着电的安卓手机。只有 SmsForwarder 是必需的，其他部分需要 root 或者是可选的。
不用 Tailscale 或不 root 的用法见 [setups.zh-CN.md](setups.zh-CN.md)。

| 组成 | 需要 | 作用 | 来源 |
|---|---|---|---|
| **SmsForwarder** | —— | 5000 端口上的 HTTP 接口：发短信、报告电量和设备信息；把收到的每条短信转发到 Bark | App，手动设置 |
| **Tailscale** | root（可选） | 让手机加入你的 tailnet，iPhone 在哪都能连到它 | [Tailscale XIO](https://github.com/xioFelix/Magisk-Tailscale-XIO) 模块 |
| **smsf-fw.sh** | root | 防火墙：5000 端口只接受你放行的来源，默认只放行 Tailscale | 本仓库 `android/service.d/` |
| **smsf-watchdog.sh** | root | 每分钟检查 Tailscale（装了的话）是否在线、SmsForwarder 是否响应，卡住就重启 | 本仓库 `android/service.d/` |

## 配置

### 1. Root 和 Tailscale（可选）

[setups.zh-CN.md](setups.zh-CN.md) 里的 C、D 两种用法跳过这一步。

1. 用 Magisk、KernelSU 或 APatch root，并保持最新。
2. 安装 **[Tailscale XIO](https://github.com/xioFelix/Magisk-Tailscale-XIO)**：从它的 Releases 下载 zip，
   在 root 管理器里安装后重启。
3. 登录：`su -c 'tsctl login'`（也可以用模块的 WebUI）。
4. 检查：`su -c 'tsctl status'` 显示 `Running` 和一个 `100.x.y.z` 地址。记下来，iPhone 上的脚本要用。

此处将 XIO 配置为 userspace 模式，不占手机的 VPN 位置，防火墙也不用配置。
旧的 magisk-tailscaled 模块同样能用；从它迁移的方法见 XIO 的 README。

### 2. SmsForwarder

在 App 里设置：

| 页面 | 设置 |
|---|---|
| 主动控制 → 服务端 | 打开 · 端口 `5000` · 安全措施选 **SM4加密** · 生成密钥（32 位十六进制）· 打开 远程发短信 和 远程查电量 · 开机自启 |
| 通用设置 | **设备名称**（显示为小组件标题）· SIM1 / SIM2 备注（显示在详情页） |
| 发送通道 / 转发规则 | Bark → 填你的 Bark key。打开 Bark **加密**，让 Bark 服务器只能看到密文 |

在安卓系统设置里，给 SmsForwarder：**关闭**电池优化，**允许**后台运行。（看门狗启动时也会设置一次。）

把 SM4 密钥留着，等下要粘贴到 iPhone 上的 Surge 和 Scriptable 里。

### 3. 防火墙和看门狗（需要 root）

在装有本仓库的电脑上，手机用 USB 连接并打开 USB 调试，在 Magisk 里给 *Shell* 授予超级用户，然后运行：

```bash
tools/deploy.sh android
```

它会把两个脚本复制到 `/data/adb/service.d/`（每次开机都会运行），应用防火墙规则并启动看门狗。

防火墙默认只放行 `lo`，正好就是 Tailscale XIO 的流量。用其他 VPN 或只在家里 Wi-Fi 用？
把例外写进手机上的 `/data/adb/smsf-fw.conf`（这个文件不在仓库里）：

```sh
ALLOW_IFACES="lo tun0"      # 其他 VPN 的网卡
ALLOW_SRC="192.168.1.23"    # 一个固定的局域网地址（只在家里 Wi-Fi 用）
```

然后运行 `su -c 'sh /data/adb/service.d/smsf-fw.sh now'`。详见 [setups.zh-CN.md](setups.zh-CN.md)。

没有电脑：用支持 root 的文件管理器把两个文件复制到 `/data/adb/service.d/`，`chmod 755`，然后重启。

## 检查是否正常

- [ ] `su -c 'sh /data/adb/service.d/smsf-watchdog.sh status'` 显示看门狗在运行、tailscaled 正常、服务端能响应
- [ ] `su -c 'iptables -S SMSF_FW'` 列出你放行的网卡 / 地址，最后一条是 `-A SMSF_FW -j DROP`
- [ ] 从没放行的设备（比如同一 Wi-Fi 下的笔记本）访问 `http://<手机局域网 IP>:5000`，会超时
- [ ] 给网关发一条短信，iPhone 上能通过 Bark 收到

## 日常操作

| 要做的事 | 方法 |
|---|---|
| 更新脚本 | `tools/deploy.sh android`（只部署已提交的改动） |
| 看看门狗做了什么 | `su -c 'tail -50 /data/adb/smsf-watchdog/watchdog.log'` |
| 停止看门狗 | `su -c 'sh /data/adb/service.d/smsf-watchdog.sh stop'` |
| 修改防火墙放行的来源 | 编辑 `/data/adb/smsf-fw.conf`，再运行 `su -c 'sh /data/adb/service.d/smsf-fw.sh now'` |
| 去掉防火墙 | `su -c 'sh /data/adb/service.d/smsf-fw.sh remove'`，再删掉这个文件，免得开机又加回来 |
| Tailscale XIO 状态 / 日志 | `su -c 'tsctl status'`、`su -c 'tsctl doctor'`，或者它的 WebUI |
| 安装系统更新 | 重启前在 Magisk 里选 *安装到未使用的槽位（OTA 后）*，root 就不会丢 |

## 故障排查

| 现象 | 原因 | 解决 |
|---|---|---|
| 看门狗日志说 tailscaled 挂了，却一直不重启它 | Tailscale 模块在 root 管理器里被禁用了。看门狗故意不动被禁用的模块 | 启用模块（XIO 不用重启手机就会恢复） |
| Tailscale 一直不正常 | 登录失效或没网 | `su -c 'tsctl status'` / `tsctl doctor`；用 `tsctl login` 重新登录 |
| 看门狗反复重启 SmsForwarder | 安卓把 App 杀掉或冻结了 | 关闭电池优化、允许后台运行，在多任务里锁定 App |
| 系统更新后 root 没了 | 更新替换了 boot 镜像 | 用 Magisk 重新修补；下次用 *安装到未使用的槽位* |
| 没放行的设备也能访问 5000 端口 | 防火墙没生效 | 运行 `tools/deploy.sh android`，再用 `iptables -S SMSF_FW` 检查 |
| 换成其他 VPN / 只用 Wi-Fi 后，iPhone 连不上 | 防火墙还是只放行 `lo` | 在 `/data/adb/smsf-fw.conf` 里加 `ALLOW_IFACES` / `ALLOW_SRC`（见 [setups.zh-CN.md](setups.zh-CN.md)） |
| 脚本报 `not found` 或 `syntax error` | 换行符是 Windows 的 CRLF | 从 git 重新部署，仓库强制使用 LF |
| `deploy.sh` 提示 "no root" | Shell 没有超级用户权限 | 在 Magisk 里授予；第一次弹窗时保持手机解锁 |
