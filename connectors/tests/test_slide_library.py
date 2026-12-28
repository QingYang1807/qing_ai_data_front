"""PPT native-library integration. Run directly with Playwright and Chrome installed."""
from pathlib import Path
import argparse
from playwright.sync_api import expect, sync_playwright
from test_material import DOCUMENT, TABLE, HOST, MALICIOUS, start, button, capture


def prepare(page):
    page.route(HOST + "/static/covers/*.jpg", lambda r: r.fulfill(status=204))
    page.evaluate("""async () => {
        const { mountLibrary, mountMaterial } = await import('/material.js')
        const root = document.querySelector('main').shadowRoot.lastElementChild
        document.body.insertAdjacentHTML('beforeend',
          '<div id="app"><div class="view-library"><div class="side-recent"><p>还没有文稿</p></div></div>' +
          '<input id="search"><select id="scope"><option value="">全部文稿</option>' +
          '<option value="private">个人文稿</option><option value="team">团队文稿</option></select>' +
          '<div class="qy-library"></div><div id="results"><div class="empty">空文稿</div></div></div>')
        const host = document.querySelector('.qy-library')
        window.mount = (drafts) => {
          window.release?.()
          window.release = mountLibrary(host, {drafts,open: id=>window.opened=id})
        }
        window.edit = (detail,draft=null) => {
          window.stopPanel?.()
          window.dirty=false
          window.fail=false
          window.calls=0
          window.stopPanel = mountMaterial(root,{detail,draft,onDirty:v=>window.dirty=v,
            async save({title,payload}){
              window.calls++
              if (window.fail) throw Error('private server message')
              if (window.hold) await new Promise(resolve => window.resume=resolve)
              return window.saved = {id:'A',share_id:'S',revision:detail.revision,version:1,
                title,updated:1700000000,payload}
            }})
        }
    }""")


def cards(page):
    page.evaluate("mount([saved])")
    deck = page.locator("#results .deckcard[data-dataops-draft]")
    expect(deck).to_have_count(1)
    expect(deck).to_contain_text("本月工单分析")
    expect(page.locator(".side-recent button")).to_contain_text("本月工单分析")
    expect(page.locator("#results .empty")).not_to_be_visible()
    page.locator("#search").fill("不存在")
    expect(deck).to_have_count(0)
    expect(page.locator("#results .empty")).to_be_visible()
    page.locator("#search").fill("工单")
    page.locator("#scope").select_option("team")
    expect(deck).to_have_count(0)
    page.locator("#scope").select_option("private")
    expect(deck).to_have_count(1)
    page.evaluate("""document.querySelector('#results').innerHTML =
        '<div class="deckgrid"><button data-deck="legacy">旧文稿</button></div>'""")
    expect(deck).to_have_count(1)
    deck.click()
    assert page.evaluate("opened") == "A"
    page.evaluate("release()")
    expect(deck).to_have_count(0)
    expect(page.locator("[data-deck]")).to_have_text("旧文稿")
    expect(page.locator(".side-recent")).to_have_text("还没有文稿")
    page.evaluate("document.querySelector('#results').remove();mount([saved])")
    expect(page.locator(".qy-library button")).to_have_count(1)
    page.evaluate("mount([])")
    expect(page.locator(".qy-library button")).to_have_count(0)


def check(browser, directory):
    errors = []
    for width in (276, 370, 1100):
        page = start(browser, "slides", errors)
        page.set_viewport_size({"width": width, "height": 844})
        prepare(page)
        page.evaluate("detail=>edit(detail)", dict(TABLE, revision="first"))
        name = page.get_by_label("文稿名称")
        name.fill("本月工单分析")
        button(page, "下一页").click()
        page.get_by_label("本页标题").fill("门店金额对照")
        page.evaluate("fail=true")
        button(page, "保存到我的文稿").click()
        expect(page.locator(".slides-save-status")).to_contain_text("未保存")
        assert page.evaluate("dirty && !window.saved")
        assert "private server message" not in page.locator(".slides-material").inner_text()
        page.evaluate("fail=false;hold=true")
        button(page, "保存到我的文稿").click()
        expect(button(page, "保存到我的文稿")).to_be_disabled()
        assert page.evaluate("calls") == 2
        page.evaluate("hold=false;resume()")
        expect(button(page, "保存修改")).to_be_visible()
        assert not page.evaluate("dirty")
        assert "12.5" not in page.evaluate("JSON.stringify(saved.payload)")
        cards(page)
        changed = dict(TABLE, revision="second", rows=[["变更后", 300, "研发", "B"]])
        page.evaluate("detail=>edit(detail,saved)", changed)
        expect(name).to_have_value("本月工单分析")
        stage = page.locator(".slides-stage")
        expect(stage).to_contain_text("门店金额对照")
        expect(stage).to_contain_text("变更后")
        expect(page.locator(".slides-material")).to_contain_text("来源已更新")
        page.get_by_label("本页要点").fill(MALICIOUS)
        capture(page, directory, "slides-reopen", width)
        button(page, "保存修改").click()
        assert not page.evaluate("dirty")
        page.evaluate("detail=>edit(detail,saved)", changed)
        expect(stage).to_contain_text(MALICIOUS)
        button(page, "还原本页").click()
        expect(stage).to_contain_text("变更后")
        assert page.evaluate("dirty")
        page.evaluate("detail=>edit(detail)", dict(DOCUMENT, revision="first"))
        name.fill("工作回顾")
        button(page, "下一页").click()
        page.get_by_label("本页要点").fill("手动补充")
        button(page, "保存到我的文稿").click()
        page.evaluate("detail=>edit(detail,saved)", dict(DOCUMENT, revision="next", text="# 更新标题\n新内容"))
        expect(stage).to_contain_text("更新标题")
        expect(stage).to_contain_text("手动补充")
        page.locator(".slides-original summary").click()
        expect(page.locator(".slides-original")).to_contain_text("新内容")
        page.evaluate("hold=true")
        name.fill("新版季度回顾")
        button(page, "保存修改").click()
        page.evaluate("stopPanel();resume()")
        expect(page.locator(".slides-material")).to_have_count(0)
        assert page.evaluate("dirty")
        assert page.evaluate("localStorage.length + sessionStorage.length") == 0
        page.close()
    assert not errors, errors


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--screenshots", type=Path)
    options = parser.parse_args()
    if options.screenshots:
        options.screenshots.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as pw, pw.chromium.launch(channel="chrome", headless=True) as b:
        check(b, options.screenshots)
    print("PPT save, reload, search, update and teardown passed at 276/370/1100")
