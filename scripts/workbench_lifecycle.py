"""Use the real browser, API, Worker and generated files for lifecycle checks."""

from urllib.parse import urlencode

from playwright.sync_api import expect


def field(page, label):
    return page.locator(".ops-select").filter(has=page.get_by_text(label, exact=True)).get_by_role("button")


def check_analysis(page, width, scope, asset, api, origin, capture):
    base = "/workspaces/" + scope["workspace"]
    name = api.get(base + "/assets/" + asset).raise_for_status().json()["name"]
    page.goto(origin + "/dashboard?" + urlencode(scope | {"view": "analysis"}))
    expect(page.get_by_role("heading", name="分析与合成")).to_be_visible()
    table = field(page, "表格资产")
    table.focus()
    table.press("Space")
    search = page.get_by_role("searchbox", name="搜索表格资产")
    expect(search).to_be_focused()
    search.fill(name[:12])
    expect(page.get_by_role("option", name=name)).to_be_visible()
    popup = page.locator(".ops-select-popover").bounding_box()
    assert popup["x"] >= 0 and popup["x"] + popup["width"] <= width + 1, popup
    capture(page, f"{width}-analysis-select-open")
    search.press("ArrowDown")
    search.press("Enter")
    expect(table).to_contain_text(name)
    group = field(page, "分组字段 1")
    group.click()
    page.get_by_role("option", name="name", exact=True).click()
    page.get_by_role("button", name="统计", exact=True).click()
    expect(page.get_by_text("记录数最多的 3 个分组")).to_be_visible(timeout=30000)
    expect(page.get_by_role("meter")).to_have_count(3)
    expect(page.get_by_role("cell", name="Alpha", exact=True)).to_be_visible()
    capture(page, f"{width}-analysis-result")
    page.get_by_label("总行数", exact=True).fill("12")
    page.get_by_label("唯一企业数", exact=True).fill("8")
    page.get_by_label("每隔几行缺失企业名称").fill("3")
    page.get_by_role("button", name="生成 Parquet").click()
    expect(page.get_by_text("共 12 行", exact=True)).to_be_visible(timeout=30000)
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
    asset_link = page.get_by_role("link", name="在资产库查看").get_attribute("href")
    assert "asset=" in asset_link
    capture(page, f"{width}-synthesis-result")
    print(f"Chrome {width}px: keyboard table picker, real aggregation chart and 12-row synthesis verified.")
