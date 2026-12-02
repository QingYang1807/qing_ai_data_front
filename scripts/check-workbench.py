"""Capture the integrated workbench in Chrome using isolated synthetic data."""
import json
import os
import re
import secrets
import shutil
import subprocess
import sys
import tempfile
import time
from contextlib import ExitStack
from pathlib import Path

import httpx
from playwright.sync_api import expect, sync_playwright

from workbench_job_forms import check_parameter_jobs
from workbench_lifecycle import check_analysis
from workbench_closure import closure

from dataops.platform_api import create_app
from dataops.platform_auth import create_account
from dataops.platform_tenants import initialize_tenants

FRONT = Path(__file__).resolve().parents[1]
OUT = Path(sys.argv[1]).resolve()
OUT.mkdir(parents=True, exist_ok=True)
ORIGIN = "http://127.0.0.1:19400"
BACKEND = "http://127.0.0.1:19420"
PASSWORD = secrets.token_urlsafe(24)


def ready(url):
    for _ in range(100):
        try:
            if httpx.get(url, timeout=0.5, trust_env=False).is_success:
                return
        except httpx.RequestError:
            pass
        time.sleep(0.15)
    raise RuntimeError("Fixture server did not become ready: " + url)


def stop(process):
    if process.poll() is None:
        process.terminate()
        process.wait(timeout=15)


def capture(page, prefix):
    assert page.evaluate("document.documentElement.scrollWidth === window.innerWidth"), (prefix, page.url)
    open_control = prefix.rsplit("-", 1)[-1] in {"open", "search", "fields"}
    if open_control:
        panel = page.locator(".ops-select-popover")
        expect(panel).to_have_css("opacity", "1")
        expect(panel).to_have_css("pointer-events", "auto")
        page.evaluate("new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))")
        assert panel.evaluate("""element => {
            const box = element.getBoundingClientRect();
            return element.contains(document.elementFromPoint(box.left + 12, box.top + 12));
        }"""), prefix
        page.screenshot(path=OUT / f"after-{prefix}.png", animations="allow", caret="initial")
    else:
        page.screenshot(path=OUT / f"after-{prefix}.png", full_page=True, animations="disabled")


def completed(api, path):
    for _ in range(80):
        response = api.get(path).raise_for_status().json()
        if response["status"] == "succeeded":
            return response
        assert response["status"] not in {"failed", "cancelled"}, response.get("error")
        time.sleep(0.15)
    raise RuntimeError("The independent Worker did not finish: " + path)


def audit(page, width, scope, asset, job, operator):
    page.goto(ORIGIN + "/welcome")
    capture(page, f"{width}-welcome")
    page.goto(ORIGIN + "/login")
    expect(page.get_by_role("heading", name="登录工作台")).to_be_visible()
    capture(page, f"{width}-login")
    page.get_by_label("账号").fill("ui-reviewer")
    page.get_by_label("密码").fill(PASSWORD)
    page.get_by_role("button", name="登录", exact=True).click()
    expect(page).to_have_url(re.compile(r"/dashboard"))
    views = [
        ("agent", "文件上下文", {}),
        ("overview", "概览", {}),
        ("assets", "资产库", {"asset": asset}),
        ("jobs", "处理任务", {"asset": asset, "job": job}),
        ("operators", "算子市场", {"operator": operator}),
        ("datasets", "数据集", {}),
        ("governance", "工作区权限与审计", {}),
        ("tenant", "租户管理", {}),
    ]
    views.append(("workflows", "工作流", {}))
    from urllib.parse import urlencode
    for view, heading, extra in views:
        page.goto(ORIGIN + "/dashboard?" + urlencode(scope | {"view": view} | extra))
        expect(page.get_by_role("heading", name=heading, exact=True)).to_be_visible()
        if view == "overview":
            expect(page.get_by_role("heading", name="工作区用量")).to_be_visible()
            expect(page.get_by_text("资产逻辑大小", exact=True)).to_be_visible()
        if view == "assets":
            expect(page.get_by_text("数据血缘", exact=True)).to_be_visible()
        if view == "datasets":
            page.get_by_role("button", name="查看版本").first.click()
            expect(page.get_by_role("heading", name=re.compile("版本记录"))).to_be_visible()
        if view == "operators":
            expect(page.get_by_role("heading", name="字段转换", exact=True)).to_be_visible()
        if view == "tenant":
            page.get_by_role("button", name="创建账号", exact=True).click()
        if view == "jobs":
            expect(page.get_by_role("heading", name="新建处理任务")).to_be_visible()
        capture(page, f"{width}-{view}")
    print(f"Chrome {width}px: login, welcome, Agent and console views inspected.")

