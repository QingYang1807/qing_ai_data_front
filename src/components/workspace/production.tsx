'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, ChevronRight, Download, FileCheck2, FileText, FolderOpen, Plus, UploadCloud } from 'lucide-react';
import { useState } from 'react';
import { api, apiRoot, type Asset, type AssetPreview, formatDate, type Page, post, sizeLabel, uploadAsset, type Workspace } from './api';
import { useAssetChoices } from './asset-choices';
import { dashboardLink } from './navigation';
import { trainingPath, type TrainingProject, type TrainingRelease } from './production-api';
import { SampleReview } from './sample-review';
import { FieldSelect } from './select';
import { Busy, Empty, ErrorNotice, Pager } from './shared';
import './production.css';

type Source = Asset & { media_type: string; metadata: { columns?: string[]; rows?: number } };
const template = '\uFEFFprompt,answer\r\n如何修改发票抬头？,在开票前打开订单详情，选择发票信息并编辑抬头。\r\n怎样查看退款进度？,打开订单详情，选择退款记录查看最新状态。\r\n';
const titles = { personal: '个人复核', team: '团队复核' };

export function Production({ workspace, username, assetId, projectId }: {
  workspace: Workspace; username: string; assetId: string | null; projectId: string | null;
}) {
  const params = useSearchParams();
  const [creating, setCreating] = useState(false);
  const [offset, setOffset] = useState(0);
  const writable = workspace.role !== 'viewer';
  const link = dashboardLink({ workspace: workspace.id, view: 'production' });
  const project = useQuery({
    queryKey: [workspace.id, 'training-projects', projectId],
    queryFn: ({ signal }) => api<TrainingProject>(trainingPath(workspace) + '/' + encodeURIComponent(projectId ?? ''), { signal }),
    enabled: !!projectId,
  });
  const list = useQuery({
    queryKey: [workspace.id, 'training-projects', offset],
    queryFn: ({ signal }) => api<Page<TrainingProject>>(trainingPath(workspace) + '?offset=' + offset, { signal }),
    enabled: !projectId,
  });
  const importing = writable && (assetId || creating || (!offset && list.data?.items.length === 0));
  if (projectId) return <section className="production">
    <nav className="prod-crumb" aria-label="当前位置">
      <Link href={link} onClick={() => setCreating(false)}>训练集与评测集</Link><ChevronRight size={14} aria-hidden="true" />项目详情
    </nav>
    {project.isPending && <Busy />}
    <ErrorNotice error={project.error} retry={() => void project.refetch()} />
    {project.data && <Project key={projectId} workspace={workspace} project={project.data} username={username}
      initialFilter={params.get('status') ?? 'all'} />}
  </section>;

  return <section className="production">
    <header className="prod-heading">
      <div><h1>训练集与评测集</h1><p>将问答表或文本整理成可复核、可追溯的训练和评测数据。</p></div>
      {writable && !importing && list.data && <button type="button" className="ops-button ops-primary"
        onClick={() => setCreating(true)}><Plus size={16} aria-hidden="true" />新建项目</button>}
    </header>
    {importing && <ImportProject key={assetId} workspace={workspace} initialAsset={assetId}
      onClose={() => setCreating(false)} canClose={!!list.data?.items.length} />}
    {list.isPending && <Busy />}
    <ErrorNotice error={list.error} retry={() => void list.refetch()} />
    {list.data && (list.data.items.length ? <div className="prod-panel">
      <h2>工作区项目</h2>
      <div className="prod-projects">
        {list.data.items.map(item => {
          const href = dashboardLink({ workspace: workspace.id, view: 'production', project: item.id });
          const counts = item.counts;
          const action = !writable ? ['all', '查看样本'] : counts.reviewable ? ['mine', '开始复核'] :
            counts.open ? ['open', '继续标注'] : counts.pending ? ['pending', '查看进度'] : ['release', '版本交付'];
          return <article className="prod-project-row" key={item.id}>
            <div>
              <Link href={href}>{item.name}</Link>
              <p>{titles[item.mode]} · {formatDate(item.created_at)} · {item.source_name}</p>
            </div>
            <Progress project={item} />
            <div className="prod-pending">
              <Link href={href + '&status=open'}>待标注 {counts.open}</Link>
              <Link href={href + '&status=pending'}>待复核 {counts.pending}</Link>
              {counts.blocked > 0 && <Link href={href + '&status=blocked'}>质检异常 {counts.blocked}</Link>}
            </div>
            <Link href={href + '&status=' + action[0]} className="ops-button">{action[1]}<ArrowRight size={14} aria-hidden="true" /></Link>
          </article>;
        })}
      </div>
      <Pager offset={offset} next={list.data.next_offset} setOffset={setOffset} />
    </div> : !importing && <Empty title="当前工作区还没有项目" />)}
  </section>;
}

