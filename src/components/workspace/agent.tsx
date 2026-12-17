'use client';

import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDownToLine, ArrowRight, ArrowUp, FileText, Paperclip, Play, RotateCcw, Sparkles } from 'lucide-react';
import { type FormEvent, useRef, useState } from 'react';
import { api, apiRoot, type Asset, type Job, type JobRequest, kindNames, operations, outputNames, post, submitJob, uploadAsset, type Workspace } from './api';
import { consoleViews, dashboardLink } from './navigation';
import { AgentProduction } from './agent-production';
import { FieldSelect } from './select';
import { useAssetChoices } from './asset-choices';
import { Badge, Busy, ErrorNotice } from './shared';

type Message = { role: 'user' | 'assistant'; content: string };
type AgentStatus = { available: boolean; model: string | null };
type Plan = JobRequest & { asset_name: string };
type Answer = { message: string; model: string; plan: Plan | null };
type Exchange = { id: string; prompt: string; answer: Answer };

const starters = [
  '检查这个表格的重复记录和缺失值',
  '从这个文件提取可用的文本',
  '这份数据适合怎样清洗和发布？',
];

export function Agent({ workspace, initialAsset, active }: { workspace: Workspace; initialAsset: string | null; active: boolean }) {
  const client = useQueryClient();
  const editor = useRef<HTMLTextAreaElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const [selection, setSelection] = useState({ source: initialAsset, id: initialAsset ?? '' });
  const [exchanges, setExchanges] = useState<Exchange[]>([]);
  const [sourceSelection, setSourceSelection] = useState<{ id: string; asset: string }>();
  const [prompt, setPrompt] = useState('');
  const canAssets = workspace.menus.includes('assets');
  const canSubmit = canAssets && workspace.menus.includes('jobs') && workspace.role !== 'viewer';
  const canPublish = workspace.menus.includes('datasets');
  const consoleView = consoleViews.find(item => workspace.menus.includes(item));
  const assetId = canAssets ? (selection.source === initialAsset ? selection.id : initialAsset ?? '') : '';
  const base = '/workspaces/' + workspace.id;
  const assets = useAssetChoices(workspace.id, active && canAssets);
  const listed = assets.items?.find(item => item.id === assetId);
  const asset = useQuery({
    queryKey: [workspace.id, 'asset', assetId], enabled: active && !!assetId && !listed,
    queryFn: () => api<Asset>(base + '/assets/' + encodeURIComponent(assetId)),
  });
  const sources = useQuery({
    queryKey: [workspace.id, 'agent-sources'],
    queryFn: () => api<{ items: { source_id: string; name: string; asset_id: string }[] }>(base + '/agent/sources'),
    enabled: active && canSubmit,
  });
  const selectedAsset = canAssets ? listed ?? asset.data : undefined;
  const status = useQuery({ queryKey: ['agent-status'], queryFn: () => api<AgentStatus>('/agent'), enabled: active });
  const ask = useMutation({
    mutationFn: (request: { messages: Message[]; asset_id: string | null }) => api<Answer>(base + '/agent', post(request)),
    onSuccess: (answer, request) => {
      const input = request.messages.at(-1);
      if (input) setExchanges(items => [...items, { id: crypto.randomUUID(), prompt: input.content, answer }]);
      setPrompt('');
      editor.current?.focus();
    },
  });
  const upload = useMutation({
    mutationFn: (file: File) => uploadAsset(base + '/assets', file),
    onSuccess: item => {
      setSelection({ source: initialAsset, id: item.id });
      client.setQueryData([workspace.id, 'asset', item.id], item);
      void client.invalidateQueries({ queryKey: [workspace.id, 'assets'] });
      void client.invalidateQueries({ queryKey: [workspace.id, 'overview'] });
    },
  });
  const available = status.data?.available === true;
  const waiting = ask.isPending || upload.isPending;

  function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!prompt.trim() || !available || waiting || (assetId && !selectedAsset)) return;
    const messages = exchanges.slice(-10).flatMap<Message>(item => [
      { role: 'user', content: item.prompt },
      { role: 'assistant', content: (item.answer.plan
        ? `已给出的处理计划：${JSON.stringify(item.answer.plan)}\n${item.answer.message}`
        : item.answer.message).slice(0, 4000) },
    ]);
    ask.mutate({ messages: [...messages, { role: 'user', content: prompt.trim() }], asset_id: assetId || null });
  }

  return <div className={canAssets ? 'agent-layout' : 'agent-layout agent-layout-chat'}>
    <section className="agent-conversation" aria-labelledby="agent-title">
      <header className="agent-heading">
        <div className="agent-glyph"><Sparkles size={22} aria-hidden="true" /></div>
        <div><h1 id="agent-title">{canSubmit?'高级处理':'数据问答'}</h1>
          {canAssets && <p>{canSubmit ? '选择表格，先试跑清洗规则，再决定是否发布。' : '选择文件，再描述你的分析目标。'}</p>}
        </div>
        {!!exchanges.length && <button className="ops-button ops-icon agent-reset" type="button" title="新对话"
          aria-label="新对话" disabled={ask.isPending} onClick={() => { setExchanges([]); setPrompt(''); ask.reset(); editor.current?.focus(); }}>
          <RotateCcw size={16} aria-hidden="true" />
        </button>}
      </header>

      {status.isPending && <Busy label="正在检查模型连接" />}
      <ErrorNotice error={status.error} retry={() => void status.refetch()} />
      {status.data && !available && <p className="ops-status-notice">当前未连接问答模型。{canSubmit && '选择表格文件后可准备本地生产计划。'}
        {consoleView && <> 也可以打开<Link className="ops-link" href={dashboardLink({ workspace: workspace.id, view: consoleView })}>业务控制台</Link>。</>}
      </p>}

      {!exchanges.length && !ask.isPending && <div className="agent-starters" aria-label="示例提示">
        {(canSubmit && canPublish ? starters : canAssets ? starters.slice(0, 2) : ['帮我列一份数据质量检查清单']).map(text => <button key={text} type="button" disabled={!available} onClick={() => { setPrompt(text); editor.current?.focus(); }}>
          {text}<ArrowRight size={15} aria-hidden="true" />
        </button>)}
      </div>}

      <div className="agent-log" role="log" aria-label="对话记录" aria-live="polite">
        {exchanges.map(item => <div className="agent-exchange" key={item.id}>
          <div className="agent-bubble agent-user"><span className="sr-only">你</span>{item.prompt}</div>
          <div className="agent-bubble agent-reply"><span className="sr-only">Agent</span>{item.answer.message}</div>
          {item.answer.plan && canSubmit && (canPublish || !item.answer.plan.params.dataset_name) &&
            <AgentRun workspace={workspace} plan={item.answer.plan} id={item.id} />}
        </div>)}
        {ask.isPending && <div className="agent-exchange">
          <div className="agent-bubble agent-user">{ask.variables?.messages.at(-1)?.content}</div>
          <Busy label="Agent 正在分析请求" />
        </div>}
      </div>

      <form className="agent-composer" onSubmit={send}>
        <label className="sr-only" htmlFor="agent-prompt">给 Agent 的消息</label>
        <textarea ref={editor} id="agent-prompt" rows={3} maxLength={2000} value={prompt} disabled={ask.isPending}
          placeholder={canSubmit && selectedAsset?.kind === 'table' ? '例如，去除重复行，删除 city 为空的行' : '描述你的数据问题。'}
          onChange={event => setPrompt(event.target.value)} />
        <div className="agent-composer-actions">
          {canAssets && (selectedAsset ? <span className="agent-asset-chip"><FileText size={15} aria-hidden="true" />{selectedAsset.name}</span>
            : <span className="agent-hint">未引用文件</span>)}
          <button className="ops-button ops-primary" type="submit"
            disabled={!available || waiting || !prompt.trim() || (!!assetId && !selectedAsset)}>
            <ArrowUp size={17} aria-hidden="true" />发送
          </button>
        </div>
      </form>
      <ErrorNotice error={ask.error} />
      {canSubmit && selectedAsset?.kind === 'table' && <AgentProduction key={workspace.id + selectedAsset.id}
        workspace={workspace} asset={selectedAsset} goal={prompt} active={active}
        sourceId={sourceSelection?.asset === selectedAsset.id ? sourceSelection.id : undefined} />}
      {available && <p className="agent-disclosure">对话内容{selectedAsset && '及所选文件的元数据'}将发送给 {status.data?.model}。</p>}
    </section>

    {canAssets && <aside className="agent-context" aria-labelledby="agent-context-title">
      <h2 id="agent-context-title">文件上下文</h2>
      <span className="agent-context-label">引用工作区文件</span>
      <FieldSelect label="引用工作区文件" hideLabel searchable disabled={waiting} value={assetId || 'none'}
        loading={assets.loading} onOpenChange={assets.setOpen}
        onChange={next => {
          setSourceSelection(undefined);
          setSelection({ source: initialAsset, id: next === 'none' ? '' : next });
        }}
        options={[
          { id: 'none', label: '不引用文件' },
          ...(assetId && !listed ? [{ id: assetId, label: asset.data?.name ?? '正在查找文件' }] : []),
          ...(assets.items ?? []).map(item => ({ id: item.id, label: item.name })),
        ]} />
      {!!sources.data?.items.length && <FieldSelect label="引用数据源快照" searchable disabled={waiting}
        value={sourceSelection?.asset === assetId ? sourceSelection?.id ?? 'none' : 'none'}
        onChange={id => {
          const source = sources.data?.items.find(item => item.source_id === id);
          setSourceSelection(source && { id: source.source_id, asset: source.asset_id });
          if (source) setSelection({ source: initialAsset, id: source.asset_id });
        }}
        options={[{ id: 'none', label: '直接选择文件' }, ...sources.data.items.map(item => ({ id: item.source_id, label: item.name }))]} />}
      <ErrorNotice error={assets.error ?? asset.error ?? sources.error} />
      {selectedAsset && <Link className="agent-context-file" href={detailLink(workspace.id, 'assets', 'asset', selectedAsset.id)}>
        <FileText size={17} aria-hidden="true" /><span>{selectedAsset.name}<small>{kindNames[selectedAsset.kind] ?? selectedAsset.kind}</small></span>
        <ArrowRight size={15} aria-hidden="true" />
      </Link>}
      {workspace.role !== 'viewer' && <>
        <input ref={fileInput} type="file" hidden onChange={event => {
          const file = event.target.files?.[0];
          if (file) upload.mutate(file);
          event.target.value = '';
        }} />
        <button type="button" className="ops-button" disabled={waiting} onClick={() => fileInput.current?.click()}>
          <Paperclip size={15} aria-hidden="true" />{upload.isPending ? '正在上传' : '上传并引用文件'}
        </button>
        <ErrorNotice error={upload.error} />
      </>}
    </aside>}
  </div>;
}

