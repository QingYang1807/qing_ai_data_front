"""Run from the paired workspace root with its local-only preview; synthetic acceptance data only."""

import csv
import hashlib
import json
import re
import sys
import time
from pathlib import Path
from urllib.parse import parse_qs, urlsplit
from uuid import uuid4

import httpx
from playwright.sync_api import expect, sync_playwright

root = Path(__file__).resolve().parents[2]
local = root / ".local"
origin = "http://127.0.0.1:19640"
ws = (local / "workspace").read_text().strip()
password = (local / "登录信息.txt").read_text().split("密码  ")[1].strip()
out = root / ".acceptance" / (sys.argv[1] if len(sys.argv) > 1 else "browser")
out.mkdir(parents=True, exist_ok=True)
fixture = root / "backend/platform/tests/fixtures/companies.csv"
prompts = [
    "邮箱去掉首尾空格并转小写，把空邮箱和格式错误的记录分出来。剩下的按邮箱去重，保留更新时间最新的一条，同一天保留 row_id 最小的。先给我看前后变化，确认后导出干净名单和带原因的剔除明细。",
    "把去重规则改成保留最早的一条，其他条件不变。",
    "不修改原表，按地区统计记录数、邮箱非空数和缺失率。只含空格也算缺失，按缺失率从高到低排列，用图表对比，点地区能看原始明细，最后导出统计表。",
    "只看剔除的记录。把明细表移到最上面，下面按原因画柱状图，点柱子联动上面的表。保留刚才的去重规则。",
]
api = httpx.Client(
    base_url=origin + "/api/dataops/",
    headers={"Origin": origin, "X-DataOps-Request": "1"},
    trust_env=False,
    timeout=30,
)
api.post(
    "login", json={"username": "workbench", "password": password}
).raise_for_status()
base = f"workspaces/{ws}"


def get(path):
    return api.get(base + path).raise_for_status().json()


def seed():
    saved = local / "sample.json"
    if saved.exists():
        return json.loads(saved.read_text())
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
    for _ in range(100):
        job = get("/jobs/" + job["id"])
        if job["status"] == "succeeded":
            break
        assert job["status"] != "failed", job
        time.sleep(0.3)
    data = get("/datasets/companies")
    source = {
        "original": asset["id"],
        "file": data["versions"][-1]["asset_id"],
        "version": data["current_version_id"],
    }
    saved.write_text(json.dumps(source))
    return source


def digest(ident):
    return hashlib.sha256(
        api.get(base + "/assets/" + ident + "/content").raise_for_status().content
    ).hexdigest()


sample = seed()
source_hash = digest(sample["file"])
assert digest(sample["original"]) == hashlib.sha256(fixture.read_bytes()).hexdigest()


def record(name, data):
    (out / (name + ".json")).write_text(json.dumps(data, ensure_ascii=False, indent=2))
    print(name, str(data)[:330], flush=True)


def board():
    ident = parse_qs(urlsplit(page.url).query)["workbench"][0]
    return get("/agent/workbenches/" + ident)


def snap(name):
    page.evaluate("window.scrollTo(0,0)")
    page.wait_for_timeout(150)
    page.screenshot(path=out / (name + ".png"), full_page=True, animations="disabled")


def button(label):
    return page.get_by_role("button", name=label, exact=True)


