'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowUp, Copy, History, MessageSquare, Play, Plus, RefreshCw, Sparkles } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { api, ApiError, statusNames } from '../api';
import { useAssetChoices } from '../asset-choices';
import { dashboardLink } from '../navigation';
import { FieldSelect } from '../select';
import { Busy, ErrorNotice } from '../shared';
import { Blocks, describe, Downloads, EvidenceSummary } from './blocks';
import { acceptSnapshot, type Change, execution, type Params, pending, type Revision, type Task, update, type View, type Workbench } from './contract';
import './style.css';

type Source = {
  workspace: string;
  asset: string;
  dataset?: string;
  version?: string;
  inline?: {
    id: string;
    copy: (asset: string, id: string) => void;
    edit: (message: string) => void;
  };
};
const prompt = '你想怎样处理这份数据？';
const followup = '追问或调整工作台';

export function TableWorkbench(source: Source) {
  const params = useSearchParams();
  const id = source.inline?.id ?? params.get('workbench') ?? '';
  return <Session key={[source.workspace, source.asset, source.version, id].join('/')} source={source} id={id} />;
}

function Session({ source, id }: { source: Source; id: string }) {
  const client = useQueryClient();
  const router = useRouter();
  const [message, write] = useState('');
  const [panel, show] = useState('');
  const base = '/workspaces/' + source.workspace + '/agent/workbenches';
  const path = id ? base + '/' + encodeURIComponent(id) : base;
  const list = useQuery({
    queryKey: [source.workspace, 'workbenches', source.asset],
    enabled: !source.inline,
    queryFn: ({ signal }) => api<{ items: Task[] }>(base + '?asset_id=' + encodeURIComponent(source.asset), { signal }),
    gcTime: 0,
  });
  const queryKey = [source.workspace, 'workbench', source.asset, source.version, id];
  const task = useQuery({
    queryKey,
    queryFn: async ({ signal }) => {
      const result = await api<Workbench>(path, { signal });
      if (result.asset_id !== source.asset || (source.version && result.dataset_version_id !== source.version)) {
        throw new Error('工作台与所选输入版本不一致。请从当前版本的历史任务重新打开。');
      }
      return result;
    },
    enabled: !!id,
    gcTime: 0,
    structuralSharing: acceptSnapshot,
    refetchInterval: query => !query.state.error && query.state.data && pending(query.state.data) ? 900 : false,
  });
  function open(workbench?: string, copy?: string) {
    const workspace = source.workspace;
    router.push(dashboardLink(source.dataset && !copy
      ? { workspace, view: 'datasets', dataset: source.dataset, version: source.version, workbench }
      : { workspace, view: 'assets', asset: copy ?? source.asset, workbench }));
  }

  const request = useMutation({
    mutationFn: (change: Change) => update(path, change),
    onMutate: () => client.cancelQueries({ queryKey }),
    onSettled: async (result, error, change) => {
      if (change.action !== 'view') void client.invalidateQueries({ queryKey: [source.workspace, 'workbenches'] });
      if (id && change.action !== 'copy') await client.invalidateQueries({ queryKey });
    },
  });
  function send(change: Change) {
    if (request.isPending) return;
    request.mutate(change, {
      onSuccess: result => {
        if (change.action === 'create') return open(result.id);
        if (change.action === 'copy') {
          if (source.inline) return source.inline.copy(change.body.asset_id, result.id);
          return open(result.id, change.body.asset_id);
        }
        if (change.action === 'revisions') {
          if ('message' in change.body) {
            const sent = change.body.message;
            write(draft => draft.trim() === sent ? '' : draft);
          }
          if ('restore' in change.body) show('');
        }
      },
    });
  }

  const board = task.error ? undefined : task.data;
  const locked = request.isPending || !!board?.busy || board?.full?.status === 'queued' || board?.full?.status === 'running';
  const tasks = list.data?.items.filter(item => !source.version || item.dataset_version_id === source.version);
  const revision = board?.revision ?? 0;
  function revise(value: Revision) {
    send({ action: 'revisions', body: { revision, ...value } });
  }
  function edit(params: Params) {
    revise({ params });
  }
  function change(view: View) {
    if (board) send({ action: 'view', body: { revision, view: { ...board.view, ...view } } });
  }
  function submit() {
    const text = message.trim();
    if (locked || !text) return;
    if (id) return revise({ message: text });
    const input = source.version ? { dataset_version_id: source.version } : { asset_id: source.asset };
    send({ action: 'create', body: { ...input, message: text } });
  }
  const attempted = request.variables?.body;
  const conflict = request.error instanceof ApiError && request.error.status === 409;
  const last = board?.messages.filter(entry => entry.role === 'user').at(-1)?.text;
  const error = board?.error || board?.full?.error || board?.trial?.error;
  const failed = board?.report?.quality_status === 'failed';
  const action = board && execution(board);
  return <section className={'wb' + (!id ? ' wb-new' : '')} aria-label="数据处理工作台" data-workbench={id}
    data-revision={board?.revision} data-stage={board?.stage} data-trial-id={board?.trial?.id} data-full-id={board?.full?.id}>
    {board && <header className="wb-title">
      <div>
        <h2>{board.title}</h2>
        <p title={board.asset_id}>{board.asset_name}{board.dataset_version_id && ' · 版本 ' + board.dataset_version_id.slice(0, 8)} · 方案 v{board.revision}</p>
        <Scope board={board} />
      </div>
      <div className="ops-actions">
        <span className={'wb-status' + (failed || action?.action === 'retry' ? ' wb-fail' : '')} role="status">{board.stage}</span>
        {(action || board.trial) && <button className="ops-button ops-primary" disabled={locked || !action}
          onClick={() => action && send(action)}>
          {action?.action === 'retry' ? <><RefreshCw size={15} />重试</> : <><Play size={15} />{board.full ? '再次运行' : '确认执行'}</>}
        </button>}
      </div>
    </header>}
    <div className="wb-tools">
      {!id && <h2><Sparkles size={19} />{prompt}</h2>}
      {!source.inline && !!id && <button className="ops-link" onClick={() => open()}><Plus size={15} />新建任务</button>}
      {!source.inline && !!tasks?.length && <select aria-label="历史任务" value={id} onChange={event => open(event.target.value)}>
        <option value="" disabled>历史任务 · {tasks.length}</option>
        {tasks.map(item => <option key={item.id} value={item.id}>{item.id === id && board ? board.title : item.title} · {item.id.slice(0, 8)}</option>)}
      </select>}
      {board && <>
        <button aria-expanded={panel === 'messages'} onClick={() => show(panel === 'messages' ? '' : 'messages')}>
          <MessageSquare size={14} />对话记录
        </button>
        <button aria-expanded={panel === 'history'} onClick={() => show(panel === 'history' ? '' : 'history')}>
          <History size={15} />版本历史
        </button>
        {board.plan_id && <button aria-expanded={panel === 'copy'} onClick={() => show(panel === 'copy' ? '' : 'copy')}>
          <Copy size={14} />复制方案
        </button>}
      </>}
    </div>
    {!source.inline && <ErrorNotice error={list.error} retry={() => void list.refetch()} />}
    <ErrorNotice error={task.error} retry={() => void task.refetch()} />
    {id && task.isPending && <Busy label="正在打开工作台" />}
    {board && panel === 'messages' && <div className="wb-panel">
      {board.messages.map((entry, index) => <p key={index}><b>{entry.role === 'user' ? '你' : '助手'}</b>　{entry.text}</p>)}
      <p className="wb-muted">{board.model && '模型 ' + board.model} {board.plan_id && ' · 计划 ' + board.plan_id}</p>
      {board.trial && <p>试跑 {board.trial.id} · {statusNames[board.trial.status]}</p>}
      {board.full && <p>全量 {board.full.id} · {statusNames[board.full.status]}</p>}
    </div>}
    {board && panel === 'history' && <HistoryPanel board={board} locked={locked} revise={revise} />}
    {board && panel === 'copy' && <CopyPanel board={board} workspace={source.workspace} locked={locked} send={send} />}
    {board?.question && <div className="wb-panel">
      <p>{board.question}</p>
      <div className="ops-actions">{board.options.map(option =>
        <button className="ops-button" disabled={locked} key={option} onClick={() => revise({ message: option })}>
          {option === 'latest' ? '最新' : option === 'earliest' ? '最早' : option}
        </button>)}</div>
    </div>}
    {board && error && <div className="ops-error" role="alert">
      <span>{failed ? '请核对未通过的质量检查并调整规则。' : error}</span>
      {last && <button className="ops-link" onClick={() => source.inline ? source.inline.edit(last) : write(last)}>
        修改上次要求
      </button>}
    </div>}
    {!source.inline && (!id || board) && <form className="wb-compose" onSubmit={event => { event.preventDefault(); submit(); }}>
      <textarea aria-label={id ? followup : prompt} maxLength={3500} rows={id ? 1 : 2}
        placeholder={id ? '说说要改的规则、图表或明细…' : '描述要处理的字段、保留规则或统计口径…'}
        value={message} onChange={event => write(event.target.value)}
        onKeyDown={event => {
          if (event.key === 'Enter' && (event.metaKey || event.ctrlKey) && !event.nativeEvent.isComposing) {
            event.preventDefault();
            submit();
          }
        }} />
      <button className={'ops-button' + (id ? '' : ' ops-primary')} disabled={!message.trim() || locked}
        title="⌘ / Ctrl + Enter" type="submit">
        {id ? '发送追问' : '生成工作台'} <ArrowUp size={15} />
      </button>
    </form>}
    {!id && <p className="wb-muted">先试跑，再确认全量执行。结果单独保存，原数据保持不变。</p>}
    {request.isPending && <Busy label={request.variables.action === 'view' ? '正在更新视图' : '正在提交'} />}
    <ErrorNotice error={request.error} retry={!conflict && request.variables ? () => send(request.variables) : undefined} />
    {conflict && board && <p role="alert">已重新读取方案 v{revision}。请核对当前规则后再次修改。
      {attempted && 'params' in attempted && <>刚才选择了 {describe(attempted.params)}。</>}当前为 {describe(board.params)}。</p>}
    {board && <>
      <EvidenceSummary board={board} locked={locked} edit={edit} change={change} />
      <Blocks path={path} board={board} locked={locked} edit={edit} change={change} />
    </>}
  </section>;
}

