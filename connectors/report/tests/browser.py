"""Run with Python Playwright + Chrome. No HTTP server or external requests."""
import base64
import json
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

VIEW = Path(__file__).resolve().parent.parent
FIXTURE = {
    "week_start": "2026-12-28",
    "report_id": "r_" + "c" * 24,
    "revision_id": "rev_" + "b" * 24,
    "markdown": """# 公开功能请求周报

GitHub 仓库 `example/example` 的这批功能请求去重后共 **3 条**，涉及 2 个主题。

## 各主题的独立来源数

- 图表展示（2 条）
- 查询构建与聚合（1 条）

每条原始请求只计一次，归入一个主题。

## 核对依据

- 汇总 SHA-256 `SAMPLE`""",
}


def exercise(page, detail, capture):
    page.set_default_timeout(4000)
    page.set_content(
        "<!doctype html><html lang='zh-CN'><meta charset='utf-8'>"
        "<style>body{padding:12px;margin:0}</style><main></main></html>"
    )
    page.add_style_tag(content=(VIEW / "view.css").read_text())
    page.add_script_tag(
        type="module",
        content=(VIEW / "view.js").read_text()
        + """
        window.calls = [];
        window.show = (detail, canDownload=true) => {
           window.release?.();
           window.release = mount(document.querySelector("main"), {
             detail, canDownload, download(kind) { window.calls.push(kind); }
           });
        };""",
    )
    page.wait_for_function("typeof window.show === 'function'")
    page.evaluate("sample => window.show(sample)", detail)
    paper = page.locator(".reader-paper")
    assert "公开功能请求周报" in paper.inner_text()
    if capture:
        print(base64.b64encode(page.screenshot()).decode())
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    page.get_by_label("大字阅读").click()
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    page.get_by_label("恢复字号").click()
    page.get_by_label("定位章节或主题").select_option(label="图表展示")
    assert "图表展示" in page.locator(".reader-target").inner_text()
    query = page.get_by_label("在报告中查找")
    query.fill("主题")
    query.press("Enter")
    assert page.locator(".reader-matches").inner_text().startswith("1/")
    page.get_by_label("下一处").click()
    assert page.locator(".reader-matches").inner_text().startswith("2/")
    query.press("Shift+Enter")
    assert page.locator(".reader-matches").inner_text().startswith("1/")
    query.press("Escape")
    assert page.locator("mark").count() == 0
    query.fill("(?")
    assert page.locator(".reader-matches").inner_text() == "无匹配"
    page.get_by_label("下载 Markdown").click()
    assert page.evaluate("window.calls") == ["report"]
    page.evaluate("window.old = document.querySelector('.reader-save')")
    hostile = r"\<img src=x onerror=alert(1)\>"
    sample = {**FIXTURE, "markdown": FIXTURE["markdown"].replace("图表展示", hostile)}
    page.evaluate("data => window.show(data, false)", sample)
    assert "<img src=x onerror=alert(1)>" in paper.inner_text()
    assert page.locator("img, .reader-save").count() == 0
    page.evaluate("window.old.click()")
    assert page.evaluate("window.calls") == ["report"]
    page.evaluate("window.release()")
    assert page.locator("main").inner_text() == ""


if __name__ == "__main__":
    detail = json.loads(Path(sys.argv[1]).read_text()) if len(sys.argv) > 1 else FIXTURE
    with sync_playwright() as api, api.chromium.launch(channel="chrome") as browser:
        for size in [320, 390, 768, 1440]:
            p = browser.new_page(viewport={"width": size, "height": 870}, locale="zh-CN")
            requests, errors = [], []
            p.on("request", lambda req, seen=requests: seen.append(req.url))
            p.on("pageerror", lambda err, seen=errors: seen.append(str(err)))
            exercise(p, detail, len(sys.argv) > 2 and size in (390, 1440))
            assert not requests and not errors
            print(size, "ok")
            p.close()
