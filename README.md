# sms-gateway

**English** | [简体中文](README.zh-CN.md)

Use a spare rooted Android phone as an SMS gateway, and watch and control it from your iPhone.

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

All traffic between the devices goes through **Tailscale** and is also **SM4-encrypted**.
The gateway's port is closed to everything except Tailscale. Details: [docs/architecture.md](docs/architecture.md).

## What runs where

| Device | Software | Files in this repo | What it does | Setup guide |
|---|---|---|---|---|
| **Android gateway** | Magisk, Tailscale module, SmsForwarder | `android/service.d/` | Holds the SIMs, exposes the SMS API, forwards incoming SMS, firewall, watchdog | [docs/android.md](docs/android.md) |
| **iPhone** | Surge, Scriptable, Bark | `iphone/surge/`, `iphone/scriptable/` | Monitoring, alerts, widget, sending SMS, receiving pushes | [docs/iphone.md](docs/iphone.md) |
| **Computer** (optional) | git, Node, adb | `tools/`, `computer/` | Deploy updates to both phones, run tests | [CONTRIBUTING.md](CONTRIBUTING.md) |

**Set up in this order:** Android gateway → iPhone → check that it works (each guide ends with a checklist).

## Screenshots

All images are generated from mock data by `tools/screenshots.py`, so they contain no real numbers, keys or addresses.

| Widget states: online, offline, iPhone off the tailnet, wrong key | Dashboard (tap the widget) |
|---|---|
| <picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/widget-states-dark.png"><img src="docs/images/widget-states-light.png" alt="Widget states" width="420"></picture> | <img src="docs/images/dashboard.png" alt="Dashboard in light and dark mode" width="380"> |

| Data changes animate with springs | Drag on the chart to read any point |
|---|---|
| <img src="docs/images/dashboard-animation.gif" alt="Spring animation when data changes" width="300"> | <img src="docs/images/dashboard-scrub.gif" alt="Dragging across the battery chart" width="300"> |

## Repository layout

```
android/service.d/   smsf-fw.sh (firewall), smsf-watchdog.sh (watchdog)   → /data/adb/service.d/ on the gateway
iphone/surge/        smsf_gateway.js + smsf-gateway.conf (lines to add to your Surge profile)
iphone/scriptable/   SmsF-网关小组件 (widget), SmsF发短信 (send), SmsF-初始化密钥 (store keys)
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
tools/deploy.sh android    # gateway on USB: install scripts as root, restart the watchdog
```

Read [CHANGELOG.md](CHANGELOG.md) first: entries marked **Action required** need a manual step.

## Security in one paragraph

Whoever can reach the gateway's API can send SMS from your numbers and read your verification codes.
So the API is only reachable through Tailscale, every request is SM4-encrypted, and **no key is stored
in this repo**: keys live in your Surge profile and the iOS Keychain. A pre-commit hook and CI block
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

## License

Private, personal project. All rights reserved. Surge, Scriptable, SmsForwarder, Tailscale, Bark and
Magisk are third-party software under their own licenses.
