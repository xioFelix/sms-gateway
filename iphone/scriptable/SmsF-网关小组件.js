// 设备状态小组件 v3.2 —— 读取 Surge「短信网关-状态桥」（需要 smsf_gateway.js v2.4+），不需要任何密钥
// 标题显示设备名；详情页的数据变化用弹簧动画（数字滚动、折线路径形变、圆环/柱状图回弹）
// v3.2：电量曲线下方的填充按充电 / 放电分色；延迟和成功率也能拖动查看（每小时的检查次数、失败原因）；
//       「立即检查」检查中不会重复触发，可用率按 10 分钟时段统计（见 smsf_gateway.js v2.4）
// v3.1：电量图拖动查看时，提示框始终留在图表内（修复靠边时超出卡片、页面变宽被缩放）
// 小组件：小 / 中 / 大，以及锁屏（圆形、矩形、单行）
//   · 24 小时电量曲线（充电段绿色、放电段蓝色，断线处留空）
//   · 24 根每小时连接成功率柱（绿=全成功，橙=有失败，红=大部分失败，灰蓝=只是 iPhone 这边没连上，灰=没数据）
//   · 失败时直接显示具体原因
// 点击：打开动态详情页（动画图表、可触摸查看数值、最近失败原因、立即检查、发短信）
// 中号和大号小组件右上角的「发短信」可以直接打开发短信脚本

// 标题显示的设备名：留空就自动用 SmsForwarder「通用设置 → 设备名称」，那里也没填则显示「网关设备」
const DEVICE_NAME = "";
// 状态桥地址：Surge 在本机拦截它，不需要真实存在。和 Surge 配置里「短信网关-状态桥」的 pattern 保持一致；
// 改了的话在「SmsF-初始化密钥」里设置「状态桥地址」（存进钥匙串），不要改这里
const BRIDGE = (() => {
  try { if (typeof Keychain !== "undefined" && Keychain.contains("smsf_bridge")) return Keychain.get("smsf_bridge"); } catch (e) {}
  return "http://smsf-bridge.example.com/status";
})();
const SEND_SCRIPT = "SmsF发短信";
const STALE_MIN = 30;

// ======================= 配色（图表是图片，颜色要在深浅背景下都好看） =======================
const HEX = {
  ok: "#30D158", warn: "#FF9F0A", bad: "#FF453A", phone: "#64D2FF",
  batt: "#0A84FF", charge: "#30D158", none: "#8E8E93", lat: "#5E5CE6",
  // 电量曲线专用的柔和配色：放电偏蓝、充电偏青绿，色相接近，区分清楚但不刺眼
  dis: "#4F7DF3", chg: "#2FAF92",
};
const C = {
  bg: Color.dynamic(new Color("#F5F6FA"), new Color("#141418")),
  card: Color.dynamic(new Color("#FFFFFF"), new Color("#1F1F25")),
  text: Color.dynamic(new Color("#111114"), new Color("#F5F5F7")),
  sub: Color.dynamic(new Color("#6E6E76"), new Color("#9C9CA4")),
  faint: Color.dynamic(new Color("#A0A0A8"), new Color("#6A6A72")),
  ok: new Color(HEX.ok), warn: new Color(HEX.warn), bad: new Color(HEX.bad), phone: new Color(HEX.phone),
};

// ======================= 数据 =======================
const fm = FileManager.local();
const CACHE = fm.joinPath(fm.documentsDirectory(), "smsf_widget_cache.json");

async function load(force = false) {
  try {
    const r = new Request(BRIDGE + (force ? "?force=1" : ""));
    r.timeoutInterval = 25;                      // 状态桥可能先现场检查（含一次重试）
    const j = await r.loadJSON();
    if (!j || !j.gateway) throw new Error("bad");
    try { fm.writeString(CACHE, JSON.stringify(j)); } catch (e) {}
    return j;
  } catch (e) {
    let cached = null;
    try { if (fm.fileExists(CACHE)) cached = JSON.parse(fm.readString(CACHE)); } catch (e2) {}
    return Object.assign(cached || { gateway: {}, battery: [], hours: [], failures: [] }, { _bridgeDown: true });
  }
}

function ago(ts) {
  if (!ts) return "从未";
  const m = Math.round((Date.now() - ts) / 60000);
  if (m < 1) return "刚刚";
  if (m < 60) return `${m} 分钟前`;
  if (m < 1440) return `${Math.floor(m / 60)} 小时前`;
  return `${Math.floor(m / 1440)} 天前`;
}
function hhmm(ts) { const d = new Date(ts); return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; }

function deviceName(d) {
  return DEVICE_NAME || (((d && d.gateway) || {}).device || {}).name || "网关设备";
}
// 锁屏空间很小：名字超过 6 个字就只显示「网关」
function shortName(d) { const n = deviceName(d); return n.length <= 6 ? n : "网关"; }

// 小组件空间有限，用短原因；完整原因在详情页
function shortReason(g) {
  const r = String(g.reason || g.err || "");
  if (g.kind === "iphone") return "iPhone 侧 Tailscale 未连通";
  if (g.kind === "config") return /Surge 脚本里的 SM4 密钥/.test(r) ? "Surge 脚本里没填 SM4 密钥" : "密钥/安全模式不一致";
  if (g.kind === "api") return /远程查电量/.test(r) ? "网关没开「远程查电量」" : r;
  if (/超时|timed out/i.test(r)) return "网关无响应（超时）";
  if (/拒绝|refused/i.test(r)) return "网关服务端没在运行";
  if (/不可达|unreachable/i.test(r)) return "网关网络不可达";
  return r || "未知原因";
}
function downFor(g) {
  if (!g.lastOk) return "";
  const m = Math.round((Date.now() - g.lastOk) / 60000);
  return m < 60 ? `已断 ${m} 分钟` : `已断 ${Math.round(m / 6) / 10} 小时`;
}

// 把数据归纳成一个显示状态
function judge(d) {
  const g = d.gateway || {};
  const hours = d.hours || [];
  const okN = hours.reduce((a, h) => a + h.ok, 0), failN = hours.reduce((a, h) => a + h.fail, 0);
  const avail = okN + failN ? Math.round((okN / (okN + failN)) * 1000) / 10 : null;
  const lats = hours.map(h => h.ms).filter(x => x).sort((a, b) => a - b);
  const base = {
    avail, okN, failN, p50: lats.length ? lats[Math.floor(lats.length / 2)] : null,
    level: g.level, temp: g.temp, charging: !!g.onPower, onPower: !!g.onPower, status: g.status || "", ts: g.ts,
  };
  if (d._bridgeDown) return Object.assign(base, { key: "nosurge", label: "无数据", color: C.warn, hex: HEX.warn, stale: !!g.ts, charging: false, onPower: false,
    reason: g.ts ? `Surge 没响应 · 显示 ${ago(g.ts)} 的缓存` : "读不到 Surge 状态桥（Surge 没开或没装 v2.1）",
    short: g.ts ? "Surge 没响应·用缓存" : "Surge 没开" });
  if (!g.ts) return Object.assign(base, { key: "empty", label: "无数据", color: C.warn, hex: HEX.warn, reason: "还没有检查记录，先在 Surge 运行「短信网关-手动检查」", short: "先在 Surge 手动检查" });
  // 连不上时电量是旧数据：不显示充电标志，并标成「上次」
  if (!g.ok) Object.assign(base, { charging: false, onPower: false, stale: true });
  if (!g.ok && g.kind === "iphone") return Object.assign(base, { key: "iphone", label: "未连通", color: C.phone, hex: HEX.phone, reason: shortReason(g), short: "iPhone 侧未连通", full: g.reason });
  if (!g.ok && (g.kind === "config" || g.kind === "api")) return Object.assign(base, { key: "config", label: "配置错误", color: C.bad, hex: HEX.bad, reason: shortReason(g), full: g.reason || g.err });
  if (!g.ok) return Object.assign(base, { key: "down", label: "离线", color: C.bad, hex: HEX.bad, reason: [shortReason(g), downFor(g)].filter(Boolean).join(" · "), short: shortReason(g), down: downFor(g), full: g.reason });
  if (Date.now() - g.ts > STALE_MIN * 60000) return Object.assign(base, { key: "stale", label: "过期", color: C.warn, hex: HEX.warn, reason: `数据是 ${ago(g.ts)} 的，Surge 心跳可能没在跑` });
  if (!g.onPower && g.level !== null && g.level <= 20) return Object.assign(base, { key: "low", label: "电量低", color: C.warn, hex: HEX.warn, reason: `电量 ${g.level}%，没接电源`, short: "没接电源" });
  return Object.assign(base, { key: "ok", label: "在线", color: C.ok, hex: HEX.ok, reason: null });
}

// ======================= 绘图：电量曲线 =======================
function rgba(hex, a) { const c = new Color(hex, a); return c; }