function Scope({ board }: { board: Workbench }) {
  const full = board.full;
  const total = board.total;
  const count = board.report?.input_rows ?? board.trial?.rows;
  if (full) return <p>全量执行{total !== null && ' · ' + total.toLocaleString() + ' 行'} · 运行 ID {full.id}</p>;
  if (count == null) return <p>{total !== null ? '输入 ' + total.toLocaleString() + ' 行' : '输入总量待确认'}</p>;
  return <p>试跑 {count.toLocaleString()} 行{total === null ? ' · 总量未知' : ' / 共 ' + total.toLocaleString() + ' 行'}
    {count === total ? ' · 已覆盖全部输入' : ' · 仅代表样本，结果以全量为准'}</p>;
}

function HistoryPanel({ board, locked, revise }: { board: Workbench; locked: boolean; revise: (change: Revision) => void }) {
  const previous = board.history.filter(item => item.revision !== board.revision);
  return <div className="wb-panel">
    <b>当前方案 v{board.revision}</b>
    <p>{describe(board.params)}</p>
    {!previous.length && <p className="wb-muted">暂无历史版本</p>}
    {previous.map(item => <section key={item.revision}>
      <div className="ops-actions">
        <b>v{item.revision} · {item.title}</b>
        <span>{item.run_id === board.full?.id ? '沿用本次结果' : '历史版本 · 已过期'}</span>
        <button className="ops-link" disabled={locked} onClick={() => revise({ restore: item.revision })}>还原为新版本</button>
      </div>
      <p>{describe(item.params)}</p>
      <p className="wb-muted">与当前不同的规则　{describe(item.params, board.params) || '无'}</p>
      {item.run_id && <p>全量运行 {item.run_id}</p>}
      <Downloads items={item.downloads} past />
    </section>)}
  </div>;
}

