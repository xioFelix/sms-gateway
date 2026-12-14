# 贡献指南

[English](CONTRIBUTING.md) | **简体中文**

## 规则

1. **只在这里改文件，不在设备上改。** 改完提交再部署。在手机上直接改的内容会被覆盖。
2. **git 里不放密钥。** 密钥放在 Surge 配置或 iOS 钥匙串里（见 [SECURITY.zh-CN.md](SECURITY.zh-CN.md)）。
3. **只部署已提交的代码**，`tools/deploy.sh` 会拒绝其他情况。
4. **提交前检查：** `tools/lint.sh && tools/test.sh`（改了小组件就加 `--ui`）。
5. **文档成对：** `name.md`（英文）和 `name.zh-CN.md`（中文），在同一个提交里一起改。

## 准备（每次 clone 后一次）

```bash
git config core.hooksPath tools/hooks   # 每次提交前扫描密钥
git config core.quotepath false         # 正常显示中文文件名
printf '%s\n' your-domain.com 100.x.y.z >> .git/secret-patterns   # 你自己的域名和地址；扫描会拦截它们
```

UI 测试和截图另需（可选）：`pip install playwright pillow && python3 -m playwright install chromium`。
装了 ShellCheck 就会用它检查（CI 里一定有）。

## 文件放哪里

| 你要改的是 | 目录 | 部署命令 |
|---|---|---|
| 在 Surge 里运行的东西 | `iphone/surge/` | `deploy.sh ios` |
| Scriptable 脚本 | `iphone/scriptable/` | `deploy.sh ios` |
| 在网关上以 root 运行的东西 | `android/service.d/` | `deploy.sh android` |
| 在电脑上运行的辅助工具 | `computer/` | —— |

新增要安装的文件？在 `tools/deploy.conf` 里加一行。新增 Surge 配置行？加到
`iphone/surge/smsf-gateway.conf`，密钥用 `YOUR_…_KEY` 占位。

## 提交信息

使用 [Conventional Commits](https://www.conventionalcommits.org/zh-hans/)：`type(scope): summary`，英文祈使句，不超过 72 个字符。

- type：`feat` `fix` `refactor` `perf` `docs` `test` `build` `ci` `chore`
- scope：`monitor`（smsf_gateway.js）、`widget`、`sender`、`keys`、`firewall`、`watchdog`、`deploy`、`tests`、`docs`
- 部署后设备上需要手动操作的，加 `!` 和 `BREAKING CHANGE:` 说明。

```
fix(widget): keep chart tooltip inside the card
feat(monitor)!: read the SM4 key from the Surge argument

BREAKING CHANGE: add &sm4Key=... to the heartbeat line in the Surge profile.
```

## 版本号

- **脚本**在文件开头写自己的版本（`smsf_gateway.js v2.5`、`SmsF-网关小组件.js v3.2`）。
  能看到的改动升次版本号；状态桥数据格式变了升主版本号。
- **发布**用日期标签：`vYYYY.MM.DD`，同一天再发布就加 `.1`、`.2`……
- `deployed/ios` 和 `deployed/android` 由 `deploy.sh` 移动，不要手动改。

## 更新记录

边改边在两份更新记录的 **[未发布]** 下加条目：新增 / 变更 / 修复 / 移除 / 安全。
需要在设备上手动操作的，标 **需要手动操作**，并写清楚具体做什么。

## 语言

| 范围 | 语言 |
|---|---|
| 设备上显示的文字，`iphone/` 和 `android/` 里的注释 | 中文 |
| `tools/`、`tests/`、CI、提交信息 | 英文 |
| Markdown 文档 | 中英两份（默认英文） |

## 代码风格

- 2 空格缩进、LF、UTF-8、文件末尾留空行（`.editorconfig`）。
- Surge：一个脚本，用 `argument=action=…` 选择分支；任何分支都要调用 `$done()`；每个请求都设超时。
- Scriptable：每个脚本一个独立文件；密钥从钥匙串读取；网页在 320 px 宽度下不能左右滚动。
- 网关脚本：POSIX `sh`，重复运行也安全，日志写在 `/data/adb/<名称>/` 下。

## 图片

- 截图和 GIF：`node tests/ui/build-pages.js && python3 tools/screenshots.py`。只用模拟数据。
  小组件或详情页外观有变化时重新生成。
- 架构图：修改后运行 `python3 tools/architecture-diagram.py`。地址用 `100.x.y.z` 这样的占位符，不要写真实地址。
- 真实截图：按 [SECURITY.zh-CN.md](SECURITY.zh-CN.md#自己补充截图时) 里的规则遮挡。

## 发布

```bash
tools/lint.sh && tools/test.sh --ui
# 在两份更新记录里把未发布的条目移到新版本标题下
git commit -am "docs: release v2026.12.20"
git tag v2026.12.20 && git push && git push --tags
tools/deploy.sh all && tools/deploy.sh status
```
