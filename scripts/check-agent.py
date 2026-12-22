"""Exercise a real DataOps chat with a dedicated account and synthetic acceptance data.

Run from the paired workspace with the platform Python. Defaults to preview.py.
For a deployed instance use DATAOPS_CHECK_ACCOUNT (private JSON with origin, username,
password and optionally workspace), DATAOPS_CHECK_OUT (empty evidence directory).
"""

import csv
import hashlib
import json
import os
import re
import time
from pathlib import Path
from urllib.parse import parse_qs, urlsplit
from uuid import uuid4

import httpx
from openpyxl import load_workbook
from playwright.sync_api import expect, sync_playwright

root = Path(__file__).resolve().parents[2]
local = root / ".local"
out = Path(os.getenv("DATAOPS_CHECK_OUT", root / ".agent" / "browser"))
out.mkdir(parents=True, exist_ok=True)
fixture = root / "backend/platform/tests/fixtures/companies.csv"
if account := os.getenv("DATAOPS_CHECK_ACCOUNT"):
    config = json.loads(Path(account).read_text())
else:
    config = dict(
        origin="http://127.0.0.1:19640",
        username="workbench",
        password=(local / "登录信息.txt").read_text().split("密码  ")[1].strip(),
        workspace=(local / "workspace").read_text().strip(),
    )
origin = config["origin"]
api = httpx.Client(
    base_url=origin + "/api/dataops/",
    headers={"Origin": origin, "X-DataOps-Request": "1"},
    timeout=60,
    trust_env=False,
)
api.post(
    "login", json={k: config[k] for k in ("username", "password")}
).raise_for_status()
ws = config.get("workspace")
if not ws:
    ws = (
        api.post("workspaces", json={"name": "Data Agent 独立验收"})
        .raise_for_status()
        .json()["id"]
    )
    Path(account).write_text(json.dumps(config | {"workspace": ws}))
base = f"workspaces/{ws}"


def get(path):
    return api.get(base + path).raise_for_status().json()


def seed():
    if not any(d["name"] == "companies" for d in get("/datasets")["items"]):
        asset = (
            api.post(base + "/assets?name=companies.csv", content=fixture.read_bytes())
            .raise_for_status()
            .json()
        )
        job = (
            api.post(
                base + "/jobs",
                headers={"Idempotency-Key": str(uuid4())},
                json={
                    "capability": "table.snapshot",
                    "asset_id": asset["id"],
                    "params": {"dataset_name": "companies"},
                },
            )
            .raise_for_status()
            .json()
        )
        for _ in range(80):
            state = get("/jobs/" + job["id"])["status"]
            if state == "succeeded":
                break
            assert state != "failed"
            time.sleep(1)
    data = get("/datasets/companies")
    return next(v for v in data["versions"] if v["id"] == data["current_version_id"])


def digest():
    return hashlib.sha256(
        api.get(base + "/assets/" + sample["asset_id"] + "/content")
        .raise_for_status()
        .content
    ).hexdigest()


sample = seed()
source = digest()
errors = []
steps = []


def save(name, payload):
    (out / (name + ".json")).write_text(
        json.dumps(payload, ensure_ascii=False, indent=2)
    )


def button(name):
    return page.get_by_role("button", name=name, exact=True)


def snap(name, el=None):
    if el:
        el.evaluate("e=>e.scrollIntoView({block:'start'})")
    page.wait_for_timeout(300)
    page.screenshot(path=out / (name + ".png"), animations="disabled")


def ask(name, question, expected):
    box = page.get_by_label("输入消息", exact=True)
    box.fill(question)
    start = time.monotonic()
    with page.expect_response(
        lambda r: r.request.method == "POST" and r.url.endswith("/chat/messages")
    ) as waiting:
        box.press("Enter")
    response = waiting.value
    assert response.status == 202, response.status
    chat = response.json()["id"]
    page.wait_for_url(lambda u: parse_qs(urlsplit(u).query).get("chat") == [chat])
    while time.monotonic() - start < 180:
        row = get("/chat/sessions/" + chat)["items"][-1]
        if row["status"] != "running":
            break
        page.wait_for_timeout(600)
    save(name, row)
    tools = [t["name"] for t in row["trace"]]
    steps.append(
        dict(
            action=name,
            seconds=round(time.monotonic() - start, 2),
            model=row["model"],
            tools=tools,
            status=row["status"],
        )
    )
    print(steps[-1], row.get("error"), row["answer"][:85], flush=True)
    assert row["status"] == "done" and row["message"] == question and expected in tools
    expect(box).to_be_enabled(timeout=20000)
    return row