function batteryChart(points, w, h) {
  const ctx = new DrawContext();
  ctx.size = new Size(w, h);
  ctx.opaque = false;
  ctx.respectScreenScale = true;
  const now = Date.now(), span = 24 * 3600000, t0 = now - span;
  const PAD = 7;                                  // 右侧留出最新一点的光晕
  const X = t => ((t - t0) / span) * (w - PAD);
  const Y = v => h - 3 - (v / 100) * (h - 8) - 2;

  // 参考线：20% / 50% / 80%，用短划线
  for (const g of [20, 50, 80]) {
    for (let x = 0; x < w; x += 6) ctx.setFillColor(rgba(HEX.none, g === 20 ? 0.35 : 0.18)), ctx.fillRect(new Rect(x, Y(g), 3, 0.6));
  }
  const pts = (points || []).filter(p => p[0] >= t0).sort((a, b) => a[0] - b[0]);
  if (pts.length < 2) return ctx.getImage();

  // 按「两次检查间隔超过 40 分钟」切成几段（中间就是离线/没数据）
  const segs = [];
  let cur = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    if (pts[i][0] - pts[i - 1][0] > 40 * 60000) { segs.push(cur); cur = []; }
    cur.push(pts[i]);
  }
  segs.push(cur);

  // 面积：逐列画，越往下越透明，做出渐变效果
  const N = 14;
  for (const seg of segs) {
    if (seg.length < 2) continue;
    const xa = Math.max(0, Math.floor(X(seg[0][0]))), xb = Math.min(w, Math.floor(X(seg[seg.length - 1][0])));
    let j = 0;
    for (let x = xa; x < xb; x++) {
      const t = t0 + ((x + 0.5) / (w - PAD)) * span;
      while (j < seg.length - 2 && seg[j + 1][0] < t) j++;
      const a = seg[j], b = seg[j + 1];
      const f = Math.min(1, Math.max(0, (t - a[0]) / (b[0] - a[0] || 1)));
      const y = Y(a[1] + (b[1] - a[1]) * f);
      const hex = a[2] ? HEX.chg : HEX.dis;
      // 每列从曲线到底部分 N 段，透明度逐段递减；段边界取整，避免重叠出现条纹
      const ys = [];
      for (let k = 0; k <= N; k++) ys.push(Math.round((y + ((h - y) * k) / N) * 3) / 3);
      for (let k = 0; k < N; k++) {
        if (ys[k + 1] <= ys[k]) continue;
        ctx.setFillColor(rgba(hex, 0.30 * Math.pow(1 - k / N, 1.6)));
        ctx.fillRect(new Rect(x, ys[k], 1, ys[k + 1] - ys[k]));
      }
    }
  }
  // 曲线：充电段绿色，放电段蓝色
  ctx.setLineWidth(2.2);
  for (const seg of segs) {
    for (let i = 1; i < seg.length; i++) {
      const p = new Path();
      p.move(new Point(X(seg[i - 1][0]), Y(seg[i - 1][1])));
      p.addLine(new Point(X(seg[i][0]), Y(seg[i][1])));
      ctx.addPath(p);
      ctx.setStrokeColor(new Color(seg[i - 1][2] ? HEX.chg : HEX.dis));
      ctx.strokePath();
    }
  }
  // 最新一点：光晕 + 圆点
  const last = pts[pts.length - 1];
  const lx = X(last[0]), ly = Y(last[1]), lc = last[2] ? HEX.chg : HEX.dis;
  ctx.setFillColor(rgba(lc, 0.22)); ctx.fillEllipse(new Rect(lx - 7, ly - 7, 14, 14));
  ctx.setFillColor(new Color("#FFFFFF")); ctx.fillEllipse(new Rect(lx - 3.6, ly - 3.6, 7.2, 7.2));
  ctx.setFillColor(new Color(lc)); ctx.fillEllipse(new Rect(lx - 2.4, ly - 2.4, 4.8, 4.8));
  return ctx.getImage();
}

// ======================= 绘图：每小时成功率柱 =======================
function hourColor(hr) {
  const n = hr.ok + hr.fail;
  if (!n) return hr.iphone ? rgba(HEX.phone, 0.7) : rgba(HEX.none, 0.25);
  const r = hr.ok / n;
  if (r >= 0.999) return new Color(HEX.ok);
  if (r >= 0.5) return new Color(HEX.warn);
  return new Color(HEX.bad);
}
function uptimeBars(hours, w, h, gap = 2) {
  const ctx = new DrawContext();
  ctx.size = new Size(w, h);
  ctx.opaque = false;
  ctx.respectScreenScale = true;
  const list = (hours && hours.length ? hours : new Array(24).fill({ ok: 0, fail: 0, iphone: 0 })).slice(-24);
  const bw = (w - gap * (list.length - 1)) / list.length;
  list.forEach((hr, i) => {
    const p = new Path();
    p.addRoundedRect(new Rect(i * (bw + gap), 0, bw, h), Math.min(2.5, bw / 2), Math.min(2.5, bw / 2));
    ctx.addPath(p);
    ctx.setFillColor(hourColor(hr));
    ctx.fillPath();
  });
  return ctx.getImage();
}

// ======================= 绘图：每小时延迟（大号用） =======================
function latencyBars(hours, w, h) {
  const ctx = new DrawContext();
  ctx.size = new Size(w, h);
  ctx.opaque = false;
  ctx.respectScreenScale = true;
  const list = (hours || []).slice(-24);
  const max = Math.max(200, ...list.map(x => x.ms || 0));
  const gap = 2, bw = (w - gap * 23) / 24;
  list.forEach((hr, i) => {
    if (!hr.ms) return;
    const bh = Math.max(2, (hr.ms / max) * (h - 1));
    const p = new Path();
    p.addRoundedRect(new Rect(i * (bw + gap), h - bh, bw, bh), 1.5, 1.5);
    ctx.addPath(p);
    ctx.setFillColor(rgba(HEX.lat, 0.35 + 0.65 * (hr.ms / max)));
    ctx.fillPath();
  });
  return ctx.getImage();
}

// ======================= 绘图：锁屏圆形电量环 =======================
function ring(level, charging, size) {
  const ctx = new DrawContext();
  ctx.size = new Size(size, size);
  ctx.opaque = false;
  ctx.respectScreenScale = true;
  const c = size / 2, r = size / 2 - 4, n = 72;
  const arc = (from, to, color, width) => {
    const p = new Path();
    for (let i = 0; i <= n; i++) {
      const a = -Math.PI / 2 + (from + (to - from) * (i / n)) * Math.PI * 2;
      const pt = new Point(c + r * Math.cos(a), c + r * Math.sin(a));
      i ? p.addLine(pt) : p.move(pt);
    }
    ctx.addPath(p); ctx.setStrokeColor(color); ctx.setLineWidth(width); ctx.strokePath();
  };
  arc(0, 1, new Color("#FFFFFF", 0.25), 4);
  if (level !== null && level !== undefined) arc(0, Math.max(0.01, level / 100), new Color("#FFFFFF"), 4);
  return ctx.getImage();
}

// ======================= 图标（SF Symbols）与电量状态 =======================
function icon(stack, name, size, color, fallback) {
  const sym = SFSymbol.named(name) || (fallback && SFSymbol.named(fallback));
  if (!sym) return null;
  sym.applyFont(Font.semiboldSystemFont(size));
  const img = stack.addImage(sym.image);
  img.imageSize = new Size(size, size);
  img.tintColor = color;
  img.resizable = true;
  return img;
}
// 图标 + 小字，组成一个「标签」
function iconLabel(stack, name, text, size, color, weight = "semibold") {
  const r = stack.addStack();
  r.centerAlignContent();
  icon(r, name, size, color);
  r.addSpacer(Math.max(2, Math.round(size * 0.3)));
  T(r, text, size, color, weight);
  return r;
}
// 根据 SmsForwarder 的电池状态 + 是否接电源，给出图标和中文说明
function batteryState(s) {
  const lvl = s.level;
  const batt = lvl == null ? "battery.0" : lvl >= 88 ? "battery.100" : lvl >= 63 ? "battery.75" : lvl >= 38 ? "battery.50" : lvl >= 13 ? "battery.25" : "battery.0";
  // text 是短标签（最多 4 个字，放得进小空间）；long 是完整说明，只在大号小组件用
  if (s.stale) return { sym: "clock.arrow.circlepath", text: "上次数据", long: "上次的数据", color: C.faint };
  const st = s.status || "";
  if (s.onPower && /满/.test(st)) return { sym: "battery.100.bolt", text: "已充满", long: "已充满", color: C.ok };
  if (s.onPower && /未充电|不充电/.test(st)) return { sym: "powerplug.fill", text: "暂停充电", long: "接电·暂停充电", color: C.ok };
  if (s.onPower || s.charging) return { sym: "bolt.fill", text: "充电中", long: "充电中", color: C.ok };
  if (lvl != null && lvl <= 20) return { sym: batt, text: "电量低", long: "电量低·没接电源", color: C.warn };
  return { sym: batt, text: "用电池", long: "用电池", color: C.sub };
}

