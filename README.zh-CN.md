# sms-gateway

[English](README.md) | **简体中文**

把一台闲置的安卓手机变成短信网关，在 iPhone 上查看状态、收发短信。

- **收短信：** 网关上的卡收到的每一条短信，都会推送到 iPhone。
- **发短信：** 在 iPhone 上选一张网关上的卡发短信。
- **监控：** 小组件显示电量、可用率和失败记录；网关掉线时只提醒一次。
- **自动修复：** Tailscale 或 SmsForwarder 卡住时，网关会自己重启它们。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/widgets-dark.png">
  <img src="docs/images/widgets-light.png" alt="设备状态小组件：小、中、大号和锁屏" width="640">
</picture>

## 整体结构

<img src="docs/images/architecture.zh-CN.svg" alt="架构：iPhone（Surge、Scriptable）经 Tailscale 访问安卓网关（SmsForwarder）；收到的短信经 Bark 推送到 iPhone" width="100%">

1. iPhone 上的 **Surge** 每 10 分钟向网关查一次状态，出问题时提醒你。
2. **Scriptable** 通过网关发短信。
3. **小组件**从同一台 iPhone 上的 Surge 读取状态，所以不需要密钥。
4. **SmsForwarder** 把收到的每条短信经 **Bark** 推送到 iPhone。

在推荐用法里，设备之间的所有通信都走 **Tailscale**，并且再加一层 **SM4 加密**，网关的端口只对 Tailscale 开放。
详细说明：[docs/architecture.zh-CN.md](docs/architecture.zh-CN.md)。

## 需要什么

| 必需 | 可选 |
|---|---|
| 一台插着 SIM 卡的安卓手机 + **SmsForwarder** | **Root**（Magisk / KernelSU / APatch）：网关上的防火墙和看门狗 |
| 一台装了 **Bark** 的 iPhone（收短信） | **Tailscale**：在任何地方都能访问网关；也可以用其他 VPN，或者只在家里 Wi-Fi 用 |
| 发短信用 **Scriptable**，监控用 **Surge** | 一台电脑：一条命令部署更新、跑测试 |

不用 Tailscale 或不 root？[docs/setups.zh-CN.md](docs/setups.zh-CN.md) 说明了每种组合，包括只在家里 Wi-Fi 用的方法。

## 各设备上运行什么

| 设备 | 软件 | 仓库里的文件 | 作用 | 配置指南 |
|---|---|---|---|---|
| **安卓网关** | SmsForwarder；可选：root、Tailscale | `android/service.d/`（仅 root） | 插着 SIM 卡，提供短信接口，转发收到的短信；root 后还有防火墙和看门狗 | [docs/android.zh-CN.md](docs/android.zh-CN.md) |
| **iPhone** | Surge、Scriptable、Bark | `iphone/surge/`、`iphone/scriptable/` | 监控、提醒、小组件、发短信、收推送 | [docs/iphone.zh-CN.md](docs/iphone.zh-CN.md) |
| **电脑**（可选） | git、Node、adb | `tools/`、`computer/` | 把更新部署到两台手机，跑测试 | [CONTRIBUTING.zh-CN.md](CONTRIBUTING.zh-CN.md) |

**配置顺序：** 先安卓网关，再 iPhone，最后检查能不能用（每份指南最后都有检查清单）。

## 一加 15T 的 Magisk 管理模块

[短信网关 XIO](android/magisk/README.zh-CN.md) 将防火墙、SmsForwarder 服务和通知监听放到同一个 WebUI X 页面中，可查看日志、检查并修复规则、切换自动恢复。Tailscale XIO 仍独立更新。

**仅供已有双守护脚本的 PLZ110 迁移。** 安装器会核对旧版文件。首次搭建请按[安卓指南](docs/android.zh-CN.md)操作。模块使用内核 TUN 接口 `tailscale0`，只允许本机及指定 iPhone 访问网关。

```bash
python3 android/magisk/build.py
```

