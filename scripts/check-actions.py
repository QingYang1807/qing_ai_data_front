"""Browser verification against a live workspace using a dedicated disposable QA account.

Set DATAOPS_CHECK_ACCOUNT to a private JSON file with origin, username, password.
The first run creates a test workspace and records its ID there. Set DATAOPS_CHECK_OUT
to a clean evidence path and DATAOPS_CHECK_MODEL to an available alternate chat model.
"""

import csv
import io
import json
import os
import re
import time
from decimal import Decimal
from pathlib import Path
from uuid import uuid4

import httpx
from openpyxl import load_workbook
from playwright.sync_api import expect, sync_playwright

account = Path(os.environ["DATAOPS_CHECK_ACCOUNT"])
config = json.loads(account.read_text())
out = Path(os.environ["DATAOPS_CHECK_OUT"])
out.mkdir(parents=True, exist_ok=True)
origin = config["origin"]
api = httpx.Client(
    base_url=origin + "/api/dataops/",
    headers={"Origin": origin, "X-DataOps-Request": "1"},
    trust_env=False,
    timeout=65,
)
api.post(
    "login", json={k: config[k] for k in ("username", "password")}
).raise_for_status()
if not config.get("workspace"):
    ws = (
        api.post("workspaces", json={"name": "工作流与模型验收"})
        .raise_for_status()
        .json()["id"]
    )
    config.update(workspace=ws, isolated_actions=True)
    account.write_text(json.dumps(config))
assert config.get("isolated_actions")
ws = config["workspace"]
base = "workspaces/" + ws
home = origin + "/dashboard?workspace=" + ws + "&view="
steps = []
errors = []
data = {
    "sales.csv": "customer_id,amount\nA,19.00\nB,20.50\nA,14.50\nC,99.50\nD,2.00\n",
    "buyers.csv": "customer_id,region\nA,华东\nB,华东\nC,华北\nD,华南\n",
}
question = "按 customer_id 关联这两张表，按 region 汇总 amount，求各地区总金额 total 和订单数 orders，用窗口函数按总金额降序排名 rk，再对结果做表格画像。请生成并试跑工作流。"
token = uuid4().hex[:6]


def get(path):
    return api.get(base + path).raise_for_status().json()


def save(name, payload):
    (out / (name + ".json")).write_text(
        json.dumps(payload, ensure_ascii=False, indent=2)
    )


def button(text):
    return page.get_by_role("button", name=text, exact=True)


def snap(name, el=None):
    if el:
        el.evaluate("e=>e.scrollIntoView({block:'center'})")
    page.wait_for_timeout(350)
    page.screenshot(path=out / (name + ".png"), animations="disabled")


def ask(name, text, tool=None):
    box = page.get_by_label("输入消息", exact=True)
    expect(box).to_be_enabled(timeout=30000)
    box.fill(text)
    start = time.monotonic()
    with page.expect_response(
        lambda r: r.request.method == "POST" and r.url.endswith("/chat/messages")
    ) as waiting:
        box.press("Enter")
    assert waiting.value.status == 202, waiting.value.status
    chat = waiting.value.json()["id"]
    while time.monotonic() - start < 175:
        row = get("/chat/sessions/" + chat)["items"][-1]
        if row["status"] != "running":
            break
        page.wait_for_timeout(740)
    save(name, row)
    tools = [t["name"] for t in row["trace"]]
    steps.append(
        dict(
            name=name,
            status=row["status"],
            model=row["model"],
            tools=tools,
            seconds=round(time.monotonic() - start, 2),
        )
    )
    print(steps[-1], row["error"], row["answer"][:90], flush=True)
    assert row["status"] == "done" and row["message"] == text
    expect(box).to_be_enabled(timeout=30000)
    if tool:
        assert tool in tools and row["context"]["panels"][-1]["kind"] == "action", tools
        path = "/chat/actions/" + row["id"]
        state = get(path)
        save(name + "-plan", state)
        expect(page.locator(".qc-action-plan").last).to_have_attribute(
            "data-action", state["action"], timeout=15000
        )
        return path
    return row


