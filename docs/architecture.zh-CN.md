# 架构

[English](architecture.md) | **简体中文** · [返回 README](../README.zh-CN.md)

<img src="images/architecture.zh-CN.svg" alt="架构图" width="100%">

## 设备

| 设备 | 作用 | 与谁通信 |
|---|---|---|
| 安卓网关 | 插着 SIM 卡；SmsForwarder 接口在 `:5000`（SM4）；经 Tailscale `100.x.y.z` 访问（也可以用其他 VPN 或局域网，见 [setups.zh-CN.md](setups.zh-CN.md)） | Bark（推送短信） |
| iPhone | 监控、提醒、小组件、发短信 | 经 Tailscale 访问网关 |
| 探测主机 | tailnet 上任意一台常开的机器 | 只在检查失败时才访问 |
| Bark 服务器 | 把短信推送转给 iPhone | —— |

## 一次检查的过程

```mermaid
sequenceDiagram
  autonumber
  participant Cron as Surge 定时（10 分钟）
  participant GW as smsf_gateway.js
  participant SF as SmsForwarder :5000
  participant P as 探测主机
  participant W as Scriptable 小组件
  Cron->>GW: action=check
  GW->>SF: POST /battery/query（SM4）
  alt 没有响应
    GW->>GW: 等 4 秒再试一次
    GW->>P: 能连上吗？
    Note over GW,P: 探测成功 → 网关挂了 · 探测失败 → iPhone 没联网
  end
  GW->>SF: POST /config/query（每 6 小时：设备名、SIM 备注、版本）
  GW->>GW: 保存状态、26 小时历史、失败记录
  GW-->>Cron: 只在状态变化时通知
  W->>GW: GET http://smsf-bridge.example.com/status（在 Surge 内部应答）
  GW-->>W: 精简 JSON，不含密钥和手机号
```

## 可用率怎么算

检查结果按 **10 分钟时段**（`CONFIG.slotMin`）归并。每个时段只算一次，取时段内最后一次网关侧检查的结果；
只有 iPhone 没联网的时段不计入。所以面板、小组件、连续点「立即检查」产生的额外检查都不会改变可用率。
距上次检查不到 30 秒的强制检查（`CONFIG.forceMinGapSec`）根本不会发给网关，状态桥会返回 `"throttled": true`。

## 故障类型

| 类型 | 含义 | 提醒 |
|---|---|---|
| `gateway` | 网关没响应，探测主机正常 | 连续失败 15 分钟后提醒一次；恢复时再通知 |
| `iphone` | 探测主机也连不上 → iPhone 没联网 | 不提醒 |
| `config` | 密钥或安全模式不对 / 没填 | 提醒一次 |
| `api` | 网关返回了错误 | 提醒一次 |

其他提醒：不在充电且电量 ≤ 20%（回到 25% 以上后重新生效）；电池 ≥ 45°C（降到 42°C 以下后重新生效）。
有一个 40 秒的锁，防止小组件和定时任务同时检查。

## 网关自我修复

`smsf-watchdog.sh` 在网关上每 60 秒运行一次：

| 检查 | 修复（连续失败 2 次才动手，10 分钟内最多一次） |
|---|---|
| `tailscale status` 正常（没装 Tailscale 模块时跳过） | `tsctl restart`（Tailscale XIO）或 `tailscaled.service restart`（magisk-tailscaled）；模块被禁用时跳过 |
| SmsForwarder 在 127.0.0.1:5000 能响应 HTTP（只看端口开着不够：App 被冻结时端口还开着） | 强制停止并重启 SmsForwarder 的服务 |

`smsf-fw.sh` 把 5000 端口的流量（IPv4 和 IPv6）交给自己的链 `SMSF_FW`：放行的网卡和来源地址直接通过，其余丢弃。
默认只放行 `lo`；Tailscale 的 userspace 模式经 `lo` 送入 tailnet 流量，所以只有 tailnet 能访问。
其他用法可以在手机上的 `/data/adb/smsf-fw.conf` 里加 `ALLOW_IFACES` 和 `ALLOW_SRC`。

## 状态桥接口

`GET http://smsf-bridge.example.com/status`，由 iPhone 上的 Surge 拦截并应答，所以这个主机名不需要真实存在。
如果在 Surge 配置里改了它，要在 SmsF-初始化密钥 里把 **状态桥地址** 设成一样的。带 `?force=1` 会先检查一次。

```jsonc
{
  "gateway": {
    "ok": true, "ts": 1765700000000, "lastOk": 1765700000000,
    "level": 85, "onPower": true, "status": "充电中", "plugged": "AC", "temp": 31.0, "ms": 286,
    "kind": null, "reason": null, "retried": false,
    "device": { "name": "OnePlus 15T", "sim1": "主卡", "sim2": "", "sims": [{ "slot": 1, "carrier": "中国移动" }], "version": "3.5.0" }
  },
  "battery":  [[1765700000000, 85, 1]],                                      // [时间, 电量, 是否接电]，24 小时
  "hours":    [{ "t": 0, "n": 6, "ok": 6, "fail": 0, "iphone": 0, "retry": 0, "ms": 280,     // 24 个小时桶；
                "checks": 9, "why": null }],                     // n/ok/fail/iphone/retry 按 10 分钟时段计，
                                                                 // checks = 实际检查次数，why = 最后一次失败原因
  "failures": [{ "ts": 0, "kind": "gateway", "reason": "请求超时…" }],      // 最新在前，最多 12 条
  "generatedAt": 1765700000000,
  "throttled": true                                                          // 只在强制检查被跳过时出现
}
```

新增字段算次版本改动；改名或删除字段算主版本改动（小组件里写明了它需要的 `smsf_gateway.js` 最低版本）。

## 数据存放位置

| 存储 | 键 | 内容 |
|---|---|---|
| Surge `$persistentStore` | `smsf_gw_status` | 状态、历史、失败记录 |
| | `smsf_gw_status_checking` | 检查锁 |
| | `smsf_secret_sm4Key`、`smsf_secret_signKey` | 从心跳行 argument 记下的密钥 |
| | `smsf_setting_server`、`smsf_setting_probe` | 从心跳行 argument 记下的网关地址和探测地址 |
| iOS 钥匙串 | `smsf_server`、`smsf_bridge` | SmsF发短信 用的网关地址、小组件用的状态桥地址 |
| | `smsf_sm4_key`、`smsf_sign_key` | SmsF发短信 用的密钥 |
| | `smsf_last` | 上次用的卡和号码 |
| Scriptable 文档目录 | `smsf_widget_cache.json` | 上一次状态桥数据（离线时使用） |
| 网关 | `/data/adb/smsf-watchdog/` | 看门狗日志和 pid |
