'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  ArrowLeft,
  Search,
  Zap,
  Blocks,
  Captions,
  ArrowDownToLine,
  ArrowRight,
  ArrowUp,
  BookOpenText,
  Bot,
  Check,
  ChevronRight,
  Eye,
  FileSpreadsheet,
  Files,
  FileText,
  FolderOpen,
  ImageIcon,
  Layers3,
  Mic,
  Paperclip,
  Play,
  Plus,
  ScanText,
  Settings,
  Sparkles,
  X,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useRef, useState } from 'react';
import {
  api,
  apiRoot,
  type Asset,
  type AssetPreview,
  type Capability,
  canIndex,
  canTrain,
  formatDate,
  type Job,
  operations,
  optionsFor,
  outputNames,
  type Page,
  post,
  sizeLabel,
  type State,
  statusNames,
  uploadAsset,
  type Workspace,
} from './api';
import { StewardBrief, StewardDecision } from './steward';
import { useWatch, useRules } from './operations';
import { agentModel, askChat, importTask, type Conversation } from './chat-api';
import { useAssetChoices } from './asset-choices';
import { canOpenView, dashboardLink } from './navigation';
import { trainingPath, type TrainingProject } from './production-api';
import { FieldSelect } from './select';
import { Busy, Empty, ErrorNotice, Pager } from './shared';
import { OcrHint, OcrResult } from './ocr';
import './factory.css';

type Step = { capability: string; params: Record<string, unknown> };
export type Task = {
  automation_id?: string;
  trail?: { id: string; message: string; answer: string }[];
  id: string;
  message: string;
  answer: string;
  steps: Step[];
  status: State | 'proposed' | 'answered';
  created_at: string;
  asset_id: string | null;
  asset_name: string | null;
  parent_id: string | null;
  client_id: string | null;
  sender: string;
  model: string | null;
  sources: { asset_id: string; name: string; text: string; start: number; end: number }[];
  run: {
    id: string;
    outputs: Record<string, string>;
    nodes: Record<string, Pick<Job, 'status' | 'error'>>;
    error: { code: string; message?: string } | null;
  } | null;
};

const states = { ...statusNames, proposed: '待确认', answered: '已回复' };
const recipes = [
  { id: 'document.extract', title: '文档提取', caption: 'PDF · Word · PPT', Icon: FileText, color: 'blue' },
  { id: 'table.workflow', title: '表格清洗', caption: 'Excel · CSV · JSONL', Icon: FileSpreadsheet, color: 'green' },
  { id: 'media.transcribe', title: '语音转写', caption: 'Whisper · 字幕', Icon: Mic, color: 'purple' },
  { id: 'image.ocr', title: '高精度 OCR', caption: '图片 · 长截图', Icon: ScanText, color: 'orange' },
  { id: 'image.convert', title: '图片转换', caption: 'PNG · JPG · 缩放', Icon: ImageIcon, color: 'teal' },
];

function active(task?: Task) {
  return task?.status === 'queued' || task?.status === 'running';
}

