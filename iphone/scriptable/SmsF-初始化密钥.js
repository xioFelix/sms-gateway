// SmsF 设置 —— 把网关地址、状态桥地址和密钥存进 iOS 钥匙串（Keychain），脚本文件里就不用写任何个人设置
// 运行一次，按提示填写即可；以后要改再运行一次

const URL_RE = /^https?:\/\/\S+$/;
const ITEMS = [
  { key: "smsf_server", label: "网关地址", hint: "例如 http://100.x.y.z:5000（网关的 Tailscale / VPN / 局域网地址）", check: v => URL_RE.test(v) },
  { key: "smsf_bridge", label: "状态桥地址", hint: "和 Surge 配置里「短信网关-状态桥」的 pattern 一致；不设置时用 http://smsf-bridge.example.com/status", check: v => URL_RE.test(v) },
  { key: "smsf_sm4_key", label: "SM4 密钥", hint: "32 位十六进制", check: v => /^[0-9a-fA-F]{32}$/.test(v), secret: true },
  { key: "smsf_sign_key", label: "签名密钥", hint: "只有「校验签名」模式才需要", check: v => v.length > 0, secret: true },
];

function mask(v) {
  return v.length <= 8 ? "****" : `${v.slice(0, 4)}…${v.slice(-4)}（${v.length} 位）`;
}
function shown(i, v) { return i.secret ? mask(v) : v; }
function status() {
  return ITEMS.map(i => `${i.label}：${Keychain.contains(i.key) ? (i.secret ? "已保存 " : "") + shown(i, Keychain.get(i.key)) : "未设置"}`).join("\n");
}
async function say(title, msg) {
  const a = new Alert();
  a.title = title;
  a.message = msg || "";
  a.addAction("好");
  await a.present();
}

async function setItem(item) {
  const a = new Alert();
  a.title = `设置${item.label}`;
  a.message = item.hint + "\n（会覆盖已保存的值）";
  if (item.secret) a.addSecureTextField(item.label, "");
  else a.addTextField(item.label, Keychain.contains(item.key) ? Keychain.get(item.key) : "");
  a.addAction("保存");
  a.addCancelAction("取消");
  if ((await a.present()) === -1) return;
  const v = a.textFieldValue(0).trim();
  if (!item.check(v)) return say("格式不对", `${item.label}应为：${item.hint}`);
  Keychain.set(item.key, v);
  await say("已保存", `${item.label}：${shown(item, v)}`);
}

async function removeItem(item) {
  if (!Keychain.contains(item.key)) return say("本来就没有", item.label);
  const a = new Alert();
  a.title = `删除${item.label}？`;
  a.message = "删除后脚本会退回使用默认值（网关地址没有默认值，需要重新设置才能发短信）";
  a.addDestructiveAction("删除");
  a.addCancelAction("取消");
  if ((await a.presentAlert()) === -1) return;
  Keychain.remove(item.key);
  await say("已删除", item.label);
}

while (true) {
  const m = new Alert();
  m.title = "SmsF 设置";
  m.message = status();
  ITEMS.forEach(i => m.addAction(`设置${i.label}`));
  ITEMS.forEach(i => m.addDestructiveAction(`删除${i.label}`));
  m.addCancelAction("完成");
  const idx = await m.presentSheet();
  if (idx === -1) break;
  if (idx < ITEMS.length) await setItem(ITEMS[idx]);
  else await removeItem(ITEMS[idx - ITEMS.length]);
}
Script.complete();
