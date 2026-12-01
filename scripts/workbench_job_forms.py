import json
import re
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.parse import urlencode

import duckdb
from playwright.sync_api import expect


def check_parameter_jobs(page, width, scope, asset, api, origin, capture, completed):
    base = "/workspaces/" + scope["workspace"]

    def open_choices(source):
        page.goto(
            origin
            + "/dashboard?"
            + urlencode(scope | {"view": "jobs", "asset": source})
        )
        selector = page.locator(".ops-select").filter(
            has=page.get_by_text("处理方式", exact=True)
        )
        selector.get_by_role("button").click()
        expect(page.get_by_role("listbox")).to_be_visible()

    open_choices(asset)
    expect(page.get_by_role("option", name="数据契约验收")).to_be_visible()
    expect(page.get_by_role("option", name="跨文件按键去重")).to_have_count(0)
    page.keyboard.press("Escape")
    with TemporaryDirectory() as directory, duckdb.connect() as sql:
        source = Path(directory) / "records.parquet"
        sql.sql(
            "select * from (values (1, 1, 'current'), (1, 2, 'old'), (2, 1, 'other')) t(id, rank, name)"
        ).write_parquet(str(source))
        parquet_id = (
            api.post(
                base + "/assets",
                params={"name": source.name},
                content=source.read_bytes(),
            )
            .raise_for_status()
            .json()["id"]
        )
        open_choices(parquet_id)
        page.get_by_role("option", name="跨文件按键去重").click()
        params = page.get_by_role("textbox", name="参数 JSON", exact=True)
        expect(params).to_be_visible()
        assert json.loads(params.input_value()) == {
            "key": "company_id",
            "priority": "source_rank",
        }
        params.fill('{"key":"id"}')
        submit = page.get_by_role("button", name="运行任务", exact=True)
        submit.click()
        expect(
            page.get_by_role("alert").filter(has_text="缺少必填参数：priority")
        ).to_be_visible()
        dataset = f"ui-ranked-{width}"
        params.fill(
            json.dumps(
                {"key": "id", "priority": "rank", "dataset_name": dataset}, indent=2
            )
        )
        capture(page, f"{width}-job-json")

        def run():
            with page.expect_response(
                lambda response: (
                    response.request.method == "POST"
                    and response.url.endswith(base + "/jobs")
                )
            ) as sent:
                submit.click()
            assert sent.value.status == 202, sent.value.text()
            job_id = sent.value.json()["id"]
            expect(page).to_have_url(re.compile("job=" + job_id))
            return completed(api, base + "/jobs/" + job_id)

        first = run()
        assert first["params"] == {
            "key": "id",
            "priority": "rank",
            "dataset_name": dataset,
            "expected_version": None,
        }
        artifact = first["outputs"]["dataset"]
        assert (
            api.get(base + "/datasets/" + dataset)
            .raise_for_status()
            .json()["versions"][0]["asset_id"]
            == artifact
        )
        output = Path(directory) / "result.parquet"
        output.write_bytes(
            api.get(base + "/assets/" + artifact + "/content")
            .raise_for_status()
            .content
        )
        assert sql.read_parquet(str(output)).order("id").fetchall() == [
            (1, 1, "current"),
            (2, 1, "other"),
        ]
        open_choices(artifact)
        page.get_by_role("option", name="数据契约验收").click()
        contract = {
            "name": "company-stage",
            "not_null": ["id"],
            "unique": [["id"]],
            "min_rows": 2,
        }
        params.fill(json.dumps({"contract": contract}, indent=2))
        verified = run()
        assert verified["params"] == {"contract": contract}
        quality = (
            api.get(base + "/assets/" + verified["outputs"]["quality"] + "/content")
            .raise_for_status()
            .json()
        )
        assert quality["quality_status"] == "passed"
    monitor = page.viewport_size
    page.goto(origin + "/dashboard?" + urlencode(scope | {"view": "jobs"}))
    table = page.locator("table.ops-job-table")
    row = (
        table.get_by_role("row")
        .filter(has=page.locator('strong[title="table.deduplicate"]'))
        .first
    )
    link = row.get_by_role("link", name="查看详情", exact=True)
    expect(table.get_by_role("columnheader")).to_have_count(4)
    for size in [390, 320] if width == 390 else [width]:
        page.set_viewport_size({"width": size, "height": monitor["height"]})
        expect(link).to_be_visible()
        expect(link).to_have_attribute("href", re.compile("job="))
        if size <= 520:
            expect(row.locator("strong")).to_have_css("white-space", "nowrap")
            expect(link.locator(".ops-job-action-prefix")).to_be_hidden()
            assert page.evaluate(
                "document.documentElement.scrollWidth === window.innerWidth"
            )
            assert table.evaluate(
                "el => el.parentElement.scrollWidth === el.parentElement.clientWidth"
            )
            assert link.evaluate("""el => {
                const range = new Range()
                range.selectNode(el.querySelector("span").lastChild)
                const lines = [...range.getClientRects()].filter(rect => rect.width && rect.height)
                const cell = el.closest("td").getBoundingClientRect()
                return lines.length === 1 && lines[0].left >= cell.left && lines[0].right <= cell.right && el.clientHeight >= 32
            }""")
        else:
            expect(link.locator(".ops-job-action-prefix")).to_be_visible()
            expect(link.locator("svg")).to_be_visible()
        capture(page, f"{size}-job-table")
    link.click()
    expect(page).to_have_url(re.compile("job="))
    page.set_viewport_size(monitor)
    print(
        f"{width}px: scoped discovery, required keys, published dedup winners and independent data contract verified."
    )
