# Security

**English** | [简体中文](SECURITY.zh-CN.md)

## The risk

Whoever can call the gateway's SmsForwarder API can **send SMS from your numbers and read verification
codes** — enough to take over accounts. Everything below keeps that API reachable only from your devices.

## Protections

| Layer | How | Where |
|---|---|---|
| Network | Port 5000 accepts only what you allow. Default: loopback, i.e. Tailscale in userspace mode; Wi-Fi / mobile peers are dropped. Other setups allow one VPN interface or one LAN address | `android/service.d/smsf-fw.sh`, `/data/adb/smsf-fw.conf` |
| Tailnet | Only your devices; optionally an ACL that lets only the iPhone reach the gateway on 5000 | Tailscale admin console |
| Application | Every request and response is SM4-CBC encrypted with a shared 128-bit key | SmsForwarder → 服务端 |
| Keys | In the Surge profile / `$persistentStore` and the iOS Keychain — never in git | see below |
| Repo | Pre-commit hook + CI scan; `.gitignore` blocks profiles, certificates, `.env` | `tools/check-secrets.sh` |
| Screenshots | Generated from mock data only | `tools/screenshots.py` |

### Known limits

- **Without root there is no firewall:** every device on the gateway's Wi-Fi can reach port 5000.
  Keep SM4 on and avoid shared networks. See [docs/setups.md](docs/setups.md).
- **Never expose port 5000 to the internet** (port forwarding, SmsForwarder's frpc, a public proxy).

- **No replay protection in SM4 mode:** SmsForwarder does not check timestamps with SM4, so a captured
  request could be sent again. Acceptable only because Tailscale encrypts the link and the firewall blocks
  everything else. Never expose port 5000 another way.
- **The Bark key is a push channel:** anyone with it can push to you and re-register it to another device.
  Treat it as a password and turn on Bark encryption, otherwise SMS contents (including codes) pass the
  Bark server and Apple's push service in plain text.
- The status bridge is answered inside Surge on the iPhone and only returns a summary: no keys, no phone
  numbers, no raw history (checked by unit tests).

## Where the keys are

| Key | Location | Rotate |
|---|---|---|
| SM4 key | SmsForwarder; Surge heartbeat line `&sm4Key=` (remembered as `smsf_secret_sm4Key`); Keychain `smsf_sm4_key` | New key in SmsForwarder first (old one stops working at once), then both iPhone places |
| Sign key (sign mode only) | same: `&signKey=` / `smsf_secret_signKey` / Keychain `smsf_sign_key` | same |
| Bark key | SmsForwarder Bark channel | New key in the Bark app |
| Surge MITM CA, proxy passwords, subscriptions | Surge profile only | In Surge / at the provider |

**Never commit** a full Surge profile, `.p12` / `.pem` files, `.env`, or a screenshot of a settings page.

### Personal addresses

The gateway address, the probe address and the bridge host are **settings, not code**: they come from the
Surge heartbeat argument (`&server=`, `&probe=`) and the iOS Keychain (`smsf_server`, `smsf_bridge`, set by
SmsF-初始化密钥). The scripts only contain placeholders such as `smsf-bridge.example.com`.

To make sure your own values never come back, list them — one per line — in `.git/secret-patterns`.
That file lives inside `.git`, so it is never committed or pushed, and the secret scan blocks any commit that
contains one of its lines. The scan also blocks Tailscale addresses (`100.64/10`).

## Screenshots you add yourself

Use the generated images when you can. If you add a real screenshot, black out (do not blur):
phone numbers and SMS text, verification codes, Tailscale IPs, keys, Bark URLs, your domain, account names,
and the status bar if it shows a carrier you do not want to publish.

## If a key leaks

1. Rotate it now (table above).
2. If it was committed, rotating is still required — rewriting git history does not un-leak a pushed key.
   Optionally purge it with `git filter-repo` and force-push.
3. Check SmsForwarder's sent-message log for messages you did not send.
