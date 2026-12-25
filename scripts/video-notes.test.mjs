import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';

// Exercise the same TSX components as the dashboard without starting a Next server.
const require = createRequire(import.meta.url);
function load() {
  const temp = mkdtempSync(join(import.meta.dirname, '.video-notes-'));
  try {
    mkdirSync(join(temp, 'video'));
    const components = ['api.ts', 'files.tsx', 'note-options.tsx', 'note-reader.tsx', 'video-reading.tsx', 'archive-assets.tsx', 'insights.tsx'];
    const video = [...components, 'timestamps.ts', 'evidence-excerpt.tsx', 'knowledge-v2.ts'];
    for (const file of ['api.ts', 'navigation.ts', 'asset-choices.ts', ...video.map(name => 'video/' + name)]) {
      const url = new URL('../src/components/workspace/' + file, import.meta.url);
      const result = ts.transpileModule(readFileSync(url, 'utf8'), {
        fileName: file,
        compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
      });
      writeFileSync(join(temp, file.replace(/\.tsx?$/, '.js')), result.outputText);
    }
    for (const name of ['note', 'video-reading', 'insights', 'evidence-excerpt', 'archive-assets']) {
      writeFileSync(join(temp, 'video', name + '.css'), '');
    }
    return Object.assign({}, ...components.map(file => require(join(temp, 'video', file.replace(/\.tsx?$/, '.js')))));
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

const { CriticalAnalysis, VideoWorkspace, NoteOptions, NoteReader, ArchiveAssets, readingSections, commentStatus, commentBadge, saveOptions, audioFile } = load();
const share = '我的周末读书笔记📚 https://xhslink.com/o/AbCdEf01234 去【小红书】看看这篇宝藏笔记吧！';
const manifest = (...files) => ({ assets: Object.fromEntries(files.map(name => [name, { size: 1024 }])), missing: {} });

test('only a Xiaohongshu share offers a comment option, initially off', () => {
  const render = (source, checked) => renderToStaticMarkup(createElement(NoteOptions, { source, checked }));
  for (const source of [share, 'http://xhslink.com/a/short', 'https://www.xiaohongshu.com/explore/6123456789abcdef12345678']) {
    assert.match(render(source), /name="include_comments"/);
    assert.doesNotMatch(render(source), /checked/);
    assert.match(render(source, true), /checked/);
  }
  for (const source of ['小红书', 'https://xhslink.com.fake.invalid/a', 'https://x.com/user/status/123']) {
    assert.equal(render(source), '');
  }
});

test('a photo note shows its text, real counts, source order and scoped downloads', () => {
  const note = {
    note_type: 'image', description: '翻到第二页\n<script>test</script>', tags: ['图集'],
    statistics: { likes: '2.6万', favorites: 0 }, comments: { status: 'skipped', count: 0, total: 23 },
    xhs_assets: {
      images: ['image-001.webp', 'image-003.jpg'], image_count: 3, live_photos: ['live-003.mp4'],
      failures: [{ name: 'image-002', message: '图片不可用' }],
    },
  };
  const markup = renderToStaticMarkup(createElement(VideoWorkspace.Provider, { value: { id: 'ws', role: 'viewer' } },
    createElement(NoteReader, { id: 'item', note, manifest: manifest('note.txt', ...note.xhs_assets.images, 'live-003.mp4') })));
  assert.match(markup, /翻到第二页\n&lt;script&gt;test&lt;\/script&gt;/);
  assert.match(markup, /#图集/);
  assert.match(markup, /收藏<\/dt><dd>0/);
  assert.doesNotMatch(markup, /分享<\/dt>/);
  assert.match(markup, /图片不可用/);
  assert.match(markup, /image-001.webp\?download=true.*image-003.jpg\?download=true/s);
  assert.match(markup, /<video[^>]+poster="[^"]+image-003.jpg"/);
  assert.match(markup, /live-003.mp4\?download=true/);
  assert.match(markup, /\/api\/dataops\/workspaces\/ws\/video\/videos\/item\/export/);
  assert.match(markup, /note.txt\?download=true/);
  assert.doesNotMatch(markup, /original\.mp4|comments\.json|audio\.m4a/);
});

test('comments distinguish opt-out, unavailable, zero and partial capture', () => {
  assert.match(commentStatus({ status: 'skipped' }), /未勾选/);
  assert.match(commentStatus({ status: 'unavailable' }), /未提供/);
  assert.match(commentStatus({ status: 'complete', count: 0 }), /暂无评论/);
  assert.match(commentStatus({ status: 'partial', count: 17, total: 418 }), /17 条.*418 条.*可见部分/);
  assert.equal(commentBadge({ status: 'partial', count: 17, total: 418 }), '含评论');
  assert.equal(commentBadge({ status: 'skipped' }), '未采评论');
  assert.equal(commentBadge({ status: 'unavailable' }), '评论不可见');
  assert.equal(commentBadge({ status: 'complete', count: 0 }), '无评论');
});

test('the reader selects relevant tabs and seekable tracks without changing older videos', () => {
  assert.equal(readingSections({})[0], '摘要');
  assert.ok(!readingSections({}).includes('笔记'));
  for (const note_type of ['image', 'text']) assert.deepEqual(readingSections({ note_type }), ['笔记', '资产']);
  assert.deepEqual(readingSections({ note_type: 'video', audio_tracks: 0 }), ['笔记', '资产']);
  const audio = { note_type: 'audio', xhs_assets: { audio: 'soundtrack.mp3' } };
  assert.ok(readingSections(audio).includes('逐字稿'));
  assert.equal(audioFile(audio, manifest('soundtrack.mp3')), 'soundtrack.mp3');
  assert.equal(audioFile(audio, manifest()), undefined);
  assert.equal(audioFile({ note_type: 'video' }, manifest('original.mp4', 'audio.m4a')), undefined);
  assert.equal(audioFile({ note_type: 'video' }, manifest('audio.m4a')), 'audio.m4a');
});

test('file exchange offers supported media, text and comments but excludes internal files', () => {
  const options = saveOptions(manifest('note.txt', 'original.mp4', 'image-004.avif', 'comment-003.png',
    'asr.wav', 'soundtrack.aac', 'image-002.jpg', 'live-002.mp4', 'comments.json', 'source_raw.json', 'audio.m4a'));
  assert.equal(options[0].name, 'original.mp4');
  assert.deepEqual(options.map(item => item.name).sort(), [
    'audio.m4a', 'comment-003.png', 'comments.json', 'image-002.jpg', 'live-002.mp4', 'note.txt', 'original.mp4', 'soundtrack.aac',
  ]);
});

test('cleanup names the audio files and only requires transcription when a speech track is waiting', () => {
  const { QueryClient, QueryClientProvider } = require('@tanstack/react-query');
  function render(...files) {
    return renderToStaticMarkup(createElement(QueryClientProvider, { client: new QueryClient() },
      createElement(VideoWorkspace.Provider, { value: { id: 'ws', role: 'editor' } },
        createElement(ArchiveAssets, { id: 'note', manifest: manifest('note.txt', ...files) }))));
  }
  assert.doesNotMatch(render('image-001.jpg', 'cover.jpg'), /转写|原始视频/);
  assert.doesNotMatch(render('original.mp4'), /完成语音转写/);
  const pending = render('soundtrack.mp3', 'asr.wav');
  assert.match(pending, /将删除 asr\.wav、soundtrack\.mp3/);
  assert.match(pending, /完成语音转写/);
  assert.doesNotMatch(render('soundtrack.aac', 'asr.wav', 'transcript.raw.json'), /完成语音转写/);
});

test('a short note without cited analysis shows the four archived sections and labels their limits', () => {
  const summary = { author_arguments: '作者提出的理由', inference: '<模型推论>', limitations: '原片很短', further_questions: '如何核实？' };
  const html = renderToStaticMarkup(createElement(CriticalAnalysis, { analysis: [], summary }));
  for (const text of ['作者提出的理由', '&lt;模型推论&gt;', '原片很短', '如何核实？', '没有逐条原文引用']) {
    assert.ok(html.includes(text), text);
  }
  assert.doesNotMatch(html, /原文依据|insight-empty/);
});

test('cited analysis remains primary, and missing summary fields do not create blank sections', () => {
  const render = (analysis, summary) => renderToStaticMarkup(createElement(CriticalAnalysis, { analysis, summary }));
  const html = render([{ kind: 'boundary', title: '片中证据', text: '来自对话', evidence: [] }], { inference: '摘要推论' });
  assert.match(html, /来自对话/);
  assert.doesNotMatch(html, /摘要推论|没有逐条原文引用/);
  assert.match(render([], { inference: '  ', one_sentence: '一句话摘要' }), /insight-empty/);
  assert.doesNotMatch(render([], { limitations: '片段有限' }), /作者论证|待核实问题/);
});
