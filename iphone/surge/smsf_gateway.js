/**
 * 短信网关（SmsForwarder）—— Surge 脚本 v2.5
 *   v2.5：网关地址、探测地址也改从 argument 读取（server=...、probe=...），脚本里不再有任何个人地址
 *   v2.4：可用率按 10 分钟时段统计（连续点「立即检查」不会刷高可用率）；30 秒内重复的强制检查直接返回上次结果；
 *         每小时数据带上检查次数和失败原因，详情页可以拖动查看
 *   v2.3：密钥不再写在本文件里，改从 Surge 配置的 argument 读取（sm4Key=...），并记进 $persistentStore；
 *         这样本文件可以放进 git，更新覆盖时也不用重填密钥
 *   v2.2：读取设备名称、SIM 备注，供小组件做标题
 * 一个文件，按 argument 的 action 分工：
 *   action=check     定时心跳：查网关电量，异常/恢复时通知，结果写入 $persistentStore
 *   action=test      手动检查：同 check，但无论结果都通知一次（附最近 24 小时统计）
 *   action=panel     Surge 面板：检查并显示状态
 *   action=bridge    状态桥：拦截 http://smsf-bridge.example.com/status（地址在 Surge 配置的 pattern 里）给 Scriptable 小组件；
 *                    数据超过 bridgeRefreshMin 分钟会先现场检查一次再返回；带 ?force=1 时立即检查
 *                    返回 24 小时电量曲线、每小时可用率和延迟、最近失败原因，供小组件画图
 *   action=keepalive 保号：按 CONFIG.keepalive 列表发短信（默认空列表，不发任何东西）
 *
 * v2 相对 v1：
 *   · 失败先等几秒重试一次（iPhone 刚从休眠醒来时 Tailscale 隧道需要时间重建）
 *   · 同时探测另一个地址，区分「iPhone 这边没连上网络 / Tailscale」和「网关真的挂了」，前者不报警
 *   · 按「连续失败多少分钟」报警，而不是按次数；网关侧问题才计入
 *   · 记录最近一天的每次检查（成功/失败类型/延迟），面板和小组件显示可用率，方便定位问题
 *
 * 前置：SmsForwarder「主动控制 · 服务端」打开「远程查电量」
 *
 * 个人设置都放在 Surge 配置「短信网关-心跳」那一行的 argument 里，不写进本文件：
 *   argument=action=check&server=http://网关地址:5000&sm4Key=32位十六进制密钥&probe=http://探测地址/
 * 第一次运行后记进 $persistentStore，面板、状态桥等其他几行自动共用。
 */

const CONFIG = {
  // 网关地址：在 argument 里传 server=http://网关的 Tailscale / VPN / 局域网地址:5000
  server: "",
  mode: "sm4",                           // 与服务端「安全措施」一致："sm4" 或 "sign"
  // 密钥不要写在这里：在 Surge 配置「短信网关-心跳」那一行的 argument 里加 &sm4Key=你的密钥
  // 第一次运行后会记进 $persistentStore，其他几行（面板、状态桥）自动共用
  sm4Key: "",
  signKey: "",                           // mode=sign 时才用，同样用 argument 传 signKey=...
  timeout: 12,                           // 单次请求超时（秒）
  retryDelay: 4,                         // 第一次失败后等几秒再试一次
  // 探测地址：网关连不上时再访问它，判断是不是 iPhone 这边的问题。返回任何 HTTP 状态码都算通。
  // 在 argument 里传 probe=...，最好是和网关同一网络里一直在线的机器（tailnet 上另一台机器，只用家里 Wi-Fi 时填路由器）。
  // 没传时用苹果的联网检测地址，只能分辨「iPhone 完全没网」
  probeUrl: "http://captive.apple.com/hotspot-detect.html",
  alertAfterMin: 15,                     // 网关侧连续失败超过多少分钟才报离线
  lowBattery: 20,                        // 未接电源且电量 ≤ 此值时报警
  highTemp: 45,                          // 电池温度 ≥ 此值（℃）时报警
  bridgeRefreshMin: 5,                   // 小组件来取数据时，数据超过几分钟就先现场检查
  forceMinGapSec: 30,                    // 「立即检查」的最小间隔（秒），更频繁的点击直接返回上次结果
  slotMin: 10,                           // 可用率按多少分钟一个时段统计；每个时段只算一次（取时段内最后一次结果）
  historyHours: 26,                      // 保留多久的检查记录
  // 保号短信：每项 {sim: 卡槽, to: 号码, text: 内容}。先确认运营商的保号规则再填，留空则不发
  keepalive: [
    // { sim: 1, to: "10086", text: "CXLL" },
  ],
  // 状态桥额外开放给 Scriptable 的 $persistentStore 键（只放结果摘要，绝不要放 Cookie/Token）
  bridgeKeys: [],
};

