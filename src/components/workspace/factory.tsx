'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowDownToLine,
  ArrowRight,
  ArrowUp,
  BookOpenText,
  Bot,
  Check,
  ChevronRight,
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
  Sparkles,
  X,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import {
  api,
  apiRoot,
  type Asset,
  type Capability,
  formatDate,
  type Job,
  operations,
  outputNames,
  type Page,
  post,
  sizeLabel,
  type State,
  statusNames,
  uploadAsset,
  type Workspace,
} from './api';
import { useAssetChoices } from './asset-choices';
import { canOpenView, dashboardLink } from './navigation';
import { trainingPath, type TrainingProject } from './production-api';
import { FieldSelect } from './select';
import { Busy, Empty, ErrorNotice, Pager } from './shared';
import './factory.css';

type Step = { capability: string; params: Record<string, unknown> };
type Task = {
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
  { id: 'image.ocr', title: '图片识别', caption: 'OCR · 提取文字', Icon: ScanText, color: 'orange' },
  { id: 'image.convert', title: '图片转换', caption: 'PNG · JPG · 缩放', Icon: ImageIcon, color: 'teal' },
];

function active(task?: Task) {
  return task?.status === 'queued' || task?.status === 'running';
}

function optionsFor(file: Asset) {
  if (file.name.toLowerCase().endsWith('.xlsx')) return ['table.xlsx_to_csv', 'table.workflow', 'document.extract'];
  if (file.kind === 'table') return ['table.workflow', 'table.profile'];
  if (file.kind === 'image') return ['image.ocr', 'image.convert'];
  if (['video', 'audio'].includes(file.kind)) return ['media.transcribe'];
  return ['document', 'text'].includes(file.kind) ? ['document.extract'] : [];
}