export function Factory({
  workspace,
  taskId,
  recipe,
  assetId,
  knowledge,
}: {
  workspace: Workspace;
  taskId: string | null;
  recipe: string | null;
  assetId: string | null;
  knowledge: boolean;
}) {
  const router = useRouter();
  const cache = useQueryClient();
  const [offset, setOffset] = useState(0);
  const [filter, setFilter] = useState('all');
  const root = '/workspaces/' + workspace.id;
  const path = root + '/factory/tasks';
  const scope = { workspace: workspace.id, view: 'factory' } as const;
  const tasks = useQuery({
    queryKey: [workspace.id, 'factory', offset],
    queryFn: () => api<Page<Task>>(path + '?offset=' + offset),
    refetchInterval: (q) => (q.state.data?.items.some(active) ? 1800 : 15000),
  });
  const firstPage = useQuery({
    queryKey: [workspace.id, 'factory', 0],
    queryFn: () => api<Page<Task>>(path),
    enabled: offset !== 0,
    refetchInterval: offset ? 15000 : false,
  });
  const detail = useQuery({
    queryKey: [workspace.id, 'factory', 'detail', taskId],
    queryFn: () => api<Task>(path + '/' + encodeURIComponent(taskId ?? '')),
    enabled: !!taskId,
    refetchInterval: (q) => (active(q.state.data) ? 1200 : false),
  });
  const model = useQuery(agentModel(workspace.id));
  const caps = useQuery({ queryKey: ['factory-caps'], queryFn: () => api<{ items: Capability[] }>('/capabilities') });
  const project = useQuery({
    queryKey: [workspace.id, 'training-projects', 0],
    queryFn: () => api<Page<TrainingProject>>(trainingPath(workspace)),
    enabled: canOpenView(workspace, 'production'),
  });
  const steward = canOpenView(workspace, 'steward');
  const writable = workspace.role !== 'viewer';
  const recent = (tasks.data?.items ?? []).filter(
    (task) => filter === 'all' || (filter === 'apps' ? task.client_id : task.status === filter),
  );
  const todo = !writable ? [] : (project.data?.items.filter((p) => p.counts.open + p.counts.reviewable > 0) ?? []);
  const task = detail.data;

  function open(item: Task) {
    cache.setQueryData([workspace.id, 'factory', 'detail', item.id], item);
    void cache.invalidateQueries({ queryKey: [workspace.id, 'factory'] });
    setOffset(0);
    setFilter('all');
    router.push(dashboardLink({ ...scope, task: item.id }));
  }

  const chats = useQuery({
    queryKey: [workspace.id, 'chat-list', 'recent'],
    queryFn: () => api<Page<Conversation>>(root + '/chat/sessions'),
    enabled: !taskId,
  });
  const resume = useMutation({
    mutationFn: (id: string) => importTask(workspace.id, id),
    onSuccess: (chat) => router.push(dashboardLink({ workspace: workspace.id, view: 'chat', chat: chat.id })),
  });
  const files = useQuery({
    queryKey: [workspace.id, 'assets', 'desk'],
    queryFn: () => api<Page<Asset>>(root + '/assets'),
    enabled: !taskId,
  });
  const watch = useWatch(workspace);
  const rules = useRules(workspace);
  const [tab, setTab] = useState('');
  const [showAll, setShowAll] = useState(false);
  const [keyword, setKeyword] = useState('');
  const section = tab || (tasks.data?.items.length ? 'tasks' : 'files');
  const query = keyword.trim().toLowerCase();
  const history = recent.filter((t) => [t.message, t.sender, t.asset_name].join(' ').toLowerCase().includes(query));
  const library = (files.data?.items ?? []).filter((f) => f.name.toLowerCase().includes(query));
  const shown = showAll ? 50 : 6;
  const latest = firstPage.data?.items ?? [];
  const waiting = writable ? latest.filter((t) => t.status === 'proposed') : [];
  const last = latest.find((t) => t.status === 'succeeded' && t.steps.length && !t.client_id && !t.automation_id);
  const live = watch.data;
  const problems = rules.data?.items.filter((r) => r.last_error) ?? [];
  const review = todo[0];
  const reviewLink = (project: TrainingProject) =>
    dashboardLink({ workspace: workspace.id, view: 'production', project: project.id }) +
    '&status=' +
    (project.counts.reviewable ? 'mine' : 'open');
  const reviewLabel = (project: TrainingProject) =>
    project.counts.reviewable ? project.counts.reviewable + ' 条待复核' : project.counts.open + ' 条待标注';
  const work = live?.workspace_jobs;
  const href = (view: 'automations' | 'jobs' | 'assets' | 'tools' | 'expert' | 'production' | 'messages') =>
    dashboardLink({ workspace: workspace.id, view });
  const ruleLink = last
    ? dashboardLink({ workspace: workspace.id, view: 'automations', task: last.id })
    : href('automations');

  return (
    <div className={'factory' + (taskId ? ' reading' : '')}>
      {taskId ? (
        <header className="fx-title">
          <Link href={dashboardLink(scope)} className="ops-link">
            <ArrowLeft size={16} />
            返回工作台
          </Link>
          <h1>任务详情</h1>
          <Link href={dashboardLink({ ...scope, fresh: '1' })} className="ops-button">
            <Plus size={16} />
            新任务
          </Link>
        </header>
      ) : (
        <div className={'studio-intro' + (steward ? ' steward-heading' : '')}>
          <div>
            <h1>数据工作台</h1>
            {steward ? (
              <StewardBrief workspace={workspace} />
            ) : (
              <p>
                {watch.error ? (
                  '暂时无法读取运行状态，请在工厂动态中重试。'
                ) : !live ? (
                  '正在读取工厂状态…'
                ) : !live.worker_ready ? (
                  '加工服务暂时离线，可先准备任务。'
                ) : problems.length ? (
                  <Link href={href('automations')}>
                    {problems.length} 条自动化因异常暂停，查看原因 <ArrowRight size={14} />
                  </Link>
                ) : live.failures.length ? (
                  <Link href={dashboardLink({ workspace: workspace.id, view: 'jobs', job: live.failures[0].id })}>
                    有加工任务失败，查看原因 <ArrowRight size={14} />
                  </Link>
                ) : waiting.length ? (
                  <Link href={dashboardLink({ ...scope, task: waiting[0].id })}>
                    确认处理步骤 · {waiting[0].asset_name || waiting[0].message} <ArrowRight size={14} />
                  </Link>
                ) : review ? (
                  <Link href={reviewLink(review)}>
                    {review.name} · {reviewLabel(review)} <ArrowRight size={14} />
                  </Link>
                ) : work?.running ? (
                  '正在处理 ' + work.running + ' 个作业。'
                ) : live.enabled_rules ? (
                  '正在监看 ' + live.enabled_rules + ' 条自动化规则。'
                ) : (
                  '先处理一份文件，再让 Agent 自动处理下一份。'
                )}
              </p>
            )}
          </div>
          <svg className="studio-art" aria-hidden="true" viewBox="0 0 470 115" preserveAspectRatio="none">
            <defs>
              <linearGradient id="ribbon">
                <stop stopColor="#2d78fc" stopOpacity="0" />
                <stop offset=".35" stopColor="#3c68f0" />
                <stop offset=".74" stopColor="#7660f5" />
                <stop offset="1" stopColor="#2cb5ca" stopOpacity=".08" />
              </linearGradient>
            </defs>
            {Array.from({ length: 29 }, (_, i) => (
              <path
                key={i}
                d={
                  'M0 ' +
                  (55 + i * 0.7) +
                  ' C100 90 103 ' +
                  (6 + i * 2.8) +
                  ' 220 ' +
                  (35 + i * 1.9) +
                  ' S338 ' +
                  (111 - i * 4) +
                  ' 470 ' +
                  (17 + i * 2.6)
                }
                stroke="url(#ribbon)"
                fill="none"
                strokeWidth={1.15}
                opacity={0.38 + i * 0.012}
              />
            ))}
          </svg>
        </div>
      )}
      {steward && !taskId && !assetId && !recipe && !knowledge && <StewardDecision workspace={workspace} />}
      {taskId && detail.isPending && <Busy />}
      <ErrorNotice error={detail.error} retry={() => void detail.refetch()} />
      {task && <Result key={task.id} task={task} workspace={workspace} onChange={open} />}
      {task && !task.client_id && (
        <div className="chat-shortcuts">
          <button className="ops-link" disabled={resume.isPending} onClick={() => resume.mutate(task.id)}>
            <Sparkles size={15} /> 在 AI 对话中继续
          </button>
          <ErrorNotice error={resume.error} />
        </div>
      )}
      <ErrorNotice error={model.error} retry={() => void model.refetch()} />
      <ErrorNotice error={caps.error} retry={() => void caps.refetch()} />
      {(!taskId || (task && !task.client_id)) && (
        <Composer
          key={[taskId, assetId, knowledge, recipe].join(':')}
          workspace={workspace}
          first={!latest.length}
          initialRecipe={recipe}
          assetId={assetId}
          parent={task}
          knowledge={knowledge}
          model={model.data?.model}
          provider={model.data?.provider}
          caps={caps.data?.items}
          submit={open}
          writable={writable}
        />
      )}
      {!taskId && (
        <nav className="chat-shortcuts" aria-label="最近对话">
          <Link href={dashboardLink({ workspace: workspace.id, view: 'chat' })}>
            <Sparkles size={16} /> AI 对话与历史
          </Link>
          {chats.data?.items.slice(0, 3).map((chat) => (
            <Link key={chat.id} href={dashboardLink({ workspace: workspace.id, view: 'chat', chat: chat.id })}>
              {chat.title}
            </Link>
          ))}
        </nav>
      )}
      {!taskId && (
        <div className="studio-grid">
          <section className="fx-history">
            <div className="studio-tabs">
              <button
                aria-pressed={section === 'tasks'}
                onClick={() => {
                  setTab('tasks');
                  setOffset(0);
                  setKeyword('');
                  setShowAll(false);
                }}
              >
                最近任务
              </button>
              <button
                aria-pressed={section === 'files'}
                onClick={() => {
                  setTab('files');
                  setKeyword('');
                  setShowAll(false);
                }}
              >
                最近文件
              </button>
              <label>
                <Search size={15} />
                <input
                  value={keyword}
                  aria-label="搜索本页"
                  placeholder="搜索本页"
                  onChange={(e) => setKeyword(e.target.value)}
                />
              </label>
              {section === 'tasks' && (
                <select aria-label="筛选本页任务" value={filter} onChange={(e) => setFilter(e.target.value)}>
                  <option value="all">全部</option>
                  <option value="apps">来自应用</option>
                  <option value="proposed">待确认</option>
                  <option value="failed">失败</option>
                </select>
              )}
            </div>
            {section === 'tasks' ? (
              <>
                {tasks.isPending && <Busy />}
                <ErrorNotice error={tasks.error} retry={() => void tasks.refetch()} />
                {tasks.data && !history.length && (
                  <Empty title={query || filter !== 'all' ? '本页没有匹配的任务' : '还没有任务'}>
                    处理进度和结果会保存在这里。
                  </Empty>
                )}
                {history.slice(0, shown).map((item) => (
                  <Link key={item.id} className="fx-task" href={dashboardLink({ ...scope, task: item.id })}>
                    <span className="fx-symbol">
                      {item.automation_id ? (
                        <Zap size={17} />
                      ) : item.client_id ? (
                        <Bot size={17} />
                      ) : item.asset_id ? (
                        <Files size={17} />
                      ) : (
                        <Sparkles size={16} />
                      )}
                    </span>
                    <div>
                      <strong>{item.message}</strong>
                      <small>{[item.sender, item.asset_name].filter(Boolean).join('  /  ')}</small>
                    </div>
                    <span className={'fx-status fx-' + item.status}>{states[item.status]}</span>
                    <time>{formatDate(item.created_at)}</time>
                    <ChevronRight size={15} />
                  </Link>
                ))}
                {tasks.data && showAll && (
                  <Pager offset={offset} next={tasks.data.next_offset} setOffset={setOffset} />
                )}
                {(history.length > 6 || tasks.data?.next_offset != null || showAll) && (
                  <button
                    className="studio-more"
                    onClick={() => {
                      setOffset(0);
                      setShowAll(!showAll);
                    }}
                  >
                    {showAll ? '收起' : '查看全部任务'}
                    <ChevronRight size={14} />
                  </button>
                )}
              </>
            ) : (
              <>
                {files.isPending && <Busy />}
                <ErrorNotice error={files.error} retry={() => void files.refetch()} />
                {files.data && !library.length && (
                  <Empty title={query ? '本页没有匹配的文件' : '添加第一份文件'}>
                    {writable ? '拖入文件，或先用上方的示例表格体验一次清洗。' : '工作区暂无可用文件。'}
                  </Empty>
                )}
                {library.slice(0, 6).map((file) => (
                  <div className="studio-file" key={file.id}>
                    <span className={'fx-symbol ' + file.kind}>
                      {file.kind === 'table' ? (
                        <FileSpreadsheet size={18} />
                      ) : file.kind === 'image' ? (
                        <ImageIcon size={18} />
                      ) : (
                        <FileText size={18} />
                      )}
                    </span>
                    <Link href={dashboardLink({ workspace: workspace.id, view: 'assets', asset: file.id })}>
                      <strong>{file.name}</strong>
                      <small>
                        {sizeLabel(file.size_bytes)}　{formatDate(file.created_at)}
                      </small>
                    </Link>
                    <Link className="ops-link" href={dashboardLink({ ...scope, asset: file.id })}>
                      交给 Agent <ArrowRight size={14} />
                    </Link>
                  </div>
                ))}
                {library.length > 0 && (
                  <Link className="studio-more" href={href('assets')}>
                    查看所有文件 <ChevronRight size={14} />
                  </Link>
                )}
              </>
            )}
          </section>
          <aside className="studio-side">
            <section>
              <h2>
                <Activity size={17} />
                工厂动态{' '}
                <Link href={href('jobs')}>
                  运行记录 <ChevronRight size={13} />
                </Link>
              </h2>
              <ErrorNotice error={watch.error} retry={() => void watch.refetch()} />
              {work && (
                <div className="studio-counters">
                  <span>
                    <strong>{work.queued + work.running}</strong>进行中
                  </span>
                  <span>
                    <strong>{work.completed_24h}</strong>24h 完成
                  </span>
                  <span>
                    <strong>{work.failed_24h}</strong>24h 失败
                  </span>
                </div>
              )}
              {live?.failures.map((f) => (
                <Link
                  className="studio-notice warn"
                  key={f.id}
                  href={dashboardLink({ workspace: workspace.id, view: 'jobs', job: f.id })}
                >
                  {operations[f.operation] ?? f.operation}失败 · 查看原因
                  <ChevronRight size={14} />
                </Link>
              ))}
              <ErrorNotice error={project.error} retry={() => void project.refetch()} />
              {problems.map((rule) => (
                <Link
                  className="studio-notice warn"
                  key={rule.id}
                  href={dashboardLink({ workspace: workspace.id, view: 'automations', rule: rule.id })}
                >
                  {rule.name} 已暂停 · 检查原因
                  <ChevronRight size={14} />
                </Link>
              ))}
              {waiting.slice(0, 3).map((t) => (
                <Link key={t.id} className="studio-notice" href={dashboardLink({ ...scope, task: t.id })}>
                  <div>
                    <b>等待确认</b>
                    <small>{t.message}</small>
                  </div>
                  <ChevronRight size={15} />
                </Link>
              ))}
              {todo.slice(0, 3).map((p) => (
                <Link key={p.id} className="studio-notice" href={reviewLink(p)}>
                  <div>
                    <b>{reviewLabel(p)}</b>
                    <small>{p.name}</small>
                  </div>
                  <ChevronRight size={15} />
                </Link>
              ))}
            </section>
            <section>
              <h2>
                <Zap size={17} />
                自动化{' '}
                <Link href={href('automations')}>
                  管理 <ChevronRight size={13} />
                </Link>
              </h2>
              <ErrorNotice error={rules.error} retry={() => void rules.refetch()} />
              {rules.data?.items.slice(0, 3).map((rule) => (
                <Link
                  key={rule.id}
                  className="studio-notice"
                  href={dashboardLink({ workspace: workspace.id, view: 'automations', rule: rule.id })}
                >
                  <div>
                    <b>{rule.name}</b>
                    <small>
                      {rule.enabled
                        ? rule.trigger === 'upload'
                          ? '等待新文件'
                          : '每 ' + rule.interval_minutes + ' 分钟'
                        : '已暂停'}{' '}
                      · 运行 {rule.run_count} 次
                    </small>
                  </div>
                  <ChevronRight size={15} />
                </Link>
              ))}
              {rules.data && !rules.data.items.length && (
                <p>
                  {last
                    ? '把「' + last.asset_name + '」的处理步骤保存下来。以后同类文件上传时，Agent 会自动处理。'
                    : '需要重复加工时，可在成功的任务里选择「设为自动化」。'}
                </p>
              )}
              {writable && (
                <Link className="ops-link" href={ruleLink}>
                  {last ? '复用上次流程' : '查看自动化'}
                  <ArrowRight size={14} />
                </Link>
              )}
            </section>
          </aside>
        </div>
      )}
    </div>
  );
}

