# sms-gateway

**English** | [简体中文](README.zh-CN.md)

Use a spare Android phone as an SMS gateway, and watch and control it from your iPhone.

- **Receive:** every SMS on the gateway's SIM cards arrives on your iPhone as a push.
- **Send:** send an SMS from any SIM on the gateway, from the iPhone.
- **Monitor:** a widget shows battery, uptime and failures; you get one alert when the gateway goes offline.
- **Self-repair:** the gateway restarts Tailscale or SmsForwarder by itself when they hang.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/widgets-dark.png">
  <img src="docs/images/widgets-light.png" alt="Device-status widgets: small, medium, large and lock screen" width="640">
</picture>

## How it fits together

<img src="docs/images/architecture.svg" alt="Architecture: iPhone (Surge, Scriptable) talks to the Android gateway (SmsForwarder) over Tailscale; incoming SMS reach the iPhone through Bark" width="100%">

1. **Surge** on the iPhone asks the gateway for its status every 10 minutes and alerts you when something is wrong.
2. **Scriptable** sends SMS through the gateway.
3. The **widget** reads the status from Surge on the same iPhone, so it needs no keys.
4. **SmsForwarder** pushes every incoming SMS to the iPhone through **Bark**.

In the recommended setup all traffic between the devices goes through **Tailscale** and is also
**SM4-encrypted**, and the gateway's port is closed to everything except Tailscale. Details: [docs/architecture.md](docs/architecture.md).

## What you need

| Required | Optional |
|---|---|
| An Android phone with SIM cards + **SmsForwarder** | **Root** (Magisk / KernelSU / APatch): firewall and watchdog on the gateway |
| An iPhone with **Bark** (incoming SMS) | **Tailscale**: reach the gateway from anywhere — or use another VPN, or only your home Wi-Fi |
| **Scriptable** to send, **Surge** to monitor | A computer: deploy updates with one command, run tests |

Not using Tailscale or root? [docs/setups.md](docs/setups.md) explains each combination, including
home-Wi-Fi-only use.

## What runs where

| Device | Software | Files in this repo | What it does | Setup guide |
|---|---|---|---|---|
| **Android gateway** | SmsForwarder; optional: root, Tailscale | `android/service.d/` (root only) | Holds the SIMs, exposes the SMS API, forwards incoming SMS; with root also firewall and watchdog | [docs/android.md](docs/android.md) |
| **iPhone** | Surge, Scriptable, Bark | `iphone/surge/`, `iphone/scriptable/` | Monitoring, alerts, widget, sending SMS, receiving pushes | [docs/iphone.md](docs/iphone.md) |
| **Computer** (optional) | git, Node, adb | `tools/`, `computer/` | Deploy updates to both phones, run tests | [CONTRIBUTING.md](CONTRIBUTING.md) |

**Set up in this order:** Android gateway → iPhone → check that it works (each guide ends with a checklist).

## Magisk management for OnePlus 15T

[SMS Gateway XIO](android/magisk/README.md) brings the firewall, SmsForwarder service and notification listener into WebUI X. Check rules, review logs or pause app recovery from the module card. Tailscale XIO updates independently.

**For PLZ110 devices with the recognized pair of legacy guards only.** For a new setup, use the [Android guide](docs/android.md). The module uses kernel TUN (`tailscale0`) and restricts gateway access to loopback and one designated iPhone.

```bash
python3 android/magisk/build.py
```

