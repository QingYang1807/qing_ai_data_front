import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';

const require = createRequire(import.meta.url);
const { QueryClient, QueryClientProvider } = require('@tanstack/react-query');

function loadSettings() {
  const temp = mkdtempSync(join(import.meta.dirname, '.settings-'));
  try {
    for (const file of ['api.ts', 'navigation.ts', 'shared.tsx', 'select.tsx', 'model-settings.tsx']) {
      const source = new URL('../src/components/workspace/' + file, import.meta.url);
      const result = ts.transpileModule(readFileSync(source, 'utf8'), {
        fileName: file,
        compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
      });
      writeFileSync(join(temp, file.replace(/\.tsx?$/, '.js')), result.outputText);
    }
    writeFileSync(join(temp, 'model-settings.css'), '');
    return require(join(temp, 'model-settings.js')).ModelSettings;
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

const ModelSettings = loadSettings();
const workspace = { id: 'workspace', name: '产品', role: 'admin', menus: ['agent', 'governance'] };
const profile = {
  source: 'system', model: 'alpha', key_set: true, available: true, local: false, base_url: 'https://example.test/v1',
};

function render(current, models) {
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: 1000 } } });
  client.setQueryData([workspace.id, 'model-settings'], current);
  if (models) client.setQueryData([workspace.id, 'model-catalog', 0, current.base_url], { models, latency_ms: 17 });
  return renderToStaticMarkup(createElement(QueryClientProvider, { client },
    createElement(ModelSettings, { workspace })));
}

test('settings expose a model selector backed by the workspace catalog, without free-form model input', () => {
  const page = render(profile, ['alpha', 'beta']);
  assert.match(page, /已加载 2 个模型 · 17 ms/);
  assert.match(page, /默认模型/);
  assert.match(page, /aria-haspopup="listbox"/);
  assert.match(page, /aria-label="刷新模型列表"/);
  assert.doesNotMatch(page, /id="model-name"|恢复系统默认/);
  assert.match(page, /value="save" disabled=""/);
});

test('missing and empty catalogs preserve the current value and recovery actions', () => {
  const missing = render({ ...profile, source: 'workspace' }, ['beta']);
  assert.match(missing, /列表中没有「alpha」/);
  assert.match(missing, /恢复系统默认/);
  const empty = render(profile, []);
  assert.match(empty, /服务未返回模型/);
  assert.match(empty, /当前生效/);
  assert.match(empty, /aria-label="刷新模型列表"/);
});

test('a workspace without a credential starts in connection setup and cannot test or save', () => {
  const page = render({ ...profile, model: '', key_set: false, available: false });
  assert.match(page, /aria-expanded="true" aria-controls="model-credentials"/);
  assert.match(page, /type="password" required=""/);
  assert.match(page, /value="test" disabled=""/);
  assert.match(page, /value="save" disabled=""/);
  assert.match(page, /尚未配置模型/);
});
