'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowRight,
  ArrowUp,
  Bot,
  ChevronRight,
  FileInput,
  MessagesSquare,
  Pause,
  Play,
  Plus,
  RotateCw,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
  api,
  apiRoot,
  formatDate,
  operations,
  type Page,
  post,
  type State,
  statusNames,
  type Workspace,
} from './api';
import { canOpenView, dashboardLink } from './navigation';
import { Busy, Empty, ErrorNotice, Pager } from './shared';
import type { Task } from './factory';

type Run = {
  id: string;
  task_id: string | null;
  asset_name: string;
  status: State | 'retrying';
  trigger: 'manual' | 'interval' | 'upload';
  attempt: number;
  error: string | null;
  created_at: string;
};
type Rule = {
  id: string;
  name: string;
  task_id: string;
  trigger: 'upload' | 'interval';
  prefix: string;
  interval_minutes: number | null;
  asset_name: string;
  enabled: boolean;
  next_run_at: string | null;
  last_error: string | null;
  run_count: number;
  latest: Run | null;
  notify_client_id: string | null;
};
type Watch = {
  worker_ready: boolean;
  enabled_rules: number;
  rules_needing_attention: number;
  workspace_jobs: { queued: number; running: number; failed_24h: number; completed_24h: number };
  failures: { id: string; operation: string; error: string | null }[];
};
type Message = {
  id: number;
  client_id: string;
  client_name: string;
  sender: string;
  message: string;
  direction: 'inbound' | 'outbound';
  reply_to: number | null;
  created_at: string;
  kind: 'message' | 'task' | 'automation' | 'quality_request' | 'quality_reply' | 'quality_result';
  task_id: string | null;
  automation_id: string | null;
};
type Messages = { items: Message[]; cursor: number; has_more: boolean };
const states = { ...statusNames, retrying: '等待重试' };
const path = (workspace: Workspace) => '/workspaces/' + workspace.id + '/factory';
const triggers = { upload: '新文件', interval: '定时', manual: '手动' };

export function useWatch(workspace: Workspace) {
  return useQuery({
    queryKey: [workspace.id, 'watch'],
    queryFn: () => api<Watch>(path(workspace) + '/watch'),
    refetchInterval: 12000,
    staleTime: 6000,
  });
}

export function useRules(workspace: Workspace) {
  return useQuery({
    queryKey: [workspace.id, 'automations'],
    queryFn: () => api<{ items: Rule[] }>(path(workspace) + '/automations'),
    refetchInterval: 6000,
  });
}

function usePeers(workspace: Workspace) {
  return useQuery({
    queryKey: [workspace.id, 'peers'],
    queryFn: () => api<{ items: { id: string; name: string }[] }>(path(workspace) + '/peers'),
    enabled: canOpenView(workspace, 'messages'),
    refetchInterval: 15000,
  });
}

export function WorkspacePulse({ workspace }: { workspace: Workspace }) {
  const watch = useWatch(workspace);
  const current = watch.data;
  const ok = !watch.error && current?.worker_ready;
  return (
    <Link
      className={'studio-pulse' + (ok ? ' ready' : '')}
      href={dashboardLink({ workspace: workspace.id, view: 'automations' })}
    >
      <i />
      {watch.error
        ? '状态不可用'
        : !current
          ? '连接中'
          : ok
            ? current.enabled_rules
              ? current.enabled_rules + ' 条自动化已开启'
              : '加工服务在线'
            : '加工服务离线'}
    </Link>
  );
}

