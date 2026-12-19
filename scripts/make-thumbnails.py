# /// script
# requires-python = ">=3.12"
# dependencies = ["playwright==1.66.0", "pillow==13.0.0"]
# [tool.uv]
# exclude-newer = "24 hours"
# ///
"""
Screenshot every tool for its card on the index page: site/thumbs/<slug>.webp, 480x300.

    uv run scripts/make-thumbnails.py              every tool
    uv run scripts/make-thumbnails.py ai-race ...  only these

Serves site/ on a free local port and drives the installed Google Chrome, so Playwright
downloads no browser. Each page is shot at 1280x800 (or its own 16:10 viewport) once the
network is idle and fonts are in, after the tool's settle time and clicks.
"""

import functools
import http.server
import io
import sys
import threading
from dataclasses import dataclass
from pathlib import Path

from PIL import Image
from playwright.sync_api import Error as PlaywrightError
from playwright.sync_api import sync_playwright

SITE = Path(__file__).resolve().parent.parent / "site"
OUT = SITE / "thumbs"
SIZE = (480, 300)

# Three.js pages get WebGL from SwiftShader in headless Chrome.
CHROME_ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]


@dataclass
class Tool:
    slug: str
    url: str  # relative to site/, or absolute
    wait: int = 1000  # ms to let it settle after load and after each click
    viewport: tuple[int, int] = (1280, 800)  # keep 16:10
    clicks: tuple[str, ...] = ()  # Playwright selectors, clicked in order


TOOLS = [
    Tool("family-code", "family-code.html"),
    Tool("adams-pokedex", "adams-pokedex/"),
    Tool("you-are-here", "you-are-here.html?skipintro", wait=4000),
    Tool("zonnekalender", "zonnekalender.html"),
    Tool("romeinse-cijfers", "romeinse-cijfers.html", viewport=(960, 600), clicks=("#leerBtn",)),
    Tool("kikkersprong", "kikkersprong.html", wait=4000, viewport=(960, 600), clicks=("#startBtn",)),
    Tool("rekenrace", "rekenrace.html", viewport=(960, 600), clicks=("#startBtn",)),
    Tool("knikkerbank", "knikkerbank.html", viewport=(800, 500)),
    Tool("bommen-graven", "bommen-graven.html"),
    Tool("ai-race", "ai-race/"),
    Tool("midnight-sky", "midnight-sky.html", wait=5000),
    Tool("planet-positions", "planet-positions.html", wait=2000),
    Tool("precession-equinoxes", "precession-equinoxes.html", wait=5000),
    Tool("rsvp-reader", "rsvp-reader.html", viewport=(800, 500), clicks=("text=Start Reading",)),
    Tool("adhd-self-test", "adhd-self-test.html", viewport=(960, 600)),
    Tool("city-comparison", "city-comparison/"),
    Tool("compounding-growth", "compounding-growth.html"),
    Tool("altalpha", "https://altalpha.timvink.nl/", wait=2000),
]


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def serve() -> str:
    server = http.server.ThreadingHTTPServer(
        ("127.0.0.1", 0), functools.partial(QuietHandler, directory=SITE)
    )
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return f"http://127.0.0.1:{server.server_port}/"


def shoot(browser, base: str, tool: Tool) -> bytes:
    width, height = tool.viewport
    context = browser.new_context(
        viewport={"width": width, "height": height},
        device_scale_factor=1,
        color_scheme="light",
        service_workers="block",
    )
    try:
        page = context.new_page()
        response = page.goto(
            tool.url if "://" in tool.url else base + tool.url, wait_until="load"
        )
        if response is None or not response.ok:
            raise RuntimeError(f"HTTP {response.status if response else 'no response'}")
        try:
            page.wait_for_load_state("networkidle", timeout=15_000)
        except PlaywrightError:
            pass  # a page that keeps polling still gets its picture
        page.evaluate("document.fonts.ready.then(() => null)")
        page.wait_for_timeout(tool.wait)
        for selector in tool.clicks:
            page.click(selector)
            page.wait_for_timeout(tool.wait)
        page.evaluate("scrollTo(0, 0)")
        return page.screenshot(type="png")
    finally:
        context.close()


def main(slugs: list[str]) -> int:
    known = {tool.slug: tool for tool in TOOLS}
    if unknown := [slug for slug in slugs if slug not in known]:
        sys.exit(f"Unknown slug: {', '.join(unknown)}. Known: {', '.join(known)}")
    tools = [known[slug] for slug in slugs] if slugs else TOOLS

    OUT.mkdir(exist_ok=True)
    base = serve()
    failed = []
    with sync_playwright() as p:
        browser = p.chromium.launch(channel="chrome", args=CHROME_ARGS)
        for tool in tools:
            try:
                png = shoot(browser, base, tool)
            except (PlaywrightError, RuntimeError) as error:
                print(f"{tool.slug}: skipped, {str(error).splitlines()[0]}")
                failed.append(tool.slug)
                continue
            path = OUT / f"{tool.slug}.webp"
            image = Image.open(io.BytesIO(png)).convert("RGB").resize(SIZE, Image.LANCZOS)
            image.save(path, "WEBP", quality=75, method=6)
            print(f"{tool.slug}: {path.stat().st_size / 1024:.1f} KB")
        browser.close()
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
