import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import ts from 'typescript';

const source = new URL('../src/components/workspace/subtitles/captions.ts', import.meta.url);
const js = ts.transpileModule(readFileSync(source, 'utf8'), {
  compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.ESNext },
}).outputText + '\n//# sourceURL=captions.ts';
const moduleUrl = 'data:text/javascript;base64,' + Buffer.from(js).toString('base64');
const { parseCaptions, formatCaptions, makePainter } = await import(moduleUrl);

test('SRT keeps multiline text, overlapping cues and hours past midnight in playback order', () => {
  const srt = '\uFEFF7\r\n25:00:01,030 --> 25:00:02,100\r\n第二句\r\n  \r\n8\r\n24:59:59,999 --> 25:00:03,020\r\n第一句\r\nSecond line';
  assert.deepEqual(parseCaptions(srt), [
    { start: 89999.999, end: 90003.02, text: '第一句\nSecond line' },
    { start: 90001.03, end: 90002.1, text: '第二句' },
  ]);
});

test('WebVTT reads identifiers and short timestamps without painting markup, settings or notes', () => {
  const vtt = `WEBVTT - Demo

NOTE metadata

STYLE
::cue { color: blue; }

speaker-A
00:01.250 --> 00:02.500 line:85% align:center
<v Lin><c.red>Hi</c> &amp; <b>你好</b>
<00:01.700>1 &lt; 2
`;
  assert.deepEqual(parseCaptions(vtt), [{ start: 1.25, end: 2.5, text: 'Hi & 你好\n1 < 2' }]);
});

test('broken input gives actionable errors and never drops a bad block silently', () => {
  assert.throws(() => parseCaptions('WEBVTT\n\nNOTE only a note'), /字幕/);
  assert.throws(() => parseCaptions('not subtitles'), /时间|格式/);
  const first = '00:00:01,500 --> 00:00:02,090\nGood\n\n';
  for (const invalid of [
    '00:00:03,000 --> 00:00:02,500\n倒序',
    '00:00:03,000 --> 00:00:03,000\n零时长',
    '00:00:02,000 --> 00:00:60,000\n越界',
    '00:00:02,000 --> 00:00:03,000\n',
    '00:00:03,000 --> 00:00:05,000\n一\n00:00:05,000 --> 00:00:06,000\n二',
  ]) {
    assert.throws(() => parseCaptions(first + invalid), /第\s*2\s*(条|段)/, invalid);
  }
});

test('SRT numbers blocks and carries milliseconds that round past the minute', () => {
  assert.equal(formatCaptions([
    { start: 0, end: 59.9997, text: '第一行\nLine two' },
    { start: 60.01, end: 3600.9, text: '结束' },
  ], 'srt'), '1\n00:00:00,000 --> 00:01:00,000\n第一行\nLine two\n\n2\n00:01:00,010 --> 01:00:00,900\n结束\n');
});

test('WebVTT protects literal markup, timestamps and arrows when exported', () => {
  const input = [{ start: 90001, end: 90003.05, text: 'A & B --> <b>示例</b>' }];
  const output = formatCaptions(input, 'vtt');
  assert.equal(output, 'WEBVTT\n\n25:00:01.000 --> 25:00:03.050\nA &amp; B --&gt; &lt;b&gt;示例&lt;/b&gt;\n');
  assert.deepEqual(parseCaptions(output), input);
});

test('a stray newline in the editor cannot separate the text from its timestamps', () => {
  for (const format of ['srt', 'vtt']) {
    const exported = formatCaptions([{ start: 0, end: 3, text: '\n你好\nHello\n' }], format);
    assert.deepEqual(parseCaptions(exported), [{ start: 0, end: 3, text: '你好\nHello' }]);
  }
});

const chrome = [
  process.env.CHROME_BIN,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome', '/usr/bin/chromium',
].find((path) => path && existsSync(path));

