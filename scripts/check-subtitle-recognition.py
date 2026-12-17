"""Run with a built DataOps URL, Python Playwright, Chrome, FFmpeg and macOS say."""
import argparse
import re
import subprocess
import tempfile
from pathlib import Path
from time import perf_counter

from playwright.sync_api import expect, sync_playwright

# Render paragraphs independently so timestamps have ground truth, then join without inserted silence.
SPEECH = """
Good morning, everyone. We are testing a local video editor on an ordinary computer. The entire recording stays here, even when the internet is slow.
My first story is about a small garden in the city. Last spring we planted tomatoes, carrots, and beans in a wooden box by the window. We checked the soil in the morning. After a week, the first green leaves appeared. The children were very excited. A month later they could see flowers on the tallest plants.
The next part explains how to make fresh bread. Put flour and water in a bowl. Add a little salt and mix until the dough feels soft. Cover it with a clean towel and wait for an hour. If the room is warm, the dough will rise more quickly. Heat the oven before you start baking. The kitchen will soon smell wonderful.
Finally, let us look at the travel plan for tomorrow. We will meet at the train station after breakfast. Please bring a small bag, a warm jacket, a bottle of water, and a camera. Our guide will take us through the old town and show us a museum near the river. We have tickets for the afternoon concert.
After the concert, we will climb a hill to watch the sunset. A narrow path leads to a wooden bench under the trees. From there we can see the lake, the bridge, and all the lights in the village below.
At the end of the day, remember to save a copy of your pictures. You can send them to your friends or print your favorite photo. Thank you for listening and have a good evening.
""".strip().splitlines()


def run(*args):
    return subprocess.check_output(args)


def video(root, name, seconds, *inputs):
    target = root / (name + ".mp4")
    run("ffmpeg", "-v", "error", "-f", "lavfi", "-i", f"color=s=128x128:r=1:d={seconds}",
        *inputs, "-c:v", "libx264", "-c:a", "aac", target)
    return target


def narrative(root):
    args, starts = [], []
    duration = 0
    for index, text in enumerate(SPEECH):
        audio = root / f"part-{index}.aiff"
        run("say", "-v", "Samantha", "-r", "126", "-o", audio, text)
        args.extend(["-i", audio])
        starts.append(duration)
        duration += float(run("ffprobe", "-v", "error", "-show_entries", "format=duration",
                              "-of", "default=nw=1:nk=1", audio))
    streams = "".join(f"[{i + 1}:a]" for i in range(len(SPEECH)))
    path = video(root, "speech", duration, *args, "-filter_complex",
                 streams + f"concat=n={len(SPEECH)}:v=0:a=1[a]", "-map", "0:v", "-map", "[a]",
                 "-ar", "44100", "-ac", "2")
    return path, starts, duration


def words(text):
    return re.findall("[a-z]+", text.lower())


def validate_speech(cues, starts, duration):
    reference = words(" ".join(SPEECH))
    marked = [(word, start) for start, _, text in cues for word in words(text)]
    result = [word for word, _ in marked]
    # Minimum word-level edit distance, ignoring punctuation and case.
    costs = list(range(len(result) + 1))
    for i, expected in enumerate(reference, 1):
        row = [i]
        for j, actual in enumerate(result, 1):
            row.append(min(costs[j] + 1, row[-1] + 1, costs[j - 1] + (expected != actual)))
        costs = row
    errors = costs[-1]
    print(f"{duration:.2f} s English: {errors}/{len(reference)} edits, WER {errors / len(reference):.2%}")
    assert errors < len(reference) * 0.1, result
    for expected, text in zip(starts, SPEECH):
        marker = words(text)[:3]
        # A phrase may straddle two cues, or share one with the previous sentence.
        starts_at = next((start for i, (_, start) in enumerate(marked) if result[i:i+3] == marker), None)
        assert starts_at is not None and abs(starts_at - expected) < 4, (expected, marker, cues)
        print(f"{' '.join(marker)}: source {expected:.3f}, cue {starts_at:.3f}")
    assert abs(cues[-1][1] - duration) < 3


