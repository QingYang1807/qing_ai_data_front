import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import ts from 'typescript';

async function load(file) {
  const input = readFileSync(new URL('../src/components/workspace/' + file + '.ts', import.meta.url), 'utf8');
  const { outputText } = ts.transpileModule(input, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
  });
  return import('data:text/javascript,' + encodeURIComponent(outputText));
}
const { dashboardLink, researchSearch, resolveDashboard } = await load('navigation');
const { accessPreview, checkedDetail, readerRole, refreshPeriod, ruleFor, selectedVersion } = await load('weekly-model');

test('weekly sign-in returns to the same Spider workspace and never forwards asset or chat identifiers', () => {
  const target = new URL(dashboardLink({ view: 'spider', weekly: '1', workspace: 'w' }), 'https://host.test');
  target.searchParams.set('chat', 'private');
  target.searchParams.set('asset', 'private');
  const after = new URLSearchParams(researchSearch(target.searchParams));
  assert.deepEqual(Object.fromEntries(after), { view: 'spider', weekly: '1', workspace: 'w' });
  const ws = { id: 'w', tenant_id: 't', menus: ['agent', 'assets', 'jobs', 'datasets'] };
  assert.equal(resolveDashboard(after, [{ id: 't' }], [ws]).view, 'spider');
  assert.equal(resolveDashboard(after, [{ id: 't' }], []).notice, 'scope');
  assert.equal(researchSearch(new URLSearchParams('view=spider&weekly=0&asset=a')), '?view=spider&asset=a');
  assert.equal(researchSearch(new URLSearchParams('view=chatbi&weekly=1')), '?view=chatbi');
});

const latest = { version_id: 'v2', digest: 'd2', total: 2, source: 'metabase/metabase' };
const earlier = { version_id: 'v1', digest: 'd1', total: 1, source: latest.source };
const overview = { source: 'metabase', state: 'ready', admin: true, versions: [latest, earlier] };
const issue = 'https://github.com/metabase/metabase/issues/42';
const detail = {
  ...latest,
  rows: [{ topic: '导出', source_count: 2 }],
  links: [
    { url: issue }, { url: issue + '?extra=1' }, { url: 'https://github.com/other/project/issues/2' },
    { url: 'javascript:void(0)' },
  ],
};

test('keep the last authorized snapshot on sync failure and hide it on revocation or expiry', () => {
  assert.equal(selectedVersion(overview, ''), latest);
  assert.equal(selectedVersion(overview, 'v1'), earlier);
  assert.equal(selectedVersion(overview, 'expired'), undefined);
  assert.equal(selectedVersion({ ...overview, state: 'failed', error: '同步失败' }, ''), latest);
  for (const state of ['revoked', 'off']) {
    assert.equal(selectedVersion({ ...overview, state }, 'v2'), undefined);
  }
  assert.equal(selectedVersion({ ...overview, error: 'blocked' }, ''), undefined);
  assert.equal(selectedVersion(undefined, ''), undefined);
});

test('a visible snapshot belongs to the requested version, project, and aggregate totals', () => {
  assert.deepEqual(checkedDetail(overview, latest, detail).links, [{ url: issue }]);
  assert.deepEqual(checkedDetail({ ...overview, admin: false }, latest, detail).links, []);
  assert.throws(() => checkedDetail(overview, earlier, detail));
  for (const changes of [{ source: 'another/repo' }, { digest: 'changed' }, { rows: [] }, { total: 3 }]) {
    assert.throws(() => checkedDetail(overview, latest, { ...detail, ...changes }));
  }
});

test('changing the next sample size preserves historical limits and rejects inconsistent reports', () => {
  const next = { ...overview, sample_limit: 10 };
  const original = { ...latest, sample_limit: 20 };
  assert.equal(checkedDetail(next, original, { ...detail, sample_limit: 20 }).sample_limit, 20);
  assert.throws(() => checkedDetail(next, original, { ...detail, sample_limit: 10 }));
  const smaller = { ...latest, sample_limit: 10, total: 11 };
  assert.throws(() => checkedDetail(next, smaller, { ...detail, ...smaller, rows: [{ source_count: 11 }] }));
});

test('polling stops after revocation and while disabled, then slows down on settlement', () => {
  for (const state of ['revoked', 'off']) assert.equal(refreshPeriod({ state }), false);
  assert.equal(refreshPeriod(undefined), false);
  assert.equal(refreshPeriod({state: 'revoked', unconfirmed: {slides: 1}}), 5000);
  assert.equal(refreshPeriod({state: 'revoked', unconfirmed: {report: 0}}), false);
  assert.ok(refreshPeriod({ state: 'queued' }) < refreshPeriod({ state: 'ready' }));
  assert.ok(refreshPeriod({ state: 'running' }) < refreshPeriod({ state: 'failed' }));
});

test('individual policy controls preserve other overrides and respect tenant restrictions', () => {
  const policy = { roles: ['viewer'], users: { member1: 'deny', member2: 'allow' }, download: false };
  const rule = ruleFor(policy, 'member1', 'inherit');
  assert.deepEqual(rule.users, { member2: 'allow' });
  assert.deepEqual(ruleFor(rule, 'member1', 'deny'), policy);
  assert.equal(policy.users.member1, 'deny');
  assert.equal(readerRole({ role: 'admin', tenant_role: 'viewer' }), 'viewer');
  assert.equal(readerRole({ role: 'editor', tenant_role: 'member' }), 'editor');
});

test('preview distinguishes current rights from pending role, download, and personal overrides', () => {
  const member = { username: 'reader', role: 'editor', tenant_role: 'viewer' };
  const saved = { roles: ['editor'], users: {}, download: false };
  const read = { ...saved, roles: ['viewer'] };
  const download = { ...read, download: true };
  const deny = ruleFor(download, 'reader', 'deny');
  assert.deepEqual(accessPreview(saved, saved, member), { current: '不可查看', pending: null });
  assert.deepEqual(accessPreview(saved, read, member), { current: '不可查看', pending: '仅可查看' });
  assert.deepEqual(accessPreview(read, download, member), { current: '仅可查看', pending: '可查看和下载' });
  assert.deepEqual(accessPreview(download, deny, member), { current: '可查看和下载', pending: '不可查看' });
  assert.deepEqual(accessPreview(deny, deny, member), { current: '不可查看', pending: null });
  assert.equal(accessPreview(saved, ruleFor(saved, 'reader', 'allow'), member).pending, '仅可查看');
});

test('product access is explicit, independently revocable and fixed links keep the selected revision', async () => {
  const { switchProduct, productLink } = await load('weekly-model');
  const policy = { roles: ['viewer'], users: { eve: 'deny' }, download: false };
  let share = switchProduct(policy, 'report', true);
  share = switchProduct(share, 'slides', true);
  share = switchProduct(share, 'report', false);
  assert.deepEqual(share, { ...policy, products: ['slides'] });
  assert.equal(productLink('slides', 'ws'), 'https://ppt.qingyang.ai/s/dataops/#workspace=ws');
  assert.equal(productLink('report', 'ws', 'vs'), 'https://report.qingyang.ai/s/dataops/#workspace=ws&version=vs');
});
