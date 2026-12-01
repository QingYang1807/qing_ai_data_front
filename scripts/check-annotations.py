"""Exercise both sides of annotation review in Chrome against disposable local storage."""

import json
import os
import re
import secrets
import subprocess
import sys
import tempfile
import time
from contextlib import ExitStack
from pathlib import Path
from urllib.parse import urlencode

import duckdb
import httpx
from dataops.platform_auth import create_account
from dataops.platform_config import PlatformSettings, Services
from dataops.platform_tenants import initialize_tenants
from playwright.sync_api import expect, sync_playwright

FRONT = Path(__file__).resolve().parents[1]
ORIGIN = "http://127.0.0.1:19480"
BACKEND = "http://127.0.0.1:19481"


def stop(process):
    if process.poll() is None:
        process.terminate()
        process.wait(timeout=15)


def ready(url):
    for _ in range(125):
        try:
            if httpx.get(url, timeout=1, trust_env=False).is_success:
                return
        except httpx.RequestError:
            pass
        time.sleep(0.2)
    raise RuntimeError(f"Fixture server failed to start: {url}")


def login(browser, width, username, password):
    context = browser.new_context(
        viewport={"width": width, "height": 1050}, accept_downloads=True
    )
    page = context.new_page()
    page.goto(ORIGIN + "/login")
    page.get_by_label("账号").fill(username)
    page.get_by_label("密码").fill(password)
    page.get_by_role("button", name="登录", exact=True).click()
    expect(page).to_have_url(re.compile(r"/dashboard"))
    return page


def capture(page, out, name):
    assert page.evaluate(
        "document.documentElement.scrollWidth <= window.innerWidth + 1"
    ), (page.url, name)
    page.screenshot(path=out / (name + ".png"), full_page=True, animations="disabled")


def field(page, label):
    return (
        page.locator(".ops-select")
        .filter(has=page.get_by_text(label, exact=True))
        .get_by_role("button")
    )


def seed(api, password):
    api.post(
        "/login", json={"username": "annotation-author", "password": password}
    ).raise_for_status()
    workspace = (
        api.post("/workspaces", json={"name": "配对标注验收"}).raise_for_status().json()
    )
    path = "/workspaces/" + workspace["id"]
    api.post(
        path + "/members", json={"username": "annotation-reviewer", "role": "editor"}
    ).raise_for_status()
    records = (
        ["id,name,region", "01,Acme,US"]
        + [f"{i:02},Beta {i},CA" for i in range(2, 21)]
        + ["21,Acme Inc,US"]
    )
    asset = api.post(
        path + "/assets?name=companies-annotation.csv",
        content=("\n".join(records) + "\n").encode(),
    )
    return workspace, asset.raise_for_status().json()