export function Automations({
  workspace,
  ruleId,
  taskId,
}: {
  workspace: Workspace;
  ruleId: string | null;
  taskId: string | null;
}) {
  const rules = useRules(workspace);
  const [create, setCreate] = useState(!!taskId);
  const link = dashboardLink({ workspace: workspace.id, view: 'automations' });
  const writable = workspace.role !== 'viewer';
  const router = useRouter();
  const watch = useWatch(workspace);
  return (
    <div className="desk">
      <header>
        <div>
          <h1>自动化</h1>
          <p>选一次成功的处理方式，让 Agent 在新文件到达时或按固定间隔重复执行。</p>
        </div>
        {writable && !create && (
          <button className="ops-button ops-primary" onClick={() => setCreate(true)}>
            <Plus size={16} />
            新建自动化
          </button>
        )}
      </header>
      {watch.data && !watch.data.worker_ready && (
        <p role="alert" className="ops-error">
          加工服务已离线，排队的任务会在恢复后继续。
        </p>
      )}
      {create && writable && (
        <Registration
          workspace={workspace}
          taskId={taskId}
          close={(id) => {
            setCreate(false);
            router.replace(link + (id ? '&rule=' + id : ''));
          }}
        />
      )}
      {rules.isPending && <Busy />}
      <ErrorNotice error={rules.error} retry={() => void rules.refetch()} />
      {!create && rules.data && !rules.data.items.length && (
        <section className="desk-start">
          <span className="desk-glyph">
            <FileInput />
          </span>
          <h2>从一份文件开始</h2>
          <p>例如，每次收到「订单」开头的 CSV，就按相同规则去重、质检，保留原表和报告。</p>
          <Link
            className="ops-link"
            href={dashboardLink({ workspace: workspace.id, view: 'factory', recipe: 'table.workflow' })}
          >
            先处理一张表 <ArrowRight size={15} />
          </Link>
        </section>
      )}
      {rules.data?.items.map((item) => (
        <RuleCard
          key={item.id + ':' + (ruleId === item.id)}
          rule={item}
          workspace={workspace}
          expanded={ruleId === item.id}
        />
      ))}
      <div className="desk-related">
        {canOpenView(workspace, 'steward') && (
          <Link href={dashboardLink({ workspace: workspace.id, view: 'steward' })}>
            查看独立运行的巡检 <ChevronRight size={14} />
          </Link>
        )}
        <Link href={dashboardLink({ workspace: workspace.id, view: 'schedules' })}>
          定时采集外部数据 <ChevronRight size={14} />
        </Link>
        <Link href={dashboardLink({ workspace: workspace.id, view: 'workflows' })}>
          编排多步工作流 <ChevronRight size={14} />
        </Link>
      </div>
    </div>
  );
}

