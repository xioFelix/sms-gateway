// SmsF 密钥管理 —— 把密钥存进 iOS 钥匙串（Keychain），其他脚本里就不用明文写密钥
// 运行一次，按提示粘贴密钥即可；以后换密钥再运行一次

const ITEMS = [
  { key: "smsf_sm4_key", label: "SM4 密钥", hint: "32 位十六进制", check: v => /^[0-9a-fA-F]{32}$/.test(v) },
  { key: "smsf_sign_key", label: "签名密钥", hint: "只有「校验签名」模式才需要", check: v => v.length > 0 },
];

function mask(v) {
  return v.length <= 8 ? "****" : `${v.slice(0, 4)}…${v.slice(-4)}（${v.length} 位）`;
}
function status() {
  return ITEMS.map(i => `${i.label}：${Keychain.contains(i.key) ? "已保存 " + mask(Keychain.get(i.key)) : "未设置"}`).join("\n");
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
  a.addSecureTextField(item.label, "");
  a.addAction("保存");
  a.addCancelAction("取消");
  if ((await a.present()) === -1) return;
  const v = a.textFieldValue(0).trim();
  if (!item.check(v)) return say("格式不对", `${item.label}应为：${item.hint}`);
  Keychain.set(item.key, v);
  await say("已保存", `${item.label}：${mask(v)}`);
}

async function removeItem(item) {
  if (!Keychain.contains(item.key)) return say("本来就没有", item.label);
  const a = new Alert();
  a.title = `删除${item.label}？`;
  a.message = "删除后发短信脚本会退回使用脚本里 CONFIG 的值";
  a.addDestructiveAction("删除");
  a.addCancelAction("取消");
  if ((await a.presentAlert()) === -1) return;
  Keychain.remove(item.key);
  await say("已删除", item.label);
}

while (true) {
  const m = new Alert();
  m.title = "SmsF 密钥管理";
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