def popup_in_view(page):
    popup = page.locator(".ops-select-popover")
    expect(popup).to_be_visible()
    box = popup.bounding_box()
    viewport = page.viewport_size
    assert box["x"] >= 0 and box["x"] + box["width"] <= viewport["width"] + 1, (box, viewport)
    assert box["height"] <= 321, box


def controls(page, width, scope, asset, api):
    from urllib.parse import parse_qs, urlencode, urlsplit

    def go(view, **extra):
        page.goto(ORIGIN + "/dashboard?" + urlencode(scope | {"view": view} | extra))
        expect(page.locator(".ops-scope-controls .ops-select-trigger").last).to_be_visible()

    go("overview")
    scope_button = page.locator(".ops-scope-controls .ops-select-trigger").last
    scope_button.focus()
    scope_button.press("Space")
    search = page.get_by_role("searchbox", name="搜索工作区")
    expect(search).to_be_focused()
    popup_in_view(page)
    capture(page, f"{width}-workspace-open")
    search.press("Escape")
    expect(page.get_by_role("listbox")).to_have_count(0)
    expect(scope_button).to_be_focused()
    scope_button.press("ArrowDown")
    expect(search).to_be_visible()
    search.fill("工作区 07")
    expect(page.get_by_role("option")).to_have_count(1)
    search.press("ArrowDown")
    search.press("Enter")
    expect(scope_button).to_contain_text("工作区 07")

    go("agent")
    page.locator('.agent-context button[aria-label="引用工作区文件"]').click()
    search = page.get_by_role("searchbox", name="搜索引用工作区文件")
    search.fill("archive-companies-00")
    older_asset = page.get_by_role("option", name="archive-companies-00.txt")
    expect(older_asset).to_be_visible(timeout=10000)
    popup_in_view(page)
    capture(page, f"{width}-asset-search")
    if width == 390:
        older_asset.tap()
    else:
        older_asset.click()
    expect(page.locator(".agent-context-file")).to_contain_text("archive-companies-00.txt")

    go("jobs", asset=asset)
    field = page.locator(".ops-select").filter(has=page.get_by_text("处理方式", exact=True)).get_by_role("button")
    field.click()
    popup_in_view(page)
    expect(page.get_by_role("option", name="字段转换")).to_be_visible()
    capture(page, f"{width}-operation-open")
    page.get_by_role("option", name="字段转换").click()
    field_name = page.get_by_role("combobox", name="字段名称")

    expect(page.get_by_text("正在读取表格字段", exact=True)).to_have_count(0)
    preview = api.get("/workspaces/" + scope["workspace"] + "/assets/" + asset + "/preview").raise_for_status().json()
    assert "name" in preview["data"]["columns"]
    field_name.focus()
    field_name.press("ArrowDown")
    expect(page.get_by_role("option", name="name", exact=True)).to_be_visible()
    field_name.fill("na")
    expect(page.get_by_role("option", name="name", exact=True)).to_be_visible()
    capture(page, f"{width}-fields")
    expect(field_name).to_be_focused()
    if width == 390:
        page.get_by_role("option", name="name", exact=True).tap()
    else:
        page.keyboard.press("ArrowDown")
        expect(field_name).to_have_attribute("aria-activedescendant", re.compile(".+"))
        page.keyboard.press("Enter")
    expect(field_name).to_have_value("name")
    field_name.fill("manual-field")
    page.get_by_text("大小写", exact=True).click()
    expect(field_name).to_have_value("manual-field")
    if width == 390:
        field_name.tap()
    field_name.fill("na")
    option = page.get_by_role("option", name="name", exact=True)
    expect(option).to_be_visible()
    if width == 390:
        expect(page.locator(".ops-select-popover")).to_have_css("opacity", "1")
        option.tap()
    else:
        page.keyboard.press("ArrowDown")
        expect(field_name).to_have_attribute("aria-activedescendant", re.compile(".+"))
        page.keyboard.press("Enter")
    expect(field_name).to_have_value("name")
    casing = page.locator(".ops-select").filter(has=page.get_by_text("大小写", exact=True)).get_by_role("button")
    casing.click()
    page.get_by_role("option", name="转为大写").click()
    expect(casing).to_contain_text("转为大写")

    status = page.locator(".ops-select-filter .ops-select-trigger")
    status.click()
    page.get_by_role("option", name="失败", exact=True).click()
    expect(page.get_by_text("暂无符合条件的任务")).to_be_visible()
    status.click()
    page.get_by_role("option", name="全部状态", exact=True).click()
    expect(page.get_by_text("表格质量流水线", exact=True).last).to_be_visible()
    release_name = "job-replay-" + str(width)
    page.locator("input[name=datasetName]").fill(release_name)
    execute_job = page.get_by_role("button", name="运行任务", exact=True)
    job_attempts = []

    def lose_job_response(route):
        response = route.fetch()
        assert response.status == 202, response.text()
        job_attempts.append((route.request.headers["idempotency-key"], route.request.post_data_json, response.json()["id"]))
        completed(api, "/workspaces/" + scope["workspace"] + "/jobs/" + job_attempts[0][2])
        route.abort("failed")

    page.route("**/api/dataops/workspaces/*/jobs", lose_job_response, times=1)
    execute_job.click()
    expect(page.get_by_role("alert").filter(has_text="Failed to fetch")).to_be_visible()
    with page.expect_request(lambda req: req.method == "POST" and req.url.endswith("/jobs")) as replayed:
        execute_job.click()
    assert (replayed.value.headers["idempotency-key"], replayed.value.post_data_json) == job_attempts[0][:2]
    expect(page).to_have_url(re.compile(r"[?&]job="))
    started = parse_qs(urlsplit(page.url).query)["job"][0]
    assert started == job_attempts[0][2]
    versions = api.get("/workspaces/" + scope["workspace"] + "/datasets/" + release_name).raise_for_status().json()["versions"]
    assert len(versions) == 1 and versions[0]["job_id"] == started
    print(f"{width}px: replay preserved frozen job ID, key, body, and exactly one publication.")
    job = completed(api, "/workspaces/" + scope["workspace"] + "/jobs/" + started)
    assert job["params"]["field_rules"] == [{"column": "name", "trim": True, "case": "upper"}]

    go("tenant")
    page.get_by_role("button", name="创建账号", exact=True).click()
    role = page.locator(".ops-select").filter(has=page.get_by_text("租户角色", exact=True)).get_by_role("button")
    role.click()
    page.get_by_role("option", name="管理员", exact=True).click()
    page.locator(".ops-member-editor input[name=username]").fill("synthetic-extra-" + str(width))
    page.get_by_label("初始密码").fill(PASSWORD)
    page.get_by_role("button", name="核对并继续").click()
    expect(page.get_by_text(re.compile(r"租户角色为\s*管理员"))).to_be_visible()
    page.get_by_role("button", name="返回修改").click()
    expect(role).to_contain_text("管理员")
    assert page.get_by_label("初始密码").input_value() == PASSWORD
    print(f"{width}px: keyboard, focus return, viewport placement, cross-page search, options, filter and form values verified.")

