# 选择用法

[English](setups.md) | **简体中文** · [返回 README](../README.zh-CN.md)

唯一必需的是 SmsForwarder。**Root 和 Tailscale 都是可选的**：它们提供远程访问、防火墙和自动修复。

## 每个功能需要什么

| 你想要 | 需要 |
|---|---|
| 在 iPhone 上收到短信 | 安卓手机 + SmsForwarder + Bark。**别的都不需要**：网关自己通过互联网往外推送 |
| 在 iPhone 上发短信 | 再加 Scriptable，以及 iPhone 能访问到网关的方式（见下文） |
| 监控、提醒、小组件 | 再加 Surge（小组件的数据来自 Surge），以及能访问到网关的方式 |
| 网关上的防火墙和看门狗 | 再加 root（Magisk、KernelSU 或 APatch 都行，它们都会运行 `/data/adb/service.d/`） |

## 四种用法

| | A. Root + Tailscale（推荐） | B. Root + 其他 VPN | C. Root，只在家里 Wi-Fi 用 | D. 不 root |
|---|---|---|---|---|
| 在哪能访问网关 | 任何地方 | 任何地方 | 只在同一个 Wi-Fi | 任何地方（Tailscale App）或同一 Wi-Fi |
| 远程访问方式 | [Tailscale XIO](https://github.com/xioFelix/Magisk-Tailscale-XIO) 模块 | ZeroTier、WireGuard、官方 Tailscale App 等 | 无 | 官方 Tailscale App，或无 |
| 占用手机的 VPN 位置 | 不占（userspace） | 通常占用 | 不占 | 用 Tailscale App 时占用 |
| 防火墙（`smsf-fw.sh`） | 默认设置，不用配置 | 放行 VPN 网卡 | 放行 iPhone 的 IP | 用不了 |
| 看门狗 | 有 | 有 | 有 | 用不了，靠 SmsForwarder 自己保活 |
| 不在家时的监控 | 有 | 有 | 显示「未连通」，不报警 | 用 Tailscale App 时有 |

不管选哪种，SmsForwarder 都保持 **SM4** 模式（每个请求和响应都会加密）。

---

### A. Root + Tailscale（推荐）

按 [android.zh-CN.md](android.zh-CN.md) 和 [iphone.zh-CN.md](iphone.zh-CN.md) 原样配置即可。防火墙不用配置：
Tailscale XIO 跑在 userspace 模式，tailnet 的流量经 `lo` 到达 SmsForwarder，默认规则（只放行 `lo`）正好只让它通过。

### B. Root + 其他 VPN

只要 VPN 能让 iPhone 连到网关就行。

1. 在网关上查 VPN 的网卡名：`su -c 'ip addr'`（常见是 `tun0`）。
2. 在网关上新建 `/data/adb/smsf-fw.conf`：
   ```sh
   ALLOW_IFACES="lo tun0"
   ```
3. 应用：`su -c 'sh /data/adb/service.d/smsf-fw.sh now'`。
4. 在 iPhone 上，把 `smsf_gateway.js` 和 `SmsF发短信.js` 里的 `CONFIG.server` 改成 `http://<网关的 VPN 地址>:5000`，
   `CONFIG.probeUrl` 改成同一个 VPN 里的另一台机器。

> 官方 Tailscale 安卓 App 也属于这一类：它占用 VPN 位置（所以不能和 sing-box 等 VPN App 同时用），
> 流量从它的 tun 网卡进来，而不是 `lo`。

### C. Root，只在家里 Wi-Fi 用（不用 Tailscale）

只有两台手机连着同一个 Wi-Fi 时，iPhone 才能访问网关。收短信不受影响，在哪都能收到。

1. **固定地址。** 在路由器里给网关和 iPhone 各分配一个固定的 DHCP 地址。
   iPhone 上：设置 → 无线局域网 → 家里 Wi-Fi 旁边的 (i) → 私有无线局域网地址 → **固定**，
   这样 iPhone 在这个网络里的地址不会变。
2. **防火墙**：只放行 iPhone。在网关上新建 `/data/adb/smsf-fw.conf`：
   ```sh
   ALLOW_SRC="192.168.1.23"      # iPhone 的固定地址；可以写多个，用空格分隔
   ```
   应用：`su -c 'sh /data/adb/service.d/smsf-fw.sh now'`。之后 Wi-Fi 上的其他设备都访问不了。
3. **iPhone：**
   - `smsf_gateway.js` 和 `SmsF发短信.js` 里的 `CONFIG.server` → `http://<网关的局域网地址>:5000`
   - `smsf_gateway.js` 里的 `CONFIG.probeUrl` → 你的路由器，例如 `http://192.168.1.1/`。
     不在家时路由器也连不上，检查结果会被归为「未连通」（iPhone 这边的问题），**不会误报「离线」**。
     如果你常去的其他网络里路由器也是这个地址，就改用只有家里才有的设备（NAS、打印机等）。
   - 不需要 Surge 的 Tailscale。
4. 看门狗发现没装 Tailscale 模块，就只照看 SmsForwarder。

### D. 不 root

SmsForwarder 不需要 root 也能用。代价是没有防火墙和看门狗。

- **访问网关：** 在网关上装官方 Tailscale App（占用 VPN 位置），或者只在同一个 Wi-Fi 下用（同 C 的第 3 步，没有防火墙）。
- **没有防火墙时，同一 Wi-Fi 里的任何设备都能访问 5000 端口。** SM4 仍然保护着内容，
  但网关最好别连宿舍、公司、公共场所这类共用的 Wi-Fi。
- **没有看门狗时怎么保活：** SmsForwarder → 通用设置：打开开机自启和保活选项；安卓系统设置：关闭电池优化、
  允许后台运行；在多任务里锁定 App。
- 不要把 `android/service.d/` 复制到手机上。

## 不要把 5000 端口暴露到公网

端口转发、SmsForwarder 自带的 frpc 内网穿透、公网反向代理，都会让任何人都能尝试调用这个接口：

- **SM4 模式**会加密，但不校验时间戳，截获的请求可以原样重放。
- **签名模式**会校验时间戳（默认允许 10 分钟误差），但短信内容是**明文**传输的。

两种模式都不是为公网设计的。请用私有网络（A、B），或者只在家里 Wi-Fi 用（C）。