def confirm(name, path, label, execute=False):
    action = page.locator(".qc-action-plan").last
    start = time.monotonic()
    assert not get(path)["confirmed"]
    with page.expect_response(lambda r: r.url.endswith(path + "/confirm")) as wait:
        action.get_by_role("button", name=label, exact=True).click()
    assert wait.value.status == 200, wait.value.status
    expect(action).to_have_attribute("data-confirmed", "true", timeout=25000)
    if execute:
        expect(action).to_have_attribute("data-status", "succeeded", timeout=85000)
        expect(action.locator("[data-output] table").first).to_be_visible(timeout=25000)
    state = get(path)
    save(name, state)
    steps.append(
        dict(
            name=name,
            id=state.get("run_id"),
            confirmed=state["confirmed"],
            status=state.get("status"),
            seconds=round(time.monotonic() - start, 2),
        )
    )
    print(steps[-1], flush=True)
    snap(name, action.locator("table").first if execute else action)
    return state


def verify(rows):
    normalized = {
        r["region"]: (Decimal(str(r["total"])), int(r["orders"]), int(r["rk"]))
        for r in rows
    }
    assert (
        normalized
        == {
            "华东": (Decimal("54.00"), 3, 2),
            "华北": (Decimal("99.50"), 1, 1),
            "华南": (Decimal("2.00"), 1, 3),
        }
        and len(rows) == 3
    ), normalized


def settings():
    previous = get("/agent")["model"]
    assert get("/model-settings")["source"] == "system"
    alternate = os.environ["DATAOPS_CHECK_MODEL"]
    assert alternate != previous
    page.goto(home + "model-settings")
    expect(button("刷新模型列表")).to_be_enabled(timeout=25000)
    snap("01-settings")
    with page.expect_response(
        lambda r: r.url.endswith("/model-settings/models")
    ) as response:
        button("刷新模型列表").click()
    models = response.value.json()["models"]
    print(
        "model count", len(models), "current", previous, "target", alternate, flush=True
    )
    assert alternate in models
    page.locator(".model-picker .ops-select-trigger").click()
    search = page.get_by_placeholder("搜索默认模型")
    expect(search).to_be_visible()
    snap("02-models", search)
    search.fill(alternate)
    page.get_by_role("option", name=alternate, exact=True).click()
    assert get("/agent")["model"] == previous
    with page.expect_response(
        lambda r: r.url.endswith("/model-settings/test"), timeout=75000
    ) as response:
        button("测试连接").click()
    assert response.value.ok, response.value.status
    with page.expect_response(
        lambda r: r.url.endswith("/model-settings") and r.request.method == "PUT",
        timeout=75000,
    ) as response:
        button("保存并启用").click()
    assert response.value.ok, response.value.status
    assert get("/agent")["model"] == alternate
    page.reload()
    expect(page.locator(".model-picker .ops-select-trigger")).to_contain_text(
        alternate, timeout=25000
    )
    snap("03-switched")
    page.set_viewport_size(dict(width=390, height=844))
    page.wait_for_timeout(400)
    assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
    snap("04-narrow")
    page.set_viewport_size(dict(width=1440, height=960))
    page.goto(home + "chat")
    row = ask("05-changed-chat", "列出当前工作区有哪些文件，请查询真实文件目录。")
    assert row["model"] == alternate and "data_catalog" in [
        t["name"] for t in row["trace"]
    ]
    box = page.get_by_label("输入消息", exact=True)
    box.fill("草稿保留验证")
    page.locator(".qc-model button").click()
    expect(page.get_by_role("dialog", name="系统设置")).to_be_visible()
    button("恢复系统默认").click()
    with page.expect_response(
        lambda r: r.request.method == "DELETE" and r.url.endswith("/model-settings")
    ) as response:
        button("确认恢复").click()
    assert response.value.ok and get("/agent")["model"] == previous
    expect(page.locator(".model-picker .ops-select-trigger")).to_contain_text(
        previous, timeout=26000
    )
    button("返回对话").click()
    expect(box).to_have_value("草稿保留验证")
    expect(page.locator(".qc-model button")).to_contain_text(previous)
    snap("05-returned")
    save(
        "model-check",
        dict(
            count=len(models),
            original=previous,
            saved=alternate,
            chat=row["model"],
            restored=previous,
        ),
    )