const STORE_KEY = "smsf_gw_status";

// 密钥来源：argument（Surge 配置里，不进 git）→ $persistentStore（上次记下的）→ CONFIG（不推荐）
function loadSecret(name) {
  const storeKey = "smsf_secret_" + name;
  const fromArg = parseArgs()[name];
  if (fromArg) {
    if ($persistentStore.read(storeKey) !== fromArg) $persistentStore.write(fromArg, storeKey);
    return fromArg;
  }
  return $persistentStore.read(storeKey) || CONFIG[name];
}
CONFIG.sm4Key = loadSecret("sm4Key");
// 地址类设置：同样从 argument 读取并记住（存储键与密钥分开）
function loadSetting(name, fallback) {
  const storeKey = "smsf_setting_" + name;
  const fromArg = parseArgs()[name];
  if (fromArg) {
    if ($persistentStore.read(storeKey) !== fromArg) $persistentStore.write(fromArg, storeKey);
    return fromArg;
  }
  return $persistentStore.read(storeKey) || fallback;
}
CONFIG.server = loadSetting("server", CONFIG.server).replace(/\/+$/, "");
CONFIG.probeUrl = loadSetting("probe", CONFIG.probeUrl);
CONFIG.signKey = loadSecret("signKey");
// ======================= 工具函数 =======================
function utf8Encode(str) {
  return Array.from(unescape(encodeURIComponent(str)), c => c.charCodeAt(0));
}
function utf8Decode(bytes) {
  return decodeURIComponent(escape(String.fromCharCode.apply(null, bytes)));
}
function hexToBytes(hex) {
  const clean = hex.replace(/\s+/g, "");
  if (!/^[0-9a-fA-F]*$/.test(clean) || clean.length % 2) throw new Error("不是合法的十六进制");
  const out = [];
  for (let i = 0; i < clean.length; i += 2) out.push(parseInt(clean.substr(i, 2), 16));
  return out;
}
function bytesToHex(bytes) {
  return bytes.map(b => (b < 16 ? "0" : "") + b.toString(16)).join("").toUpperCase();
}