function Progress({ project }: { project: TrainingProject }) {
  const counts = project.counts;
  return <div className="prod-progress">
    <span>已处理 {counts.approved + counts.excluded} / {counts.total}</span>
    <progress max={counts.total} value={counts.approved + counts.excluded} aria-label={project.name + ' 处理进度'} />
  </div>;
}

function ImportProject({ workspace, initialAsset, onClose, canClose }: {
  workspace: Workspace; initialAsset: string | null; onClose: () => void; canClose: boolean;
}) {
  const router = useRouter();
  const client = useQueryClient();
  const [asset, setAsset] = useState(initialAsset ?? '');
  const [choosing, setChoosing] = useState(false);
  const choices = useAssetChoices(workspace.id, choosing);
  const base = '/workspaces/' + workspace.id + '/assets';
  const upload = useMutation({
    mutationFn: (file: File) => {
      if (file.size > 32 * 1024 ** 2) throw new Error('文件超过 32 MiB，请拆分后上传。');
      if (!/\.(csv|tsv|jsonl|ndjson|parquet|txt|md|markdown)$/i.test(file.name)) {
        throw new Error('请选择问答表或文本。文档或图片可先提取文字，再从资产库导入。');
      }
      return uploadAsset(base, file);
    },
    onSuccess: item => {
      setAsset(item.id);
      void client.invalidateQueries({ queryKey: [workspace.id, 'assets'] });
      void client.invalidateQueries({ queryKey: [workspace.id, 'overview'] });
    },
  });
  const source = useQuery({
    queryKey: [workspace.id, 'training-source', asset],
    queryFn: ({ signal }) => api<Source>(base + '/' + encodeURIComponent(asset), { signal }),
    enabled: !!asset,
  });
  function choose(file?: File) {
    if (file && !upload.isPending) upload.mutate(file);
  }

  return <section className="prod-panel">
    <header className="prod-split"><h2>新建项目</h2>
      {canClose && <button type="button" className="ops-link" disabled={upload.isPending} onClick={() => {
        onClose();
        if (initialAsset) router.replace(dashboardLink({ workspace: workspace.id, view: 'production' }));
      }}>取消</button>}
    </header>
    {!asset && <div className="prod-upload">
      <div className="prod-options">
        <button type="button" aria-pressed={!choosing} disabled={upload.isPending} onClick={() => setChoosing(false)}>
          <UploadCloud size={16} aria-hidden="true" />本地上传
        </button>
        <button type="button" aria-pressed={choosing} disabled={upload.isPending} onClick={() => { upload.reset(); setChoosing(true); }}>
          <FolderOpen size={16} aria-hidden="true" />从资产库选择
        </button>
      </div>
      {choosing ? <div className="prod-choose">
        <FieldSelect searchable label="选择已有文件" loading={choices.loading} value={null} placeholder="搜索问答表或文本"
          options={(choices.items ?? []).filter(item => item.size_bytes <= 32 * 1024 ** 2 &&
            /\.(csv|tsv|jsonl|ndjson|parquet|txt|md|markdown)$/i.test(item.name))
            .map(item => ({ id: item.id, label: item.name, detail: sizeLabel(item.size_bytes) + ' · ' + formatDate(item.created_at) }))}
          onChange={setAsset} onOpenChange={choices.setOpen} />
        <ErrorNotice error={choices.error} />
      </div> : <label className="prod-drop" onDragOver={event => event.preventDefault()}
        onDrop={event => { event.preventDefault(); choose(event.dataTransfer.files[0]); }}>
        <input type="file" aria-label="上传原料文件" accept=".csv,.tsv,.jsonl,.ndjson,.parquet,.txt,.md,.markdown"
          disabled={upload.isPending} onChange={event => { choose(event.target.files?.[0]); event.target.value = ''; }} />
        <UploadCloud size={30} strokeWidth={1.6} aria-hidden="true" />
        <strong>{upload.isPending ? '上传中…' : '点击选择或拖入文件，上传到工作区'}</strong>
        <span>CSV、TSV、JSONL、Parquet、TXT 或 Markdown</span>
      </label>}
      <div className="prod-split">
        <span>每个项目最多 10,000 条样本，原料文件不超过 32 MiB。</span>
        <a className="ops-link" href={'data:text/csv;charset=utf-8,' + encodeURIComponent(template)} download="问答模板.csv">
          <Download size={14} aria-hidden="true" />下载 CSV 模板
        </a>
      </div>
      <ErrorNotice error={upload.error} />
    </div>}
    {asset && <>
      <div className="prod-source">
        <FileText aria-hidden="true" size={18} />
        {source.data && <span>{source.data.name} · {sizeLabel(source.data.size_bytes)}
          {source.data.metadata.rows != null && ' · ' + source.data.metadata.rows.toLocaleString('zh-CN') + ' 行'}</span>}
        {source.isPending && <Busy />}
        <button className="ops-link" type="button" onClick={() => { upload.reset(); setAsset(''); }}>更换文件</button>
      </div>
      <ErrorNotice error={source.error} retry={() => void source.refetch()} />
      {source.data && <Mapping key={asset} workspace={workspace} source={source.data} onCreated={onClose} />}
    </>}
  </section>;
}

