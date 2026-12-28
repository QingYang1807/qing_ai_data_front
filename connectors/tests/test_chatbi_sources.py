"""ChatBI's standalone sources and optional DataOps sources must remain separate."""
from pathlib import Path
import argparse

from playwright.sync_api import expect, sync_playwright
from test_material import TABLE, DOCUMENT, MALICIOUS, start


def check(browser, assets=None, screenshots=None):
    errors = []
    for width in (390, 1280):
        p = start(browser, "chatbi", errors)
        p.set_viewport_size({"width": width, "height": 830})
        if assets:
            p.route("https://product.example.test/chatbi.css", lambda r: r.fulfill(path=assets))
            p.add_style_tag(url="/chatbi.css")
        p.evaluate("""async ({data,paper}) => {
          const { mountLibrary } = await import('/material.js')
          const host = document.createElement('div')
          host.className = 'qy-library'
          document.body.insertAdjacentHTML('beforeend',
            '<div id="root"><div class="canvas"><main><div class="content"><h1>数据源</h1><div class="stack">' +
            '<div class="source-grid"><article class="panel selected"><button class="row"><b>全渠道零售</b>' +
            '<small>示例</small></button><p class="hint">90 行 · v1 · 模拟数据</p></article></div>' +
            '</div></div></main></div></div>')
          const grid = document.querySelector('.source-grid')
          grid.before(host)
          window.items = [
            {id:'orders',kind:'dataset',workspace:'客户服务',revision:'abc123456',name:data.name},
            {id:'review',kind:'document',workspace:'客户服务',revision:'def567890',name:paper.name},
          ]
          window.responses = 0
          window.mount = (items) => {
            window.stopCards?.()
            window.stopCards = mountLibrary(host, {items,openSource: id => {
              window.responses++
              window.opened=id
              window.openPanel(id === 'orders'?data:paper)
            }})
          }
          mount(items)
        }""", dict(data=TABLE, paper=DOCUMENT))
        cards = p.locator(".source-grid [data-dataops-source]")
        expect(cards).to_have_count(2)
        expect(cards.first).to_contain_text("客户服务")
        expect(cards.first).to_contain_text(TABLE["name"])
        expect(cards.last).to_contain_text(DOCUMENT["name"])
        if screenshots:
            p.screenshot(path=screenshots / f"chatbi-sources-{width}.png")
        assert p.evaluate("document.documentElement.scrollWidth <= innerWidth")
        cards.first.click()
        assert p.evaluate("opened") == "orders"
        expect(p.get_by_label("分组字段")).to_be_visible()
        cards.last.click()
        assert p.evaluate("opened") == "review"
        expect(p.get_by_label("查找原文")).to_be_visible()
        expect(p.locator(".source-grid .selected")).to_contain_text("全渠道零售")
        p.evaluate("""() => {
            const grid=document.querySelector('.source-grid')
            window.oldCard=grid.querySelector('[data-dataops-source]')
            grid.replaceChildren(grid.querySelector('.selected'))
        }""")
        expect(cards).to_have_count(2)
        p.evaluate("mount([]);oldCard.click()")
        assert p.evaluate("responses") == 2
        expect(cards).to_have_count(0)
        p.evaluate("name=>mount([{...items[0],name}])", MALICIOUS)
        expect(cards.first).to_contain_text(MALICIOUS)
        expect(cards.first.locator("img")).to_have_count(0)
        p.evaluate("""() => {
            stopCards()
            document.querySelector('.source-grid').remove()
            mount(items)
        }""")
        p.locator(".qy-library summary").click()
        p.locator(".qy-library [data-dataops-source]").first.click()
        assert p.evaluate("responses") == 3
        p.evaluate("stopCards()")
        expect(p.locator(".qy-library button")).to_have_count(0)
        assert p.evaluate("localStorage.length + sessionStorage.length") == 0
        p.close()
        print("ChatBI same-page source cards, refresh and teardown passed", width)
    assert not errors, errors


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--assets", type=Path, help="Optional path to ChatBI's production CSS build")
    parser.add_argument("--screenshots", type=Path)
    options = parser.parse_args()
    if options.screenshots:
        options.screenshots.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as pw, pw.chromium.launch(channel="chrome", headless=True) as b:
        check(b, options.assets, options.screenshots)
