'use client';

import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { api, apiRoot, type AssetPreview, type Job, type Page, post, type Workspace } from './api';
import { useAssetChoices } from './asset-choices';
import { Preview } from './assets';
import { JobTable } from './jobs';
import { dashboardLink } from './navigation';
import { FieldSelect } from './select';
import { Badge, Busy, Empty, ErrorNotice, Pager, Panel } from './shared';

type QueryRequest = { asset_id: string; right_asset_id?: string; sql: string; limit: number };

export function SqlWorkbench({ workspace }: { workspace: Workspace }) {
  const base = '/workspaces/' + workspace.id;
  const [first, setFirst] = useState('');
  const [second, setSecond] = useState('');
  const [jobId, setJobId] = useState('');
  const [offset, setOffset] = useState(0);
  const pending = useRef<{ signature: string; key: string } | null>(null);
  const cache = useQueryClient();
  const edit = workspace.role !== 'viewer';
  const choices = useAssetChoices(workspace.id, edit);
  const options = (choices.items ?? []).filter(asset => asset.kind === 'table').map(asset => ({ id: asset.id, label: asset.name }));
  const history = useQuery({
    queryKey: [workspace.id, 'queries', offset],
    queryFn: () => api<Page<Job>>(base + '/queries?offset=' + offset),
    refetchInterval: query => query.state.data?.items.some(item => ['queued', 'running'].includes(item.status)) ? 2000 : false,
  });
  const run = useMutation({
    mutationFn: (body: QueryRequest) => {
      const signature = JSON.stringify(body);
      if (pending.current?.signature !== signature) pending.current = { signature, key: crypto.randomUUID() };
      const request = post(body);
      const headers = new Headers(request.headers);
      headers.set('Idempotency-Key', pending.current.key);
      return api<Job>(base + '/queries', { ...request, headers });
    },
    onMutate: () => setJobId(''),
    onSuccess: job => {
      pending.current = null;
      setJobId(job.id);
      setOffset(0);
      void cache.invalidateQueries({ queryKey: [workspace.id, 'queries'] });
    },
  });
  const job = useQuery({
    queryKey: [workspace.id, 'sql-job', jobId],
    queryFn: () => api<Job>(base + '/jobs/' + jobId),
    enabled: !!jobId,
    refetchInterval: query => ['queued', 'running'].includes(query.state.data?.status ?? '') ? 1500 : false,
  });
  const cancel = useMutation({
    mutationFn: () => api<Job>(base + '/jobs/' + jobId + '/cancel', post()),
    onSuccess: () => { void job.refetch(); },
  });
  const output = job.data?.outputs.dataset;
  const result = useQuery({
    queryKey: [workspace.id, 'sql-preview', output],
    queryFn: () => api<AssetPreview>(base + '/assets/' + output + '/preview'),
    enabled: !!output,
  });
  const summaryId = job.data?.outputs.summary;
  const summary = useQuery({
    queryKey: [workspace.id, 'sql-summary', summaryId],
    queryFn: () => api<{ output_rows: number; limit: number; truncated: boolean }>(base + '/assets/' + summaryId + '/content'),
    enabled: !!summaryId,
  });
  return <div className="ops-stack">
    {edit && <Panel title="新建只读查询">
      <form className="ops-form" onSubmit={event => {
        event.preventDefault();
        if (!first) return;
        const data = new FormData(event.currentTarget);
        run.mutate({ asset_id: first, ...(second && { right_asset_id: second }), sql: String(data.get('query')), limit: Number(data.get('limit')) });
      }}>
        <FieldSelect label="主表 source_a" options={options} value={first || null} onChange={setFirst}
          onOpenChange={choices.setOpen} searchable required loading={choices.loading} />
        <FieldSelect label="关联表 source_b" options={[{ id: 'none', label: '不使用关联表' }, ...options]}
          value={second || 'none'} onChange={id => setSecond(id === 'none' ? '' : id)} onOpenChange={choices.setOpen} searchable loading={choices.loading} />
        {first && <QuerySchema workspace={workspace} asset={first} alias="source_a" />}
        {second && <QuerySchema workspace={workspace} asset={second} alias="source_b" />}
        <label htmlFor="workspace-sql-query">SQL</label>
        <textarea id="workspace-sql-query" name="query" className="ops-sql-editor" rows={7} spellCheck={false} maxLength={8000}
          defaultValue={'SELECT *\nFROM source_a\nLIMIT 100'} required />
        <label>最多返回行数<input name="limit" type="number" min={1} max={10000} defaultValue={1000} required /></label>
        <ErrorNotice error={choices.error ?? run.error} />
        <div className="ops-actions"><button type="submit" className="ops-button ops-primary" disabled={!first || run.isPending}>运行查询</button></div>
      </form>
    </Panel>}
    {jobId && <Panel title="查询结果" action={<Link className="ops-link" href={dashboardLink({ workspace: workspace.id, view: 'jobs', job: jobId })}>打开任务</Link>}>
      {job.isPending && <Busy />}
      {job.data && <Badge status={job.data.status} cancelling={job.data.cancel_requested} />}
      {job.data?.error && <p role="alert">{job.data.error.message}</p>}
      <ErrorNotice error={job.error ?? cancel.error ?? result.error ?? summary.error} />
      {edit && job.data && ['queued', 'running'].includes(job.data.status) &&
        <button type="button" className="ops-button" disabled={cancel.isPending || job.data.cancel_requested} onClick={() => cancel.mutate()}>取消查询</button>}
      {summary.data?.truncated && <p role="status">结果文件只保留前 {summary.data.limit.toLocaleString('zh-CN')} 行。</p>}
      {result.data && <><QueryChart data={result.data} /><Preview data={result.data} /></>}
      {output && <div className="ops-actions">
        <a className="ops-button" href={apiRoot + base + '/assets/' + output + '/content'} download>下载 Parquet</a>
        <Link className="ops-link" href={dashboardLink({ workspace: workspace.id, view: 'jobs', asset: output })}>用于加工或质检发布</Link>
      </div>}
    </Panel>}
    <Panel title="查询历史">
      {history.isPending && <Busy />}
      <ErrorNotice error={history.error} retry={() => void history.refetch()} />
      {history.data?.items.length === 0 && <Empty title="暂无查询" />}
      {history.data && history.data.items.length > 0 && <JobTable rows={history.data.items} workspace={workspace} />}
      {history.data && <Pager offset={offset} next={history.data.next_offset} setOffset={setOffset} />}
    </Panel>
  </div>;
}

