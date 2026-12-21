'use client';

import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Archive,
  ArchiveRestore,
  ArrowUp,
  BookOpenText,
  Brain,
  Check,
  Copy,
  File,
  FolderOpen,
  History,
  MessageSquareText,
  Paperclip,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Settings2,
  Sparkles,
  Square,
  Trash2,
  Wrench,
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
  askChat,
  importTask,
  type Conversation,
  type Exchange,
  type Note,
  type Options,
  type Transcript,
} from './chat-api';
import { Result } from './factory';
import { canOpenView, dashboardLink } from './navigation';
import { FieldSelect } from './select';
import { Busy, ErrorNotice } from './shared';
import './chat.css';

const toolNames: Record<string, string> = {
  workspace_status: '查询工作区进度',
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

export default function Chat({ workspace, id }: { workspace: Workspace; id: string | null }) {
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
        key={id ?? 'empty' + fresh}
        workspace={workspace}
        id={id}
        onHistory={() => setShow(true)}
        onNew={newChat}
      />
    </div>
  );
}

function Room({
  workspace,
  id,
  onHistory,
  onNew,
}: {
  workspace: Workspace;
  id: string | null;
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
  const [panel, setPanel] = useState<'memory' | 'tools' | 'files' | null>(null);
  const [note, setNote] = useState<Note>(initial);
  const [draft, setDraft] = useState('');
  const [prefs, setPrefs] = useState<Partial<Options>>({});
  const [older, setOlder] = useState<Exchange[]>([]);
  const [cursor, setCursor] = useState<string | null>();
  const [copied, setCopied] = useState('');
  const [editing, setEditing] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [title, setTitle] = useState('');
  const model = useQuery({
    queryKey: [workspace.id, 'agent-model'],
    queryFn: () => api<{ model: string | null; provider: string | null }>(base + '/agent'),
  });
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
    if (el && follow.current) el.scrollTop = el.scrollHeight;
  }, [chat, panel]);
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
  const options = { ...defaults, ...last?.options, ...prefs };
  const selected = useQuery({
    queryKey: [workspace.id, 'asset', options.asset_id],
    queryFn: () => api<Asset>(base + '/assets/' + options.asset_id),
    enabled: !!options.asset_id,
  });
  const choice = useAssetChoices(workspace.id, panel === 'files');
  const upload = useMutation({
    mutationFn: (f: File) => uploadAsset(base + '/assets', f),
    onSuccess: (item) => {
      cache.setQueryData([workspace.id, 'asset', item.id], item);
      void cache.invalidateQueries({ queryKey: [workspace.id, 'assets'] });
      setPrefs({ ...prefs, asset_id: item.id });
      setPanel(null);
      input.current?.focus();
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
    <section className="qc-room">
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
            <h2>今天想聊点什么？</h2>
            <p>可以直接提问，也可以带上文件，从一段对话开始分析。</p>
            <div>
              <button onClick={() => suggest('用一个简单例子解释，什么是数据质量？')}>
                <MessageSquareText size={17} /> 解释一个概念
              </button>
              <button onClick={() => suggest('查询工作区进度，列出需要我确认的事项。')}>
                <Wrench size={17} /> 查工作区进度
              </button>
              <button onClick={() => suggest('记住：回答时先给结论，再列出依据。')}>
                <Brain size={17} /> 记住我的偏好
              </button>
            </div>
          </div>
        )}
        {before && (
          <button className="qc-action" disabled={more.isPending} onClick={() => more.mutate()}>
            加载更早的消息
          </button>
        )}
        {[...older, ...(chat?.items ?? [])].map((row) => (
          <article className="qc-pair" key={row.id}>
            <div className="qc-user">
              {row.message}
              {row.options.asset_id && (
                <Link
                  href={dashboardLink({ workspace: workspace.id, view: 'assets', asset: row.options.asset_id })}
                >
                  <File size={13} /> 查看引用文件
                </Link>
              )}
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
            模型可查询工作区统计、预览所选文件、提出加工方案。执行加工需要你确认。设置随本次对话保留。选好文件后，发送「按上次成功方案处理」可以复用之前确认执行成功的步骤。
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
      {panel === 'files' && (
        <section className="qc-panel">
          <FieldSelect
            label="选择工作区文件"
            searchable
            placeholder="搜索文件名"
            loading={choice.loading}
            onOpenChange={choice.setOpen}
            options={(choice.items ?? []).map((f) => ({
              id: f.id,
              label: f.name,
              detail: formatDate(f.created_at),
            }))}
            onChange={(value) => {
              setPrefs({ ...prefs, asset_id: value });
              setPanel(null);
              input.current?.focus();
            }}
          />
          <ErrorNotice error={choice.error} />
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
            <ErrorNotice error={send.error ?? upload.error ?? selected.error ?? model.error} />
            {options.asset_id && (
              <button
                type="button"
                className="qc-file"
                title="取消引用"
                onClick={() => setPrefs({ ...prefs, asset_id: null })}
              >
                <File size={14} />
                {selected.data?.name ?? '已选文件'}
                <X size={14} />
              </button>
            )}
            <textarea
              ref={input}
              rows={2}
              aria-label="输入消息"
              disabled={send.isPending}
              value={draft}
              placeholder="输入消息，Enter 发送，Shift + Enter 换行"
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
                      if (f) upload.mutate(f);
                      e.target.value = '';
                    }}
                  />
                  <button
                    type="button"
                    aria-label="上传文件"
                    title="上传文件"
                    disabled={upload.isPending}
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
                aria-pressed={panel === 'files'}
                onClick={() => toggle('files')}
              >
                <FolderOpen size={17} />
              </button>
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
                  <Link href={link}>{model.data?.model ?? '配置模型'}</Link>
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
          {upload.isPending ? '上传中…' : '模型可接收本次对话和所需统计'}
          {options.memory ? '、相关记忆' : ''}
          {options.asset_id ? '、文件预览' : ''}
          {options.knowledge ? '、知识库片段' : ''}
          {options.mcp.length ? '、MCP 结果' : ''}
        </footer>
      )}
    </section>
  );
}
