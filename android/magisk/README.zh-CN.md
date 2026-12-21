# 短信网关 XIO · v1.0.2

[English](README.md) | **简体中文**

本包为一加 15T（PLZ110）上现有的两套短信网关守护脚本制作。它使用同一张 Magisk 模块卡片管理访问控制、SmsForwarder 后台服务与通知监听。Tailscale XIO 仍单独更新，原有路由守护保持独立。此包不安装短信应用，不在手机上新增管理端口，也不含短信、密钥或个人 IP。

**仅适用于迁移。** 安装器会比对双守护旧版文件的 SHA-256。新手机或只装过仓库通用 service.d 脚本的机器无法直接导入。需要 Magisk 28 或更新版本。

## 获取安装包

使用 Python 3.9 或更高版本，在此目录执行 `python3 build.py`。也可以从成功的 [CI 构建](https://github.com/xioFelix/sms-gateway/actions/workflows/ci.yml) 下载 **sms-gateway-xio** 产物，解开外层压缩包。用 SHA256SUMS.txt 核对安装包，将内层安装 ZIP 原样复制到手机的下载目录。

## 首次安装

1. 在一加的 Magisk 中打开「模块」，点「从本地安装」，选择 `Download/SMS-Gateway-XIO-v1.0.2.zip`。不要选文件名带 `source` 的 ZIP。
2. 核对安装输出。有变动或缺失的旧脚本会阻止首次导入，原开机入口仍保留。不要提前删除原文件。
3. 安装成功后，在允许网关短暂中断时重启并解锁一次。等待约 1 至 2 分钟，进入「模块 → 短信网关 XIO → 操作」。图形管理页需要 WebUI X。如提示授权，请核对模块名称。
4. 检查「概览」的本机接口、通知监听、隧道地址、守护和防火墙。等待下一轮 iPhone 心跳，观察入站包计数。计数代表网络包，不能证明短信收发成功。模块不发送测试短信。

首次安装要求保留本机原有的 smsf-net 和 smsf-health 版本、cn.ppps.forwarder（用户 0，UID 10041）、已授权通知监听、Tailscale 内核接口 tailscale0 和 TCP 5000。它不是其他手机的通用安装包。换机、重装短信应用导致 UID 改变，或 Tailscale 节点重新注册导致地址改变，都应重新核对配置。

## 集中管理

| 入口 | 用途 |
| --- | --- |
| 概览 | 本机 HTTP 状态、服务进程、Tailscale 地址匹配、防火墙、iPhone 入站包数 |
| 日志 | 按时间或组件查看本机事件，含部分迁移前记录。不会读取短信数据库 |
| 管理 → 检查并修复 | 重新检查并修复访问规则、补启退出的守护进程，不重启 Tailscale 或短信应用 |
| 管理 → 仅监测服务 | 暂停短信应用的自动恢复，防火墙仍守护。再次点击可恢复 |
| 管理 → 版本和更新 | 核对当前运行版本、是否待重启和旧入口备份状态 |

防火墙只允许本机回环和指定 iPhone 的 Tailscale IPv4 地址访问。正常约每分钟检查一次，系统休眠可能延后检查。前台服务或已获授权的通知监听连续两次缺失才尝试恢复，失败后逐步延长重试间隔。没有自动授予权限、强行启动被停用的应用或自动重启设备的逻辑。

## 更新和回退

- 新版使用同一个模块 ID `sms_gateway_xio`，直接在 Magisk 选择新版安装 ZIP 覆盖，然后重启。不要先卸载。此版只支持本地更新，不连接在线更新源。
- 首次接管前保存旧入口。两个新守护运行且规则检查通过后，原入口退出使用。旧目录等进程退出后归档，尚在使用的目录会留在原处，下一次开机再尝试。
- 需要退回分散脚本时，在 Magisk 中移除模块并重启。卸载脚本会尝试恢复旧目录和入口，遇同名冲突会停止。检查原有两个服务是否恢复。**请勿仅关闭模块开关后重启**，停用会跳过开机保护，也不会触发卸载回退。
- 模块目录为 `/data/adb/modules/sms_gateway_xio`。独立数据目录为 `/data/adb/sms_gateway_xio`，包含 access.conf、net、health、admin.log 和 legacy。旧目录备份只保留在一加，可能含应用私有配置，请勿上传或分享。

## 维护命令

以下命令在一加 root shell 中执行。日常管理用 WebUI 即可。

```sh
CTL=/data/adb/modules/sms_gateway_xio/scripts/ctl
sh "$CTL" status
sh "$CTL" logs
sh "$CTL" repair
```

## 构建和测试

解压源码包，修改 module/module.prop 中的 version 及递增的 versionCode，执行 `python3 build.py`。dist 目录会产生可刷入 ZIP 和源码 ZIP。构建工具按固定顺序与时间戳打包，校验原版通知重绑定程序，并生成安装清单。Java 源文件位于 java/ListenerRepair.java，已编译的 repair.dex 来自本机现有版本。若更改 Java，需用 javac 和 Android D8 重新编译，并在核验后更新构建中的 DEX 校验值，保留首次迁移对旧版的核验。

- `node tests/ui.cjs` 使用已安装的 Playwright 和 Chromium 模拟 WebUI X 接口，覆盖窄屏、深色、模式切换、日志筛选、错误和无宿主场景。
- `tests/net.sh` 仅在 Android 的隔离网络命名空间内使用。以 root 在解压后的源码根目录执行 `unshare -n sh tests/net.sh`。使用模拟地址，测试允许列表、Tailscale 规则插队、规则缺失、双栈和错误接口。
- 打包时已在本机一加上用隔离副本测试接管、更新保留设置、自动修复及回退路径，测试时缩短轮询间隔并模拟旧服务重启。未对正式系统做 Magisk 刷入、整机重启或真实 WebUI X 授权验证。

模块的启动和操作入口遵循 [Magisk 开发指南](https://topjohnwu.github.io/Magisk/guides.html)。
