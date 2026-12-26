'use client';

import { useInfiniteQuery, useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Archive,
  ArchiveRestore,
  ArrowUp,
  BookOpenText,
  Brain,
  Check,
  Copy,
  Database,
  File,
  FolderOpen,
  GalleryVerticalEnd,
  History,
  ListChecks,
  Paperclip,
  Pencil,
  Plus,
  Repeat2,
  RotateCcw,
  Scissors,
  Search,
  Settings2,
  Sparkles,
  Square,
  TableProperties,
  Trash2,
  Wrench,
  Workflow,
  X,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { api, formatDate, jsonRequest, post, uploadAsset, type Asset, type Page, type Workspace } from './api';
import { useAssetChoices } from './asset-choices';
import {
  agentModel,
  askChat,
  importTask,
  type Conversation,
  type DataSource,
  type Exchange,
  type Note,
  type Options,
  type Transcript,
} from './chat-api';
import { appendInput, inputOptions, lastInputs, latestBoards, maxInputs, restoreInputs, storeInputs } from './chat-context';
import { ChatPanels, DatasetPicker, ModuleSheet, type RenderSection, type Target } from './chat-data';
import { Result } from './factory';
import { canOpenView, dashboardLink } from './navigation';
import { FieldSelect } from './select';
import { Busy, ErrorNotice } from './shared';
import './chat.css';

const toolNames: Record<string, string> = {
  workspace_status: '查询工作区进度',
  data_catalog: '查找工作区数据',
  data_profile: '分析数据概况',
  data_tools: '查看数据工具',
  data_workbench: '生成或调整工作台',
  data_result: '读取处理结果',
  data_query: '查询数据',
  data_operations: '查看处理记录',
  open_module: '打开工作区工具',
  plan_operator: '准备算子参数',
  inspect_inputs: '核对输入数据',
  plan_workflow: '规划工作流',
  reuse_workflow: '复用工作流',
  configure_automation: '配置自动化',
  manage_automation: '管理自动化',
  workflow_status: '查看运行情况',
  preview_file: '读取文件预览',
  plan_file: '生成加工方案',
  recall_plan: '复用成功方案',
  knowledge_search: '检索知识库',
  memory_save: '保存记忆',
  mcp_local_statistics: 'MCP · 数值统计',
};
const kinds = { preference: '偏好与事实', correction: '纠正', example: '有用的示例' };
const initial: Note = { kind: 'preference', text: '' };
const defaults: Options = { memory: true, knowledge: false, mcp: [], asset_id: null };

type ChatProps = { workspace: Workspace; initialAsset: string | null; id: string | null; renderSection: RenderSection };

export default function Chat({ workspace, id, initialAsset, renderSection }: ChatProps) {
  const [show, setShow] = useState(false);
  const [tab, setTab] = useState('recent');
  const legacy = tab === 'legacy';
  const cache = useQueryClient();
  const resume = useMutation({
    mutationFn: (task: string) => importTask(workspace.id, task),
    onSuccess: (chat) => {
      setTab(chat.archived ? 'archived' : 'recent');
      setSearch('');
      setShow(false);
      void cache.invalidateQueries({ queryKey: [workspace.id, 'chat-list'] });
      router.push(link(chat.id));
    },
  });
  const [search, setSearch] = useState('');
  const [fresh, setFresh] = useState(0);
  const root = '/workspaces/' + workspace.id + '/chat';
  const router = useRouter();
  const link = (chat?: string) => dashboardLink({ workspace: workspace.id, view: 'chat', chat });
  const list = useInfiniteQuery({
    queryKey: [workspace.id, 'chat-list', tab, search],
    initialPageParam: 0,
    queryFn: ({ pageParam, signal }) =>
      api<Page<Pick<Conversation, 'id' | 'title' | 'updated_at'>>>(
        root +
          (legacy ? '/legacy?' : '/sessions?archived=' + (tab === 'archived') + '&') +
          'q=' +
          encodeURIComponent(search) +
          '&offset=' +
          pageParam,
        { signal },
      ),
    getNextPageParam: (page) => page.next_offset ?? undefined,
  });
  const items = list.data?.pages.flatMap((p) => p.items);
  function newChat() {
    setFresh((value) => value + 1);
    setShow(false);
    setTab('recent');
    setSearch('');
    router.push(link());
  }
  return (
    <div className={'qy-chat' + (show ? ' history-open' : '')}>
      <aside aria-label="对话历史" className="qc-history">
        <header>
          <strong>对话历史</strong>
          <button className="qc-mobile" aria-label="收起历史" onClick={() => setShow(false)}>
            <X size={17} />
          </button>
          <button className="qc-action" onClick={newChat}>
            <Plus size={16} />
            新对话
          </button>
        </header>
        <label className="qc-search">
          <Search size={15} />
          <input
            aria-label="搜索对话"
            placeholder="搜索标题或消息"
            type="search"
            maxLength={150}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
        <nav>
          <button aria-pressed={tab === 'recent'} onClick={() => setTab('recent')}>
            最近
          </button>
          <button aria-pressed={tab === 'archived'} onClick={() => setTab('archived')}>
            已归档
          </button>
          <button aria-pressed={legacy} onClick={() => setTab('legacy')}>
            旧任务
          </button>
        </nav>
        <div className="qc-index">
          {legacy && <p>选择一条个人委托，带上之前的问答继续聊。</p>}
          <ErrorNotice error={resume.error} />
          {list.isPending && <Busy />}
          <ErrorNotice error={list.error} retry={() => void list.refetch()} />
          {!items?.length && list.isSuccess && (
            <p>
              {search
                ? '未找到相关对话'
                : legacy
                  ? '暂无旧任务'
                  : tab === 'archived'
                    ? '还没有归档的对话'
                    : '发出第一条消息后，对话会保存在这里。'}
            </p>
          )}
          {items?.map((c) =>
            legacy ? (
              <button
                key={c.id}
                className="qc-import"
                disabled={resume.isPending}
                onClick={() => resume.mutate(c.id)}
              >
                <span>{c.title}</span>
                <time>{formatDate(c.updated_at)}</time>
              </button>
            ) : (
              <Link
                key={c.id}
                href={link(c.id)}
                aria-current={id === c.id ? 'page' : undefined}
                onClick={() => setShow(false)}
              >
                <span>{c.title}</span>
                <time>{formatDate(c.updated_at)}</time>
              </Link>
            ),
          )}
          {list.hasNextPage && <button onClick={() => void list.fetchNextPage()}>加载更多</button>}
        </div>
        <Link className="qc-legacy" href={dashboardLink({ workspace: workspace.id, view: 'factory' })}>
          <History size={15} /> 从工作台打开旧任务
        </Link>
      </aside>
      <Room
        key={id ?? 'empty' + fresh + ':' + initialAsset}
        initialAsset={initialAsset}
        workspace={workspace}
        id={id}
        renderSection={renderSection}
        onHistory={() => setShow(true)}
        onNew={newChat}
      />
    </div>
  );
}

function Room({
  workspace,
  initialAsset,
  id,
  renderSection,
  onHistory,
  onNew,
}: ChatProps & {
  onHistory: () => void;
  onNew: () => void;
}) {
  const cache = useQueryClient();
  const router = useRouter();
  const base = '/workspaces/' + workspace.id;
  const path = base + '/chat';
  const url = path + '/sessions/' + encodeURIComponent(id ?? '');
  const key = [workspace.id, 'chat', id];
  const feed = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  const input = useRef<HTMLTextAreaElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const intent = useRef<{ body: string; id: string } | null>(null);
  const [panel, setPanel] = useState<'memory' | 'tools' | 'files' | 'datasets' | 'add-file' | 'add-dataset' | null>(null);
  const [target, open] = useState<Target>();
  const [note, setNote] = useState<Note>(initial);
  const [draft, setDraft] = useState('');
  const [prefs, setPrefs] = useState<Partial<Options>>({});
  const storage = 'dataops.source.' + workspace.id + '.' + id;
  const [pending, pick] = useState<{ after?: string; sources: DataSource[] } | undefined>(() => {
    if (!id) return initialAsset ? { sources: [{ asset_id: initialAsset }] } : undefined;
    const saved = sessionStorage.getItem(storage);
    if (saved) return restoreInputs(saved);
  });
  const [older, setOlder] = useState<Exchange[]>([]);
  const [cursor, setCursor] = useState<string | null>();
  const [copied, setCopied] = useState('');
  const [editing, setEditing] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [title, setTitle] = useState('');
  const model = useQuery(agentModel(workspace.id));
  const session = useQuery({
    queryKey: key,
    queryFn: () => api<Transcript>(url),
    enabled: !!id,
    refetchInterval: (q) =>
      q.state.data?.items.some((row) => row.status === 'running')
        ? 550
        : q.state.data?.items.some((row) => row.task?.status === 'queued' || row.task?.status === 'running')
          ? 1500
          : false,
  });
  const chat = session.data;
  const last = chat?.items.at(-1);
  const running = last?.status === 'running';
  const before = cursor === undefined ? chat?.before : cursor;
  const more = useMutation({
    mutationFn: () => api<Transcript>(url + '?before=' + before),
    onSuccess: (page) => {
      const height = feed.current?.scrollHeight ?? 0;
      follow.current = false;
      setCursor(page.before);
      setOlder((prev) => [...page.items, ...prev]);
      requestAnimationFrame(() => {
        if (feed.current) feed.current.scrollTop += feed.current.scrollHeight - height;
      });
    },
  });
  useEffect(() => {
    const el = feed.current;
    if (!el || !follow.current || !chat) return;
    const output = el.querySelector('.qc-pair:last-child :is(.qc-board, .qc-data)');
    if (!output) {
      el.scrollTop = el.scrollHeight;
      return;
    }
    // Keep the beginning of a long interactive result visible as its data arrives.
    el.scrollTop += output.getBoundingClientRect().top - el.getBoundingClientRect().top - 44;
  }, [chat, panel]);
  const previous = lastInputs(last);
  const board = previous[0]?.workbench_id;
  useEffect(() => {
    if (board && !running) {
      void cache.invalidateQueries({ queryKey: [workspace.id, 'workbench'] });
      void cache.invalidateQueries({ queryKey: [workspace.id, 'workbenches'] });
    }
  }, [cache, workspace.id, last?.id, running, board]);
  const notes = useQuery({
    queryKey: [workspace.id, 'chat-memory'],
    queryFn: () => api<{ items: Note[] }>(path + '/memory'),
    enabled: panel === 'memory',
  });
  const tools = useQuery({
    queryKey: [workspace.id, 'chat-tools'],
    queryFn: () => api<{ servers: { name: string; tools: string[] }[] }>(path + '/tools'),
    enabled: panel === 'tools',
  });
  const chosen = pending && pending.after === last?.id ? pending.sources : previous;
  const sources = chosen.filter(item => !item.version || canOpenView(workspace, 'datasets'));
  const source = sources[0] ?? {};
  const options = { ...defaults, ...last?.options, ...prefs, ...inputOptions(sources) };
  const rows = [...older, ...(chat?.items ?? [])];
  const boards = latestBoards(rows);
  const active = source.workbench_id;
  const fallback = active && source.asset_id && !boards.has(active)
    ? { ...source, kind: 'workbench' as const, title: '当前工作台', asset_id: source.asset_id, workbench_id: active }
    : undefined;
  function selectInputs(items: DataSource[]) {
    pick({ after: last?.id, sources: items });
    if (id && last) sessionStorage.setItem(storage, storeInputs(last.id, items));
    setPanel(null);
    input.current?.focus({ preventScroll: true });
    if (items[0]?.workbench_id) requestAnimationFrame(() => {
      feed.current?.querySelector('.qc-board .wb')?.scrollIntoView({ block: 'start' });
    });
  }
  const adding = panel === 'add-file' || panel === 'add-dataset';
  const exclude = adding ? sources.flatMap(item => item.asset_id ? [item.asset_id] : []) : [];
  function choose(item: DataSource, append = false) {
    selectInputs(append ? appendInput(sources, item) : [item]);
  }
  const selected = useQueries({
    queries: sources.map(item => ({
      queryKey: [workspace.id, 'asset', item.asset_id],
      queryFn: ({ signal }: { signal: AbortSignal }) =>
        api<Asset>(base + '/assets/' + encodeURIComponent(item.asset_id ?? ''), { signal }),
      enabled: !!item.asset_id && !item.dataset,
    })),
  });
  const choice = useAssetChoices(workspace.id, panel === 'files' || panel === 'add-file');
  const upload = useMutation({
    mutationFn: (upload: { file: File; append: boolean }) => uploadAsset(base + '/assets', upload.file),
    onSuccess: (item, request) => {
      cache.setQueryData([workspace.id, 'asset', item.id], item);
      void cache.invalidateQueries({ queryKey: [workspace.id, 'assets'] });
      choose({ asset_id: item.id }, request.append);
    },
  });
  function refresh() {
    void cache.invalidateQueries({ queryKey: [workspace.id, 'chat-list'] });
    void cache.invalidateQueries({ queryKey: [workspace.id, 'factory'] });
    return cache.invalidateQueries({ queryKey: key });
  }
  const change = useMutation({
    mutationFn: (patch: Partial<Conversation> | null) =>
      api(url, patch ? jsonRequest('PATCH', patch) : { method: 'DELETE' }),
    onSuccess: (_, patch) => {
      setEditing(false);
      if (!patch) {
        void cache.invalidateQueries({ queryKey: key, refetchType: 'none' });
        void cache.invalidateQueries({ queryKey: [workspace.id, 'chat-list'] });
        onNew();
        return;
      }
      void refresh();
    },
  });
  const save = useMutation({
    mutationFn: (n: Note) => {
      const request = { text: n.text, kind: n.kind };
      if (!n.id) return api(path + '/memory', post(request));
      return api(path + '/memory/' + n.id, n.text ? jsonRequest('PATCH', request) : { method: 'DELETE' });
    },
    onSuccess: () => {
      setNote(initial);
      void cache.invalidateQueries({ queryKey: [workspace.id, 'chat-memory'] });
    },
  });
  const send = useMutation({
    mutationFn: ({ message, settings }: { message: string; settings: Options }) => {
      const payload = { ...settings, message, chat_id: id ?? undefined };
      const body = JSON.stringify(payload);
      if (intent.current?.body !== body) intent.current = { body, id: crypto.randomUUID() };
      return askChat(workspace.id, intent.current.id, payload);
    },
    onSuccess: async (result) => {
      intent.current = null;
      follow.current = true;
      setDraft('');
      setPanel(null);
      setOlder([]);
      setCursor(undefined);
      if (!id) router.push(dashboardLink({ workspace: workspace.id, view: 'chat', chat: result.id }));
      await refresh();
      if (id) sessionStorage.removeItem(storage);
      pick(undefined);
      input.current?.focus();
    },
  });
  const stop = useMutation({ mutationFn: () => api(url + '/stop', post({ id: last?.id })), onSuccess: refresh });
  const busy = running || send.isPending || upload.isPending;
  function teach(kind: Note['kind'], text = '') {
    setNote({ kind, text });
    setPanel('memory');
    save.reset();
  }
  function suggest(text: string) {
    setDraft(text);
    input.current?.focus();
  }
  const link = dashboardLink({ workspace: workspace.id, view: 'model-settings' });
  const toggle = (mode: typeof panel) => setPanel(panel === mode ? null : mode);
  return (
    <section className={'qc-room' + (!id ? ' qc-empty' : '')}>
      {target && (
        <ModuleSheet workspace={workspace} target={target} renderSection={renderSection} close={() => open(undefined)} />
      )}
      <header className="qc-head">
        <button className="qc-mobile" aria-label="对话历史" onClick={onHistory}>
          <History size={18} />
        </button>
        {editing ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (title.trim()) change.mutate({ title });
            }}
          >
            <input
              aria-label="对话标题"
              autoFocus
              value={title}
              maxLength={100}
              onChange={(e) => setTitle(e.target.value)}
            />
            <button>保存</button>
            <button type="button" onClick={() => setEditing(false)}>
              取消
            </button>
          </form>
        ) : (
          <>
            <h1>{chat?.title ?? (id ? '正在打开…' : '新对话')}</h1>
            {chat && (
              <>
                <button
                  aria-label="重命名"
                  title="重命名"
                  onClick={() => {
                    setEditing(true);
                    setTitle(chat.title);
                  }}
                >
                  <Pencil size={15} />
                </button>
                <button
                  aria-label={chat.archived ? '恢复对话' : '归档对话'}
                  title={chat.archived ? '恢复对话' : '归档对话'}
                  onClick={() => change.mutate({ archived: !chat.archived })}
                >
                  {chat.archived ? <ArchiveRestore size={16} /> : <Archive size={16} />}
                </button>
                <button aria-label="删除对话" title="删除对话" onClick={() => setConfirm(true)}>
                  <Trash2 size={16} />
                </button>
              </>
            )}
            <button className="qc-mobile" aria-label="新对话" onClick={onNew}>
              <Plus size={18} />
            </button>
            <button
              className="qc-action"
              aria-label="管理记忆"
              aria-pressed={panel === 'memory'}
              onClick={() => toggle('memory')}
            >
              <Brain size={17} />
              <span>记忆</span>
            </button>
          </>
        )}
      </header>
      {confirm && (
        <div className="qc-confirm">
          永久删除本次对话？独立保存的记忆、文件和加工任务会保留。
          <button onClick={() => setConfirm(false)}>取消</button>
          <button onClick={() => change.mutate(null)}>确认删除</button>
        </div>
      )}
      <ErrorNotice error={change.error ?? more.error ?? stop.error} />
      <div
        ref={feed}
        onScroll={(e) => {
          const el = e.currentTarget;
          follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 100;
        }}
        className="qc-feed"
        aria-label="聊天记录"
      >
        {id && session.isPending && <Busy />}
        <ErrorNotice error={session.error} retry={() => void session.refetch()} />
        {!id && (
          <div className="qc-welcome">
            <div className="qc-logo">
              <Sparkles size={26} />
            </div>
            <h2>今天想处理什么数据？</h2>
            <p>{workspace.role === 'viewer' ? '提问时可选择文件、数据集，或在消息里写出完整名称。'
              : '选好数据，或直接写出文件名和数据集名称。可用 SQL 关联多张表，工作流运行成功后还能设为自动化。'}</p>
            <div>
              {workspace.role !== 'viewer' && (
                <>
                  {sources.length === 1 && selected[0]?.data?.media_type === 'video/mp4' && (
                    <button onClick={() => suggest('剪辑前10秒')}>
                      <Scissors size={17} /> 截取视频前 10 秒
                    </button>
                  )}
                  <button onClick={() => suggest('用 SQL 关联这两张表，先核对关联字段，再给我看完整 SQL 和试跑结果。')}>
                    <TableProperties size={17} /> 多表 SQL 分析
                  </button>
                  <button onClick={() => suggest('帮我规划一个工作流，先分别清洗输入表，再关联汇总。请列出每一步的输入和参数。')}>
                    <Workflow size={17} /> 规划工作流
                  </button>
                  <button onClick={() => suggest('先为这份数据规划检查质量的工作流，等我确认并运行成功后，再设置每 60 分钟运行一次的自动化。')}>
                    <Repeat2 size={17} /> 设置自动化
                  </button>
                </>
              )}
              {canOpenView(workspace, 'datasets') && (
                <button disabled={busy} onClick={() => send.mutate({ message: '当前工作区有哪些数据集？', settings: options })}>
                  <Database size={17} /> 查看数据集
                </button>
              )}
              <button disabled={busy} onClick={() => send.mutate({ message: '你都有哪些数据工具？', settings: options })}>
                <Wrench size={17} /> 查看数据能力
              </button>
              <button onClick={() => suggest('检查这张表的缺失值和重复记录，先给我看清洗方案和试跑结果。')}>
                <ListChecks size={17} /> 检查表格质量
              </button>
            </div>
          </div>
        )}
        {before && (
          <button className="qc-action" disabled={more.isPending} onClick={() => more.mutate()}>
            加载更早的消息
          </button>
        )}
        {rows.map((row) => (
          <article className="qc-pair" key={row.id}>
            <div className="qc-user">
              {row.message}
              {row.options.dataset_version_id && row.context.dataset && canOpenView(workspace, 'datasets') ? (
                <Link href={dashboardLink({
                  workspace: workspace.id, view: 'datasets', dataset: row.context.dataset, version: row.options.dataset_version_id,
                })}>
                  <Database size={13} /> {row.context.dataset} · {row.options.dataset_version_id.slice(0, 8)}
                </Link>
              ) : row.options.asset_id && (
                <Link
                  href={dashboardLink({ workspace: workspace.id, view: 'assets', asset: row.options.asset_id })}
                >
                  <File size={13} /> 查看引用文件
                </Link>
              )}
              {row.options.additional_inputs?.map((item, index) => (
                <Link key={item.asset_id}
                  href={dashboardLink({ workspace: workspace.id, view: 'assets', asset: item.asset_id })}>
                  {item.dataset_version_id ? <Database size={13} /> : <File size={13} />}
                  输入 {index + 2}{item.dataset_version_id && ' · 版本 ' + item.dataset_version_id.slice(0, 8)}
                </Link>
              ))}
            </div>
            <div className="qc-agent">
              <Sparkles size={17} />
              <strong>DataOps</strong>
              <time>{formatDate(row.created_at)}</time>
            </div>
            <div className="qc-reply">
              {row.trace.map((t, i) => (
                <details key={i} className="qc-call">
                  <summary>
                    {toolNames[t.name] ?? t.name} ·{' '}
                    {t.result ? '完成' : row.status === 'running' ? '调用中' : '已中断'}
                  </summary>
                  {t.arguments && t.arguments !== '{}' && <pre>{t.arguments}</pre>}
                  <pre>{t.result}</pre>
                </details>
              ))}
              <div className="qc-markdown">
                <Markdown
                  remarkPlugins={[remarkGfm]}
                  components={{
                    img: ({ alt }) => <span>{alt}</span>,
                    a: ({ href, children }) => (
                      <a href={href} target="_blank" rel="noopener noreferrer">
                        {children}
                      </a>
                    ),
                  }}
                >
                  {row.answer}
                </Markdown>
              </div>
              {row.status === 'running' && <Busy label={row.answer ? '生成中…' : '正在处理…'} />}
              {row.error && <p role="alert">{row.error}</p>}
              {row.status === 'stopped' && <small>已停止生成</small>}
              {row.sources.map((s, i) => (
                <details className="qc-call" key={i}>
                  <summary>
                    [{i + 1}] {s.name} · 字符 {s.start + 1}–{s.end}
                  </summary>
                  <blockquote>{s.text}</blockquote>
                  <Link href={dashboardLink({ workspace: workspace.id, view: 'assets', asset: s.asset_id })}>
                    查看来源
                  </Link>
                </details>
              ))}
              {row.task && <Result task={row.task} workspace={workspace} onChange={() => void refresh()} />}
              <ChatPanels
                row={row}
                workspace={workspace}
                boards={boards}
                active={active}
                latest={row === last}
                fallback={row === last ? fallback : undefined}
                choose={choose}
                suggest={suggest}
                disabled={busy || !!chat?.archived}
                open={open}
              />
              {row.status !== 'running' && (
                <div className="qc-meta">
                  {row.answer && (
                    <button
                      aria-label="复制回答"
                      title="复制回答"
                      onClick={async () => {
                        await navigator.clipboard.writeText(row.answer);
                        setCopied(row.id);
                      }}
                    >
                      {copied === row.id ? <Check size={14} /> : <Copy size={14} />}
                    </button>
                  )}
                  {!chat?.archived && row === last && (
                    <button
                      disabled={busy}
                      onClick={() => send.mutate({ message: row.message, settings: options })}
                    >
                      <RotateCcw size={13} />
                      {row.status === 'done' ? '重新回答' : '重试'}
                    </button>
                  )}
                  {row.status === 'done' && (
                    <>
                      <button onClick={() => teach('correction')}>纠正</button>
                      <button
                        onClick={() =>
                          teach(
                            'example',
                            ('问：' + row.message.slice(0, 160) + '\n答：' + row.answer).slice(0, 600),
                          )
                        }
                      >
                        存为示例
                      </button>
                    </>
                  )}
                  {!!row.context.memory_ids && (
                    <details>
                      <summary>上下文 · {row.context.memory_ids.length} 条记忆</summary>
                      {row.model} · 近期 {row.context.recent ?? 0} 轮 · 早期摘录 {row.context.older ?? 0} 条 ·
                      成功方案 {row.context.recipes ?? 0} 种
                    </details>
                  )}
                </div>
              )}
            </div>
          </article>
        ))}
      </div>
      {panel === 'memory' && (
        <section className="qc-panel">
          <header>
            <strong>个人记忆</strong>
            <button aria-label="关闭记忆" onClick={() => setPanel(null)}>
              <X size={16} />
            </button>
          </header>
          <p>
            仅在本账号、本工作区使用。已保存的纠正会用于后续回答，示例按问题相关性选取。删除记忆会停止跨对话引用，原对话内容仍保留。
          </p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (note.text.trim()) save.mutate(note);
            }}
          >
            <select
              aria-label="记忆类型"
              value={note.kind}
              onChange={(e) => setNote({ ...note, kind: e.target.value as Note['kind'] })}
            >
              {Object.entries(kinds).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
            <textarea
              maxLength={600}
              aria-label="记忆内容"
              placeholder={
                note.kind === 'correction'
                  ? '写下下次应该怎样回答，例如，金额统一按万元展示。'
                  : '写下长期偏好或事实，避免保存敏感信息。'
              }
              value={note.text}
              onChange={(e) => setNote({ ...note, text: e.target.value })}
            />
            <button className="ops-button ops-primary" disabled={!note.text.trim() || save.isPending}>
              保存记忆
            </button>
            {note.id && (
              <button type="button" onClick={() => setNote(initial)}>
                取消
              </button>
            )}
          </form>
          <ErrorNotice error={save.error ?? notes.error} />
          {save.isSuccess && <small role="status">记忆已更新</small>}
          {notes.data?.items.map((n) => (
            <div className="qc-note" key={n.id}>
              <span>{kinds[n.kind]}</span>
              <p>{n.text}</p>
              <button onClick={() => setNote(n)}>编辑</button>
              <button onClick={() => save.mutate({ ...n, text: '' })}>忘记</button>
            </div>
          ))}
        </section>
      )}
      {panel === 'tools' && (
        <section className="qc-panel">
          <header>
            <strong>工具与上下文</strong>
            <button aria-label="关闭工具" onClick={() => setPanel(null)}>
              <X size={16} />
            </button>
          </header>
          <p>
            模型可查看有权限访问的目录名称、元数据及所选数据的预览。选择一份数据后，点「添加数据」可再选七份。也可以在消息中写出完整名称，让模型核对字段、用 SQL 关联多张表或规划工作流。
          </p>
          <p>
            工作台先试跑，确认后全量执行。发送「按上次成功方案处理」可复用成功步骤。运行成功的工作流可以设为定时运行或上传时触发的自动化，确认后生效。
          </p>
          <label>
            <input
              type="checkbox"
              checked={options.memory}
              onChange={(e) => setPrefs({ ...prefs, memory: e.target.checked })}
            />{' '}
            启用个人记忆和同类型文件的成功加工经验
          </label>
          <strong>MCP 工具</strong>
          <p>仅开启信任的服务。工具会收到模型选择的参数，结果将返回模型。</p>
          <ErrorNotice error={tools.error} />
          {tools.data?.servers.map((server) => (
            <label key={server.name}>
              <input
                type="checkbox"
                checked={options.mcp.includes(server.name)}
                onChange={(e) =>
                  setPrefs({
                    ...prefs,
                    mcp: e.target.checked
                      ? [...options.mcp, server.name]
                      : options.mcp.filter((v) => v !== server.name),
                  })
                }
              />
              {server.name === 'local' ? '本机统计' : server.name} · {server.tools.join('、')}
            </label>
          ))}
          {!tools.data?.servers.length && tools.isSuccess && <small>当前服务尚未配置 MCP。</small>}
        </section>
      )}
      {(panel === 'files' || panel === 'datasets' || adding) && (
        <section className="qc-panel qc-datasets">
          {adding ? (
            <>
              <header>
                <strong>添加数据 · 已选 {sources.length} / {maxInputs}</strong>
                <button aria-label="关闭添加数据" onClick={() => setPanel(null)}><X size={16} /></button>
              </header>
              {active && <p>添加后将退出当前工作台，保留已选数据。</p>}
              <div className="ops-actions">
                <button aria-pressed={panel === 'add-file'} onClick={() => setPanel('add-file')}>
                  <FolderOpen size={15} /> 添加文件
                </button>
                {canOpenView(workspace, 'datasets') && (
                  <button aria-pressed={panel === 'add-dataset'} onClick={() => setPanel('add-dataset')}>
                    <Database size={15} /> 添加数据集
                  </button>
                )}
                {workspace.role !== 'viewer' && (
                  <button disabled={busy} onClick={() => file.current?.click()}>
                    <Paperclip size={15} /> 上传并添加
                  </button>
                )}
              </div>
            </>
          ) : sources.length > 0 && (
            <p>重新选择会替换当前输入。要保留已选数据，请点「添加数据」。</p>
          )}
          {panel === 'files' || panel === 'add-file' ? (
            <>
              <FieldSelect
                label="选择工作区文件"
                searchable
                placeholder="搜索文件名"
                loading={choice.loading}
                disabled={busy}
                onOpenChange={choice.setOpen}
                options={(choice.items ?? []).map((f) => ({
                  id: f.id,
                  label: f.name,
                  detail: formatDate(f.created_at),
                  disabled: exclude.includes(f.id),
                }))}
                onChange={(value) => choose({ asset_id: value }, adding)}
              />
              <ErrorNotice error={choice.error} />
            </>
          ) : canOpenView(workspace, 'datasets') && (
            <DatasetPicker workspace={workspace.id} choose={item => choose(item, adding)} exclude={exclude} disabled={busy} />
          )}
        </section>
      )}
      {chat?.archived ? (
        <button className="qc-action" onClick={() => change.mutate({ archived: false })}>
          恢复对话后继续提问
        </button>
      ) : (
        (!id || chat) && (
          <form
            className="qc-compose"
            onSubmit={(e) => {
              e.preventDefault();
              if (!busy && draft.trim()) send.mutate({ message: draft.trim(), settings: options });
            }}
          >
            <ErrorNotice error={send.error ?? upload.error ?? selected.find(item => item.error)?.error ?? model.error} />
            {sources.length > 0 && (
              <div className="qc-context">
                <div className="qc-input-list">
                  {sources.map((item, index) => {
                    const label = item.dataset ?? selected[index].data?.name ?? '已选文件';
                    return (
                      <button key={item.asset_id} type="button" className="qc-file" title={'移除 ' + label}
                        aria-label={index === 0 ? '取消引用' : '移除输入 ' + (index + 1)}
                        disabled={busy} onClick={() => selectInputs(sources.filter(other => other !== item))}>
                        {item.version ? <Database size={14} /> : <File size={14} />}
                        <span>{sources.length > 1 && index + 1 + ' · '}{label}</span>
                        {item.version && <small>版本 {item.version.slice(0, 8)}</small>}
                        <X size={14} />
                      </button>
                    );
                  })}
                  {active && (
                    <button type="button" className="qc-file" title="退出工作台，保留所选数据" aria-label="退出工作台"
                      disabled={busy} onClick={() => selectInputs([{ ...source, workbench_id: undefined }, ...sources.slice(1)])}>
                      <GalleryVerticalEnd size={14} /> 正在追问工作台 <X size={14} />
                    </button>
                  )}
                </div>
                {sources.length < maxInputs ? (
                  <button type="button" className="qc-add" aria-pressed={adding} disabled={busy}
                    onClick={() => setPanel(adding ? null : 'add-file')}>
                    <Plus size={14} /> 添加数据
                  </button>
                ) : <small>已选 {maxInputs} 份数据</small>}
              </div>
            )}
            <textarea
              ref={input}
              rows={2}
              aria-label="输入消息"
              disabled={send.isPending}
              value={draft}
              placeholder={active ? '追问或调整当前工作台，例如按地区分组统计…' : '输入消息，Enter 发送，Shift + Enter 换行'}
              maxLength={12000}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && e.keyCode !== 229) {
                  e.preventDefault();
                  e.currentTarget.form?.requestSubmit();
                }
              }}
            />
            <div className="qc-actions">
              {workspace.role !== 'viewer' && (
                <>
                  <input
                    type="file"
                    hidden
                    ref={file}
                    aria-label="上传文件"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) upload.mutate({ file: f, append: adding });
                      e.target.value = '';
                    }}
                  />
                  <button
                    type="button"
                    aria-label="上传文件"
                    title="上传文件"
                    disabled={busy}
                    onClick={() => file.current?.click()}
                  >
                    <Paperclip size={17} />
                  </button>
                </>
              )}
              <button
                type="button"
                aria-label="选已有文件"
                title="选已有文件"
                disabled={busy}
                aria-pressed={panel === 'files'}
                onClick={() => toggle('files')}
              >
                <FolderOpen size={17} />
                <span>文件</span>
              </button>
              {canOpenView(workspace, 'datasets') && (
                <button type="button" aria-label="选择数据集" title="选择数据集" disabled={busy}
                  aria-pressed={panel === 'datasets'} onClick={() => toggle('datasets')}>
                  <Database size={16} />
                  <span>数据集</span>
                </button>
              )}
              <button
                type="button"
                aria-label="知识库"
                title="检索知识库"
                aria-pressed={options.knowledge}
                onClick={() => setPrefs({ ...prefs, knowledge: !options.knowledge })}
              >
                <BookOpenText size={16} />
                <span>知识库</span>
              </button>
              <button
                type="button"
                aria-label="工具与上下文"
                title="工具与上下文"
                aria-pressed={panel === 'tools' || !!options.mcp.length}
                onClick={() => toggle('tools')}
              >
                <Settings2 size={16} />
                <span>工具</span>
                {!!options.mcp.length && ' +' + options.mcp.length}
              </button>
              <div className="qc-model">
                {canOpenView(workspace, 'model-settings') ? (
                  <button type="button" title="选择或配置模型" aria-haspopup="dialog"
                    onClick={() => open({ view: 'model-settings', href: link })}>
                    {model.data?.model ?? '配置模型'}
                  </button>
                ) : (
                  (model.data?.model ?? '未配置模型')
                )}
              </div>
              {running ? (
                <button type="button" className="qc-send" aria-label="停止生成" onClick={() => stop.mutate()}>
                  <Square size={16} fill="currentColor" />
                </button>
              ) : (
                <button className="qc-send" aria-label="发送" disabled={busy || !draft.trim()}>
                  <ArrowUp size={20} />
                </button>
              )}
            </div>
          </form>
        )
      )}
      {!chat?.archived && (
        <footer>
          {upload.isPending ? '上传中…' : '模型可接收本次对话、授权目录名称与元数据、所选数据预览'}
          {options.memory ? '、相关记忆' : ''}
          {options.knowledge ? '、知识库片段' : ''}
          {options.mcp.length ? '、MCP 结果' : ''}
        </footer>
      )}
    </section>
  );
}
