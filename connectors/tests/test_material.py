"""Exercise the three optional native panels inside a ShadowRoot. Requires Chrome + Playwright."""
import argparse
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
HOST = "https://product.example.test"
TABLE = {
    "kind": "dataset",
    "name": "服务台工单",
    "columns": ["来源", "金额", "部门", "备注"],
    "rows": [
        ["上海", 12.5, "运营", "A"],
        ["北京", "7.5", "销售", "B"],
        ["上海", -4, "运营", "C"],
        ["深圳", None, "服务", "D"],
        ["深圳", False, "运营", "E"],
        ["北京", "25", "销售", "F"],
    ],
}
DOCUMENT = {
    "kind": "document",
    "name": "业务回顾",
    "text": "# 开放数据\n上海有两个来源，合计三次采集。\n上海已发布新版本。\n\n## 数据口径\n不包含已归档资料。",
}
MALICIOUS = "<img src=x onerror=alert(1)>"


def start(browser, product, errors):
    page = browser.new_page(locale="zh-CN", service_workers="block")
    page.set_default_timeout(3000)
    page.on("pageerror", lambda err: errors.append(str(err)))
    page.on(
        "console",
        lambda msg: errors.append(msg.text) if "Content Security Policy" in msg.text else None,
    )

    def handle(route):
        path = route.request.url
        if path == HOST + "/":
            route.fulfill(
                headers={"Content-Security-Policy": "default-src 'self'; connect-src 'none'; form-action 'none'"},
                content_type="text/html; charset=utf-8",
                body='<!doctype html><meta name="viewport" content="width=device-width"><main></main>',
            )
        elif path == HOST + "/materials.css":
            route.fulfill(path=ROOT / "materials.css")
        elif path in (HOST + "/material.js", HOST + "/material.css"):
            route.fulfill(path=ROOT / product / path.rsplit("/", 1)[-1])
        else:
            errors.append("Unexpected request")
            route.abort()

    page.route("**/*", handle)
    page.goto(HOST)
    page.evaluate("""async () => {
      const { mountMaterial } = await import('/material.js')
      const host = document.querySelector('main').attachShadow({mode:'open'})
      const root = document.createElement('div')
      for (const href of ['/materials.css', '/material.css']) {
        const css = document.createElement('link')
        css.href = href
        css.rel = 'stylesheet'
        await new Promise((resolve, reject) => {
          css.onload = resolve; css.onerror = reject
          host.append(css)
        })
      }
      host.append(root)
      window.openPanel = detail => {
        window.stopPanel?.()
        window.dirty = false
        window.stopPanel = mountMaterial(root,{detail, onDirty: value => {window.dirty = value}})
      }
    }""")
    return page


def button(page, label):
    return page.get_by_role("button", name=label, exact=True)


def capture(page, directory, label, width):
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    assert page.locator("main").evaluate("""h => {
      const r = h.shadowRoot.lastElementChild
      return r.scrollWidth <= r.clientWidth+1 && r.scrollHeight > 50 &&
        Array.from(r.querySelectorAll('button,input,select,textarea')).every(
          n => !n.clientWidth || n.getBoundingClientRect().height >= 40)
    }""")
    if directory and width in (370, 1100):
        page.screenshot(path=directory / f"{label}-{width}.png", full_page=True, caret="initial")


def chatbi(page, directory, width):
    page.evaluate("openPanel", TABLE)
    page.get_by_label("分组字段").select_option("0")
    page.get_by_label("计算方式").select_option("sum")
    page.get_by_label("数值字段").select_option("1")
    bars = page.locator(".bi-bar")
    expect(bars).to_have_count(3)
    expect(bars.nth(0)).to_contain_text("北京")
    expect(bars.nth(0)).to_contain_text("32.5")
    expect(bars.nth(1)).to_contain_text("8.5")
    expect(bars.nth(2)).to_contain_text("—")
    expect(page.locator(".bi-note")).to_contain_text("已排除 2")
    capture(page, directory, "chatbi-table", width)
    page.get_by_label("排序").select_option("asc")
    expect(bars.first).to_contain_text("上海")
    bars.first.click()
    expect(page.locator("tbody tr")).to_have_count(2)
    button(page, "图表").click()
    page.get_by_label("计算方式").select_option("avg")
    expect(bars.first).to_contain_text("4.25")
    page.get_by_label("筛选数据").fill("运营")
    expect(page.locator(".bi-result")).to_have_text("3 / 6 行 · 2 组")
    page.get_by_label("计算方式").select_option("min")
    expect(bars.first).to_contain_text("-4")
    page.get_by_label("计算方式").select_option("max")
    expect(bars.first).to_contain_text("12.5")
    page.get_by_label("筛选数据").fill("杭州")
    expect(page.locator(".bi-empty")).to_be_visible()
    page.evaluate("openPanel", DOCUMENT)
    query = page.get_by_label("查找原文")
    query.fill("上海")
    expect(page.locator(".bi-result")).to_contain_text("2 处匹配")
    button(page, "下一处").click()
    expect(page.locator(".bi-result")).to_contain_text("第 2 处")
    capture(page, directory, "chatbi-document", width)
    query.fill(".*")
    expect(page.locator(".bi-result")).to_contain_text("0 处匹配")
    page.evaluate("openPanel", {**DOCUMENT, "text": MALICIOUS})
    expect(page.locator("article")).to_contain_text(MALICIOUS)


