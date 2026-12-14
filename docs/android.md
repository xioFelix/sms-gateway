# Android gateway

**English** | [简体中文](android.zh-CN.md) · [Back to README](../README.md)

The gateway is a rooted Android phone that holds the SIM cards. It stays plugged in and runs four things:

| Part | What it does | Where it comes from |
|---|---|---|
| **SmsForwarder** | HTTP API on port 5000: send SMS, report battery and device info. Forwards every incoming SMS to Bark. | app, configured by hand |
| **Tailscale** (Magisk module, userspace) | Puts the phone on your tailnet so the iPhone can reach it from anywhere | Magisk module, configured by hand |
| **smsf-fw.sh** | Firewall: port 5000 only accepts connections that arrive through Tailscale | this repo, `android/service.d/` |
| **smsf-watchdog.sh** | Every minute: is Tailscale up, does SmsForwarder answer? Restarts what hangs | this repo, `android/service.d/` |

## Setup

### 1. Root and Tailscale

1. Root with Magisk. Keep Magisk up to date.
2. Install the **Magisk-Tailscaled** module (userspace networking) and log in as its README describes.
3. Check: `su -c 'tailscale status'` lists the phone with a `100.x.y.z` address. Write it down — the
   iPhone scripts need it.

### 2. SmsForwarder

In the app:

| Screen | Setting |
|---|---|
| 主动控制 → 服务端 | On · port `5000` · 安全措施 **SM4加密** · generate a key (32 hex characters) · enable 远程发短信 and 远程查电量 · start on boot |
| 通用设置 | **设备名称** (shown as the widget title) · SIM1 / SIM2 备注 (shown on the dashboard) |
| 发送通道 / 转发规则 | Bark → your Bark key. Turn on Bark **encryption** so the Bark server only sees ciphertext |

In Android settings, for SmsForwarder: battery optimisation **off**, background activity **allowed**.
(The watchdog also sets this when it starts.)

Keep the SM4 key at hand — you will paste it into Surge and Scriptable on the iPhone.

### 3. Firewall and watchdog

From a computer with this repo, the phone on USB with USB debugging on, and superuser granted to *Shell* in Magisk:

```bash
tools/deploy.sh android
```

This copies both scripts to `/data/adb/service.d/` (Magisk runs them at every boot), applies the firewall
and starts the watchdog.

Without a computer: copy the two files to `/data/adb/service.d/` with a root file manager, `chmod 755`
them, and reboot.

## Check that it works

- [ ] `su -c 'sh /data/adb/service.d/smsf-watchdog.sh status'` says the watchdog is running, tailscaled is fine and the server answers
- [ ] `su -c 'iptables -S INPUT | grep 5000'` shows `-A INPUT -p tcp --dport 5000 ! -i lo -j DROP`
- [ ] From another device on the same Wi-Fi (not via Tailscale), `http://<phone LAN IP>:5000` times out
- [ ] Send an SMS to the gateway: it arrives on the iPhone through Bark

## Day to day

| Task | How |
|---|---|
| Update the scripts | `tools/deploy.sh android` (only committed changes are deployed) |
| See what the watchdog did | `su -c 'tail -50 /data/adb/smsf-watchdog/watchdog.log'` |
| Stop the watchdog | `su -c 'sh /data/adb/service.d/smsf-watchdog.sh stop'` |
| Remove the firewall | delete `smsf-fw.sh` and reboot, or `iptables -D INPUT -p tcp --dport 5000 ! -i lo -j DROP` (same for `ip6tables`) |
| Install a system update | Magisk → *Install to inactive slot (after OTA)* before rebooting, so root survives |

## Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| Watchdog log says tailscaled is down but never restarts it | The Tailscale module is disabled in Magisk (a `disable` file in its folder). The watchdog leaves a disabled module alone on purpose | Enable the module in Magisk and reboot |
| Watchdog keeps restarting SmsForwarder | Android kills or freezes the app | Battery optimisation off, background allowed, lock the app in recents |
| Root gone after a system update | The update replaced the boot image | Patch again with Magisk; next time use *Install to inactive slot* |
| Port 5000 reachable over Wi-Fi | Firewall not applied | `tools/deploy.sh android`, then check `iptables -S INPUT` |
| Script fails with `not found` or `syntax error` | Windows line endings (CRLF) | Redeploy from git; the repo forces LF |
| `deploy.sh`: "no root" | Shell has no superuser | Grant it in Magisk; keep the phone unlocked for the first prompt |