function CopyPanel({ board, workspace, locked, send }: {
  board: Workbench; workspace: string; locked: boolean; send: (change: Change) => void;
}) {
  const files = useAssetChoices(workspace);
  const [asset, choose] = useState('');
  const columns = useQuery({
    queryKey: [workspace, 'analysis-columns', asset],
    queryFn: ({ signal }) => api<{ columns: string[] }>('/workspaces/' + workspace + '/assets/' + encodeURIComponent(asset) + '/columns', { signal }),
    enabled: !!asset,
  });
  const params = board.params;
  const required = new Set([
    params.field, params.group_by, params.order_by, params.tie_break,
    ...board.spec.blocks.flatMap(block => block.type === 'rules' ? [] : [block.dimension, ...(block.fields ?? [])]),
  ]);
  const fields = board.columns.filter(name => required.has(name) && !columns.data?.columns.includes(name));
  const choices = files.items?.filter(item => item.kind === 'table' && item.id !== board.asset_id) ?? [];
  return <form className="wb-panel" onSubmit={event => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const mapping = Object.fromEntries(fields.map((name, index) => [name, String(form.get('field-' + index))]));
    send({ action: 'copy', body: { asset_id: asset, mapping } });
  }}>
    <FieldSelect label="复制到另一张表" options={choices.map(file => ({ id: file.id, label: file.name, detail: file.id.slice(0, 8) }))}
      searchable required value={asset || null} onChange={choose} loading={files.loading} onOpenChange={files.setOpen} />
    <ErrorNotice error={files.error ?? columns.error} />
    {asset && columns.isPending && <Busy label="正在核对字段" />}
    {columns.data && !!fields.length && <div key={asset} className="wb-rules">
      {fields.map((field, index) => <label key={field}>{field} 对应的字段
        <select required name={'field-' + index} defaultValue="">
          <option value="" disabled>请选择</option>
          {columns.data?.columns.map(column => <option key={column} value={column}>{column}</option>)}
        </select>
      </label>)}
    </div>}
    <button type="submit" className="ops-button ops-primary" disabled={locked || !columns.data}>复制并试跑</button>
  </form>;
}