// ======================= SM4-CBC-PKCS7（与 SmsForwarder 的 SM4Crypt 一致） =======================
const SM4_IV = [3, 5, 6, 9, 6, 9, 5, 9, 3, 5, 6, 9, 6, 9, 5, 9]; // SmsForwarder 固定 IV
const SBOX = [
  0xd6, 0x90, 0xe9, 0xfe, 0xcc, 0xe1, 0x3d, 0xb7, 0x16, 0xb6, 0x14, 0xc2, 0x28, 0xfb, 0x2c, 0x05,
  0x2b, 0x67, 0x9a, 0x76, 0x2a, 0xbe, 0x04, 0xc3, 0xaa, 0x44, 0x13, 0x26, 0x49, 0x86, 0x06, 0x99,
  0x9c, 0x42, 0x50, 0xf4, 0x91, 0xef, 0x98, 0x7a, 0x33, 0x54, 0x0b, 0x43, 0xed, 0xcf, 0xac, 0x62,
  0xe4, 0xb3, 0x1c, 0xa9, 0xc9, 0x08, 0xe8, 0x95, 0x80, 0xdf, 0x94, 0xfa, 0x75, 0x8f, 0x3f, 0xa6,
  0x47, 0x07, 0xa7, 0xfc, 0xf3, 0x73, 0x17, 0xba, 0x83, 0x59, 0x3c, 0x19, 0xe6, 0x85, 0x4f, 0xa8,
  0x68, 0x6b, 0x81, 0xb2, 0x71, 0x64, 0xda, 0x8b, 0xf8, 0xeb, 0x0f, 0x4b, 0x70, 0x56, 0x9d, 0x35,
  0x1e, 0x24, 0x0e, 0x5e, 0x63, 0x58, 0xd1, 0xa2, 0x25, 0x22, 0x7c, 0x3b, 0x01, 0x21, 0x78, 0x87,
  0xd4, 0x00, 0x46, 0x57, 0x9f, 0xd3, 0x27, 0x52, 0x4c, 0x36, 0x02, 0xe7, 0xa0, 0xc4, 0xc8, 0x9e,
  0xea, 0xbf, 0x8a, 0xd2, 0x40, 0xc7, 0x38, 0xb5, 0xa3, 0xf7, 0xf2, 0xce, 0xf9, 0x61, 0x15, 0xa1,
  0xe0, 0xae, 0x5d, 0xa4, 0x9b, 0x34, 0x1a, 0x55, 0xad, 0x93, 0x32, 0x30, 0xf5, 0x8c, 0xb1, 0xe3,
  0x1d, 0xf6, 0xe2, 0x2e, 0x82, 0x66, 0xca, 0x60, 0xc0, 0x29, 0x23, 0xab, 0x0d, 0x53, 0x4e, 0x6f,
  0xd5, 0xdb, 0x37, 0x45, 0xde, 0xfd, 0x8e, 0x2f, 0x03, 0xff, 0x6a, 0x72, 0x6d, 0x6c, 0x5b, 0x51,
  0x8d, 0x1b, 0xaf, 0x92, 0xbb, 0xdd, 0xbc, 0x7f, 0x11, 0xd9, 0x5c, 0x41, 0x1f, 0x10, 0x5a, 0xd8,
  0x0a, 0xc1, 0x31, 0x88, 0xa5, 0xcd, 0x7b, 0xbd, 0x2d, 0x74, 0xd0, 0x12, 0xb8, 0xe5, 0xb4, 0xb0,
  0x89, 0x69, 0x97, 0x4a, 0x0c, 0x96, 0x77, 0x7e, 0x65, 0xb9, 0xf1, 0x09, 0xc5, 0x6e, 0xc6, 0x84,
  0x18, 0xf0, 0x7d, 0xec, 0x3a, 0xdc, 0x4d, 0x20, 0x79, 0xee, 0x5f, 0x3e, 0xd7, 0xcb, 0x39, 0x48,
];
const FK = [0xa3b1bac6, 0x56aa3350, 0x677d9197, 0xb27022dc];
const CK = [];
for (let i = 0; i < 32; i++) {
  let v = 0;
  for (let j = 0; j < 4; j++) v = (v << 8) | (((4 * i + j) * 7) & 0xff);
  CK.push(v >>> 0);
}
const rotl = (x, n) => ((x << n) | (x >>> (32 - n))) >>> 0;
const tau = a =>
  ((SBOX[(a >>> 24) & 0xff] << 24) | (SBOX[(a >>> 16) & 0xff] << 16) | (SBOX[(a >>> 8) & 0xff] << 8) | SBOX[a & 0xff]) >>> 0;
const Lenc = b => (b ^ rotl(b, 2) ^ rotl(b, 10) ^ rotl(b, 18) ^ rotl(b, 24)) >>> 0;
const Lkey = b => (b ^ rotl(b, 13) ^ rotl(b, 23)) >>> 0;
const word = (b, o) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;

function sm4RoundKeys(key) {
  if (key.length !== 16) throw new Error("SM4 密钥必须是 16 字节（32 位十六进制）");
  const K = [0, 1, 2, 3].map(i => (word(key, 4 * i) ^ FK[i]) >>> 0);
  const rk = [];
  for (let i = 0; i < 32; i++) {
    K[i + 4] = (K[i] ^ Lkey(tau((K[i + 1] ^ K[i + 2] ^ K[i + 3] ^ CK[i]) >>> 0))) >>> 0;
    rk.push(K[i + 4]);
  }
  return rk;
}
function sm4Block(block, rk) {
  const X = [0, 1, 2, 3].map(i => word(block, 4 * i));
  for (let i = 0; i < 32; i++) {
    X[i + 4] = (X[i] ^ Lenc(tau((X[i + 1] ^ X[i + 2] ^ X[i + 3] ^ rk[i]) >>> 0))) >>> 0;
  }
  const out = [];
  for (const w of [X[35], X[34], X[33], X[32]]) out.push((w >>> 24) & 0xff, (w >>> 16) & 0xff, (w >>> 8) & 0xff, w & 0xff);
  return out;
}
function sm4CbcEncrypt(plain, key, iv = SM4_IV) {
  const rk = sm4RoundKeys(key);
  const pad = 16 - (plain.length % 16);
  const data = plain.concat(new Array(pad).fill(pad));
  let prev = iv.slice();
  const out = [];
  for (let o = 0; o < data.length; o += 16) {
    const blk = data.slice(o, o + 16).map((b, i) => b ^ prev[i]);
    prev = sm4Block(blk, rk);
    out.push(...prev);
  }
  return out;
}
function sm4CbcDecrypt(cipher, key, iv = SM4_IV) {
  if (cipher.length === 0 || cipher.length % 16) throw new Error("密文长度不对");
  const rk = sm4RoundKeys(key).slice().reverse();
  let prev = iv.slice();
  const out = [];
  for (let o = 0; o < cipher.length; o += 16) {
    const blk = cipher.slice(o, o + 16);
    out.push(...sm4Block(blk, rk).map((b, i) => b ^ prev[i]));
    prev = blk;
  }
  const pad = out[out.length - 1];
  if (pad < 1 || pad > 16) throw new Error("解密失败，SM4 密钥可能不对");
  return out.slice(0, out.length - pad);
}

