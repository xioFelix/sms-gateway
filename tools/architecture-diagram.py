#!/usr/bin/env python3
"""Generate docs/images/architecture.svg (English) and architecture.zh-CN.svg (Chinese).

Edit the TEXT dictionary or the layout below, then run:  python3 tools/architecture-diagram.py
The SVG follows the viewer's light / dark mode (GitHub honours prefers-color-scheme in images).
Addresses are placeholders on purpose — never put the real Tailscale IP or keys in a picture.
"""
import pathlib
from html import escape

OUT = pathlib.Path(__file__).resolve().parent.parent / "docs/images"

TEXT = {
    "en": {
        "iphone": "iPhone", "iphone_sub": "Surge + Scriptable",
        "android": "Android gateway", "android_sub": "dual SIM · root optional",
        "tunnel": "Tailscale", "tunnel_sub": "or VPN / home Wi-Fi",
        "surge_t": "Surge · smsf_gateway.js",
        "surge": ["Checks the gateway every 10 min", "Alerts once when it goes offline, again on recovery",
                  "Panel: battery, uptime, device name", "Local status bridge for the widget"],
        "scr_t": "Scriptable",
        "scr": ["SmsF-网关小组件 — widget + animated dashboard", "SmsF发短信 — send SMS from any SIM",
                "SmsF-初始化密钥 — address + key → Keychain"],
        "kc_t": "iOS Keychain", "kc": "gateway address, SM4 key",
        "bark_app_t": "Bark app", "bark_app": "incoming SMS as push",
        "smsf_t": "SmsForwarder · HTTP :5000",
        "smsf": ["Every request SM4-encrypted", "Query battery / device info", "Send SMS · forward incoming SMS"],
        "ts_t": "Tailscale XIO module (optional)", "ts": "userspace mode → 127.0.0.1:5000, no VPN slot",
        "fw_t": "smsf-fw.sh (root)", "fw": "Port 5000: only Tailscale by default, configurable",
        "wd_t": "smsf-watchdog.sh (root)", "wd": "Checks every minute · restarts what hangs",
        "bark_t": "Bark server", "bark": "push relay (enable E2E encryption)",
        "probe_t": "Probe host", "probe": ["another tailnet machine, or your router;", "tells “iPhone offline” from “gateway down”"],
        "pc_t": "Computer (optional)", "pc": "deploy.sh · tests · sf_send.py",
        "a1": "① status every 10 min", "a2": "② send SMS", "a3": "③ local bridge, no keys",
        "a4": "④ incoming SMS", "a5": "only when a check fails", "a6": "restart",
        "leg1": "request over Tailscale / VPN / Wi-Fi (SM4)", "leg2": "SMS notification", "leg3": "local / maintenance",
    },
    "zh": {
        "iphone": "iPhone", "iphone_sub": "Surge + Scriptable",
        "android": "安卓网关", "android_sub": "双卡 · root 可选",
        "tunnel": "Tailscale", "tunnel_sub": "或其他 VPN / 家里 Wi-Fi",
        "surge_t": "Surge · smsf_gateway.js",
        "surge": ["每 10 分钟检查一次网关", "掉线报警一次，恢复时再通知", "面板：电量、可用率、设备名", "给小组件提供本机状态桥"],
        "scr_t": "Scriptable",
        "scr": ["SmsF-网关小组件 —— 小组件 + 动画详情页", "SmsF发短信 —— 用任意一张卡发短信", "SmsF-初始化密钥 —— 把地址和密钥存进钥匙串"],
        "kc_t": "iOS 钥匙串", "kc": "网关地址、SM4 密钥",
        "bark_app_t": "Bark App", "bark_app": "收到的短信以推送显示",
        "smsf_t": "SmsForwarder · HTTP :5000",
        "smsf": ["每个请求都经 SM4 加密", "查电量 / 设备信息", "发短信 · 转发收到的短信"],
        "ts_t": "Tailscale XIO 模块（可选）", "ts": "userspace 模式 → 127.0.0.1:5000，不占 VPN",
        "fw_t": "smsf-fw.sh（需要 root）", "fw": "5000 端口默认只放行 Tailscale，可配置",
        "wd_t": "smsf-watchdog.sh（需要 root）", "wd": "每分钟检查 · 卡死自动重启",
        "bark_t": "Bark 服务器", "bark": "推送中转（建议开端到端加密）",
        "probe_t": "探测主机", "probe": ["tailnet 上的另一台机器，或家里路由器，", "用来区分「iPhone 没联网」和「网关挂了」"],
        "pc_t": "电脑（可选）", "pc": "deploy.sh · 测试 · sf_send.py",
        "a1": "① 每 10 分钟查状态", "a2": "② 发短信", "a3": "③ 本机状态桥，不需要密钥",
        "a4": "④ 收到的短信", "a5": "仅在检查失败时", "a6": "重启",
        "leg1": "经 Tailscale / VPN / Wi-Fi 的请求（SM4）", "leg2": "短信推送", "leg3": "本机 / 维护",
    },
}