def ready(name, revision=1, full=False):
    start = time.monotonic()
    expect(work).to_have_attribute("data-revision", str(revision), timeout=120000)
    expect(work).to_have_attribute(
        "data-stage", "全量已完成" if full else "试跑完成", timeout=120000
    )
    data = get("/agent/workbenches/" + work.get_attribute("data-workbench"))
    save(name, data)
    assert data["report"]["quality_status"] == "passed"
    assert data["dataset_version_id"] == sample["id"]
    assert data["full"] if full else data["trial"] and not data["full"]
    steps.append(
        dict(
            action=name,
            seconds=round(time.monotonic() - start, 2),
            model=data["model"],
            revision=data["revision"],
            stage=data["stage"],
            params=data["params"],
        )
    )
    print(steps[-1], flush=True)
    snap(name, work)
    return data


def download(role, ext, stem):
    attr = "data-download" + ("-xlsx" if ext == "xlsx" else "")
    link = work.locator(f'a[{attr}="{role}"]').first
    with page.expect_download(timeout=45000) as pending:
        link.click()
    file = out / (stem + "-" + role + "." + ext)
    pending.value.save_as(file)
    if ext == "csv":
        with file.open(encoding="utf-8-sig") as f:
            return list(csv.DictReader(f))
    book = load_workbook(file, read_only=True)
    header, *rows = list(book.active.values)
    book.close()
    return [
        dict(zip(header, [str(x) if x is not None else "" for x in row], strict=True))
        for row in rows
    ]


def drill(value, ref, ids):
    bar = work.locator(
        '[data-block-type="bar"] button[aria-label="' + value + '"]'
    ).first
    bar.click()
    rows = work.locator('[data-ref="' + ref + '"] tbody tr')
    expect(rows).to_have_count(len(ids))
    assert {r.locator("td").first.inner_text() for r in rows.all()} == set(ids)
    return rows