// ======================= HMAC-SHA256（mode=sign 用） =======================
function sha256(bytes) {
  const K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ];
  let H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
  const msg = bytes.slice();
  const bitLen = bytes.length * 8;
  msg.push(0x80);
  while (msg.length % 64 !== 56) msg.push(0);
  for (let i = 7; i >= 0; i--) msg.push(Math.floor(bitLen / Math.pow(2, i * 8)) & 0xff);
  const rotr = (x, n) => (x >>> n) | (x << (32 - n));
  for (let off = 0; off < msg.length; off += 64) {
    const W = new Array(64);
    for (let t = 0; t < 16; t++) W[t] = word(msg, off + 4 * t) | 0;
    for (let t = 16; t < 64; t++) {
      const s0 = rotr(W[t - 15], 7) ^ rotr(W[t - 15], 18) ^ (W[t - 15] >>> 3);
      const s1 = rotr(W[t - 2], 17) ^ rotr(W[t - 2], 19) ^ (W[t - 2] >>> 10);
      W[t] = (W[t - 16] + s0 + W[t - 7] + s1) | 0;
    }
    let [a, b, c, d, e, f, g, h] = H;
    for (let t = 0; t < 64; t++) {
      const t1 = (h + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + ((e & f) ^ (~e & g)) + K[t] + W[t]) | 0;
      const t2 = ((rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
      h = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
    }
    H = [H[0] + a, H[1] + b, H[2] + c, H[3] + d, H[4] + e, H[5] + f, H[6] + g, H[7] + h].map(x => x | 0);
  }
  const out = [];
  for (const x of H) out.push((x >>> 24) & 0xff, (x >>> 16) & 0xff, (x >>> 8) & 0xff, x & 0xff);
  return out;
}
function hmacSha256(keyBytes, msgBytes) {
  let key = keyBytes.length > 64 ? sha256(keyBytes) : keyBytes.slice();
  while (key.length < 64) key.push(0);
  return sha256(key.map(b => b ^ 0x5c).concat(sha256(key.map(b => b ^ 0x36).concat(msgBytes))));
}
function base64(bytes) {
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  let s = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | ((bytes[i + 1] || 0) << 8) | (bytes[i + 2] || 0);
    s += chars[(n >> 18) & 63] + chars[(n >> 12) & 63];
    s += i + 1 < bytes.length ? chars[(n >> 6) & 63] : "=";
    s += i + 2 < bytes.length ? chars[n & 63] : "=";
  }
  return s;
}
// 与 SmsForwarder 的 HttpServerUtils.calcSign 一致
function calcSign(timestamp, secret) {
  return encodeURIComponent(base64(hmacSha256(utf8Encode(secret), utf8Encode(`${timestamp}\n${secret}`))));
}

// ======================= 请求网关 =======================
function buildBody(data) {
  const timestamp = Date.now();
  const msg = { data, timestamp };
  if (CONFIG.mode === "sign") {
    msg.sign = calcSign(timestamp, CONFIG.signKey);
    return { body: JSON.stringify(msg), type: "application/json; charset=utf-8" };
  }
  const cipher = sm4CbcEncrypt(utf8Encode(JSON.stringify(msg)), hexToBytes(CONFIG.sm4Key));
  return { body: bytesToHex(cipher), type: "text/plain; charset=utf-8" };
}
function parseResponse(text) {
  if (CONFIG.mode === "sign") return JSON.parse(text);
  return JSON.parse(utf8Decode(sm4CbcDecrypt(hexToBytes(String(text).trim()), hexToBytes(CONFIG.sm4Key))));
}

