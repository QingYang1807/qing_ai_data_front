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

function load() {
  const temp = mkdtempSync(join(import.meta.dirname, '.chat-'));
  try {
    for (const file of ['api.ts', 'navigation.ts', 'shared.tsx', 'chat-context.ts', 'chat-action.tsx']) {
      const source = new URL('../src/components/workspace/' + file, import.meta.url);
      const result = ts.transpileModule(readFileSync(source, 'utf8'), {
        fileName: file,
        compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
      });
      writeFileSync(join(temp, file.replace(/\.tsx?$/, '.js')), result.outputText);
    }
    return { ...require(join(temp, 'chat-action.js')), ...require(join(temp, 'chat-context.js')) };
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

const { ActionCard, ActionView, appendInput, inputOptions, lastInputs, restoreInputs, storeInputs } = load();

test('multiple inputs retain order and versions through drafts, transcript reload and follow-ups', () => {
  const first = { asset_id: 'a', version: 'v1', dataset: '订单 & 退款', workbench_id: 'board' };
  const extra = { asset_id: 'b', version: 'v2', dataset: '客户' };
  const pair = appendInput([first], extra);
  const items = appendInput(pair, { asset_id: 'c' });
  const saved = restoreInputs(storeInputs('last', items));
  assert.equal(saved.after, 'last');
  assert.equal(saved.sources[0].dataset, first.dataset);
  assert.equal(saved.sources[1].dataset, extra.dataset);
  const options = inputOptions(saved.sources);
  assert.deepEqual(options, {
    asset_id: 'a', dataset_version_id: 'v1', workbench_id: null,
    additional_inputs: [{ asset_id: 'b', dataset_version_id: 'v2' }, { asset_id: 'c' }],
  });
  assert.deepEqual(inputOptions(lastInputs({ context: {}, options })), options);
  assert.equal(inputOptions(saved.sources.slice(1)).dataset_version_id, 'v2');
  assert.deepEqual(inputOptions(restoreInputs(storeInputs('last', [])).sources).additional_inputs, []);
  assert.equal(restoreInputs('after=old&asset=a&board=b').sources[0].workbench_id, 'b');
});

test('additional input selection ignores duplicate assets and stops at eight inputs', () => {
  const items = Array.from({ length: 10 }, (_, i) => ({ asset_id: String(i) }));
  assert.deepEqual(items.reduce(appendInput, []), items.slice(0, 8));
  assert.deepEqual(appendInput([items[0]], { ...items[0], version: 'published' }), [items[0]]);
});

const plan = {
  title: '销售汇总', confirmed: false, action: 'workflow',
  inputs: [{ key: 'source_a', name: '订单', asset_id: 'a', version: '11112222' },
    { key: 'source_b', name: '客户.csv', asset_id: 'b' }],
  nodes: [
    { id: 'step1', operator: 'table.query', title: '只读 SQL 分析',
      inputs: { source_a: '$inputs.source_a', source_b: '$inputs.source_b' },
      params: { sql: 'SELECT a.id, b.region\nFROM source_a a JOIN source_b b ON a.id=b.id', limit: 500 } },
    { id: 'step2', operator: 'table.profile', title: '字段画像', inputs: { source: '$nodes.step1.dataset' }, params: {} },
  ],
  outputs: [],
};

function render(action, props = {}, history) {
  const client = new QueryClient();
  client.setQueryData(['w', 'chat-action', 'e'], action);
  if (history) client.setQueryData(['w', 'chat-action', 'e', history.run_id], history);
  client.setQueryData(['w', 'chat-preview', 'out'], {
    kind: 'table', truncated: false, data: { columns: ['id', 'region'], rows: [[7, '华东'], [8, null]] },
  });
  return renderToStaticMarkup(createElement(QueryClientProvider, { client },
    createElement(props.runId ? ActionView : ActionCard, {
      workspace: { id: 'w', role: 'editor' }, exchange: 'e', title: plan.title, latest: true, disabled: false, ...props,
    })));
}

test('confirmation shows every binding, SQL and parameters only to the extent permitted by server state', () => {
  const html = render(plan);
  assert.ok(html.includes(plan.nodes[0].params.sql));
  assert.match(html, /订单.*11112222.*客户.csv.*\$inputs.source_b.*最多输出 500 行.*\$nodes.step1.dataset.*确认运行工作流/s);
  assert.doesNotMatch(html, /data-output|用此结果/);
  assert.doesNotMatch(render(plan, { workspace: { id: 'w', role: 'viewer' } }), /确认运行工作流/);
  assert.match(render(plan, { disabled: true }), /disabled=""[^>]*>.*确认运行工作流/s);
  const failed = render({ ...plan, confirmed: true, status: 'failed', nodes: [
    { ...plan.nodes[0], status: 'failed', error: '字段不存在' },
  ] });
  assert.match(failed, /失败.*字段不存在/s);
  assert.doesNotMatch(failed, /确认运行工作流/);
});

test('SQL limits and the complete result requirement remain readable alongside other parameters', () => {
  const node = plan.nodes[0];
  const params = { ...node.params, require_complete: true };
  const html = render({ ...plan, nodes: [{ ...node, params }] });
  assert.match(html, /最多输出 500 行.*超过上限时停止，避免结果不完整/s);
  assert.doesNotMatch(html, /运行参数|require_complete/);
  const extra = render({ ...plan, nodes: [{ ...node, params: { ...params, mode: 'sample' } }] });
  assert.match(extra, /最多输出 500 行.*超过上限时停止，避免结果不完整.*运行参数.*sample/s);
  assert.doesNotMatch(extra, /require_complete/);
});

test('successful workflow shows the returned table and uses the approved exchange for both exports', () => {
  const html = render({ ...plan, confirmed: true, status: 'succeeded', run_id: 'run',
    outputs: [{ asset_id: 'out', kind: 'table', name: 'step1_dataset', rows: 2, truncated: true }] });
  assert.match(html, /已完成.*2 行.*用此结果.*上限.*华东.*空值.*设为定时任务/s);
  assert.doesNotMatch(html, /确认运行工作流/);
  for (const format of ['csv', 'xlsx']) {
    assert.ok(html.includes('/api/dataops/workspaces/w/chat/actions/e/export/step1_dataset?format=' + format + '"'));
  }
});

test('automation cards show server schedule, history and only the relevant confirmation', () => {
  const automation = { ...plan, action: 'automation',
    schedule: { trigger: 'upload', prefix: 'sales-', name: '销售报告', interval_minutes: null } };
  assert.match(render(automation), /sales-.*替换第一份输入.*确认启用自动化/s);
  const rule = { name: '销售报告', enabled: true, run_count: 3, next_run_at: null, last_error: '格式异常',
    history: [{ trigger: 'manual', created_at: '2026-12-22T05:22:00Z', status: 'failed', error: '缺失字段', run_id: 'r', asset_name: 'orders.csv' },
      { trigger: 'upload', created_at: '2026-12-22T04:22:00Z', status: 'skipped', error: null, run_id: null, asset_name: 'skip.csv' }] };
  for (const [action, label] of Object.entries({ run: '确认立即运行', pause: '确认暂停', resume: '确认恢复' })) {
    assert.ok(render({ ...automation, action, rule }).includes(label));
    assert.ok(!render({ ...automation, action, rule, confirmed: true }).includes(label));
  }
  const html = render({ ...automation, action: 'inspect', confirmed: true, rule });
  assert.match(html, /已启用.*共运行 3 次.*格式异常.*data-run-id="r".*手动.*orders.csv.*失败.*查看结果.*缺失字段.*文件上传.*skip.csv.*暂停这条自动化/s);
  assert.equal(html.match(/查看结果/g).length, 1);
  assert.doesNotMatch(html, /确认启用自动化|确认暂停/);
});

test('automation updates distinguish proposed schedules from the active schedule', () => {
  const update = { ...plan, action: 'update',
    rule: { name: '销售报告', enabled: true, next_run_at: '2026-12-22T05:22:00Z', run_count: 2, history: [] },
    schedule: { trigger: 'interval', name: '销售报告', interval_minutes: 15, prefix: '' } };
  const pending = render(update);
  assert.match(pending, /确认后改为每 15 分钟运行一次.*确认更新自动化/s);
  assert.doesNotMatch(pending, /下次运行/);
  const saved = render({ ...update, confirmed: true });
  assert.match(saved, /当前规则.*每 15 分钟运行一次.*下次运行/s);
  assert.doesNotMatch(saved, /确认更新自动化|确认后改为/);
});

test('history isolates the selected execution from the current action and binds exports to that execution', () => {
  const current = { ...plan, action: 'pause', title: '暂停 · 销售报告' };
  const selected = { runId: 'run/2' };
  const pending = render(current, selected);
  assert.match(pending, /返回当前.*正在读取历史运行/s);
  assert.doesNotMatch(pending, /确认暂停|订单|待确认/);
  const history = { ...current, action: 'inspect', confirmed: true, run_id: selected.runId, status: 'succeeded',
    rule: { name: '销售报告', enabled: true, history: [] },
    inputs: [{ key: 'source_a', asset_id: 'new', name: 'sales-2.csv' }, plan.inputs[1]],
    nodes: [{ ...plan.nodes[0], status: 'succeeded' }],
    outputs: [{ asset_id: 'out', kind: 'table', name: 'step1_dataset', rows: 2 }] };
  const html = render(current, selected, history);
  assert.match(html, /data-history-run="run\/2".*历史运行.*已完成.*返回当前.*<details[^>]*open.*实际输入.*sales-2.csv.*客户.csv.*已完成.*用此结果.*华东/s);
  assert.doesNotMatch(html, /确认暂停|订单|待确认|立即运行一次/);
  for (const format of ['csv', 'xlsx']) {
    assert.ok(html.includes('/api/dataops/workspaces/w/chat/actions/e/export/step1_dataset?format=' + format + '&amp;run_id=run%2F2"'));
  }
});
