'use client';

import Link from 'next/link';
import { canOpenView, dashboardLink } from './navigation';
import { useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowUpRight, Play } from 'lucide-react';
import { FormEvent, useRef, useState } from 'react';
import { api, ApiError, Asset, AssetPreview, Dataset, formatDate, Job, JobRequest, kindNames, operations, outputNames, Page, post, State, statusNames, submitJob, Workspace } from './api';
import { Badge, Busy, Empty, ErrorNotice, Pager, Panel } from './shared';
import type { Operator } from './operators';
import { OcrHint, OcrResult } from './ocr';
import { FieldSelect } from './select';
import { useAssetChoices } from './asset-choices';
import { FieldRule, FieldRules, newFieldRule } from './fields';

export function Jobs({ workspace, initialAsset, jobId }: { workspace: Workspace; initialAsset: string | null; jobId: string | null }) {
  const [offset, setOffset] = useState(0);
  const [status, setStatus] = useState<State | ''>('');
  const base = '/workspaces/' + workspace.id;
  const query = useQuery({
    queryKey: [workspace.id, 'jobs', offset, status],
    queryFn: () => api<Page<Job>>(base + '/jobs?' + new URLSearchParams({ offset: String(offset), ...(status && { status }) })),
    refetchInterval: query => query.state.data?.items.some(job => job.status === 'queued' || job.status === 'running') ? 2000 : 10000,
  });

  return <div className="ops-stack">
    {canOpenView(workspace, 'video') && <Link className="ops-link" href={dashboardLink({workspace: workspace.id, view:'video', library:'jobs'})}>查看视频采集与分析任务 →</Link>}
    {jobId && <JobDetail key={jobId} workspace={workspace} jobId={jobId} />}
    {workspace.role !== 'viewer' && workspace.menus.includes('assets') && <JobForm key={initialAsset ?? 'new'} workspace={workspace} initialAsset={initialAsset} />}
    <Panel title="任务记录" action={<FieldSelect label="筛选任务状态" hideLabel className="ops-select-filter"
      value={status || 'all'} options={[{ id: 'all', label: '全部状态' },
        ...Object.entries(statusNames).map(([id, label]) => ({ id, label }))]}
      onChange={next => { setOffset(0); setStatus(next === 'all' ? '' : next as State); }} />}>
      {query.isPending && <Busy />}
      <ErrorNotice error={query.error} retry={() => void query.refetch()} />
      {query.data?.items.length === 0 && <Empty title="暂无符合条件的任务" />}
      {!!query.data?.items.length && <JobTable rows={query.data.items} workspace={workspace} />}
      {query.data && <Pager offset={offset} next={query.data.next_offset} setOffset={setOffset} />}
    </Panel>
  </div>;
}

export function JobTable({ rows, workspace }: { rows: Job[]; workspace: Workspace }) {
  return <div className="ops-table-wrap"><table className="ops-table ops-job-table"><thead>
    <tr><th scope="col">任务</th><th scope="col">状态</th><th scope="col">提交时间</th><th scope="col"><span className="sr-only">查看</span></th></tr>
  </thead><tbody>{rows.map(job => <tr key={job.id}>
    <td><strong className="ops-job-name" title={job.capability}>{operations[job.capability] ?? job.capability}</strong><span className="ops-row-note">{job.id.slice(0, 8)}</span></td>
    <td><Badge status={job.status} cancelling={job.cancel_requested} /></td><td><time dateTime={job.created_at}>{formatDate(job.created_at)}</time></td>
    <td><Link className="ops-link ops-job-action" aria-label="查看详情" href={jobUrl(workspace.id, job.id)}>
      <span><span className="ops-job-action-prefix">查看</span>详情</span><ArrowUpRight size={14} aria-hidden="true" />
    </Link></td>
  </tr>)}</tbody></table></div>;
}

function hasKey(value: object, key: string) {
  return Object.prototype.hasOwnProperty.call(value, key);
}