function Mapping({ workspace, source, onCreated }: { workspace: Workspace; source: Source; onCreated: () => void }) {
  const router = useRouter();
  const client = useQueryClient();
  const text = ['text/plain', 'text/markdown'].includes(source.media_type);
  const columns = (source.metadata.columns ?? []).filter(name => !!name && name.length <= 200);
  const [prompt, setPrompt] = useState(text ? 'prompt' : columns.find(name => /^(question|prompt|instruction|问题|提问|指令|问)$/i.test(name.trim())) ?? '');
  const [answer, setAnswer] = useState(text ? 'answer' : columns.find(name => /^(answer|response|output|completion|回答|答案|参考答案|答)$/i.test(name.trim())) ?? '');
  const [mode, setMode] = useState('personal');
  const preview = useQuery({
    queryKey: [workspace.id, 'preview', source.id],
    queryFn: ({ signal }) => api<AssetPreview>('/workspaces/' + workspace.id + '/assets/' + source.id + '/preview', { signal }),
    enabled: text || !!columns.length,
  });
  const create = useMutation({
    mutationFn: (name: string) => api<TrainingProject>(trainingPath(workspace), post({
      name, mode, source_asset_id: source.id, prompt_column: prompt, answer_column: answer,
    })),
    onSuccess: item => {
      void client.invalidateQueries({ queryKey: [workspace.id, 'training-projects'] });
      client.setQueryData([workspace.id, 'training-projects', item.id], item);
      router.push(dashboardLink({ workspace: workspace.id, view: 'production', project: item.id }));
      onCreated();
    },
  });
  if (!text && source.kind !== 'table') return <p className="ops-status-notice">
    这个文件需要先转换为问答表或文本。
    {workspace.menus.includes('jobs') && <Link className="ops-link"
      href={dashboardLink({ workspace: workspace.id, view: 'jobs', asset: source.id })}>前往处理任务</Link>}
  </p>;
  if (!text && (columns.length < 2 || !source.metadata.rows || source.metadata.rows > 10000)) {
    return <p className="ops-status-notice">请选择包含问题列和答案列、1 至 10,000 条记录的表格。</p>;
  }
  const fields = columns.map(id => ({ id, label: id }));
  const data = preview.data?.data;
  return <div className="prod-mapping">
    <form className="ops-form" onSubmit={event => {
      event.preventDefault();
      const name = String(new FormData(event.currentTarget).get('name')).trim();
      if (name && prompt && answer && !create.isPending) create.mutate(name);
    }}>
      <label>项目名称<input name="name" required maxLength={80} pattern=".*\S.*"
        defaultValue={source.name.replace(/\.[^.]+$/, '').slice(0, 80)} /></label>
      {!text && <div className="ops-form-grid">
        <FieldSelect label="问题列" required searchable={columns.length > 7} value={prompt || null} options={fields}
          onChange={value => { setPrompt(value); if (value === answer) setAnswer(''); }} />
        <FieldSelect label="答案列" required searchable={columns.length > 7} value={answer || null} options={fields}
          onChange={value => { setAnswer(value); if (value === prompt) setPrompt(''); }} />
      </div>}
      <FieldSelect label="复核方式" value={mode} options={[
        { id: 'personal', label: '个人 · 可以自己复核' },
        { id: 'team', label: '团队 · 由其他成员复核' },
      ]} onChange={setMode} />
      <ErrorNotice error={create.error} />
      <button className="ops-button ops-primary ops-fit" disabled={!prompt || !answer || create.isPending} type="submit">
        {create.isPending ? '正在检查样本…' : '创建项目'}<ArrowRight size={15} aria-hidden="true" />
      </button>
    </form>
    <section className="prod-example">
      <h3>{text ? '文本预览' : '首条样本预览'}</h3>
      {preview.isPending && <Busy />}
      <ErrorNotice error={preview.error} retry={() => void preview.refetch()} />
      {data && (text ? <><p>{data.text?.slice(0, 400)}</p><small>按空行分段，原文作为参考答案。创建后可为每一段补写问题。</small></> :
        [prompt, answer].map((name, index) => {
          const column = data.columns?.indexOf(name) ?? -1;
          return <div key={index}><small>{index ? '参考答案' : '问题'}</small>
            <p>{!name ? '请选择字段' : column < 0 ? '此列暂不可预览' : String(data.rows?.[0]?.[column] ?? '') || '空'}</p>
          </div>;
        }))}
    </section>
  </div>;
}