def report(page, directory, width):
    page.evaluate("openPanel", TABLE)
    expect(page.locator(".report-preview")).to_contain_text("6 行")
    expect(page.locator("tbody tr")).to_have_count(6)
    capture(page, directory, "report-table", width)
    button(page, "引用这行").nth(2).click()
    assert "金额：-4" in page.get_by_label("报告正文").input_value()
    assert page.evaluate("dirty")
    button(page, "预览").click()
    expect(page.locator(".report-preview")).to_contain_text("金额：-4")
    page.evaluate("openPanel", DOCUMENT)
    expect(page.locator(".report-preview")).to_contain_text("不包含已归档资料。")
    capture(page, directory, "report-document", width)
    button(page, "编辑").click()
    page.get_by_label("报告标题").fill("修订稿")
    page.get_by_label("报告正文").fill(MALICIOUS)
    assert page.evaluate("dirty")
    button(page, "预览").click()
    expect(page.locator(".report-preview")).to_contain_text(MALICIOUS)
    button(page, "还原本版").click()
    expect(page.locator(".report-preview")).to_contain_text("业务回顾")
    assert not page.evaluate("dirty")
    button(page, "撤销还原").click()
    assert page.evaluate("dirty")
    expect(page.locator(".report-preview")).to_contain_text(MALICIOUS)


def slides(page, directory, width):
    page.evaluate("openPanel", TABLE)
    stage = page.locator(".slides-stage")
    counter = page.locator(".slides-page")
    expect(counter).to_have_text("1 / 5")
    expect(stage).to_contain_text("6 行数据")
    button(page, "下一页").click()
    expect(stage).to_contain_text("金额：12.5")
    capture(page, directory, "slides-table", width)
    page.get_by_label("本页标题").fill("服务台分析")
    page.get_by_label("本页要点").fill("查明异常原因")
    assert page.evaluate("dirty")
    button(page, "下一页").click()
    expect(stage).to_contain_text("备注：C")
    button(page, "上一页").click()
    expect(stage).to_contain_text("查明异常原因")
    button(page, "放映").click()
    expect(page.get_by_role("dialog")).to_be_visible()
    expect(stage).to_contain_text("服务台分析")
    page.keyboard.press("End")
    expect(stage).to_contain_text("备注：F")
    expect(counter).to_have_text("5 / 5")
    page.keyboard.press("Escape")
    expect(page.get_by_role("dialog")).to_have_count(0)
    page.evaluate("openPanel", DOCUMENT)
    button(page, "下一页").click()
    expect(stage).to_contain_text("上海有两个来源")
    capture(page, directory, "slides-document", width)
    page.get_by_label("本页要点").fill(MALICIOUS)
    button(page, "放映").click()
    page.keyboard.press("ArrowRight")
    expect(stage).to_contain_text("数据口径")
    button(page, "结束放映").click()
    button(page, "上一页").click()
    expect(stage).to_contain_text(MALICIOUS)
    button(page, "放映").click()  # Verify revocation while presenting.


def check(browser, directory):
    if directory:
        directory.mkdir(exist_ok=True, parents=True)
    errors = []
    for task in (chatbi, report, slides):
        page = start(browser, task.__name__, errors)
        for width in (276, 370, 690, 1100):
            page.set_viewport_size({"width": width, "height": 860})
            task(page, directory, width)
            unexpected = page.locator("img,script,[style]").evaluate_all(
                "nodes=>nodes.map(el=>[el.tagName,el.getAttribute('style'),el.getRootNode()===document])"
            )
            assert not unexpected, unexpected
            page.evaluate("stopPanel()")
            assert page.locator("main").evaluate("""h => {
              const r=h.shadowRoot.lastElementChild
              return !r.childNodes.length && !document.fullscreenElement &&
                !localStorage.length && !sessionStorage.length
            }""")
            assert not errors, errors
            print(task.__name__, width, "ok", flush=True)
        page.set_viewport_size({"width": 276, "height": 800})
        page.evaluate(
            """() => openPanel({
                name:'长表',kind:'dataset',
                columns:Array.from({length:80},(_,i)=>String(i)),
                rows: Array.from({length:5000},(_,r)=>Array.from({length:80},(_,c)=>
                    c===0 ? '条目'.repeat(80)+r : c+'-'+r))
            })"""
        )
        if task is chatbi:
            expect(page.locator(".bi-result")).to_contain_text("5,000 / 5,000")
            button(page, "下一页").click()
            page.get_by_label("筛选数据").fill("79-4999")
            expect(page.locator(".bi-result")).to_contain_text("1 / 5,000")
        elif task is report:
            button(page, "下一页").click()
            button(page, "引用这行").first.click()
            assert "79-10" in page.get_by_label("报告正文").input_value()
        else:
            button(page, "放映").click()
            page.keyboard.press("End")
            expect(page.locator(".slides-stage")).to_contain_text("79-4999")
            button(page, "结束放映").click()
        capture(page, None, "wide", 276)
        page.evaluate("stopPanel()")
        page.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--screenshots", type=Path)
    args = parser.parse_args()
    with sync_playwright() as pw, pw.chromium.launch(channel="chrome", headless=True) as instance:
        check(instance, args.screenshots)
