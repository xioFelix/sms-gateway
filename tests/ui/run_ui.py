#!/usr/bin/env python3
"""UI regression checks for the device-status widget and its in-app dashboard.

Renders every fixture variant in headless Chromium and fails (exit 1) on:
  * widgets: text truncated, text outside the widget frame, vertical overflow
  * dashboard: page wider than the screen, ring label touching the ring,
    chart / bar tooltips leaving the card or their own box while scrubbing,
    battery fill not split by charging state, JS errors,
    overflow with very long device names / reasons / toasts

Usage:  node tests/ui/build-pages.js && python3 tests/ui/run_ui.py [--shots]
Needs:  pip install playwright && python3 -m playwright install chromium
        (or set CHROME=/path/to/chrome to use an installed browser)
"""
import asyncio, os, sys, pathlib
from playwright.async_api import async_playwright

OUT = pathlib.Path(__file__).parent / ".out"
VARIANTS = ["charging", "full", "paused", "battery", "low", "hot", "down", "iphone", "config", "nosurge", "empty"]
WIDTHS = [320, 375, 430]          # iPhone SE / standard / Pro Max
SHOTS = "--shots" in sys.argv

# Page is never wider than the viewport; labelled pills / buttons never clip their own content
LAYOUT = """() => {
  const bad = [], vw = innerWidth;
  if (document.documentElement.scrollWidth > vw) bad.push('page wider than screen: ' + document.documentElement.scrollWidth + '>' + vw);
  document.querySelectorAll('body *').forEach(e => {
    const r = e.getBoundingClientRect(), cs = getComputedStyle(e);
    if (r.width && r.right > vw + 0.5 && cs.position !== 'fixed' && cs.visibility !== 'hidden') bad.push('element past right edge: ' + (e.id || e.className || e.tagName));
  });
  document.querySelectorAll('.lab,.chip,.btn,.stat').forEach(e => {
    if (e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).textOverflow !== 'ellipsis') bad.push('content clipped: ' + e.textContent.trim().slice(0, 20));
  });
  const u = document.querySelector('.ring .unit'), ring = document.querySelector('.ring');
  if (u && ring) {
    const ub = u.getBoundingClientRect(), rb = ring.getBoundingClientRect(), cx = rb.left + rb.width / 2;
    if (Math.max(Math.abs(ub.left - cx), Math.abs(ub.right - cx)) > rb.width / 2 - 14) bad.push('ring label touches ring: ' + u.textContent);
  }
  return [...new Set(bad)];
}"""

# Drag across the whole battery chart; the tooltip must stay inside the card and inside its own box
SCRUB = """async () => {
  const bad = [], box = document.querySelector('#bchart'), tip = document.querySelector('#tip');
  if (!box) return bad;
  const r = box.getBoundingClientRect(), card = box.closest('.card').getBoundingClientRect();
  const xs = []; for (let i = 0; i <= 40; i++) xs.push(r.left + r.width * i / 40); xs.push(r.left - 80, r.right + 80);
  for (const x of xs) for (const y of [r.top + 4, r.top + r.height / 2, r.bottom - 4]) {
    box.dispatchEvent(new MouseEvent('mousemove', { clientX: x, clientY: y, bubbles: true }));
    if (!tip.classList.contains('on')) continue;
    const t = tip.getBoundingClientRect();
    if (t.left < card.left - 0.5 || t.right > card.right + 0.5) bad.push('tooltip leaves card: ' + tip.textContent);
    if (tip.scrollWidth > tip.clientWidth + 1 || [...tip.querySelectorAll('*')].some(c => { const q = c.getBoundingClientRect(); return q.right > t.right + 0.5 || q.left < t.left - 0.5; }))
      bad.push('tooltip content spills out of its box: ' + tip.textContent);
    if (document.documentElement.scrollWidth > innerWidth) bad.push('page grows while scrubbing');
  }
  box.dispatchEvent(new MouseEvent('mouseleave'));
  if (document.documentElement.scrollWidth > innerWidth) bad.push('page stays wide after scrubbing');
  return [...new Set(bad)].slice(0, 3);
}"""

# Drag across both bar charts; each tooltip must stay on screen, not cover the selected bar, and contain its text
BARSCRUB = """async () => {
  const bad = [];
  for (const [bars, tipSel] of [['#ubars', '#utip'], ['#lbars', '#ltip']]) {
    const box = document.querySelector(bars), tip = document.querySelector(tipSel);
    if (!box || !tip) { bad.push('missing ' + bars); continue; }
    box.scrollIntoView({ block: 'center' });
    const r = box.getBoundingClientRect();
    const xs = []; for (let i = 0; i < 24; i++) xs.push(r.left + r.width * (i + 0.5) / 24); xs.push(r.left - 60, r.right + 60);
    let shown = 0;
    for (const x of xs) {
      box.dispatchEvent(new MouseEvent('mousemove', { clientX: x, clientY: r.top + r.height / 2, bubbles: true }));
      if (!tip.classList.contains('on')) continue;
      shown++;
      const t = tip.getBoundingClientRect();
      if (t.left < 0 || t.right > innerWidth || t.top < 0 || t.bottom > innerHeight) bad.push(bars + ' tooltip leaves the screen: ' + tip.textContent.slice(0, 30));
      const sel = box.querySelector('.bar.sel');
      if (sel) { const q = sel.getBoundingClientRect(); if (!(t.bottom <= q.top || t.top >= q.bottom || t.right <= q.left || t.left >= q.right)) bad.push(bars + ' tooltip covers the selected bar'); }
      if (tip.scrollWidth > tip.clientWidth + 1 || [...tip.querySelectorAll('*')].some(c => { const q = c.getBoundingClientRect(); return q.right > t.right + 0.5 || q.left < t.left - 0.5; }))
        bad.push(bars + ' tooltip content spills: ' + tip.textContent.slice(0, 30));
      if (document.documentElement.scrollWidth > innerWidth) bad.push(bars + ' page grows while scrubbing');
      if (box.querySelectorAll('.bar.sel').length !== 1) bad.push(bars + ' selected bar not highlighted');
    }
    box.dispatchEvent(new MouseEvent('mouseleave'));
    if (tip.classList.contains('on')) bad.push(bars + ' tooltip stays after leaving');
    if ((D0.hours || []).length && !shown) bad.push(bars + ' tooltip never shown');
  }
  return [...new Set(bad)].slice(0, 4);
}"""

