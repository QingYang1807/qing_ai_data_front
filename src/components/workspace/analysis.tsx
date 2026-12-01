'use client';

import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useRef, useState } from 'react';
import { api, apiRoot, type AssetPreview, type Job, type Workspace, submitJob, uploadAsset } from './api';
import { useAssetChoices } from './asset-choices';
import { Preview } from './assets';
import { dashboardLink } from './navigation';
import { FieldSelect } from './select';
import { Badge, Busy, Empty, ErrorNotice, Panel } from './shared';

type Recipe = { seed: number; rows: number; unique_companies: number; missing_every: number };
type Action = { mode: 'synthesis'; recipe: Recipe } | { mode: 'count'; asset: string; columns: string[]; limit: number };
type AssetSchema = { columns: string[]; truncated: boolean };
type GroupSummary = { groups: number; input_rows: number; output_rows: number; truncated: boolean };

export function Analysis({ workspace }: { workspace: Workspace }) {
  const base = '/workspaces/' + workspace.id;
  const client = useQueryClient();
  const [asset, setAsset] = useState('');
  const [groups, setGroups] = useState(['']);
  const [jobId, setJobId] = useState('');
  const pending = useRef<{ signature: string; key: string; asset?: string } | null>(null);
  const assets = useAssetChoices(workspace.id, workspace.role !== 'viewer');
  const source = useQuery({
    queryKey: [workspace.id, 'analysis-columns', asset],
    queryFn: () => api<AssetSchema>(base + '/assets/' + encodeURIComponent(asset) + '/columns'),
    enabled: !!asset,
  });
  const columns = source.data?.columns ?? [];
  const submit = useMutation({
    mutationFn: async (action: Action) => {
      const signature = JSON.stringify(action);
      if (pending.current?.signature !== signature) {
        pending.current = { signature, key: crypto.randomUUID() };
      }
      const attempt = pending.current;
      if (action.mode === 'synthesis') {
        if (!attempt.asset) {
          const recipe = new File([JSON.stringify(action.recipe)], 'synthetic-company-recipe.json', { type: 'application/json' });
          attempt.asset = (await uploadAsset(base + '/assets', recipe)).id;
        }
        return submitJob(base + '/jobs', { capability: 'data.synthesize', asset_id: attempt.asset, params: {} }, attempt.key);
      }
      return submitJob(base + '/jobs', {
        capability: 'table.aggregate', asset_id: action.asset, params: { group_by: action.columns, limit: action.limit },
      }, attempt.key);
    },
    onMutate: () => setJobId(''),
    onSuccess: job => {
      pending.current = null;
      setJobId(job.id);
      void client.invalidateQueries({ queryKey: [workspace.id, 'jobs'] });
      void client.invalidateQueries({ queryKey: [workspace.id, 'assets'] });
    },
  });
  const job = useQuery({
    queryKey: [workspace.id, 'analysis-job', jobId],
    queryFn: () => api<Job>(base + '/jobs/' + jobId),
    enabled: !!jobId,
    refetchInterval: query => ['queued', 'running'].includes(query.state.data?.status ?? '') ? 1500 : false,
  });
  const output = job.data?.outputs.dataset;
  const result = useQuery({
    queryKey: [workspace.id, 'analysis-result', output],
    queryFn: () => api<AssetPreview>(base + '/assets/' + output + '/preview'),
    enabled: !!output,
  });

  const reportId = job.data?.capability === 'table.aggregate' ? job.data.outputs.summary : undefined;
  const summary = useQuery({
    queryKey: [workspace.id, 'analysis-summary', reportId],
    queryFn: () => api<GroupSummary>(base + '/assets/' + reportId + '/content'),
    enabled: !!reportId,
  });

  function generate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const recipe = {
      seed: Number(form.get('seed')),
      rows: Number(form.get('rows')),
      unique_companies: Number(form.get('companies')),
      missing_every: Number(form.get('missing')),
    };
    if (recipe.unique_companies > recipe.rows) {
      const input = event.currentTarget.elements.namedItem('companies') as HTMLInputElement;
      input.setCustomValidity('唯一企业数不能超过生成行数。');
      input.reportValidity();
      return;
    }
    submit.mutate({ mode: 'synthesis', recipe });
  }

  const tables = (assets.items ?? []).filter(item => item.kind === 'table');
  return <div className="ops-stack">
    {workspace.role === 'viewer' ? <Empty title="当前角色可查看已有结果">
      <Link className="ops-link" href={dashboardLink({ workspace: workspace.id, view: 'jobs' })}>打开处理任务</Link>
    </Empty> : <>
      <Panel title="表格分组统计">
        <form className="ops-form" onSubmit={event => {
          event.preventDefault();
          const limit = Number(new FormData(event.currentTarget).get('limit'));
          if (asset && groups.every(field => columns.includes(field))) {
            submit.mutate({ mode: 'count', asset, columns: groups, limit });
          }
        }}>
          <FieldSelect label="表格资产" options={tables.map(item => ({ id: item.id, label: item.name }))} value={asset || null}
            onChange={id => { setAsset(id); setGroups(['']); }} onOpenChange={assets.setOpen} searchable required loading={assets.loading} />
          <ErrorNotice error={assets.error ?? source.error} retry={source.error ? () => void source.refetch() : undefined} />
          {asset && source.isPending && <Busy label="正在读取表格字段" />}
          {source.data?.truncated && <p className="ops-muted">可从前 4096 个字段中选择。</p>}
          {asset && source.data && !columns.length && <Empty title="无法读取该表格的字段" />}
          {columns.length > 0 && groups.map((value, index) => <div key={index} className="ops-form">
            <FieldSelect label={'分组字段 ' + (index + 1)} options={columns
              .filter(name => name.toLowerCase() !== 'record_count' && (!groups.includes(name) || name === value))
              .map(name => ({ id: name, label: name }))} value={value || null}
              onChange={field => setGroups(groups.map((item, position) => position === index ? field : item))}
              searchable={columns.length > 7} required />
          </div>)}
          <label>最多返回分组<input name="limit" type="number" min={1} max={10000} defaultValue={100} required /></label>
          <div className="ops-actions">
            {groups.length < Math.min(4, columns.length) && <button type="button" className="ops-button"
              onClick={() => setGroups([...groups, ''])}>添加字段</button>}
            {groups.length > 1 && <button type="button" className="ops-button"
              onClick={() => setGroups(groups.slice(0, -1))}>移除最后一项</button>}
            <button className="ops-button ops-primary" type="submit"
              disabled={!asset || !groups.every(name => columns.includes(name)) || submit.isPending}>统计</button>
          </div>
        </form>
      </Panel>
      <Panel title="合成企业数据">
        <form className="ops-form" onSubmit={generate} onChange={event => {
          const companies = event.currentTarget.elements.namedItem('companies') as HTMLInputElement;
          companies.setCustomValidity('');
        }}>
          <div className="ops-actions">
            <label>随机种子<input name="seed" type="number" min={0} max={2147483647} defaultValue={42} required /></label>
            <label>总行数<input name="rows" type="number" min={1} max={1000000} defaultValue={10000} required /></label>
            <label>唯一企业数<input name="companies" type="number" min={1} max={1000000} defaultValue={8000} required /></label>
            <label>每隔几行缺失企业名称<input name="missing" type="number" min={0} max={1000000} defaultValue={19} required /></label>
          </div>
          <p className="ops-muted">填 0 保留所有企业名称。每条输出都标记为合成数据。</p>
          <div className="ops-actions">
            <button className="ops-button ops-primary" type="submit" disabled={submit.isPending}>生成 Parquet</button>
          </div>
        </form>
      </Panel>
    </>}
    {submit.isPending && <Busy label="正在提交处理任务" />}
    <ErrorNotice error={submit.error} />
    {jobId && <Panel title="本次结果" action={<Link className="ops-link"
      href={dashboardLink({ workspace: workspace.id, view: 'jobs', job: jobId })}>打开任务</Link>}>
      {job.isPending && <Busy />}
      <ErrorNotice error={job.error} retry={() => void job.refetch()} />
      {job.data && <Badge status={job.data.status} />}
      {job.data?.error && <p role="alert">{job.data.error.message}</p>}
      {output && result.isPending && <Busy label="正在加载产物" />}
      <ErrorNotice error={result.error} retry={() => void result.refetch()} />
      <ErrorNotice error={summary.error} retry={() => void summary.refetch()} />
      {summary.data && <p role="status">
        共 {summary.data.input_rows.toLocaleString('zh-CN')} 条记录，{summary.data.groups.toLocaleString('zh-CN')} 个分组。
        {summary.data.truncated && ' 当前文件仅保留记录数最多的 ' + summary.data.output_rows.toLocaleString('zh-CN') + ' 个分组。'}
      </p>}
      {result.data && <>
        {job.data?.capability === 'table.aggregate' && <CountChart data={result.data} />}
        <Preview data={result.data} />
      </>}
      {output && <div className="ops-actions">
        <Link className="ops-link" href={dashboardLink({ workspace: workspace.id, view: 'assets', asset: output })}>在资产库查看</Link>
        <a className="ops-button" href={apiRoot + base + '/assets/' + output + '/content'} download>下载 Parquet</a>
      </div>}
    </Panel>}
  </div>;
}

function CountChart({ data }: { data: AssetPreview }) {
  const columns = data.data.columns ?? [];
  const count = columns.indexOf('record_count');
  const rows = (data.data.rows ?? []).slice(0, 10);
  if (count < 0 || !rows.length) return null;
  const max = Math.max(1, ...rows.map(row => Number(row[count])));
  return <figure className="ops-form">
    <figcaption>记录数最多的 {rows.length} 个分组</figcaption>
    {rows.map((row, index) => {
      const label = row.filter((_, field) => field !== count).map(value => value === null ? '空' : String(value)).join(' / ');
      const value = Number(row[count]);
      return <div className="ops-count-bar" key={index}>
        <span title={label}>{label}</span>
        <meter value={value} min={0} max={max} aria-label={label} />
        <span>{value.toLocaleString('zh-CN')}</span>
      </div>;
    })}
  </figure>;
}
