'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useRef, useState } from 'react';
import { api, ApiError, type AssetPreview, type Dataset, kindNames, outputNames, post, type State, type Workspace } from './api';
import { useAssetChoices } from './asset-choices';
import { dashboardLink } from './navigation';
import { FieldSelect } from './select';
import { Badge, Busy, Empty, ErrorNotice, Pager, Panel } from './shared';
import { type Operator } from './operators';
import { emptyWorkflow, guidedOperator, operatorRef, readWorkflowDraft, WorkflowBuilder, workflowDefinition, type WorkflowDraft } from './workflow-builder';

const runIdPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const example = JSON.stringify({
  name: 'company-cleaning',
  inputs: { source: { kind: 'table' } },
  nodes: [
    { id: 'profile', operator: 'table.profile@1.0.0', inputs: { table: '$inputs.source' } },
    { id: 'clean', operator: 'table.clean@1.0.0', inputs: { table: '$inputs.source' }, params: { deduplicate: true } },
  ],
  outputs: { profile: '$nodes.profile.profile', dataset: '$nodes.clean.dataset' },
}, null, 2);

type Plan = {
  inputs: Record<string, { kind: string }>;
  nodes: Record<string, { operator: string; version: string; depends_on: string[]; requires_quality: boolean; enabled?: boolean }>;
  order: string[];
  outputs: Record<string, { source: string; name: string; port: string | null; required: boolean }>;
};
type PipelineVersion = { id: string; name: string; version: number; plan: Plan };
type RunIssue = { code: string; message?: string; node?: string };
type Run = {
  id: string; pipeline_version_id: string; status: State; error: RunIssue | null; publication?: { name: string } | null;
  nodes: Record<string, { job_id: string | null; status: State | 'waiting' | 'skipped'; cache_hit?: boolean; attempt: number; outputs: Record<string, string>; error: RunIssue | null }>;
};


function eligibleOutputs(plan: Plan) {
  return Object.entries(plan.outputs).filter(([, binding]) =>
    binding.source === 'node' && binding.port === 'dataset' && plan.nodes[binding.name]?.requires_quality &&
    !Object.values(plan.nodes).some(node => node.enabled !== false && node.depends_on.includes(binding.name)) &&
    !Object.values(plan.outputs).some(other => other.source === 'node' && other.name === binding.name &&
      other.port !== 'dataset' && !other.required));
}

export function Workflows({ workspace, runId }: { workspace: Workspace; runId: string | null }) {
  const router = useRouter();
  const canRun = workspace.role !== 'viewer' && workspace.menus.includes('assets');
  const base = '/workspaces/' + workspace.id;
  const scope = { tenant: workspace.tenant_id, workspace: workspace.id, view: 'workflows' as const };
  const [lookupError, setLookupError] = useState<Error | null>(null);

  function openRun(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const id = String(new FormData(event.currentTarget).get('run')).trim();
    if (!runIdPattern.test(id)) {
      setLookupError(new Error('请输入完整的运行编号。'));
      return;
    }
    setLookupError(null);
    router.push(dashboardLink({ ...scope, run: id }));
  }

  return <div className="ops-stack">
    {runId && (runIdPattern.test(runId) ?
      <RunDetail key={runId} workspace={workspace} base={base} runId={runId} canRun={canRun} /> :
      <Empty title="运行编号无效" />)}
    {canRun && <WorkflowForm workspace={workspace} base={base} onRun={run => router.push(dashboardLink({ ...scope, run }))} />}
    <Panel title="查看运行">
      <form className="ops-form ops-workflow-lookup" onSubmit={openRun} key={runId ?? 'none'}>
        <label>运行编号<input name="run" defaultValue={runId ?? ''} maxLength={36} required /></label>
        <button type="submit" className="ops-button">查看运行</button>
      </form>
      <ErrorNotice error={lookupError} />
    </Panel>
  </div>;
}