# Battery chart: charging and discharging parts are filled with their own colours
FILLS = """() => {
  const d = id => (document.getElementById(id) || {}).getAttribute ? document.getElementById(id).getAttribute('d') || '' : '';
  const has = id => /M[\d.]+ [\d.]+L/.test(d(id));
  const hasData = (D0.battery || []).length > 2;
  const charging = (D0.battery || []).some(p => p[2]), discharging = (D0.battery || []).some(p => !p[2]);
  const bad = [];
  if (hasData && charging && !has('bareaC')) bad.push('no charging fill');
  if (hasData && discharging && !has('bareaD')) bad.push('no discharging fill');
  const fc = getComputedStyle(document.getElementById('bareaC')).fill, fd = getComputedStyle(document.getElementById('bareaD')).fill;
  if (fc === fd) bad.push('charging and discharging fills use the same paint');
  return bad;
}"""

# Worst-case strings pushed through the live update path
STRESS = """() => {
  const d = JSON.parse(JSON.stringify(D0));
  d.gateway.device = { name: 'OnePlus 15T 备用短信转发网关设备一号机', sim1: '中国移动主号码长备注长备注长备注', sim2: '联通副卡也写了很长很长的备注',
    sims: [{ slot: 1, carrier: '中国移动通信集团北京有限公司' }, { slot: 2, carrier: 'China Unicom International' }], version: '3.5.0-beta.20261214' };
  d.gateway.ok = false; d.gateway.kind = 'api';
  d.gateway.reason = 'https://example.invalid/very/long/path/without/any/spaces/' + 'x'.repeat(80);
  d.failures = [{ ts: Date.now() - 6e4, kind: 'gateway', reason: 'Error:' + 'ECONNREFUSED_'.repeat(12) }].concat(d.failures || []);
  window.applyData(d, true);
  const t = document.querySelector('#toast'); t.textContent = '已更新' + '很长的提示'.repeat(20);
  t.style.opacity = 1; t.style.transform = 'translate(-50%,0)';
  const r = t.getBoundingClientRect();
  return r.left >= 0 && r.right <= innerWidth ? [] : ['toast wider than screen'];
}"""


async def main():
    issues = []
    async with async_playwright() as p:
        kw = {"executable_path": os.environ["CHROME"]} if os.environ.get("CHROME") else {}
        browser = await p.chromium.launch(args=["--no-sandbox"], **kw)

        # widgets
        for scheme in ("light", "dark"):
            pg = await browser.new_page(viewport={"width": 1220, "height": 900})
            errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
            await pg.goto((OUT / f"widgets_{scheme}.html").as_uri())
            await pg.wait_for_function("document.body.dataset.done==1", timeout=60000)
            issues += [f"widget/{scheme}: {x}" for x in sorted(set(await pg.evaluate("window.__ISSUES__")))]
            issues += [f"widget/{scheme}: JS {e}" for e in errs]
            if SHOTS: await pg.screenshot(path=str(OUT / f"widgets_{scheme}.png"), full_page=True)
            await pg.close()

        # dashboard
        for w in WIDTHS:
            for scheme in ("light", "dark"):
                ctx = await browser.new_context(viewport={"width": w, "height": 800}, color_scheme=scheme, reduced_motion="reduce")
                pg = await ctx.new_page()
                errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
                for v in VARIANTS:
                    await pg.goto((OUT / f"dash_{v}.html").as_uri()); await pg.wait_for_timeout(120)
                    found = await pg.evaluate(LAYOUT) + await pg.evaluate(SCRUB) + await pg.evaluate(BARSCRUB) + await pg.evaluate(FILLS)
                    if SHOTS and w == 375: await pg.screenshot(path=str(OUT / f"dash_{v}_{scheme}.png"), full_page=True)
                    issues += [f"dashboard/{w}/{scheme}/{v}: {x}" for x in found + [f"JS {e}" for e in errs]]
                    errs.clear()
                await pg.goto((OUT / "dash_charging.html").as_uri()); await pg.wait_for_timeout(120)
                found = await pg.evaluate(STRESS); await pg.wait_for_timeout(300)
                found += await pg.evaluate(LAYOUT) + await pg.evaluate(SCRUB) + await pg.evaluate(BARSCRUB)
                issues += [f"dashboard-stress/{w}/{scheme}: {x}" for x in found + [f"JS {e}" for e in errs]]
                await ctx.close()
        await browser.close()

    for x in issues: print("FAIL", x)
    print(f"UI checks: {len(issues)} issue(s)")
    sys.exit(1 if issues else 0)

asyncio.run(main())