def wait_ready(name, revision, started, full=False):
    observed = None
    for _ in range(480):
        state = board()
        if (
            observed is None
            and state["revision"] >= revision
            and work.get_attribute("data-revision") == str(state["revision"])
            and page.locator("[data-block-id]").count()
        ):
            observed = round(time.monotonic() - started, 3)
        run = state["full"] if full else state["trial"]
        if state["error"] or state["question"] or run and run["status"] == "failed":
            record(name + "-error", state)
            raise AssertionError([state["error"], state["question"], run])
        if (
            not state["busy"]
            and state["revision"] >= revision
            and run
            and run["status"] == "succeeded"
        ):
            break
        page.wait_for_timeout(280)
    else:
        raise TimeoutError(name)
    expect(work).to_have_attribute("data-revision", str(state["revision"]))
    expect(work).to_have_attribute(
        "data-stage", "全量已完成" if state["full"] else "试跑完成"
    )
    elapsed = round(time.monotonic() - started, 3)
    record(
        name,
        {
            "seconds": round(time.monotonic() - started, 3),
            "blocks_visible": (observed or elapsed) if not full else None,
            "url": page.url,
            **state,
        },
    )
    return state


def submit(index, name, rev=1):
    new = rev == 1
    page.get_by_label(
        "你想怎样处理这份数据？" if new else "追问或调整工作台", exact=True
    ).fill(prompts[index])
    started = time.monotonic()
    button("生成工作台" if new else "发送追问").click()
    if new:
        page.wait_for_url(re.compile("workbench="))
    return wait_ready(name, rev, started)


def approve(name, rev=1):
    started = time.monotonic()
    button("确认执行").click()
    return wait_ready(name, rev, started, True)


def download(role, name):
    link = work.locator('a[data-download="' + role + '"]').first
    expect(link).to_be_attached()
    if not link.is_visible():
        work.locator(".wb-plan summary").click()
    with page.expect_download() as pending:
        link.click()
    dest = out / (name + "-" + role + ".csv")
    pending.value.save_as(dest)
    with dest.open(encoding="utf-8-sig", newline="") as f:
        return list(csv.DictReader(f))


def clean(name, first):
    keep = download("dataset", name)
    removed = download("removed", name)
    winner = "2" if first == "latest" else "1"
    lost = "1" if first == "latest" else "2"
    assert {r["row_id"] for r in keep} == {winner, "5", "6", "8", "10", "12"} and len(
        keep
    ) == 6
    assert next(r["email"] for r in keep if r["row_id"] == "5") == "ops@delta.example"
    assert len(removed) == 6 and {r["row_id"]: r["reason"] for r in removed} == {
        "3": "空值",
        "9": "空值",
        "4": "格式错误",
        "7": "重复",
        "11": "重复",
        lost: "重复",
    }
    assert {
        r["row_id"]: r["kept_row_id"] for r in removed if r["reason"] == "重复"
    } == {
        lost: winner,
        "7": "6",
        "11": winner,
    }
    assert next(r["email"] for r in removed if r["row_id"] == "9") == "   "
    assert len({r["row_id"] for r in keep + removed}) == 12
    assert digest(sample["file"]) == source_hash
    snap(name)