function WorkflowForm({ workspace, base, onRun }: { workspace: Workspace; base: string; onRun: (id: string) => void }) {
  const assets = useAssetChoices(workspace.id);
  const client = useQueryClient();
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [offset, setOffset] = useState(0);
  const catalogKey = [workspace.id, 'pipeline-versions'];
  const catalog = useQuery({
    queryKey: [...catalogKey, offset], enabled: libraryOpen,
    queryFn: () => api<{ items: Pick<PipelineVersion, 'id' | 'name' | 'version'>[]; next_offset: number | null }>(
      base + '/pipelines?offset=' + offset),
  });
  const [definition, setDefinition] = useState('');
  const [mode, setMode] = useState<'form' | 'json' | 'saved'>('form');
  const [draft, setDraft] = useState<WorkflowDraft>(emptyWorkflow);
  const [draftAsset, setDraftAsset] = useState('');
  const [editorRevision, setEditorRevision] = useState(0);
  const [modeError, setModeError] = useState<Error | null>(null);
  const operators = useQuery({
    queryKey: ['operators', workspace.id, workspace.role, workspace.menus],
    queryFn: () => api<{ items: Operator[] }>(base + '/operators'),
  });
  const matching = useQuery({
    queryKey: ['workflow-source-operators', workspace.id, draftAsset, workspace.role, workspace.menus],
    enabled: mode === 'form' && !!draftAsset,
    queryFn: ({ signal }) => api<{ items: Operator[] }>(
      base + '/operators?asset_id=' + encodeURIComponent(draftAsset), { signal }),
  });
  const preview = useQuery({
    queryKey: [workspace.id, 'preview', draftAsset],
    enabled: mode === 'form' && !!draftAsset,
    queryFn: ({ signal }) => api<AssetPreview>(base + '/assets/' + encodeURIComponent(draftAsset) + '/preview', { signal }),
  });
  const supported = (operators.data?.items ?? []).filter(guidedOperator);
  const sourceOperators = matching.data?.items.filter(guidedOperator);
  const invalidSource = draft.steps.some(step =>
    !(step.input === '$inputs.source' ? sourceOperators ?? supported : supported)
      .some(operator => operatorRef(operator) === step.operator));
  const [version, setVersion] = useState<PipelineVersion>();
  const [bindings, setBindings] = useState<Record<string, string>>({});
  const [output, setOutput] = useState('');
  const pending = useRef<{ signature: string; key: string; body: {
    pipeline_version_id: string; inputs: Record<string, string>;
    publication?: { output: string; name: string; expected_version: string | null };
  } } | undefined>(undefined);
  const loadVersion = useMutation({
    mutationFn: (id: string) => api<PipelineVersion & { definition: unknown }>(base + '/pipelines/' + encodeURIComponent(id)),
    onSuccess: stored => {
      const guided = readWorkflowDraft(stored.definition, supported);
      setDefinition(JSON.stringify(stored.definition, null, 2));
      setMode(guided ? 'form' : 'saved');
      setEditorRevision(current => current + 1);
      setDraft(guided ?? emptyWorkflow);
      setDraftAsset('');
      setModeError(null);
      setVersion(stored);
      setBindings({});
      setOutput(eligibleOutputs(stored.plan)[0]?.[0] ?? '');
      setLibraryOpen(false);
      pending.current = undefined;
      submit.reset();
    },
  });
  const save = useMutation({
    mutationFn: async () => {
      if (mode === 'form') {
        if (!draft.steps.length) throw new Error('请添加至少一个处理步骤。');
        if (invalidSource) throw new Error('请为当前文件选择兼容的处理步骤。');
        return api<PipelineVersion>(base + '/pipelines', post(workflowDefinition(draft, supported)));
      }
      let source: unknown;
      try { source = JSON.parse(definition); } catch {
        throw new Error('工作流定义需要有效的 JSON。');
      }
      return api<PipelineVersion>(base + '/pipelines', post(source));
    },
    onSuccess: saved => {
      void client.invalidateQueries({ queryKey: catalogKey });
      setVersion(saved);
      setBindings(draftAsset && saved.plan.inputs.source?.kind === 'table' ? { source: draftAsset } : {});
      pending.current = undefined;
      setOutput(eligibleOutputs(saved.plan)[0]?.[0] ?? '');
    },
  });
  const submit = useMutation({
    mutationFn: async (datasetName: string) => {
      if (!version) throw new Error('请先保存工作流版本。');
      const intent = { pipeline_version_id: version.id, inputs: bindings, ...(datasetName && { datasetName, output }) };
      const signature = JSON.stringify(intent);
      if (pending.current?.signature !== signature) {
        const existing = datasetName ? await api<Dataset>(base + '/datasets/' + encodeURIComponent(datasetName)).catch(error => {
          if (error instanceof ApiError && error.status === 404) return null;
          throw error;
        }) : null;
        pending.current = {
          signature,
          key: crypto.randomUUID(),
          body: {
            pipeline_version_id: version.id,
            inputs: bindings,
            ...(datasetName && { publication: { output, name: datasetName, expected_version: existing?.current_version_id ?? null } }),
          },
        };
      }
      const init = post(pending.current.body);
      const headers = new Headers(init.headers);
      headers.set('Idempotency-Key', pending.current.key);
      return api<Run>(base + '/runs', { ...init, headers });
    },
  });

  const publishOutputs = version ? eligibleOutputs(version.plan) : [];
  const busy = save.isPending || submit.isPending || loadVersion.isPending;

  function clearSaved() {
    setVersion(undefined);
    pending.current = undefined;
    save.reset();
    submit.reset();
  }

  function changeMode(next: 'form' | 'json') {
    if (next === mode) return;
    setModeError(null);
    if (next === 'json') {
      if (mode === 'form') setDefinition(draft.steps.length ? JSON.stringify(workflowDefinition(draft, supported), null, 2) : '');
      setMode('json');
      return;
    }
    if (!definition.trim()) {
      setMode('form');
      return;
    }
    let source: unknown;
    try { source = JSON.parse(definition); } catch {
      setModeError(new Error('请修正 JSON，或新建表单工作流。'));
      return;
    }
    const guided = readWorkflowDraft(source, supported);
    if (!guided) {
      setModeError(new Error('此定义包含表单暂不支持的步骤、关联或配置。可继续在 JSON 中编辑和运行。'));
      return;
    }
    setDraft(guided);
    setMode('form');
  }

  return <Panel title="工作流编排" action={mode !== 'form' ?
    <button type="button" className="ops-button" disabled={busy}
      onClick={() => { setDraft(emptyWorkflow); setDraftAsset(''); setDefinition(''); setMode('form'); setModeError(null); clearSaved(); }}>
      新建表单工作流
    </button> : undefined}>
    <details open={libraryOpen} onToggle={event => setLibraryOpen(event.currentTarget.open)}>
      <summary className="ops-link">已保存的工作流版本</summary>
      {libraryOpen && <div className="ops-form">
        {catalog.isPending && <Busy label="正在读取工作流版本" />}
        <ErrorNotice error={catalog.error} retry={() => void catalog.refetch()} />
        {!catalog.isPending && !catalog.error && !catalog.data?.items.length && <Empty title="尚无工作流版本" />}
        {!!catalog.data?.items.length && <FieldSelect label="打开版本" searchable disabled={busy} value={null}
          placeholder="按名称或版本查找" options={catalog.data.items.map(item => ({
            id: item.id, label: item.name + ' · v' + item.version,
          }))} onChange={id => loadVersion.mutate(id)} />}
        {catalog.data && <Pager offset={offset} next={catalog.data.next_offset} setOffset={setOffset} />}
      </div>}
    </details>
    <ErrorNotice error={loadVersion.error} />
    <div className="ops-workflow-modes" role="group" aria-label="工作流编辑方式">
      {mode === 'saved' ? <span className="ops-badge">已保存版本</span> :
        <button type="button" className="ops-button" aria-pressed={mode === 'form'} disabled={busy}
          onClick={() => changeMode('form')}>表单编排</button>}
      <button type="button" className="ops-button" aria-pressed={mode === 'json'} disabled={busy}
        onClick={() => changeMode('json')}>高级 JSON</button>
    </div>
    <ErrorNotice error={modeError} />
    {mode !== 'saved' && <form className="ops-form" onSubmit={event => { event.preventDefault(); save.mutate(); }}>
      {mode === 'form' && <>
        <FieldSelect label="输入表格" searchable disabled={busy} value={draftAsset || null}
          placeholder="选择已有表格，可在运行时更换" loading={assets.loading} onOpenChange={assets.setOpen}
          options={(assets.items ?? []).filter(asset => asset.kind === 'table').map(asset => ({ id: asset.id, label: asset.name }))}
          onChange={id => {
            setDraftAsset(id);
            if (version) setBindings(current => ({ ...current, source: id }));
            pending.current = undefined;
            submit.reset();
          }} />
        {operators.isPending && <Busy label="正在读取工作区算子" />}
        <ErrorNotice error={operators.error ?? matching.error ?? assets.error}
          retry={operators.error ? () => void operators.refetch() : matching.error ? () => void matching.refetch() : undefined} />
        {operators.data && <WorkflowBuilder key={editorRevision} draft={draft} operators={supported} sourceOperators={sourceOperators}
          columns={preview.data?.data.columns ?? []} disabled={busy}
          onChange={next => { setDraft(next); clearSaved(); }} />}
      </>}
      {mode === 'json' && <>
        <button className="ops-button ops-fit" type="button" disabled={busy}
          onClick={() => { setDefinition(example); setModeError(null); clearSaved(); }}>载入 JSON 示例</button>
        <label>定义 JSON<textarea className="ops-mono" rows={8} value={definition} required disabled={busy}
          onChange={event => { setDefinition(event.target.value); setModeError(null); clearSaved(); }} /></label>
      </>}
      <ErrorNotice error={save.error} />
      <button className="ops-button ops-fit" type="submit"
        disabled={busy || (mode === 'form' && (!draft.steps.length || !!invalidSource || (!!draftAsset && !sourceOperators)))}>
        {save.isPending ? '正在保存' : '校验并保存版本'}
      </button>
    </form>}
    {version && <form className="ops-form ops-workflow-run" key={version.id} onSubmit={event => {
      event.preventDefault();
      submit.mutate(String(new FormData(event.currentTarget).get('dataset') ?? '').trim(), {
        onSuccess: run => {
          pending.current = undefined;
          onRun(run.id);
        },
      });
    }}>
      <h3 className="ops-subtitle">{version.name} · 版本 {version.version}</h3>
      <ol className="ops-workflow-plan">{version.plan.order.map(id => {
        const node = version.plan.nodes[id];
        const title = operators.data?.items.find(item => item.id === node.operator)?.title ?? node.operator;
        return <li key={id}><strong>{title}</strong> {mode === 'json' && <code>{id} · {node.operator}@{node.version}</code>}
          {node.enabled === false && <small>条件未满足，将跳过</small>}
          {node.depends_on.length > 0 && <small>使用 {node.depends_on.map(parent => '步骤 ' + (version.plan.order.indexOf(parent) + 1)).join('、')}的产物</small>}</li>;
      })}</ol>
      {Object.entries(version.plan.inputs).map(([key, input]) =>
        <FieldSelect key={key} label={mode === 'form' ? '运行使用的表格' : key + ' · ' + (kindNames[input.kind] ?? input.kind)} searchable required
          disabled={busy} value={bindings[key] ?? null} placeholder="选择输入资产" loading={assets.loading} onOpenChange={assets.setOpen}
          options={(assets.items ?? []).filter(asset => asset.kind === input.kind).map(asset => ({ id: asset.id, label: asset.name }))}
          onChange={value => setBindings(current => ({ ...current, [key]: value }))} />)}
      {workspace.menus.includes('datasets') && publishOutputs.length > 0 && <div className="ops-form-grid">
        {publishOutputs.length > 1 && <FieldSelect label="发布产物" value={output} disabled={busy}
          options={publishOutputs.map(([id]) => ({ id, label: id }))} onChange={setOutput} />}
        <label>通过质检后发布<input name="dataset" disabled={busy} pattern="[A-Za-z0-9][A-Za-z0-9._\-]{0,127}" />
          <small>填写数据集名称以批准发布，留空只生成处理产物。</small></label>
      </div>}
      <ErrorNotice error={assets.error ?? submit.error} />
      <button className="ops-button ops-primary ops-fit" type="submit"
        disabled={busy || Object.keys(version.plan.inputs).some(input => !bindings[input])}>
        {submit.isPending ? '正在提交' : '运行工作流'}
      </button>
    </form>}
  </Panel>;
}