从 `android/magisk/dist/` 选择不带 `-source` 的安装 ZIP，在 Magisk 中覆盖安装并重启。也可下载 [CI 产物](https://github.com/xioFelix/sms-gateway/actions/workflows/ci.yml)中的 `sms-gateway-xio`，先解开外层压缩包。保留旧入口，模块会在接管后归档。

<p>
  <img src="docs/images/magisk-overview.png" alt="短信网关 XIO 概览，模拟数据" width="265">
  <img src="docs/images/magisk-settings.png" alt="短信网关 XIO 深色模式下的管理和更新页，模拟数据" width="290">
</p>

## 截图

截图均使用模拟数据。模块截图由 `android/magisk/tests/ui.cjs` 生成，小组件和详情页由 `tools/screenshots.py` 生成。

| 小组件状态：在线、离线、iPhone 没连上 tailnet、密钥错误 | 详情页（点开小组件） |
|---|---|
| <picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/widget-states-dark.png"><img src="docs/images/widget-states-light.png" alt="小组件状态" width="420"></picture> | <img src="docs/images/dashboard.png" alt="详情页浅色和深色" width="380"> |

| 数据变化时的弹簧动画 | 在电量图上拖动 | 在每小时柱状图上拖动：失败次数和原因 |
|---|---|---|
| <img src="docs/images/dashboard-animation.gif" alt="数据变化时的弹簧动画" width="260"> | <img src="docs/images/dashboard-scrub.gif" alt="在电量图上拖动；充电和放电的填充颜色不同" width="260"> | <img src="docs/images/dashboard-bars.gif" alt="在成功率和延迟柱状图上拖动" width="260"> |

## 目录结构

```
android/magisk/      短信网关 XIO 模块、WebUI、构建工具和测试（仅迁移）
android/service.d/   smsf-fw.sh（防火墙）、smsf-watchdog.sh（看门狗）     → 装到网关的 /data/adb/service.d/
iphone/surge/        smsf_gateway.js + smsf-gateway.conf（要加进 Surge 配置的几行）
iphone/scriptable/   SmsF-网关小组件（小组件）、SmsF发短信（发短信）、SmsF-初始化密钥（保存地址和密钥）
computer/            sf_send.py —— 在终端里发一条测试短信
tools/               deploy.sh、lint.sh、test.sh、check-secrets.sh、screenshots.py、architecture-diagram.py
tests/               单元测试、shell 测试、无头浏览器测试
docs/                架构、各设备指南、图片
```

Scriptable 的文件名保持中文：Scriptable 把文件名当作脚本名，小组件也是按名字打开 `SmsF发短信` 的。

## 更新

```bash
git pull
tools/deploy.sh status     # 看每台设备上哪些文件过时了
tools/deploy.sh ios        # Mac：复制到 Surge / Scriptable 的 iCloud 文件夹
tools/deploy.sh android    # 仅通用脚本方案。使用 XIO 短信网关模块时，改用上面的 ZIP
```

更新前先看 [CHANGELOG.zh-CN.md](CHANGELOG.zh-CN.md)：标了 **需要手动操作** 的条目要手动做一步。

## 安全（一段话）

能访问网关接口的人，就能用你的号码发短信、看到你的验证码。所以每个请求都经 SM4 加密，防火墙只让 Tailscale（或你放行的来源）访问接口，
而且**仓库里不存任何密钥和个人地址**：密钥放在 Surge 配置或 iOS 钥匙串里。模块的地址白名单只保存在安卓本机。提交前钩子和 CI 会拦截任何像密钥、token
或手机号的内容。详见 [SECURITY.zh-CN.md](SECURITY.zh-CN.md)。

## 开发

```bash
git config core.hooksPath tools/hooks && git config core.quotepath false   # 每次 clone 后执行一次
tools/lint.sh                      # 语法、ShellCheck、换行符、文档、密钥
tools/test.sh                      # 加密、网关监控、防火墙、看门狗
tools/test.sh --ui                 # 用无头 Chromium 检查小组件和详情页排版
python3 tools/screenshots.py       # 重新生成 docs/images（先运行 node tests/ui/build-pages.js）
```

规范和发布流程：[CONTRIBUTING.zh-CN.md](CONTRIBUTING.zh-CN.md)。

## 相关项目

- [**Magisk-Tailscale-XIO**](https://github.com/xioFelix/Magisk-Tailscale-XIO)：把 Tailscale 做成 Magisk /
  KernelSU / APatch 模块。在通用脚本方案中使用 userspace 模式，不占手机的 VPN 位置，能和 sing-box 同时用；自动跟随官方版本，
  有 WebUI，崩溃后自动重启。推荐用法里网关用的就是这个模块。

## 许可

本项目采用 [PolyForm Noncommercial License 1.0.0](LICENSE)。原作者为 [xioFelix](https://github.com/xioFelix)。

允许按许可条款进行非商业使用、修改和分发。商业用途须另行取得授权。
分发全部或部分代码（包括修改版）时，须向接收者提供许可证全文或其官方链接，并保留
[NOTICE](NOTICE) 中的原作者署名、版权声明和项目链接。

Surge、Scriptable、SmsForwarder、Tailscale、Bark 和 Magisk 均遵循各自的许可协议。
