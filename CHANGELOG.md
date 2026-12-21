# Changelog

**English** | [简体中文](CHANGELOG.zh-CN.md)

Format: [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Releases are date tags (`vYYYY.MM.DD[.N]`).
**Action required** = do something by hand on a device after deploying.

## [Unreleased]

### Added
- SMS Gateway XIO v1.0.1 combines firewall and service supervision with WebUI X, reproducible builds and CI packages. See the [migration guide](android/magisk/README.md).
- **Action required for migration only.** Install the ZIP in Magisk and reboot on a OnePlus 15T with matching legacy guards. Standalone users can keep their current setup.

### Changed
- Check for the module and legacy guards before `android` or `all` can overwrite boot scripts.

### Fixed
- SMS Gateway XIO v1.0.2 loads `sms-gateway-xio.css` and `sms-gateway-xio.js` to prevent WebUI X from reusing another module's styles or scripts. This addresses oversized icons, displaced navigation and blank content.

## [2026.12.15] - 2026-12-15

### Changed
- **Monitor v2.5 — Action required:** the gateway and probe addresses are no longer in `smsf_gateway.js`.
  Add them to the `短信网关-心跳` line in your Surge profile:
  `argument=action=check&server=http://<gateway>:5000&sm4Key=<key>&probe=<probe URL>`.
  Without `&probe=` the script falls back to Apple's connectivity check.
- **SmsF发短信 / SmsF-初始化密钥 — Action required:** the gateway address moved to the iOS Keychain. Run
  SmsF-初始化密钥 and set **网关地址**.
- **Widget — Action required if you use your own bridge host:** the default bridge is now
  `http://smsf-bridge.example.com/status` (Surge intercepts it, the host does not need to exist). Either use the
  new `短信网关-状态桥` line from `iphone/surge/smsf-gateway.conf`, or set **状态桥地址** in SmsF-初始化密钥 to your host.

### Security
- No personal address or domain in the code or the git history any more (history rewritten).
- The secret scan blocks Tailscale addresses (`100.64/10`) and anything listed in the local, never-committed
  `.git/secret-patterns`.

## [2026.12.14.4] - 2026-12-14

### Fixed
- **Monitor v2.4:** tapping 立即检查 repeatedly raised the availability, because every check counted.
  Availability now counts 10-minute slots (last result per slot), so extra checks cannot change it. Forced
  checks less than 30 s apart are not sent to the gateway. The panel and notifications use the same rule.
- **Widget v3.2:** while a check runs, further taps on 立即检查 are ignored; a failed refresh no longer leaves
  the button spinning.

### Added
- **Widget v3.2, dashboard:** drag across the success-rate bars to see each hour's successes / failures, number
  of checks and the reason of the last failure; drag across the latency bars to see each hour's median.
- The battery fill follows the charging state (blue on battery, teal while charging) in calmer colours, on the
  dashboard and in the widget.
- Bridge: `hours[].checks`, `hours[].why`, `throttled` (additive; older widgets ignore them).
- Tests for slot-based availability, the throttle, per-hour reasons, bar tooltips and the per-state fill.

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

[Unreleased]: ../../compare/v2026.12.15...HEAD
[2026.12.15]: ../../compare/v2026.12.14.4...v2026.12.15
[2026.12.14.4]: ../../compare/v2026.12.14.3...v2026.12.14.4
[2026.12.14.3]: ../../compare/v2026.12.14.2...v2026.12.14.3
[2026.12.14.2]: ../../compare/v2026.12.14.1...v2026.12.14.2
[2026.12.14.1]: ../../compare/v2026.12.14...v2026.12.14.1
[2026.12.14]: ../../releases/tag/v2026.12.14
