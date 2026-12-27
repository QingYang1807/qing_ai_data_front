import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import ts from 'typescript';

const source = readFileSync(new URL('../src/components/workspace/tool-usage.ts', import.meta.url), 'utf8');
const { outputText } = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } });
const { rankTools, usageKey, recentOpens, recordOpen, createUsage } = await import('data:text/javascript,' + encodeURIComponent(outputText));
const now = Date.UTC(2026, 11, 26);
const day = 86400000;
const defaults = ['video', 'table.workflow', 'image.ocr', 'document.extract', '/subtitles', 'chatbi'];
const allowed = ['sql', 'spider', 'image.convert', ...defaults.toReversed()];
const visit = (id, age = 0) => ({ id, at: now - day * age });
const task = (id, extra = {}) => ({
  status: 'succeeded', created_at: new Date(now - day).toISOString(),
  steps: [{ capability: id }, { capability: id }], ...extra,
});

test('six stable defaults and no unavailable, removed, duplicate or home entries', () => {
  assert.deepEqual(rankTools(allowed, [], [], now), defaults);
  assert.deepEqual(rankTools(['video', 'video', 'factory', 'tools', 'sql'], [visit('governance')], [task('image.ocr')], now),
    ['video', 'sql']);
});

test('frequency beats one recent open, equal counts favor recent use and old events expire', () => {
  const visits = [visit('sql', 1), visit('spider', 2), visit('spider', 3), visit('image.convert'),
    visit('video', 31), visit('chatbi', -1)];
  assert.deepEqual(rankTools(allowed, visits, [], now),
    ['spider', 'image.convert', 'sql', 'video', 'table.workflow', 'image.ocr']);
  const old = Array(3).fill(visit('sql', 28));
  assert.equal(rankTools(allowed, [...old, visit('spider')], [], now)[0], 'spider');
});

test('only successful personal tasks contribute, once per capability and without doubling local visits', () => {
  const history = [task('image.ocr'), task('image.convert'), task('image.convert'), task('video', { client_id: 'app' }),
    task('table.workflow', { automation_id: 'rule' }), task('document.extract', { status: 'failed' })];
  const visits = [visit('sql'), visit('sql', 0.5), visit('image.ocr'), visit('spider', 3)];
  assert.deepEqual(rankTools(allowed, visits, history, now), ['sql', 'image.convert', 'image.ocr', 'spider', 'video', 'table.workflow']);
  assert.equal(rankTools(allowed, [], history, now)[0], 'image.convert');
});

test('visits are scoped, bounded, and safe with corrupt or unavailable browser storage', () => {
  const data = new Map();
  globalThis.localStorage = { getItem: k => data.get(k), setItem: (k, v) => data.set(k, v) };
  try {
    const key = usageKey('user', { tenant_id: 't', id: 'w' });
    data.set(key, 'corrupt');
    assert.deepEqual(recentOpens(key, now), []);
    data.set(key, '[null,{},{"id":"video","at":"x"}]');
    recordOpen(key, 'video', now);
    recordOpen(key, 'video', now);
    assert.deepEqual(recentOpens(key, now), [visit('video')]);
    for (const other of [usageKey('guest', { tenant_id: 't', id: 'w' }), usageKey('user', { tenant_id: 't', id: 'z' }),
      usageKey('user', { tenant_id: 's', id: 'w' })]) assert.deepEqual(recentOpens(other, now), []);
    for (let i = 1; i <= 150; i++) recordOpen(key, 'sql', now + 5000 * i);
    assert.equal(JSON.parse(data.get(key)).length, 120);
    assert.deepEqual(recentOpens(key, now + 31 * day), []);
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, get() { throw new Error('disabled'); } });
    recordOpen(key, 'video', now);
    assert.deepEqual(recentOpens(key, now), []);
  } finally {
    delete globalThis.localStorage;
  }
});

test('two devices share visits and drain only confirmed legacy entries, including after an offline attempt', async () => {
  const store = new Map();
  globalThis.localStorage = { getItem: k => store.get(k), setItem: (k,v) => store.set(k,v) };
  let online = false;
  const server = [];
  const key = usageKey('user', { tenant_id: 't', id: 'w' });
  const request = async visits => {
    if (!online) throw Error('offline');
    if (visits) server.push(...visits);
    return { username: 'user', now: Date.now(), visits: [...server] };
  };
  try {
    store.set(key, JSON.stringify([{id:'sql', at: Date.now()-60000, private:'never send'}, {id:'file.mp4', at:Date.now()}]));
    const desktop = createUsage('user', key, new Set(allowed), request);
    const phone = createUsage('user', 'another-device', new Set(allowed), request);
    assert.deepEqual((await desktop.refresh()).visits.map(v => v.id), ['sql']);
    online = true;
    await desktop.refresh();
    await desktop.refresh();
    assert.equal(server.length, 1);
    assert.deepEqual(Object.keys(server[0]).sort(), ['at','id']);
    await phone.open('spider');
    assert.deepEqual((await desktop.refresh()).visits.map(v=>v.id), ['sql','spider']);
    assert.deepEqual((await phone.refresh()).visits, server);
    assert.deepEqual(recentOpens(key), []);
  } finally { delete globalThis.localStorage; }
});

test('server time corrects a fast client and a different session never supplies a ranking', async () => {
  const serverTime = Date.now()-300000;
  let received = [];
  let user = 'user';
  const usage = createUsage('user', 'no-storage', new Set(allowed), async visits => {
    if (visits) received = visits;
    return {username:user, now:serverTime, visits:user==='user' ? received : [visit('video')]};
  });
  await usage.open('sql');
  assert.equal(received.length, 1);
  assert.ok(Math.abs(received[0].at-serverTime)<1000);
  user = 'someone-else';
  assert.ok(!(await usage.refresh()).visits.some(v=>v.id==='video'));
});

test('a revoked history grant cannot repopulate rankings from the device cache', async () => {
  const store = new Map();
  globalThis.localStorage = { getItem: k => store.get(k), setItem: (k,v) => store.set(k,v) };
  const key = 'test-history';
  const saved = [{id:'sql', at:Date.now()-1234}];
  const denied = async () => { throw Object.assign(Error('not allowed'), {status:403}); };
  try {
    store.set(key+':synced',JSON.stringify(saved));
    const client = createUsage('user',key,new Set(allowed),denied);
    assert.deepEqual((await client.refresh()).visits,[]);
    assert.deepEqual(recentOpens(key+':synced'),[]);
    let calls=0;
    const writeOnly = createUsage('user',key,new Set(allowed),async visits=>{
      assert.deepEqual(visits.map(v=>v.id),['video']); calls++;
      return {username:'user',now:Date.now(),visits:saved};
    },false,true);
    await writeOnly.open('video');
    assert.equal(calls,1);
    assert.deepEqual((await writeOnly.refresh()).visits,[]);
    assert.deepEqual(recentOpens(key),[]);
    const readOnly = createUsage('user',key,new Set(allowed),async visits=>{
      assert.equal(visits,undefined);
      return {username:'user',now:Date.now(),visits:saved};
    },true,false);
    await readOnly.open('sql');
    assert.deepEqual((await readOnly.refresh()).visits,saved);
    assert.deepEqual(recentOpens(key),[]);
  } finally {delete globalThis.localStorage;}
});
