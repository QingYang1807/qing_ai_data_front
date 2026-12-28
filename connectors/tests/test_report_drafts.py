"""Directly exercise the report library and editor using a controlled save callback."""

import argparse
from pathlib import Path

from playwright.sync_api import expect, sync_playwright
from test_material import DOCUMENT, MALICIOUS, TABLE, button, start


def verify(browser, folder=None):
    errors = []
    page = start(browser, "report", errors)
    page.evaluate("""async () => {
      const {mountMaterial, mountLibrary} = await import('/material.js')
      const root = document.querySelector('main').shadowRoot.lastElementChild
      const search = document.createElement('input')
      search.id = 'query'
      const list = document.createElement('div')
      list.id = 'library'
      const filters = document.createElement('form')
      filters.id = 'filters'
      filters.append(search)
      document.body.prepend(filters, list)
      window.library = drafts => {
        window.stopList?.()
        window.stopList = mountLibrary(list, {drafts, open(id){window.opened = id}})
      }
      window.count = 0
      window.load = detail => {
        window.stopPanel?.()
        window.dirty = false
        window.stopPanel = mountMaterial(root,{
          detail, draft: window.stored,
          onDirty(value){window.dirty = value},
          async save(change){
            count++
            if (window.fail) throw Error('409')
            if (window.defer) await new Promise(resolve => {window.release = resolve})
            return window.stored = {
              ...change, id:'report1', version:count,
              revision:detail.revision, updated:1700000000, share_id:'share1'
            }
          }
        })
      }
    }""")
    title = page.get_by_label("报告标题")
    body = page.get_by_label("报告正文")
    page.evaluate("load", {**DOCUMENT, "revision": "first"})
    button(page, "编辑").click()
    title.fill("一季度复盘")
    body.fill(DOCUMENT["text"] + "\n\n核对完成。")
    button(page, "保存到报告库").click()
    expect(button(page, "保存修改")).to_be_disabled()
    assert not page.evaluate("dirty")
    page.evaluate("library([stored])")
    page.locator("#library").get_by_text("一季度复盘").click()
    assert page.evaluate("opened") == "report1"
    page.locator("#query").fill("不存在")
    expect(page.locator("#library")).not_to_contain_text("一季度复盘")
    page.locator("#query").fill("复盘")
    expect(page.locator("#library")).to_contain_text("一季度复盘")
    revised = {**DOCUMENT, "text": "新版本正文", "revision": "second"}
    page.evaluate("load", revised)
    expect(title).to_have_value("一季度复盘")
    expect(body).to_have_value("新版本正文\n\n核对完成。")
    expect(page.locator(".report-change")).to_contain_text("first")
    expect(page.locator(".report-change")).to_contain_text("second")
    button(page, "编辑").click()
    body.fill("人工改写。" + MALICIOUS)
    button(page, "保存修改").click()
    page.evaluate("load", {**revised, "revision": "third", "text": "第三版正文"})
    expect(body).to_have_value("人工改写。" + MALICIOUS)
    expect(page.locator(".report-change")).to_contain_text("第三版正文")
    assert page.locator("img").count() == 0
    for width in (276, 390, 1100):
        page.set_viewport_size({"width": width, "height": 860})
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
        if folder:
            folder.mkdir(parents=True, exist_ok=True)
            page.screenshot(path=folder / f"report-{width}.png", full_page=True)
    button(page, "编辑").click()
    title.fill("补充说明")
    page.evaluate("window.fail = true")
    button(page, "保存修改").click()
    expect(page.locator(".report-result")).to_contain_text("冲突")
    assert page.evaluate("dirty")
    page.evaluate("window.stored = null; window.fail = false")
    page.evaluate("load", {**TABLE, "revision": "table1"})
    button(page, "保存到报告库").click()
    assert page.evaluate("stored.payload") == {"linkedTitle": True}
    page.evaluate("load", {**TABLE, "revision": "table2", "name": "新表名", "rows": TABLE["rows"][:2]})
    expect(title).to_have_value("新表名")
    assert "2 行" in body.input_value()
    expect(page.locator("tbody tr")).to_have_count(2)
    button(page, "引用这行").nth(1).click()
    assert "北京" in body.input_value()
    page.evaluate("window.defer = true")
    button(page, "保存修改").click()
    expect(button(page, "保存修改")).to_be_disabled()
    button(page, "保存修改").dispatch_event("click")
    assert page.evaluate("count") == 5
    page.evaluate("stopPanel(); stopList(); release()")
    expect(page.locator(".report-material")).to_have_count(0)
    expect(page.locator("#library")).not_to_contain_text("一季度复盘")
    page.evaluate("library([])")
    expect(page.locator("#library")).to_be_hidden()
    assert not page.evaluate("Object.keys(localStorage).length + Object.keys(sessionStorage).length")
    assert not errors, errors
    page.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--screenshots", type=Path)
    args = parser.parse_args()
    with sync_playwright() as pw, pw.chromium.launch(channel="chrome", headless=True) as chrome:
        verify(chrome, args.screenshots)
        print("Report library and editor checks passed.")
