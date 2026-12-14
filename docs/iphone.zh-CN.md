# iPhone

[English](iphone.md) | **简体中文** · [返回 README](../README.zh-CN.md)

iPhone 上的三个 App 各管一件事：

| App | 文件 | 作用 |
|---|---|---|
| **Surge** | `iphone/surge/smsf_gateway.js` | 每 10 分钟检查一次网关 · 提醒 · 面板 · 给小组件的本机状态桥 |
| **Scriptable** | `iphone/scriptable/SmsF-网关小组件.js` | 桌面 / 锁屏小组件；点开是带动画的详情页 |
| | `iphone/scriptable/SmsF发短信.js` | 用网关上的 SIM 1 或 SIM 2 发短信 |
| | `iphone/scriptable/SmsF-初始化密钥.js` | 把 SM4 密钥存进 iOS 钥匙串（运行一次即可） |
| **Bark** | —— | 显示网关转发过来的短信 |

先配置好[安卓网关](android.zh-CN.md)：这里要用到它的地址和 SM4 密钥。
只需要收短信？iPhone 上装 Bark 就够了，Surge 和 Scriptable 都可以跳过。

## Surge

1. **网络：** 用 Tailscale（推荐）时，打开 Surge 内置的 Tailscale，登录和网关同一个 tailnet。
   用其他 VPN 或只在家里 Wi-Fi 用：跳过这一步，见 [setups.zh-CN.md](setups.zh-CN.md)。
2. **脚本：** 在 Mac 上运行 `tools/deploy.sh ios`，或者把 `smsf_gateway.js` 复制到 Surge 的 iCloud 文件夹。
3. **配置：** 把 `iphone/surge/smsf-gateway.conf` 里的几行复制到你的 Surge 配置。个人设置**只**填在心跳那一行，
   脚本会记住它们，其他几行自动共用。脚本文件里不写任何个人设置，所以更新时直接覆盖就行。

   ```
   argument=action=check&server=YOUR_GATEWAY&sm4Key=YOUR_SM4_KEY&probe=YOUR_PROBE
   ```

   | 占位符 | 换成 |
   |---|---|
   | `YOUR_GATEWAY` | `http://<网关地址>:5000`，填它的 Tailscale、VPN 或局域网地址 |
   | `YOUR_SM4_KEY` | SmsForwarder 里的 SM4 密钥 |
   | `YOUR_PROBE` | 同一网络里一直能访问到的东西，用来区分「iPhone 没联网」和「网关挂了」：tailnet 上的另一台机器；只在家里 Wi-Fi 用时填路由器。可以不填，不填时只能识别「iPhone 完全没网」 |

| 配置里的行 | 类型 | 作用 |
|---|---|---|
| 短信网关-心跳 | 定时，每 10 分钟 | 检查网关、发提醒。密钥填在这一行 |
| 短信网关-手动检查 | 手动 | 立即检查，并且一定发通知，附 24 小时统计 |
| 短信网关-面板数据 + `[Panel]` | 面板，每 10 分钟 | 面板：设备名、电量、可用率 |
| 短信网关-状态桥 | http-request | 在 `http://smsf-bridge.example.com/status` 应答小组件。Surge 在 iPhone 本机拦截这个地址，所以它不需要真实存在，数据也不出手机 |
| 短信网关-保号（已注释） | 定时，每月 | 可选：给长时间不用会停机的卡发保号短信 |

4. 运行一次 **短信网关-手动检查**，应该会收到一条带电量和统计的通知。

**Surge 什么时候提醒你：**
- **离线：** 网关连续 15 分钟失败。只提醒一次，恢复时再通知一次。
- **配置错误：** 密钥或安全模式不对。提醒一次。
- **电量低：** 不在充电且 ≤ 20%。
- **温度高：** 电池 ≥ 45°C。
- **不提醒：** iPhone 自己没连上 tailnet 时不提醒，小组件会显示「未连通」。

## Scriptable

1. 把三个脚本复制到 Scriptable 的 iCloud 文件夹（`tools/deploy.sh ios` 会做这件事），文件名不要改。
2. 运行 **SmsF-初始化密钥**，设置：
   - **网关地址**：和 Surge 里一样的 `http://<网关地址>:5000`
   - **SM4 密钥**：和 Surge 里一样的密钥
   - **状态桥地址**：只有在 Surge 配置里改了 `smsf-bridge.example.com` 时才需要设置

   这些都存在 iOS 钥匙串里，不在脚本里。`SmsF发短信.js` 里的 `CONFIG.mode` 要是 `"sm4"`。