def run():
    page.goto(origin + "/login")
    page.get_by_label("账号").fill(config["username"])
    page.get_by_label("密码").fill(config["password"])
    button("登录").click()
    page.wait_for_url(re.compile("/dashboard"))
    page.goto(origin + "/dashboard?view=chat&workspace=" + ws)
    expect(button("查看数据集")).to_be_visible()
    snap("00-home")
    ask("01-tools", "你都有哪些工具？", "data_tools")
    module = page.locator(".qc-data li").filter(has_text="SQL 工作台").first
    module.get_by_role("button", name="在对话中打开").click()
    expect(page.get_by_role("dialog", name="SQL 工作台")).to_be_visible()
    snap("02-sql")
    button("返回对话").click()
    row = ask("03-catalog", "都有哪些数据集？", "data_catalog")
    assert any(
        i.get("version") == sample["id"]
        for p in row["context"]["panels"]
        for i in p.get("items", [])
    )
    catalog = page.locator(".qc-data li").filter(has_text="companies").last
    expect(catalog).to_be_visible()
    snap("03-catalog", catalog)
    catalog.get_by_role("button", name="用此数据").click()
    expect(button("取消引用")).to_be_visible()
    a = ask(
        "04-create",
        "邮箱去掉首尾空格并转小写，把空邮箱和格式错误的记录分出来。剩下的按邮箱去重，保留更新时间最新的一条，同一天保留 row_id 最小的。先给我看前后变化，确认后导出干净名单和带原因的剔除明细。",
        "data_workbench",
    )
    assert a["options"]["dataset_version_id"] == sample["id"]
    trial = ready("05-trial")
    assert trial["params"]["keep"] == "latest" and not trial["downloads"]
    assert trial["report"]["reasons"] == {"空值": 2, "格式错误": 1, "重复": 3}
    button("确认执行").click()
    full = ready("06-accepted", full=True)
    clean = download("dataset", "csv", "clean")
    removed = download("removed", "csv", "clean")
    assert [r["row_id"] for r in clean] == ["2", "5", "6", "8", "10", "12"]
    assert [r["email"] for r in clean] == [
        r["email"] for r in download("dataset", "xlsx", "clean")
    ]
    assert {r["row_id"]: r["reason"] for r in removed} == {
        "1": "重复",
        "3": "空值",
        "4": "格式错误",
        "7": "重复",
        "9": "空值",
        "11": "重复",
    }
    assert next(r["email"] for r in clean if r["row_id"] == "5") == "ops@delta.example"
    ask(
        "07-redesign",
        "只看剔除的记录。把明细表移到最上面，下面按原因画柱状图，点柱子联动上面的表。保留刚才的去重规则。",
        "data_workbench",
    )
    revised = ready("08-revised", 2, True)
    assert revised["params"] == full["params"] and revised["full"] == full["full"]
    assert [b.get("ref") for b in revised["spec"]["blocks"]][:2] == [
        "removed",
        "reasons",
    ]
    rows = drill("重复", "removed", ["1", "7", "11"])
    snap("09-linked", rows.first)
    page.reload()
    expect(rows).to_have_count(3, timeout=30000)
    expect(work).to_have_attribute("data-workbench", full["id"])
    button("退出工作台").click()
    expect(work).to_have_count(0)
    ask(
        "10-quality",
        "不修改原表，按地区统计记录数、邮箱非空数和缺失率。只含空格也算缺失，按缺失率从高到低排列，用图表对比，点地区能看原始明细，最后导出统计表。",
        "data_workbench",
    )
    grouped = ready("11-regions")
    assert grouped["params"]["group_by"] == "region"
    rows = drill("华北", "source", ["5", "9", "12"])
    snap("12-region-filter", rows.first)
    button("解除筛选").click()
    button("确认执行").click()
    ready("13-region-delivery", full=True)
    records = download("dataset", "csv", "region")
    assert [
        (
            r["region"],
            int(r["record_count"]),
            int(r["nonempty_count"]),
            round(float(r["missing_rate"]) * 100, 2),
        )
        for r in records
    ] == [("华北", 3, 2, 33.33), ("华南", 4, 3, 25), ("华东", 5, 5, 0)]
    page.set_viewport_size({"width": 390, "height": 844})
    snap("14-mobile", work)
    assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
    assert (
        get("/datasets/companies")["current_version_id"] == sample["id"]
        and source == digest()
    )
    page.set_viewport_size({"width": 1440, "height": 956})
    filename = "copy-" + uuid4().hex[:8] + ".csv"
    copy_asset = (
        api.post(
            base + "/assets?name=" + filename,
            content=b"\n".join(fixture.read_bytes().splitlines()[:6]) + b"\n",
        )
        .raise_for_status()
        .json()
    )
    button("复制方案").click()
    work.locator(".ops-select-trigger").click()
    page.get_by_placeholder("搜索复制到另一张表").fill(filename)
    page.get_by_role("option", name=re.compile(re.escape(filename))).first.click()
    button("复制并试跑").click()
    expect(work).not_to_have_attribute("data-workbench", grouped["id"])
    expect(work).to_have_attribute("data-stage", "试跑完成", timeout=60000)
    copy = get("/agent/workbenches/" + work.get_attribute("data-workbench"))
    assert (
        not copy["full"]
        and copy["asset_id"] == copy_asset["id"]
        and copy["params"] == grouped["params"]
    )
    assert (
        copy["report"]["input_rows"] == 5
        and copy["report"]["quality_status"] == "passed"
    )
    save("15-reuse", copy)
    snap("15-reuse", work)
    steps.append(
        dict(
            action="15-reuse",
            input_rows=copy["report"]["input_rows"],
            stage=copy["stage"],
        )
    )
    button("退出工作台").click()
    current = ask(
        "16-profile",
        "请用 table.profile 算子为当前文件生成一个待确认的任务，使用默认参数。",
        "plan_operator",
    )
    assert current["options"]["asset_id"] == copy_asset["id"]
    assert any(
        p.get("operator") == "table.profile" for p in current["context"]["panels"]
    )
    with page.expect_response(
        lambda r: r.request.method == "POST" and r.url.endswith("/jobs")
    ) as submission:
        button("确认运行算子").click()
    job_id = submission.value.json()["id"]
    for _ in range(60):
        job = get("/jobs/" + job_id)
        if job["status"] == "succeeded":
            break
        assert job["status"] != "failed"
        page.wait_for_timeout(800)
    assert job["status"] == "succeeded" and job["outputs"]
    save("17-operator", job)
    snap("17-operator", page.locator(".qc-operator").last)
    steps.append(dict(action="17-operator", status=job["status"]))
    assert not errors, errors
    save(
        "passed",
        dict(
            steps=steps,
            source_sha256=source,
            unchanged=True,
            errors=errors,
            origin=origin,
        ),
    )
    print("PASS", origin, flush=True)


with sync_playwright() as playwright:
    browser = playwright.chromium.launch(channel="chrome", headless=True)
    page = browser.new_page(
        viewport={"width": 1440, "height": 956}, accept_downloads=True
    )
    page.set_default_timeout(30000)
    page.on("pageerror", lambda error: errors.append(str(error)[:200]))
    work = page.locator(".qc-board .wb")
    try:
        run()
    except Exception:
        save("stopped", dict(steps=steps, errors=errors))
        if "/dashboard" in page.url:
            snap("stopped")
        raise
    finally:
        browser.close()