def run():
    page.goto(origin + "/login")
    page.get_by_label("账号").fill(config["username"])
    page.get_by_label("密码").fill(config["password"])
    button("登录").click()
    page.wait_for_url(re.compile("/dashboard"))
    if os.getenv("DATAOPS_CHECK_MODEL"):
        settings()
    page.goto(home + "chat")
    for i, name in enumerate(data):
        button("添加数据" if i else "选已有文件").click()
        page.locator(".qy-chat .ops-select-trigger").last.click()
        page.get_by_placeholder("搜索选择工作区文件").fill(name)
        page.get_by_role("option", name=re.compile(re.escape(name))).first.click()
    expect(button("移除输入 2")).to_be_visible()
    snap("06-inputs")
    path = ask("07-plan", question, "plan_workflow")
    state = get(path)
    assert [i["name"] for i in state["inputs"]] == list(data)
    assert "table.profile" in [n["operator"] for n in state["nodes"]]
    sql = " ".join(n["params"].get("sql", "") for n in state["nodes"]).lower()
    assert "join" in sql and "over" in sql
    snap("07-plan", page.locator(".qc-steps pre").first)
    first = confirm("08-run", path, "确认运行工作流", True)
    action = page.locator(".qc-action-plan").last
    for fmt in ("csv", "xlsx"):
        with page.expect_download(timeout=50000) as waiting:
            action.locator("a[data-format=" + fmt + "]").first.click()
        f = out / ("09-output." + fmt)
        waiting.value.save_as(f)
        if fmt == "csv":
            with f.open(encoding="utf-8-sig") as stream:
                verify(list(csv.DictReader(stream)))
        else:
            book = load_workbook(f, read_only=True)
            header, *records = book.active.values
            verify([dict(zip(header, r, strict=True)) for r in records])
            book.close()
    page.reload()
    expect(action).to_have_attribute("data-status", "succeeded", timeout=20000)
    assert first["run_id"] == get(path)["run_id"]
    page.set_viewport_size(dict(width=390, height=844))
    snap("10-mobile", action.locator("table").first)
    assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
    page.set_viewport_size(dict(width=1440, height=960))
    path = ask(
        "11-schedule",
        f"请把刚刚成功的工作流设为每 30 分钟运行一次的自动化，命名为“区域汇总{token}”。",
        "configure_automation",
    )
    assert get(path)["schedule"]["interval_minutes"] == 30
    state = confirm("12-enabled", path, "确认启用自动化")
    assert state["rule"]["enabled"]
    path = ask("13-manual", "立即运行这条自动化一次。", "manage_automation")
    state = confirm("14-result", path, "确认立即运行", True)
    assert state["run_id"] != first["run_id"]
    verify(
        list(
            csv.DictReader(
                io.StringIO(
                    api.get(base + path + "/export/step1_dataset")
                    .raise_for_status()
                    .text
                )
            )
        )
    )
    for _ in range(25):
        if get(path)["rule"]["history"][0]["status"] == "succeeded":
            break
        time.sleep(1)
    path = ask("15-history", "查看这条自动化的运行记录。", "manage_automation")
    assert get(path)["rule"]["history"][0]["status"] == "succeeded"
    snap("15-history", action)
    path = ask("16-pause", "暂停这条自动化。", "manage_automation")
    assert not confirm("17-paused", path, "确认暂停")["rule"]["enabled"]
    path = ask("18-resume", "恢复这条自动化。", "manage_automation")
    assert confirm("19-resumed", path, "确认恢复")["rule"]["enabled"]
    path = ask("20-stop", "请再次暂停刚恢复的自动化。", "manage_automation")
    assert not confirm("21-stopped", path, "确认暂停")["rule"]["enabled"]
    prefix = "incoming-" + token
    path = ask(
        "22-upload-rule",
        f"用刚才成功的工作流新建另一条自动化，命名为“上传汇总{token}”。只有新上传的文件名以 {prefix} 开头时才触发，替换第一份输入，第二份不变。",
        "configure_automation",
    )
    plan = get(path)
    assert (
        plan["schedule"]["trigger"] == "upload" and plan["schedule"]["prefix"] == prefix
    )
    assert confirm("23-listen", path, "确认启用自动化")["rule"]["enabled"]
    # A separate client acts as the upstream data producer.
    filename = prefix + ".csv"
    order = (
        api.post(
            base + "/assets",
            params={"name": filename},
            content=b"customer_id,amount\nA,777.50\nC,8.00\n",
        )
        .raise_for_status()
        .json()
    )
    for _ in range(90):
        events = get(path)["rule"]["history"]
        if events and events[0]["status"] in ("failed", "succeeded"):
            break
        time.sleep(1)
    assert (
        events
        and events[0]["status"] == "succeeded"
        and events[0]["trigger"] == "upload"
    ), events
    run = events[0]["run_id"]
    state = get(path + "?run_id=" + run)
    assert (
        state["inputs"][0]["asset_id"] == order["id"]
        and state["inputs"][1] == plan["inputs"][1]
    )
    save("24-upload-result", state)
    action.get_by_role("button", name="刷新运行状态").click()
    action.locator(f'[data-run-id="{run}"]').get_by_role(
        "button", name="查看结果"
    ).click()
    expect(action).to_have_attribute("data-history-run", run, timeout=20000)
    expect(action.locator("table").first).to_contain_text("777.5", timeout=20000)
    snap("24-upload-result", action.locator("table").first)
    with page.expect_download(timeout=40000) as file:
        action.locator("a[data-format=csv]").first.click()
    file.value.save_as(out / "24-upload.csv")
    with (out / "24-upload.csv").open(encoding="utf-8-sig") as stream:
        assert {r["region"]: Decimal(r["total"]) for r in csv.DictReader(stream)} == {
            "华东": Decimal("777.50"),
            "华北": Decimal("8.00"),
        }
    action.get_by_role("button", name="返回当前").click()
    path = ask("25-pause-upload", f"暂停自动化“上传汇总{token}”。", "manage_automation")
    assert not confirm("26-off", path, "确认暂停")["rule"]["enabled"]
    assert not errors, errors
    save("passed", dict(steps=steps, origin=origin, errors=errors, files_verified=True))
    print("PASS", origin, flush=True)


