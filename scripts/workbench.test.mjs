import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';

// Transpile the same production renderer Next imports, using the project's React installation.
const require = createRequire(import.meta.url);
const { QueryClient, QueryClientProvider } = require('@tanstack/react-query');
const temp = mkdtempSync(join(import.meta.dirname, '.workbench-'));
function load() {
  try {
    for (const file of ['api.ts', 'navigation.ts', 'chat-context.ts', 'shared.tsx', 'workbench/contract.ts', 'workbench/blocks.tsx']) {
      const source = new URL('../src/components/workspace/' + file, import.meta.url);
      const path = join(temp, file.replace(/\.tsx?$/, '.js'));
      const result = ts.transpileModule(readFileSync(source, 'utf8'), {
        fileName: file,
        compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
      });
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, result.outputText);
    }
    return {
      ...require(join(temp, 'workbench/blocks.js')),
      ...require(join(temp, 'workbench/contract.js')),
      ...require(join(temp, 'navigation.js')),
      ...require(join(temp, 'chat-context.js')),
    };
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

const {
  Blocks, Downloads, EvidenceSummary, acceptSnapshot, execution, pageOptions, researchSearch,
  destination, lastSource, latestBoards, operatorRequest, sourceOptions,
} = load();
const state = {
  id: 'task', asset_id: 'asset', revision: 3, trial: { id: 'sample-3', status: 'succeeded' },
  columns: ['area', 'value'], params: { field: 'value', group_by: 'area', blank_missing: true },
  report: { input_rows: 8, output_rows: 5, reasons: {}, steps: [], checks: [], quality_status: 'passed' },
  downloads: [], view: {},
};

function render(blocks, board = state, client = new QueryClient()) {
  return renderToStaticMarkup(createElement(QueryClientProvider, { client },
    createElement(Blocks, { board: { ...board, spec: { blocks } }, path: '/task', locked: false })));
}

test('the production renderer uses spec order, membership and parameter bindings', () => {
  const rules = { id: 'rule', type: 'rules', title: '参数', fields: ['field'] };
  const metrics = { id: 'metrics', type: 'metrics', title: '计数' };
  const quality = { id: 'checks', type: 'quality', title: '检查项' };
  const first = render([rules, metrics, quality]);
  assert.match(first, /data-block-id="rule".*data-block-id="metrics".*data-block-id="checks"/s);
  assert.match(first, /data-param="field".*value="value" selected=""/s);
  const modified = render([metrics, { ...rules, fields: ['group_by'] }]);
  assert.match(modified, /data-block-id="metrics".*data-block-id="rule"/s);
  assert.doesNotMatch(modified, /data-block-id="checks"|data-param="field"/);
  assert.match(modified, /data-param="group_by".*value="area" selected=""/s);
});

test('a table binds the selected fields and does not treat cells as markup', () => {
  const table = { id: 'details', type: 'table', title: '明细', ref: 'source', fields: ['value'] };
  const client = new QueryClient();
  client.setQueryData(pageOptions('/task', state, table, 0).queryKey,
    { columns: ['area', 'value'], rows: [['West', '<script>1</script>']], total: 1 });
  const first = render([table], state, client);
  assert.match(first, /&lt;script&gt;1&lt;\/script&gt;/);
  assert.doesNotMatch(first, /West|<script>/);
  const next = render([{ ...table, fields: ['area'] }], state, client);
  assert.match(next, /West/);
  assert.doesNotMatch(next, /&lt;script/);
});

test('late trial snapshots and data pages cannot replace the next revision or input', async () => {
  const client = new QueryClient();
  const key = ['workbench', 'task'];
  const old = Promise.withResolvers();
  const table = { id: 'details', type: 'table', ref: 'dataset' };
  const page = pageOptions('/task', state, table, 0);
  const late = client.fetchQuery({ ...page, queryFn: () => old.promise });
  const current = { ...state, revision: 4, trial: { id: 'sample-4', status: 'succeeded' }, params: { field: 'area' } };
  client.setQueryDefaults(key, { structuralSharing: acceptSnapshot });
  client.setQueryData(key, current);
  const active = pageOptions('/task', current, table, 0).queryKey;
  client.setQueryData(active, { rows: [['new']] });
  old.resolve({ rows: [['old']] });
  await late;
  client.setQueryData(key, state);
  assert.equal(client.getQueryData(key).params.field, 'area');
  assert.deepEqual(client.getQueryData(active).rows, [['new']]);
  assert.notDeepEqual(active, pageOptions('/task', { ...current, asset_id: 'another' }, table, 0).queryKey);
});

test('sign-in keeps only the workbench context for a selected dataset version', () => {
  const params = new URLSearchParams('view=datasets&workspace=w&dataset=d&version=v&workbench=id&message=private');
  assert.equal(researchSearch(params), '?view=datasets&workspace=w&dataset=d&version=v&workbench=id');
});

test('quality failure keeps diagnostics and suppresses blocked data and downloads', () => {
  const failed = {
    ...state,
    full: { id: 'run', status: 'failed' },
    report: {
      ...state.report, quality_status: 'failed',
      checks: [{ label: '最少输出行数', actual: '5', passed: false }], examples: ['不足 9 行'],
    },
    downloads: [{ role: 'dataset', url: '/api/dataops/workspaces/w/download', label: '结果' }],
  };
  const html = render([
    { id: 'audit', type: 'quality', title: '核验' },
    { id: 'rows', type: 'table', title: '明细', ref: 'dataset' },
    { id: 'files', type: 'downloads', title: '交付' },
  ], failed);
  assert.match(html, /最少输出行数.*不足 9 行/s);
  assert.doesNotMatch(html, /data-download=|正在读取结果/);
});

test('linked chart and paged table distinguish null, empty and non-empty filter values', () => {
  const chart = { id: 'rates', type: 'bar', title: '分组', dimension: 'area', measure: 'missing_rate', target: 'details', ref: 'dataset' };
  const table = { id: 'details', type: 'table', ref: 'source' };
  const client = new QueryClient();
  const board = { ...state, view: {
    filters: { details: { column: 'area', value: null } },
    sorts: { details: { column: 'value', desc: true } },
  } };
  client.setQueryData(pageOptions('/task', board, chart, 0).queryKey,
    { columns: ['area', 'missing_rate'], rows: [[null, 1 / 7], ['West', 0]], total: 2 });
  const html = render([chart], board, client);
  assert.match(html, /aria-label="空值" aria-pressed="true".*14.29%.*West.*0.00%/s);
  const url = () => new URL(pageOptions('/task', board, table, 50).queryKey.at(-1), 'http://localhost');
  assert.equal(url().searchParams.has('value'), false);
  assert.equal(url().searchParams.get('desc'), 'true');
  assert.equal(url().searchParams.get('offset'), '50');
  board.view.filters.details.value = '';
  assert.equal(url().searchParams.get('value'), '');
  board.view.filters.details.value = 'East & West';
  assert.equal(url().searchParams.get('value'), 'East & West');
});

test('source metrics describe original completeness, dataset metrics describe output', () => {
  const board = { ...state, report: {
    ...state.report, changed_cells: 2, original_nonempty: 7, reasons: { '无效': 3 },
    steps: [{ label: '分出无效项', rows: 5 }],
  } };
  const source = render([{ id: 'before', type: 'metrics', ref: 'source' }], board);
  assert.match(source, /输入.*8.*非空.*7.*缺失率.*12.50%.*标准化变更.*2/s);
  assert.doesNotMatch(source, /输出|无效/);
  const dataset = render([{ id: 'after', type: 'metrics', ref: 'dataset' }], board);
  assert.match(dataset, /输出.*5.*无效.*3.*分出无效项/s);
  assert.doesNotMatch(dataset, /缺失率|标准化变更/);
});

test('a grouped chart shows counts as context for a rate even without an aggregate table', () => {
  const chart = { id: 'rates', type: 'bar', title: '分组', dimension: 'area', measure: 'missing_rate', target: 'details', ref: 'dataset' };
  const client = new QueryClient();
  client.setQueryData(pageOptions('/task', state, chart, 0).queryKey,
    { columns: ['area', 'record_count', 'nonempty_count', 'missing_rate'], rows: [['West', 8, 7, 0.125]], total: 1 });
  assert.match(render([chart], state, client), /West.*记录数 8.*非空数 7.*12.50%/s);
});

test('summary exposes unbound rules and verification details once', () => {
  const rules = { id: 'controls', type: 'rules', fields: ['field'] };
  const board = { ...state, spec: { blocks: [rules] }, report: {
    ...state.report, checks: [{ label: '覆盖总量', actual: '8', passed: true }],
  } };
  const summary = () => renderToStaticMarkup(createElement(EvidenceSummary, { board }));
  assert.match(summary(), /分组字段 area.*纯空格计入缺失 是.*<details>.*覆盖总量/s);
  assert.doesNotMatch(summary(), /目标字段/);
  board.spec.blocks.push({ id: 'checks', type: 'quality' });
  assert.doesNotMatch(summary(), /质量核验通过|覆盖总量/);
  assert.match(summary(), /方案详情.*data-param="group_by".*data-param="blank_missing"/s);
  assert.doesNotMatch(summary(), /data-param="field"/);
});

test('plan details cover missing steps and controls without inserting or duplicating generated blocks', () => {
  const table = { id: 'rows', type: 'table', ref: 'removed' };
  const chart = { id: 'plot', type: 'bar', ref: 'reasons', dimension: 'reason', measure: 'record_count', target: 'rows' };
  const board = { ...state, params: { field: 'value', keep: 'earliest' }, spec: { blocks: [table, chart] },
    report: { ...state.report, steps: [{ label: '读取原表', rows: 8 }, { label: '去重', rows: 5 }] } };
  const summary = () => renderToStaticMarkup(createElement(EvidenceSummary, { board }));
  assert.match(summary(), /方案详情.*保留策略.*value="earliest" selected="".*读取原表.*8.*去重.*5/s);
  const html = summary() + render(board.spec.blocks, board);
  assert.deepEqual([...html.matchAll(/data-block-id="(.*?)"/g)].map(match => match[1]), ['rows', 'plot']);
  board.spec.blocks.push({ id: 'original', type: 'metrics', ref: 'source' });
  assert.match(summary(), /读取原表/);
  board.spec.blocks.push({ id: 'result', type: 'metrics', ref: 'dataset' });
  assert.doesNotMatch(summary(), /读取原表/);
});

test('a cancelled preview retries, a cancelled full run needs a new explicit approval', () => {
  const cancelled = { id: 'cancelled', status: 'cancelled', error: '已取消' };
  const preview = { ...state, trial: cancelled, report: null };
  assert.deepEqual(execution(preview), { action: 'retry', body: { revision: 3 } });
  const full = { ...state, full: cancelled, report: null };
  assert.deepEqual(execution(full), {
    action: 'approve', body: { revision: 3, trial_id: 'sample-3', confirm_execution: true, again: true },
  });
  assert.equal(execution({ ...full, busy: true }), undefined);
  assert.equal(execution({ ...full, report: { quality_status: 'failed' } }), undefined);
  assert.equal(execution({ ...full, trial: null }), undefined);
});

test('supplemental metrics link reasons only to an unambiguous removed table', () => {
  const removed = { id: 'rejected', type: 'table', ref: 'removed' };
  const board = {
    ...state, spec: { blocks: [removed] }, view: { filters: { rejected: { column: 'reason', value: '无效' } } },
    report: { ...state.report, reasons: { '无效': 3 }, steps: [{ label: '已保留', rows: 5 }] },
  };
  const summary = () => renderToStaticMarkup(createElement(EvidenceSummary, { board }));
  assert.match(summary(), /方案详情.*button[^>]+aria-pressed="true".*无效.*3 行.*已保留/s);
  assert.doesNotMatch(summary(), /data-block-id/);
  board.spec.blocks.push({ ...removed, id: 'other' });
  assert.doesNotMatch(summary(), /button/);
  assert.match(summary(), /已保留/);
});

test('table URLs bind the displayed revision and switch from trial to full even at the same revision', () => {
  const table = { id: 'rows', type: 'table', ref: 'removed' };
  const page = board => new URL(pageOptions('/task', board, table, 0).queryKey.at(-1), 'http://localhost');
  assert.equal(page(state).searchParams.get('revision'), '3');
  assert.equal(page(state).searchParams.get('run_id'), 'sample-3');
  assert.equal(page({ ...state, full: { id: 'full-3' } }).searchParams.get('run_id'), 'full-3');
});

test('plan details offer approved deliveries only when the generated view omits the download block', () => {
  const blocks = [
    { id: 'controls', type: 'rules' },
    { id: 'counts', type: 'metrics' },
    { id: 'checks', type: 'quality' },
  ];
  const board = {
    ...state, full: { id: 'full-3', status: 'succeeded' }, spec: { blocks },
    downloads: [{ label: '名单', role: 'dataset', url: '/api/dataops/workspaces/w/download?run_id=full-3' }],
  };
  const summary = current => renderToStaticMarkup(createElement(EvidenceSummary, { board: current }));
  assert.match(summary(board), /方案详情.*data-download="dataset"/s);
  assert.doesNotMatch(summary({ ...board, full: null }), /data-download/);
  assert.doesNotMatch(summary({ ...board, report: { quality_status: 'failed', checks: [] } }), /data-download/);
  blocks.push({ id: 'files', type: 'downloads' });
  assert.doesNotMatch(summary(board), /data-download/);
  assert.match(render(blocks, board), /data-download="dataset"/);
});

test('rule copy states whether day or timestamp determines a tie', () => {
  const params = { field: 'value', keep: 'latest', order_by: 'when' };
  const rules = [{ id: 'controls', type: 'rules' }];
  assert.match(render(rules, { ...state, params: { ...params, tie_break: 'sequence' } }), /同日.*sequence.*数值升序/s);
  assert.match(render(rules, { ...state, params }), /完整时间.*原表顺序/);
});

test('chat reuses the latest board for follow-ups and drops it on file change or removal', () => {
  const source = { asset_id: 'file', dataset: '销售', version: 'v1' };
  const first = { kind: 'workbench', title: '初稿', workbench_id: 'w1', ...source };
  const next = { ...first, title: '已调整' };
  const items = [first, next].map(panel => ({ options: {}, context: { panels: [panel] } }));
  const boards = latestBoards(items);
  assert.equal(boards.size, 1);
  assert.equal(boards.get('w1'), next);
  assert.deepEqual(sourceOptions(lastSource(items.at(-1))), {
    asset_id: 'file', dataset_version_id: 'v1', workbench_id: 'w1',
  });
  assert.deepEqual(sourceOptions(lastSource({ options: { workbench_id: 'w1' }, context: { source } })), {
    asset_id: 'file', dataset_version_id: 'v1', workbench_id: 'w1',
  });
  const cleared = { asset_id: null, dataset_version_id: null, workbench_id: null };
  assert.deepEqual(sourceOptions({ asset_id: 'new' }), { ...cleared, asset_id: 'new' });
  assert.deepEqual(sourceOptions({}), cleared);
  assert.deepEqual(sourceOptions(lastSource()), cleared);
});

test('chat deep links are limited to accessible views and retain resource IDs', () => {
  const workspace = { id: 'w', menus: ['assets', 'jobs', 'agent'], role: 'editor' };
  const board = { asset_id: 'a', dataset: 'sales & costs', version: 'v', workbench_id: 'b' };
  assert.equal(destination(workspace, board), undefined);
  assert.equal(destination(workspace, { view: 'tenant' }), undefined);
  assert.equal(destination(workspace, { view: 'model-settings' }), undefined);
  workspace.menus.push('datasets');
  assert.equal(destination(workspace, board).href,
    '/dashboard?workspace=w&view=datasets&asset=a&dataset=sales+%26+costs&version=v&workbench=b');
  assert.equal(destination(workspace, { operator: 'image.ocr' }).href,
    '/dashboard?workspace=w&view=operators&operator=image.ocr');
  assert.equal(destination(workspace, { job: 'id' }).href, '/dashboard?workspace=w&view=jobs&job=id');
});

test('confirmed operators submit exactly one input, preserving the dataset permission check', () => {
  const panel = { kind: 'operator', operator: 'table.profile', params: {}, asset_id: 'file' };
  assert.deepEqual(operatorRequest(panel), { capability: 'table.profile', params: {}, asset_id: 'file' });
  assert.deepEqual(operatorRequest({ ...panel, version: 'version' }),
    { capability: 'table.profile', params: {}, dataset_version_id: 'version' });
});

test('Excel downloads retain the same approved run and distinguish history', () => {
  const url = '/api/dataops/workspaces/w/agent/workbenches/b/download/dataset?run_id=r1';
  const items = [{ role: 'dataset', label: '名单', url }];
  const html = past => renderToStaticMarkup(createElement(Downloads, { items, past }));
  assert.match(html(false), /run_id=r1&amp;format=xlsx.*data-download-xlsx="dataset"/s);
  assert.match(html(true), /run_id=r1&amp;format=xlsx.*data-past-download-xlsx="dataset"/s);
  assert.doesNotMatch(html(true), /data-download-xlsx=/);
});
