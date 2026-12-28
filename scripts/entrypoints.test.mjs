import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';

const require = createRequire(import.meta.url);
const { unstable_getResponseFromNextConfig: route } = require('next/experimental/testing/server');
const nextConfig = require('../next.config.js');
const primary = 'https://data.qingyang.ai';
const alias = 'https://dataops.qingyang.ai';

async function visit(url) {
  return route({ url, nextConfig, headers: { host: new URL(url).host } });
}

test('the alias hands page requests to the session host without losing the deep link', async () => {
  const rules = await nextConfig.redirects();
  const dashboard = rules.find(rule => rule.source === '/dashboard' && rule.has?.some(c => c.type === 'host'));
  assert.equal(dashboard?.destination, primary + '/dashboard', 'avoid empty wildcards on Vercel');
  const search = '?view=video&workspace=w&video=v&tab=' + encodeURIComponent('笔记');
  for (const page of ['/', '/dashboard', '/dashboard/dataset/example', '/subtitles', '/atlas', '/login', '/welcome']) {
    const result = await visit(alias + page + search);
    assert.equal(result.status, 307, page);
    const destination = page === '/' ? '/dashboard' : page === '/welcome' ? '/login' : page;
    assert.equal(result.headers.get('location'), primary + destination + search);
  }
});

test('keep primary and preview page routing unchanged and leave API and static resources alone', async () => {
  for (const origin of [primary, 'http://localhost:5000', 'https://dataopsXqingyangXai', 'https://dataops.qingyang.ai.example.org']) {
    for (const page of ['/?view=video', '/welcome', '/login', '/dashboard?view=video', '/subtitles', '/atlas']) {
      assert.equal((await visit(origin + page)).headers.get('location'), null, origin + page);
    }
  }
  for (const path of ['/api/dataops/login', '/api/dataops/session', '/_next/static/file.js', '/models/example.wasm']) {
    assert.equal((await visit(alias + path)).headers.get('location'), null, path);
  }
  for (const [path, target] of [['dataset/a', '?view=datasets'], ['processing/a', '?view=jobs'], ['legacy', '']]) {
    const response = await visit(primary + '/dashboard/' + path);
    assert.equal(response.status, 307);
    assert.equal(response.headers.get('location'), primary + '/dashboard' + target);
  }
});