// ======================= 小组件 =======================
function T(stack, s, size, color, weight = "regular", lines = 1) {
  const t = stack.addText(String(s));
  t.font = weight === "heavy" ? Font.heavyRoundedSystemFont(size)
    : weight === "bold" ? Font.boldRoundedSystemFont(size)
    : weight === "semibold" ? Font.semiboldRoundedSystemFont(size)
    : weight === "medium" ? Font.mediumRoundedSystemFont(size) : Font.regularRoundedSystemFont(size);
  t.textColor = color;
  t.lineLimit = lines;
  t.minimumScaleFactor = 0.7;
  return t;
}
function pill(stack, text, color, url, sym) {
  const p = stack.addStack();
  p.setPadding(3, 7, 3, 8);
  p.cornerRadius = 9;
  p.centerAlignContent();
  p.backgroundColor = new Color(color.hex, 0.16);
  if (url) p.url = url;
  if (sym) { icon(p, sym, 10, color); p.addSpacer(3); }
  T(p, text, 11, color, "semibold");
  return p;
}
const STATUS_SYM = {
  ok: "checkmark.circle.fill", low: "battery.25", down: "xmark.octagon.fill", iphone: "iphone.slash",
  config: "key.fill", stale: "clock.badge.exclamationmark", nosurge: "bolt.horizontal.circle", empty: "questionmark.circle",
};
function header(w, s, withSend, compact = false, name = "网关设备") {
  const head = w.addStack();
  head.centerAlignContent();
  if (compact) {
    // 小号：只放「状态图标 + 设备名」，状态文字由下面的原因/统计行表达，避免和设备名抢位置
    icon(head, STATUS_SYM[s.key] || "antenna.radiowaves.left.and.right", 12, s.color);
    head.addSpacer(5);
    T(head, name, 13, C.text, "semibold");
    head.addSpacer();
    return head;
  }
  icon(head, "antenna.radiowaves.left.and.right", 12, s.color);
  head.addSpacer(5);
  T(head, name, 13, C.text, "semibold");
  head.addSpacer(6);
  pill(head, s.label, s.color, null, STATUS_SYM[s.key] || "circle.fill");
  head.addSpacer();
  if (withSend) pill(head, "发短信", new Color(HEX.batt), `scriptable:///run/${encodeURIComponent(SEND_SCRIPT)}`, "paperplane.fill");
  return head;
}
function batteryBlock(stack, s, big, labelBelow = false, long = false) {
  const row = stack.addStack();
  row.bottomAlignContent();
  T(row, s.level !== undefined && s.level !== null ? s.level : "—", big, s.stale ? C.faint : C.text, "heavy");
  T(row, "%", Math.round(big * 0.45), C.sub, "bold");
  const bs = batteryState(s);
  const size = Math.max(9, Math.round(big * 0.33));
  if (labelBelow) {
    stack.addSpacer(1);
    iconLabel(stack, bs.sym, long ? bs.long : bs.text, size, bs.color);
  } else {
    row.addSpacer(5);
    const col = row.addStack();
    col.layoutVertically();
    iconLabel(col, bs.sym, bs.text, size, bs.color);
    col.addSpacer(Math.round(big * 0.12));
  }
}
function compactStats(s) {
  return [s.avail !== null ? `可用 ${s.avail}%` : "", s.p50 ? `${s.p50}ms` : ""].filter(Boolean).join(" · ") || "—";
}
function statsLine(s) {
  const parts = [];
  if (s.avail !== null) parts.push(`24h 可用 ${s.avail}%`);
  if (s.p50) parts.push(`延迟 ${s.p50}ms`);
  return parts.join(" · ");
}
function barLegend(stack) {
  const r = stack.addStack();
  T(r, "24 小时前", 9, C.faint);
  r.addSpacer();
  T(r, "现在", 9, C.faint);
}

function buildSmall(d, s) {
  const w = new ListWidget();
  w.backgroundColor = C.bg;
  w.setPadding(13, 13, 11, 13);
  header(w, s, false, true, deviceName(d));
  w.addSpacer(4);
  batteryBlock(w, s, 30);
  T(w, s.reason ? (s.short || s.reason) : `${s.label} · ${compactStats(s)}`, 10, s.reason ? s.color : C.sub, "medium", 1);
  w.addSpacer();
  // 方形小组件中间放 24 小时电量折线
  w.addImage(batteryChart(d.battery, 134, 36)).imageSize = new Size(134, 36);
  w.addSpacer(5);
  w.addImage(uptimeBars(d.hours, 134, 9, 1.5)).imageSize = new Size(134, 9);
  w.addSpacer(3);
  T(w, s.down ? s.down : `检查于 ${ago(s.ts)}`, 9, s.down ? s.color : C.faint, s.down ? "semibold" : "regular");
  return w;
}

function buildMedium(d, s) {
  const w = new ListWidget();
  w.backgroundColor = C.bg;
  w.setPadding(12, 14, 10, 14);
  header(w, s, true, false, deviceName(d));
  w.addSpacer(6);
  const body = w.addStack();
  body.centerAlignContent();
  const left = body.addStack();
  left.layoutVertically();
  left.size = new Size(96, 0);
  batteryBlock(left, s, 30, true);
  left.addSpacer(3);
  if (s.temp !== null && s.temp !== undefined) iconLabel(left, "thermometer.medium", `${s.temp}℃`, 10, s.temp >= 45 ? C.bad : C.sub, "medium");
  if (s.avail !== null) { left.addSpacer(2); iconLabel(left, "chart.bar.fill", `可用 ${s.avail}%`, 10, s.avail >= 99 ? C.ok : s.avail >= 90 ? C.warn : C.bad); }
  body.addSpacer(8);
  const img = body.addImage(batteryChart(d.battery, 206, 58));
  img.imageSize = new Size(206, 58);
  w.addSpacer(6);
  w.addImage(uptimeBars(d.hours, 310, 10)).imageSize = new Size(310, 10);
  w.addSpacer(3);
  const foot = w.addStack();
  if (s.reason) {
    foot.centerAlignContent();
    icon(foot, "exclamationmark.triangle.fill", 10, s.color);
    foot.addSpacer(4);
    T(foot, s.reason, 10, s.color, "medium");
  } else {
    T(foot, statsLine(s) || "", 9, C.faint);
    foot.addSpacer();
    T(foot, `检查于 ${ago(s.ts)}`, 9, C.faint);
  }
  return w;
}

const FAIL_SYM = { gateway: "xmark.octagon.fill", iphone: "iphone.slash", config: "key.fill", api: "exclamationmark.bubble.fill" };
function buildLarge(d, s) {
  const w = new ListWidget();
  w.backgroundColor = C.bg;
  w.setPadding(14, 15, 12, 15);
  header(w, s, true, false, deviceName(d));
  w.addSpacer(8);
  const top = w.addStack();
  top.centerAlignContent();
  const bcol = top.addStack();
  bcol.layoutVertically();
  batteryBlock(bcol, s, 40, true, true);
  top.addSpacer(16);
  const info = top.addStack();
  info.layoutVertically();
  if (s.temp != null) iconLabel(info, "thermometer.medium", `电池 ${s.temp}℃`, 11, s.temp >= 45 ? C.bad : C.sub, "medium");
  info.addSpacer(2);
  iconLabel(info, "chart.bar.fill", statsLine(s) || "—", 11, C.sub, "medium");
  info.addSpacer(2);
  iconLabel(info, "clock", `检查于 ${ago(s.ts)}`, 11, C.faint, "medium");
  top.addSpacer();
  if (s.reason) {
    w.addSpacer(6);
    const r = w.addStack();
    r.topAlignContent();
    icon(r, "exclamationmark.triangle.fill", 11, s.color);
    r.addSpacer(5);
    T(r, s.full ? s.full + " · " + downFor(d.gateway) : s.reason, 11, s.color, "semibold", 2);
  }

  w.addSpacer(8);
  T(w, "电量 · 24 小时", 10, C.faint, "semibold");
  w.addSpacer(3);
  const ch = s.reason ? 58 : 74;                 // 有失败原因时图矮一点，给文字腾位置
  w.addImage(batteryChart(d.battery, 320, ch)).imageSize = new Size(320, ch);
  w.addSpacer(8);
  T(w, "连接成功率 · 每小时", 10, C.faint, "semibold");
  w.addSpacer(3);
  w.addImage(uptimeBars(d.hours, 320, 14)).imageSize = new Size(320, 14);
  w.addSpacer(2);
  barLegend(w);
  if (!s.reason) {                               // 出问题时省掉延迟图，优先显示原因
    w.addSpacer(6);
    T(w, "响应延迟 · 每小时中位数", 10, C.faint, "semibold");
    w.addSpacer(3);
    w.addImage(latencyBars(d.hours, 320, 20)).imageSize = new Size(320, 20);
  }

  const fails = (d.failures || []).slice(0, s.reason ? 2 : 3);
  if (fails.length) {
    w.addSpacer(8);
    T(w, "最近失败", 10, C.faint, "semibold");
    for (const f of fails) {
      const r = w.addStack();
      r.centerAlignContent();
      const col = f.kind === "iphone" ? C.phone : C.bad;
      icon(r, FAIL_SYM[f.kind] || "xmark.octagon.fill", 10, col);
      r.addSpacer(4);
      T(r, hhmm(f.ts), 10, C.sub, "semibold");
      r.addSpacer(6);
      T(r, shortReason({ kind: f.kind, reason: f.reason }), 10, col, "medium");
    }
  }
  w.addSpacer();
  return w;
}

