#!/usr/bin/env python3
"""Regenerate the documentation images in docs/images/ from mock data.

Everything is rendered from the real widget code with the fixtures in tests/ui/fixtures.js,
so screenshots never contain real keys, phone numbers, IP addresses or messages.

Usage:  node tests/ui/build-pages.js && python3 tools/screenshots.py
Needs:  pip install playwright pillow && python3 -m playwright install chromium   (or CHROME=/path/to/chrome)
"""
import asyncio, io, os, pathlib
from playwright.async_api import async_playwright
from PIL import Image

ROOT = pathlib.Path(__file__).resolve().parent.parent
PAGES = ROOT / "tests/ui/.out"
OUT = ROOT / "docs/images"
SCALE = 2                                   # retina PNGs
BG = {"light": (217, 221, 230), "dark": (0, 0, 0)}   # must match the widget page background
GAP = 16 * SCALE


def gif_frame(png: bytes, box=None, width=None):
    im = Image.open(io.BytesIO(png)).convert("RGB")
    if box: im = im.crop(box)
    if width and im.width != width: im = im.resize((width, round(im.height * width / im.width)), Image.LANCZOS)
    return im


def save_gif(frames, path, ms=40):
    # one shared palette keeps the file small and avoids flicker between frames
    pal = frames[len(frames) // 2].quantize(colors=128, method=Image.Quantize.MEDIANCUT)
    q = [f.quantize(palette=pal, dither=Image.Dither.NONE) for f in frames]
    q[0].save(path, save_all=True, append_images=q[1:], duration=ms, loop=0, optimize=True, disposal=1)


def grid(rows, bg):
    """rows: list of lists of PIL images -> one image, left-aligned rows."""
    w = max(sum(i.width for i in r) + GAP * (len(r) - 1) for r in rows) + 2 * GAP
    h = sum(max(i.height for i in r) for r in rows) + GAP * (len(rows) + 1)
    canvas = Image.new("RGB", (w, h), bg); y = GAP
    for r in rows:
        x = GAP
        for im in r: canvas.paste(im, (x, y)); x += im.width + GAP
        y += max(i.height for i in r) + GAP
    return canvas


async def widgets(browser):
    for scheme in ("light", "dark"):
        ctx = await browser.new_context(viewport={"width": 1220, "height": 900}, device_scale_factor=SCALE)
        pg = await ctx.new_page()
        await pg.goto((PAGES / f"widgets_{scheme}.html").as_uri())
        await pg.wait_for_function("document.body.dataset.done==1", timeout=60000)

        async def shot(variant, family):
            return Image.open(io.BytesIO(await pg.locator(f"#f_{variant}_{family}").screenshot())).convert("RGB")

        small, medium, large = await shot("charging", "small"), await shot("charging", "medium"), await shot("charging", "large")
        rect, circ = await shot("charging", "accessoryRectangular"), await shot("charging", "accessoryCircular")
        lock = Image.new("RGB", (max(rect.width, circ.width), rect.height + GAP + circ.height), BG[scheme])
        lock.paste(rect, (0, 0)); lock.paste(circ, (0, rect.height + GAP))
        grid([[small, medium], [large, lock]], BG[scheme]).save(OUT / f"widgets-{scheme}.png")

        states = [await shot(v, "medium") for v in ("charging", "down", "iphone", "config")]
        grid([states[:2], states[2:]], BG[scheme]).save(OUT / f"widget-states-{scheme}.png")
        await ctx.close()


async def dashboard(browser):
    shots = []
    for scheme in ("light", "dark"):
        ctx = await browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=SCALE,
                                        color_scheme=scheme, reduced_motion="reduce")
        pg = await ctx.new_page()
        await pg.goto((PAGES / "dash_charging.html").as_uri()); await pg.wait_for_timeout(300)
        shots.append(Image.open(io.BytesIO(await pg.screenshot())).convert("RGB"))
        await ctx.close()
    side = Image.new("RGB", (shots[0].width * 2 + GAP, shots[0].height), (128, 128, 128))
    side.paste(shots[0], (0, 0)); side.paste(shots[1], (shots[0].width + GAP, 0))
    side.save(OUT / "dashboard.png")


