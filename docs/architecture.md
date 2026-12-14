# Architecture

**English** | [简体中文](architecture.zh-CN.md) · [Back to README](../README.md)

<img src="images/architecture.svg" alt="Architecture diagram" width="100%">

## Devices

| Device | Role | Talks to |
|---|---|---|
| Android gateway | Holds the SIMs; SmsForwarder API on `:5000` (SM4); reachable via Tailscale `100.x.y.z` (or another VPN / LAN, see [setups.md](setups.md)) | Bark (outgoing pushes) |
| iPhone | Monitors, alerts, widget, sends SMS | Gateway over Tailscale |
| Probe host | Any other always-on tailnet machine | Only contacted when a check fails |
| Bark server | Relays SMS pushes to the iPhone | — |

## A check, step by step

```mermaid
sequenceDiagram
  autonumber
  participant Cron as Surge cron (10 min)
  participant GW as smsf_gateway.js
  participant SF as SmsForwarder :5000
  participant P as Probe host
  participant W as Scriptable widget
  Cron->>GW: action=check
  GW->>SF: POST /battery/query (SM4)
  alt no answer
    GW->>GW: wait 4 s, try once more
    GW->>P: reachable?
    Note over GW,P: probe OK → gateway down · probe fails → iPhone offline
  end
  GW->>SF: POST /config/query (every 6 h: device name, SIM labels, version)
  GW->>GW: save state, 26 h history, failures
  GW-->>Cron: notify only when the state changes
  W->>GW: GET http://smsf-bridge.example.com/status (answered inside Surge)
  GW-->>W: compact JSON, no keys, no phone numbers
```

## How availability is counted

Checks are grouped into **10-minute slots** (`CONFIG.slotMin`). Each slot counts once, with the result of its
last gateway-side check; slots where only the iPhone was offline do not count. Extra checks — the panel, the
widget, repeated taps on 立即检查 — therefore cannot change the percentage. A forced check less than
30 seconds after the previous one (`CONFIG.forceMinGapSec`) is not sent to the gateway at all; the bridge
answers with `"throttled": true`.

## Failure types

| Type | Meaning | Alert |
|---|---|---|
| `gateway` | Gateway silent, probe host fine | once, after 15 min of failures; again on recovery |
| `iphone` | Probe host also unreachable → the iPhone is offline | none |
| `config` | Wrong or missing key / security mode | once |
| `api` | Gateway answered with an error | once |

Other alerts: battery ≤ 20 % and not charging (re-armed above 25 %); battery ≥ 45 °C (re-armed below 42 °C).
A 40-second lock stops the widget and the cron job from checking at the same time.

## Gateway self-repair

`smsf-watchdog.sh` runs every 60 s on the gateway:

| Check | Repair (after 2 failures in a row, at most once per 10 min) |
|---|---|
| `tailscale status` works (skipped when no Tailscale module is installed) | `tsctl restart` (Tailscale XIO) or `tailscaled.service restart` (magisk-tailscaled); skipped if the module is disabled |
| SmsForwarder answers HTTP on 127.0.0.1:5000 (an open port is not enough: a frozen app keeps it open) | force-stop and restart SmsForwarder's services |

`smsf-fw.sh` sends port-5000 traffic (IPv4 and IPv6) to its own chain `SMSF_FW`: allowed interfaces and source
addresses return, everything else is dropped. The default allows only `lo`; Tailscale in userspace mode delivers
tailnet traffic through `lo`, so only the tailnet gets through. `/data/adb/smsf-fw.conf` on the phone can add
`ALLOW_IFACES` and `ALLOW_SRC` for other setups.

## Status bridge API

`GET http://smsf-bridge.example.com/status` — intercepted and answered by Surge on the iPhone, so the host does not
need to exist. If you change it in the Surge profile, set the same URL as **状态桥地址** in SmsF-初始化密钥.
`?force=1` checks first.

```jsonc
{
  "gateway": {
    "ok": true, "ts": 1765700000000, "lastOk": 1765700000000,
    "level": 85, "onPower": true, "status": "充电中", "plugged": "AC", "temp": 31.0, "ms": 286,
    "kind": null, "reason": null, "retried": false,
    "device": { "name": "OnePlus 15T", "sim1": "主卡", "sim2": "", "sims": [{ "slot": 1, "carrier": "中国移动" }], "version": "3.5.0" }
  },
  "battery":  [[1765700000000, 85, 1]],                                      // [time, level, onPower], 24 h
  "hours":    [{ "t": 0, "n": 6, "ok": 6, "fail": 0, "iphone": 0, "retry": 0, "ms": 280,     // 24 hourly buckets;
                "checks": 9, "why": null }],                     // n/ok/fail/iphone/retry count 10-min slots,
                                                                 // checks = raw checks, why = last failure reason
  "failures": [{ "ts": 0, "kind": "gateway", "reason": "请求超时…" }],      // newest first, at most 12
  "generatedAt": 1765700000000,
  "throttled": true                                                          // only when a forced check was skipped
}
```

Adding a field is a minor change; renaming or removing one is a major change (the widget states the minimum
`smsf_gateway.js` version it needs).

## Where data is stored

| Store | Key | Content |
|---|---|---|
| Surge `$persistentStore` | `smsf_gw_status` | state, history, failures |
| | `smsf_gw_status_checking` | check lock |
| | `smsf_secret_sm4Key`, `smsf_secret_signKey` | key remembered from the heartbeat argument |
| | `smsf_setting_server`, `smsf_setting_probe` | gateway and probe addresses remembered from the heartbeat argument |
| iOS Keychain | `smsf_server`, `smsf_bridge` | gateway address for SmsF发短信, bridge URL for the widget |
| | `smsf_sm4_key`, `smsf_sign_key` | keys for SmsF发短信 |
| | `smsf_last` | last SIM / number used |
| Scriptable documents | `smsf_widget_cache.json` | last bridge payload (offline fallback) |
| Gateway | `/data/adb/smsf-watchdog/` | watchdog log and pid |
