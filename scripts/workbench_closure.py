"""Exercise new console flows against actual API and Worker during Chrome acceptance."""
import json
import os
import shutil
import subprocess
import sys
import tempfile
import wave
from pathlib import Path
from urllib.parse import parse_qs, urlencode, urlsplit
from uuid import uuid4

from playwright.sync_api import expect


def choose(page, label, item, *, exact=True):
    picker = page.locator(".ops-select").filter(has=page.get_by_text(label, exact=True))
    picker.get_by_role("button").click()
    page.get_by_role("option", name=item, exact=exact).click()


def check_sql(page, width, upload, go, capture):
    orders = f"orders-{width}.csv"
    geography = f"regions-{width}.csv"
    orders_id = upload(orders, b"company,amount\nA,2\nA,5\nB,3\n")
    upload(geography, b"company,country\nA,Vietnam\nB,Malaysia\n")
    go("sql")
    choose(page, "主表 source_a", orders)
    choose(page, "关联表 source_b", geography)
    page.get_by_label("SQL", exact=True).fill("""
        WITH stats AS (
            SELECT b.country, SUM(CAST(a.amount AS INTEGER)) AS total
            FROM source_a a JOIN source_b b USING (company)
            GROUP BY b.country
        )
        SELECT country, total, ROW_NUMBER() OVER (ORDER BY total DESC) AS rank
        FROM stats ORDER BY total DESC
    """)
    page.get_by_role("button", name="运行查询").click()
    result = page.locator("section.ops-panel").filter(has=page.get_by_role("heading", name="查询结果", exact=True))
    expect(result.get_by_role("cell", name="Vietnam", exact=True)).to_be_visible(timeout=25_000)
    expect(result.get_by_role("cell", name="Malaysia", exact=True)).to_be_visible()
    expect(result.get_by_role("meter", name="Vietnam")).to_be_visible()
    expect(result.get_by_role("link", name="下载 Parquet")).to_be_visible()
    capture(page, f"{width}-sql-join")
    page.get_by_label("保存名称", exact=True).fill(f"各国企业表现 {width}")
    choose(page, "保存为", "冻结结果图表")
    page.get_by_role("button", name="保存分析").click()
    expect(page.get_by_role("status").filter(has_text="已保存到工作区")).to_be_visible()
    second_chart = f"企业地区对照 {width}"
    page.get_by_label("保存名称", exact=True).fill(second_chart)
    page.get_by_role("button", name="保存分析").click()
    expect(page.get_by_role("listitem").filter(has_text=second_chart)).to_be_visible()
    page.reload()
    chart = page.get_by_role("listitem").filter(has_text=f"各国企业表现 {width}")
    chart.get_by_role("button", name="查看图表").click()
    expect(chart.get_by_role("meter", name="Vietnam")).to_be_visible()
    capture(page, f"{width}-saved-chart")
    page.get_by_role("button", name="新建仪表板").click()
    page.get_by_label("仪表板名称").fill(f"持久仪表板 {width}")
    page.get_by_role("checkbox", name=f"各国企业表现 {width}", exact=True).check()
    page.get_by_role("checkbox", name=second_chart, exact=True).check()
    page.get_by_role("button", name="保存仪表板").click()
    expect(page.get_by_role("article", name=second_chart).get_by_role("meter", name="Vietnam")).to_be_visible()
    page.reload()
    expect(page.get_by_role("article", name=f"各国企业表现 {width}").get_by_role("meter", name="Malaysia")).to_be_visible()
    expect(page.get_by_role("article", name=second_chart).get_by_role("meter", name="Vietnam")).to_be_visible()
    capture(page, f"{width}-persisted-dashboard")
    return orders_id


