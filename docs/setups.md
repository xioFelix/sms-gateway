# Choose a setup

**English** | [简体中文](setups.zh-CN.md) · [Back to README](../README.md)

Only SmsForwarder is required. **Root and Tailscale are optional** — they add remote access,
a firewall and self-repair.

## What each feature needs

| You want | You need |
|---|---|
| Incoming SMS on the iPhone | Android phone + SmsForwarder + Bark. **Nothing else** — the gateway pushes out over the internet |
| Send SMS from the iPhone | + Scriptable + a way for the iPhone to reach the gateway (see below) |
| Monitoring, alerts, widget | + Surge (the widget reads its data from Surge) + a way to reach the gateway |
| Firewall and watchdog on the gateway | + root (Magisk, KernelSU or APatch — all run `/data/adb/service.d/`) |

## Four setups

| | A. Root + Tailscale (recommended) | B. Root + another VPN | C. Root, home Wi-Fi only | D. No root |
|---|---|---|---|---|
| Reach the gateway from | anywhere | anywhere | the same Wi-Fi only | anywhere (Tailscale app) or same Wi-Fi |
| Remote access | [Tailscale XIO](https://github.com/xioFelix/Magisk-Tailscale-XIO) module | ZeroTier, WireGuard, official Tailscale app… | none | official Tailscale app, or none |
| Uses the phone's VPN slot | no (userspace) | usually yes | no | yes, with the Tailscale app |
| Firewall (`smsf-fw.sh`) | default, no config | allow the VPN interface | allow the iPhone's IP | not available |
| Watchdog | yes | yes | yes | not available — rely on SmsForwarder's keep-alive |
| Monitoring when away from home | yes | yes | shows 未连通, no alerts | yes with Tailscale app |

Whatever you pick, keep SmsForwarder on **SM4** (it encrypts every request and response).

---

### A. Root + Tailscale (recommended)

Follow [android.md](android.md) and [iphone.md](iphone.md) as written. The firewall needs no config:
Tailscale XIO runs in userspace mode, so tailnet traffic reaches SmsForwarder through `lo`, and the default
rule (allow `lo` only) lets exactly that through.

### B. Root + another VPN

Any VPN that gives the iPhone a route to the gateway works.

1. On the gateway, find the VPN's interface name: `su -c 'ip addr'` (often `tun0`).
2. Create `/data/adb/smsf-fw.conf` on the gateway:
   ```sh
   ALLOW_IFACES="lo tun0"
   ```
3. Apply it: `su -c 'sh /data/adb/service.d/smsf-fw.sh now'`.
4. On the iPhone, use `http://<gateway VPN address>:5000` as the gateway address — `&server=` on Surge's heartbeat
   line and **网关地址** in SmsF-初始化密钥 — and another machine on the same VPN as `&probe=`.

> The official Tailscale Android app also belongs here: it uses the VPN slot (so it cannot run next to
> sing-box or another VPN app) and traffic arrives on its tun interface, not `lo`.

### C. Root, home Wi-Fi only (no Tailscale)

The iPhone reaches the gateway only when both are on the same Wi-Fi. Incoming SMS still arrive anywhere.

1. **Fixed addresses.** In the router, reserve a DHCP address for the gateway and for the iPhone.
   On the iPhone: Settings → Wi-Fi → (i) next to your home network → Private Wi-Fi Address → **Fixed**,
   so the iPhone keeps the same address on this network.
2. **Firewall** — allow only the iPhone. Create `/data/adb/smsf-fw.conf` on the gateway:
   ```sh
   ALLOW_SRC="192.168.1.23"      # the iPhone's reserved address; several allowed, separated by spaces
   ```
   Apply: `su -c 'sh /data/adb/service.d/smsf-fw.sh now'`. Every other device on the Wi-Fi is now blocked.
3. **iPhone:**
   - Gateway address → `http://<gateway LAN address>:5000` (`&server=` on Surge's heartbeat line, and **网关地址**
     in SmsF-初始化密钥)
   - `&probe=` → your router, e.g. `http://192.168.1.1/`.
     Away from home the router is unreachable too, so the check is classified as 未连通 (iPhone side) and
     you get **no false "offline" alerts**. If another network you use has a router at the same address,
     pick something that only exists at home (a NAS, a printer) instead.
   - Surge's Tailscale is not needed.
4. The watchdog notices there is no Tailscale module and only looks after SmsForwarder.

### D. No root

SmsForwarder works without root. You lose the firewall and the watchdog.

- **Reach the gateway:** install the official Tailscale app on the gateway (uses the VPN slot), or stay on
  the same Wi-Fi (as in C, step 3, without the firewall).
- **Without a firewall, port 5000 is open to every device on the same Wi-Fi.** SM4 still protects the
  content, but avoid shared networks (dorm, office, public Wi-Fi) for the gateway.
- **Keep it running without the watchdog:** SmsForwarder → 通用设置: turn on start on boot and its keep-alive
  options; Android settings: battery optimisation off, background allowed; lock the app in recents.
- Do not copy `android/service.d/` to the phone.

## Do not expose port 5000 to the internet

Port forwarding, SmsForwarder's built-in frpc tunnel or a public reverse proxy would let anyone try the API:

- **SM4 mode** encrypts, but does not check timestamps, so a captured request can be replayed.
- **Sign mode** checks a timestamp (10-minute window by default) but sends the SMS text **unencrypted**.

Neither is meant for the open internet. Use a private network (A, B) or stay on your Wi-Fi (C).
