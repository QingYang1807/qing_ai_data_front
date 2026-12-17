"""Run with Python + Playwright, desktop Chrome, Node, FFmpeg and installed frontend dependencies."""

import argparse
import json
import subprocess
import tempfile
import time
from array import array
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
MODULES = ROOT / "src/components/workspace/subtitles"


def output(*args):
    return subprocess.check_output(args, cwd=ROOT)


def module(name):
    return output("node", "--input-type=module", "-e", """
        import ts from 'typescript';
        import {readFileSync} from 'node:fs';
        process.stdout.write(ts.transpileModule(readFileSync(process.argv[1], 'utf8'),
          {compilerOptions: {target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext}}).outputText);
    """, MODULES / f"{name}.ts")


def verify(path, long):
    tracks = json.loads(output("ffprobe", "-v", "error", "-of", "json", "-show_streams", path))["streams"]
    video, = (track for track in tracks if track["codec_type"] == "video")
    audio, = (track for track in tracks if track["codec_type"] == "audio")
    assert len(tracks) == 2 and video["codec_name"] == "h264" and audio["codec_name"] == "aac"
    width, height, frames, duration = (320, 180, "7800", 3900) if long else (1920, 1080, "90", 3)
    assert (video["width"], video["height"], video["nb_frames"]) == (width, height, frames)
    assert abs(float(video["duration"]) - duration) < 0.06
    assert abs(float(video["duration"]) - float(audio["duration"])) < 0.06

    # At the instant of the cue, the tone is on for the short clip and off for the long one.
    for second in ([0, 1950, 3898, 3899] if long else [0, 1, 2]):
        samples = array("h", output("ffmpeg", "-v", "error", "-ss", f"{second}.4", "-i", path, "-t", "0.2",
                                    "-vn", "-ar", "8000", "-f", "s16le", "-"))
        frame = output("ffmpeg", "-v", "error", "-ss", f"{second}.5", "-i", path, "-frames:v", "1",
                       "-pix_fmt", "rgb24", "-f", "rawvideo", "-")
        assert len(frame) == width * height * 3 and frame[2] > 200, "Original blue background lost"
        white = sum(red > 180 for red in frame[::3])
        cue = second in (1950, 3899) if long else second == 1
        assert (white > 100) == cue, (second, white)
        assert (max(map(abs, samples)) > 500) == (cue != long), second


def run(directory, long):
    source = directory / "source.mp4"
    if long:
        # Low frame rate to keep the hour-long, multi-chunk regression practical on laptops.
        output("ffmpeg", "-v", "error", "-f", "lavfi", "-i", "color=blue:size=320x180:rate=2:duration=3900",
               "-f", "lavfi", "-i", "sine=frequency=440:duration=3900:sample_rate=16000",
               "-af", "volume=0:enable='between(t,1950,1951)+gte(t,3899)'", "-c:v", "libx264", "-c:a", "aac", source)
    else:
        output("ffmpeg", "-v", "error", "-f", "lavfi", "-i", "color=blue:size=1920x1080:rate=30:duration=3",
               "-f", "lavfi", "-i", "sine=frequency=440:duration=1:sample_rate=48000",
               "-af", "adelay=1000,apad=pad_dur=1", "-c:v", "libx264", "-c:a", "aac", source)
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(channel="chrome")
        page = browser.new_page()
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.route("**/*", lambda route: route.abort())
        page.route("https://test.invalid/", lambda route: route.fulfill(content_type="text/html", body="""
          <input type="file">
          <script type="importmap">{"imports":{"mediabunny":"/mediabunny.mjs"}}</script>
        """))
        page.route("**/encode.mjs", lambda route: route.fulfill(content_type="text/javascript", body=module("encode")))
        page.route("**/captions.mjs", lambda route: route.fulfill(content_type="text/javascript", body=module("captions")))
        page.route("**/mediabunny.mjs", lambda route: route.fulfill(content_type="text/javascript",
                   path=ROOT / "node_modules/mediabunny/dist/bundles/mediabunny.mjs"))
        page.goto("https://test.invalid/")
        page.locator("input").set_input_files(source)
        page.evaluate("Promise.all([import('/encode.mjs'), import('/captions.mjs'), import('mediabunny')]).then(() => true)")
        modes = ("disk", "blob", "cancel") if long else ("disk", "blob", "cancel", "invalid", "denied")
        for mode in modes:
            start = time.perf_counter()
            result = page.evaluate("""async ([mode, cue]) => {
              const {encode} = await import('/encode.mjs');
              const {makePainter} = await import('/captions.mjs');
              const dir = await navigator.storage.getDirectory();
              const handle = await dir.getFileHandle('output.mp4', {create: true});
              const previous = await handle.createWritable();
              await previous.write('previous');
              await previous.close();
              // Replace only the native modal picker; Chrome owns the actual file, writes and commits.
              window.showSaveFilePicker = mode === 'blob' ? undefined : async () => handle;
              if (mode === 'denied') window.showSaveFilePicker = async () => {
                throw new DOMException('Access denied', 'NotAllowedError');
              };
              const input = mode === 'invalid' ? new File(['broken'], 'broken.mp4') : document.querySelector('input').files[0];
              const controller = new AbortController();
              const updates = [];
              const paint = makePainter([
                {start: cue, end: cue + 1, text: '第一句字幕'},
                {start: 3899, end: 3900, text: '最后一句字幕'}
              ], {size: 108, color: 'white', animation: 'slide', font: 'sans-serif', position: 'bottom', backdrop: true});
              const draw = (ctx, seconds) => {
                if (mode === 'cancel' && seconds >= cue / 2) controller.abort();
                paint(ctx, seconds);
              };
              try {
                const blob = await encode(input, draw, n => updates.push(n), controller.signal);
                const file = blob ?? await handle.getFile();
                return {url: URL.createObjectURL(file), saved: blob === null, updates};
              } catch (error) {
                return {failure: error.name, message: error.message, previous: await (await handle.getFile()).text(), updates};
              }
            }""", [mode, 1950 if long else 1])
            elapsed = time.perf_counter() - start
            if mode in ("cancel", "invalid", "denied"):
                assert result.get("previous") == "previous" and 1 not in result["updates"], mode
                assert (result["failure"] == "AbortError") == (mode == "cancel"), result
                if mode != "cancel":
                    assert any("\u4e00" <= char <= "\u9fff" for char in result["message"]), result
                continue
            assert "failure" not in result, result.get("message")
            assert result["saved"] == (mode == "disk")
            assert result["updates"][-1] == 1 and result["updates"] == sorted(result["updates"])
            path = directory / f"{mode}.mp4"
            with page.expect_download() as download:
                page.evaluate("""url => {
                  const link = document.createElement('a');
                  link.href = url;
                  link.download = 'movie.mp4';
                  link.click();
                }""", result["url"])
            download.value.save_as(path)
            page.evaluate("url => URL.revokeObjectURL(url)", result["url"])
            verify(path, long)
            print(f"{mode}: {path.stat().st_size:,} bytes in {elapsed:.2f} seconds", flush=True)
        assert not errors, errors
        browser.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--long", action="store_true", help="Use a 65-minute, 2 fps synthetic video")
    with tempfile.TemporaryDirectory() as tmp:
        run(Path(tmp), parser.parse_args().long)
    print("PASS: disk, blob, timed pixels, synchronized audio, cancellation")