function Composer({
  workspace,
  initialRecipe,
  first,
  assetId,
  parent,
  model,
  provider,
  knowledge,
  caps,
  submit,
  writable,
}: {
  workspace: Workspace;
  assetId: string | null;
  first: boolean;
  parent?: Task;
  initialRecipe: string | null;
  model?: string | null;
  provider?: string | null;
  knowledge: boolean;
  caps?: Capability[];
  submit: (item: Task) => void;
  writable: boolean;
}) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const cache = useQueryClient();
  const root = '/workspaces/' + workspace.id;
  const [message, setMessage] = useState('');
  const [search, setSearch] = useState(knowledge);
  const [pick, setPick] = useState(false);
  const [file, setFile] = useState<Asset>();
  const [recipe, setRecipe] = useState(
    initialRecipe &&
      (recipes.some((r) => r.id === initialRecipe) ||
        (assetId && ['table.xlsx_to_csv', 'table.profile', 'text.clean'].includes(initialRecipe)))
      ? initialRecipe
      : '',
  );
  const [drag, setDrag] = useState(false);
  const [format, setFormat] = useState('jpg');
  const [edge, setEdge] = useState('');
  const params = useSearchParams();
  const [sheet, setSheet] = useState(assetId ? (params.get('sheet') ?? '') : '');
  const [language, setLanguage] = useState('auto');
  const [removed, setRemoved] = useState(false);
  const intent = useRef<{ payload: string; key: string } | null>(null);
  const selection = useAssetChoices(workspace.id, pick);
  const existing = useQuery({
    queryKey: [workspace.id, 'asset', assetId],
    queryFn: () => api<Asset>(root + '/assets/' + encodeURIComponent(assetId ?? '')),
    enabled: !!assetId,
  });
  const asset = file ?? (!removed ? existing.data : undefined);
  const available = (id: string) => caps?.some((item) => item.id === id && item.available);
  const choices = asset ? optionsFor(asset).filter(available) : [];
  const excel = asset?.name.toLowerCase().endsWith('.xlsx');
  const upload = useMutation({
    mutationFn: (file: File) => uploadAsset(root + '/assets', file),
    onSuccess: (result) => {
      setSheet('');
      setFile(result);
      if (recipe && !optionsFor(result).includes(recipe)) setRecipe('');
      setPick(false);
      void cache.invalidateQueries({ queryKey: [workspace.id, 'assets'] });
    },
  });
  const create = useMutation({
    mutationFn: async () => {
      const steps: Step[] = [];
      if (recipe) {
        if (excel && recipe === 'table.workflow')
          steps.push({ capability: 'table.xlsx_to_csv', params: sheet ? { sheet } : {} });
        const params =
          recipe === 'image.convert'
            ? { format, ...(edge ? { max_edge: Number(edge) } : {}) }
            : recipe === 'table.workflow'
              ? { deduplicate: true }
              : recipe === 'table.xlsx_to_csv' && sheet
                ? { sheet }
                : ['media.transcribe', 'image.ocr'].includes(recipe)
                  ? { language }
                  : {};
        steps.push({ capability: recipe, params });
      }
      const body = {
        message: recipe ? steps.map((s) => operations[s.capability]).join(' → ') : message.trim(),
        asset_id: asset?.id,
        parent_id: parent?.id,
        steps,
        knowledge: !recipe && search,
      };
      const payload = JSON.stringify(body);
      if (intent.current?.payload !== payload) intent.current = { payload, key: crypto.randomUUID() };
      // A fast Enter can arrive while the initial model request is still in flight.
      const configured =
        !recipe && model === undefined ? (await cache.fetchQuery(agentModel(workspace.id))).model : model;
      if (!recipe && configured) {
        const chat = parent ? await importTask(workspace.id, parent.id) : null;
        return askChat(workspace.id, intent.current.key, {
          message: body.message,
          chat_id: chat?.id,
          asset_id: asset?.id ?? parent?.asset_id,
          knowledge: search,
        });
      }
      const path = root + '/factory/tasks';
      const request = post(body);
      const headers = new Headers(request.headers);
      headers.set('Idempotency-Key', intent.current.key);
      const task = await api<Task>(path, { ...request, headers });
      if (!recipe) return task;
      return api<Task>(path + '/' + task.id + '/execute', post({ confirm: true }));
    },
    onSuccess: (item) => {
      intent.current = null;
      if ('title' in item) {
        void cache.invalidateQueries({ queryKey: [workspace.id, 'chat-list'] });
        router.push(dashboardLink({ workspace: workspace.id, view: 'chat', chat: item.id }));
        return;
      }
      submit(item);
    },
  });
  const sample = useMutation({
    mutationFn: async () => {
      const file = new File(
        ['订单号,地区,金额\nA102,上海,196\nA103,杭州,280\nA102,上海,196\nA104,北京,\nA105,成都,128\n'],
        '示例订单.csv',
        { type: 'text/csv' },
      );
      const data = await uploadAsset(root + '/assets', file);
      setFile(data);
      setRecipe('table.workflow');
      setPick(false);
      void cache.invalidateQueries({ queryKey: [workspace.id, 'assets'] });
      return data;
    },
  });
  const working = sample.isPending || upload.isPending || create.isPending;
  const sampleButton = !asset &&
    !parent &&
    !recipe &&
    writable &&
    !message &&
    !search &&
    available('table.workflow') && (
      <button
        className="studio-sample"
        type="button"
        title="添加 5 行示例订单并预选清洗步骤"
        disabled={working}
        onClick={() => sample.mutate()}
      >
        试用示例表格
      </button>
    );
  const ready = recipe ? !!asset && choices.includes(recipe) && writable : !!message.trim();
  const settings = canOpenView(workspace, 'model-settings')
    ? dashboardLink({ workspace: workspace.id, view: 'model-settings' })
    : null;
  function choose(id: string) {
    setRecipe(id);
    setPick(false);
    create.reset();
    if (!asset && id) input.current?.click();
  }

  return (
    <div className="fx-work">
      <form
        className={'fx-composer' + (drag ? ' is-drag' : '')}
        onSubmit={(e) => {
          e.preventDefault();
          if (ready && !working) create.mutate();
        }}
        onDragOver={(e) => {
          e.preventDefault();
          if (writable) setDrag(true);
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDrag(false);
          if (writable && !working && e.dataTransfer.files[0]) upload.mutate(e.dataTransfer.files[0]);
        }}
      >
        <header>
          <span className="fx-orbit">
            <Sparkles size={18} />
          </span>
          <strong>DataOps Agent</strong>
          {settings ? (
            <Link href={settings} className="fx-model-link" title="系统设置 · 模型与连接" aria-label="配置 Agent 模型">
              <span>{model === undefined ? '工作区模型' : model || '配置模型'}</span><Settings size={14} aria-hidden="true" />
            </Link>
          ) : (
            <small>{model === undefined ? '工作区模型' : model || '尚未配置模型'}</small>
          )}
          {first && sampleButton}
          {(!first || !sampleButton) && !recipe && !parent && !asset && !search && model && !message && (
            <button
              type="button"
              className="ops-link"
              onClick={(event) => {
                setMessage('最近的委托进度如何？有哪些待确认、失败或待我复核的事项？');
                event.currentTarget.form?.querySelector('textarea')?.focus();
              }}
            >
              问问进度
            </button>
          )}
          {recipe && (
            <button type="button" className="ops-link" onClick={() => choose('')}>
              返回对话
            </button>
          )}
        </header>
        {!recipe ? (
          <textarea
            rows={2}
            value={message}
            maxLength={2000}
            aria-label="委托内容"
            placeholder={
              model === null
                ? '可直接清洗文本、查询进度或使用文件工具。通用问答请先配置模型。'
                : parent
                  ? '继续对话，或说明下一步…'
                  : asset
                    ? '希望怎么处理这份文件？也可以直接选择下方操作。'
                    : '直接提问，或拖入文件让我帮你分析。输入「记住：…」保存偏好。'
            }
            onChange={(e) => setMessage(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && e.keyCode !== 229) {
                e.preventDefault();
                e.currentTarget.form?.requestSubmit();
              }
            }}
          />
        ) : (
          <div className="fx-settings ops-form">
            <strong>{operations[recipe]}</strong>
            {recipe === 'text.clean' && (
              <span>合并多余空白，清除不可见字符、空行和连续重复行。另存纯文本和统计报告，不改原件。</span>
            )}
            {recipe === 'image.convert' && (
              <>
                <label>
                  目标格式
                  <select value={format} onChange={(e) => setFormat(e.target.value)}>
                    <option value="jpg">JPG</option>
                    <option value="png">PNG</option>
                  </select>
                </label>
                <label>
                  长边上限（像素）
                  <input
                    type="number"
                    placeholder="原尺寸"
                    min={1}
                    max={8192}
                    value={edge}
                    onChange={(e) => setEdge(e.target.value)}
                  />
                </label>
              </>
            )}
            {excel && recipe.startsWith('table.') && (
              <label>
                工作表名称
                <input placeholder="默认第一张" value={sheet} onChange={(e) => setSheet(e.target.value)} />
              </label>
            )}
            {recipe === 'table.workflow' && <span>按整行去重，生成画像和质量报告</span>}
            {['media.transcribe', 'image.ocr'].includes(recipe) && (
              <label>
                {recipe === 'image.ocr' ? '核对语言' : '语言'}
                <select value={language} onChange={(e) => setLanguage(e.target.value)}>
                  <option value="auto">自动</option>
                  <option value="zh">中文</option>
                  <option value="en">英语</option>
                </select>
              </label>
            )}
            {recipe === 'image.ocr' && <OcrHint asset={asset} />}
            {!asset && <span>请上传或选择已有文件</span>}
          </div>
        )}
        {asset && (
          <div className="fx-file">
            <FileText size={16} />
            <strong>{asset.name}</strong>
            <small>{sizeLabel(asset.size_bytes)}</small>
            <Link
              className="ops-link"
              target="_blank"
              rel="noopener"
              title="在新标签页预览，保留当前输入"
              href={dashboardLink({ workspace: workspace.id, view: 'assets', asset: asset.id })}
            >
              <Eye size={15} />
              预览
            </Link>
            <button
              type="button"
              aria-label="取消引用"
              onClick={() => {
                setSheet('');
                setFile(undefined);
                setRemoved(true);
                setRecipe('');
              }}
            >
              <X size={16} />
            </button>
          </div>
        )}
        {parent?.asset_name && !asset && <small>沿用上次文件 · {parent.asset_name}</small>}
        {pick && (
          <FieldSelect
            label="选择工作区文件"
            searchable
            placeholder="搜索文件名"
            loading={selection.loading}
            onOpenChange={selection.setOpen}
            options={(selection.items ?? []).map((f) => ({
              id: f.id,
              label: f.name,
              detail: formatDate(f.created_at),
            }))}
            onChange={(id) => {
              setSheet('');
              setFile(selection.items?.find((f) => f.id === id));
              setPick(false);
            }}
          />
        )}
        {asset && writable && (
          <div className="fx-choices">
            {choices.map((id) => (
              <button
                type="button"
                key={id}
                aria-pressed={id === recipe}
                onClick={() => choose(id === recipe ? '' : id)}
              >
                {operations[id]}
              </button>
            ))}
            {canTrain(asset) && canOpenView(workspace, 'production') && (
              <Link href={dashboardLink({ workspace: workspace.id, view: 'production', asset: asset.id })}>
                制作训练集
              </Link>
            )}
            {canIndex(asset) && (
              <Link href={dashboardLink({ workspace: workspace.id, view: 'knowledge', asset: asset.id })}>
                加入知识库
              </Link>
            )}
            {recipe && !choices.includes(recipe) && <span role="alert">所选文件不适用，请更换加工方式或文件。</span>}
          </div>
        )}
        <ErrorNotice
          error={sample.error ?? create.error ?? upload.error ?? existing.error ?? (pick ? selection.error : null)}
        />
        {create.error && !recipe && settings && (
          <div className="fx-model-help">
            <Link href={settings} target="_blank" rel="noopener">检查模型设置</Link>
            <button type="button" disabled={working} onClick={() => create.mutate()}>重试提问</button>
          </div>
        )}
        <div className="fx-toolbar">
          {writable && (
            <>
              <input
                ref={input}
                type="file"
                hidden
                aria-label="上传原始文件"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) upload.mutate(f);
                  e.target.value = '';
                }}
              />
              <button type="button" className="fx-mini" disabled={working} onClick={() => input.current?.click()}>
                <Paperclip size={16} />
                {upload.isPending ? '上传中' : '上传文件'}
              </button>
            </>
          )}
          <button className="fx-mini" type="button" aria-pressed={pick} onClick={() => setPick(!pick)}>
            <FolderOpen size={16} />
            选已有文件
          </button>
          {!recipe && (
            <button className="fx-mini" type="button" aria-pressed={search} onClick={() => setSearch(!search)}>
              <BookOpenText size={16} />
              {search ? '已启用知识库' : '知识库'}
            </button>
          )}
          {!first && sampleButton}
          <button className="ops-button ops-primary" type="submit" disabled={!ready || working}>
            {create.isPending ? '处理中…' : recipe ? '开始加工' : '发送'}
            {recipe ? <Play size={14} /> : <ArrowUp size={17} />}
          </button>
        </div>
        {!recipe && model !== null && (search || message) && (
          <small>
            需要模型时，将向 {model ?? '工作区配置的模型'}{provider ? '（' + provider + '）' : ''} 发送对话、相关个人记忆和所需的工作区统计
            {asset || parent?.asset_id ? '、所选文件预览' : ''}
            {search ? '和命中的知识片段' : ''}。加工前须确认。Shift + Enter 换行。
          </small>
        )}
      </form>
      {!parent && !asset && !recipe && writable && (
        <section aria-label="常用加工" className="fx-recipes">
          <Link href="/subtitles">
            <span className="fx-tool blue"><Captions size={20} /></span>
            <span><strong>视频字幕</strong><small>识别 · 校对 · 压制</small></span>
          </Link>
          {recipes
            .filter((r) => available(r.id))
            .map((r) => (
              <button
                type="button"
                key={r.id}
                aria-pressed={recipe === r.id}
                disabled={working}
                onClick={() => choose(recipe === r.id ? '' : r.id)}
              >
                <span className={'fx-tool ' + r.color}>
                  <r.Icon size={21} />
                </span>
                <span>
                  <strong>{r.title}</strong>
                  <small>{r.caption}</small>
                </span>
              </button>
            ))}
          {canOpenView(workspace, 'production') && (
            <Link href={dashboardLink({ workspace: workspace.id, view: 'production' })}>
              <span className="fx-tool purple">
                <Layers3 size={19} />
              </span>
              <span>
                <strong>制作训练集</strong>
                <small>标注 · 复核 · 交付</small>
              </span>
            </Link>
          )}
          <Link href={dashboardLink({ workspace: workspace.id, view: 'tools' })}>
            <span className="fx-tool blue">
              <Blocks size={19} />
            </span>
            <span>
              <strong>全部工具</strong>
              <small>搜索更多操作</small>
            </span>
          </Link>
        </section>
      )}
      {asset && writable && (
        <Link
          className="studio-expert"
          href={dashboardLink({ workspace: workspace.id, view: 'expert', asset: asset.id })}
        >
          需要自定义清洗规则或试跑发布？进入高级处理 <ArrowRight size={13} />
        </Link>
      )}
    </div>
  );
}