def run(out, api, workspace, asset, passwords):
    route = (
        ORIGIN
        + "/dashboard?"
        + urlencode(
            {
                "tenant": workspace["tenant_id"],
                "workspace": workspace["id"],
                "view": "annotations",
            }
        )
    )
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(channel="chrome")
        author = login(
            browser, 1440, "annotation-author", passwords["annotation-author"]
        )
        author.goto(route)
        expect(
            author.get_by_role("heading", name="数据标注", exact=True)
        ).to_be_visible()
        author.get_by_label("项目名称").fill("企业主体验收")
        selector = field(author, "来源表格")
        selector.focus()
        selector.press("Space")
        search = author.get_by_role("searchbox", name="搜索来源表格")
        expect(search).to_be_focused()
        search.fill("companies-annotation")
        expect(author.get_by_role("option", name=asset["name"])).to_be_visible()
        search.press("ArrowDown")
        search.press("Enter")
        for col in ("id", "name", "region"):
            author.get_by_role("checkbox", name=col, exact=True).check()
        author.get_by_role("button", name="创建标注项目").click()
        expect(author.get_by_role("heading", name="来源证据")).to_be_visible()
        author.get_by_role("button", name="选择第 1 行为记录 A", exact=True).click()
        author.get_by_role("button", name="下一页", exact=True).click()
        author.get_by_role("button", name="选择第 21 行为记录 B", exact=True).click()
        expect(
            author.get_by_role("columnheader", name="记录 A · 第 1 行")
        ).to_be_visible()
        expect(
            author.get_by_role("columnheader", name="记录 B · 第 21 行")
        ).to_be_visible()
        field(author, "实体匹配结论").click()
        author.get_by_role("option", name="匹配", exact=True).click()
        author.get_by_label("依据备注").fill("合成夹具中的同一企业")
        capture(author, out, "chrome-1440-pair-across-pages")
        author.get_by_role("button", name="提交复核").click()
        expect(
            author.get_by_text("已提交，等待另一位成员复核。", exact=True)
        ).to_be_visible()
        expect(
            author.get_by_text(
                "该标注由你提交，需要另一位工作区编辑者复核。", exact=True
            )
        ).to_be_visible()
        expect(author.get_by_role("button", name="通过标注")).to_have_count(0)
        author.get_by_role("button", name="导出金标 Parquet").click()
        expect(
            author.get_by_role("alert").get_by_text(
                "至少需要一条已独立复核的匹配或不匹配结论。"
            )
        ).to_be_visible()
        capture(author, out, "chrome-1440-author-pending")

        reviewer = login(
            browser, 390, "annotation-reviewer", passwords["annotation-reviewer"]
        )
        reviewer.goto(route)
        expect(
            reviewer.get_by_role("heading", name="数据标注", exact=True)
        ).to_be_visible()
        shortcut = reviewer.get_by_role("link", name="前往独立复核", exact=True)
        shortcut.focus()
        shortcut.press("Enter")
        expect(reviewer).to_have_url(re.compile("#annotation-review$"))
        expect(reviewer.locator("#annotation-review")).to_be_focused()
        reviewer.get_by_label("复核备注").fill("已核对夹具证据")
        capture(reviewer, out, "chrome-390-independent-review")
        reviewer.get_by_role("button", name="通过标注").click()
        expect(reviewer.get_by_text("已通过复核。", exact=True)).to_be_visible()
        expect(
            reviewer.get_by_text(re.compile("复核人 annotation-reviewer"))
        ).to_be_visible()
        capture(reviewer, out, "chrome-390-approved")

        author.reload()
        expect(
            author.get_by_text(re.compile("复核人 annotation-reviewer"))
        ).to_be_visible()
        author.get_by_role("button", name="导出金标 Parquet").click()
        expect(author.get_by_text("金标资产已保存", exact=True)).to_be_visible()
        capture(author, out, "chrome-1440-gold-exported")
        with author.expect_download() as event:
            author.get_by_role("link", name="下载 Parquet", exact=True).click()
        parquet = out / "company-gold.parquet"
        event.value.save_as(parquet)
        with duckdb.connect() as connection:
            table = connection.read_parquet(str(parquet))
            assert table.project(
                "source_asset_id, source_sha256, verdict, left_offset, right_offset, annotator, reviewer"
            ).fetchall() == [
                (
                    asset["id"],
                    asset["sha256"],
                    "match",
                    0,
                    20,
                    "annotation-author",
                    "annotation-reviewer",
                ),
            ]
        author.get_by_role("link", name="查看资产", exact=True).click()
        expect(author.get_by_role("heading", name="资产库", exact=True)).to_be_visible()
        expect(author.get_by_text("数据血缘", exact=True)).to_be_visible()
        browser.close()
    response = (
        api.get("/workspaces/" + workspace["id"] + "/audit").raise_for_status().json()
    )
    observed = {event["action"] for event in response["items"]}
    assert {
        "annotation.project_created",
        "annotation.submitted",
        "annotation.reviewed",
        "annotation.exported",
    } <= observed
    summary = {
        "desktop": 1440,
        "mobile": 390,
        "reviewed": 1,
        "downloaded_parquet_rows": 1,
        "fixture": "synthetic",
    }
    (out / "annotation-check.json").write_text(
        json.dumps(summary, ensure_ascii=False) + "\n"
    )
    print(json.dumps(summary))


def main():
    out = Path(sys.argv[1]).resolve()
    out.mkdir(exist_ok=True, parents=True)
    for name in tuple(os.environ):
        if name.startswith("DATAOPS_"):
            del os.environ[name]
    passwords = {
        name: secrets.token_urlsafe(24)
        for name in ("annotation-author", "annotation-reviewer")
    }
    with (
        tempfile.TemporaryDirectory(prefix="dataops-annotation-chrome-") as temporary,
        ExitStack() as stack,
    ):
        root = Path(temporary)
        services = Services(PlatformSettings(root=root, origin=ORIGIN))
        services.db.create_schema()
        initialize_tenants(services.db)
        for username, password in passwords.items():
            create_account(services.db, username, password)
        backend_log = stack.enter_context((out / "annotation-api.log").open("w"))
        backend = subprocess.Popen(
            [
                sys.executable,
                "-m",
                "uvicorn",
                "dataops.platform_api:create_app",
                "--factory",
                "--host",
                "127.0.0.1",
                "--port",
                "19481",
            ],
            stdout=backend_log,
            stderr=subprocess.STDOUT,
            env=os.environ
            | {
                "DATAOPS_STATE": temporary,
                "DATAOPS_ORIGIN": ORIGIN,
            },
        )
        stack.callback(stop, backend)
        ready(BACKEND + "/api/dataops/health")
        front_log = stack.enter_context((out / "annotation-web.log").open("w"))
        web = subprocess.Popen(
            [
                "node",
                "node_modules/next/dist/bin/next",
                "dev",
                "--webpack",
                "--hostname",
                "127.0.0.1",
                "--port",
                "19480",
            ],
            cwd=FRONT,
            stdout=front_log,
            stderr=subprocess.STDOUT,
            env=os.environ
            | {
                "DATAOPS_BACKEND_URL": BACKEND,
                "NEXT_TELEMETRY_DISABLED": "1",
            },
        )
        stack.callback(stop, web)
        ready(ORIGIN + "/login")
        with httpx.Client(
            base_url=BACKEND + "/api/dataops/",
            headers={"Origin": ORIGIN, "X-DataOps-Request": "1"},
            trust_env=False,
        ) as api:
            workspace, asset = seed(api, passwords["annotation-author"])
            run(out, api, workspace, asset, passwords)


if __name__ == "__main__":
    main()