// 失败时带上分类：net = 网络不通/超时；config = 密钥或模式不对；api = 服务端返回错误（如功能没开）
function fail(kind, msg) { const e = new Error(msg); e.kind = kind; return e; }

function api(path, data, timeout = CONFIG.timeout) {
  return new Promise((resolve, reject) => {
    if (!/^https?:\/\/\S+$/.test(CONFIG.server)) return reject(fail("config", "没填网关地址"));
    let req;
    try { req = buildBody(data); } catch (e) { return reject(fail("config", "密钥格式不对：" + e.message)); }
    $httpClient.post(
      { url: CONFIG.server + path, headers: { "Content-Type": req.type }, body: req.body, timeout },
      (err, resp, text) => {
        if (err) return reject(fail("net", typeof err === "string" ? err : JSON.stringify(err)));
        let r;
        try { r = parseResponse(text); } catch (e) {
          return reject(fail("config", `HTTP ${resp && resp.status} 无法解析返回（模式或密钥不一致？）`));
        }
        if (r.code !== 200) return reject(fail("api", r.msg || `code ${r.code}`));
        resolve(r.data);
      }
    );
  });
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

// 探测 tailnet 上另一台机器：只要拿到 HTTP 响应就算通
function probe() {
  if (!CONFIG.probeUrl) return Promise.resolve(null);
  return new Promise(resolve => {
    $httpClient.get({ url: CONFIG.probeUrl, timeout: 8 }, (err, resp) => resolve(!err && !!resp));
  });
}

// ======================= 状态 & 通知 =======================
function readState() {
  try { return JSON.parse($persistentStore.read(STORE_KEY) || "{}"); } catch (e) { return {}; }
}
function writeState(s) { $persistentStore.write(JSON.stringify(s), STORE_KEY); }
function notify(sub, body) { $notification.post("📮 短信网关", sub, body || ""); }
function ago(ts) {
  if (!ts) return "从未";
  const m = Math.round((Date.now() - ts) / 60000);
  if (m < 1) return "刚刚";
  if (m < 60) return `${m} 分钟前`;
  if (m < 1440) return `${Math.floor(m / 60)} 小时前`;
  return `${Math.floor(m / 1440)} 天前`;
}
function iphoneOnline() {
  try {
    if (typeof $network === "undefined" || !$network) return true;
    const v4 = $network.v4 || {}, v6 = $network.v6 || {};
    return !!(v4.primaryAddress || v6.primaryAddress || v4.primaryInterface || v6.primaryInterface);
  } catch (e) { return true; }
}
const KIND_TEXT = { gateway: "网关侧", iphone: "iPhone 侧 Tailscale 未连通", config: "密钥/模式不对", api: "服务端报错" };

// 把原始报错翻译成人话
function reasonText(kind, err) {
  const e = String(err || "");
  if (kind === "iphone") return "iPhone 这边 Tailscale 没连上（另一台机器也连不上）";
  if (kind === "config" && /没填网关地址/.test(e)) return "Surge 里没填网关地址：在「短信网关-心跳」的 argument 里加 &server=http://网关地址:5000";
  if (kind === "config") {
    if (/十六进制|16 字节|密钥格式/.test(e)) return "Surge 里的 SM4 密钥没填或格式不对：在配置「短信网关-心跳」的 argument 末尾加 &sm4Key=32位十六进制密钥";
    return /解析/.test(e) ? "密钥或安全模式和网关不一致" : e;
  }
  if (kind === "api") return /disabled|未开启|关闭/i.test(e) ? "网关没开「远程查电量」" : "网关报错：" + e;
  if (/timed out|timeout|超时/i.test(e)) return "请求超时：网关没有响应（可能被冻结、断网或隧道未就绪）";
  if (/refused|拒绝|Could not connect|connect failed/i.test(e)) return "连接被拒绝：网关服务端没在运行";
  if (/network|offline|no route|unreachable/i.test(e)) return "网络不可达：网关可能离线";
  return e || "未知错误";
}

// 把检查记录按时段归并：每个时段只算一次，取时段内最后一次网关侧结果。
// 这样手动连续检查、面板和定时任务重复检查，都不会改变可用率。
// 返回 [{ t, ok, kind, ms, retry, why, checks, iphone }]，按时间排序
function slotsOf(entries) {
  const L = CONFIG.slotMin * 60000, map = new Map();
  for (const x of entries) {
    const k = Math.floor(x[0] / L) * L;
    const sl = map.get(k) || { t: k, ok: null, kind: null, ms: 0, retry: false, why: null, checks: 0, iphone: 0 };
    sl.checks++;
    if (x[3] === "iphone") sl.iphone++;
    else { sl.ok = !!x[1]; sl.kind = x[3]; sl.ms = x[1] ? x[2] : 0; sl.retry = x[3] === "retry"; sl.why = x[1] ? null : x[7] || null; }
    map.set(k, sl);
  }
  return [...map.values()].sort((a, b) => a.t - b.t);
}

// 最近 24 小时统计：只统计网关侧结果（iPhone 自己没连上的不算网关的锅），按时段计数
function history24(s) {
  const h = (s.hist || []).filter(x => Date.now() - x[0] < 24 * 3600000);
  const sl = slotsOf(h), gw = sl.filter(x => x.ok !== null), ok = gw.filter(x => x.ok);
  const lat = ok.map(x => x.ms).filter(x => x > 0).sort((a, b) => a - b);
  return {
    total: h.length,
    gwChecks: gw.length,
    availability: gw.length ? Math.round((ok.length / gw.length) * 1000) / 10 : null,
    p50: lat.length ? lat[Math.floor(lat.length / 2)] : null,
    iphoneFails: sl.filter(x => x.ok === null && x.iphone).length,
    gwFails: gw.length - ok.length,
  };
}

async function tryBattery() {
  const t0 = Date.now();
  try {
    return { data: await api("/battery/query", {}), ms: Date.now() - t0, retried: false };
  } catch (e) {
    if (e.kind !== "net") throw e;              // 密钥/服务端错误重试也没用
    await sleep(CONFIG.retryDelay * 1000);      // 给 Tailscale 隧道一点重建时间
    const t1 = Date.now();
    return { data: await api("/battery/query", {}), ms: Date.now() - t1, retried: true };
  }
}

// 设备信息（设备名称、SIM 备注、运营商、版本），6 小时刷新一次；不保存手机号
async function deviceInfo(prev) {
  if (prev.device && Date.now() - prev.device.ts < 6 * 3600000) return prev.device;
  try {
    const c = await api("/config/query", {});
    const sims = Object.values(c.sim_info_list || {}).map(x => ({ slot: (x.sim_slot_index || 0) + 1, carrier: x.carrier_name || "" }))
      .sort((a, b) => a.slot - b.slot);
    return {
      ts: Date.now(), name: (c.extra_device_mark || "").trim(),
      sim1: (c.extra_sim1 || "").trim(), sim2: (c.extra_sim2 || "").trim(),
      sims, version: c.version_name || "",
    };
  } catch (e) {
    return prev.device || null;
  }
}

async function check(alwaysNotify) {
  const prev = readState();
  $persistentStore.write(String(Date.now()), STORE_KEY + "_checking");
  if (!iphoneOnline()) {
    if (alwaysNotify) notify("iPhone 当前无网络，跳过检查");
    return prev;
  }
  const now = Date.now();
  let cur;
  try {
    const { data: b, ms, retried } = await tryBattery();
    const level = parseInt(b.level, 10);
    const temp = parseFloat(b.temperature);
    cur = {
      ok: true, kind: null, ts: now, lastOk: now, failSince: null, ms, retried,
      level: isNaN(level) ? null : level,
      temp: isNaN(temp) ? null : temp,
      status: b.status || "", plugged: b.plugged || "", onPower: /AC|USB|无线/.test(b.plugged || ""),
      lowAlerted: prev.lowAlerted, hotAlerted: prev.hotAlerted, offlineAlerted: prev.offlineAlerted,
      configAlerted: false,
    };
    cur.device = await deviceInfo(prev);
  } catch (e) {
    let kind = e.kind === "net" ? "gateway" : e.kind;
    if (kind === "gateway") {
      const p = await probe();
      if (p === false) kind = "iphone";           // 另一台机器也连不上 → iPhone 这边的问题
    }
    cur = Object.assign({}, prev, {
      ok: false, kind, ts: now, err: String(e.message || e), ms: null,
      failSince: kind === "gateway" ? (prev.ok === false && prev.kind === "gateway" && prev.failSince ? prev.failSince : now) : prev.failSince || null,
    });
    if (kind === "iphone") cur.failSince = null;  // iPhone 侧问题不计入网关离线时长
  }

  // ---- 记录历史 ----
  const hist = (prev.hist || []).filter(x => now - x[0] < CONFIG.historyHours * 3600000);
  hist.push([now, cur.ok ? 1 : 0, cur.ms || 0, cur.ok ? (cur.retried ? "retry" : "ok") : cur.kind,
    cur.ok ? cur.level : null, cur.ok ? (cur.onPower ? 1 : 0) : null, cur.ok ? cur.temp : null,
    cur.ok ? null : reasonText(cur.kind, cur.err)]);
  cur.hist = hist;
  if (!cur.ok) {
    cur.reason = reasonText(cur.kind, cur.err);
    cur.failures = [[now, cur.kind, cur.reason]].concat((prev.failures || [])).slice(0, 12);
  } else {
    cur.reason = null;
    cur.failures = (prev.failures || []).slice(0, 12);
  }

  // ---- 状态变化才通知 ----
  const alerts = [];
  if (!cur.ok && cur.kind === "gateway" && cur.failSince && !cur.offlineAlerted &&
      now - cur.failSince >= CONFIG.alertAfterMin * 60000) {
    alerts.push(["⚠️ 网关离线", `已连续 ${Math.round((now - cur.failSince) / 60000)} 分钟连不上。${cur.reason}。iPhone 侧 Tailscale 正常，问题在网关手机。上次在线：${ago(cur.lastOk)}`]);
    cur.offlineAlerted = true;
  }
  if ((cur.kind === "config" || cur.kind === "api") && !prev.configAlerted) {
    alerts.push([`❌ ${KIND_TEXT[cur.kind]}`, cur.reason]);
    cur.configAlerted = true;
  }
  if (cur.ok && prev.offlineAlerted) {
    alerts.push(["✅ 网关恢复在线", `离线约 ${prev.failSince ? Math.round((now - prev.failSince) / 60000) : "?"} 分钟 · 电量 ${cur.level}%`]);
    cur.offlineAlerted = false;
  }
  if (cur.ok) {
    if (prev.ok && prev.onPower && !cur.onPower) alerts.push(["🔌 网关已断开电源", `当前电量 ${cur.level}%，检查充电器/插座`]);
    if (!cur.onPower && cur.level !== null && cur.level <= CONFIG.lowBattery && !cur.lowAlerted) {
      alerts.push(["🪫 网关电量低", `${cur.level}%，未接电源`]);
      cur.lowAlerted = true;
    }
    if (cur.onPower || (cur.level !== null && cur.level > CONFIG.lowBattery + 5)) cur.lowAlerted = false;
    if (cur.temp !== null && cur.temp >= CONFIG.highTemp && !cur.hotAlerted) {
      alerts.push(["🌡️ 网关电池温度过高", `${cur.temp}℃，注意散热/鼓包风险`]);
      cur.hotAlerted = true;
    }
    if (cur.temp !== null && cur.temp < CONFIG.highTemp - 3) cur.hotAlerted = false;
  }
  cur.stats = history24(cur);
  writeState(cur);
  $persistentStore.write("0", STORE_KEY + "_checking");

  for (const [t, b] of alerts) notify(t, b);
  if (alwaysNotify && alerts.length === 0) notify(cur.ok ? "在线 ✅" : `连不上 ❌（${KIND_TEXT[cur.kind] || ""}）`, summary(cur));
  return cur;
}

function summary(s) {
  if (!s.ts) return "还没有检查记录";
  const st = s.stats || history24(s);
  const tail = st.availability !== null ? `24h 可用 ${st.availability}%${st.p50 ? " · 延迟 " + st.p50 + "ms" : ""}` : "";
  if (s.ok) {
    const t = s.temp !== null && s.temp !== undefined ? ` · ${s.temp}℃` : "";
    return `🔋 ${s.level}% ${s.status}${t}\n${tail}${tail ? " · " : ""}${ago(s.ts)}${s.retried ? "（重试后成功）" : ""}`;
  }
  return `${s.reason || reasonText(s.kind, s.err)}\n上次在线 ${ago(s.lastOk)}${tail ? " · " + tail : ""}`;
}

async function keepalive() {
  if (!CONFIG.keepalive.length) return notify("保号", "CONFIG.keepalive 为空，未发送");
  const lines = [];
  for (const k of CONFIG.keepalive) {
    try {
      await api("/sms/send", { sim_slot: k.sim, phone_numbers: k.to, msg_content: k.text }, 20);
      lines.push(`✅ SIM${k.sim} → ${k.to}`);
    } catch (e) {
      lines.push(`❌ SIM${k.sim} → ${k.to}：${e.message}`);
    }
  }
  notify("保号短信", lines.join("\n"));
}

// 给小组件的精简数据：24 小时电量曲线、每小时可用率、延迟、最近失败原因
function compact(s) {
  const now = Date.now(), H = 3600000;
  const h = (s.hist || []).filter(x => now - x[0] < 24 * H);
  const battery = h.filter(x => x[1] && x[4] !== null && x[4] !== undefined).map(x => [x[0], x[4], x[5]]);
  const hours = [];
  const end = Math.floor(now / H) * H + H;
  for (let i = 23; i >= 0; i--) {
    const t0 = end - (i + 1) * H, t1 = t0 + H;
    const xs = h.filter(x => x[0] >= t0 && x[0] < t1);
    const sl = slotsOf(xs), gw = sl.filter(x => x.ok !== null);
    const lat = xs.filter(x => x[1] && x[3] !== "iphone" && x[2] > 0).map(x => x[2]).sort((a, b) => a - b);
    // 这一小时里最后一次网关侧失败的原因（旧记录没有原因时，从最近失败列表里按时间找）
    const lastFail = xs.filter(x => !x[1] && x[3] !== "iphone").pop();
    const why = lastFail ? lastFail[7] || ((s.failures || []).find(f => f[0] === lastFail[0]) || [])[2] || reasonText(lastFail[3], "") : null;
    hours.push({
      t: t0, n: sl.length, ok: gw.filter(x => x.ok).length, fail: gw.filter(x => !x.ok).length,
      iphone: sl.filter(x => x.ok === null && x.iphone).length, retry: gw.filter(x => x.retry).length,
      ms: lat.length ? lat[Math.floor(lat.length / 2)] : null,
      checks: xs.length, why,
    });
  }
  const g = Object.assign({}, s);
  delete g.hist; delete g.failures;
  return {
    gateway: g,
    battery,
    hours,
    failures: (s.failures || []).filter(f => now - f[0] < 48 * H).slice(0, 8)
      .map(f => ({ ts: f[0], kind: f[1], reason: f[2] })),
    generatedAt: now,
  };
}

async function bridge() {
  const force = typeof $request !== "undefined" && /[?&]force=1/.test($request.url || "");
  let s = readState();
  const checking = parseInt($persistentStore.read(STORE_KEY + "_checking") || "0", 10);
  const busy = checking && Date.now() - checking < 40000;       // 定时任务正在检查，就别重复查
  // 「立即检查」连点：距上次检查不到 forceMinGapSec 秒就不再打扰网关，直接返回上次结果
  const throttled = force && s.ts && Date.now() - s.ts < CONFIG.forceMinGapSec * 1000;
  if (!busy && !throttled && (force || !s.ts || Date.now() - s.ts > CONFIG.bridgeRefreshMin * 60000)) {
    try { s = await check(false); } catch (e) {}
  }
  const out = compact(s);
  if (throttled) out.throttled = true;
  out.extra = {};
  for (const k of CONFIG.bridgeKeys) out.extra[k] = $persistentStore.read(k);
  $done({
    response: {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
        "Access-Control-Allow-Origin": "*",
      },
      body: JSON.stringify(out),
    },
  });
}

// ======================= 入口 =======================
function parseArgs() {
  const out = {};
  String(typeof $argument === "undefined" ? "" : $argument).split("&").forEach(kv => {
    const i = kv.indexOf("=");
    if (i > 0) out[kv.slice(0, i).trim()] = decodeURIComponent(kv.slice(i + 1).trim());
  });
  return out;
}

(async () => {
  const action = parseArgs().action || "check";
  try {
    if (action === "bridge") return await bridge();
    if (action === "keepalive") { await keepalive(); return $done(); }
    if (action === "panel") {
      const s = await check(false);
      return $done({
        title: (s.device && s.device.name) || "短信网关",
        content: summary(s),
        icon: s.ok ? "antenna.radiowaves.left.and.right" : "antenna.radiowaves.left.and.right.slash",
        "icon-color": s.ok ? "#34C759" : s.kind === "iphone" ? "#FF9500" : "#FF3B30",
      });
    }
    await check(action === "test");
    $done();
  } catch (e) {
    notify("脚本出错", String(e && e.message || e));
    $done();
  }
})();