for name, content in data.items():
    if not any(a["name"] == name for a in get("/assets")["items"]):
        api.post(
            base + "/assets", params=dict(name=name), content=content.encode()
        ).raise_for_status()
with sync_playwright() as playwright:
    browser = playwright.chromium.launch(channel="chrome", headless=True)
    page = browser.new_page(
        viewport={"width": 1440, "height": 960}, accept_downloads=True
    )
    page.set_default_timeout(26000)
    page.on("pageerror", lambda e: errors.append(str(e)[:120]))
    page.on(
        "console",
        lambda msg: errors.append(msg.text[:120]) if msg.type == "error" else None,
    )
    page.on(
        "response",
        lambda r: (
            errors.append([r.status, r.url.split("?")[0]])
            if r.status >= 400 and "/api/dataops/" in r.url
            else None
        ),
    )
    try:
        run()
    except Exception:
        snap("stopped")
        save("stopped", dict(steps=steps, errors=errors))
        raise
    finally:
        browser.close()
        if get("/model-settings")["source"] == "workspace":
            api.delete(base + "/model-settings").raise_for_status()
        for rule in get("/factory/automations")["items"]:
            if rule["enabled"]:
                api.post(
                    base + "/factory/automations/" + rule["id"] + "/pause"
                ).raise_for_status()