# simulate a data refresh: battery dropping off the charger, one failed hour, one new failure
UPDATE = """() => { const nd = JSON.parse(JSON.stringify(D0)); const b = nd.battery, n = b.length;
  for (let i = n - 40; i < n; i++) { b[i][1] = Math.max(8, Math.round(b[i][1] - (i - (n - 40)) * 0.9)); b[i][2] = 0; }
  Object.assign(nd.gateway, { level: b[n - 1][1], onPower: false, status: '放电中', plugged: '', ts: Date.now() });
  nd.hours[22].fail = 2; nd.hours[22].ok = 4; nd.hours[23].ms = 900;
  nd.failures.unshift({ ts: Date.now() - 30 * 60000, kind: 'gateway', reason: '请求超时：网关没有响应（可能被冻结、断网或隧道未就绪）' });
  window.applyData(nd, true); }"""


async def gifs(browser):
    ctx = await browser.new_context(viewport={"width": 390, "height": 760}, device_scale_factor=1, color_scheme="light")
    pg = await ctx.new_page()
    await pg.goto((PAGES / "dash_charging.html").as_uri())
    box = (0, 0, 390, 560)
    frames = []
    for _ in range(26):                       # first open: cards rise, ring and line spring in
        frames.append(gif_frame(await pg.screenshot(), box)); await pg.wait_for_timeout(30)
    for _ in range(12): frames.append(frames[-1])
    await pg.evaluate(UPDATE)
    for _ in range(34):                       # data change: path morph, number roll, ring spring
        frames.append(gif_frame(await pg.screenshot(), box)); await pg.wait_for_timeout(25)
    for _ in range(20): frames.append(frames[-1])
    save_gif(frames, OUT / "dashboard-animation.gif")

    # scrub across the battery chart, including the right edge where the tooltip must stay inside
    await pg.goto((PAGES / "dash_charging.html").as_uri()); await pg.wait_for_timeout(1200)
    chart = pg.locator("#bchart"); await chart.scroll_into_view_if_needed()
    bb = await chart.bounding_box(); card = await pg.evaluate(
        "() => { const r = document.querySelector('#bchart').closest('.card').getBoundingClientRect(); return [r.top, r.bottom]; }")
    crop = (0, max(0, int(card[0]) - 8), 390, int(card[1]) + 8)
    frames = []
    for i in range(0, 46):
        fx = 0.02 + 0.98 * i / 45
        await pg.mouse.move(bb["x"] + bb["width"] * fx, bb["y"] + bb["height"] * 0.5)
        await pg.wait_for_timeout(15); frames.append(gif_frame(await pg.screenshot(), crop))
    for _ in range(15): frames.append(frames[-1])
    save_gif(frames, OUT / "dashboard-scrub.gif", ms=45)

    # drag across the hourly success-rate bars (shows the failure reason) and then the latency bars
    await pg.goto((PAGES / "dash_down.html").as_uri()); await pg.wait_for_timeout(1200)
    await pg.evaluate("window.scrollTo(0, document.querySelector('#ubars').getBoundingClientRect().top + scrollY - 190)")
    await pg.wait_for_timeout(200)
    ub, lb = await pg.locator("#ubars").bounding_box(), await pg.locator("#lbars").bounding_box()
    bottom = await pg.evaluate("() => document.querySelector('#lbars').closest('.card').getBoundingClientRect().bottom")
    crop = (0, max(0, int(ub["y"]) - 150), 390, min(760, int(bottom) + 8))
    frames = []
    for i in list(range(23, 13, -1)) + [14, 15, 16]:          # success rate: from now backwards to the outage
        await pg.mouse.move(ub["x"] + ub["width"] * (i + 0.5) / 24, ub["y"] + ub["height"] / 2)
        await pg.wait_for_timeout(15)
        for _ in range(3): frames.append(gif_frame(await pg.screenshot(), crop))
    for _ in range(10): frames.append(frames[-1])
    for i in range(2, 22, 2):                                 # latency
        await pg.mouse.move(lb["x"] + lb["width"] * (i + 0.5) / 24, lb["y"] + lb["height"] / 2)
        await pg.wait_for_timeout(15)
        for _ in range(3): frames.append(gif_frame(await pg.screenshot(), crop))
    for _ in range(10): frames.append(frames[-1])
    save_gif(frames, OUT / "dashboard-bars.gif", ms=60)
    await ctx.close()


async def main():
    OUT.mkdir(parents=True, exist_ok=True)
    async with async_playwright() as p:
        kw = {"executable_path": os.environ["CHROME"]} if os.environ.get("CHROME") else {}
        browser = await p.chromium.launch(args=["--no-sandbox"], **kw)
        await widgets(browser); await dashboard(browser); await gifs(browser)
        await browser.close()
    for f in sorted(OUT.iterdir()):
        if f.suffix in (".png", ".gif"): print(f"{f.relative_to(ROOT)}  {f.stat().st_size // 1024} KB")

asyncio.run(main())