function Registration({
  workspace,
  taskId,
  close,
}: {
  workspace: Workspace;
  taskId: string | null;
  close: (id?: string) => void;
}) {
  const cache = useQueryClient();
  const [offset, setOffset] = useState(0);
  const [id, setId] = useState(taskId ?? '');
  const [name, setName] = useState('');
  const [mode, setMode] = useState('upload');
  const [prefix, setPrefix] = useState('');
  const [minutes, setMinutes] = useState('60');
  const [peer, setPeer] = useState('');
  const peers = usePeers(workspace);
  const list = useQuery({
    queryKey: [workspace.id, 'approved-templates', offset],
    queryFn: () => api<Page<Task>>(path(workspace) + '/tasks?ready=true&offset=' + offset),
  });
  const selected = useQuery({
    queryKey: [workspace.id, 'factory', 'detail', id],
    queryFn: () => api<Task>(path(workspace) + '/tasks/' + encodeURIComponent(id)),
    enabled: !!id,
  });
  const choices = list.data?.items.filter((t) => t.status === 'succeeded' && t.steps.length) ?? [];
  const task = selected.data;
  const save = useMutation({
    mutationFn: () =>
      api<Rule>(
        path(workspace) + '/automations',
        post({
          task_id: id,
          name: name.trim(),
          trigger: mode,
          prefix: mode === 'upload' ? prefix.trim() : '',
          interval_minutes: mode === 'interval' ? Number(minutes) : null,
          notify_client_id: peer || null,
        }),
      ),
    onSuccess: (item) => {
      void cache.invalidateQueries({ queryKey: [workspace.id, 'automations'] });
      void cache.invalidateQueries({ queryKey: [workspace.id, 'watch'] });
      close(item.id);
    },
  });
  return (
    <form
      className="desk-box ops-form"
      onSubmit={(event) => {
        event.preventDefault();
        save.mutate();
      }}
    >
      <div className="desk-row">
        <h2>新建自动化</h2>
        <button type="button" className="ops-button ops-icon" aria-label="取消新建" onClick={() => close()}>
          <X size={16} />
        </button>
      </div>
      {list.isPending && <Busy />}
      <ErrorNotice error={list.error ?? selected.error} />
      {list.data && !id && !choices.length && !offset ? (
        <p>
          还没有成功处理的文件。
          <Link className="ops-link" href={dashboardLink({ workspace: workspace.id })}>
            先完成一个任务
          </Link>
          ，再复用它的步骤。
        </p>
      ) : (
        <>
          <label>
            使用哪次处理的步骤
            <select required value={id} onChange={(e) => setId(e.target.value)}>
              <option value="">选择已完成的任务</option>
              {task && !choices.some((t) => t.id === id) && (
                <option value={id}>
                  {task.asset_name} · {task.message}
                </option>
              )}
              {choices.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.asset_name} · {t.message.slice(0, 45)} · {formatDate(t.created_at)}
                </option>
              ))}
            </select>
          </label>
          {list.data && <Pager offset={offset} next={list.data.next_offset} setOffset={setOffset} />}
          {task && (
            <p className="desk-summary">
              {task.steps.map((s) => operations[s.capability] ?? s.capability).join(' → ')}　
              <Link className="ops-link" href={dashboardLink({ workspace: workspace.id, view: 'factory', task: id })}>
                核对步骤
              </Link>
            </p>
          )}
          <label>
            名称
            <input
              required
              maxLength={80}
              value={name}
              placeholder="例如，每日订单清洗"
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <div className="desk-fields">
            <label>
              何时运行
              <select value={mode} onChange={(e) => setMode(e.target.value)}>
                <option value="upload">有同格式新文件上传时</option>
                <option value="interval">定期重新处理原文件</option>
              </select>
            </label>
            {mode === 'upload' ? (
              <label>
                文件名开头（可选）
                <input
                  maxLength={255}
                  value={prefix}
                  placeholder="例如，订单"
                  onChange={(e) => setPrefix(e.target.value)}
                />
              </label>
            ) : (
              <label>
                上次完成后间隔几分钟
                <input
                  type="number"
                  min="1"
                  max="43200"
                  required
                  value={minutes}
                  onChange={(e) => setMinutes(e.target.value)}
                />
              </label>
            )}
          </div>
          {!!peers.data?.items.length && (
            <label>
              把完成和失败通知发给
              <select value={peer} onChange={(e) => setPeer(e.target.value)}>
                <option value="">仅在工作台查看</option>
                {peers.data.items.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <ErrorNotice error={peers.error ?? save.error} />
          <p>
            {mode === 'upload'
              ? '从启用时开始检查全工作区上传，包括其他成员和应用。仅匹配与原文件同类型' +
                (prefix.trim() ? '且名称以「' + prefix.trim() + '」开头' : '') +
                '的文件。内容相同只处理一次。'
              : '每次使用同一份原始文件，处理期间不会重复启动。'}{' '}
            不自动发布产物。{peer && '对方只收到状态和规则编号。'}
          </p>
          <div className="ops-actions">
            <button
              type="submit"
              disabled={task?.status !== 'succeeded' || !name.trim() || save.isPending}
              className="ops-button ops-primary"
            >
              确认并启用
            </button>
            <button type="button" className="ops-button" onClick={() => close()}>
              取消
            </button>
          </div>
        </>
      )}
    </form>
  );
}