function JobForm({ workspace, initialAsset }: { workspace: Workspace; initialAsset: string | null }) {
  const router = useRouter();
  const client = useQueryClient();
  const base = '/workspaces/' + workspace.id;
  const [asset, setAsset] = useState(initialAsset ?? '');
  const [operation, setOperation] = useState('');
  const [rules, setRules] = useState<FieldRule[]>([]);
  const [localError, setLocalError] = useState<Error | null>(null);
  const pending = useRef<{ signature: string; body: JobRequest; key: string } | undefined>(undefined);
  const assets = useAssetChoices(workspace.id);
  const source = useQuery({
    queryKey: [workspace.id, 'asset', asset], enabled: !!asset,
    queryFn: () => api<Asset>(base + '/assets/' + encodeURIComponent(asset)),
  });
  const catalog = useQuery({
    queryKey: [workspace.id, 'job-operators', asset, workspace.role, workspace.menus],
    enabled: !!asset,
    queryFn: ({ signal }) => api<{ items: Operator[] }>(base + '/operators?asset_id=' + encodeURIComponent(asset), { signal }),
  });
  const options = catalog.data?.items ?? [];
  const selected = options.find(item => item.id === operation && item.can_execute);
  const selectedOperation = selected?.id ?? '';
  const fieldPreview = useQuery({
    queryKey: [workspace.id, 'preview', asset], enabled: selectedOperation === 'table.transform',
    queryFn: () => api<AssetPreview>(base + '/assets/' + encodeURIComponent(asset) + '/preview'),
  });
  const isCleaning = selectedOperation === 'table.clean' || selectedOperation === 'table.workflow';
  const hasRules = isCleaning || selectedOperation === 'table.transform';
  const jsonEditor = selected && !hasRules && selectedOperation !== 'text.classify' && selectedOperation !== 'image.ocr'
    && Object.keys(selected.params_schema.properties).length > 0;
  const haveSelectedAsset = assets.items?.some(item => item.id === asset);
  const submit = useMutation({
    mutationFn: async (values: Record<string, unknown>) => {
      const intent = { capability: selectedOperation, asset_id: asset, params: values };
      const signature = JSON.stringify([workspace.id, intent]);
      if (pending.current?.signature !== signature) {
        const name = values.dataset_name;
        const freezePointer = typeof name === 'string' && !hasKey(values, 'expected_version');
        const existing = freezePointer ? await api<Dataset>(base + '/datasets/' + encodeURIComponent(name)).catch(error => {
          if (error instanceof ApiError && error.status === 404) return null;
          throw error;
        }) : null;
        const body = freezePointer
          ? { ...intent, params: { ...values, expected_version: existing?.current_version_id ?? null } }
          : intent;
        pending.current = { signature, body, key: crypto.randomUUID() };
      }
      return submitJob(base + '/jobs', pending.current.body, pending.current.key);
    },
    onSuccess: job => {
      pending.current = undefined;
      void client.invalidateQueries({ queryKey: [workspace.id, 'jobs'] });
      void client.invalidateQueries({ queryKey: [workspace.id, 'overview'] });
      router.push(jobUrl(workspace.id, job.id));
    },
  });

  function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLocalError(null);
    const form = new FormData(event.currentTarget);
    if (!selected || submit.isPending) return;
    if (jsonEditor) {
      let parameters: unknown;
      try {
        parameters = JSON.parse(String(form.get('parameters')));
      } catch {
        setLocalError(new Error('参数 JSON 格式有误。'));
        return;
      }
      if (!parameters || typeof parameters !== 'object' || Array.isArray(parameters)) {
        setLocalError(new Error('请填写一个 JSON 对象。'));
        return;
      }
      const values = parameters as Record<string, unknown>;
      const schema = selected.params_schema;
      const missing = schema.required?.filter(key => !hasKey(values, key));
      if (missing?.length) {
        setLocalError(new Error('缺少必填参数：' + missing.join('、')));
        return;
      }
      const unknown = Object.keys(values).filter(key => !hasKey(schema.properties, key));
      if (schema.additionalProperties === false && unknown.length) {
        setLocalError(new Error('当前算子未提供这些参数：' + unknown.join('、')));
        return;
      }
      submit.mutate(values);
      return;
    }
    const list = (name: string) => String(form.get(name) ?? '').split(/[,，]/).map(item => item.trim()).filter(Boolean);
    const values: Record<string, unknown> = {};
    if (hasRules) {
      values.deduplicate = form.has('deduplicate');
      values.drop_null = list('dropNull');
      values.quality = { max_null_fraction: Number(form.get('threshold')) / 100 };
      const name = String(form.get('datasetName') ?? '').trim();
      if (name) values.dataset_name = name;
    }
    if (isCleaning) values.trim = list('trim');
    if (selectedOperation === 'table.transform') {
      if (!rules.length || rules.some(rule => !rule.column || (!rule.trim && !rule.casing && !rule.fillEnabled && !rule.mappings.length))) {
        setLocalError(new Error('请为每个字段选择至少一项转换规则。'));
        return;
      }
      values.field_rules = rules.map(rule => ({
        column: rule.column, ...(rule.trim && { trim: true }), ...(rule.casing && { case: rule.casing }),
        ...(rule.fillEnabled && { fill: rule.fill }),
        ...(rule.mappings.length && { replacements: rule.mappings.map(item => ({ from: item.from, to: item.to })) }),
      }));
    }
    if (selectedOperation === 'text.classify') {
      values.labels = list('labels');
      if ((values.labels as string[]).length < 2) { setLocalError(new Error('请填写至少两个标签。')); return; }
    }
    if (selectedOperation === 'image.ocr') values.language = form.get('language');
    submit.mutate(values);
  }

  return <Panel title="新建处理任务">
    <form className="ops-form" onSubmit={send}>
      <div className="ops-form-grid">
        <FieldSelect label="输入文件" required searchable value={asset || null} placeholder="选择资产"
          disabled={submit.isPending} loading={assets.loading} onOpenChange={assets.setOpen} onChange={next => { setAsset(next); setOperation(''); setLocalError(null); submit.reset(); }}
          options={[
            ...(asset && !haveSelectedAsset ? [{ id: asset, label: source.data?.name ?? '已选资产' }] : []),
            ...(assets.items ?? []).map(item => ({ id: item.id, label: item.name, detail: kindNames[item.kind] ?? item.kind })),
          ]} />
        <FieldSelect label="处理方式" required value={selectedOperation || null} placeholder="选择处理方式"
          disabled={!catalog.data || submit.isPending} options={options.map(item => ({
            id: item.id, label: item.title, disabled: !item.can_execute, detail: item.can_execute ? undefined : (item.availability_message ?? '仅可查看'),
          }))} onChange={next => {
            setOperation(next);
            setLocalError(null);
            submit.reset();
            if (next === 'table.transform' && !rules.length) setRules([newFieldRule()]);
          }} />
      </div>
      <ErrorNotice error={assets.error ?? source.error ?? catalog.error} />
      {assets.items?.length === 0 && !asset && <Link href={'/dashboard?view=assets&workspace=' + workspace.id} className="ops-link">前往资产库上传文件</Link>}
      {source.data && catalog.data && !options.length && <p className="ops-muted">此文件类型暂时没有可用的处理方式。</p>}
      {selectedOperation === 'table.workflow' && <p className="ops-muted">先生成原始表格画像，再执行清洗和质检。</p>}
      {hasRules && <fieldset className="ops-fieldset" key={selectedOperation}>
        <legend>处理规则</legend>
        <div className="ops-form-grid">
          {isCleaning && <label>去除首尾空格的字段<input name="trim" placeholder="例如 name, city" /></label>}
          <label>必填字段<input name="dropNull" placeholder="例如 id, name" /><small>缺失这些字段的记录将被剔除。</small></label>
          <label>每列最大缺失率（%）<input type="number" name="threshold" min="0" max="100" step="0.01" required defaultValue="100" /></label>
          {workspace.menus.includes('datasets') && <label>发布到数据集<input name="datasetName" pattern="[A-Za-z0-9][A-Za-z0-9._\-]{0,127}" placeholder="例如 customer-feedback" />
            <small>可填写已有名称发布新版本，或留空只生成处理产物。</small></label>
          }
        </div>
        {selectedOperation === 'table.transform' && <>
          {fieldPreview.isPending && <Busy label="正在读取表格字段" />}
          <ErrorNotice error={fieldPreview.error} retry={() => void fieldPreview.refetch()} />
          <FieldRules rules={rules} columns={fieldPreview.data?.data.columns ?? []} onChange={setRules} />
        </>}
        <label className="ops-checkbox"><input type="checkbox" name="deduplicate" defaultChecked />剔除完全重复的行</label>
      </fieldset>}
      {selected && jsonEditor && <fieldset className="ops-fieldset" key={selected.id + asset}>
        <legend>算子参数</legend>
        <label>参数 JSON<textarea className="ops-mono" name="parameters" rows={5} required disabled={submit.isPending} onChange={() => setLocalError(null)}
          defaultValue={JSON.stringify(Object.fromEntries(Object.entries(selected.example).filter(([key]) =>
            hasKey(selected.params_schema.properties, key))), null, 2)} /></label>
        <details><summary>参数 JSON Schema</summary><pre className="ops-text-preview">{JSON.stringify(selected.params_schema, null, 2)}</pre></details>
      </fieldset>}
      {selectedOperation === 'text.classify' && <label>分类标签<input name="labels" required maxLength={480} placeholder="例如 产品反馈, 售后问题, 其他" /></label>}
      {selectedOperation === 'image.ocr' && <FieldSelect label="核对语言" name="language" defaultValue="auto"
        options={[{ id: 'auto', label: '中英文' }, { id: 'zh', label: '简体中文' }, { id: 'en', label: '英文' }]} />}
      {selectedOperation === 'image.ocr' && <OcrHint asset={source.data} />}
      {selectedOperation.startsWith('text.') && <p className="ops-muted">文本将发送到此部署配置的模型服务。仅提交经授权的数据。</p>}
      <ErrorNotice error={localError ?? submit.error} />
      <button type="submit" className="ops-button ops-primary ops-fit" disabled={!selectedOperation || submit.isPending}>
        <Play size={16} aria-hidden="true" />{submit.isPending ? '正在提交' : '运行任务'}
      </button>
    </form>
  </Panel>;
}