export function Result({ task, workspace, onChange }: { task: Task; workspace: Workspace; onChange: (task: Task) => void }) {
  const scope = { workspace: workspace.id };
  const root = '/workspaces/' + workspace.id;
  const execute = useMutation({
    mutationFn: () => api<Task>(root + '/factory/tasks/' + task.id + '/execute', post({ confirm: true })),
    onSuccess: onChange,
  });
  const cleaned = !!task.run?.outputs.quality;
  const textCleaned = task.steps.some((step) => step.capability === 'text.clean');
  const outputs = Object.entries(task.run?.outputs ?? {}).sort(
    ([a], [b]) => Number(b === 'dataset') - Number(a === 'dataset'),
  );
  const writable = workspace.role !== 'viewer';
  return (
    <article className="fx-result">
      {!!task.trail?.length && (
        <div className="studio-trail">
          {task.trail.map((t) => (
            <Link key={t.id} href={dashboardLink({ ...scope, view: 'factory', task: t.id })}>
              <b>{t.message}</b>
              <p>{t.answer}</p>
            </Link>
          ))}
        </div>
      )}
      <header>
        <h2>{task.message}</h2>
        <span className={'fx-status fx-' + task.status}>{states[task.status]}</span>
      </header>
      <div className="ops-actions">
        <small>
          {task.sender} · {formatDate(task.created_at)}
        </small>
        {task.asset_id && (
          <Link className="ops-link" href={dashboardLink({ ...scope, view: 'assets', asset: task.asset_id })}>
            {task.asset_name}
          </Link>
        )}
        {task.parent_id && (
          <Link className="ops-link" href={dashboardLink({ ...scope, view: 'factory', task: task.parent_id })}>
            上一条委托
          </Link>
        )}
      </div>
      {(task.model || task.status === 'answered' || textCleaned) && (
        <p>
          <Sparkles size={16} />
          {task.answer}
        </p>
      )}
      {task.sources.map((s, i) => (
        <details key={s.asset_id + s.start}>
          <summary>
            [{i + 1}] {s.name} · 字符 {s.start + 1}–{s.end}
          </summary>
          <blockquote>{s.text}</blockquote>
          <Link className="ops-link" href={dashboardLink({ ...scope, view: 'assets', asset: s.asset_id })}>
            查看来源
          </Link>
        </details>
      ))}
      {task.steps.map((step, i) => {
        const node = task.run?.nodes['step' + (i + 1)];
        return (
          <div className="fx-step" key={i}>
            <span>{node?.status === 'succeeded' ? <Check size={15} /> : i + 1}</span>
            <strong>{operations[step.capability] ?? step.capability}</strong>
            <span className="fx-param">
              {Object.entries(step.params)
                .map(([key, value]) => {
                  const labels: Record<string, string> = {
                    deduplicate: '整行去重',
                    sheet: '工作表',
                    format: '格式',
                    language: '语言',
                    max_edge: '最长边',
                    quality: '图片质量',
                    trim: '修剪空格',
                    drop_null: '移除空值行',
                  };
                  const languages: Record<string, string> = { zh: '中文', en: '英语', auto: '自动' };
                  const display =
                    key === 'language'
                      ? languages[String(value)]
                      : typeof value === 'boolean'
                        ? value
                          ? '开启'
                          : '关闭'
                        : typeof value === 'object'
                          ? JSON.stringify(value)
                          : String(value);
                  return (labels[key] ?? key) + ' · ' + display;
                })
                .join('，')}
            </span>
            {node?.error && <span role="alert">{node.error.message}</span>}
          </div>
        );
      })}
      {active(task) && <Busy label="正在运行工作流，离开页面后会继续加工" />}
      {task.run?.error &&
        !(task.run.error.code === 'pipeline_node_failed' && Object.values(task.run.nodes).some(node => node.error?.message)) && (
          <p role="alert">{task.run.error.message ?? task.run.error.code}</p>
        )}
      {task.status === 'succeeded' && (
        <div className="studio-finished">
          <p role="status">
            <Check size={16} />
            已完成，保存了 {outputs.length} 份产物
          </p>
          {writable && (
            <Link
              className="ops-button"
              href={dashboardLink({
                ...scope,
                view: 'automations',
                task: task.automation_id ? undefined : task.id,
                rule: task.automation_id,
              })}
            >
              <Zap size={15} />
              {task.automation_id ? '查看自动化' : '设为自动化'}
            </Link>
          )}
        </div>
      )}
      {task.status === 'succeeded' && task.run?.outputs.quality && (
        <Quality workspace={workspace} id={task.run.outputs.quality} />
      )}
      {task.status === 'succeeded' && task.run?.outputs.layout && (
        <OcrResult key={task.run.outputs.layout} workspace={workspace.id} layout={task.run.outputs.layout}
          source={task.steps.length === 1 ? task.asset_id ?? undefined : undefined} />
      )}
      {task.status === 'succeeded' && textCleaned && task.run?.outputs.text && (
        <CleanPreview workspace={workspace} id={task.run.outputs.text} />
      )}
      {task.status === 'failed' && task.asset_id && (
        <Link className="ops-link" href={dashboardLink({ ...scope, view: 'factory', asset: task.asset_id })}>
          用原文件重新设置步骤 <ArrowRight size={14} />
        </Link>
      )}
      {task.client_id && canOpenView(workspace, 'messages') && (
        <Link className="ops-link" href={dashboardLink({ ...scope, view: 'messages', client: task.client_id })}>
          联系提交任务的 Agent <ArrowRight size={14} />
        </Link>
      )}
      {outputs.map(([role, id]) => (
        <div className="fx-output" key={role}>
          <Link className="ops-link" href={dashboardLink({ ...scope, view: 'assets', asset: id })}>
            {textCleaned && role === 'text'
              ? '清洗后的文本'
              : role === 'dataset' && cleaned ? '清洗后的数据' : (outputNames[role] ?? role)}
          </Link>
          <Link className="ops-button" href={dashboardLink({ ...scope, view: 'assets', asset: id })}>
            <Eye size={15} />
            预览
          </Link>
          {role === 'srt' && task.asset_id && (
            <Link className="ops-link"
              href={`/subtitles?workspace=${workspace.id}&video=${task.asset_id}&captions=${id}`}>
              压制字幕
            </Link>
          )}
          {role === 'text' && writable && (
            <Link className="ops-link" href={dashboardLink({ ...scope, view: 'knowledge', asset: id })}>
              加入知识库
            </Link>
          )}
          {['text', 'dataset'].includes(role) && writable && canOpenView(workspace, 'production') && (
            <Link className="ops-link" href={dashboardLink({ ...scope, view: 'production', asset: id })}>
              制作训练集
            </Link>
          )}
          <Link className="ops-link" href={dashboardLink({ ...scope, view: 'factory', asset: id })}>
            继续加工
          </Link>
          <a
            className={role === 'dataset' && cleaned ? 'ops-button ops-primary' : 'ops-button'}
            href={apiRoot + root + '/assets/' + id + '/content'}
          >
            <ArrowDownToLine size={14} />
            {role === 'dataset' && cleaned ? '下载清洗结果' : '下载'}
          </a>
        </div>
      ))}
      <ErrorNotice error={execute.error} />
      <div className="ops-actions">
        {task.status === 'proposed' && writable && (
          <button className="ops-button ops-primary" disabled={execute.isPending} onClick={() => execute.mutate()}>
            <Play size={14} />
            确认执行
          </button>
        )}
        {task.run && (
          <Link className="ops-link" href={dashboardLink({ ...scope, view: 'workflows', run: task.run.id })}>
            查看工作流
            <ArrowRight size={14} />
          </Link>
        )}
      </div>
    </article>
  );
}

