"""Two-account live browser acceptance for dataset products. Use a checkout with the products dashboard route."""

import argparse
import hashlib
import json
import os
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
from dataops.platform_api import create_app
from dataops.platform_auth import create_account
from dataops.platform_config import PlatformSettings
from dataops.platform_worker import drain_once
from playwright.sync_api import expect, sync_playwright


def serve(stack, command, directory, env, log, ready):
    output = stack.enter_context(log.open("w"))
    process = subprocess.Popen(
        command, cwd=directory, env=env, stdout=output, stderr=subprocess.STDOUT
    )

    def stop():
        if process.poll() is None:
            process.terminate()
            process.wait(15)

    stack.callback(stop)
    for _ in range(160):
        if process.poll() is not None:
            raise RuntimeError(f"Server stopped. See {log}")
        try:
            if httpx.get(ready, timeout=1, trust_env=False).is_success:
                return
        except httpx.RequestError:
            pass
        time.sleep(0.25)
    raise RuntimeError(f"Server did not become ready. See {log}")


def page_for(browser, origin, username, password, workspace, width):
    context = browser.new_context(
        viewport={"width": width, "height": 950}, accept_downloads=True
    )
    page = context.new_page()
    page.goto(origin + "/login")
    page.get_by_label("账号").fill(username)
    page.get_by_label("密码").fill(password)
    page.get_by_role("button", name="登录", exact=True).click()
    page.wait_for_url("**/dashboard**")
    query = urlencode(
        {
            "tenant": workspace["tenant_id"],
            "workspace": workspace["id"],
            "view": "products",
        }
    )
    page.goto(origin + "/dashboard?" + query)
    expect(page.get_by_role("heading", name="租户数据产品")).to_be_visible()
    return page


def capture(page, path):
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
    page.screenshot(path=path, full_page=True, animations="disabled")


def choose(page, label, option):
    button = (
        page.locator(".ops-select")
        .filter(has=page.get_by_text(label, exact=True))
        .get_by_role("button")
    )
    button.focus()
    button.press("Space")
    item = page.get_by_role("option", name=option, exact=True)
    expect(item).to_be_visible()
    item.click()


def verify_row_credentials(page, out):
    page.get_by_role("button", name="签发读取凭证").click()
    page.get_by_role("checkbox", name="name", exact=True).check()
    page.get_by_label("可读取的前几行").fill("1")
    choose(page, "凭证有效期", "5 分钟")
    capture(page, out / "mobile-row-settings.png")
    page.get_by_role("button", name="确认签发").click()
    masked = page.get_by_label("一次性读取凭证")
    expect(masked).to_have_attribute("type", "password")
    page.get_by_role("button", name="试读一行").click()
    expect(
        page.get_by_role("status").filter(has_text="试读成功，返回 1 行")
    ).to_be_visible()
    page.get_by_role("button", name="关闭凭证").click()
    expect(masked).to_have_count(0)
    page.get_by_role("button", name="撤销凭证", exact=True).click()
    page.get_by_role("button", name="确认撤销凭证", exact=True).click()
    expect(
        page.get_by_role("row").filter(has_text="前 1 行").get_by_text("已撤销")
    ).to_be_visible()
    capture(page, out / "mobile-row-revoked.png")


