"""Browser exercise for the standalone DataOps deck. No live accounts, files or services."""

from pathlib import Path

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
SITE = "https://slides.example.test"
PAGE = """<!doctype html><html lang=zh-CN><head><meta charset=utf-8>
<meta name=viewport content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'self'; connect-src 'none'">
<link rel=stylesheet href="/view.css"></head><body><div id=screen></div></body></html>"""
DETAIL = {
    "source": "metabase/metabase",
    "week_start": "2026-12-28",
    "as_of": "2026-12-27T16:01:00Z",
    "version_id": "test-version-1",
    "report_id": "test-report",
    "revision_id": "test-revision",
    "digest": "1" * 64,
    "sample_limit": 20,
    "total": 20,
    "rows": [
        {"topic": t, "source_count": n}
        for t, n in [
            ("导出", 1),
            ("权限", 1),
            ("报表时区", 2),
            ("图表展示", 2),
            ("主题与指标", 2),
            ("查询构建与聚合", 2),
            ("数据源与查询引擎", 2),
            ("向导", 2),
            ("实例监控与事件处置", 6),
        ]
    ],
}


def demo(browser, width=1120):
    page = browser.new_page(viewport={"width": width, "height": 960})
    page.set_default_timeout(3500)
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))

    def route(req):
        body = {
            SITE + "/": (PAGE, "text/html"),
            SITE + "/view.css": ((ROOT / "view.css").read_text(), "text/css"),
            SITE + "/view.js": ((ROOT / "view.js").read_text(), "text/javascript"),
        }.get(req.request.url)
        if body is None:
            errors.append("external request")
            req.abort()
            return
        req.fulfill(body=body[0], content_type=body[1])

    page.route("**/*", route)
    page.goto(SITE)
    page.evaluate(
        """async d => {
      const { mount } = await import('/view.js');
      window.saves = [];
      window.start = (canDownload, detail=d) => {
        window.stopDeck?.();
        window.stopDeck = mount(document.querySelector('#screen'), {
          detail, canDownload, download: async kind => { saves.push(kind); }
        });
      };
      start(true);
    }""",
        DETAIL,
    )
    return page, errors


def verify(browser):
    p, errors = demo(browser)

    def get(name):
        return p.get_by_role("button", name=name, exact=True)

    stage = p.locator(".studio-stage")
    counter = p.locator(".studio-counter")
    expect(counter).to_have_text("1 / 4")
    expect(get("上一页")).to_be_disabled()
    get("下一页").click()
    expect(stage).to_contain_text("20 条请求涉及 9 个主题")
    assert p.locator(".studio-bar").first.evaluate("(bar) => [bar.value,bar.max]") == [
        6,
        20,
    ]
    stage.press("ArrowRight")
    expect(counter).to_have_text("3 / 4")
    stage.press("End")
    expect(get("下一页")).to_be_disabled()
    expect(stage).to_contain_text("2026-12-28 00:01")
    get("第 1 页，封面").click()
    get("下载 PPTX 原件").click()
    assert p.evaluate("saves") == ["slides"]
    p.locator(".studio-sources summary").click()
    expect(p.locator(".studio-sources")).to_contain_text("test-version-1")
    for width in (1440, 950, 768, 390, 320):
        p.set_viewport_size({"width": width, "height": 844})
        for key in ("Home", "ArrowRight", "ArrowRight", "End"):
            stage.press(key)
            assert p.evaluate("document.documentElement.scrollWidth <= innerWidth")
            assert stage.evaluate("s => s.scrollWidth <= s.clientWidth")

    p.set_viewport_size({"width": 1300, "height": 820})
    for fallback in (False, True):
        p.evaluate("start(false)")
        expect(p.locator(".studio-download")).to_have_count(0)
        if fallback:
            p.evaluate(
                "document.querySelector('.studio-player').requestFullscreen = undefined"
            )
        get("全屏演示").click()
        get("退出全屏").wait_for()
        if not fallback:
            assert p.evaluate("!!document.fullscreenElement")
        else:
            expect(p.locator(".studio-modal")).to_be_visible()
        p.keyboard.press("ArrowRight")
        expect(counter).to_have_text("2 / 4")
        get("退出全屏").click()
        get("全屏演示").wait_for()
        expect(counter).to_have_text("2 / 4")
        get("全屏演示").click()
        get("退出全屏").wait_for()
        p.evaluate("stopDeck()")
        p.wait_for_function("!document.fullscreenElement")
        assert p.evaluate(
            "!document.body.textContent.trim() && !document.querySelector('dialog')"
        )

    p.evaluate(
        """d => {
      start(false,{...d, total:8, rows:[
        {topic:'<img src=x onerror=alert()>', source_count:1}, {topic:'B',source_count:7}
      ]});
    }""",
        DETAIL,
    )
    get("下一页").click()
    expect(stage).to_contain_text("<img src=x onerror=alert()>")
    expect(stage.locator("img")).to_have_count(0)
    expect(stage).to_contain_text("12%")
    assert p.evaluate("!localStorage.length && !sessionStorage.length")
    assert not errors, errors
    p.close()


if __name__ == "__main__":
    with (
        sync_playwright() as w,
        w.chromium.launch(channel="chrome", headless=True) as b,
    ):
        verify(b)
    print(
        "Slide navigation, responsive layout, download, fullscreen, teardown and text safety passed"
    )
