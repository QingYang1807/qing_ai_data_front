import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
const source = readFileSync(new URL('../src/components/workspace/search-model.ts', import.meta.url), 'utf8');
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
});
const {
  serviceGroups,
  serviceDraft,
  validateDraft,
  remaining,
  ref,
  hasChanges,
  canSubmit,
  forInstance,
  shortCredential,
  isCurrent,
  externalDocs,
} = await import('data:text/javascript,' + encodeURIComponent(outputText));
const product = {
  id: 'web',
  provider: '服务',
  name: '搜索',
  permission: 'search.use.web',
  family: 'search',
  variants: ['safe'],
  priority: 2,
  platforms: ['web'],
  fields: [{ key: 'first' }, { key: 'second' }],
};
const fetch = { ...product, family: 'fetch', id: 'article', name: '原文' };
const instance = {
  ...serviceDraft(product),
  id: '1',
  version: 3,
  configured: true,
  credential_ref: 'version-a1b2',
  alias: 'alpha',
  actions: ['search.provider.read', 'search.route.configure'],
};
const directory = { products: [fetch, product], instances: [instance, { ...instance, id: '2', alias: 'beta' }] };

test('groups preserve independent products and instances, including empty and missing groups', () => {
  assert.deepEqual(serviceGroups(directory, 'native', '', true), []);
  assert.deepEqual(serviceGroups({ products: [], instances: [] }, 'all', '', true), []);
  const groups = serviceGroups(directory, 'all', '', true);
  assert.equal(groups.length, 1);
  assert.deepEqual(groups[0].rows.map(ref), ['1', '2', 'new:article']);
  assert.deepEqual(serviceGroups(directory, 'fetch', '', true)[0].rows.map(ref), ['new:article']);
  assert.deepEqual(serviceGroups(directory, 'all', 'BETA', false)[0].rows.map(ref), ['2']);
  assert.equal(serviceGroups(directory, 'all', 'not found', false).length, 0);
});
test('credential rotation is write-only and paired credentials must be complete', () => {
  const draft = serviceDraft(product, { ...instance, credentials: { first: 'not-for-draft' } });
  assert.equal('credentials' in draft, false);
  assert.equal('credential_ref' in draft, false);
  assert.equal(shortCredential(instance), '•••• a1b2');
  assert.equal(validateDraft(product, draft), '');
  assert.ok(validateDraft(product, { ...draft, credentials: { first: 'partial' } }));
  assert.equal(validateDraft(product, { ...draft, credentials: { first: 'demo-1', second: 'demo-2' } }), '');
  assert.ok(validateDraft(fetch, { ...draft, enabled: true }));
  assert.equal(hasChanges(draft, instance), false);
  assert.equal(hasChanges({ ...draft, clear: true }, instance), true);
});
test('unknown balance is distinct from zero, health never crosses configuration versions', () => {
  assert.equal(remaining({ remaining: null, total: 100 }), null);
  assert.equal(remaining({ remaining: 0, total: 100 }), 0);
  assert.equal(remaining({ remaining: 100 }), null);
  assert.equal(remaining({ remaining: 14, total: 100 }), 14);
  assert.equal(isCurrent({ ...instance, last_test: { version: 2 } }), false);
  assert.equal(isCurrent({ ...instance, last_test: { version: 3 } }), true);
});
test('instance-specific rights override broad UI permission, check changed actions independently', () => {
  const allowed = forInstance(() => true, instance);
  assert.equal(allowed('search.provider.read', 'iam.grants.read'), true);
  assert.equal(allowed('search.provider.update'), false);
  const draft = serviceDraft(product, instance);
  assert.equal(canSubmit({ ...draft, clear: true }, allowed, instance), false);
  assert.equal(canSubmit({ ...draft, alias: 'edited' }, allowed, instance), false);
  assert.equal(canSubmit({ ...draft, credentials: { first: 'demo-1', second: 'demo-2' } }, allowed, instance), false);
  const limited = forInstance(() => false, { ...instance, actions: ['search.credentials.rotate'] });
  assert.equal(canSubmit({ ...draft, credentials: { first: 'demo-1', second: 'demo-2' } }, limited, instance), true);
  assert.equal(canSubmit({ ...draft, bind: '2' }, limited, instance), false);
  assert.equal(canSubmit({ ...draft, enabled: true }, limited, instance), false);
});
test('external help links only use HTTPS and cannot contain a user or password', () => {
  assert.equal(externalDocs('javascript:alert(0)'), undefined);
  assert.equal(externalDocs('http://example.test/doc'), undefined);
  assert.equal(externalDocs('https://user@example.test/doc'), undefined);
  assert.equal(externalDocs('https://example.test/doc'), 'https://example.test/doc');
});
