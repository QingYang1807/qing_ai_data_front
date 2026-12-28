"""Chrome interaction and in-page isolation checks. No server, credentials or external network."""
import argparse
import json
from pathlib import Path

from playwright.sync_api import expect, sync_playwright


ROOT = Path(__file__).resolve().parents[1]
ORIGIN = "https://chatbi.example.test"
FIELDS = ("week_start", "source", "version_id", "total", "question", "digest", "as_of", "rows")
SAMPLE = {
    "week_start": "2026-12-28",
    "as_of": "2026-12-28T04:44:55+00:00",
    "source": "owner/issues",
    "version_id": "version-1",
    "digest": "1" * 64,
    "question": "按 topic 统计 source_count",
    "total": 7,
    "rows": [
        {"topic": "数据接入", "source_count": 2},
        {"topic": "分析图表", "source_count": 3},
        {"topic": "定时采集", "source_count": 2},
    ],
}


def boot(browser):
    page = browser.new_page(locale="zh-CN", service_workers="block")
    page.set_default_timeout(2500)
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))

    def respond(route):
        url = route.request.url
        if url == ORIGIN + "/":
            return route.fulfill(
                content_type="text/html; charset=utf-8",
                headers={"Content-Security-Policy": "default-src 'self'; connect-src 'none'; form-action 'none'"},
                body="""<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/view.css">
                <main></main>""",
            )
        if url in (ORIGIN + "/view.js", ORIGIN + "/view.css"):
            return route.fulfill(path=ROOT / url.rsplit("/", 1)[1])
        errors.append("Unexpected request")
        route.abort()

    page.route("**/*", respond)
    page.goto(ORIGIN)
    page.evaluate("""async () => {
      const { mount } = await import('/view.js')
      window.render = data => {
        if (window.destroy) window.destroy()
        window.destroy = mount(document.querySelector('main'), {detail: data, canDownload: false})
      }
    }""")
    return page, errors


def run(page, errors, args):
    page.evaluate("render", SAMPLE)
    page.get_by_role("button", name="哪个主题最多？").click()
    status = page.get_by_role("status")
    expect(status).to_contain_text("分析图表")
    expect(status).to_contain_text("42.9%")
    field = page.get_by_label("向本版数据提问")

    def ask(question):
        field.fill(question)
        field.press("Enter")

    ask("前 2 个主题")
    expect(status).to_contain_text("含并列")
    expect(status).to_contain_text("7 条")
    ask("分析图表占比是多少？")
    expect(status).to_contain_text("42.9%")
    ask("超过 3 条")
    expect(page.locator(".bi-empty")).to_be_visible()
    ask("谁提交了原始数据？")
    expect(field).to_have_attribute("aria-invalid", "true")
    page.get_by_role("button", name="查看全部").click()
    page.get_by_label("排序").select_option(label="来源数从低到高")
    expect(page.locator(".bi-count").first).to_have_text("2 条")
    page.get_by_role("button", name="数据明细").click()
    expect(page.locator("tbody tr")).to_have_count(3)
    page.get_by_label("筛选主题").fill("定时")
    expect(page.locator("tbody tr")).to_have_count(1)
    expect(page.locator("tfoot")).to_contain_text("28.6%")
    page.get_by_role("button", name="重置").click()
    page.get_by_role("button", name="图表", exact=True).click()
    page.get_by_role("button", name="只看分析图表", exact=False).click()
    expect(status).to_contain_text("3 条")
    page.get_by_role("button", name="查询依据").click()
    expect(page.locator(".bi-evidence")).to_contain_text("version-1")

    page.evaluate("render", {**SAMPLE, "total": 8})
    expect(page.get_by_role("alert")).to_be_visible()
    expect(page.locator(".bi-mark")).to_have_count(0)
    page.evaluate("render", {**SAMPLE, "rows": [SAMPLE["rows"][0]] * 2, "total": 4})
    expect(page.get_by_role("alert")).to_be_visible()
    row = {"topic": "<img src=/private>危险文本" * 3, "source_count": 7}
    page.evaluate("render", {**SAMPLE, "rows": [row]})
    expect(page.locator("img")).to_have_count(0)
    expect(page.locator(".bi-topic")).to_have_text(row["topic"])

    sample = SAMPLE
    if args.aggregate:
        data = json.loads(args.aggregate.read_text())
        sample = {key: data[key] for key in FIELDS}
    page.evaluate("render", sample)
    for width in [1440, 768, 390, 320]:
        page.set_viewport_size({"width": width, "height": 884})
        page.get_by_role("button", name="图表", exact=True).click()
        expect(page.locator(".bi-mark")).to_have_count(len(sample["rows"]))
        for tab in ["图表", "数据明细", "查询依据"]:
            page.get_by_role("button", name=tab, exact=True).click()
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), (width, tab)
            if args.evidence:
                path = args.evidence / f"{width}-{tab}.png"
                page.screenshot(path=path, full_page=True)
    page.evaluate("destroy()")
    assert page.locator("main").inner_text() == ""
    assert page.evaluate("sessionStorage.length + localStorage.length") == 0
    assert not errors, errors
    print("PASS", len(sample["rows"]), "topics", sample["total"], "requests", "4 widths")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--aggregate", type=Path)
    parser.add_argument("--evidence", type=Path)
    args = parser.parse_args()
    with sync_playwright() as pw, pw.chromium.launch(channel="chrome") as browser:
        run(*boot(browser), args)
