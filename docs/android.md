# Android gateway

> For existing OnePlus 15T dual guards with kernel TUN, see the [SMS Gateway XIO migration guide](../android/magisk/README.md). The standalone defaults below assume userspace. A loopback-only firewall blocks incoming traffic on tailscale0.

**English** | [简体中文](android.zh-CN.md) · [Back to README](../README.md)

The gateway is an Android phone that holds the SIM cards and stays plugged in. Only SmsForwarder is required;
the other parts need root or are optional — see [setups.md](setups.md) for setups without Tailscale or root.

| Part | Needs | What it does | Where it comes from |
|---|---|---|---|
| **SmsForwarder** | — | HTTP API on port 5000: send SMS, report battery and device info. Forwards every incoming SMS to Bark | app, configured by hand |
| **Tailscale** | root (optional) | Puts the phone on your tailnet so the iPhone can reach it from anywhere | [Tailscale XIO](https://github.com/xioFelix/Magisk-Tailscale-XIO) module |
| **smsf-fw.sh** | root | Firewall: port 5000 only accepts what you allow — by default, Tailscale | this repo, `android/service.d/` |
| **smsf-watchdog.sh** | root | Every minute: is Tailscale up (if installed), does SmsForwarder answer? Restarts what hangs | this repo, `android/service.d/` |

## Setup

### 1. Root and Tailscale (optional)

Skip this step for setups C and D in [setups.md](setups.md).

1. Root with Magisk, KernelSU or APatch, and keep it up to date.
2. Install **[Tailscale XIO](https://github.com/xioFelix/Magisk-Tailscale-XIO)**: download the zip from its
   Releases, install it in the root manager, reboot.
3. Log in: `su -c 'tsctl login'` (or use the module's WebUI).
4. Check: `su -c 'tsctl status'` shows `Running` and a `100.x.y.z` address. Write it down — the iPhone
   scripts need it.

This setup runs XIO in userspace mode, so it does not use the phone's VPN slot and the firewall needs no
config. The older magisk-tailscaled module also works; see XIO's README to migrate from it.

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

### 3. Firewall and watchdog (root)

From a computer with this repo, the phone on USB with USB debugging on, and superuser granted to *Shell* in Magisk:

```bash
tools/deploy.sh android
```

This copies both scripts to `/data/adb/service.d/` (run at every boot), applies the firewall and starts
the watchdog.

The firewall allows only `lo` by default, which is exactly Tailscale XIO's traffic. Using another VPN or only
your home Wi-Fi? Put the exceptions in `/data/adb/smsf-fw.conf` on the phone (it is not part of this repo):

```sh
ALLOW_IFACES="lo tun0"      # another VPN's interface
ALLOW_SRC="192.168.1.23"    # one fixed LAN address (home Wi-Fi only)
```

Then `su -c 'sh /data/adb/service.d/smsf-fw.sh now'`. Details in [setups.md](setups.md).

Without a computer: copy the two files to `/data/adb/service.d/` with a root file manager, `chmod 755`
them, and reboot.

## Check that it works

- [ ] `su -c 'sh /data/adb/service.d/smsf-watchdog.sh status'` says the watchdog is running, tailscaled is fine and the server answers
- [ ] `su -c 'iptables -S SMSF_FW'` lists your allowed interfaces / addresses and ends with `-A SMSF_FW -j DROP`
- [ ] From a device you did not allow (e.g. a laptop on the same Wi-Fi), `http://<phone LAN IP>:5000` times out
- [ ] Send an SMS to the gateway: it arrives on the iPhone through Bark

## Day to day

| Task | How |
|---|---|
| Update the scripts | `tools/deploy.sh android` (only committed changes are deployed) |
| See what the watchdog did | `su -c 'tail -50 /data/adb/smsf-watchdog/watchdog.log'` |
| Stop the watchdog | `su -c 'sh /data/adb/service.d/smsf-watchdog.sh stop'` |
| Change what the firewall allows | edit `/data/adb/smsf-fw.conf`, then `su -c 'sh /data/adb/service.d/smsf-fw.sh now'` |
| Remove the firewall | `su -c 'sh /data/adb/service.d/smsf-fw.sh remove'`, then delete the file so it does not return at boot |
| Tailscale XIO status / logs | `su -c 'tsctl status'`, `su -c 'tsctl doctor'`, or its WebUI |
| Install a system update | Magisk → *Install to inactive slot (after OTA)* before rebooting, so root survives |

## Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| Watchdog log says tailscaled is down but never restarts it | The Tailscale module is disabled in the root manager. The watchdog leaves a disabled module alone on purpose | Enable the module (XIO starts again without a reboot) |
| Tailscale keeps failing | Logged out, or no network | `su -c 'tsctl status'` / `tsctl doctor`; log in again with `tsctl login` |
| Watchdog keeps restarting SmsForwarder | Android kills or freezes the app | Battery optimisation off, background allowed, lock the app in recents |
| Root gone after a system update | The update replaced the boot image | Patch again with Magisk; next time use *Install to inactive slot* |
| Port 5000 reachable from a device you did not allow | Firewall not applied | `tools/deploy.sh android`, then check `iptables -S SMSF_FW` |
| iPhone cannot connect after switching to another VPN / Wi-Fi-only | The firewall still allows only `lo` | Add `ALLOW_IFACES` / `ALLOW_SRC` to `/data/adb/smsf-fw.conf` ([setups.md](setups.md)) |
| Script fails with `not found` or `syntax error` | Windows line endings (CRLF) | Redeploy from git; the repo forces LF |
| `deploy.sh`: "no root" | Shell has no superuser | Grant it in Magisk; keep the phone unlocked for the first prompt |
