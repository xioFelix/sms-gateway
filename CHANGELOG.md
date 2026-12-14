# Changelog

**English** | [简体中文](CHANGELOG.zh-CN.md)

Format: [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Releases are date tags (`vYYYY.MM.DD[.N]`).
**Action required** = do something by hand on a device after deploying.

## [Unreleased]

## [2026.12.14.3] - 2026-12-14

### Added
- **Root and Tailscale are optional.** New guide [docs/setups.md](docs/setups.md): what each feature needs, and
  four setups — root + Tailscale, root + another VPN, root on home Wi-Fi only, no root.
- **Firewall v2:** rules live in their own `SMSF_FW` chain. `/data/adb/smsf-fw.conf` on the phone can allow
  another VPN interface (`ALLOW_IFACES`) or fixed addresses (`ALLOW_SRC`). `smsf-fw.sh now` applies at once,
  `smsf-fw.sh remove` undoes everything. The v1 rule is removed automatically on the first run.
- Related project: [Magisk-Tailscale-XIO](https://github.com/xioFelix/Magisk-Tailscale-XIO), now the
  recommended Tailscale module.

### Fixed
- **Watchdog:** with the Tailscale XIO module it could not restart Tailscale (it only knew
  `tailscaled.service`). It now uses `tsctl restart` when available, and skips the Tailscale check entirely
  when no Tailscale module is installed.

## [2026.12.14.2] - 2026-12-14

### Changed
- **Project split:** the SMS gateway now lives in its own repository, `sms-gateway`, organised by device
  (`iphone/`, `android/`, `computer/`). The AUD rate watcher moved to `aud-rate-watch`. History is kept.
  **Action required:** if you used the old `device-scripts` repo, clone this one instead and archive the old one.
  File names on the devices did not change.
- Deploy targets are listed in `tools/deploy.conf`; `deploy.sh`, `lint.sh` and `test.sh` are generic.

### Added
- Architecture diagram (SVG, English and Chinese, light and dark), per-device setup guides
  (`docs/iphone.md`, `docs/android.md`), screenshots and GIFs generated from mock data (`tools/screenshots.py`).
- Tests for the gateway firewall (idempotent rules) and watchdog (repair after 2 failures, cooldown,
  disabled module left alone, `status` / `stop`). The watchdog accepts `SMSF_WD_*` overrides for tests only.

## [2026.12.14.1] - 2026-12-14

### Fixed
- **Widget v3.1:** dragging across the battery chart near the right edge pushed the tooltip out of the card,
  widened the page and made iOS zoom out. The tooltip is now kept inside the chart.
- Secret scan skipped files with Chinese names; the phone-number pattern matched millisecond timestamps.

### Added
- Unit and headless-browser UI tests, lint, CI, bilingual docs.

## [2026.12.14] - 2026-12-14

### Changed
- **Gateway monitor v2.3 — Action required:** the SM4 key moved out of `smsf_gateway.js`. Add
  `&sm4Key=<32 hex>` to the `短信网关-心跳` line in your Surge profile.
- **Widget v3:** title shows the device name from SmsForwarder; dashboard changes animate with springs.

[Unreleased]: ../../compare/v2026.12.14.3...HEAD
[2026.12.14.3]: ../../compare/v2026.12.14.2...v2026.12.14.3
[2026.12.14.2]: ../../compare/v2026.12.14.1...v2026.12.14.2
[2026.12.14.1]: ../../compare/v2026.12.14...v2026.12.14.1
[2026.12.14]: ../../releases/tag/v2026.12.14