def guided_workflow(page, width, scope, api):
    from urllib.parse import parse_qs, urlencode, urlsplit

    page.goto(ORIGIN + "/dashboard?" + urlencode(scope | {"view": "workflows"}))
    expect(page.get_by_role("button", name="表单编排")).to_have_attribute("aria-pressed", "true")
    expect(page.get_by_role("textbox", name="定义 JSON")).to_have_count(0)
    page.get_by_role("button", name=re.compile("输入表格")).press("Enter")
    page.get_by_role("searchbox").fill("长文件名.csv")
    page.get_by_role("option", name=re.compile("长文件名.csv")).click()
    page.get_by_role("button", name="使用表格清洗模板").click()
    name = "guided-clean-" + str(width)
    page.get_by_role("textbox", name=re.compile("工作流名称")).fill(name)
    page.get_by_role("button", name="添加步骤").click()
    expect(page.get_by_role("region", name="步骤 3")).to_be_visible()
    page.get_by_role("button", name="移除步骤 3").click()
    step = page.get_by_role("region", name="步骤 2")
    step.get_by_role("button", name=re.compile("本步骤使用的数据")).click()
    page.get_by_role("option", name=re.compile("表格画像的产物")).click()
    for field in ("去除首尾空格的字段", "必填字段"):
        step.get_by_role("button", name=re.compile(field)).click()
        page.get_by_role("option", name="name", exact=True).click()
    step.get_by_role("spinbutton", name=re.compile("最大缺失率")).fill("0")
    expect(page.get_by_role("button", name="移除步骤 1")).to_be_disabled()
    expect(page.get_by_role("button", name="校验并保存版本")).to_be_enabled()
    page.evaluate("window.scrollTo(0, 0)")
    capture(page, f"{width}-workflow-builder")
    assert page.locator(".ops-workflow-builder").evaluate("node => node.scrollWidth <= node.clientWidth")
    page.get_by_role("button", name="校验并保存版本").click()
    version = page.get_by_role("heading", name=re.compile(name + ".*版本 1"))
    expect(version).to_be_visible()
    expect(page.get_by_role("button", name="运行工作流")).to_be_enabled()
    dataset = name + "-output"
    page.get_by_role("textbox", name=re.compile("通过质检后发布")).fill(dataset)
    page.get_by_role("button", name="运行工作流").click()
    expect(page).to_have_url(re.compile(r"[?&]run=[0-9a-f-]+"))
    run_id = parse_qs(urlsplit(page.url).query)["run"][0]
    base = "/workspaces/" + scope["workspace"]
    result = completed(api, base + "/runs/" + run_id)
    assert set(result["nodes"]) == {"profile", "clean"} and result["outputs"]["dataset"]
    final_asset = result["outputs"]["dataset"]
    assert len(api.get(base + "/datasets/" + dataset).raise_for_status().json()["versions"]) == 1
    quality = api.get(base + "/assets/" + result["outputs"]["clean_quality"] + "/content").raise_for_status().json()
    assert quality["quality_status"] == "passed" and quality["output_rows"] == 2
    import duckdb
    with tempfile.TemporaryDirectory() as temp, duckdb.connect() as sql:
        path = Path(temp) / "result.parquet"
        path.write_bytes(api.get(base + "/assets/" + final_asset + "/content").raise_for_status().content)
        assert sql.read_parquet(str(path)).order("id").fetchall() == [("1", "Alpha"), ("3", "Beta")]

    page.goto(ORIGIN + "/dashboard?" + urlencode(scope | {"view": "workflows"}))
    page.get_by_text("已保存的工作流版本", exact=True).click()
    page.get_by_role("button", name=re.compile("打开版本")).click()
    page.get_by_role("searchbox").fill(name)
    page.get_by_role("option", name=re.compile(name)).first.click()
    expect(version).to_be_visible()
    expect(page.get_by_role("textbox", name="去除首尾空格的字段")).to_have_value("name")
    page.get_by_role("button", name="高级 JSON").click()
    previous = json.loads(page.get_by_role("textbox", name="定义 JSON").input_value())
    assert previous["nodes"][1]["inputs"]["table"] == "$nodes.profile.dataset"
    page.get_by_role("button", name="表单编排").click()
    expect(version).to_be_visible()
    print(f"{width}px: no-code workflow, actual DAG, published rows, and reopening without JSON verified.")


