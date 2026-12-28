'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Archive,
  ArrowLeft,
  AudioLines,
  Download,
  File,
  FileBraces,
  FileImage,
  FileSpreadsheet,
  FileText,
  Film,
  FolderOpen,
  Sparkles,
  Upload,
  UploadCloud,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
  api,
  apiRoot,
  type Asset,
  type AssetPreview,
  canTrain,
  canIndex,
  formatDate,
  kindNames,
  optionsFor,
  type Page,
  sizeLabel,
  post,
  type Workspace,
} from './api';
import { dashboardLink, canOpenView } from './navigation';
import { AssetViewer } from './asset-viewer';
import { MaterialShares } from './material-shares';
import { TableWorkbench } from './workbench';
import type { Operator } from './operators';
import { Busy, Empty, ErrorNotice, Pager, Panel } from './shared';

const fileIcons: Record<string, typeof FileText> = {
  text: FileText,
  document: FileText,
  image: FileImage,
  table: FileSpreadsheet,
  json: FileBraces,
  audio: AudioLines,
  video: Film,
  archive: Archive,
};

function FileIcon({ asset }: { asset: Asset }) {
  const Icon = asset.metadata?.format === 'xlsx' ? FileSpreadsheet : (fileIcons[asset.kind] ?? File);
  return (
    <span className={'asset-kind ' + asset.kind}>
      <Icon size={17} aria-hidden="true" />
    </span>
  );
}

type Related = {
  id: string;
  name: string;
  job_id: string | null;
  kind?: 'source_ingestion' | 'annotation_export' | 'training_release' | 'archive_member';
};

