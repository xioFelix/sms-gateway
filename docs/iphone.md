# iPhone

**English** | [简体中文](iphone.zh-CN.md) · [Back to README](../README.md)

Three apps on the iPhone do three jobs:

| App | Files | What it does |
|---|---|---|
| **Surge** | `iphone/surge/smsf_gateway.js` | Checks the gateway every 10 min · alerts · panel · local status bridge for the widget |
| **Scriptable** | `iphone/scriptable/SmsF-网关小组件.js` | Home / lock-screen widget; tap it for the animated dashboard |
| | `iphone/scriptable/SmsF发短信.js` | Send an SMS from SIM 1 or SIM 2 of the gateway |
| | `iphone/scriptable/SmsF-初始化密钥.js` | Save the SM4 key to the iOS Keychain (run once) |
| **Bark** | — | Shows incoming SMS forwarded by the gateway |

Set up the [Android gateway](android.md) first: you need its address and SM4 key.
Only receiving SMS? Bark is all you need on the iPhone — skip Surge and Scriptable.

## Surge

1. **Network:** with Tailscale (recommended), turn on Surge's built-in Tailscale and log in to the same
   tailnet as the gateway. Another VPN or home Wi-Fi only: skip this, see [setups.md](setups.md).
2. **Script:** run `tools/deploy.sh ios` on a Mac, or copy `smsf_gateway.js` into Surge's iCloud folder.
3. **Profile:** copy the lines from `iphone/surge/smsf-gateway.conf` into your Surge profile. Your own
   settings go **only** on the heartbeat line; the script remembers them and the other lines reuse them.
   Nothing personal is ever written into the script file, so updates can simply overwrite it.

   ```
   argument=action=check&server=YOUR_GATEWAY&sm4Key=YOUR_SM4_KEY&probe=YOUR_PROBE
   ```

   | Placeholder | Replace with |
   |---|---|
   | `YOUR_GATEWAY` | `http://<gateway address>:5000` — its Tailscale, VPN or LAN address |
   | `YOUR_SM4_KEY` | the SM4 key from SmsForwarder |
   | `YOUR_PROBE` | something always reachable on the same network, used to tell "iPhone offline" from "gateway down": another tailnet machine, or your router when you use home Wi-Fi only. Optional — without it, only "iPhone has no internet at all" is recognised |

| Line in the profile | Type | What it does |
|---|---|---|
| 短信网关-心跳 | cron, every 10 min | Checks the gateway, sends alerts. Carries the key |
| 短信网关-手动检查 | manual | Checks now and always notifies, with 24 h stats |
| 短信网关-面板数据 + `[Panel]` | panel, every 10 min | Panel: device name, battery, uptime |
| 短信网关-状态桥 | http-request | Answers the widget at `http://smsf-bridge.example.com/status`. Surge intercepts this address on the iPhone, so it does not need to exist and nothing leaves the phone |
| 短信网关-保号 (commented out) | cron, monthly | Optional keep-alive SMS for SIMs that expire without use |

4. Run **短信网关-手动检查** once. You should get a notification with battery level and statistics.

**When Surge alerts you:**
- **Offline:** the gateway has failed for 15 minutes in a row. You get one alert, then one when it is back.
- **Config error:** wrong key or security mode. One alert.
- **Low battery:** ≤ 20 % and not charging.
- **Hot:** battery ≥ 45 °C.
- **No alert** when the iPhone itself is off the tailnet; the widget shows "未连通" instead.

## Scriptable

1. Copy the three scripts into Scriptable's iCloud folder (`tools/deploy.sh ios` does it). Keep the file names.
2. Run **SmsF-初始化密钥** and set:
   - **网关地址** — the same `http://<gateway address>:5000` as in Surge
   - **SM4 密钥** — the same key as in Surge
   - **状态桥地址** — only if you changed `smsf-bridge.example.com` in the Surge profile

   Everything is stored in the iOS Keychain, not in the scripts. `CONFIG.mode` in `SmsF发短信.js` must be `"sm4"`.