function buildAccessory(d, s, family) {
  const w = new ListWidget();
  if (family === "accessoryCircular") {
    const st = w.addStack();
    st.size = new Size(64, 64);
    st.backgroundImage = ring(s.level, s.charging, 64);
    st.centerAlignContent();
    st.addSpacer();
    const col = st.addStack(); col.layoutVertically(); col.centerAlignContent();
    T(col, s.key === "ok" || s.key === "low" ? `${s.level}` : "!", 18, Color.white(), "heavy");
    const bs = batteryState(s);
    const lab = col.addStack(); lab.centerAlignContent();
    icon(lab, s.key === "ok" || s.key === "low" ? bs.sym : STATUS_SYM[s.key] || "exclamationmark", 8, Color.white());
    lab.addSpacer(1);
    T(lab, s.key === "ok" || s.key === "low" ? (s.onPower ? "充电" : "电池") : s.label, 8, Color.white(), "semibold");
    st.addSpacer();
    return w;
  }
  if (family === "accessoryInline") {
    const sym = SFSymbol.named(s.key === "ok" ? (s.onPower ? "bolt.fill" : "antenna.radiowaves.left.and.right") : STATUS_SYM[s.key] || "exclamationmark");
    if (sym) w.addImage(sym.image);
    T(w, s.key === "ok" ? `${shortName(d)} ${s.level}% · ${s.avail ?? "—"}%` : `${shortName(d)}${s.label}`, 12, Color.white());
    return w;
  }
  // 矩形：第 1 行状态，第 2 行电量状态或失败原因，第 3 行成功率柱
  const top = w.addStack();
  top.centerAlignContent();
  icon(top, STATUS_SYM[s.key] || "antenna.radiowaves.left.and.right", 11, Color.white());
  top.addSpacer(4);
  T(top, `${shortName(d)} ${s.label}${s.level != null ? " · " + s.level + "%" : ""}`, 13, Color.white(), "semibold");
  w.addSpacer(1);
  if (s.reason) {
    T(w, s.short || s.reason, 10, Color.white(), "medium");
  } else {
    const r = w.addStack();
    r.centerAlignContent();
    const bs = batteryState(s);
    iconLabel(r, bs.sym, bs.text, 10, Color.white(), "medium");
    r.addSpacer(4);
    T(r, compactStats(s), 10, Color.white(), "regular");
  }
  w.addSpacer(3);
  w.addImage(uptimeBars(d.hours, 150, 7, 1.5)).imageSize = new Size(150, 7);
  return w;
}

function buildWidget(d, family) {
  const s = judge(d);
  const w = family === "small" ? buildSmall(d, s)
    : family === "large" || family === "extraLarge" ? buildLarge(d, s)
    : family.startsWith("accessory") ? buildAccessory(d, s, family)
    : buildMedium(d, s);
  w.url = `scriptable:///run/${encodeURIComponent(Script.name())}`;
  w.refreshAfterDate = new Date(Date.now() + 5 * 60000);
  return w;
}

// ======================= App 内动态详情页 =======================
// 动画全部用「弹簧（spring）」驱动：和 iOS 系统动画同一套物理模型（响应时间 response + 阻尼比 dampingFraction），
// 数据变化时：折线做「路径形变（path morphing）」，数字做「数字滚动」，圆环、柱状图都从旧值弹到新值。
function dashboardHTML(d) {
  const css = `
:root{--bg:#F5F6FA;--card:#fff;--text:#111114;--sub:#6E6E76;--faint:#A0A0A8;--line:rgba(120,120,128,.16);
--ok:${HEX.ok};--warn:${HEX.warn};--bad:${HEX.bad};--phone:${HEX.phone};--batt:${HEX.batt};--lat:${HEX.lat}}
@media (prefers-color-scheme:dark){:root{--bg:#0E0E12;--card:#1B1B21;--text:#F5F5F7;--sub:#9C9CA4;--faint:#66666E;--line:rgba(160,160,170,.14)}}
*{box-sizing:border-box;-webkit-tap-highlight-color:transparent}
.top>div,.hero>div,.stat,.fail>div{min-width:0}
html,body{max-width:100%;overflow-x:hidden}
html{-webkit-text-size-adjust:100%;text-size-adjust:100%}
body{margin:0;padding:calc(env(safe-area-inset-top) + 10px) 16px 40px;background:var(--bg);color:var(--text);
font:15px/1.45 -apple-system,"SF Pro Rounded",system-ui,sans-serif;-webkit-font-smoothing:antialiased}
.top{display:flex;align-items:flex-end;justify-content:space-between;gap:10px;margin:4px 2px 12px}
.top h1{font-size:28px;font-weight:800;letter-spacing:-.4px;margin:0;line-height:1.15;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.top .sub{font-size:12px;color:var(--sub);margin-top:3px;display:flex;flex-wrap:wrap;gap:4px 10px}
.card{position:relative;overflow:hidden;background:var(--card);border-radius:20px;padding:16px;margin:0 0 14px;opacity:0;transform:translateY(16px) scale(.98)}
.card.in{opacity:1;transform:none}
h2{font-size:13px;font-weight:600;color:var(--sub);margin:0 0 10px;letter-spacing:.2px}
.hero{display:flex;align-items:center;gap:16px}
.ring{position:relative;width:116px;height:116px;flex:none}
.ring>svg{transform:rotate(-90deg)}
.ring .val{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center}
.ring .num{font-size:32px;font-weight:800;letter-spacing:-.6px;line-height:1.05;font-variant-numeric:tabular-nums}
.ring .unit{font-size:11px;max-width:70px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;transition:color .4s}
.chip{display:inline-flex;align-items:center;gap:6px;font-weight:600;font-size:13px;padding:4px 10px;border-radius:99px;transition:color .4s,background-color .4s}
.dot{width:8px;height:8px;border-radius:50%;background:currentColor;flex:none;animation:pulse 2s infinite}
@keyframes pulse{0%{box-shadow:0 0 0 0 color-mix(in srgb,currentColor 55%,transparent)}70%{box-shadow:0 0 0 8px transparent}100%{box-shadow:0 0 0 0 transparent}}
.meta{color:var(--sub);font-size:13px;margin-top:6px;display:flex;flex-wrap:wrap;gap:4px 10px}
.lab{display:inline-flex;align-items:center;gap:4px}
.ic{width:1.05em;height:1.05em;flex:none}
.collapse{display:grid;grid-template-rows:0fr;transition:grid-template-rows var(--sd) var(--se)}
.collapse.open{grid-template-rows:1fr}.collapse>div{overflow:hidden}
.note,.reason{display:flex;gap:8px;align-items:flex-start;font-size:13px;line-height:1.45;margin-top:12px}
.reason{font-size:14px;font-weight:600;padding:10px 12px;border-radius:12px}
.note span,.reason span{overflow-wrap:anywhere}
.note .ic,.reason .ic{margin-top:2px}
.stats{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-top:14px}
.stat{background:var(--line);border-radius:12px;padding:8px 10px;min-width:0}
.stat b{display:block;font-size:19px;font-weight:700;font-variant-numeric:tabular-nums}
.stat small{font-size:12px;font-weight:600;color:var(--sub)}
.stat>span{font-size:11px;color:var(--sub)}
.btns{display:flex;gap:10px;margin-top:14px}
.btn{flex:1;display:flex;align-items:center;justify-content:center;gap:6px;padding:12px;border-radius:13px;font-weight:600;font-size:15px;background:var(--line);color:var(--text);text-decoration:none;transition:transform .25s var(--se)}
.btn:active{transform:scale(.96)}
.btn.primary{background:var(--batt);color:#fff}
.btn.busy .ic{animation:spin .9s linear infinite}@keyframes spin{to{transform:rotate(360deg)}}
.chart{position:relative;touch-action:none}
.chart>svg{display:block;width:100%;overflow:visible}
.tip{position:absolute;left:0;top:0;visibility:hidden;background:var(--text);color:var(--card);font-size:12px;font-weight:600;padding:3px 8px;border-radius:8px;white-space:nowrap;pointer-events:none;opacity:0;transition:opacity .15s,visibility 0s .15s;display:block;width:max-content;max-width:100%;z-index:2}
.tip .lab{margin-left:4px;vertical-align:-2px}
.tip.on{visibility:visible;opacity:1;transition:opacity .15s}
.axis{display:flex;justify-content:space-between;font-size:11px;color:var(--faint);margin-top:6px}
.legend{display:flex;flex-wrap:wrap;gap:6px 12px;font-size:11px;color:var(--sub);margin-top:8px}
.legend i{display:inline-block;width:9px;height:9px;border-radius:3px;margin-right:4px;vertical-align:-1px}
.bars{display:flex;gap:3px;height:46px;align-items:flex-end;touch-action:pan-y;cursor:crosshair}
.bars.scrub .bar:not(.sel){filter:opacity(.38) saturate(.6)}
.bar.sel{filter:brightness(1.08)}
.bar{flex:1;height:100%;border-radius:4px;transform-origin:bottom;transform:scaleY(0);transition:background-color .45s,filter .15s}
.btip{position:fixed;left:0;top:0;z-index:20;visibility:hidden;opacity:0;width:max-content;max-width:min(280px,calc(100vw - 24px));background:var(--text);color:var(--card);font-size:12px;line-height:1.45;padding:7px 10px;border-radius:10px;pointer-events:none;box-shadow:0 6px 20px rgba(0,0,0,.18);transition:opacity .15s,visibility 0s .15s}
.btip.on{visibility:visible;opacity:1;transition:opacity .15s}
.btip .t{font-weight:700;white-space:nowrap}.btip .l{white-space:nowrap}.btip .s{font-size:11px;opacity:.7;white-space:nowrap}.btip .w{margin-top:3px;overflow-wrap:anywhere;opacity:.92}
.btip .k{display:inline-block;width:7px;height:7px;border-radius:2px;margin-right:5px;vertical-align:1px}
.fail{display:flex;gap:10px;padding:9px 0;border-top:1px solid var(--line)}
.fail:first-child{border-top:0}
.fail time{font-weight:700;font-size:13px;min-width:58px}
.fail p{margin:0;font-size:13px;overflow-wrap:anywhere}.fail>div{min-width:0;flex:1}.fail small{color:var(--sub);font-size:11px}
.empty{font-size:13px;display:flex;align-items:center;gap:6px}
.toast{position:fixed;left:50%;bottom:calc(env(safe-area-inset-bottom) + 18px);transform:translate(-50%,40px);opacity:0;background:var(--text);color:var(--card);font-size:13px;font-weight:600;padding:8px 14px;border-radius:99px;pointer-events:none;max-width:calc(100vw - 40px);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
`;
  const globals = "const HEX=" + JSON.stringify(HEX) + ";const D0=" + JSON.stringify(d) +
    ";const SEND_URL=" + JSON.stringify(`scriptable:///run/${encodeURIComponent(SEND_SCRIPT)}`) +
    ";const STALE_MIN=" + STALE_MIN + ";const NAME_OVERRIDE=" + JSON.stringify(DEVICE_NAME) + ";";
  return '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no,viewport-fit=cover"><style>' +
    css + '</style></head><body><div id="app"></div><div class="toast" id="toast"></div><script>' + globals +
    "(" + dashMain.toString() + ")();</script></body></html>";
}