def closure(page, width, scope, api, origin, capture, completed):
    base = "/workspaces/" + scope["workspace"]

    def go(view):
        page.goto(origin + "/dashboard?" + urlencode(scope | {"view": view}))

    def upload(name, contents):
        return api.post(base + "/assets", params={"name": name}, content=contents).raise_for_status().json()["id"]

    orders_id = check_sql(page, width, upload, go, capture)

    source_name = f"计划测试数据 {width}"
    api.post(base + "/sources", json={
        "id": str(uuid4()), "name": source_name, "kind": "asset", "asset_id": orders_id, "max_runs": 3,
    }).raise_for_status()
    go("schedules")
    choose(page, "数据源", source_name)
    page.get_by_label("间隔（秒）").fill("5")
    page.get_by_label("最多运行次数").fill("1")
    page.get_by_role("button", name="创建计划").click()
    expect(page.get_by_role("link", name="新快照")).to_be_visible(timeout=25_000)
    capture(page, f"{width}-scheduled-snapshot")

    if width == 1440:
        go("agent")
        choose(page, "引用数据源快照", source_name)
        page.get_by_text("生产会话与样本比较", exact=True).click()
        page.get_by_label("新会话名称").fill("企业快照样本比较")
        page.get_by_role("button", name="创建生产会话").click()
        expect(page.get_by_text("0/8 个候选", exact=False)).to_be_visible()
        page.get_by_label("给 Agent 的消息").fill("去除重复行，质检通过后发布为browser-source-plan")
        choose(page, "清洗后按字段汇总", "company")
        page.get_by_role("button", name="准备生产计划").click()
        expect(page.get_by_text("固定快照", exact=False)).to_be_visible()
        page.get_by_role("button", name="试跑前 1,000 行").click()
        expect(page.get_by_role("link", name="样本质量报告")).to_be_visible(timeout=30_000)
        expect(page.get_by_text("样本产出 2 行 · 质检通过", exact=True)).to_be_visible(timeout=30_000)
        capture(page, f"{width}-agent-comparison")
        assert api.get(base + "/datasets/browser-source-plan").status_code == 404
        page.get_by_role("button", name="确认运行并发布").click()
        expect(page.get_by_role("link", name="查看运行与产物")).to_be_visible(timeout=30_000)
        link = page.get_by_role("link", name="查看运行与产物")
        run_id = parse_qs(urlsplit(link.get_attribute("href")).query)["run"][0]
        completed(api, base + "/runs/" + run_id)
        link.click()
        expect(page.get_by_text("已完成", exact=True).first).to_be_visible(timeout=30_000)
        assert api.get(base + "/datasets/browser-source-plan").raise_for_status().json()["current_version_id"]
        capture(page, f"{width}-source-agent-published")

    training = f"training-{width}.csv"
    rows = ["prompt,answer"] + [f"问题 {index},答案 {index}" for index in range(80)] + ["问题 1,答案 1"]
    upload(training, ("\n".join(rows) + "\n").encode())
    go("analysis")
    choose(page, "训练源表", training)
    choose(page, "提示字段", "prompt")
    choose(page, "答案字段", "answer")
    page.get_by_role("button", name="生成训练文件").click()
    expect(page.get_by_role("link", name="训练 JSONL")).to_be_visible(timeout=25_000)
    expect(page.get_by_role("link", name="验证 JSONL")).to_be_visible()
    expect(page.get_by_role("link", name="测试 JSONL")).to_be_visible()
    capture(page, f"{width}-training-export")
    if width == 1440:
        preference = "preferences.csv"
        cases = ["prompt,chosen,rejected"] + [f"问题 {n},优选 {n},劣选 {n}" for n in range(80)]
        upload(preference, ("\n".join(cases) + "\n").encode())
        page.reload()
        choose(page, "训练格式", "偏好（DPO）")
        choose(page, "训练源表", preference)
        choose(page, "提示字段", "prompt")
        choose(page, "优选答案字段", "chosen")
        choose(page, "劣选答案字段", "rejected")
        page.get_by_role("button", name="生成训练文件").click()
        train = page.get_by_role("link", name="训练 JSONL")
        expect(train).to_be_visible(timeout=25_000)
        content = api.get(train.get_attribute("href").removeprefix("/api/dataops")).raise_for_status().content
        assert set(json.loads(content.splitlines()[0])) == {"prompt", "chosen", "rejected"}
        capture(page, f"{width}-preference-export")

    if sys.platform == "darwin" and shutil.which("ffmpeg") and shutil.which("ffprobe"):
        handle = str(uuid4())
        device = api.post(base + "/private-media/devices", json={
            "name": f"Mac 媒体验收 {width}", "handles": [{"handle": handle, "operations": ["media.to_audio"]}],
        }).raise_for_status().json()
        go("private-media")
        choose(page, "Mac 节点", device["device"]["name"], exact=False)
        choose(page, "本地资产标识", handle)
        choose(page, "处理方式", "提取音轨")
        page.get_by_role("button", name="提交 Mac 任务").click()
        expect(page.get_by_text("排队中", exact=True)).to_be_visible(timeout=20_000)
        try:
            with tempfile.TemporaryDirectory(prefix="dataops-console-mac-") as directory:
                root = Path(directory)
                source = root / "fixture.wav"
                with wave.open(str(source), "wb") as audio:
                    audio.setparams((1, 2, 8000, 0, "NONE", "not compressed"))
                    audio.writeframes(bytes(8000))
                target = root / "result"
                target.mkdir(mode=0o700)
                config = root / "worker.json"
                config.write_text(json.dumps({"output_dir": str(target), "handles": {
                    handle: {"input": str(source), "operations": ["media.to_audio"]},
                }}))
                config.chmod(0o600)
                subprocess.run(
                    [sys.executable, "-m", "dataops.mac_media_worker", "--config", str(config),
                     "--controller", origin, "--once"],
                    env=os.environ | {"DATAOPS_PRIVATE_MEDIA_TOKEN": device["token"]},
                    timeout=45, check=True, capture_output=True,
                )
                [local_file] = target.glob("*/*.wav")
                with wave.open(str(local_file), "rb") as audio:
                    assert audio.getframerate() == 16000 and audio.getnchannels() == 1
                row = page.get_by_role("row").filter(has_text="提取音轨").first
                expect(row).to_contain_text("已完成", timeout=20_000)
                capture(page, f"{width}-private-mac")
        finally:
            api.delete(base + "/private-media/devices/" + device["device"]["id"]).raise_for_status()
    print(f"Chrome {width}px: SQL join, recurring snapshot, training files and eligible local Mac processing verified.")