function RunDetail({ workspace, base, runId, canRun }: { workspace: Workspace; base: string; runId: string; canRun: boolean }) {
  const client = useQueryClient();
  const target = base + '/runs/' + encodeURIComponent(runId);
  const queryKey = [workspace.id, 'workflow-run', runId];
  const query = useQuery({
    queryKey, queryFn: () => api<Run>(target),
    refetchInterval: query => query.state.data && (
      query.state.data.status === 'queued' || query.state.data.status === 'running' ||
      Object.values(query.state.data.nodes).some(node => node.status === 'running')
    ) ? 1500 : false,
  });
  const action = useMutation({
    mutationFn: (path: string) => api<Run>(target + path, post()),
    onSuccess: run => {
      client.setQueryData(queryKey, run);
      void client.invalidateQueries({ queryKey });
    },
  });
  const run = query.data;
  return <Panel title="运行详情" action={run && <Badge status={run.status} />}>
    {query.isPending && <Busy label="正在读取运行详情" />}
    <ErrorNotice error={query.error} retry={() => void query.refetch()} />
    {run && <>
      <dl className="ops-detail-meta">
        <div><dt>运行编号</dt><dd className="ops-mono">{run.id}</dd></div>
        <div><dt>工作流版本</dt><dd className="ops-mono">{run.pipeline_version_id}</dd></div>
      </dl>
      {run.error && <div role="alert" className="ops-error">{run.error.message ??
        (run.error.code === 'pipeline_quality_failed' ? '质量检查未通过' : '节点运行失败')}{run.error.node && ' · ' + run.error.node}</div>}
      <div className="ops-table-wrap"><table className="ops-table ops-workflow-nodes">
        <thead><tr><th>节点</th><th>状态</th><th>尝试</th><th>详情</th></tr></thead>
        <tbody>{Object.entries(run.nodes).map(([name, node]) => <tr key={name}>
          <td><strong>{name}</strong>{node.error && <span className="ops-row-note">{node.error.message ?? node.error.code}</span>}</td>
          <td>{node.status === 'waiting' || node.status === 'skipped' || node.cache_hit
            ? <span className="ops-badge">{node.cache_hit ? '已复用产物' : node.status === 'skipped' ? '已跳过' : '待调度'}</span>
            : <Badge status={node.status} />}</td>
          <td>{node.attempt}</td>
          <td><div className="ops-actions">
            {node.job_id && <Link className="ops-link" href={dashboardLink({ tenant: workspace.tenant_id, workspace: workspace.id, view: 'jobs', job: node.job_id })}>作业详情</Link>}
            {workspace.menus.includes('assets') && Object.entries(node.outputs).map(([role, asset]) =>
              <Link className="ops-link" key={role} href={dashboardLink({ tenant: workspace.tenant_id, workspace: workspace.id, view: 'assets', asset })}>{outputNames[role] ?? role}</Link>)}
            {canRun && (!run.publication || workspace.menus.includes('datasets')) && run.status === 'failed' && node.status === 'failed' &&
              <button type="button" className="ops-button" disabled={action.isPending}
                onClick={() => action.mutate('/nodes/' + encodeURIComponent(name) + '/retry')}>重试</button>}
          </div></td>
        </tr>)}</tbody>
      </table></div>
      <ErrorNotice error={action.error} />
      {workspace.role !== 'viewer' && (run.status === 'queued' || run.status === 'running') &&
        <button type="button" className="ops-button ops-danger ops-workflow-cancel" disabled={action.isPending}
          onClick={() => action.mutate('/cancel')}>取消运行</button>}
    </>}
  </Panel>;
}
