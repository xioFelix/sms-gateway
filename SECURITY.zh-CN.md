# 安全

[English](SECURITY.md) | **简体中文**

## 风险

能调用网关 SmsForwarder 接口的人，就能**用你的号码发短信、看到验证码**，足以接管你的账号。
下面所有措施都是为了让这个接口只有你自己的设备能访问。

## 防护措施

| 层 | 做法 | 位置 |
|---|---|---|
| 网络 | 5000 端口只接受你放行的来源。默认是本机回环，也就是 userspace 模式的 Tailscale；Wi-Fi 和移动网络上的访问会被丢弃。其他用法可以放行一个 VPN 网卡或一个局域网地址 | `android/service.d/smsf-fw.sh`、`/data/adb/smsf-fw.conf` |
| Tailnet | 只有你自己的设备；可以再加 ACL，只允许 iPhone 访问网关的 5000 端口 | Tailscale 管理后台 |
| 应用 | 每个请求和响应都用共享的 128 位密钥做 SM4-CBC 加密 | SmsForwarder → 服务端 |
| 密钥 | 放在 Surge 配置 / `$persistentStore` 和 iOS 钥匙串里，绝不进 git | 见下文 |
| 仓库 | 提交前钩子 + CI 扫描；`.gitignore` 挡住配置文件、证书、`.env` | `tools/check-secrets.sh` |
| 截图 | 只用模拟数据生成 | `tools/screenshots.py` |

### 已知局限

- **不 root 就没有防火墙：** 网关所在 Wi-Fi 里的任何设备都能访问 5000 端口。保持 SM4 模式，避免共用网络。
  见 [docs/setups.zh-CN.md](docs/setups.zh-CN.md)。
- **绝不要把 5000 端口暴露到公网**（端口转发、SmsForwarder 的 frpc、公网代理）。

- **SM4 模式没有防重放：** 用 SM4 时 SmsForwarder 不校验时间戳，被截获的请求可以再发一次。
  之所以能接受，只是因为 Tailscale 加密了链路、防火墙挡住了其他来源。绝不要用其他方式开放 5000 端口。
- **Bark key 就是推送通道：** 拿到它的人可以给你推送，还能把它绑定到别的设备。把它当密码对待，并打开 Bark 加密，
  否则短信内容（包括验证码）会以明文经过 Bark 服务器和苹果推送服务。
- 状态桥在 iPhone 上的 Surge 内部应答，只返回摘要：不含密钥、手机号和原始历史（有单元测试保证）。

## 密钥在哪里

| 密钥 | 位置 | 更换方法 |
|---|---|---|
| SM4 密钥 | SmsForwarder；Surge 心跳行 `&sm4Key=`（记为 `smsf_secret_sm4Key`）；钥匙串 `smsf_sm4_key` | 先在 SmsForwarder 换新密钥（旧密钥立即失效），再改 iPhone 上的两处 |
| 签名密钥（仅签名模式） | 同上：`&signKey=` / `smsf_secret_signKey` / 钥匙串 `smsf_sign_key` | 同上 |
| Bark key | SmsForwarder 的 Bark 通道 | 在 Bark App 里生成新 key |
| Surge MITM 证书、代理密码、订阅 | 只在 Surge 配置里 | 在 Surge 或服务商处重新生成 |

**绝不提交**：完整的 Surge 配置、`.p12` / `.pem` 文件、`.env`、设置页面的截图。

### 个人地址

网关地址、探测地址和状态桥主机名都是**设置，不是代码**：它们来自 Surge 心跳行的 argument（`&server=`、`&probe=`）
和 iOS 钥匙串（`smsf_server`、`smsf_bridge`，由 SmsF-初始化密钥 设置）。脚本里只有 `smsf-bridge.example.com` 这样的占位符。

为了确保你自己的值不会再被提交，把它们写进 `.git/secret-patterns`，一行一个。这个文件在 `.git` 目录里，
永远不会被提交或推送；只要某次提交包含其中任何一行，密钥扫描就会拦下来。扫描也会拦截 Tailscale 地址（`100.64/10`）。

## 自己补充截图时

能用自动生成的图片就用自动生成的。如果要加真实截图，用纯色块遮住（不要用模糊）：
手机号和短信内容、验证码、Tailscale IP、密钥、Bark 地址、你的域名、账号名；
状态栏如果显示了你不想公开的运营商，也要遮住。

## 密钥泄露了怎么办

1. 立刻更换（见上表）。
2. 如果已经提交进仓库，也必须更换：已经推送出去的密钥，改写 git 历史也收不回来。
   可以再用 `git filter-repo` 清理历史并强制推送。
3. 查看 SmsForwarder 的发送记录，有没有不是你发的短信。