test('paint subtitles on a real Chrome canvas', { skip: !chrome && 'Set CHROME_BIN to run pixel tests' }, async (t) => {
  assert.equal(typeof makePainter, 'function');
  const dir = mkdtempSync(join(tmpdir(), 'caption-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 3 }));
  const html = `<body><script type="module">
    import { makePainter } from "${moduleUrl}";
    document.body.textContent = JSON.stringify((${sampleFrames})(makePainter));
  </script>`;
  const page = execFileSync(chrome, [
    '--headless', '--disable-background-networking', '--user-data-dir=' + dir, '--dump-dom',
    'data:text/html;charset=utf-8,' + encodeURIComponent(html),
  ], { encoding: 'utf8', stdio: 'pipe', timeout: 15000 });
  const frames = JSON.parse(page.match(/<body>(\{.*\})<\/body>/)?.[1] ?? 'null');
  assert.ok(frames, 'No frame data from Chrome');
  await t.test('seeking finds overlapping cues at inclusive starts and exclusive ends', () => {
    assert.equal(frames.start.alpha, 255);
    assert.equal(frames.end.alpha, 0);
    assert.ok(frames.both.height > frames.start.height * 1.5);
    assert.deepEqual(frames.seek, frames.start);
    assert.equal(frames.before.alpha, 0);
  });
  await t.test('wrapped bilingual text remains visible in portrait and reflows in landscape', () => {
    assert.ok(frames.portrait.width < 360);
    assert.ok(frames.portrait.height > frames.start.height * 1.5);
    assert.ok(frames.wide.height < frames.portrait.height);
    assert.ok(frames.wide.width > 360);
  });
  await t.test('the final Chinese punctuation wraps together with its word', () => {
    assert.ok(frames.punctuation.width < frames.phrase.width);
    assert.ok(frames.punctuation.height > frames.phrase.height);
  });
  await t.test('top, middle, bottom, color, backdrop and stroke reach the pixels', () => {
    assert.ok(frames.top.center < 120 && frames.start.center > 520);
    assert.ok(Math.abs(frames.middle.center - 320) < 25);
    assert.ok(frames.start.gold && frames.start.black);
    assert.ok(frames.backdrop.width > frames.start.width);
  });
  await t.test('fade, pop and slide each move through distinct keyframes', () => {
    assert.ok(frames.fade.alpha > 0 && frames.fade.alpha < 255);
    assert.ok(frames.pop.width > 0 && frames.pop.width < frames.start.width);
    assert.ok(frames.slide.center > frames.start.center);
  });
});

function sampleFrames(makePainter) {
  const canvas = new OffscreenCanvas(360, 640);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const cue = { start: 1, end: 4, text: 'Test' };
  const style = { font: 'sans-serif', size: 58, color: '#ffcc00', position: 'bottom', animation: 'none', backdrop: false };
  function sample(paint, time) {
    const { width, height } = canvas;
    ctx.clearRect(0, 0, width, height);
    paint(ctx, time);
    const pixels = ctx.getImageData(0, 0, width, height).data;
    let left = width, top = height, right = 0, bottom = 0, alpha = 0, gold = false, black = false;
    for (let i = 0; i < pixels.length; i += 4) {
      if (!pixels[i + 3]) continue;
      const x = i / 4 % width;
      const y = Math.floor(i / 4 / width);
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
      alpha = Math.max(alpha, pixels[i + 3]);
      gold ||= pixels[i] > 235 && pixels[i + 1] > 170 && pixels[i + 2] < 20;
      black ||= pixels[i] < 30;
    }
    return { width: right - left, height: bottom - top, center: (top + bottom) / 2, alpha, gold, black };
  }
  const paint = makePainter([{ start: 2, end: 3, text: '你好' }, cue], style);
  const wrapped = makePainter([{ ...cue, text: '你好，欢迎来到这里。LongUnbrokenWordThatMustWrap' }], style);
  const styled = (options) => sample(makePainter([cue], { ...style, ...options }), 1.025);
  const frames = {
    start: sample(paint, 1), both: sample(paint, 2), end: sample(paint, 4), seek: sample(paint, 3), before: sample(paint, 0.5),
    top: styled({ position: 'top' }), middle: styled({ position: 'middle' }), backdrop: styled({ backdrop: true }),
    fade: styled({ animation: 'fade' }), pop: styled({ animation: 'pop' }), slide: styled({ animation: 'slide' }),
    portrait: sample(wrapped, 2),
    phrase: sample(makePainter([{ ...cue, text: '你也想去看大海吗' }], style), 2),
    punctuation: sample(makePainter([{ ...cue, text: '你也想去看大海吗！' }], style), 2),
  };
  canvas.width = 1280;
  return { ...frames, wide: sample(wrapped, 2) };
}