Install the ZIP without the `-source` suffix from `android/magisk/dist/` in Magisk and reboot. Alternatively, unpack the outer `sms-gateway-xio` artifact from [CI](https://github.com/xioFelix/sms-gateway/actions/workflows/ci.yml). Keep the old entries until the module takes over.

<p>
  <img src="docs/images/magisk-overview.png" alt="SMS Gateway XIO overview with mock data" width="265">
  <img src="docs/images/magisk-settings.png" alt="SMS Gateway XIO management and updates in dark mode with mock data" width="290">
</p>

## Screenshots

All screenshots use mock data. The module images come from `android/magisk/tests/ui.cjs` and the widget and dashboard images from `tools/screenshots.py`.

| Widget states: online, offline, iPhone off the tailnet, wrong key | Dashboard (tap the widget) |
|---|---|
| <picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/widget-states-dark.png"><img src="docs/images/widget-states-light.png" alt="Widget states" width="420"></picture> | <img src="docs/images/dashboard.png" alt="Dashboard in light and dark mode" width="380"> |

| Data changes animate with springs | Drag on the battery chart | Drag on the hourly bars: failures and their reason |
|---|---|---|
| <img src="docs/images/dashboard-animation.gif" alt="Spring animation when data changes" width="260"> | <img src="docs/images/dashboard-scrub.gif" alt="Dragging across the battery chart; charging and discharging fills" width="260"> | <img src="docs/images/dashboard-bars.gif" alt="Dragging across the success-rate and latency bars" width="260"> |

## Repository layout

```
android/magisk/      SMS Gateway XIO module, WebUI, builder and tests (migration only)
android/service.d/   smsf-fw.sh (firewall), smsf-watchdog.sh (watchdog)   → /data/adb/service.d/ on the gateway
iphone/surge/        smsf_gateway.js + smsf-gateway.conf (lines to add to your Surge profile)
iphone/scriptable/   SmsF-网关小组件 (widget), SmsF发短信 (send), SmsF-初始化密钥 (addresses + keys)
computer/            sf_send.py — send a test SMS from a terminal
tools/               deploy.sh, lint.sh, test.sh, check-secrets.sh, screenshots.py, architecture-diagram.py
tests/               unit, shell and headless-browser tests
docs/                architecture, per-device guides, images
```

Scriptable file names stay Chinese: Scriptable uses the file name as the script name, and the widget opens `SmsF发短信` by name.

## Updating

```bash
git pull
tools/deploy.sh status     # what is out of date on each device
tools/deploy.sh ios        # Mac: copy into the Surge / Scriptable iCloud folders
tools/deploy.sh android    # standalone scripts only. For SMS Gateway XIO use the ZIP above
```

Read [CHANGELOG.md](CHANGELOG.md) first: entries marked **Action required** need a manual step.

## Security in one paragraph

Whoever can reach the gateway's API can send SMS from your numbers and read your verification codes.
So every request is SM4-encrypted, the firewall lets only Tailscale (or what you allow) reach the API, and
**no key or personal address is stored in this repo**: keep keys in your Surge profile or the iOS Keychain. The module keeps its peer addresses on Android. A pre-commit hook and CI block
anything that looks like a key, token or phone number. Full details: [SECURITY.md](SECURITY.md).

## Development

```bash
git config core.hooksPath tools/hooks && git config core.quotepath false   # once per clone
tools/lint.sh                      # syntax, ShellCheck, line endings, docs, secrets
tools/test.sh                      # crypto, gateway monitor, firewall, watchdog
tools/test.sh --ui                 # widget and dashboard layout in headless Chromium
python3 tools/screenshots.py       # regenerate docs/images (after: node tests/ui/build-pages.js)
```

Conventions and release process: [CONTRIBUTING.md](CONTRIBUTING.md).

## Related projects

- [**Magisk-Tailscale-XIO**](https://github.com/xioFelix/Magisk-Tailscale-XIO) — Tailscale as a Magisk /
  KernelSU / APatch module. The standalone setup uses userspace mode, so it does not take the phone's VPN slot and works next to
  sing-box; follows official releases, has a WebUI and restarts itself after a crash. This is the module the
  gateway uses in the recommended setup.

## License

[xioFelix](https://github.com/xioFelix) licenses this project under the
[PolyForm Noncommercial License 1.0.0](LICENSE).

You may use, modify, and distribute the software for noncommercial purposes under the license.
Commercial use requires separate permission. When distributing any part of the software, including
modified versions, give recipients the license text or its official URL and the full attribution
in [NOTICE](NOTICE), including the original author's name, copyright notice, and project URL.

Surge, Scriptable, SmsForwarder, Tailscale, Bark, and Magisk remain under their own licenses.