def workflow(page, width, scope, api):
    from urllib.parse import urlencode, urlsplit, parse_qs
    page.goto(ORIGIN + "/dashboard?" + urlencode(scope | {"view": "workflows"}))
    page.get_by_role("button", name="高级 JSON").click()
    page.get_by_role("button", name="载入 JSON 示例").click()
    definition = page.get_by_role("textbox", name="定义 JSON")
    draft = json.loads(definition.input_value())
    draft["outputs"] = {"raw": "$nodes.profile.dataset", **draft["outputs"]}
    definition.fill(json.dumps(draft, indent=2))
    page.get_by_role("button", name="校验并保存版本").click()
    expect(page.get_by_role("heading", name=re.compile("company-cleaning.*版本"))).to_be_visible()
    page.reload()
    page.get_by_text("已保存的工作流版本", exact=True).click()
    page.get_by_role("button", name=re.compile("打开版本")).click()
    page.get_by_role("searchbox").fill("company-cleaning")
    page.get_by_role("option", name=re.compile("company-cleaning")).first.click()
    expect(page.get_by_role("heading", name=re.compile("company-cleaning.*版本"))).to_be_visible()
    expect(definition).to_have_count(0)
    page.get_by_role("button", name="高级 JSON").click()
    assert json.loads(definition.input_value())["outputs"] == draft["outputs"]
    page.locator(".ops-workflow-run .ops-select-trigger").click()
    page.get_by_role("searchbox").fill("长文件名.csv")
    page.get_by_role("option", name=re.compile("长文件名.csv")).click()
    expect(page.get_by_text("发布产物", exact=True)).to_have_count(0)
    name = "ui-publish-" + str(width)
    page.get_by_role("textbox", name=re.compile("通过质检后发布")).fill(name)
    execute = page.get_by_role("button", name="运行工作流", exact=True)
    lost = []
    route_pattern = "**/api/dataops/workspaces/*/runs"

    def lose_response(route):
        response = route.fetch()
        assert response.status == 202, response.text()
        lost.append(response.json()["id"])
        completed(api, "/workspaces/" + scope["workspace"] + "/runs/" + lost[0])
        route.abort("failed")

    if width == 1440:
        page.route(route_pattern, lose_response, times=1)
        execute.click()
        expect(page.get_by_role("alert").filter(has_text="Failed to fetch")).to_be_visible()
        expect(execute).to_be_enabled()
    execute.click()
    expect(page).to_have_url(re.compile(r"[?&]run=[0-9a-f-]+"))
    panel = page.get_by_role("heading", name="运行详情").locator("..").locator("..")
    expect(panel.get_by_text("已完成", exact=True).first).to_be_visible(timeout=10000)
    expect(panel.get_by_role("link", name="作业详情")).to_have_count(2)
    expect(panel.get_by_role("link", name="Parquet 数据")).to_have_count(2)
    capture(page, f"{width}-workflow-run")
    run = parse_qs(urlsplit(page.url).query)["run"][0]
    if lost:
        assert lost == [run], (lost, run)
        dataset = api.get("/workspaces/" + scope["workspace"] + "/datasets/" + name).raise_for_status().json()
        assert len(dataset["versions"]) == 1
        print("Lost response replay returned the original run and published exactly one version.")
    panel.get_by_role("link", name="作业详情").first.click()
    expect(page.get_by_role("heading", name=re.compile("任务详情"))).to_be_visible()
    return run


