// Surge「smsf_gateway.js」end to end against a fake SmsForwarder server:
// retry, failure classification, alert timing, recovery, key handling, bridge payload, privacy.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("http");
const crypto = require("crypto");
const { read, sm4Encrypt, sm4Decrypt } = require("./helpers");

const KEY = crypto.randomBytes(16).toString("hex");
const WRONG_KEY = "00112233445566778899aabbccddeeff"; // secret-scan:ignore (deliberately wrong test key)
const SRC = read("iphone/surge/smsf_gateway.js");

// ---- fake SmsForwarder -------------------------------------------------
const server = { mode: "ok", failFirst: 0 };
const srv = http.createServer((req, res) => {
  let b = "";
  req.on("data", d => (b += d));
  req.on("end", () => {
    if (server.mode === "down" || server.failFirst > 0) { server.failFirst--; res.destroy(); return; }
    try { sm4Decrypt(KEY, b); } catch (e) { res.end(sm4Encrypt(KEY, JSON.stringify({ code: 500, msg: "解密失败" }))); return; }
    const data = req.url === "/config/query"
      ? { extra_device_mark: "OnePlus 15T", extra_sim1: "移动主卡", extra_sim2: "", version_name: "3.5.0",
          sim_info_list: { 0: { carrier_name: "中国移动", sim_slot_index: 0, number: "13800000000" }, 1: { carrier_name: "中国联通", sim_slot_index: 1, number: "18600000000" } } }  // secret-scan:ignore (fake numbers)
      : { level: "85%", temperature: "31.0℃", status: "充电中", plugged: "AC" };
    res.end(sm4Encrypt(KEY, JSON.stringify({ code: 200, msg: "success", data })));
  });
});

// ---- Surge runtime emulation -------------------------------------------
const store = {}, notes = [];
let offset = 0, probeOk = true;
const realNow = Date.now;

function run(arg, { key = KEY, url = "http://smsf-bridge.example.com/status" } = {}) {
  return new Promise(resolve => {
    const port = srv.address().port;
    const code = SRC.replace('"http://100.x.y.z:5000"', `"http://127.0.0.1:${port}"`).replace("retryDelay: 4", "retryDelay: 0.05");
    const env = {
      // like the real config: only the cron line carries the key
      $argument: arg.startsWith("action=check") && key ? `${arg}&sm4Key=${key}` : arg,
      $network: { v4: { primaryAddress: "10.0.0.2" } },
      $persistentStore: { read: k => store[k] ?? null, write: (v, k) => { store[k] = v; return true; } },
      $notification: { post: (title, sub, body) => notes.push(`${sub} | ${body}`) },
      $httpClient: {
        post: (o, cb) => {
          const u = new URL(o.url);
          const r = http.request({ host: u.hostname, port: u.port, path: u.pathname, method: "POST", headers: o.headers }, resp => {
            let d = ""; resp.on("data", x => (d += x)); resp.on("end", () => cb(null, { status: resp.statusCode }, d));
          });
          r.on("error", () => cb("The request timed out."));
          r.end(o.body);
        },
        get: (o, cb) => setTimeout(() => (probeOk ? cb(null, { status: 401 }, "") : cb("The request timed out.")), 1),
      },
      $request: { url },
      $done: v => resolve(v),
      Date: Object.assign(class extends Date {}, { now: () => realNow() + offset }),
    };
    new Function(...Object.keys(env), code)(...Object.values(env));
  });
}
const status = () => JSON.parse(store.smsf_gw_status);
const take = () => notes.splice(0);

test.before(() => new Promise(r => srv.listen(0, r)));
test.after(() => srv.close());

test("healthy check stores level and device info, no notification", async () => {
  await run("action=check");
  assert.equal(status().ok, true);
  assert.equal(status().device.name, "OnePlus 15T");
  assert.deepEqual(take(), []);
});

test("phone numbers from /config/query are never stored", () => {
  assert.ok(!JSON.stringify(store).includes("13800000000"));  // secret-scan:ignore (fake numbers)
  assert.ok(!JSON.stringify(store).includes("18600000000"));  // secret-scan:ignore (fake numbers)
});

test("a single failure is retried and succeeds", async () => {
  server.failFirst = 1;
  await run("action=check");
  assert.equal(status().ok, true);
  assert.equal(status().retried, true);
  assert.deepEqual(take(), []);
});

test("gateway outage alerts once after the threshold, then recovery is announced", async () => {
  server.mode = "down";
  const alerts = [];
  for (const m of [10, 20, 30, 40]) { offset = m * 60000; await run("action=check"); alerts.push(...take()); }
  assert.equal(status().kind, "gateway");
  assert.equal(alerts.length, 1, "exactly one offline alert");
  server.mode = "ok"; offset = 50 * 60000;
  await run("action=check");
  assert.match(take().join(), /恢复/);
});

test("iPhone-side outage (probe also fails) is classified and not alerted", async () => {
  server.mode = "down"; probeOk = false;
  offset = 60 * 60000; await run("action=check");
  offset = 80 * 60000; await run("action=check");
  assert.equal(status().kind, "iphone");
  assert.deepEqual(take(), []);
  server.mode = "ok"; probeOk = true;
});

test("wrong key is a config error, alerted once", async () => {
  offset = 90 * 60000; await run("action=check", { key: WRONG_KEY });
  assert.equal(status().kind, "config");
  assert.equal(take().length, 1);
  await run("action=check", { key: WRONG_KEY });
  assert.deepEqual(take(), []);
});

test("key from argument is remembered for panel / bridge lines that carry no key", async () => {
  offset = 100 * 60000; await run("action=check");
  assert.equal(status().ok, true);
  offset = 130 * 60000;
  const p = await run("action=panel", { key: null });
  assert.equal(p.title, "OnePlus 15T");
  assert.match(p.content, /85%/);
});

test("bridge payload: shape, CORS, no secrets, no raw history", async () => {
  offset = 150 * 60000;
  const r = await run("action=bridge", { key: null });
  const body = r.response.body;
  const j = JSON.parse(body);
  assert.deepEqual(Object.keys(j).slice(0, 5), ["gateway", "battery", "hours", "failures", "generatedAt"]);
  assert.equal(j.hours.length, 24);
  assert.equal(j.gateway.hist, undefined);
  assert.equal(r.response.headers["Access-Control-Allow-Origin"], "*");
  assert.ok(!body.includes(KEY), "SM4 key must not leak through the bridge");
  assert.ok(!/(?<!\d)1[3-9]\d{9}(?!\d)/.test(body), "no phone numbers in the bridge");
});