def run():
    page.goto(origin + "/login")
    page.get_by_label("账号").fill("workbench")
    page.get_by_label("密码").fill(password)
    button("登录").click()
    page.wait_for_url(re.compile("/dashboard"))
    page.goto(origin + "/dashboard?workspace=" + ws)
    page.get_by_role("link", name="数据集", exact=True).first.click(timeout=7500)
    page.get_by_role("row").filter(has_text="companies").get_by_role(
        "button", name="查看版本"
    ).click()
    expect(page.get_by_label("输入版本")).to_have_value(sample["version"])
    snap("start")
    a = submit(0, "a-trial")
    assert a["report"]["reasons"] == {"空值": 2, "格式错误": 1, "重复": 3}
    assert a["params"]["keep"] == "latest"
    expect(work.locator('[data-ref="removed"] tbody tr')).to_have_count(6)
    snap("preview")
    if not work.locator(".wb-metrics button").first.is_visible():
        work.locator(".wb-plan summary").click()
    work.locator(".wb-metrics button").filter(has_text="重复").click()
    expect(work.locator('[data-ref="removed"] tbody tr')).to_have_count(3)
    snap("a-reasons")
    button("解除筛选").click()
    expect(work.locator('[data-ref="removed"] tbody tr')).to_have_count(6)
    full = approve("a-latest")
    clean("a-latest", "latest")
    print("A passed", full["full"]["id"], flush=True)
    earlier = submit(1, "a-earliest-preview", 2)
    assert earlier["params"] == a["params"] | {"keep": "earliest"}
    after = approve("a-earliest", 2)
    assert after["full"]["id"] != full["full"]["id"]
    clean("a-earliest", "earliest")
    button("版本历史").click()
    with page.expect_download() as past:
        page.locator('a[data-past-download="dataset"]').first.click()
    past.value.save_as(out / "previous.csv")
    assert (out / "previous.csv").read_bytes() == (
        out / "a-latest-dataset.csv"
    ).read_bytes()
    button("版本历史").click()

    def choose(value, rev):
        start = time.monotonic()
        page.get_by_label("保留策略", exact=True).select_option(value)
        state = wait_ready("control-" + value, rev, start)
        assert state["params"]["keep"] == value and not state["full"]
        return state

    latest = choose("latest", 3)
    assert latest["messages"] == after["messages"]
    assert {
        r[0]
        for r in get("/agent/workbenches/" + latest["id"] + "/data/dataset")["rows"]
    } == {
        "2",
        "5",
        "6",
        "8",
        "10",
        "12",
    }
    generated = [
        x
        for i in (0, 50)
        for x in get("/audit?offset=" + str(i))["items"]
        if x["action"] == "workbench.generated" and x["resource_id"] == latest["id"]
    ]
    record("model-calls-before-layout", generated)
    assert len(generated) == 2
    button("版本历史").click()
    button("还原为新版本").first.click()
    restored = wait_ready("restored", 4, time.monotonic())
    if restored["full"] is None:
        restored = approve("restored-earliest", 4)
    assert restored["params"] == earlier["params"]
    before = [x for x in events if x[0] == "POST" and x[1].endswith("/approve")]
    c = submit(3, "c-reorder", 5)
    assert c["plan_id"] == restored["plan_id"] and c["full"] == restored["full"]
    assert c["params"] == earlier["params"]
    assert [b["ref"] for b in c["spec"]["blocks"]][:2] == ["removed", "reasons"]
    assert c["report"]["reasons"] == {"空值": 2, "格式错误": 1, "重复": 3}
    assert work.locator("[data-block-id]").first.get_attribute("data-ref") == "removed"

    def click_bar(value):
        work.locator(
            '[data-block-type="bar"] button[aria-label="' + value + '"]'
        ).first.click()

    def row_ids(ref, expected):
        rows = work.locator('[data-ref="' + ref + '"] tbody tr')
        expect(rows).to_have_count(len(expected))
        assert {r.locator("td").first.inner_text() for r in rows.all()} == set(expected)

    click_bar("重复")
    row_ids("removed", ["2", "7", "11"])
    snap("c-filter")
    page.reload()
    row_ids("removed", ["2", "7", "11"])
    assert board()["full"] == c["full"] and board()["view"]["filters"]
    assert before == [x for x in events if x[0] == "POST" and x[1].endswith("/approve")]
    button("解除筛选").click()
    expect(work.locator('[data-ref="removed"] tbody tr')).to_have_count(6)
    snap("c-restored")
    assert download("dataset", "c-restored")
    assert (out / "c-restored-dataset.csv").read_bytes() == (
        out / "a-earliest-dataset.csv"
    ).read_bytes()
    print("C passed", c["id"], flush=True)
    button("新建任务").click()
    b = submit(2, "b-regions")
    assert b["params"]["group_by"] == "region" and "keep" not in b["params"]
    assert b["asset_id"] == a["asset_id"]
    click_bar("华北")
    row_ids("source", ["5", "9", "12"])
    snap("b-filter")
    button("解除筛选").click()
    expect(work.locator('[data-ref="source"] tbody tr')).to_have_count(12)
    final = approve("b-result")
    result = download("dataset", "regions")
    assert [
        (
            r["region"],
            r["record_count"],
            r["nonempty_count"],
            round(float(r["missing_rate"]) * 100, 2),
        )
        for r in result
    ] == [("华北", "3", "2", 33.33), ("华南", "4", "3", 25), ("华东", "5", "5", 0)]
    assert get("/datasets/companies")["current_version_id"] == sample["version"]
    assert digest(sample["file"]) == source_hash
    print("B passed", final["id"], flush=True)
    page.evaluate("window.scrollTo(0,0)")
    for width in (1440, 1100, 390):
        page.set_viewport_size({"width": width, "height": 924})
        page.wait_for_timeout(400)
        snap(f"b-{width}")
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
    changed_input(out / "c-reorder.json")
    record(
        "source",
        dict(
            **sample,
            original_csv_sha256=hashlib.sha256(fixture.read_bytes()).hexdigest(),
            original_after=digest(sample["original"]),
            before=source_hash,
            after=digest(sample["file"]),
        ),
    )
    assert (
        digest(sample["original"]) == hashlib.sha256(fixture.read_bytes()).hexdigest()
    )
    assert digest(sample["file"]) == source_hash


