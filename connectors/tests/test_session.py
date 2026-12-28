"""Exercise the packaged login links and loss of the DataOps session with simulated responses."""

import subprocess
import sys
import tempfile
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright


def check(browser, folder, product, width):
    host = "https://product.example.test"
    root = "https://data.qingyang.ai"
    page = browser.new_page(viewport={"width": width, "height": 780})
    signed_in = False
    dataset = dict(id="source", workspace="示例", kind="dataset", name="月报", stamp="grant", revision="v1")

    def serve(route):
        url = route.request.url
        if url.startswith(host + "/s/dataops/"):
            route.fulfill(path=folder / product / urlsplit(url).path.lstrip("/"))
        elif url == root + "/api/dataops/subscriptions/" + product + "/materials":
            route.fulfill(
                status=200 if signed_in else 401,
                headers={"Access-Control-Allow-Origin": host, "Access-Control-Allow-Credentials": "true"},
                json=dict(items=[dataset], account="editor") if signed_in else {},
            )
        else:
            route.abort()

    page.route("**/*", serve)
    page.goto(host + "/s/dataops/materials.html")
    login = page.get_by_role("link", name="统一登录")
    ordinary = page.get_by_role("link", name="登录 DataOps")
    expect(login).to_have_attribute("href", root + "/api/dataops/sso")
    expect(login).to_have_attribute("rel", "noreferrer")
    expect(ordinary).to_have_attribute("href", root + "/login")
    expect(login).to_be_visible()
    assert page.locator("#materials .box").evaluate("e=>e.scrollWidth<=e.clientWidth")
    signed_in = True
    page.get_by_role("button", name="刷新").click()
    expect(page.locator(".state")).to_contain_text("DataOps 账号 editor")
    expect(login).to_be_hidden()
    expect(ordinary).to_be_hidden()
    expect(page.locator("option")).to_have_count(2)
    signed_in = False
    page.get_by_role("button", name="刷新").click()
    expect(login).to_be_visible()
    expect(page.locator("option")).to_have_count(0)
    expect(page.locator(".state")).not_to_contain_text("editor")
    page.close()
    print(product, width, "login links and logout passed")


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as dest, sync_playwright() as playwright:
        base = Path(__file__).resolve().parents[1]
        subprocess.run([sys.executable, "-B", str(base / "build.py"), dest], check=True)
        with playwright.chromium.launch(channel="chrome") as chromium:
            for site in ("chatbi", "report", "slides"):
                for size in (320, 1280):
                    check(chromium, Path(dest), site, size)
