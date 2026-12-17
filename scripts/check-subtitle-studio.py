"""Run against a built site with Python Playwright, Chrome, ffmpeg, ffprobe and macOS say."""
import argparse
import json
import re
import subprocess
from pathlib import Path

from playwright.sync_api import expect, sync_playwright


def run(*cmd):
    return subprocess.check_output(cmd)


def verify_movie(path):
    probe = json.loads(run("ffprobe", "-v", "error", "-of", "json", "-show_streams", path))
    assert sorted(s["codec_name"] for s in probe["streams"]) == ["aac", "h264"]
    changes = []
    for when in ["0.2", "1.8", "4.6", "6.6"]:
        pixels = run("ffmpeg", "-v", "error", "-ss", when, "-i", path, "-frames:v", "1",
                     "-pix_fmt", "rgb24", "-f", "rawvideo", "-")
        assert len(pixels) == 640 * 360 * 3
        changes.append(sum(r > 160 for r in pixels[::3]))
    print("Frames with bright letters:", changes, flush=True)
    assert [n > 70 for n in changes] == [False, True, True, False]


def verify(url, directory):
    directory.mkdir(exist_ok=True, parents=True)
    speech, video, srt = [directory / name for name in ("speech.aiff", "sample.mp4", "original.srt")]
    run("say", "-v", "Samantha", "-o", speech, "The meeting starts at nine tomorrow. Please bring a notebook.")
    run("ffmpeg", "-y", "-v", "error", "-f", "lavfi", "-i", "color=c=0x173352:s=640x360:r=24:d=7",
        "-i", speech, "-af", "apad", "-t", "7", "-c:v", "libx264", "-c:a", "aac", video)
    srt.write_text("1\n00:00:01,000 --> 00:00:03,200\n请校对这句\n\n2\n00:00:04,000 --> 00:00:06,000\nPlease bring a notebook.\n")
    with sync_playwright() as p:
        browser = p.chromium.launch(channel="chrome")
        page = browser.new_page(viewport={"width": 1440, "height": 940})
        # Headless Chrome cannot approve native file dialogs. Exercise the real download path.
        page.add_init_script("delete window.showSaveFilePicker")
        writes, errors = [], []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.on("request", lambda req: writes.append(req.url) if req.method not in ("GET", "HEAD") else None)
        page.on("console", lambda msg: print(msg.type, msg.text[:300], flush=True) if msg.type == "error" else None)
        response = page.goto(url.rstrip("/") + "/subtitles", wait_until="domcontentloaded")
        assert response.status == 200, f"Subtitle studio HTTP {response.status}"
        button = lambda name: page.get_by_role("button", name=name, exact=True)
        expect(button("选择视频")).to_be_visible()
        page.screenshot(path=directory / "start.png", full_page=True)
        page.locator('input[type=file][accept*="video"]').set_input_files(video)
        page.locator('input[type=file][accept*=".srt"]').set_input_files(srt)
        first = page.get_by_label("第 1 条字幕", exact=True)
        expect(first).to_have_value("请校对这句")
        first.fill("明天九点开会")
        page.get_by_role("combobox", name="字体", exact=True).select_option(index=1)
        button("上滑").click()
        button("定位第 1 条").click()
        page.locator("video").evaluate("(v) => v.currentTime = 1.8")
        page.wait_for_function("document.querySelector('video').currentTime >= 1.79")
        for width in [1440, 390, 320]:
            page.set_viewport_size({"width": width, "height": 900})
            assert page.evaluate("document.body.scrollWidth <= innerWidth"), width
            page.screenshot(path=directory / f"editor-{width}.png", full_page=True)
        page.set_viewport_size({"width": 1440, "height": 940})
        with page.expect_download(timeout=60000) as download:
            button("导出 MP4").click()
        movie = directory / "subtitled.mp4"
        download.value.save_as(movie)
        verify_movie(movie)
        with page.expect_download() as download:
            button("下载 SRT").click()
        download.value.save_as(directory / "edited.srt")
        assert "明天九点开会" in (directory / "edited.srt").read_text()
        page.on("dialog", lambda dialog: dialog.accept())
        page.get_by_role("combobox", name="识别语言", exact=True).select_option("en")
        button("自动生成字幕").click()
        try:
            expect(first).to_have_value(re.compile("meeting", re.I), timeout=180000)
            expect(button("自动生成字幕")).to_be_enabled(timeout=60000)
        finally:
            print("ASR:", page.locator("body").inner_text()[-550:], first.all_text_contents(), flush=True)
            print("edit:", page.locator("textarea").evaluate_all("nodes => nodes.map(n=>n.value)"), flush=True)
            print("page errors", errors, flush=True)
            page.screenshot(path=directory / "recognition.png", full_page=True)
        assert not errors and not writes, (errors, writes)
        browser.close()
        print("PASS: preview, editing, MP4, SRT and automatic captions. No uploads.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("base_url")
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    verify(args.base_url, args.output)
