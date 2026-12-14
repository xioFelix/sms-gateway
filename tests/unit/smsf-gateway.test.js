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
const server = { mode: "ok", failFirst: 0, hits: 0 };
const srv = http.createServer((req, res) => {
  let b = "";
  req.on("data", d => (b += d));
  req.on("end", () => {
    server.hits++;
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

function run(arg, { key = KEY, server = true, url = "http://smsf-bridge.example.com/status" } = {}) {
  return new Promise(resolve => {
    const port = srv.address().port;
    const code = SRC.replace("retryDelay: 4", "retryDelay: 0.05");
    // like the real profile: the heartbeat line carries the gateway address and the key, other lines reuse them
    let a = arg;
    if (arg.startsWith("action=check")) {
      if (server) a += `&server=http://127.0.0.1:${port}`;
      if (key) a += `&sm4Key=${key}`;
    }
    const env = {
      // like the real config: only the cron line carries the key
      $argument: a,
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

// ---- availability is counted per 10-minute slot ----------------------------
const SLOT = 10 * 60000;
function alignTo(minutesAhead) {   // offset so that Date.now() sits exactly at a slot boundary
  const t = realNow() + minutesAhead * 60000;
  return Math.ceil(t / SLOT) * SLOT - realNow();
}
const reset = () => { for (const k of Object.keys(store)) delete store[k]; take(); };

test("tapping 'check now' many times does not raise availability", async () => {
  reset();
  const base = alignTo(2000);
  server.mode = "down"; probeOk = true;
  offset = base + 60000; await run("action=check");                 // slot 1: gateway down
  server.mode = "ok";
  for (let i = 0; i < 20; i++) { offset = base + SLOT + 60000 + i * 10000; await run("action=check"); }  // slot 2: 20 successes
  offset = base + 2 * SLOT - 1000;
  const p = await run("action=panel", { key: null });               // one more success, still slot 2
  assert.match(p.content, /24h 可用 50%/, "2 slots: one failed, one ok → 50 %, not 21/22");
  const j = JSON.parse((await run("action=bridge", { key: null })).response.body);
  const hrs = j.hours.filter(h => h.n);
  assert.equal(hrs.reduce((a, h) => a + h.ok, 0), 1);
  assert.equal(hrs.reduce((a, h) => a + h.fail, 0), 1);
  assert.equal(hrs.reduce((a, h) => a + h.checks, 0), 22, "raw check count is still reported (1 + 20 + panel)");
});

test("each hour carries the reason of its last failure", async () => {
  const j = JSON.parse((await run("action=bridge", { key: null })).response.body);
  const failed = j.hours.filter(h => h.fail);
  assert.equal(failed.length, 1);
  assert.match(failed[0].why, /超时/);
  assert.ok(j.hours.filter(h => !h.fail).every(h => h.why === null));
});

test("forced checks less than 30 s apart do not hit the gateway", async () => {
  const URL = "http://smsf-bridge.example.com/status?force=1";
  offset += 5 * 60000;
  await run("action=bridge", { key: null, url: URL });              // > 30 s since last check → checks
  const hits = server.hits;
  offset += 10000;
  const r = JSON.parse((await run("action=bridge", { key: null, url: URL })).response.body);
  assert.equal(server.hits, hits, "no request to SmsForwarder");
  assert.equal(r.throttled, true);
  offset += 40000;
  const r2 = JSON.parse((await run("action=bridge", { key: null, url: URL })).response.body);
  assert.ok(server.hits > hits, "checks again after the gap");
  assert.equal(r2.throttled, undefined);
});

// ---- personal settings come only from the Surge argument -------------------
test("no personal address is hard-coded in the script", () => {
  assert.match(SRC, /server: "",/);
  assert.doesNotMatch(SRC, /\b100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d+\.\d+/, "no Tailscale (CGNAT) address");
});

test("a missing gateway address is a config error with a clear hint", async () => {
  reset();
  offset += 60 * 60000;
  await run("action=check", { server: false });
  assert.equal(status().kind, "config");
  assert.match(status().reason, /没填网关地址.*&server=/);
  assert.equal(take().length, 1, "alerted once");
});

test("gateway and probe addresses from the argument are remembered for the other lines", async () => {
  reset();
  offset += 60 * 60000;
  await run("action=check&probe=http://probe.example.com/");
  assert.equal(status().ok, true);
  assert.match(store.smsf_setting_server, /^http:\/\/127\.0\.0\.1:\d+$/);
  assert.equal(store.smsf_setting_probe, "http://probe.example.com/");
  offset += 30 * 60000;
  const p = await run("action=panel", { key: null, server: false });   // the panel line has neither
  assert.match(p.content, /85%/);
});