export function Assets({ workspace, assetId }: { workspace: Workspace; assetId: string | null }) {
  const router = useRouter();
  const client = useQueryClient();
  const [offset, setOffset] = useState(0);
  const path = '/workspaces/' + workspace.id + '/assets';
  const selected = assetId;
  const index = useSearchParams().get('member');
  const member =
    selected && index && /^\d{1,9}$/.test(index)
      ? path + '/' + encodeURIComponent(selected) + '/members/' + index
      : null;
  const files = useQuery({
    queryKey: [workspace.id, 'assets', offset],
    queryFn: () => api<Page<Asset>>(path + '?offset=' + offset),
  });
  function openFile(file: Asset, view: 'assets' | 'factory' = 'assets') {
    setOffset(0);
    router.push(dashboardLink({ workspace: workspace.id, view, asset: file.id }));
    void client.invalidateQueries({ queryKey: [workspace.id, 'assets'] });
    void client.invalidateQueries({ queryKey: [workspace.id, 'overview'] });
    if (selected) void client.invalidateQueries({ queryKey: [workspace.id, 'lineage', selected] });
  }

  function link(id: string) {
    return dashboardLink({ workspace: workspace.id, view: 'assets', asset: id });
  }

  const uploadPanel = workspace.role !== 'viewer' && <FileDrop path={path} onUpload={openFile} />;

  return (
    <div className="ops-stack asset-library">
      {member && selected && (
        <ArchiveMember key={member} workspace={workspace} path={member} back={link(selected)} onImport={openFile} />
      )}
      {selected ? (
        <div hidden={!!member}>
          <Detail key={selected} workspace={workspace} path={path} id={selected} link={link} />
        </div>
      ) : (
        uploadPanel
      )}
      {!member && <MaterialShares workspace={workspace} kind="document" />}
      <Panel title="工作区文件">
        {files.isPending && <Busy />}
        <ErrorNotice error={files.error} retry={() => void files.refetch()} />
        {files.data?.items.length === 0 && (
          <Empty title="还没有文件">{workspace.role !== 'viewer' && '上传文件后即可在这里预览。'}</Empty>
        )}
        {!!files.data?.items.length && (
          <div className="ops-table-wrap">
            <table className="ops-table ops-file-table">
              <thead>
                <tr>
                  <th>文件名</th>
                  <th>类型</th>
                  <th>大小</th>
                  <th>时间</th>
                </tr>
              </thead>
              <tbody>
                {files.data.items.map((item) => (
                  <tr key={item.id} className={item.id === selected ? 'ops-active-row' : undefined}>
                    <td>
                      <Link className="ops-link ops-file-name" href={link(item.id)}>
                        <FileIcon asset={item} />
                        <span>{item.name}</span>
                      </Link>
                    </td>
                    <td>{kindNames[item.kind] ?? item.kind}</td>
                    <td>{sizeLabel(item.size_bytes)}</td>
                    <td>{formatDate(item.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {files.data && <Pager offset={offset} next={files.data.next_offset} setOffset={setOffset} />}
      </Panel>
      {selected && !member && uploadPanel}
    </div>
  );
}

function FileDrop({ path, onUpload }: { path: string; onUpload: (file: Asset) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [file, setFile] = useState<File>();
  const [warning, setWarning] = useState('');
  const [progress, setProgress] = useState(0);
  const request = useRef<XMLHttpRequest | null>(null);
  const upload = useMutation({
    mutationFn: (source: File) =>
      new Promise<Asset>((resolve, reject) => {
        // XMLHttpRequest exposes bytes sent to the server for the progress bar.
        const xhr = new XMLHttpRequest();
        request.current = xhr;
        setProgress(0);
        xhr.open('POST', apiRoot + path + '?name=' + encodeURIComponent(source.name));
        xhr.responseType = 'json';
        xhr.setRequestHeader('X-DataOps-Request', '1');
        xhr.upload.onprogress = (event) => {
          if (event.lengthComputable) setProgress(Math.floor((event.loaded * 100) / event.total));
        };
        xhr.onload = () => {
          const result: Asset & { message?: string; code?: string } = xhr.response;
          if (xhr.status === 201 && result?.id) return resolve(result);
          if (xhr.status === 401) window.dispatchEvent(new Event('dataops-session-expired'));
          if (result?.code === 'menu_forbidden' || result?.code === 'workspace_not_found')
            window.dispatchEvent(new Event('dataops-scope-changed'));
          reject(
            new Error(result?.message ?? (xhr.status === 413 ? '文件超过上传大小限制。' : '上传失败，请稍后重试。')),
          );
        };
        xhr.onerror = () => reject(new Error('上传中断，请检查网络后重试。'));
        xhr.onabort = () => reject(new Error('上传已取消，可以重新上传或更换文件。'));
        xhr.onloadend = () => {
          request.current = null;
        };
        xhr.send(source);
      }),
  });
  function choose(files?: FileList | null) {
    if (upload.isPending) return;
    upload.reset();
    const candidate = files?.[0];
    const error =
      files && files.length > 1 ? '请每次拖入一个文件。' : candidate?.size === 0 ? '请选取有内容的文件。' : '';
    setWarning(error);
    setFile(error ? undefined : candidate);
    if (input.current) input.current.value = '';
  }

  return (
    <section aria-label="导入文件">
      <input
        hidden
        ref={input}
        id="asset-file"
        type="file"
        aria-label="选择本地文件"
        disabled={upload.isPending}
        onChange={(event) => choose(event.target.files)}
      />
      <div
        className={'asset-drop' + (dragging ? ' is-dragging' : '')}
        onDragOver={(event) => {
          event.preventDefault();
          if (!upload.isPending && event.dataTransfer.types.includes('Files')) setDragging(true);
        }}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false);
        }}
        onDrop={(event) => {
          event.preventDefault();
          setDragging(false);
          if (event.dataTransfer.files.length) choose(event.dataTransfer.files);
        }}
      >
        <button
          type="button"
          className="asset-select"
          disabled={upload.isPending}
          aria-label={file ? '更换文件' : '选择文件'}
          onClick={() => input.current?.click()}
        >
          <span className="asset-drop-icon">
            {file ? <FileText size={23} aria-hidden="true" /> : <UploadCloud size={25} aria-hidden="true" />}
          </span>
          <span className="asset-drop-label">
            <strong>{dragging ? '松开以选择文件' : file ? file.name : '拖放文件到这里，或点击选择'}</strong>
            <span>
              {file
                ? sizeLabel(file.size) + (upload.isPending ? '' : ' · 点击更换文件')
                : '表格、文档、图片、压缩包等单个最大 32 MiB，音视频最大 256 MiB'}
            </span>
          </span>
          {!file && (
            <span className="ops-button ops-primary">
              <FolderOpen size={16} aria-hidden="true" />
              选择文件
            </span>
          )}
        </button>
        {file &&
          (upload.isPending ? (
            <div className="ops-actions asset-transfer" role="status">
              <span>{progress === 100 ? '正在校验文件…' : '正在上传 ' + progress + '%'}</span>
              <progress aria-label="上传进度" value={progress} max={100} />
              {progress < 100 && (
                <button type="button" className="ops-link" onClick={() => request.current?.abort()}>
                  取消
                </button>
              )}
            </div>
          ) : (
            <div className="ops-actions">
              <button
                type="button"
                className="ops-button ops-icon"
                aria-label="移除已选文件"
                onClick={() => choose()}
              >
                <X size={16} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="ops-button ops-primary"
                onClick={() =>
                  upload.mutate(file, {
                    onSuccess: (item) => {
                      setFile(undefined);
                      onUpload(item);
                    },
                  })
                }
              >
                <Upload size={16} aria-hidden="true" />
                上传文件
              </button>
            </div>
          ))}
      </div>
      {warning && (
        <p role="alert" className="ops-error">
          {warning}
        </p>
      )}
      <ErrorNotice error={upload.error} />
    </section>
  );
}

function ArchiveMember({
  workspace,
  path,
  back,
  onImport,
}: {
  workspace: Workspace;
  path: string;
  back: string;
  onImport: (file: Asset, view: 'assets' | 'factory') => void;
}) {
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, [path]);
  const file = useQuery({
    queryKey: ['archive-member', path],
    queryFn: ({ signal }) => api<Asset & { archive_path: string }>(path, { signal }),
    retry: false,
  });
  const save = useMutation({
    mutationFn: () => api<Asset>(path + '/import', post()),
  });
  const open = (view: 'assets' | 'factory') => save.mutate(undefined, { onSuccess: (item) => onImport(item, view) });
  return (
    <section className="asset-detail asset-member" aria-label="压缩包中的文件">
      <Link className="ops-link" href={back} replace>
        <ArrowLeft size={15} aria-hidden="true" />
        返回压缩包
      </Link>
      {file.isPending && <Busy label="正在读取压缩包中的文件…" />}
      <ErrorNotice error={file.error} retry={() => void file.refetch()} />
      {file.data && (
        <>
          <header className="asset-heading">
            <FileIcon asset={file.data} />
            <div>
              <h1>{file.data.name}</h1>
              <p>
                {kindNames[file.data.kind] ?? '文件'} · {sizeLabel(file.data.size_bytes)} · {file.data.archive_path}
              </p>
            </div>
          </header>
          {workspace.role !== 'viewer' && (
            <div className="ops-actions asset-quick">
              <button className="ops-button ops-primary" disabled={save.isPending} onClick={() => open('assets')}>
                <FolderOpen size={16} aria-hidden="true" />
                转存并加工
              </button>
              {canOpenView(workspace, 'factory') && file.data.kind !== 'archive' && (
                <button className="ops-button" disabled={save.isPending} onClick={() => open('factory')}>
                  <Sparkles size={16} aria-hidden="true" />
                  转存并交给 Agent
                </button>
              )}
              <span role="status">
                {save.isPending ? '正在转存…' : '预览不会新增文件。转存只保存这一份到工作区。'}
              </span>
            </div>
          )}
          <ErrorNotice error={save.error} />
          <AssetViewer asset={file.data} path={path} />
        </>
      )}
    </section>
  );
}

function Detail({
  workspace,
  path,
  id,
  link,
}: {
  workspace: Workspace;
  path: string;
  id: string;
  link: (id: string) => string;
}) {
  const target = path + '/' + encodeURIComponent(id);
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, [id]);
  const asset = useQuery({ queryKey: [workspace.id, 'asset', id], queryFn: () => api<Asset>(target) });
  const [sheet, setSheet] = useState('');
  const writable = workspace.role !== 'viewer';
  const canExecute = writable && workspace.menus.includes('jobs');
  const catalog = useQuery({
    queryKey: [workspace.id, 'job-operators', id, workspace.role, workspace.menus],
    enabled: canExecute && !!asset.data,
    queryFn: ({ signal }) =>
      api<{ items: Operator[] }>('/workspaces/' + workspace.id + '/operators?asset_id=' + encodeURIComponent(id), {
        signal,
      }),
  });
  const available = catalog.data?.items.filter((op) => op.can_execute).map((op) => op.id) ?? [];
  const factory = canOpenView(workspace, 'factory');
  const workbench = useSearchParams().has('workbench');
  const quick =
    asset.data && factory
      ? optionsFor(asset.data).filter(
          (recipe) =>
            available.includes(recipe) || (recipe === 'table.workflow' && available.includes('table.xlsx_to_csv')),
        )
      : [];
  const actions: Record<string, string> = {
    'image.ocr': '高精度 OCR',
    'image.convert': '转换图片',
    'document.extract': '提取文字',
    'text.clean': '清洗文本',
    'table.workflow': '表格清洗',
    'table.profile': '字段画像',
    'table.xlsx_to_csv': '转为 CSV',
    'media.transcribe': '语音转写',
  };
  const lineage = useQuery({
    queryKey: [workspace.id, 'lineage', id],
    enabled: !!asset.data,
    queryFn: () => api<{ upstream: Related[]; downstream: Related[] }>(target + '/lineage'),
  });
  return (
    <section className="asset-detail">
      <Link
        className="ops-link"
        aria-label="关闭文件详情"
        href={dashboardLink({ workspace: workspace.id, view: 'assets' })}
      >
        <ArrowLeft size={15} />
        返回文件列表
      </Link>
      {asset.isPending && <Busy />}
      <ErrorNotice error={asset.error} retry={() => void asset.refetch()} />
      {asset.data && (
        <>
          <header className="asset-heading">
            <FileIcon asset={asset.data} />
            <div>
              <h1>{asset.data.name}</h1>
              <p>
                {kindNames[asset.data.kind] ?? '文件'} · {sizeLabel(asset.data.size_bytes)} ·{' '}
                {formatDate(asset.data.created_at)}
              </p>
            </div>
            <a className="ops-button" href={apiRoot + target + '/content'}>
              <Download size={15} aria-hidden="true" />
              下载文件
            </a>
          </header>
          {asset.data.kind === 'table' && factory && writable && <TableWorkbench workspace={workspace.id} asset={id} />}
          {workbench && (!factory || !writable) && <p className="ops-error" role="alert">你没有此工作台的访问权限。</p>}
          <div className="ops-actions asset-quick">
            {canOpenView(workspace, 'assistant') && (
              <Link className="ops-button ops-primary" href={dashboardLink({workspace:workspace.id,view:'assistant',asset:id})}>
                <Sparkles size={15} /> 用 AI 问答处理
              </Link>
            )}
            {factory && (
              <Link
                className="ops-button ops-primary"
                href={dashboardLink({ workspace: workspace.id, view: 'factory', asset: id })}
              >
                <Sparkles size={15} />
                交给 Agent
              </Link>
            )}
            {writable && /\.(csv|tsv|xlsx)$/i.test(asset.data.name) && canOpenView(workspace, 'chatbi') && (
              <Link className="ops-button" href={dashboardLink({ workspace: workspace.id, view: 'chatbi', asset: id })}>
                用 ChatBI 分析
              </Link>
            )}
            {writable && asset.data.media_type === 'video/mp4' && canOpenView(workspace, 'chat') && (
              <Link className="ops-button" href={dashboardLink({ workspace: workspace.id, view: 'chat', asset: id })}>
                <Film size={15} /> 在对话中剪辑
              </Link>
            )}
            {writable && asset.data.media_type === 'video/mp4' && canOpenView(workspace, 'video') && (
              <Link className="ops-button" href={dashboardLink({ workspace: workspace.id, view: 'video', asset: id })}>
                导入视频知识库
              </Link>
            )}
            {asset.data.kind === 'video' && (
              <Link className="ops-button" href={`/subtitles?workspace=${workspace.id}&video=${id}`}>
                <Film size={15} /> 视频字幕
              </Link>
            )}
            {quick.map((recipe) => (
              <Link
                className="ops-button"
                key={recipe}
                href={dashboardLink({
                  workspace: workspace.id,
                  view: 'factory',
                  asset: id,
                  recipe,
                  sheet: recipe.startsWith('table.') ? sheet : undefined,
                })}
              >
                {actions[recipe]}
              </Link>
            ))}
            {writable && canOpenView(workspace, 'production') && canTrain(asset.data) && (
              <Link
                className="ops-button"
                href={dashboardLink({ workspace: workspace.id, view: 'production', asset: id })}
              >
                制作训练集
              </Link>
            )}
            {writable && canOpenView(workspace, 'knowledge') && canIndex(asset.data) && (
              <Link
                className="ops-button"
                href={dashboardLink({ workspace: workspace.id, view: 'knowledge', asset: id })}
              >
                加入知识库
              </Link>
            )}
            {canExecute && available.length > 0 && (
              <Link className="ops-button" href={dashboardLink({ workspace: workspace.id, view: 'jobs', asset: id })}>
                新建处理任务
              </Link>
            )}
          </div>
          <ErrorNotice error={catalog.error} retry={() => void catalog.refetch()} />
          <AssetViewer asset={asset.data} path={target} onSheet={setSheet} archiveLink={link(id)} />
          <details className="asset-info">
            <summary>文件信息与数据血缘</summary>
            <p>类型　{asset.data.media_type}</p>
            <p>
              SHA-256　<code>{asset.data.sha256}</code>
            </p>
            <h3 className="ops-subtitle">数据血缘</h3>
            <ErrorNotice error={lineage.error} retry={() => void lineage.refetch()} />
            {lineage.data && (
              <div className="ops-lineage">
                {(['upstream', 'downstream'] as const).map((direction) => (
                  <div key={direction}>
                    <strong>{direction === 'upstream' ? '来源' : '处理产物'}</strong>
                    {lineage.data[direction].length === 0 && <p className="ops-muted">暂无记录</p>}
                    {lineage.data[direction].map((item) => (
                      <Link key={item.id + (item.job_id ?? item.kind)} href={link(item.id)} className="ops-link">
                        {item.name}
                        {item.kind && (
                          <span className="ops-row-note">
                            {item.kind === 'source_ingestion'
                              ? '来源快照'
                              : item.kind === 'training_release'
                                ? '问答交付'
                                : item.kind === 'archive_member'
                                  ? '压缩包成员'
                                  : '标注导出'}
                          </span>
                        )}
                      </Link>
                    ))}
                  </div>
                ))}
              </div>
            )}
          </details>
        </>
      )}
    </section>
  );
}

export function Preview({ data, offset }: { data: AssetPreview; offset?: number }) {
  if (data.data.columns && data.data.rows) {
    return (
      <>
        <p className="ops-muted ops-preview-caption">
          共 {data.data.row_count} 行
          {offset !== undefined && data.data.rows.length > 0
            ? `，当前第 ${offset + 1} 至 ${offset + data.data.rows.length} 行`
            : data.truncated && '，展示前 100 行'}
        </p>
        <div className="ops-table-wrap ops-preview-table">
          <table className="ops-table">
            <thead>
              <tr>
                {data.data.columns.map((name, index) => (
                  <th key={index}>{name}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.data.rows.map((row, index) => (
                <tr key={index}>
                  {row.map((cell, column) => (
                    <td key={column}>
                      {cell === null ? (
                        <span className="ops-muted">空</span>
                      ) : typeof cell === 'object' ? (
                        JSON.stringify(cell)
                      ) : (
                        String(cell)
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </>
    );
  }
  if (data.data.text !== undefined)
    return (
      <>
        <pre className="ops-text-preview">{data.data.text || '文件没有可预览文字。'}</pre>
        {data.truncated && <p className="ops-muted">当前显示文件开头，请在「我的文件」中翻页查看。</p>}
      </>
    );
  return <Empty title={data.data.message ?? '请在「我的文件」中打开预览'} />;
}