function Project({ workspace, username, project, initialFilter }: {
  workspace: Workspace; username: string; project: TrainingProject; initialFilter: string;
}) {
  const client = useQueryClient();
  const [deliver, setDeliver] = useState(initialFilter === 'release');
  const counts = project.counts;
  return <>
    <header className="prod-heading">
      <div><h1>{project.name}</h1>
        <p>{titles[project.mode]} · <Link href={dashboardLink({ workspace: workspace.id, view: 'assets', asset: project.source_asset_id })}>
          {project.source_name}
        </Link></p>
      </div>
      <Progress project={project} />
    </header>
    <div className="prod-split prod-toolbar">
      <nav className="prod-options" aria-label="项目操作">
        <button type="button" aria-pressed={!deliver} onClick={() => setDeliver(false)}>样本标注</button>
        <button type="button" aria-pressed={deliver} onClick={() => setDeliver(true)}>版本交付</button>
      </nav>
      <div className="prod-counts">
        <span>待标注 {counts.open}</span><span>待复核 {counts.pending}</span>
        <span>已通过 {counts.approved}</span><span>已排除 {counts.excluded}</span>
      </div>
    </div>
    <div hidden={deliver}>
      <SampleReview workspace={workspace} username={username} project={project} initialFilter={initialFilter}
        onChange={() => void client.invalidateQueries({ queryKey: [workspace.id, 'training-projects'] })} />
    </div>
    {deliver && <Releases workspace={workspace} project={project} returnToSamples={() => setDeliver(false)} />}
  </>;
}

