import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import ts from 'typescript';

const source = readFileSync(new URL('../src/components/workspace/iam-model.ts', import.meta.url), 'utf8');
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
});
const { snapshotAge, makeRule, amend, directRule, visibleRoles, matchesReply, deadline, later, describeAudit, isRestorable } =
  await import('data:text/javascript,' + encodeURIComponent(outputText));

const user = { kind: 'user', id: 'u', display: '同名' };
const role = { kind: 'role', id: 'r', display: '同名' };
const cap = { key: 'asset.read', display: '资产读取', rev: 2 };
const scope = { resource: { dataset: '1', field: 'city' }, until: '2031-01-01T00:00:00Z' };
const old = { ...makeRule(user, cap, scope, 'deny'), rule_id: 'rule' };
const overlay = (op) => makeRule(user, cap, scope, op);
const clock = { policy: 1, membership: 4, catalog: 1, resource: 1 };

test('inherit removes exactly the personal exception without adding a time condition', () => {
  const deltas = amend([], [overlay('inherit')], [old], []);
  assert.deepEqual(deltas, [
    {
      op: 'inherit',
      principal: { id: 'u', kind: 'user' },
      key: cap.key,
      rev: 2,
      resource: scope.resource,
      rule_id: 'rule',
    },
  ]);
  assert.equal(directRule(user, cap.key, { field: 'city', dataset: '1' }, [old], deltas)?.op, 'inherit');
  assert.equal(directRule(user, cap.key, { dataset: '2' }, [old], deltas), undefined);
  assert.deepEqual(amend(deltas, [overlay('deny')], [old], []), []);
});

test('shared role and user decisions use stable identifiers, isolated by scope', () => {
  const changes = [
    overlay('allow'),
    makeRule(role, cap, scope, 'allow'),
    makeRule(user, cap, { resource: {} }, 'deny'),
  ];
  assert.equal(amend([], changes, [old], []).length, 3);
  assert.equal(amend(changes, [overlay('deny')], [old], []).length, 2);
  assert.equal(directRule(role, cap.key, scope.resource, [old], changes)?.op, 'allow');
  assert.equal(directRule({ ...user, id: 'different' }, cap.key, scope.resource, [old], changes), undefined);
});

test('role membership changes preserve unrelated people, extra roles and their real binding sources', () => {
  const members = [
    { role_id: 'admin', source: 'workspace' },
    { role_id: 'r', source: 'custom' },
  ];
  const change = { op: 'attach_role', user_id: 'u', role_id: 'extra' };
  const deltas = amend([], [change, change, { ...change, user_id: 'other', role_id: 'other-role' }], [], members);
  assert.equal(deltas.length, 2);
  assert.deepEqual(visibleRoles('u', members, deltas), [
    ...members,
    { source: 'draft', role_id: 'extra', until: undefined },
  ]);
  assert.deepEqual(visibleRoles('u', members, amend(deltas, [{ ...change, op: 'detach_role' }], [], members)), members);
});

test('late preview results cannot cross user, version, sequence, capability or scope boundaries', () => {
  const target = { user_id: 'u', key: cap.key, resource: scope.resource };
  const row = {
    target,
    current: { recheck_at: '2031-01-04T00:00:00Z' },
    draft: { recheck_at: '2031-01-03T00:00:00Z' },
  };
  const reply = { base: clock, request_seq: 8, rows: [row] };
  assert.equal(matchesReply(reply, clock, 8, [target]), true);
  for (const delta of [{ user_id: 'other' }, { resource: {} }, { key: 'other' }])
    assert.equal(matchesReply(reply, clock, 8, [{ ...target, ...delta }]), false);
  assert.equal(matchesReply(reply, clock, 9, [target]), false);
  assert.equal(matchesReply(reply, { ...clock, resource: 2 }, 8, [target]), false);
  assert.equal(deadline(reply), Date.parse(row.draft.recheck_at));
  assert.equal(deadline({ ...reply, expires: scope.until }), Date.parse(scope.until));
  // The membership clock is a digest, not a sequence number.
  assert.equal(later({ ...clock, membership: 1 }, clock), true);
  assert.equal(later(clock, clock), false);
});

test('review, registry sync and role metadata are readable audit records, never policy restoration drafts', () => {
  const records = [
    { key: cap.key, state: 'pending' },
    { key: cap.key, rev: 2, op: 'verify' },
    { role_id: 'r', display: '同名' },
    { op: 'role.archive', role_id: 'r', display: '同名' },
    { op: 'registry.sync', keys: [cap.key] },
  ];
  for (const item of records) {
    assert.equal(isRestorable(item), false);
    assert.ok(describeAudit(item, [user, role], [cap]).length);
  }
  assert.equal(isRestorable(old), true);
  assert.equal(isRestorable({ op: 'detach_role', role_id: 'r', user_id: 'u' }), true);
});

test('last update is based on the observed snapshot time', () => {
  const start = Date.parse('2026-12-27T01:30:00Z');
  assert.equal(snapshotAge(start, start + 59999), '刚刚更新');
  assert.equal(snapshotAge(start, start + 60000), '1 分钟前');
  assert.equal(snapshotAge(start, start + 7200000), '2 小时前');
  assert.equal(snapshotAge(start, start + 86400000), '1 天前');
  assert.equal(snapshotAge(NaN, start), '更新时间未知');
  assert.equal(snapshotAge(start, start - 90000), '时间有偏差');
});
