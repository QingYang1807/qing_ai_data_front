'use client';

import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { AnalysisDashboards } from './analysis-dashboards';
import { api, apiRoot, type AssetPreview, type Job, type Page, post, type Workspace } from './api';
import { useAssetChoices } from './asset-choices';
import { Preview } from './assets';
import { JobTable } from './jobs';
import { dashboardLink } from './navigation';
import { FieldSelect } from './select';
import { Badge, Busy, Empty, ErrorNotice, Pager, Panel } from './shared';

type QueryRequest = { asset_id: string; right_asset_id?: string; sql: string; limit: number };

type Bookmark = { id: string; kind: 'query' | 'chart'; title: string; job_id: string };
type ResultPage = AssetPreview & { next_offset: number | null };

export function SqlWorkbench({ workspace, initialAsset }: { workspace: Workspace; initialAsset?: string | null }) {
  const base = '/workspaces/' + workspace.id;
  const [first, setFirst] = useState(initialAsset ?? '');
  const [second, setSecond] = useState('');
  const [jobId, setJobId] = useState('');
  const [offset, setOffset] = useState(0);
  const [resultOffset, setResultOffset] = useState(0);
  const [savedOffset, setSavedOffset] = useState(0);
  const [openCharts, setOpenCharts] = useState<string[]>([]);
  const bookmarkIntent = useRef<{ signature: string; id: string } | null>(null);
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
  const saved = useQuery({
    queryKey: [workspace.id, 'saved-analysis', savedOffset],
    queryFn: () => api<Page<Bookmark>>(base + '/queries/saved?offset=' + savedOffset),
  });
  const bookmark = useMutation({
    mutationFn: (body: { job_id: string; title: string; kind: Bookmark['kind'] }) => {
      const signature = JSON.stringify(body);
      if (bookmarkIntent.current?.signature !== signature) bookmarkIntent.current = { signature, id: crypto.randomUUID() };
      return api<Bookmark>(base + '/queries/saved', post({ ...body, id: bookmarkIntent.current.id }));
    },
    onSuccess: () => {
      bookmarkIntent.current = null;
      setSavedOffset(0);
      void cache.invalidateQueries({ queryKey: [workspace.id, 'saved-analysis'] });
    },
  });
  const run = useMutation({
    mutationFn: (body: QueryRequest | { saved_id: string }) => {
      const signature = JSON.stringify(body);
      if (pending.current?.signature !== signature) pending.current = { signature, key: crypto.randomUUID() };
      const request = post(body);
      const headers = new Headers(request.headers);
      headers.set('Idempotency-Key', pending.current.key);
      const url = 'saved_id' in body ? base + '/queries/saved/' + body.saved_id + '/run' : base + '/queries';
      return api<Job>(url, { ...request, headers });
    },
    onMutate: () => { setJobId(''); setResultOffset(0); },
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
    queryKey: [workspace.id, 'sql-page', jobId, resultOffset],
    queryFn: () => api<ResultPage>(base + '/queries/' + jobId + '/rows?offset=' + resultOffset),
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
      {result.data && <>
        <QueryChart data={result.data} />
        <Preview data={result.data} offset={resultOffset} />
        <Pager offset={resultOffset} next={result.data.next_offset} setOffset={setResultOffset} />
      </>}
      {output && <div className="ops-actions">
        <Link className="ops-button" href={dashboardLink({ workspace: workspace.id, view: 'assets', asset: output })}>预览结果</Link>
        <a className="ops-button" href={apiRoot + base + '/assets/' + output + '/content'} download>下载 Parquet</a>
        <Link className="ops-link" href={dashboardLink({ workspace: workspace.id, view: 'jobs', asset: output })}>用于加工或质检发布</Link>
      </div>}
      {edit && output && <form className="ops-form" onSubmit={event => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        if (!bookmark.isPending) bookmark.mutate({
          job_id: jobId, title: String(data.get('title')), kind: data.get('kind') as Bookmark['kind'],
        });
      }}>
        <label>保存名称<input name="title" maxLength={120} required /></label>
        <FieldSelect label="保存为" name="kind" required defaultValue="query" options={[
          { id: 'query', label: '可复用查询' }, { id: 'chart', label: '冻结结果图表' },
        ]} />
        <ErrorNotice error={bookmark.error} />
        {bookmark.isSuccess && <p role="status">已保存到工作区。</p>}
        <div className="ops-actions"><button type="submit" className="ops-button" disabled={bookmark.isPending}>保存分析</button></div>
      </form>}
    </Panel>}
    <Panel title="工作区收藏与图表">
      {saved.isPending && <Busy />}
      <ErrorNotice error={saved.error} retry={saved.error ? () => void saved.refetch() : undefined} />
      {saved.data?.items.length === 0 && <Empty title="还没有保存的分析" />}
      <ul className="ops-stack">{saved.data?.items.map(item => <li key={item.id}>
        <div className="ops-actions">
          <strong>{item.title}</strong>
          {item.kind === 'chart'
            ? <button type="button" className="ops-button" aria-expanded={openCharts.includes(item.id)}
                disabled={!openCharts.includes(item.id) && openCharts.length >= 4}
                onClick={() => setOpenCharts(ids => ids.includes(item.id) ? ids.filter(id => id !== item.id) : [...ids, item.id])}>
                {openCharts.includes(item.id) ? '收起图表' : '查看图表'}</button>
            : edit && <button type="button" className="ops-button" disabled={run.isPending}
                onClick={() => run.mutate({ saved_id: item.id })}>重新执行</button>}
        </div>
        {openCharts.includes(item.id) && <SavedChart base={base} item={item} />}
      </li>)}</ul>
      {openCharts.length >= 4 && <p className="ops-muted">一次可以展开四张图表。收起一张后可继续查看。</p>}
      {saved.data && <Pager offset={savedOffset} next={saved.data.next_offset} setOffset={next => { setOpenCharts([]); setSavedOffset(next); }} />}
    </Panel>
    <AnalysisDashboards workspace={workspace} renderChart={chart => <SavedChart base={base} item={chart} />} />
    <Panel title="查询历史">
      {history.isPending && <Busy />}
      <ErrorNotice error={history.error} retry={() => void history.refetch()} />
      {history.data?.items.length === 0 && <Empty title="暂无查询" />}
      {history.data && history.data.items.length > 0 && <JobTable rows={history.data.items} workspace={workspace} />}
      {history.data && <Pager offset={offset} next={history.data.next_offset} setOffset={setOffset} />}
    </Panel>
  </div>;
}

function SavedChart({ base, item }: { base: string; item: Bookmark }) {
  const query = useQuery({
    queryKey: [base, 'saved-chart', item.job_id],
    queryFn: () => api<ResultPage>(base + '/queries/' + item.job_id + '/rows?limit=12'),
  });
  return <>{query.isPending && <Busy />}
    <ErrorNotice error={query.error} />
    {query.data && <><QueryChart data={query.data} /><Preview data={query.data} offset={0} /></>}
  </>;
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