function Releases({ workspace, project, returnToSamples }: {
  workspace: Workspace; project: TrainingProject; returnToSamples: () => void;
}) {
  const client = useQueryClient();
  const [offset, setOffset] = useState(0);
  const path = trainingPath(workspace) + '/' + project.id + '/releases';
  const key = [workspace.id, 'training-releases', project.id];
  const versions = useQuery({
    queryKey: [...key, offset],
    queryFn: ({ signal }) => api<Page<TrainingRelease>>(path + '?offset=' + offset, { signal }),
  });
  const release = useMutation({
    mutationFn: (percent: number) => api<TrainingRelease>(path, post({ eval_percent: percent })),
    onSuccess: () => {
      setOffset(0);
      void client.invalidateQueries({ queryKey: key });
      void client.invalidateQueries({ queryKey: [workspace.id, 'assets'] });
      void client.invalidateQueries({ queryKey: [workspace.id, 'overview'] });
    },
  });
  const counts = project.counts;
  const latest = versions.data?.items[0];
  const remaining = counts.open + counts.pending;
  const ready = remaining === 0 && counts.approved_originals >= 2;
  const downloads = [
    { key: 'train', label: '下载训练集' },
    { key: 'eval', label: '下载评测集' },
    { key: 'manifest', label: '交付清单' },
  ] as const;

  return <>
    {workspace.role !== 'viewer' && versions.data && <section className="prod-panel">
      <h2>交付检查</h2>
      {!ready ? <div className="prod-split ops-status-notice">
        <span>{remaining ? '还需处理 ' + remaining + ' 条样本。' : '至少需要两条通过复核的独立原题。'}
          {counts.blocked > 0 && '其中 ' + counts.blocked + ' 条需要修正或排除。'}</span>
        <button type="button" className="ops-link" onClick={returnToSamples}>返回标注<ArrowRight size={14} aria-hidden="true" /></button>
      </div> : <>
        <p className="prod-pass"><FileCheck2 size={17} aria-hidden="true" />
          {counts.approved} 条通过复核，包含 {counts.approved_originals} 条独立原题。{counts.excluded} 条已排除。
        </p>
        <form className="ops-form prod-release" onSubmit={event => {
          event.preventDefault();
          if (!release.isPending) release.mutate(latest?.eval_percent ?? Number(new FormData(event.currentTarget).get('percent')));
        }}>
          <label>目标评测比例（%）<input type="number" name="percent" min={1} max={50} step={1} required
            readOnly={!!latest} defaultValue={latest?.eval_percent ?? 20} /></label>
          <p>按原题分组，变体跟随原题。首次交付后锁定评测比例和已有分组，实际条数占比可能有差异。</p>
          <button type="submit" className="ops-button ops-primary" disabled={release.isPending}>
            {release.isPending ? '正在生成…' : '生成交付版本'}
          </button>
        </form>
        <ErrorNotice error={release.error} />
        {release.data && <p role="status" className="prod-pass">v{release.data.version} 已可下载。样本未变更时复用已有版本。</p>}
      </>}
    </section>}
    <section className="prod-panel">
      <h2>交付记录</h2>
      <p className="ops-muted">训练集采用 SFT 对话 JSONL，评测集为问答 JSONL。清单记录来源、复核人、分组和文件校验值。</p>
      {versions.isPending && <Busy />}
      <ErrorNotice error={versions.error} retry={() => void versions.refetch()} />
      {versions.data?.items.length === 0 && <Empty title="尚未生成交付版本" />}
      {versions.data?.items.map(item => <article className="prod-version" key={item.id}>
        <div>
          <h3>v{item.version} <span>{formatDate(item.created_at)} · {item.created_by}</span></h3>
          <p>训练 {item.train_count} · 评测 {item.eval_count} · 排除 {item.excluded_count}</p>
        </div>
        <div className="ops-actions">{downloads.map(file => <a key={file.key} className="ops-button"
          href={apiRoot + '/workspaces/' + workspace.id + '/assets/' + item[file.key].id + '/content'}
          download={item[file.key].name} title={item[file.key].name + ' · ' + sizeLabel(item[file.key].size_bytes)}>
          <Download size={14} aria-hidden="true" />{file.label}
        </a>)}</div>
      </article>)}
      {versions.data && <Pager offset={offset} next={versions.data.next_offset} setOffset={setOffset} />}
    </section>
  </>;
}