function CleanPreview({ workspace, id }: { workspace: Workspace; id: string }) {
  const sample = useQuery({
    queryKey: [workspace.id, 'clean-sample', id],
    queryFn: ({ signal }) =>
      api<AssetPreview>('/workspaces/' + workspace.id + '/assets/' + id + '/preview?limit=500', { signal }),
  });
  if (!sample.data?.data.text) return null;
  return (
    <section className="fx-clean-sample">
      <strong>清洗结果</strong>
      <pre>{sample.data.data.text}</pre>
      {sample.data.data.has_more && (
        <Link className="ops-link" href={dashboardLink({ workspace: workspace.id, view: 'assets', asset: id })}>
          查看全文 <ArrowRight size={14} />
        </Link>
      )}
    </section>
  );
}

function Quality({ workspace, id }: { workspace: Workspace; id: string }) {
  const report = useQuery({
    queryKey: [workspace.id, 'quality-summary', id],
    queryFn: () =>
      api<
        | { input_rows: number; output_rows: number; duplicate_rows: number; quality_status: string }
        | { input_lines: number; output_lines: number; blank_lines: number; adjacent_duplicates: number }
      >(
        '/workspaces/' + workspace.id + '/assets/' + id + '/content',
      ),
  });
  if (!report.data) return null;
  if ('input_lines' in report.data) return (
    <p className="studio-quality">
      输入 {report.data.input_lines} 行，保留 {report.data.output_lines} 行，移除 {report.data.blank_lines} 个空行和{' '}
      {report.data.adjacent_duplicates} 个相邻重复行。原件已保留。
    </p>
  );
  if (typeof report.data.input_rows !== 'number') return null;
  return (
    <p className="studio-quality">
      输入 {report.data.input_rows} 行　·　保留 {report.data.output_rows} 行　·　重复 {report.data.duplicate_rows}{' '}
      行　·　{report.data.quality_status === 'passed' ? '质检通过' : '请查看质量报告'}
    </p>
  );
}
