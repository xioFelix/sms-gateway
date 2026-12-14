// SmsForwarder 远程发短信 —— Scriptable 脚本（iPhone）
// 支持服务端「安全措施」= SM4加密 或 校验签名，两种模式在 CONFIG.mode 里切换
// 用法：
//   1. 先运行「SmsF-初始化密钥」设置网关地址和密钥（都存进钥匙串）；CONFIG 里只需确认模式
//   2. 直接在 Scriptable 里运行：选卡槽 → 号码（默认上次）→ 内容（默认剪贴板）
//   3. 也可以在快捷指令里用「Run Script」调用，并传入参数：
//        {"sim": 1, "to": "10086", "text": "CXLL"}
//      参数齐全时不弹框，直接发送

const CONFIG = {
  server: "",                          // 网关地址：在「SmsF-初始化密钥」里设置（存进钥匙串），这里留空
  mode: "sm4",                         // "sm4" 或 "sign"，必须和服务端「安全措施」一致
  // 密钥优先从钥匙串读取（运行「SmsF-初始化密钥」设置）；钥匙串里没有时才用这里的值
  sm4Key: "",
  signKey: "",
  simNames: { 1: "SIM1", 2: "SIM2" },  // 可以改成号码备注，比如 "SIM1 移动"
};

// 从 iOS 钥匙串读取密钥
function fromKeychain(name, fallback) {
  try { if (Keychain.contains(name)) return Keychain.get(name); } catch (e) {}
  return fallback;
}
CONFIG.server = String(fromKeychain("smsf_server", CONFIG.server) || "").replace(/\/+$/, "");
CONFIG.sm4Key = fromKeychain("smsf_sm4_key", CONFIG.sm4Key);
CONFIG.signKey = fromKeychain("smsf_sign_key", CONFIG.signKey);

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

// ======================= 组包 / 解包 =======================
function buildBody(job) {
  const timestamp = Date.now();
  const msg = { data: { sim_slot: job.sim, phone_numbers: job.to, msg_content: job.text }, timestamp };
  if (CONFIG.mode === "sign") {
    msg.sign = calcSign(timestamp, CONFIG.signKey);
    return { body: JSON.stringify(msg), type: "application/json; charset=utf-8" };
  }
  const cipher = sm4CbcEncrypt(utf8Encode(JSON.stringify(msg)), hexToBytes(CONFIG.sm4Key));
  return { body: bytesToHex(cipher), type: "text/plain; charset=utf-8" };
}
function parseResponse(text) {
  if (CONFIG.mode === "sign") return JSON.parse(text);
  return JSON.parse(utf8Decode(sm4CbcDecrypt(hexToBytes(text.trim()), hexToBytes(CONFIG.sm4Key))));
}

// ======================= 交互 & 发送 =======================
// 记住上次用的卡和号码（存在 iOS 钥匙串里，只在本机）
const MEM_KEY = "smsf_last";
function loadLast() {
  try { return Keychain.contains(MEM_KEY) ? JSON.parse(Keychain.get(MEM_KEY)) : {}; } catch (e) { return {}; }
}
function saveLast(job) {
  try { Keychain.set(MEM_KEY, JSON.stringify({ sim: job.sim, to: job.to })); } catch (e) {}
}

async function ask() {
  const last = loadLast();
  const pick = new Alert();
  pick.title = "用哪张卡发？";
  const mark = n => (last.sim === n ? "（上次）" : "");
  pick.addAction(CONFIG.simNames[1] + mark(1));
  pick.addAction(CONFIG.simNames[2] + mark(2));
  pick.addCancelAction("取消");
  const idx = await pick.presentSheet();
  if (idx === -1) return null;

  let clip = "";
  try { clip = (Pasteboard.paste() || "").trim(); } catch (e) {}

  const form = new Alert();
  form.title = `用 ${CONFIG.simNames[idx + 1]} 发短信`;
  form.message = "内容已预填剪贴板，可直接改";
  form.addTextField("收件号码（多个用 ; 分隔）", last.to || "").setPhonePadKeyboard();
  form.addTextField("短信内容", clip.length <= 300 ? clip : "");
  form.addAction("发送");
  form.addCancelAction("取消");
  if ((await form.present()) === -1) return null;
  return { sim: idx + 1, to: form.textFieldValue(0).trim(), text: form.textFieldValue(1) };
}

async function send(job) {
  const { body, type } = buildBody(job);
  const req = new Request(`${CONFIG.server}/sms/send`);
  req.method = "POST";
  req.timeoutInterval = 15;
  req.headers = { "Content-Type": type };
  req.body = body;
  const text = await req.loadString();
  try {
    return parseResponse(text);
  } catch (e) {
    return { code: -1, msg: `无法解析返回（安全措施或密钥不一致？）${String(text).slice(0, 80)}` };
  }
}

async function main() {
  if (!/^https?:\/\/\S+$/.test(CONFIG.server)) return "❌ 未设置网关地址：先运行「SmsF-初始化密钥」";
  const need = CONFIG.mode === "sign" ? CONFIG.signKey : CONFIG.sm4Key;
  if (!need) return "❌ 未设置密钥：先运行「SmsF-初始化密钥」";
  let p = args.shortcutParameter;
  if (typeof p === "string") { try { p = JSON.parse(p); } catch (e) { p = null; } }
  const job = p && p.sim && p.to && p.text ? p : await ask();
  if (!job || !job.to || !job.text) return "已取消";

  let result;
  try {
    const resp = await send(job);
    if (resp.code === 200) {
      saveLast(job);
      result = `✅ 已用 SIM${job.sim} 发给 ${job.to}`;
    } else {
      result = `❌ 发送失败：${resp.msg}`;
    }
  } catch (e) {
    result = `❌ 连不上服务端：${e}`;
  }
  if (!p) {
    const a = new Alert();
    a.title = result;
    a.addAction("好");
    await a.present();
  }
  return result;
}

// 在 Node 里做单元测试时不执行
if (typeof Script !== "undefined") {
  const r = await main();
  Script.setShortcutOutput(r);
  Script.complete();
}