function JobDetail({ workspace, jobId }: { workspace: Workspace; jobId: string }) {
  const base = '/workspaces/' + workspace.id;
  const target = base + '/jobs/' + encodeURIComponent(jobId);
  const client = useQueryClient();
  const query = useQuery({
    queryKey: [workspace.id, 'job', jobId], queryFn: () => api<Job>(target),
    refetchInterval: query => ['queued', 'running'].includes(query.state.data?.status ?? '') ? 1000 : false,
  });
  const cancel = useMutation({
    mutationFn: () => api<Job>(target + '/cancel', post()),
    onSuccess: job => {
      client.setQueryData([workspace.id, 'job', jobId], job);
      void client.invalidateQueries({ queryKey: [workspace.id, 'jobs'] });
    },
  });
  const job = query.data;
  const canAssets = workspace.menus.includes('assets');
  const qualityId = canAssets ? job?.outputs.quality : undefined;
  const quality = useQuery({
    queryKey: [workspace.id, 'quality', qualityId], enabled: !!qualityId,
    queryFn: () => api<{ quality_status: string; input_rows: number; output_rows: number; duplicate_rows: number; null_dropped_rows: number }>(base + '/assets/' + qualityId + '/content'),
  });
  const analysisId = canAssets ? job?.outputs.analysis : undefined;
  const analysis = useQuery({
    queryKey: [workspace.id, 'analysis', analysisId], enabled: !!analysisId,
    queryFn: () => api<{ model: string; label: string | null; claims: { text: string; quote: string; start: number }[] }>(base + '/assets/' + analysisId + '/content'),
  });
  const assetUrl = (id: string) => '/dashboard?view=assets&workspace=' + workspace.id + '&asset=' + id;

  return <Panel title={job ? (operations[job.capability] ?? job.capability) + ' · 任务详情' : '任务详情'}
    action={job && <Badge status={job.status} cancelling={job.cancel_requested} />}>
    {query.isPending && <Busy />}
    <ErrorNotice error={query.error} retry={() => void query.refetch()} />
    <ErrorNotice error={cancel.error ?? quality.error ?? analysis.error} />
    {job && <>
      <dl className="ops-detail-meta"><div><dt>任务编号</dt><dd>{job.id.slice(0, 8)}</dd></div>
        <div><dt>提交时间</dt><dd>{formatDate(job.created_at)}</dd></div><div><dt>执行次数</dt><dd>{job.attempt}</dd></div>
        {job.finished_at && <div><dt>结束时间</dt><dd>{formatDate(job.finished_at)}</dd></div>}</dl>
      {job.error && <ErrorNotice error={new Error(job.error.message)} />}
      {canAssets && job.outputs.layout && <OcrResult key={job.outputs.layout} workspace={workspace.id}
        layout={job.outputs.layout} source={job.inputs.image} />}
      {quality.data && <section className="ops-result">
        <h3>{quality.data.quality_status === 'passed' ? '质量检查通过' : '质量检查未通过，结果未发布'}</h3>
        <p>原始 {quality.data.input_rows} 行 · 输出 {quality.data.output_rows} 行 · 剔除缺失 {quality.data.null_dropped_rows} 行 · 去重 {quality.data.duplicate_rows} 行</p>
      </section>}
      {analysis.data && <section className="ops-result"><h3>{analysis.data.label ?? '摘要'}</h3>
        <p className="ops-muted">模型 {analysis.data.model}</p>
        {analysis.data.claims.map((claim, index) => <div key={index} className="ops-claim">
          <strong>{claim.text}</strong><blockquote>{claim.quote}</blockquote>
        </div>)}
      </section>}
      <div className="ops-actions">
        {canAssets && Object.entries(job.inputs).map(([role, id]) => <Link key={role} href={assetUrl(id)} className="ops-button">原始文件</Link>)}
        {canAssets && Object.entries(job.outputs).map(([role, id]) => <Link key={role} href={assetUrl(id)} className="ops-button">{outputNames[role] ?? role}</Link>)}
        {workspace.role !== 'viewer' && ['queued', 'running'].includes(job.status) && <button className="ops-button ops-danger"
          type="button" disabled={cancel.isPending || job.cancel_requested} onClick={() => cancel.mutate()}>取消任务</button>}
      </div>
    </>}
  </Panel>;
}

function jobUrl(workspace: string, job: string) {
  return '/dashboard?' + new URLSearchParams({ view: 'jobs', workspace, job }).toString();
}