def main():
    args = argparse.ArgumentParser()
    args.add_argument("evidence", type=Path)
    args.add_argument(
        "--frontend", type=Path, default=Path(__file__).resolve().parents[1]
    )
    args.add_argument("--port", type=int, default=19594)
    args.add_argument(
        "--row-credentials",
        action="store_true",
        help="Also exercise approved row delivery",
    )
    options = args.parse_args()
    out = options.evidence.resolve()
    out.mkdir(parents=True, exist_ok=True)
    (out / "result.json").write_text('{"result":"running"}\n')
    started = time.perf_counter()
    # Force both the seed worker and the API onto this test run's local resources.
    for key in list(os.environ):
        if key.startswith("DATAOPS_"):
            del os.environ[key]
    origin = f"http://127.0.0.1:{options.port}"
    backend = f"http://127.0.0.1:{options.port + 1}"
    with (
        tempfile.TemporaryDirectory(prefix="dataops-products-browser-") as state,
        ExitStack() as stack,
    ):
        root = Path(state)
        settings = PlatformSettings(
            root=root,
            origin=origin,
            database_url=f"sqlite:///{root / 'fixture.sqlite3'}",
            api_key="",
            origin_secret="",
        )
        services = create_app(settings).state.services
        services.db.create_schema()
        passwords = {
            name: secrets.token_urlsafe(24)
            for name in ("product-maker", "product-reader")
        }
        for user, secret in passwords.items():
            create_account(services.db, user, secret)
        env = {
            key: value
            for key, value in os.environ.items()
            if not key.startswith("DATAOPS_")
        }
        env |= {
            "DATAOPS_DATABASE_URL": settings.database_url,
            "DATAOPS_STATE": state,
            "DATAOPS_ORIGIN": origin,
        }
        serve(
            stack,
            [
                sys.executable,
                "-m",
                "uvicorn",
                "dataops.platform_api:create_app",
                "--factory",
                "--host",
                "127.0.0.1",
                "--port",
                str(options.port + 1),
            ],
            options.frontend,
            env,
            out / "api.log",
            backend + "/api/dataops/health",
        )
        serve(
            stack,
            [
                "node",
                "node_modules/next/dist/bin/next",
                "dev",
                "--webpack",
                "--hostname",
                "127.0.0.1",
                "--port",
                str(options.port),
            ],
            options.frontend,
            env | {"DATAOPS_BACKEND_URL": backend, "NEXT_TELEMETRY_DISABLED": "1"},
            out / "web.log",
            origin + "/login",
        )
        api = stack.enter_context(
            httpx.Client(
                base_url=backend + "/api/dataops/",
                headers={"Origin": origin, "X-DataOps-Request": "1"},
                trust_env=False,
            )
        )
        api.post(
            "login",
            json={"username": "product-maker", "password": passwords["product-maker"]},
        ).raise_for_status()
        source = (
            api.post("workspaces", json={"name": "产品提供方"})
            .raise_for_status()
            .json()
        )
        target = (
            api.post(
                "workspaces",
                json={"name": "产品订阅方", "tenant_id": source["tenant_id"]},
            )
            .raise_for_status()
            .json()
        )
        api.post(
            f"workspaces/{target['id']}/members",
            json={"username": "product-reader", "role": "viewer"},
        ).raise_for_status()
        base = f"workspaces/{source['id']}"

        def release(content, previous=None):
            asset = (
                api.post(base + "/assets?name=company.csv", content=content)
                .raise_for_status()
                .json()
            )
            params = {"dataset_name": "companies"} | (
                {"expected_version": previous} if previous else {}
            )
            job = (
                api.post(
                    base + "/jobs",
                    json={
                        "asset_id": asset["id"],
                        "capability": "table.workflow",
                        "params": params,
                    },
                    headers={"Idempotency-Key": "export-" + (previous or "first")},
                )
                .raise_for_status()
                .json()
            )
            assert drain_once(services)
            assert (
                api.get(base + "/jobs/" + job["id"]).raise_for_status().json()["status"]
                == "succeeded"
            )
            return (
                api.get(base + "/datasets/companies")
                .raise_for_status()
                .json()["current_version_id"]
            )

        v1 = release(b"id,name\n1,Acme\n")
        with sync_playwright() as playwright:
            browser = playwright.chromium.launch(channel="chrome")
            maker = page_for(
                browser,
                origin,
                "product-maker",
                passwords["product-maker"],
                source,
                1366,
            )
            maker.get_by_role("button", name="上架数据集", exact=True).click()
            choose(maker, "已发布数据集", "companies")
            maker.get_by_label("产品名称").fill("企业主体名录")
            maker.get_by_label("产品说明").fill("按版本交付已验收的企业主体。")
            maker.get_by_role("button", name="确认上架").click()
            expect(maker.get_by_role("heading", name="企业主体名录")).to_be_visible()
            reader = page_for(
                browser,
                origin,
                "product-reader",
                passwords["product-reader"],
                target,
                390,
            )
            reader.get_by_role("button", name="查看 企业主体名录").click()
            selector = (
                reader.locator(".ops-select")
                .filter(has=reader.get_by_text("订阅方式", exact=True))
                .get_by_role("button")
            )
            selector.focus()
            selector.press("Space")
            expect(reader.get_by_role("option", name="固定版本")).to_be_visible()
            capture(reader, out / "mobile-picker.png")
            reader.keyboard.press("Escape")
            reader.get_by_role("button", name="申请订阅").click()
            expect(reader.get_by_text("待审批", exact=True)).to_be_visible()
            maker.bring_to_front()
            maker.get_by_role("button", name="刷新申请").click()
            maker.get_by_role("button", name="批准", exact=True).wait_for(timeout=20000)
            maker.get_by_role("button", name="批准", exact=True).click()
            expect(maker.get_by_text("已批准", exact=True)).to_be_visible()
            capture(maker, out / "desktop-approvals.png")
            reader.bring_to_front()
            reader.get_by_role("button", name="刷新订阅").click()
            reader.get_by_role("button", name="查看交付").click()
            expect(reader.get_by_text("订阅获批", exact=True)).to_be_visible()
            asset_id = api.get(base + "/datasets/companies").json()["versions"][0][
                "asset_id"
            ]
            assert (
                reader.request.get(
                    origin + f"/api/dataops/{base}/assets/{asset_id}/content"
                ).status
                == 404
            )
            if options.row_credentials:
                verify_row_credentials(reader, out)
            with reader.expect_download() as downloaded:
                reader.get_by_role("link", name="下载数据文件").click()
            local = root / "delivery.parquet"
            downloaded.value.save_as(local)
            with duckdb.connect() as connection:
                assert connection.read_parquet(str(local)).fetchall() == [("1", "Acme")]
            v2 = release(b"id,name\n2,Beta\n", v1)
            expect(reader.get_by_text("发布新版本", exact=True)).to_be_visible(
                timeout=22000
            )
            expect(reader.get_by_text(v2[:8], exact=True).first).to_be_visible()
            expect(
                reader.get_by_role("row")
                .filter(has_text="企业主体名录")
                .get_by_text(v2[:8], exact=True)
            ).to_be_visible(timeout=22000)
            capture(reader, out / "mobile-delivery.png")
            download_url = reader.get_by_role(
                "link", name="下载数据文件"
            ).get_attribute("href")
            maker.get_by_role("button", name="撤销", exact=True).click()
            maker.get_by_role("button", name="确认撤销", exact=True).click()
            expect(maker.get_by_text("已撤销", exact=True)).to_be_visible()
            reader.bring_to_front()
            reader.get_by_role("button", name="刷新订阅").click()
            expect(reader.get_by_text("已撤销", exact=True)).to_be_visible()
            expect(reader.get_by_role("link", name="下载数据文件")).to_have_count(0)
            assert reader.request.get(origin + download_url).status == 403
            browser.close()
            (out / "result.json").write_text(
                json.dumps(
                    {
                        "result": "passed",
                        "elapsed_seconds": round(time.perf_counter() - started, 2),
                        "source_version": v1,
                        "updated_version": v2,
                        "download_size": local.stat().st_size,
                        "sha256": hashlib.sha256(local.read_bytes()).hexdigest(),
                        "verified_row": ["1", "Acme"],
                        "revoked_download_status": 403,
                        "direct_source_asset_status": 404,
                        "row_credential_issued_read_revoked": options.row_credentials,
                        "widths": [390, 1366],
                        "real_model_calls": 0,
                    },
                    indent=2,
                )
                + "\n"
            )


if __name__ == "__main__":
    main()