def production_plan(page, width, scope, asset, api):
    from urllib.parse import urlencode
    base = "/workspaces/" + scope["workspace"]
    page.goto(ORIGIN+"/dashboard?"+urlencode(scope | {"view":"agent", "asset":asset}))
    view = page.get_by_role("region", name="本地表格生产")
    expect(view).to_be_visible()
    name = "ui-agent-" + str(width)
    page.get_by_role("textbox", name="给 Agent 的消息").fill("去重，删除 name 为空的行，发布为 " + name)
    view.get_by_role("button",name="准备生产计划").click()
    expect(view.get_by_role("button",name="确认运行并发布")).to_be_enabled()
    expect(page).to_have_url(re.compile("[?&]plan="))
    assert api.get(base + "/datasets/" + name).status_code == 404
    view.get_by_role("button", name="试跑前 1,000 行").click()
    expect(view.get_by_role("link", name="样本质量报告")).to_be_visible(timeout=20000)
    assert api.get(base + "/datasets/" + name).status_code == 404
    page.reload()
    expect(view.get_by_role("link", name="试跑详情")).to_be_visible()
    capture(page, f"{width}-agent-plan")
    page.reload()
    expect(view.get_by_role("button",name="确认运行并发布")).to_be_enabled()
    view.get_by_role("button",name="确认运行并发布").click()
    link = view.get_by_role("link",name="查看运行与产物")
    expect(link).to_be_visible()
    link.click()
    expect(page.get_by_role("heading",name="运行详情")).to_be_visible()
    expect(page.get_by_text("已完成", exact=True).first).to_be_visible(timeout=15000)
    versions = api.get(base + "/datasets/" + name).raise_for_status().json()["versions"]
    assert len(versions) == 1
    print(f"{width}px: offline Chinese goal, durable draft, approval, two workflow nodes, quality-gated delivery verified.")