W, H = 1100, 720
STYLE = """
  .bg{fill:#ffffff} .panel{fill:#f4f6fb;stroke:#d5dae5} .box{fill:#ffffff;stroke:#cfd5e1}
  .tunnel{fill:#e9f1ff;stroke:#b9cff5;stroke-dasharray:6 5} .cloud{fill:#f7f2ff;stroke:#d8c9f5}
  .h{font:700 20px var(--f);fill:#111827} .sub{font:500 13px var(--f);fill:#6b7280}
  .t{font:650 14px var(--f);fill:#111827} .x{font:400 12.5px var(--f);fill:#374151} .s{font:500 12px var(--f);fill:#6b7280}
  .lab{font:600 12px var(--f);fill:#1d4ed8} .labg{font:600 12px var(--f);fill:#15803d} .labd{font:500 11.5px var(--f);fill:#6b7280}
  .req{stroke:#2563eb;stroke-width:2.2;fill:none} .sms{stroke:#16a34a;stroke-width:2.2;fill:none}
  .loc{stroke:#9ca3af;stroke-width:1.6;fill:none;stroke-dasharray:5 4}
  .sim{fill:#eef2ff;stroke:#c7d2fe} .simt{font:600 11px var(--f);fill:#4338ca}
  .ah{fill:#2563eb} .ahg{fill:#16a34a} .ahd{fill:#9ca3af}
  svg{--f:-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Hiragino Sans GB","Microsoft YaHei","Noto Sans CJK SC",Helvetica,Arial,sans-serif}
  @media (prefers-color-scheme: dark){
    .bg{fill:#0d1117} .panel{fill:#161b22;stroke:#30363d} .box{fill:#0d1117;stroke:#30363d}
    .tunnel{fill:#0f1d33;stroke:#1f4b8f} .cloud{fill:#1b1530;stroke:#3d2f66}
    .h,.t{fill:#f0f3f6} .x{fill:#c9d1d9} .sub,.s,.labd{fill:#8b949e}
    .lab{fill:#6ea8fe} .labg{fill:#4ade80} .req{stroke:#4d8dff} .ah{fill:#4d8dff} .sms{stroke:#22c55e} .ahg{fill:#22c55e}
    .loc{stroke:#6e7681} .ahd{fill:#6e7681} .sim{fill:#1e1b4b;stroke:#3730a3} .simt{fill:#a5b4fc}
  }
"""


def t(x, y, s, cls, anchor="start"):
    return f'<text x="{x}" y="{y}" class="{cls}" text-anchor="{anchor}">{escape(s)}</text>'


def box(x, y, w, h, cls="box", r=12):
    return f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{r}" class="{cls}"/>'


def card(x, y, w, h, title, lines, cls="box"):
    out = [box(x, y, w, h, cls), t(x + 14, y + 24, title, "t")]
    out += [t(x + 14, y + 46 + i * 20, ln, "x") for i, ln in enumerate(lines)]
    return "".join(out)


def path(d, cls, head):
    return f'<path d="{d}" class="{cls}" marker-end="url(#{head})"/>'


