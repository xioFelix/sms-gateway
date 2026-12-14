// Scriptable「SmsF发短信」: its pure-JS SM4 / HMAC must match OpenSSL byte for byte,
// otherwise SmsForwarder rejects every request.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("crypto");
const { read, sm4Encrypt, sm4Decrypt } = require("./helpers");

function loadModule() {
  const src = read("iphone/scriptable/SmsF发短信.js");
  // Drop the Scriptable entry point (everything from the first top-level `if (typeof Script` on)
  const body = src.replace(/^if \(typeof Script[\s\S]*$/m, "");
  return new Function(body + "\nreturn {sm4CbcEncrypt,sm4CbcDecrypt,hexToBytes,bytesToHex,utf8Encode,utf8Decode,calcSign,buildBody,parseResponse,CONFIG};")();
}
const mod = loadModule();

test("SM4-CBC matches OpenSSL for random payloads", () => {
  for (let i = 0; i < 200; i++) {
    const key = crypto.randomBytes(16);
    const text = JSON.stringify({ data: { sim_slot: 1, phone_numbers: "10086", msg_content: "验证码" + crypto.randomBytes(i % 80).toString("base64") }, timestamp: Date.now() });
    const ref = sm4Encrypt(key.toString("hex"), text);
    assert.equal(mod.bytesToHex(mod.sm4CbcEncrypt(mod.utf8Encode(text), [...key])), ref);
    assert.equal(mod.utf8Decode(mod.sm4CbcDecrypt(mod.hexToBytes(ref), [...key])), text);
  }
});

test("HMAC-SHA256 sign matches SmsForwarder's algorithm", () => {
  const ts = 1732860000000, secret = "abcDEF_123-xyz";
  const expected = encodeURIComponent(crypto.createHmac("sha256", secret).update(`${ts}\n${secret}`).digest("base64"));
  assert.equal(mod.calcSign(ts, secret), expected);
});

test("request body decrypts server-side and response parses", () => {
  mod.CONFIG.mode = "sm4";
  mod.CONFIG.sm4Key = crypto.randomBytes(16).toString("hex");
  const { body } = mod.buildBody({ sim: 2, to: "106900", text: '中文 test "quote"' });
  const msg = JSON.parse(sm4Decrypt(mod.CONFIG.sm4Key, body));
  assert.equal(msg.data.sim_slot, 2);
  assert.equal(msg.data.phone_numbers, "106900");
  assert.equal(msg.data.msg_content, '中文 test "quote"');
  const resp = sm4Encrypt(mod.CONFIG.sm4Key, JSON.stringify({ code: 200, msg: "success", timestamp: 1 }));
  assert.equal(mod.parseResponse(resp).code, 200);
});
