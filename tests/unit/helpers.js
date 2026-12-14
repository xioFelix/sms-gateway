// Shared helpers for unit tests (Node >= 20, uses node:test).
"use strict";
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const ROOT = path.resolve(__dirname, "../..");
const read = rel => fs.readFileSync(path.join(ROOT, rel), "utf8");

// SmsForwarder uses SM4-CBC with PKCS7 and this fixed IV
const SM4_IV = Buffer.from([3, 5, 6, 9, 6, 9, 5, 9, 3, 5, 6, 9, 6, 9, 5, 9]);
const sm4Encrypt = (keyHex, text) => {
  const c = crypto.createCipheriv("sm4-cbc", Buffer.from(keyHex, "hex"), SM4_IV);
  return Buffer.concat([c.update(text, "utf8"), c.final()]).toString("hex").toUpperCase();
};
const sm4Decrypt = (keyHex, hex) => {
  const d = crypto.createDecipheriv("sm4-cbc", Buffer.from(keyHex, "hex"), SM4_IV);
  return Buffer.concat([d.update(Buffer.from(hex, "hex")), d.final()]).toString("utf8");
};

module.exports = { ROOT, read, SM4_IV, sm4Encrypt, sm4Decrypt };
