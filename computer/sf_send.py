#!/usr/bin/env python3
"""在电脑上测试 SmsForwarder 远程发短信接口。

用法:
    python3 sf_send.py http://100.x.x.x:5000 你的签名密钥 1 10086 "测试短信"
参数: 服务端地址  签名密钥  卡槽(1/2)  号码(多个用;分隔)  内容
"""
import base64
import hashlib
import hmac
import json
import sys
import time
import urllib.parse
import urllib.request


def calc_sign(timestamp: int, secret: str) -> str:
    string_to_sign = f"{timestamp}\n{secret}".encode()
    digest = hmac.new(secret.encode(), string_to_sign, hashlib.sha256).digest()
    return urllib.parse.quote_plus(base64.b64encode(digest).decode())


def main() -> None:
    if len(sys.argv) != 6:
        print(__doc__)
        sys.exit(1)
    server, secret, sim, to, text = sys.argv[1:]
    ts = int(time.time() * 1000)
    body = {
        "data": {"sim_slot": int(sim), "phone_numbers": to, "msg_content": text},
        "timestamp": ts,
        "sign": calc_sign(ts, secret),
    }
    req = urllib.request.Request(
        server.rstrip("/") + "/sms/send",
        data=json.dumps(body).encode(),
        headers={"Content-Type": "application/json; charset=utf-8"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=15) as resp:
        print(resp.read().decode())


if __name__ == "__main__":
    main()
