import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import ts from 'typescript';

const source = readFileSync(new URL('../src/components/workspace/navigation.ts', import.meta.url), 'utf8');
const { outputText } = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } });
const { canOpenView, researchSearch, resolveDashboard, scopeLink, isPairing } =
  await import('data:text/javascript,' + encodeURIComponent(outputText));

test('the original chat stays available on standalone hosts, optional workspace chat requires grants', () => {
  const workspace = { menus: ['agent', 'assets', 'jobs'] };
  assert.equal(canOpenView(workspace, 'assistant'), false);
  assert.equal(canOpenView(workspace, 'chat'), true);
  assert.equal(canOpenView({ ...workspace, assistant_enabled: true }, 'assistant'), true);
  assert.equal(canOpenView({ menus: ['agent'], assistant_enabled: true }, 'assistant'), false);
});

test('after login preserve the authorized entry and asset reference only', () => {
  const requested = new URLSearchParams('view=assistant&workspace=w&asset=a&ticket=ignored&next=invalid');
  const params = new URLSearchParams(researchSearch(requested));
  assert.deepEqual(Object.fromEntries(params), { view:'assistant', workspace:'w', asset:'a' });
});

test('pairing retains only the chosen scope on login and switches, even via inaccessible tenants', () => {
  const tenants = [{ id: 't1' }, { id: 't2' }];
  const workspaces = [
    { id: 'w1', tenant_id: 't1', menus: ['assets'] },
    { id: 'w2', tenant_id: 't2', menus: ['assets'] },
    { id: 'w3', tenant_id: 't2', menus: ['agent', 'assets', 'jobs'], assistant_enabled: true },
  ];
  const requested = new URLSearchParams('view=assistant&workspace=w1&asset=private&pair=1&ticket=x&next=other');
  const login = new URLSearchParams(researchSearch(requested));
  assert.deepEqual(Object.fromEntries(login), { view: 'assistant', workspace: 'w1', pair: '1' });
  const tenant = new URL(scopeLink(login, { tenant: 't2' }), 'https://host.test').searchParams;
  assert.deepEqual(Object.fromEntries(tenant), { tenant: 't2', view: 'assistant', pair: '1' });
  assert.equal(resolveDashboard(tenant, tenants, workspaces).notice, 'view');
  const next = new URL(scopeLink(tenant, { tenant: 't2', workspace: 'w3' }), 'https://host.test').searchParams;
  assert.deepEqual(Object.fromEntries(next), { tenant: 't2', workspace: 'w3', view: 'assistant', pair: '1' });
  assert.equal(isPairing(next), true);
  assert.equal(resolveDashboard(next, tenants, workspaces).view, 'assistant');
});

test('ordinary embedded pages and unrelated views do not enter pairing on a scope switch', () => {
  const scope = { tenant: 'team', workspace: 'reports', view: 'assistant' };
  for (const search of ['view=assistant&asset=x', 'view=chat&pair=1', 'view=assistant&pair=0']) {
    const params = new URLSearchParams(search);
    assert.equal(isPairing(params), false);
    assert.equal(scopeLink(params, scope), '/dashboard?tenant=team&workspace=reports&view=assistant');
  }
});