def changed_input(prior):
    last = json.loads(prior.read_text())
    page.set_viewport_size({"width": 1366, "height": 900})
    header, *rows = list(csv.reader(fixture.open()))
    header[3] = "contact_mail"
    rows[2][3] = "New@Other.example"
    new = out / ("new-" + uuid4().hex[:8] + ".csv")
    with new.open("w", newline="") as f:
        csv.writer(f).writerows([header, *rows[::-1]])
    page.get_by_role("link", name="我的文件", exact=True).first.click()
    page.locator("#asset-file").set_input_files(new)
    button("上传文件").click()
    page.wait_for_url(re.compile("asset="))
    asset = parse_qs(urlsplit(page.url).query)["asset"][0]
    assert digest(asset) == hashlib.sha256(new.read_bytes()).hexdigest()
    text = page.get_by_label("你想怎样处理这份数据？", exact=True)
    text.fill(
        "请整理 contact_mail 这一列，修剪两端空格并改为小写，移出为空或邮箱格式不合规的行。相同邮箱按 updated_at 留最新，日期相同时选最小 row_id。显示变化和被移出的明细，导出两份文件。"
    )
    start = time.monotonic()
    text.press("Meta+Enter")
    page.wait_for_url(re.compile("workbench="))
    state = wait_ready("variant", 1, start)
    assert state["params"] == last["params"] | {
        "field": "contact_mail",
        "keep": "latest",
    }
    assert state["report"]["output_rows"] == 7 and state["asset_id"] == asset
    approve("variant-result")
    kept = download("dataset", "variant")
    assert [r["row_id"] for r in kept] == ["12", "10", "8", "6", "5", "3", "2"]
    assert kept[-2]["contact_mail"] == "new@other.example"
    snap("variant")
    page.goto(last["url"])
    button("复制方案").click()
    work.locator(".ops-select-trigger").click()
    page.get_by_placeholder("搜索复制到另一张表").fill(new.name)
    page.get_by_role("option", name=re.compile(re.escape(new.name))).first.click()
    work.get_by_label("email 对应的字段").select_option("contact_mail")
    snap("mapping")
    start = time.monotonic()
    button("复制并试跑").click()
    page.wait_for_url(lambda url: asset in url and "workbench=" in url)
    copied = wait_ready("copied", 1, start)
    assert copied["params"] == last["params"] | {"field": "contact_mail"}
    assert (
        not copied["full"]
        and copied["report"]["output_rows"] == 7
        and not copied["downloads"]
    )
    expect(work.locator('[data-ref="removed"] tbody tr')).to_have_count(5)
    snap("copied")
    print("Variant & Copy passed", copied["id"], flush=True)
    work.locator(".wb-plan summary").click()
    control = work.get_by_label("最少行数")
    control.fill("8")
    control.press("Enter")
    expect(work).to_have_attribute("data-stage", "质量未通过")
    failed = board()
    assert failed["revision"] == 2 and failed["report"]["output_rows"] == 7
    assert not failed["downloads"] and not failed["full"]
    expect(button("确认执行")).to_be_disabled()
    path = base + "/agent/workbenches/" + failed["id"]
    trial = failed["trial"]["id"]
    denied = api.get(path + "/download/dataset?run_id=" + trial)
    rejected = api.post(
        path + "/approve",
        headers={"Idempotency-Key": str(uuid4())},
        json={"revision": 2, "trial_id": trial, "confirm_execution": True},
    )
    assert denied.status_code == rejected.status_code == 409
    record(
        "quality-block",
        dict(
            download_status=denied.status_code,
            approval_status=rejected.status_code,
            **failed,
        ),
    )
    snap("quality-block")
    started = time.monotonic()
    if not control.is_visible():
        work.locator(".wb-plan summary").click()
    control.fill("7")
    control.press("Enter")
    expect(work).to_have_attribute("data-revision", "3")
    repaired = wait_ready("quality-recovered", 3, started)
    assert repaired["report"]["quality_status"] == "passed" and not repaired["full"]
    print("Quality block & repair passed", flush=True)
    clarify()