3. 运行 **SmsF发短信** 试一下：选卡 → 号码（会记住上一次）→ 内容（默认填剪贴板）。
   也可以在快捷指令里调用，参数为 `{"sim": 1, "to": "10086", "text": "…"}`。
4. 添加小组件：长按桌面 → Scriptable → 任意尺寸 → *Script* 选 `SmsF-网关小组件`，
   *When Interacting* 选 *Run Script*。锁屏尺寸也可以。

小组件的标题是 SmsForwarder 里设置的**设备名称**。想换成别的，就在小组件脚本开头设置 `DEVICE_NAME`。

### 小组件上显示的状态

<picture><source media="(prefers-color-scheme: dark)" srcset="images/widget-states-dark.png"><img src="images/widget-states-light.png" alt="小组件状态" width="560"></picture>

| 标签 | 含义 |
|---|---|
| 在线 | 最近一次检查成功 |
| 离线 | 网关没有响应（原因显示在色块下面） |
| 失败时段（详情页） | 最近 24 小时里，最后一次检查失败的 10 分钟时段数 |
| 未连通 | iPhone 没连上 tailnet，网关多半没事 |
| 配置错误 | 密钥或安全模式不对 |
| 数据过期 | 最后一次数据超过 30 分钟（iOS 按自己的节奏刷新小组件） |
| 无数据 | Surge 没开，或者配置里少了状态桥那一行 |

数字变灰并显示「上次数据」，表示这是最后一次成功读到的值。

### 详情页

点一下小组件就能打开。详情页显示 24 小时电量曲线、每小时成功率和延迟，以及最近的失败记录。

- **电量：** 拖动查看任意时刻。曲线下方的填充，用电池时是蓝色，充电时是青绿色。
- **成功率：** 在柱子上拖动，查看每小时的成功和失败次数、检查了几次，以及最后一次失败的原因。
- **延迟：** 拖动查看每小时的响应时间中位数。
- **立即检查：** 马上检查一次。检查进行中再点不会重复触发；30 秒内再次检查会直接显示刚拿到的结果。

可用率按 **10 分钟时段**计算，而不是按检查次数：每个时段只算一次，取最后一次的结果。
所以连续点「立即检查」不会把可用率刷高；网关掉线时，不管检查了多少次，算出来的结果也一样。

页面打开期间每分钟自动刷新，数据变化时有动画。小组件本身不能做动画，因为 iOS 把它当作静态图片来显示。

<img src="images/dashboard-scrub.gif" alt="在电量图上拖动" width="280"> <img src="images/dashboard-bars.gif" alt="在成功率和延迟柱状图上拖动" width="280">

## Bark

安装 Bark，把它的 key 填到 SmsForwarder 的 Bark 通道里（见 [android.zh-CN.md](android.zh-CN.md)）。
打开 Bark 加密，两边用同样的 key 和 IV。

## 检查是否正常

- [ ] Surge 面板显示设备名和电量
- [ ] 小组件显示「在线」和电量曲线
- [ ] 用 SmsF发短信 发一条短信，对方能收到
- [ ] 在网关上关掉 SmsForwarder，大约 15–25 分钟内收到一次「离线」提醒；重新打开后收到恢复通知

## 故障排查

| 看到的提示 | 解决 |
|---|---|
| 无数据 · 读不到 Surge 的状态桥 | 打开 Surge；确认配置里有「短信网关-状态桥」那一行 |
| 无数据 · 还没有检查记录 | 运行「短信网关-手动检查」 |
| 配置错误 · SM4 密钥没填或格式不对 | 在心跳那一行加 `&sm4Key=<32 位十六进制>`，再手动检查一次 |
| 配置错误 · 密钥或安全模式和网关不一致 | 从 SmsForwarder 重新复制密钥；安全模式必须是 SM4 |
| 配置错误 · 网关没开「远程查电量」 | 在 SmsForwarder → 服务端 里打开 |
| 未连通 | 重新连接 Surge 的 Tailscale（或你的 VPN）；确认 iPhone 有网。只在家里 Wi-Fi 用时，人不在家就会这样，属于正常 |
| 离线 · 请求超时 / 连接被拒绝 | 去查网关：[android.zh-CN.md → 故障排查](android.zh-CN.md#故障排查) |
| SmsF发短信 提示没有密钥 | 重新运行 SmsF-初始化密钥 |
| 更新后还是旧版 | 等 iCloud 同步完，再用 `tools/deploy.sh status` 核对 |
| 详情页没有动画 | 开了 iOS 的"减弱动态效果"（这是有意遵循的） |
