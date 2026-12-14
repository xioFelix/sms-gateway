# 更新记录

[English](CHANGELOG.md) | **简体中文**

格式参考 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)。发布用日期标签（`vYYYY.MM.DD[.N]`）。
**需要手动操作** = 部署后要在设备上手动做一步。

## [未发布]

## [2026.12.14.3] - 2026-12-14

### 新增
- **Root 和 Tailscale 都是可选的。** 新指南 [docs/setups.zh-CN.md](docs/setups.zh-CN.md)：每个功能需要什么，以及四种用法：
  root + Tailscale、root + 其他 VPN、root 且只在家里 Wi-Fi 用、不 root。
- **防火墙 v2：** 规则放在独立的 `SMSF_FW` 链里。手机上的 `/data/adb/smsf-fw.conf` 可以放行其他 VPN 网卡
  （`ALLOW_IFACES`）或固定地址（`ALLOW_SRC`）。`smsf-fw.sh now` 立即生效，`smsf-fw.sh remove` 全部撤销。
  第一次运行时会自动删掉 v1 的规则。
- 相关项目：[Magisk-Tailscale-XIO](https://github.com/xioFelix/Magisk-Tailscale-XIO)，现在是推荐的 Tailscale 模块。

### 修复
- **看门狗：** 配合 Tailscale XIO 模块时没法重启 Tailscale（它只认识 `tailscaled.service`）。现在有 `tsctl` 就用
  `tsctl restart`；没装任何 Tailscale 模块时整个跳过 Tailscale 检查。

## [2026.12.14.2] - 2026-12-14

### 变更
- **拆分项目：** 短信网关现在是独立的仓库 `sms-gateway`，按设备组织（`iphone/`、`android/`、`computer/`）。
  澳元汇率移到了 `aud-rate-watch`。历史记录都保留了。
  **需要手动操作：** 如果你在用旧的 `device-scripts` 仓库，改为 clone 这个仓库，并把旧仓库归档。
  设备上的文件名没有变化。
- 部署目标写在 `tools/deploy.conf` 里；`deploy.sh`、`lint.sh`、`test.sh` 改为通用版本。

### 新增
- 架构图（SVG，中英两版，支持浅色和深色）、分设备的配置指南（`docs/iphone.md`、`docs/android.md`）、
  用模拟数据生成的截图和 GIF（`tools/screenshots.py`）。
- 网关防火墙测试（规则可重复执行）和看门狗测试（连续失败 2 次才修复、冷却时间、不动被禁用的模块、
  `status` / `stop`）。看门狗新增仅供测试使用的 `SMSF_WD_*` 环境变量。

## [2026.12.14.1] - 2026-12-14

### 修复
- **小组件 v3.1：** 在电量图上拖到右侧时，提示框会超出卡片、把页面撑宽，iOS 随之缩小页面。现在提示框始终留在图表内。
- 密钥扫描会跳过中文文件名；手机号规则会误伤毫秒时间戳。

### 新增
- 单元测试和无头浏览器 UI 测试、lint、CI、双语文档。

## [2026.12.14] - 2026-12-14

### 变更
- **网关监控 v2.3 —— 需要手动操作：** SM4 密钥移出了 `smsf_gateway.js`。在 Surge 配置「短信网关-心跳」那一行
  加上 `&sm4Key=<32 位十六进制>`。
- **小组件 v3：** 标题显示 SmsForwarder 里的设备名；详情页数据变化时有弹簧动画。

[未发布]: ../../compare/v2026.12.14.3...HEAD
[2026.12.14.3]: ../../compare/v2026.12.14.2...v2026.12.14.3
[2026.12.14.2]: ../../compare/v2026.12.14.1...v2026.12.14.2
[2026.12.14.1]: ../../compare/v2026.12.14...v2026.12.14.1
[2026.12.14]: ../../releases/tag/v2026.12.14