function RuleCard({ workspace, rule, expanded }: { workspace: Workspace; rule: Rule; expanded: boolean }) {
  const cache = useQueryClient();
  const [open, setOpen] = useState(expanded);
  const [offset, setOffset] = useState(0);
  const key = useRef('');
  const base = path(workspace) + '/automations/' + rule.id;
  const hook = useQuery({
    queryKey: [workspace.id, 'runs', rule.id, offset],
    queryFn: () => api<Page<Run>>(base + '/runs?offset=' + offset),
    enabled: open,
    refetchInterval: 3500,
  });
  const change = useMutation({
    mutationFn: (action: string) => {
      if (action === 'run' && !key.current) key.current = crypto.randomUUID();
      return api<Rule>(base + '/' + action, {
        ...post(),
        headers: action === 'run' ? { 'Idempotency-Key': key.current } : {},
      });
    },
    onSuccess: () => {
      key.current = '';
      setOpen(true);
      setOffset(0);
      for (const k of ['watch', 'automations', 'runs', 'factory'])
        void cache.invalidateQueries({ queryKey: [workspace.id, k] });
    },
  });
  const pending = !!rule.latest && ['queued', 'running', 'retrying'].includes(rule.latest.status);
  return (
    <section className="desk-box" id={'rule-' + rule.id}>
      <div className="desk-row">
        <h2>{rule.name}</h2>
        <span className={'desk-label ' + (rule.enabled ? 'on' : '')}>
          {rule.enabled ? '已开启' : rule.last_error ? '异常暂停' : '已暂停'}
        </span>
      </div>
      <p>
        {rule.trigger === 'upload'
          ? '新文件上传' + (rule.prefix ? ' · 以「' + rule.prefix + '」开头' : ' · 同格式')
          : '每 ' +
            rule.interval_minutes +
            ' 分钟' +
            (rule.next_run_at ? ' · 下次 ' + formatDate(rule.next_run_at) : '')}
        　·　共运行 {rule.run_count} 次
      </p>
      <Link
        className="ops-link"
        href={dashboardLink({ workspace: workspace.id, view: 'factory', task: rule.task_id })}
      >
        原始任务 · {rule.asset_name}
      </Link>
      {rule.last_error && (
        <p className="ops-error" role="alert">
          {rule.last_error}。请核对原始任务与输入，修正后恢复。
        </p>
      )}
      {rule.latest && (
        <p>
          最近一次　{rule.latest.asset_name}　{states[rule.latest.status]}　{formatDate(rule.latest.created_at)}
        </p>
      )}
      <div className="ops-actions">
        {workspace.role !== 'viewer' && (
          <>
            <button
              className="ops-button"
              disabled={change.isPending}
              onClick={() => change.mutate(rule.enabled ? 'pause' : 'resume')}
            >
              {rule.enabled ? <Pause size={14} /> : <Play size={14} />}
              {rule.enabled ? '暂停' : '恢复'}
            </button>
            <button
              className="ops-button"
              disabled={!rule.enabled || pending || change.isPending}
              onClick={() => change.mutate('run')}
            >
              <RotateCw size={14} />
              重跑原文件
            </button>
          </>
        )}
        <button className="ops-link" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? '收起记录' : '运行记录'}
        </button>
        {rule.notify_client_id && canOpenView(workspace, 'messages') && (
          <Link
            className="ops-link"
            href={dashboardLink({ workspace: workspace.id, view: 'messages', client: rule.notify_client_id })}
          >
            查看通知
          </Link>
        )}
      </div>
      <ErrorNotice error={change.error} />
      {open && (
        <div className="desk-runs">
          {hook.isPending && <Busy />}
          <ErrorNotice error={hook.error} />
          {hook.data?.items.map((run) => (
            <div key={run.id}>
              <small>
                {formatDate(run.created_at)} · {triggers[run.trigger]} · 第 {run.attempt} 次尝试
              </small>
              <span>
                {run.task_id ? (
                  <Link
                    className="ops-link"
                    href={dashboardLink({ workspace: workspace.id, view: 'factory', task: run.task_id })}
                  >
                    {run.asset_name}
                  </Link>
                ) : (
                  run.asset_name
                )}
                　{states[run.status]}
              </span>
              {run.error && <p>{run.error}</p>}
            </div>
          ))}
          {hook.data && !hook.data.items.length && <p>{rule.enabled ? '等待首次触发' : '还没有运行记录'}</p>}
          {hook.data && <Pager offset={offset} next={hook.data.next_offset} setOffset={setOffset} />}
        </div>
      )}
    </section>
  );
}