def build(L):
    T = TEXT[L]
    s = [f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" width="{W}" height="{H}" role="img" '
         f'aria-label="SMS gateway architecture"><style>{STYLE}</style><defs>']
    for name, cls in (("ah", "ah"), ("ahg", "ahg"), ("ahd", "ahd")):
        s.append(f'<marker id="{name}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">'
                 f'<path d="M0,0 L10,5 L0,10 z" class="{cls}"/></marker>')
    s.append(f'</defs><rect width="{W}" height="{H}" class="bg"/>')

    # device panels
    s.append(box(20, 20, 430, 480, "panel", 18) + t(40, 52, T["iphone"], "h") + t(40, 72, T["iphone_sub"], "sub"))
    s.append(box(650, 20, 430, 480, "panel", 18) + t(670, 52, T["android"], "h") + t(670, 72, T["android_sub"], "sub"))
    s.append(box(470, 20, 160, 480, "tunnel", 18) + t(550, 52, T["tunnel"], "t", "middle") + t(550, 70, T["tunnel_sub"], "s", "middle"))

    # iPhone
    s.append(card(40, 90, 390, 128, T["surge_t"], T["surge"]))
    s.append(card(40, 258, 390, 110, T["scr_t"], T["scr"]))
    s.append(card(40, 410, 185, 70, T["kc_t"], [T["kc"]]))
    s.append(card(245, 410, 185, 70, T["bark_app_t"], [T["bark_app"]]))

    # Android
    s.append(card(670, 90, 390, 128, T["smsf_t"], T["smsf"]))
    for i in range(2):
        s.append(box(670 + 14 + i * 62, 186, 54, 22, "sim", 6) + t(670 + 41 + i * 62, 201, f"SIM {i + 1}", "simt", "middle"))
    s.append(card(670, 232, 390, 66, T["ts_t"], [T["ts"]]))
    s.append(card(670, 312, 390, 66, T["fw_t"], [T["fw"]]))
    s.append(card(670, 392, 390, 88, T["wd_t"], [T["wd"]]))

    # bottom row
    s.append(card(20, 540, 330, 88, T["probe_t"], T["probe"], "cloud"))
    s.append(card(400, 540, 300, 78, T["bark_t"], [T["bark"]], "cloud"))
    s.append(card(750, 540, 330, 78, T["pc_t"], [T["pc"]], "cloud"))

    # ① Surge → SmsForwarder
    s.append(path("M430,140 L668,140", "req", "ah") + t(550, 132, T["a1"], "lab", "middle"))
    # ② SmsF发短信 → SmsForwarder
    s.append(path("M430,318 C520,318 560,175 668,175", "req", "ah") + t(548, 262, T["a2"], "lab", "middle"))
    # ③ widget → Surge (local bridge)
    s.append(path("M120,258 L120,220", "loc", "ahd") + t(132, 244, T["a3"], "labd"))
    # Keychain → sender
    s.append(path("M132,410 L132,370", "loc", "ahd"))
    # ④ SmsForwarder → Bark server → Bark app
    s.append(path("M668,208 C612,208 604,250 604,320 L604,536", "sms", "ahg") + t(596, 524, T["a4"], "labg", "end"))
    s.append(path("M470,540 C430,520 380,500 360,482", "sms", "ahg"))
    # Surge → probe host (only on failure)
    s.append(path("M40,160 L28,160 L28,520 L120,538", "loc", "ahd") + t(36, 512, T["a5"], "labd"))
    # watchdog → tailscaled / SmsForwarder
    s.append(path("M1060,436 L1076,436 L1076,150 L1062,150", "loc", "ahd") + path("M1076,265 L1062,265", "loc", "ahd")
             + t(1070, 425, T["a6"], "labd", "end"))

    # legend
    y = 668
    s.append(f'<line x1="40" y1="{y}" x2="80" y2="{y}" class="req"/>' + t(90, y + 4, T["leg1"], "s"))
    s.append(f'<line x1="400" y1="{y}" x2="440" y2="{y}" class="sms"/>' + t(450, y + 4, T["leg2"], "s"))
    s.append(f'<line x1="620" y1="{y}" x2="660" y2="{y}" class="loc"/>' + t(670, y + 4, T["leg3"], "s"))
    s.append("</svg>")
    return "".join(s)


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / "architecture.svg").write_text(build("en"), encoding="utf-8")
    (OUT / "architecture.zh-CN.svg").write_text(build("zh"), encoding="utf-8")
    print("wrote docs/images/architecture.svg and architecture.zh-CN.svg")
