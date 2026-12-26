import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import ts from 'typescript';

const source = readFileSync(new URL('../src/components/workspace/navigation.ts', import.meta.url), 'utf8');
const { outputText } = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } });
const { canOpenView, researchSearch } = await import('data:text/javascript,' + encodeURIComponent(outputText));

test('the original chat stays available on standalone hosts, optional workspace chat requires grants', () => {
  const workspace = { menus: ['agent', 'assets', 'jobs'] };
  assert.equal(canOpenView(workspace, 'assistant'), false);
  assert.equal(canOpenView(workspace, 'chat'), true);
  assert.equal(canOpenView({ ...workspace, assistant_enabled: true }, 'assistant'), true);
  assert.equal(canOpenView({ menus: ['agent'], assistant_enabled: true }, 'assistant'), false);
});

test('after login preserve the authorized entry and asset reference only', () => {
  const requested = new URLSearchParams('view=assistant&workspace=w&asset=a&pair=1&ticket=ignored&next=invalid');
  const params = new URLSearchParams(researchSearch(requested));
  assert.deepEqual(Object.fromEntries(params), { view:'assistant', workspace:'w', asset:'a', pair:'1' });
});