export function Factory({
  workspace,
  taskId,
  assetId,
  knowledge,
}: {
  workspace: Workspace;
  taskId: string | null;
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
  const detail = useQuery({
    queryKey: [workspace.id, 'factory', 'detail', taskId],
    queryFn: () => api<Task>(path + '/' + encodeURIComponent(taskId ?? '')),
    enabled: !!taskId,
    refetchInterval: (q) => (active(q.state.data) ? 1200 : false),
  });
  const model = useQuery({
    queryKey: ['agent-model'],
    queryFn: () => api<{ available: boolean; model: string | null }>('/agent'),
  });
  const caps = useQuery({ queryKey: ['factory-caps'], queryFn: () => api<{ items: Capability[] }>('/capabilities') });
  const project = useQuery({
    queryKey: [workspace.id, 'training-projects', 0],
    queryFn: () => api<Page<TrainingProject>>(trainingPath(workspace)),
    enabled: canOpenView(workspace, 'production'),
  });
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

  return (
    <div className="factory">
      <header className="fx-title">
        <div>
          <h1>数据加工厂</h1>
          <p>{taskId ? '委托详情' : '把文件交给 Agent，或直接选择加工方式。'}</p>
        </div>
        {taskId ? (
          <Link href={dashboardLink(scope)} className="ops-button">
            <Plus size={16} />
            新委托
          </Link>
        ) : (
          <Link href={dashboardLink({ workspace: workspace.id, view: 'workflows' })} className="ops-button">
            我的工作流
            <ChevronRight size={14} />
          </Link>
        )}
      </header>
      {taskId && detail.isPending && <Busy />}
      <ErrorNotice error={detail.error} retry={() => void detail.refetch()} />
      {task && <Result key={task.id} task={task} workspace={workspace} onChange={open} />}
      <ErrorNotice error={model.error} retry={() => void model.refetch()} />
      <ErrorNotice error={caps.error} retry={() => void caps.refetch()} />
      <ErrorNotice error={project.error} retry={() => void project.refetch()} />
      {(!taskId || (task && !task.client_id)) && (
        <Composer
          key={[taskId, assetId, knowledge].join(':')}
          workspace={workspace}
          assetId={assetId}
          parent={task}
          knowledge={knowledge}
          model={model.data?.model}
          caps={caps.data?.items}
          submit={open}
          writable={writable}
        />
      )}
      {!taskId && todo.length > 0 && (
        <div className="fx-todos">
          <h2>待办</h2>
          {todo.slice(0, 3).map((p) => (
            <Link
              key={p.id}
              href={
                dashboardLink({ workspace: workspace.id, view: 'production', project: p.id }) +
                '&status=' +
                (p.counts.reviewable ? 'mine' : 'open')
              }
            >
              <Layers3 size={18} />
              <strong>{p.name}</strong>
              <span>
                {p.counts.open} 待标注 · {p.counts.reviewable} 待我复核
              </span>
              <ArrowRight size={15} />
            </Link>
          ))}
        </div>
      )}
      <section className="fx-history">
        <header>
          <h2>最近委托</h2>
          <select aria-label="筛选本页委托" value={filter} onChange={(e) => setFilter(e.target.value)}>
            <option value="all">全部委托</option>
            <option value="apps">应用委托</option>
            <option value="proposed">待确认</option>
            <option value="failed">失败</option>
          </select>
        </header>
        {tasks.isPending && <Busy />}
        <ErrorNotice error={tasks.error} retry={() => void tasks.refetch()} />
        {tasks.data && !recent.length && (
          <Empty title={filter === 'all' ? '还没有委托' : '本页没有匹配的委托'}>
            {filter === 'all' ? (
              '上传一份文件开始处理，进度和结果会保存在这里。'
            ) : (
              <button className="ops-link" onClick={() => setFilter('all')}>
                查看全部
              </button>
            )}
          </Empty>
        )}
        {recent.map((item) => (
          <Link
            aria-current={item.id === taskId ? 'page' : undefined}
            key={item.id}
            className="fx-task"
            href={dashboardLink({ ...scope, task: item.id })}
          >
            <span className="fx-symbol">
              {item.client_id ? <Bot size={18} /> : item.asset_id ? <Files size={18} /> : <Sparkles size={17} />}
            </span>
            <div>
              <strong>{item.message}</strong>
              <small>{[item.sender, item.asset_name].filter(Boolean).join('  /  ')}</small>
            </div>
            <span className={'fx-status fx-' + item.status}>{states[item.status]}</span>
            <time>{formatDate(item.created_at)}</time>
            <ChevronRight size={16} />
          </Link>
        ))}
        {tasks.data && <Pager offset={offset} next={tasks.data.next_offset} setOffset={setOffset} />}
      </section>
    </div>
  );
}

function Composer({
  workspace,
  assetId,
  parent,
  model,
  knowledge,
  caps,
  submit,
  writable,
}: {
  workspace: Workspace;
  assetId: string | null;
  parent?: Task;
  model?: string | null;
  knowledge: boolean;
  caps?: Capability[];
  submit: (item: Task) => void;
  writable: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const cache = useQueryClient();
  const root = '/workspaces/' + workspace.id;
  const [message, setMessage] = useState('');
  const [search, setSearch] = useState(knowledge);
  const [pick, setPick] = useState(false);
  const [file, setFile] = useState<Asset>();
  const [recipe, setRecipe] = useState('');
  const [drag, setDrag] = useState(false);
  const [format, setFormat] = useState('jpg');
  const [edge, setEdge] = useState('');
  const [sheet, setSheet] = useState('');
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
      setFile(result);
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
      submit(item);
    },
  });
  const working = upload.isPending || create.isPending;
  const ready = recipe ? !!asset && choices.includes(recipe) && writable : !!message.trim() && !!model;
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
          <small>{model ?? (model === null ? '模型未连接，请选择加工方式' : '')}</small>
          {!recipe && !parent && !asset && !search && model && !message && (
            <button type="button" className="ops-link" onClick={(event) => {
              setMessage('最近的委托进度如何？有哪些待确认、失败或待我复核的事项？');
              event.currentTarget.form?.querySelector('textarea')?.focus();
            }}>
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
                ? '请上传文件，选择下方工具直接加工。'
                : parent
                  ? '继续追问这个任务，或说明下一步…'
                  : '拖入文件，告诉我你想得到什么。例如，把这份 Excel 去重并检查缺失值…'
            }
            disabled={model === null}
            onChange={(e) => setMessage(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) e.currentTarget.form?.requestSubmit();
            }}
          />
        ) : (
          <div className="fx-settings ops-form">
            <strong>{operations[recipe]}</strong>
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
                语言
                <select value={language} onChange={(e) => setLanguage(e.target.value)}>
                  <option value="auto">自动</option>
                  <option value="zh">中文</option>
                  <option value="en">英语</option>
                </select>
              </label>
            )}
            {!asset && <span>请上传或选择已有文件</span>}
          </div>
        )}
        {asset && (
          <div className="fx-file">
            <FileText size={16} />
            <strong>{asset.name}</strong>
            <small>{sizeLabel(asset.size_bytes)}</small>
            <button
              type="button"
              aria-label="取消引用"
              onClick={() => {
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
            options={(selection.items ?? []).map((f) => ({ id: f.id, label: f.name, detail: formatDate(f.created_at) }))}
            onChange={(id) => {
              setFile(selection.items?.find((f) => f.id === id));
              setPick(false);
            }}
          />
        )}
        {asset && writable && (
          <div className="fx-choices">
            {choices.map((id) => (
              <button type="button" key={id} aria-pressed={id === recipe} onClick={() => choose(id === recipe ? '' : id)}>
                {operations[id]}
              </button>
            ))}
            {['table', 'text'].includes(asset.kind) && canOpenView(workspace, 'production') && (
              <Link href={dashboardLink({ workspace: workspace.id, view: 'production', asset: asset.id })}>制作训练集</Link>
            )}
            {asset.kind === 'text' && (
              <Link href={dashboardLink({ workspace: workspace.id, view: 'knowledge', asset: asset.id })}>加入知识库</Link>
            )}
            {recipe && !choices.includes(recipe) && <span role="alert">所选文件不适用，请更换加工方式或文件。</span>}
          </div>
        )}
        <ErrorNotice error={create.error ?? upload.error ?? existing.error ?? (pick ? selection.error : null)} />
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
            资产库
          </button>
          {!recipe && (
            <button className="fx-mini" type="button" aria-pressed={search} onClick={() => setSearch(!search)}>
              <BookOpenText size={16} />
              {search ? '已启用知识库' : '知识库'}
            </button>
          )}
          <button className="ops-button ops-primary" type="submit" disabled={!ready || working}>
            {create.isPending ? '处理中…' : recipe ? '开始加工' : '发送'}
            {recipe ? <Play size={14} /> : <ArrowUp size={17} />}
          </button>
        </div>
        {!recipe && (search || message) && (
          <small>
            将向 {model || '配置的模型'} 发送对话{asset || parent?.asset_id ? '、文件信息' : !search ? '、工作区进度统计' : ''}{search ? '和命中的知识片段' : ''}。执行前可确认步骤。
          </small>
        )}
      </form>
      {!parent && writable && (
        <section aria-label="常用加工" className="fx-recipes">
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
        </section>
      )}
    </div>
  );
}

function Result({ task, workspace, onChange }: { task: Task; workspace: Workspace; onChange: (task: Task) => void }) {
  const scope = { workspace: workspace.id };
  const root = '/workspaces/' + workspace.id;
  const execute = useMutation({
    mutationFn: () => api<Task>(root + '/factory/tasks/' + task.id + '/execute', post({ confirm: true })),
    onSuccess: onChange,
  });
  const outputs = Object.entries(task.run?.outputs ?? {});
  const writable = workspace.role !== 'viewer';
  return (
    <article className="fx-result">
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
      {task.model && (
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
      {task.run?.error && <p role="alert">{task.run.error.message ?? task.run.error.code}</p>}
      {task.status === 'succeeded' && <p role="status">加工完成，已保存 {outputs.length} 份产物。</p>}
      {outputs.map(([role, id]) => (
        <div className="fx-output" key={role}>
          <Link className="ops-link" href={dashboardLink({ ...scope, view: 'assets', asset: id })}>
            {outputNames[role] ?? role}
          </Link>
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
          <a className="ops-button" href={apiRoot + root + '/assets/' + id + '/content'}>
            <ArrowDownToLine size={14} />
            下载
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