export function Collaboration({ workspace, clientId }: { workspace: Workspace; clientId: string | null }) {
  const peers = usePeers(workspace);
  const scope = { workspace: workspace.id };
  const target = clientId || peers.data?.items[0]?.id;
  const active = peers.data?.items.find((p) => p.id === target);
  const link = dashboardLink({ ...scope, view: 'integrations' });
  return (
    <div className="desk">
      <header>
        <div>
          <h1>协作消息</h1>
          <p>给产品 Agent 发请求，接收回复和运行通知。</p>
        </div>
        <Link className="ops-button" href={link}>
          <Plus size={15} />
          接入应用
        </Link>
      </header>
      {peers.isPending && <Busy />}
      <ErrorNotice error={peers.error} retry={() => void peers.refetch()} />
      {peers.data && !peers.data.items.length && (
        <section className="desk-start">
          <span className="desk-glyph">
            <MessagesSquare />
          </span>
          <h2>连接第一个产品 Agent</h2>
          <p>在应用接入中开通委托权限，让对方使用 API 或 MCP 收发消息。接入后可以在这里下达请求、答复问题。</p>
          <Link className="ops-link" href={link}>
            创建应用凭证 <ArrowRight size={16} />
          </Link>
        </section>
      )}
      {!!peers.data?.items.length && (
        <div className="desk-chat">
          <nav aria-label="已连接的应用">
            {peers.data.items.map((peer) => (
              <Link
                key={peer.id}
                aria-current={active?.id === peer.id ? 'page' : undefined}
                href={dashboardLink({ ...scope, view: 'messages', client: peer.id })}
              >
                <Bot size={16} />
                {peer.name}
              </Link>
            ))}
          </nav>
          {active ? (
            <Conversation key={active.id} workspace={workspace} clientId={active.id} name={active.name} />
          ) : (
            <Empty title="该凭证已停用或不可访问">请选择其他应用。</Empty>
          )}
        </div>
      )}
    </div>
  );
}