def clarify():
    source = out / "ambiguous.csv"
    source.write_text(
        "uid,name,work_email,home_email,area\n1,A,aa@a.example,,华南\n2,B,bb@b.example,xx@example.org,华南\n"
    )
    page.goto(origin + "/dashboard?view=assets&workspace=" + ws)
    expect(page.locator(".asset-library tbody tr").first).to_be_visible()
    with page.expect_file_chooser() as pick:
        button("选择文件").click()
    pick.value.set_files(source)
    button("上传文件").click()
    page.wait_for_url(re.compile("asset="))
    page.get_by_label("你想怎样处理这份数据？", exact=True).fill("按地区统计邮箱缺失率")
    button("生成工作台").click()
    page.wait_for_url(re.compile("workbench="))
    expect(button("home_email")).to_be_visible(timeout=30000)
    pending = board()
    assert set(pending["options"]) == {"work_email", "home_email"}
    assert not pending["trial"] and not pending["plan_id"]
    record("question", pending)
    snap("question")
    started = time.monotonic()
    button("home_email").click()
    expect(work).to_have_attribute("data-revision", "1", timeout=30000)
    resolved = wait_ready("answer", 1, started)
    assert (
        resolved["params"]["field"] == "home_email"
        and resolved["report"]["original_nonempty"] == 1
    )
    assert get("/agent/workbenches/" + resolved["id"] + "/data/dataset")["rows"] == [
        ["华南", 2, 1, 0.5]
    ]
    snap("answer")
    print("Field clarification passed", flush=True)


with sync_playwright() as pw:
    browser = pw.chromium.launch(channel="chrome", headless=True)
    page = browser.new_page(
        viewport={"width": 1440, "height": 960}, accept_downloads=True
    )
    page.set_default_timeout(12000)
    expect.set_options(timeout=12000)
    events = []
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on(
        "console",
        lambda msg: errors.append(msg.text[:250]) if msg.type == "error" else None,
    )
    page.on(
        "response",
        lambda res: (
            events.append([res.request.method, urlsplit(res.url).path, res.status])
            if "/api/dataops/" in res.url
            else None
        ),
    )
    work = page.locator("[data-workbench]")
    try:
        run()
        assert not errors and not [
            x for x in events if x[2] >= 400 and x[1] != "/api/dataops/session"
        ], errors
    except Exception:
        snap("failure")
        print(page.locator("body").inner_text()[:1400], flush=True)
        raise
    finally:
        record("network", {"errors": errors, "requests": events})
        browser.close()
