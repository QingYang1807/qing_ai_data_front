import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import ts from 'typescript';

const source = readFileSync(new URL('../src/components/workspace/quark-share.ts', import.meta.url), 'utf8');
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
});
const { parseQuarkShare } = await import('data:text/javascript,' + encodeURIComponent(outputText));

test('normalizes a pasted Quark share and strips unrelated share text', () => {
  assert.deepEqual(parseQuarkShare('推荐资料\nhttps://pan.quark.cn/s/a1b2c3d4e5f6\n更多资源 https://example.org'), {
    url: 'https://pan.quark.cn/s/a1b2c3d4e5f6',
  });
});

test('optional extraction codes work from the URL, share text or explicit field', () => {
  assert.deepEqual(parseQuarkShare('https://pan.quark.cn/s/abc123?pwd=Ab12'), {
    url: 'https://pan.quark.cn/s/abc123', passcode: 'Ab12',
  });
  assert.deepEqual(parseQuarkShare('链接 https://pan.quark.cn/s/abc123。提取码：xy90'), {
    url: 'https://pan.quark.cn/s/abc123', passcode: 'xy90',
  });
  assert.deepEqual(parseQuarkShare('https://pan.quark.cn/s/abc123?passcode=Ab12', ' Jk34 '), {
    url: 'https://pan.quark.cn/s/abc123', passcode: 'Jk34',
  });
});

test('other URLs and malformed share IDs never become an import request', () => {
  for (const invalid of ['', 'https://example.org/x', 'https://pan.quark.cn.evil/s/abc123',
    'https://pan.quark.cn/s/abc123.invalid', 'https://pan.quark.cn/s/', 'https://pan.quark.cn@evil.test/s/abc123']) {
    assert.equal(parseQuarkShare(invalid), null, invalid);
  }
});

test('accept a single share identity and bound extraction codes', () => {
  const link = 'https://pan.quark.cn/s/abc123';
  assert.equal(parseQuarkShare(link + ' https://pan.quark.cn/s/def456'), null);
  assert.deepEqual(parseQuarkShare(link + ' ' + link + ' 密码:AB12'), { url: link, passcode: 'AB12' });
  assert.equal(parseQuarkShare(link, 'bad code'), null);
  assert.equal(parseQuarkShare(link, 'x'.repeat(33)), null);
});