def cli_status(state, scope, run):
    env = os.environ | {"DATAOPS_SESSION_DIR": str(Path(state) / "cli")}
    def command(*args, data=None):
        result = subprocess.run([sys.executable, "-m", "dataops.cli", "--api-url", BACKEND, *args],
                                input=data, text=True, capture_output=True, check=True, env=env, timeout=15)
        return json.loads(result.stdout)

    command("auth", "login", "ui-reviewer", "--password-stdin", data=PASSWORD + chr(10))
    result = command("run", "status", scope["workspace"], run)
    assert result["id"] == run and result["status"] == "succeeded"
    command("auth", "logout")


with tempfile.TemporaryDirectory(prefix="dataops-polish-") as state, ExitStack() as cleanup:
    for key in tuple(os.environ):
        if key.startswith("DATAOPS_"):
            os.environ.pop(key)
    database = ""
    os.environ.update({"DATAOPS_STATE": state, "DATAOPS_ORIGIN": ORIGIN, "DATAOPS_ORIGIN_SECRET": "",
                      "DATAOPS_AI_MODEL": "", "DATAOPS_AI_KEY": "", "DATAOPS_AI_BASE": "",
                      "DATAOPS_DATABASE_URL": database})
    services = create_app().state.services
    services.db.create_schema()
    initialize_tenants(services.db)
    create_account(services.db, "ui-reviewer", PASSWORD)
    create_account(services.db, "ui-viewer", PASSWORD)
    backend = subprocess.Popen([sys.executable, "-m", "uvicorn", "dataops.platform_api:create_app",
                                "--factory", "--host", "127.0.0.1", "--port", "19420", "--no-access-log"])
    cleanup.callback(stop, backend)
    ready(BACKEND + "/api/dataops/health")
    worker = subprocess.Popen([sys.executable, "-m", "dataops.platform_worker"])
    cleanup.callback(stop, worker)
    ready(BACKEND + "/api/dataops/ready")
    standalone = FRONT / ".next/standalone"
    shutil.copytree(FRONT / ".next/static", standalone / ".next/static", dirs_exist_ok=True)
    web = subprocess.Popen(["node", "server.js"], cwd=standalone,
                           env=os.environ | {"HOSTNAME": "127.0.0.1", "PORT": "19400", "NEXT_TELEMETRY_DISABLED": "1"})
    cleanup.callback(stop, web)
    ready(ORIGIN + "/login")
    api = cleanup.enter_context(httpx.Client(
        base_url=BACKEND + "/api/dataops", trust_env=False,
        headers={"Origin": ORIGIN, "X-DataOps-Request": "1"}))
    api.post("/login", json={"username": "ui-reviewer", "password": PASSWORD}).raise_for_status()
    workspace = api.post("/workspaces", json={"name": "企业数据生产与数据质量验收工作区"}).raise_for_status().json()
    base = "/workspaces/" + workspace["id"]
    api.post(base + "/members", json={"username": "ui-viewer", "role": "viewer"}).raise_for_status()
    scope = {"workspace": workspace["id"], "tenant": workspace["tenant_id"]}
    for index in range(12):
        api.post("/workspaces", json={"name": f"待搜索工作区 {index:02d} · 企业数据"}).raise_for_status()
    asset = api.post(base + "/assets", params={"name": "中国企业注册与客户反馈预处理数据版本-东部片区-长文件名.csv"},
                     content=b"id,name\n1,Alpha\n1,Alpha\n2,\n3,Beta\n").raise_for_status().json()["id"]
    for index in range(55):
        api.post(base + "/assets", params={"name": f"archive-companies-{index:02d}.txt"},
                 content=f"Example {index}".encode()).raise_for_status()
    job = api.post(base + "/jobs", headers={"Idempotency-Key": "audit-workflow"}, json={
        "capability": "table.workflow", "asset_id": asset, "params": {
            "deduplicate": True, "drop_null": ["name"], "dataset_name": "companies-fixture",
            "quality": {"max_null_fraction": 0}}}).raise_for_status().json()["id"]
    completed(api, base + "/jobs/" + job)
    with sync_playwright() as playwright:
        chrome = playwright.chromium.launch(executable_path=os.getenv("CHROME_EXECUTABLE"))
        widths = (1440, 390)
        for width in widths:
            page = chrome.new_page(viewport={"width": width, "height": 920 if width == 1440 else 844}, device_scale_factor=1,
                                   is_mobile=width == 390, has_touch=width == 390)
            page.set_default_timeout(10000)
            errors = []
            page.on("pageerror", lambda error: errors.append(str(error)))
            audit(page, width, scope, asset, job, "table.transform")
            controls(page, width, scope, asset, api)
            check_parameter_jobs(page, width, scope, asset, api, ORIGIN, capture, completed)
            production_plan(page, width, scope, asset, api)
            guided_workflow(page, width, scope, api)
            run = workflow(page, width, scope, api)
            check_analysis(page, width, scope, asset, api, ORIGIN, capture)
            closure(page, width, scope, api, ORIGIN, capture, completed)
            cli_status(state, scope, run)
            assert not errors, errors
            page.close()
        for width in (1024, 320):
            page = chrome.new_page(viewport={"width": width, "height": 780}, device_scale_factor=1,
                                   is_mobile=width == 320, has_touch=width == 320)
            page.set_default_timeout(10000)
            page.goto(ORIGIN + "/login")
            page.get_by_label("账号").fill("ui-reviewer")
            page.get_by_label("密码").fill(PASSWORD)
            page.get_by_role("button", name="登录", exact=True).click()
            expect(page).to_have_url(re.compile(r"/dashboard"))
            check_analysis(page, width, scope, asset, api, ORIGIN, capture)
            page.close()
        from urllib.parse import urlencode
        viewer = chrome.new_page(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True)
        viewer.goto(ORIGIN + "/login")
        viewer.get_by_label("账号").fill("ui-viewer")
        viewer.get_by_label("密码").fill(PASSWORD)
        viewer.get_by_role("button", name="登录", exact=True).click()
        expect(viewer).to_have_url(re.compile(r"/dashboard"))
        viewer.goto(ORIGIN + "/dashboard?" + urlencode(scope | {"view": "workflows", "run": run}))
        expect(viewer.get_by_role("heading", name="运行详情")).to_be_visible()
        expect(viewer.get_by_role("heading", name="工作流编排")).to_have_count(0)
        api.put("/tenants/" + scope["tenant"] + "/members/ui-viewer",
                json={"role": "viewer", "menus": ["overview", "assets"]}).raise_for_status()
        viewer.reload()
        expect(viewer.get_by_role("alert").filter(has_text="当前账号无法打开此页面")).to_be_visible()
        expect(viewer.get_by_role("link", name="工作流", exact=True)).to_have_count(0)
        viewer.close()
        print("Viewer can inspect a permitted run, and a revoked jobs menu blocks the deep link.")
        chrome.close()

if os.getenv("WORKBENCH_BASELINE"):
    from PIL import Image, ImageChops
    for width in (1440, 390):
        for view in ("welcome", "login"):
            before = Image.open(Path(os.environ["WORKBENCH_BASELINE"]) / f"before-{width}-{view}.png").convert("RGB")
            after = Image.open(OUT / f"after-{width}-{view}.png").convert("RGB")
            assert before.size == after.size and not ImageChops.difference(before, after).getbbox(), (width, view)
    print("Static login and welcome images are pixel-identical at both viewport sizes.")