function QuerySchema({ workspace, asset, alias }: { workspace: Workspace; asset: string; alias: string }) {
  const query = useQuery({
    queryKey: [workspace.id, 'query-schema', asset],
    queryFn: () => api<{ columns: string[]; truncated: boolean }>('/workspaces/' + workspace.id + '/assets/' + asset + '/columns'),
  });
  return <details>
    <summary>{alias} 字段</summary>
    {query.isPending && <Busy />}
    <ErrorNotice error={query.error} />
    {query.data && <p className="ops-muted">{query.data.columns.join('、')}{query.data.truncated && '…'}</p>}
  </details>;
}

function QueryChart({ data }: { data: AssetPreview }) {
  const rows = (data.data.rows ?? []).slice(0, 12);
  const columns = data.data.columns ?? [];
  const measure = columns.findIndex((_, index) => index > 0 && rows.length > 0 && rows.every(row => {
    const value = row[index];
    return (typeof value === 'number' || (typeof value === 'string' && /^\d+(?:\.\d+)?$/.test(value)))
      && Number.isFinite(Number(value)) && Number(value) >= 0;
  }));
  if (measure < 0) return null;
  const max = Math.max(1, ...rows.map(row => Number(row[measure])));
  return <figure className="ops-form">
    <figcaption>{columns[measure]} · 前 {rows.length} 行</figcaption>
    {rows.map((row, index) => {
      const label = row[0] === null ? '空值' : String(row[0]);
      return <div className="ops-count-bar" key={index}>
        <span title={label}>{label}</span>
        <meter value={Number(row[measure])} min={0} max={max} aria-label={label} />
        <span>{String(row[measure])}</span>
      </div>;
    })}
  </figure>;
}