function AgentRun({ workspace, plan, id }: { workspace: Workspace; plan: Plan; id: string }) {
  const client = useQueryClient();
  const base = '/workspaces/' + workspace.id;
  const submit = useMutation({
    mutationFn: () => submitJob(base + '/jobs', { capability: plan.capability, asset_id: plan.asset_id, params: plan.params }, id),
    onSuccess: job => {
      client.setQueryData([workspace.id, 'job', job.id], job);
      void client.invalidateQueries({ queryKey: [workspace.id, 'jobs'] });
      void client.invalidateQueries({ queryKey: [workspace.id, 'overview'] });
    },
  });
  const jobId = submit.data?.id;
  const progress = useQuery({
    queryKey: [workspace.id, 'job', jobId], enabled: !!jobId,
    queryFn: () => api<Job>(base + '/jobs/' + jobId),
    refetchInterval: query => !query.state.data || ['queued', 'running'].includes(query.state.data.status) ? 2000 : false,
  });
  const job = progress.data ?? submit.data;
  return <section className="agent-plan" aria-label="处理计划">
    <header>
      <div><p className="agent-hint">{job ? '处理任务' : '待确认的处理计划'}</p><h2>{operations[plan.capability] ?? plan.capability}</h2></div>
      {job && <Badge status={job.status} cancelling={job.cancel_requested} />}
    </header>
    <p className="agent-plan-file"><FileText size={15} aria-hidden="true" />{plan.asset_name}</p>
    {plan.params.deduplicate === true && <p className="agent-hint">剔除完全重复的行</p>}
    {Array.isArray(plan.params.drop_null) && !!plan.params.drop_null.length && <p className="agent-hint">
      剔除必填字段为空的行 · {plan.params.drop_null.join('、')}
    </p>}
    {typeof plan.params.dataset_name === 'string' && <p className="agent-hint">
      {plan.params.expected_version ? '发布新版本到' : '发布到新数据集'} {plan.params.dataset_name}
    </p>}
    {plan.capability.startsWith('text.') && <p className="agent-hint">执行时会将所选文本发送给已配置的模型。</p>}
    {!!Object.keys(plan.params).length && <details><summary>查看参数</summary><pre>{JSON.stringify(plan.params, null, 2)}</pre></details>}
    <ErrorNotice error={submit.error ?? progress.error} retry={progress.error ? () => void progress.refetch() : undefined} />
    {job?.error && <p className="ops-error" role="alert">{job.error.message}</p>}
    {job ? <div className="ops-actions">
      {workspace.menus.includes('jobs') && <Link className="ops-link" href={dashboardLink({ workspace: workspace.id, view: 'jobs', job: job.id })}>任务详情<ArrowRight size={15} aria-hidden="true" /></Link>}
      {workspace.menus.includes('assets') && Object.entries(job.outputs).map(([role, asset]) => <a key={role} className="ops-button"
        href={`${apiRoot}${base}/assets/${encodeURIComponent(asset)}/content`} download>
        <ArrowDownToLine size={14} aria-hidden="true" />{outputNames[role] ?? role}
      </a>)}
    </div> : <button type="button" className="ops-button ops-primary" disabled={submit.isPending} onClick={() => submit.mutate()}>
      <Play size={15} aria-hidden="true" />{submit.isPending ? '正在提交' : '确认运行'}
    </button>}
  </section>;
}

function detailLink(workspace: string, view: string, kind: string, id: string) {
  return '/dashboard?' + new URLSearchParams({ workspace, view, [kind]: id });
}