3. Run **SmsF发短信** to test: pick a SIM → number (remembers the last one) → text (prefilled from the clipboard).
   It also works from Shortcuts with the parameter `{"sim": 1, "to": "10086", "text": "…"}`.
4. Add the widget: long-press the home screen → Scriptable → any size → *Script* = `SmsF-网关小组件`,
   *When Interacting* = *Run Script*. Lock-screen sizes work too.

The widget title is the **device name** set in SmsForwarder. To override it, set `DEVICE_NAME` at the top of the widget script.

### What the widget shows

<picture><source media="(prefers-color-scheme: dark)" srcset="images/widget-states-dark.png"><img src="images/widget-states-light.png" alt="Widget states" width="560"></picture>

| Label | Meaning |
|---|---|
| 在线 | Last check succeeded |
| 离线 | The gateway does not answer (the reason is shown under the bars) |
| 失败时段 (dashboard) | Number of 10-minute slots in the last 24 h whose last check failed |
| 未连通 | The iPhone is off the tailnet; the gateway is probably fine |
| 配置错误 | Wrong key or security mode |
| 数据过期 | Last data is older than 30 min (iOS refreshes widgets on its own schedule) |
| 无数据 | Surge is off, or the bridge line is missing |

Gray numbers with 上次数据 mean the value is the last one that was read successfully.

### The dashboard

Tap the widget. The dashboard shows battery over 24 h, hourly success rate and latency, and recent failures.

- **Battery:** drag to read any point. The fill under the line is blue while on battery and teal while charging.
- **Success rate:** drag across the bars to see each hour's successes and failures, the number of checks and the
  reason for the last failure.
- **Latency:** drag to see each hour's median response time.
- **立即检查** checks right away. While a check runs, further taps are ignored, and a second check within
  30 seconds returns the result you already have.

Availability counts **10-minute slots**, not checks: each slot counts once, with its last result. Tapping
立即检查 many times therefore cannot raise the number, and an outage counts the same however often it was checked.

While the dashboard is open it refreshes every minute and animates the changes. Widgets themselves cannot
animate — iOS draws them as still images.

<img src="images/dashboard-scrub.gif" alt="Dragging across the battery chart" width="280"> <img src="images/dashboard-bars.gif" alt="Dragging across the success-rate and latency bars" width="280">

## Bark

Install Bark and copy its key into SmsForwarder's Bark channel (see [android.md](android.md)).
Turn on Bark encryption with the same key and IV on both sides.

## Check that it works

- [ ] Surge panel shows the device name and battery
- [ ] Widget shows 在线 with a battery curve
- [ ] SmsF发短信 sends a message that arrives
- [ ] Turning off SmsForwarder on the gateway gives one 离线 alert within about 15–25 minutes, and a recovery notice after turning it back on

## Troubleshooting

| You see | Fix |
|---|---|
| 无数据 · 读不到 Surge 的状态桥 | Turn Surge on; check the `短信网关-状态桥` line is in the profile |
| 无数据 · 还没有检查记录 | Run `短信网关-手动检查` |
| 配置错误 · SM4 密钥没填或格式不对 | Add `&sm4Key=<32 hex>` to the heartbeat line, run the manual check |
| 配置错误 · 密钥或安全模式和网关不一致 | Copy the key again from SmsForwarder; security mode must be SM4 |
| 配置错误 · 网关没开「远程查电量」 | Turn it on in SmsForwarder → 服务端 |
| 未连通 | Reconnect Surge's Tailscale (or your VPN); check the iPhone has internet. Home Wi-Fi only: expected while you are away |
| 离线 · 请求超时 / 连接被拒绝 | Look at the gateway: [android.md → Troubleshooting](android.md#troubleshooting) |
| SmsF发短信 says the key is missing | Run SmsF-初始化密钥 again |
| Still the old version after updating | Wait for iCloud to sync, then `tools/deploy.sh status` |
| No animation on the dashboard | iOS *Reduce Motion* is on (respected on purpose) |
