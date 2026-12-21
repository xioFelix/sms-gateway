# SMS Gateway XIO · v1.0.1

**English** | [简体中文](README.zh-CN.md)

This Magisk module manages the SMS firewall, foreground service and notification listener on a OnePlus 15T. The WebUI is in Chinese. Tailscale XIO and its routing guard remain independent.

**Migration only.** The installer checks the exact legacy firewall and health guards on the device. A fresh phone or a phone running only the generic service.d scripts will fail the import safely. Leave the original files in place until the first successful boot.

## Compatibility

- PLZ110, Magisk 28 or later, WebUI X for the graphical controls. Use an unlocked Android session for installation.
- Existing smsf-net and smsf-health guards recognized by the checksums in [scripts/ctl](module/scripts/ctl).
- SmsForwarder package `cn.ppps.forwarder`, Android user 0, UID 10041, TCP 5000, notification listener permission already granted.
- Tailscale kernel TUN interface `tailscale0`. The installer imports the gateway and iPhone peer IPv4 addresses locally. Recheck them if a node is registered again. Reinstalling the app can also change its UID.

## Install or update

1. Run `python3 build.py` in this directory with Python 3.9 or newer. Alternatively, download the **sms-gateway-xio** artifact from a successful [CI run](https://github.com/xioFelix/sms-gateway/actions/workflows/ci.yml) and unpack the outer ZIP.
2. Check the installer against SHA256SUMS.txt. In Magisk, select **Modules → Install from storage** and choose **SMS-Gateway-XIO-v1.0.1.zip**. Keep the installer zipped. The file ending in `-source.zip` is for development.
3. Reboot during a maintenance window, unlock once, and allow a minute or two. Tap **Action** on the module card to open WebUI X. Check the local HTTP endpoint, both workers, firewall and tunnel. Confirm the next heartbeat separately on the iPhone. Incoming packet counts reset when rules are rebuilt and do not verify SMS delivery.
4. For updates, install a newer ZIP with the same module ID over the existing one and reboot. Settings and logs are stored separately. There is no online updater. Avoid deploying the standalone scripts alongside the module.

## Controls and recovery

| WebUI | Function |
| --- | --- |
| 概览 | Show local service checks, interface address match, access rules and packet count |
| 日志 | Filter recent network, service and management events, including selected pre-migration entries |
| 管理 → 检查并修复 | Reapply missing rules and start missing workers without sending SMS or restarting Tailscale |
| 管理 → 仅监测服务 | Pause app recovery while retaining automatic firewall checks |
| 管理 → 版本和更新 | Show the running version, pending update and legacy backup status |

The module checks IPv4 and IPv6 rules about once a minute while awake. Only loopback and the designated iPhone over the tunnel can access the gateway. Two consecutive failed app checks trigger a recovery attempt with backoff. The module does not grant permissions or force-launch a disabled app. Local HTTP checks do not test the complete iPhone path.

First boot verifies the workers and access rules before retiring the two original boot entries. Idle legacy directories move into the private backup. Entries still in use may remain until a later boot. **Remove the module from Magisk and reboot to return to the old scripts.** The uninstaller attempts to restore the saved entries and stops on conflicts. Verify both original guards afterwards. Turning the module off skips boot protection and does not run the uninstaller.

The module lives in `/data/adb/modules/sms_gateway_xio`. Its private state is in `/data/adb/sms_gateway_xio`, including access.conf, net, health, admin.log and legacy. Backups may include private app settings. Never upload this directory.

For diagnostics in a root shell on the phone, run these commands.

```sh
CTL=/data/adb/modules/sms_gateway_xio/scripts/ctl
sh "$CTL" status
sh "$CTL" logs
sh "$CTL" repair
```

## Development

Increment version and versionCode in module/module.prop, then run `python3 build.py`. The installer, source bundle and SHA-256 checksums appear in dist/. Only files explicitly listed in the builder are included. The original helper in module/scripts/repair.dex corresponds to java/ListenerRepair.java. If changing it, rebuild with javac and Android D8 and verify the new checksum before updating the builder. Keep the installer checks for the old version intact.

- `node tests/ui.cjs` uses Playwright and Chromium with a simulated WebUI bridge. It covers narrow layouts, dark mode, filters, errors, mode switching and missing host support.
- From the extracted source root on Android, run `unshare -n sh tests/net.sh` as root in an isolated network namespace. The test uses synthetic peers to check rule order, access control, IPv4/IPv6 recovery and tunnel reconnection.
- The initial migration was exercised with isolated copies, faster polling and simulated legacy restarts. Full installation, reboot and WebUI X authorization still need on-device verification.

See the [Magisk developer guide](https://topjohnwu.github.io/Magisk/guides.html) for the module lifecycle.