def seconds(stamp):
    hours, minutes, value = stamp.replace(",", ".").split(":")
    return int(hours) * 3600 + int(minutes) * 60 + float(value)


def check(base, root):
    with sync_playwright() as p:
        browser = p.chromium.launch(channel="chrome")
        page = browser.new_page()
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.on("dialog", lambda dialog: dialog.accept())
        page.goto(base.rstrip("/") + "/subtitles")
        choose = page.locator('input[type="file"][accept*="video"]')
        start = page.get_by_role("button", name="自动生成字幕", exact=True)
        expect(start).to_be_visible()

        def recognize(path, simplify=False):
            choose.set_input_files(path)
            expect(page.get_by_text(path.name, exact=True)).to_be_visible()
            page.get_by_role("combobox", name="识别语言", exact=True).select_option("auto")
            before = perf_counter()
            start.click()
            expect(page.get_by_text(re.compile("已生成 .* 条字幕"))).to_be_visible(timeout=180000)
            print(f"{path.name} recognition: {perf_counter() - before:.2f} s", flush=True)
            if simplify:
                page.get_by_role("button", name="转为简体", exact=True).click()
                expect(page.get_by_text(re.compile("已转为简体"))).to_be_visible(timeout=30000)
            stamps = page.locator('input[type="number"][aria-label$="秒数"]').evaluate_all(
                "nodes => nodes.map(element => element.valueAsNumber)")
            assert stamps and all(stamp == round(stamp, 3) for stamp in stamps), stamps
            with page.expect_download() as download:
                page.get_by_role("button", name="下载 SRT", exact=True).click()
            result = []
            for block in download.value.path().read_text().strip().split("\n\n"):
                _, timing, text = block.split("\n", 2)
                begin, end = map(seconds, timing.split(" --> "))
                assert 0 <= begin < end and (not result or begin >= result[-1][1]), block
                result.append((begin, end, text))
            print(result, flush=True)
            return result

        choose.set_input_files(video(root, "no-track", 2))
        start.click()
        expect(page.get_by_role("main").get_by_role("alert")).to_contain_text("没有音轨", timeout=30000)
        choose.set_input_files(video(root, "silent", 3, "-f", "lavfi", "-i", "anullsrc=d=3"))
        start.click()
        expect(page.get_by_role("main").get_by_role("alert")).to_contain_text("没有识别到语音", timeout=30000)
        source = root / "chinese.aiff"
        run("say", "-v", "Tingting", "-o", source, "大家好，今天我们一起学习如何制作视频字幕。")
        chinese = video(root, "chinese", 8, "-i", source)
        choose.set_input_files(chinese)
        start.click()
        page.get_by_role("button", name="取消", exact=True).click()
        expect(page.get_by_text(re.compile("已取消"))).to_be_visible()
        assert "今天我们" in "".join(text for _, _, text in recognize(chinese, simplify=True))
        path, anchors, length = narrative(root)
        validate_speech(recognize(path), anchors, length)

        # Mostly silence. Check clock drift on long files independently of continuous-speech quality.
        voice = root / "english.aiff"
        run("say", "-v", "Samantha", "-o", voice, "The meeting starts tomorrow morning at nine o'clock.")
        audio = ("[1:a]aresample=16000,asplit=3[first][second][third];"
                 "[second]adelay=1950000:all=1[mid];[third]adelay=3885000:all=1[late];"
                 "[first][mid][late]amix=inputs=3,apad=whole_dur=3900[a]")
        long = video(root, "hour", 3900, "-i", voice, "-filter_complex", audio,
                     "-map", "0:v", "-map", "[a]", "-ac", "1")
        cues = recognize(long)
        assert len(cues) == 3, cues
        for offset in (0, 1950, 3885):
            assert any(abs(begin - offset) < 0.5 and "meeting" in text.lower() for begin, _, text in cues)
        assert not errors, errors
        browser.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("base_url")
    with tempfile.TemporaryDirectory() as directory:
        check(parser.parse_args().base_url, Path(directory))