// 详情页里运行的代码（作为字符串注入 WebView，所以这里不能引用外部变量）
function dashMain() {
  // ---------- 弹簧（spring）：iOS 同款物理模型 ----------
  // response：大约多久到位（秒）；dampingFraction：阻尼比，<1 会有一点回弹，=1 刚好不回弹
  const REDUCED = matchMedia("(prefers-reduced-motion: reduce)").matches;
  function springFn(response, damping) {
    const w0 = (2 * Math.PI) / response, z = damping;
    if (z < 1) {
      const wd = w0 * Math.sqrt(1 - z * z);
      return t => 1 - Math.exp(-z * w0 * t) * (Math.cos(wd * t) + ((z * w0) / wd) * Math.sin(wd * t));
    }
    return t => 1 - Math.exp(-w0 * t) * (1 + w0 * t);
  }
  const settle = (response, damping) => Math.min(2.5, Math.log(1000) / (Math.max(damping, 0.35) * ((2 * Math.PI) / response)));
  const SPRING = { smooth: [0.55, 1], snappy: [0.4, 0.82], bouncy: [0.5, 0.68] }; // 对应 SwiftUI 的 .smooth / .snappy / .bouncy
  // 把弹簧曲线采样成 CSS linear() 缓动，让纯 CSS 过渡也是弹簧手感
  function cssSpring(name) {
    const [r, z] = SPRING[name], f = springFn(r, z), T = settle(r, z), n = 40;
    const pts = [];
    for (let i = 0; i <= n; i++) pts.push(+f((T * i) / n).toFixed(4));
    pts[n] = 1;
    const ok = window.CSS && CSS.supports && CSS.supports("transition-timing-function", "linear(0, 1)");
    return { ease: ok ? `linear(${pts.join(",")})` : "cubic-bezier(.2,.9,.25,1.05)", dur: Math.round(T * 1000) + "ms" };
  }
  const cs = cssSpring("snappy");
  document.documentElement.style.setProperty("--se", cs.ease);
  document.documentElement.style.setProperty("--sd", cs.dur);

  const running = new Map();
  // 通用补间：from/to 可以是数字或数组（数组里的 null 表示没数据）
  function animate(key, from, to, onUpdate, { spring = "snappy", delay = 0 } = {}) {
    if (running.has(key)) cancelAnimationFrame(running.get(key));
    if (REDUCED) { onUpdate(to, 1); return; }
    const [r, z] = SPRING[spring], f = springFn(r, z), T = settle(r, z);
    let t0 = null;
    const step = now => {
      if (t0 === null) t0 = now + delay;
      const t = Math.max(0, (now - t0) / 1000);
      const p = t >= T ? 1 : f(t);
      if (Array.isArray(to)) {
        onUpdate(to.map((v, i) => {
          const a = from && from[i];
          if (v == null) return p < 0.5 ? (a == null ? null : a) : null;
          if (a == null) return v;           // 新出现的点直接到位（配合整体从底部升起）
          return a + (v - a) * p;
        }), p);
      } else onUpdate(from + (to - from) * p, p);
      if (t < T) running.set(key, requestAnimationFrame(step)); else running.delete(key);
    };
    running.set(key, requestAnimationFrame(step));
  }
  // 元素出现/强调用 Web Animations + 弹簧缓动
  function pop(el, spring = "bouncy", delay = 0) {
    if (!el || REDUCED) return;
    const c = cssSpring(spring);
    el.animate([{ transform: "scale(.86)", opacity: 0.4 }, { transform: "scale(1)", opacity: 1 }],
      { duration: parseInt(c.dur, 10), easing: c.ease, delay, fill: "both" });
  }

  // ---------- 小工具 ----------
  const $ = s => document.querySelector(s);
  const ago = ts => { if (!ts) return "从未"; const m = Math.round((Date.now() - ts) / 6e4); return m < 1 ? "刚刚" : m < 60 ? m + " 分钟前" : m < 1440 ? Math.floor(m / 60) + " 小时前" : Math.floor(m / 1440) + " 天前"; };
  const hhmm = ts => { const d = new Date(ts); return String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0"); };
  const P = {
    bolt: '<path d="M13 2 4 14h7l-1 8 9-12h-7l1-8z" fill="currentColor" stroke="none"/>',
    plug: '<path d="M9 2v5M15 2v5M6 7h12v4a6 6 0 0 1-12 0V7zM12 17v5"/>',
    batt: '<rect x="2" y="7" width="17" height="10" rx="2.5"/><path d="M22 10.5v3"/><rect x="4.5" y="9.5" width="7" height="5" rx="1" fill="currentColor" stroke="none"/>',
    full: '<rect x="2" y="7" width="17" height="10" rx="2.5"/><path d="M22 10.5v3"/><rect x="4.5" y="9.5" width="12" height="5" rx="1" fill="currentColor" stroke="none"/>',
    send: '<path d="M22 2 11 13"/><path d="M22 2 15 22l-4-9-9-4z"/>',
    alert: '<path d="M12 3 2 20.5h20z"/><path d="M12 10v4.5M12 17.5h.01"/>',
    refresh: '<path d="M20.5 12a8.5 8.5 0 1 1-2.6-6.1L20.5 8"/><path d="M20.5 3v5h-5"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    check: '<circle cx="12" cy="12" r="9"/><path d="m8 12.5 2.8 2.8L16.5 9"/>',
    xoct: '<path d="M8 2.5h8l5.5 5.5v8L16 21.5H8L2.5 16V8z"/><path d="m9 9 6 6M15 9l-6 6"/>',
    phone: '<rect x="6" y="2" width="12" height="20" rx="2.5"/><path d="M3 3l18 18"/>',
    key: '<circle cx="7.5" cy="15.5" r="4.5"/><path d="m10.7 12.3 9.3-9.3M16.5 6.5l3 3"/>',
    thermo: '<path d="M14 14.8V4.5a2 2 0 1 0-4 0v10.3a4 4 0 1 0 4 0z"/>',
    sim: '<path d="M6 2h8l4 4v16H6z"/><rect x="9" y="11" width="6" height="7" rx="1"/>',
    device: '<rect x="6" y="2" width="12" height="20" rx="2.5"/><path d="M11 18h2"/>',
  };
  const I = n => '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + P[n] + "</svg>";
  const FI = { gateway: "xoct", iphone: "phone", config: "key", api: "alert" };
  const KIND = { gateway: "网关侧", iphone: "iPhone 侧", config: "配置", api: "服务端" };

  function judge(d) {
    const g = d.gateway || {}, hs = d.hours || [];
    const ok = hs.reduce((a, h) => a + h.ok, 0), fail = hs.reduce((a, h) => a + h.fail, 0);
    const lat = hs.map(h => h.ms).filter(Boolean).sort((a, b) => a - b);
    const b = { avail: ok + fail ? Math.round((ok / (ok + fail)) * 1000) / 10 : null, ok, fail, p50: lat.length ? lat[Math.floor(lat.length / 2)] : null };
    if (d._bridgeDown) return { ...b, label: "无数据", c: HEX.warn, reason: "读不到 Surge 的状态桥（Surge 没开？）" };
    if (!g.ts) return { ...b, label: "无数据", c: HEX.warn, reason: "还没有检查记录，先在 Surge 运行「短信网关-手动检查」" };
    if (!g.ok && g.kind === "iphone") return { ...b, label: "未连通", c: HEX.phone, reason: g.reason };
    if (!g.ok && (g.kind === "config" || g.kind === "api")) return { ...b, label: "配置错误", c: HEX.bad, reason: g.reason || g.err };
    if (!g.ok) return { ...b, label: "离线", c: HEX.bad, reason: (g.reason || g.err) + " · 上次在线 " + ago(g.lastOk) };
    if (Date.now() - g.ts > STALE_MIN * 6e4) return { ...b, label: "数据过期", c: HEX.warn, reason: "数据是 " + ago(g.ts) + " 的" };
    return { ...b, label: "在线", c: HEX.ok, reason: null };
  }
  function bstate(g, stale) {
    if (stale) return { i: "clock", t: "上次数据", c: "var(--faint)", note: "连不上，这是最后一次成功读到的电量" };
    const st = g.status || "", l = g.level;
    if (g.onPower && /满/.test(st)) return { i: "full", t: "已充满", c: HEX.ok };
    if (g.onPower && /未充电|不充电/.test(st)) return { i: "plug", t: "暂停充电", c: HEX.ok, note: "已接电源但暂停充电（通常是充电上限保护在起作用）" };
    if (g.onPower) return { i: "bolt", t: "充电中", c: HEX.ok };
    if (l != null && l <= 20) return { i: "batt", t: "电量低", c: HEX.warn, note: "电量低且没接电源" };
    return { i: "batt", t: "用电池", c: "var(--sub)" };
  }
  const hourColor = h => { const n = h.ok + h.fail; if (!n) return h.iphone ? HEX.phone : "rgba(142,142,147,.28)"; const r = h.ok / n; return r >= 0.999 ? HEX.ok : r >= 0.5 ? HEX.warn : HEX.bad; };
  const devName = d => NAME_OVERRIDE || ((d.gateway || {}).device || {}).name || "网关设备";

  // ---------- 电量曲线：重采样到固定网格，便于形变 ----------
  const W = 340, H = 130, N = 97;
  const Y = v => H - 4 - (v / 100) * (H - 8);
  const X = i => (i / (N - 1)) * (W - 8);
  function sample(points, now) {
    const t0 = now - 864e5, pts = (points || []).filter(p => p[0] >= t0 - 36e5).sort((a, b) => a[0] - b[0]);
    const vals = [], chg = [];
    for (let i = 0; i < N; i++) {
      const t = t0 + (i / (N - 1)) * 864e5;
      let k = pts.findIndex(p => p[0] >= t);
      if (k === -1) { // 比最后一个点还新：最后一点在 20 分钟内就延续
        const L = pts[pts.length - 1];
        if (L && t - L[0] < 12e5) { vals.push(L[1]); chg.push(!!L[2]); } else { vals.push(null); chg.push(false); }
        continue;
      }
      const b = pts[k], a = pts[k - 1];
      if (!a) { vals.push(b[0] - t < 12e5 ? b[1] : null); chg.push(!!b[2]); continue; }
      if (b[0] - a[0] > 24e5) { vals.push(null); chg.push(false); continue; } // 间隔超过 40 分钟 = 断线
      const f = (t - a[0]) / (b[0] - a[0]);
      vals.push(a[1] + (b[1] - a[1]) * f); chg.push(!!a[2]);
    }
    return { vals, chg };
  }
  // 按充放电状态切成若干段，每段画自己的线和下方填充；相邻两段共用交界点，填充没有缝
  function paths(vals, chg) {
    const out = { areaD: "", areaC: "", lineD: "", lineC: "", last: null };
    let run = [], state = null;
    const flush = () => {
      if (run.length > 1) {
        const k = state ? "C" : "D", pts = run.map(p => p[0] + " " + p[1]).join("L");
        out["line" + k] += "M" + pts;
        out["area" + k] += `M${run[0][0]} ${H}L${pts}L${run[run.length - 1][0]} ${H}Z`;
      }
      run = [];
    };
    for (let i = 0; i < N; i++) {
      const v = vals[i];
      if (v == null) { flush(); state = null; continue; }
      const pt = [X(i).toFixed(1), Y(v).toFixed(1)];
      if (!run.length) { run = [pt]; state = !!chg[i]; }
      else {
        const seg = !!chg[i - 1];            // (i-1 → i) 这一小段的状态取起点的状态
        if (seg !== state) { const joint = run[run.length - 1]; flush(); run = [joint]; state = seg; }
        run.push(pt);
      }
      out.last = i;
    }
    flush();
    return out;
  }
  let curve = null;           // 当前显示的曲线数值
  function drawCurve(vals, chg) {
    const p = paths(vals, chg);
    for (const id of ["areaD", "areaC", "lineD", "lineC"]) $("#b" + id).setAttribute("d", p[id] || "M0 0");
    const dot = $("#bdot"), halo = $("#bhalo");
    if (p.last != null) {
      const x = X(p.last), y = Y(vals[p.last]), c = chg[p.last] ? HEX.chg : HEX.dis;
      [dot, halo].forEach(e => { e.setAttribute("cx", x); e.setAttribute("cy", y); e.style.opacity = 1; });
      dot.setAttribute("stroke", c); halo.setAttribute("fill", c);
    } else [dot, halo].forEach(e => (e.style.opacity = 0));
  }

  // ---------- 骨架（只建一次，之后只改数值，才能做形变） ----------
  $("#app").innerHTML = `
<div class="top"><div style="min-width:0"><h1 id="name"></h1><div class="sub" id="devsub"></div></div></div>
<div class="card"><div class="hero"><div class="ring">
  <svg width="116" height="116" viewBox="0 0 116 116"><circle cx="58" cy="58" r="51" fill="none" stroke="var(--line)" stroke-width="9"/>
  <circle id="ringc" cx="58" cy="58" r="51" fill="none" stroke-width="9" stroke-linecap="round" style="transition:stroke .4s"/></svg>
  <div class="val"><div class="num" id="num">—</div><div class="unit lab" id="unit"></div></div></div>
  <div style="min-width:0"><span class="chip" id="chip"><span class="dot"></span><span id="chipt"></span></span>
  <div class="meta" id="meta1"></div><div class="meta" id="meta2"></div></div></div>
  <div class="collapse" id="notec"><div><div class="note" id="note"></div></div></div>
  <div class="collapse" id="reasonc"><div><div class="reason" id="reason"></div></div></div>
  <div class="stats"><div class="stat"><b><span id="sAvail">—</span><small>%</small></b><span>24h 可用率</span></div>
  <div class="stat"><b><span id="sLat">—</span><small>ms</small></b><span>延迟中位数</span></div>
  <div class="stat"><b id="sFail">0</b><span>失败时段</span></div></div>
  <div class="btns"><a class="btn" id="refresh">${I("refresh")}<span>立即检查</span></a><a class="btn primary" href="${SEND_URL}">${I("send")}发短信</a></div></div>
<div class="card"><h2>电量 · 24 小时（手指拖动查看）</h2><div class="chart" id="bchart"><div class="tip" id="tip"></div>
  <svg viewBox="0 0 ${W} ${H}" id="bsvg"><defs>${[["gD", HEX.dis], ["gC", HEX.chg]].map(([id, c]) => `<linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c}" stop-opacity=".30"/><stop offset=".65" stop-color="${c}" stop-opacity=".08"/><stop offset="1" stop-color="${c}" stop-opacity="0"/></linearGradient>`).join("")}</defs>
  ${[20, 50, 80].map(v => `<line x1="0" x2="${W}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(--line)" stroke-dasharray="3 4"/><text x="2" y="${Y(v) - 3}" font-size="9" fill="var(--faint)">${v}%</text>`).join("")}
  <path id="bareaD" fill="url(#gD)"/><path id="bareaC" fill="url(#gC)"/>
  <path id="blineD" fill="none" stroke="${HEX.dis}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
  <path id="blineC" fill="none" stroke="${HEX.chg}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
  <circle id="bhalo" r="9" opacity=".22"><animate attributeName="r" values="6;11;6" dur="2s" repeatCount="indefinite"/></circle>
  <circle id="bdot" r="4" fill="#fff" stroke-width="2.5"/>
  <line id="cursor" y1="0" y2="${H}" stroke="var(--sub)" stroke-width="1" opacity="0"/><circle id="cdot" r="4" fill="var(--text)" opacity="0"/></svg></div>
  <div class="axis"><span>24 小时前</span><span>12 小时前</span><span>现在</span></div>
  <div class="legend"><span><i style="background:${HEX.dis}"></i>用电池</span><span><i style="background:${HEX.chg}"></i>充电</span><span>中间空白 = 当时连不上</span></div></div>
<div class="card"><h2>连接成功率 · 每小时（拖动查看原因）</h2><div class="bars" id="ubars">${'<div class="bar"></div>'.repeat(24)}</div><div class="axis"><span>24 小时前</span><span>现在</span></div>
  <div class="legend"><span><i style="background:${HEX.ok}"></i>全部成功</span><span><i style="background:${HEX.warn}"></i>有失败</span><span><i style="background:${HEX.bad}"></i>大部分失败</span><span><i style="background:${HEX.phone}"></i>iPhone 侧未连通</span><span><i style="background:rgba(142,142,147,.35)"></i>没数据</span></div></div>
<div class="card"><h2>响应延迟 · 每小时中位数（拖动查看）</h2><div class="bars" id="lbars" style="height:56px">${'<div class="bar"></div>'.repeat(24)}</div><div class="axis"><span>24 小时前</span><span id="lmax"></span><span>现在</span></div></div>
<div class="card"><h2>最近失败</h2><div id="fails"></div></div>
<div class="btip" id="utip"></div><div class="btip" id="ltip"></div>`;

  // 卡片依次弹入
  const cardSpring = cssSpring("smooth");
  document.querySelectorAll(".card").forEach((c, i) => {
    c.style.transition = `opacity ${cardSpring.dur} ${cardSpring.ease} ${i * 60}ms, transform ${cardSpring.dur} ${cardSpring.ease} ${i * 60}ms`;
    requestAnimationFrame(() => requestAnimationFrame(() => c.classList.add("in")));
  });

  // ---------- 用新数据更新（数据变化时做形变动画） ----------
  let D = null, ringVal = 0, numVal = 0, statVals = { a: 0, l: 0, f: 0 }, barVals = new Array(24).fill(0), lastLabel = null;
  const RC = 2 * Math.PI * 51;
  function setCollapse(id, html, open) { const c = $("#" + id); if (open) c.firstElementChild.firstElementChild.innerHTML = html; c.classList.toggle("open", open); }

  function update(d, first) {
    const prevD = D; D = d;
    const g = d.gateway || {}, s = judge(d), stale = !g.ok || !!d._bridgeDown, bs = bstate(g, stale);
    // 标题：设备名 + SIM / 版本
    $("#name").textContent = devName(d);
    const dev = g.device || {};
    const simText = (dev.sims || []).map(x => {
      const mark = x.slot === 1 ? dev.sim1 : dev.sim2;
      return `<span class="lab">${I("sim")}SIM${x.slot} ${[mark, x.carrier].filter(Boolean).join(" · ") || ""}</span>`;
    }).join("");
    $("#devsub").innerHTML = simText + (dev.version ? `<span class="lab">${I("device")}SmsForwarder ${dev.version}</span>` : "");

    // 状态标签：变化时弹一下
    $("#chipt").textContent = s.label;
    const chip = $("#chip");
    chip.style.color = s.c; chip.style.background = `color-mix(in srgb, ${s.c} 15%, transparent)`;
    if (lastLabel !== null && lastLabel !== s.label) pop(chip, "bouncy");
    lastLabel = s.label;

    // 圆环 + 数字：从旧值弹到新值
    const lvl = g.level == null ? 0 : g.level;
    const ringColor = stale ? "rgba(142,142,147,.55)" : g.onPower ? HEX.ok : lvl <= 20 ? HEX.warn : HEX.batt;
    const rc = $("#ringc"); rc.setAttribute("stroke", ringColor); rc.setAttribute("stroke-dasharray", RC);
    animate("ring", ringVal, lvl / 100, v => { ringVal = v; rc.setAttribute("stroke-dashoffset", RC * (1 - Math.max(0, Math.min(1.02, v)))); }, { spring: first ? "smooth" : "bouncy" });
    if (g.level == null) $("#num").textContent = "—";
    else animate("num", numVal, g.level, v => { numVal = v; $("#num").textContent = Math.round(Math.max(0, Math.min(100, v))); }, { spring: "smooth" });
    $("#num").style.color = stale ? "var(--faint)" : "var(--text)";
    const unit = $("#unit"); unit.style.color = bs.c; unit.innerHTML = I(bs.i) + bs.t;

    $("#meta1").innerHTML = [g.temp != null ? `<span class="lab">${I("thermo")}电池 ${g.temp}℃</span>` : "", g.plugged ? `<span class="lab">${I("plug")}${g.plugged}</span>` : ""].join("");
    $("#meta2").innerHTML = `<span class="lab">${I("clock")}检查于 ${ago(g.ts)}${g.retried ? "（重试后成功）" : ""}</span>`;
    setCollapse("notec", I(bs.i) + "<span>" + (bs.note || "") + "</span>", !!bs.note && !s.reason);
    const rs = $("#reason"); rs.style.color = s.c; rs.style.background = `color-mix(in srgb, ${s.c} 12%, transparent)`;
    setCollapse("reasonc", I("alert") + "<span>" + (s.reason || "") + "</span>", !!s.reason);

    // 统计数字滚动
    animate("sa", statVals.a, s.avail ?? 0, v => { statVals.a = v; $("#sAvail").textContent = s.avail == null ? "—" : v.toFixed(1); }, { spring: "smooth" });
    animate("sl", statVals.l, s.p50 ?? 0, v => { statVals.l = v; $("#sLat").textContent = s.p50 == null ? "—" : Math.round(v); }, { spring: "smooth" });
    animate("sf", statVals.f, s.fail, v => { statVals.f = v; $("#sFail").textContent = Math.round(v); }, { spring: "smooth" });

    // 电量折线：路径形变
    const now = Date.now();
    const nw = sample(d.battery, now);
    const from = curve || nw.vals.map(v => (v == null ? null : 0)); // 第一次：从底部升起
    animate("curve", from, nw.vals, v => { curve = v; drawCurve(v, nw.chg); }, { spring: first ? "smooth" : "snappy" });

    // 成功率柱：颜色渐变 + 有变化的柱子弹一下；延迟柱：高度弹簧
    const hs = (d.hours || []).slice(-24);
    const ub = document.querySelectorAll("#ubars .bar");
    const prevH = prevD ? (prevD.hours || []).slice(-24) : [];
    hs.forEach((h, i) => {
      const el = ub[i]; if (!el) return;
      const col = hourColor(h); const changed = !prevH[i] || hourColor(prevH[i]) !== col;
      el.style.background = col;
      if (first) animate("ub" + i, 0, 1, v => (el.style.transform = `scaleY(${Math.max(0, v)})`), { spring: "bouncy", delay: i * 22 });
      else if (changed) animate("ub" + i, 0.35, 1, v => (el.style.transform = `scaleY(${v})`), { spring: "bouncy" });
    });
    const maxMs = Math.max(200, ...hs.map(h => h.ms || 0));
    $("#lmax").textContent = "最高 " + maxMs + "ms";
    document.querySelectorAll("#lbars .bar").forEach((el, i) => {
      const h = hs[i] || {}, target = h.ms ? Math.max(0.06, h.ms / maxMs) : 0;
      el.style.background = HEX.lat; el.style.opacity = h.ms ? 0.45 + 0.55 * (h.ms / maxMs) : 0;
      animate("lb" + i, barVals[i], target, v => { barVals[i] = v; el.style.transform = `scaleY(${Math.max(0, v)})`; }, { spring: "bouncy", delay: first ? i * 22 : 0 });
    });

    // 最近失败：逐条弹入
    const fl = d.failures || [];
    $("#fails").innerHTML = fl.length
      ? fl.map(f => `<div class="fail"><time class="lab" style="color:${f.kind === "iphone" ? HEX.phone : HEX.bad}">${I(FI[f.kind] || "xoct")}${hhmm(f.ts)}</time><div><p>${f.reason}</p><small>${KIND[f.kind] || ""} · ${ago(f.ts)}</small></div></div>`).join("")
      : `<div class="empty" style="color:${HEX.ok}">${I("check")}最近 48 小时没有失败</div>`;
    if (!first) document.querySelectorAll("#fails > *").forEach((el, i) => pop(el, "smooth", i * 40));
  }

  // ---------- 触摸查看电量 ----------
  const box = $("#bchart"), svg = $("#bsvg"), tip = $("#tip");
  const move = e => {
    const t0 = Date.now() - 864e5;
    const pts = ((D && D.battery) || []).filter(p => p[0] >= t0 - 18e5).sort((a, b) => a[0] - b[0]);
    if (pts.length < 2) return;
    const r = svg.getBoundingClientRect(), br = box.getBoundingClientRect();
    const cx = e.touches ? e.touches[0].clientX : e.clientX;
    const x = Math.max(0, Math.min(1, (cx - r.left) / r.width));
    const t = t0 + x * 864e5;
    let best = pts[0];
    for (const p of pts) if (Math.abs(p[0] - t) < Math.abs(best[0] - t)) best = p;
    const bx = Math.max(0, Math.min(W - 8, ((best[0] - t0) / 864e5) * (W - 8))), by = Y(best[1]);
    $("#cursor").setAttribute("x1", bx); $("#cursor").setAttribute("x2", bx); $("#cursor").setAttribute("opacity", 0.5);
    $("#cdot").setAttribute("cx", bx); $("#cdot").setAttribute("cy", by); $("#cdot").setAttribute("opacity", 1);
    tip.innerHTML = hhmm(best[0]) + " · " + Math.round(best[1]) + "%" + (best[2] ? ` <span class="lab" style="color:${HEX.ok}">${I("bolt")}充电</span>` : "");
    // 提示框跟着点走，但永远夹在图表范围内：靠右时整体往左让，靠上时放到点的下方
    const px = (bx / W) * r.width + (r.left - br.left), py = (by / H) * r.height + (r.top - br.top);
    const tw = tip.offsetWidth, th = tip.offsetHeight, gap = 10;
    const left = Math.max(0, Math.min(br.width - tw, px - tw / 2));
    let top = py - th - gap;
    if (top < 0) top = Math.min(br.height - th, py + gap);
    tip.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
    tip.classList.add("on");
    if (e.cancelable) e.preventDefault();
  };
  const end = () => { tip.classList.remove("on"); $("#cursor").setAttribute("opacity", 0); $("#cdot").setAttribute("opacity", 0); };
  box.addEventListener("touchstart", move, { passive: false });
  box.addEventListener("touchmove", move, { passive: false });
  box.addEventListener("touchend", end);
  box.addEventListener("touchcancel", end);
  box.addEventListener("mousemove", move);
  box.addEventListener("mouseleave", end);

  // ---------- 柱状图拖动查看 ----------
  const hourRange = t => hhmm(t) + "–" + hhmm(t + 36e5);
  function barScrub(boxSel, tipSel, html) {
    const box = $(boxSel), tip = $(tipSel), bars = [...box.querySelectorAll(".bar")];
    let sel = -1;
    const move = e => {
      const hs = ((D && D.hours) || []).slice(-24);
      const r = box.getBoundingClientRect(), cx = e.touches ? e.touches[0].clientX : e.clientX;
      const i = Math.max(0, Math.min(bars.length - 1, Math.floor(((cx - r.left) / r.width) * bars.length)));
      if (!hs[i]) return;
      if (i !== sel) { bars.forEach((b, k) => b.classList.toggle("sel", k === i)); sel = i; tip.innerHTML = html(hs[i]); }
      box.classList.add("scrub");
      // 提示框浮在页面上方（像 iOS 图表那样可以盖住标题），以选中的柱子为中心，始终留在屏幕内；
      // 柱子上方放不下就放到下方，永远不挡住手指下的柱子
      const br = bars[i].getBoundingClientRect(), pad = 10;
      const tw = tip.offsetWidth, th = tip.offsetHeight;
      const left = Math.max(pad, Math.min(innerWidth - tw - pad, br.left + br.width / 2 - tw / 2));
      let top = r.top - th - 10;
      if (top < pad) top = Math.min(innerHeight - th - pad, r.bottom + 10);
      tip.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
      tip.classList.add("on");
    };
    const end = () => { tip.classList.remove("on"); box.classList.remove("scrub"); bars.forEach(b => b.classList.remove("sel")); sel = -1; };
    box.addEventListener("touchstart", move, { passive: true });
    box.addEventListener("touchmove", move, { passive: true });
    box.addEventListener("touchend", end);
    box.addEventListener("touchcancel", end);
    box.addEventListener("mousemove", move);
    box.addEventListener("mouseleave", end);
  }
  const esc = t => String(t).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  barScrub("#ubars", "#utip", h => {
    const head = `<div class="t"><span class="k" style="background:${hourColor(h)}"></span>${hourRange(h.t)}</div>`;
    if (!h.n) return head + `<div class="l">这一小时没有检查记录</div>`;
    const main = [];
    if (h.ok + h.fail) main.push(`成功 ${h.ok} · 失败 ${h.fail}`);
    if (h.iphone) main.push(`iPhone 侧 ${h.iphone}`);
    const sub = ["按 10 分钟计"];
    if (h.checks) sub.push(`共检查 ${h.checks} 次`);
    if (h.retry) sub.push(`重试成功 ${h.retry}`);
    let out = head + `<div class="l">${main.join(" · ")}</div><div class="s">${sub.join(" · ")}</div>`;
    if (h.why) out += `<div class="w">原因：${esc(h.why)}</div>`;
    else if (!h.ok && !h.fail && h.iphone) out += `<div class="w">iPhone 没连上网络，不算网关失败</div>`;
    return out;
  });
  barScrub("#lbars", "#ltip", h => {
    const head = `<div class="t">${hourRange(h.t)}</div>`;
    if (!h.ms) return head + `<div class="l">这一小时没有成功的检查</div>`;
    return head + `<div class="l">中位 ${h.ms} ms${h.checks ? ` · 检查 ${h.checks} 次` : ""}</div>`;
  });

  // ---------- 刷新 ----------
  function toast(text) {
    const t = $("#toast"); t.textContent = text;
    const c = cssSpring("snappy");
    t.animate([{ transform: "translate(-50%,40px)", opacity: 0 }, { transform: "translate(-50%,0)", opacity: 1, offset: 0.25 }, { transform: "translate(-50%,0)", opacity: 1, offset: 0.85 }, { transform: "translate(-50%,20px)", opacity: 0 }],
      { duration: 1800, easing: "ease-out" });
  }
  $("#refresh").onclick = () => {
    const b = $("#refresh");
    if (b.classList.contains("busy")) return;           // 检查中再点不重复发起
    b.classList.add("busy"); b.querySelector("span").textContent = "检查中…";
    location.href = "smsf://refresh";
  };
  // Scriptable 拿到新数据后调用这里
  const resetBtn = () => { const b = $("#refresh"); b.classList.remove("busy"); b.querySelector("span").textContent = "立即检查"; };
  window.applyData = (nd, manual) => {
    if (!nd) { if (manual) { resetBtn(); toast("读取失败，稍后再试"); } return; }
    const changed = JSON.stringify(nd.gateway) !== JSON.stringify(D && D.gateway);
    update(nd, false);
    if (manual) { resetBtn(); toast(nd.throttled ? "刚刚检查过，显示的是最新结果" : changed ? "已更新" : "没有变化"); }
  };
  // 打开期间每分钟自动取一次（不强制检查，Surge 数据超过 5 分钟才会现场检查）
  setInterval(() => { location.href = "smsf://poll"; }, 60000);

  update(D0, true);
}

async function showDashboard(d) {
  const wv = new WebView();
  wv.shouldAllowRequest = req => {
    const url = req.url || "";
    if (url.startsWith("smsf://refresh") || url.startsWith("smsf://poll")) {
      const manual = url.startsWith("smsf://refresh");
      load(manual).then(nd => wv.evaluateJavaScript(`applyData(${JSON.stringify(nd)}, ${manual})`, false))
        .catch(() => wv.evaluateJavaScript(`applyData(null, ${manual})`, false).catch(() => {}));
      return false;
    }
    if (url.startsWith("scriptable://")) { Safari.open(url); return false; }
    return true;
  };
  await wv.loadHTML(dashboardHTML(d));
  await wv.present(true);
}

// ======================= 入口 =======================
if (config.runsInWidget) {
  const d = await load(false);
  Script.setWidget(buildWidget(d, config.widgetFamily || "medium"));
} else if (config.runsInApp) {
  await showDashboard(await load(false));
} else {
  const d = await load(false);
  await buildWidget(d, "medium").presentMedium();
}
Script.complete();