function Conversation({ workspace, clientId, name }: { workspace: Workspace; clientId: string; name: string }) {
  const [draft, setDraft] = useState('');
  const [reply, setReply] = useState<Message>();
  const [older, setOlder] = useState<Messages>();
  const [online, setOnline] = useState(false);
  const [closed, setClosed] = useState(false);
  const key = useRef<{ payload: string; id: string } | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const base = path(workspace) + '/messages';
  const list = base + '?client_id=' + clientId;
  const cache = useQueryClient();
  const feed = useQuery({
    queryKey: [workspace.id, 'feed', clientId],
    queryFn: () => api<Messages>(list),
    enabled: !closed,
    refetchInterval: online ? false : 9000,
  });
  const cursor = feed.data?.cursor;
  const ready = cursor !== undefined && !closed;
  useEffect(() => {
    if (!ready) return;
    const query = [workspace.id, 'feed', clientId];
    const since = cache.getQueryData<Messages>(query)?.cursor ?? 0;
    const source = new EventSource(
      apiRoot + base + '/stream?client_id=' + clientId + '&after=' + since + '&seconds=20',
    );
    source.onopen = () => setOnline(true);
    source.onerror = () => setOnline(false);
    source.addEventListener('closed', () => {
      source.close();
      setClosed(true);
      void cache.invalidateQueries({ queryKey: [workspace.id, 'peers'] });
    });
    source.onmessage = () => void cache.invalidateQueries({ queryKey: query });
    return () => source.close();
  }, [ready, clientId, base, cache, workspace.id]);
  useEffect(() => {
    const panel = end.current;
    if (!panel || !cursor) return;
    panel.scrollTop = panel.scrollHeight;
    let bottom = true;
    function track() {
      if (panel) bottom = panel.scrollHeight - panel.scrollTop - panel.clientHeight < 20;
    }
    const observer = new ResizeObserver(() => {
      if (bottom) panel.scrollTop = panel.scrollHeight;
    });
    observer.observe(panel);
    panel.addEventListener('scroll', track);
    return () => {
      observer.disconnect();
      panel.removeEventListener('scroll', track);
    };
  }, [cursor]);
  const history = useMutation({
    mutationFn: (id: number) => api<Messages>(list + '&before=' + id),
    onSuccess: (data) => setOlder((o) => ({ ...data, items: [...data.items, ...(o?.items ?? [])] })),
  });
  const send = useMutation({
    mutationFn: () => {
      const request = { message: draft.trim(), client_id: clientId, reply_to: reply?.id };
      const payload = JSON.stringify(request);
      if (key.current?.payload !== payload) key.current = { payload, id: crypto.randomUUID() };
      const init = post(request);
      const headers = new Headers(init.headers);
      headers.set('Idempotency-Key', key.current.id);
      return api<Message>(base, { ...init, headers });
    },
    onSuccess: () => {
      setDraft('');
      setReply(undefined);
      key.current = null;
      void feed.refetch();
    },
  });
  const items = [...(older?.items ?? []), ...(feed.data?.items ?? [])];
  if (closed) return <Empty title="应用已断开">请检查应用凭证。</Empty>;
  return (
    <section>
      <div className="desk-row">
        <h2>{name}</h2>
        <small>{online ? '实时接收' : '定期刷新'}</small>
      </div>
      <div className="desk-feed" ref={end} role="log" aria-label="应用消息">
        {(older?.has_more ?? feed.data?.has_more) && items[0] && (
          <button className="ops-link" disabled={history.isPending} onClick={() => history.mutate(items[0].id)}>
            更早消息
          </button>
        )}
        {feed.isPending && <Busy />}
        <ErrorNotice error={feed.error ?? history.error} />
        {feed.data && !items.length && <Empty title="还没有消息">发出第一条请求，或等待应用接入后提交委托。</Empty>}
        {items.map((item) => (
          <div className={'desk-message ' + item.direction} key={item.id}>
            <small>
              {item.sender} · {formatDate(item.created_at)}
            </small>
            {item.reply_to && (
              <blockquote>
                回复　{items.find((m) => m.id === item.reply_to)?.message ?? '#' + item.reply_to}
              </blockquote>
            )}
            <p>{item.message}</p>
            <div className="ops-actions">
              {item.kind.startsWith('quality_') && canOpenView(workspace, 'steward') && (
                <Link className="ops-link" href={dashboardLink({ workspace: workspace.id, view: 'steward' })}>
                  查看巡检记录
                </Link>
              )}
              {item.task_id && (
                <Link
                  className="ops-link"
                  href={dashboardLink({ workspace: workspace.id, view: 'factory', task: item.task_id })}
                >
                  查看委托
                </Link>
              )}
              {item.automation_id && (
                <Link
                  className="ops-link"
                  href={dashboardLink({ workspace: workspace.id, view: 'automations', rule: item.automation_id })}
                >
                  查看自动化
                </Link>
              )}
              <button className="ops-link" disabled={send.isPending} onClick={() => setReply(item)}>
                回复
              </button>
            </div>
          </div>
        ))}
      </div>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (draft.trim() && !send.isPending) send.mutate();
        }}
      >
        {reply && (
          <div className="desk-row">
            <small>回复　{reply.message.slice(0, 60)}</small>
            <button aria-label="取消回复" type="button" onClick={() => setReply(undefined)}>
              <X size={15} />
            </button>
          </div>
        )}
        <ErrorNotice error={send.error} />
        <div className="desk-row">
          <textarea
            rows={2}
            aria-label="发送给应用"
            maxLength={4000}
            value={draft}
            placeholder={'给 ' + name + ' 发消息…'}
            disabled={send.isPending}
            onChange={(e) => setDraft(e.target.value)}
          />
          <button className="ops-button ops-primary" disabled={!draft.trim() || send.isPending} type="submit">
            <ArrowUp size={16} />
            发送
          </button>
        </div>
      </form>
    </section>
  );
}
