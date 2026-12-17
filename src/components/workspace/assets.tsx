'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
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
  Sparkles,
  UploadCloud,
} from 'lucide-react';
import { type FormEvent, useEffect, useRef, useState } from 'react';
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
  uploadAsset,
  type Workspace,
} from './api';
import { dashboardLink, canOpenView } from './navigation';
import { AssetViewer } from './asset-viewer';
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
  kind?: 'source_ingestion' | 'annotation_export' | 'training_release';
};

export function Assets({ workspace, assetId }: { workspace: Workspace; assetId: string | null }) {
  const router = useRouter();
  const client = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const [offset, setOffset] = useState(0);
  const [file, setFile] = useState<File>();
  const path = '/workspaces/' + workspace.id + '/assets';
  const selected = assetId;
  const files = useQuery({
    queryKey: [workspace.id, 'assets', offset],
    queryFn: () => api<Page<Asset>>(path + '?offset=' + offset),
  });
  const upload = useMutation({
    mutationFn: (input: File) => uploadAsset(path, input),
    onSuccess: (item) => {
      setOffset(0);
      router.replace(link(item.id));
      if (input.current) input.current.value = '';
      setFile(undefined);
      void client.invalidateQueries({ queryKey: [workspace.id, 'assets'] });
      void client.invalidateQueries({ queryKey: [workspace.id, 'overview'] });
    },
  });
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (file) upload.mutate(file);
  }

  function link(id: string) {
    return dashboardLink({ workspace: workspace.id, view: 'assets', asset: id });
  }

  const uploadPanel = workspace.role !== 'viewer' && (
    <Panel title="导入文件">
      <form className="ops-upload" onSubmit={submit}>
        <div className="ops-upload-icon">
          <UploadCloud size={22} aria-hidden="true" />
        </div>
        <div className="ops-upload-body">
          <label htmlFor="asset-file">选择本地文件</label>
          <p>可上传表格、文档、图片、音视频等文件。普通文件最大 32 MiB。</p>
          <input
            ref={input}
            id="asset-file"
            type="file"
            required
            onChange={(event) => {
              setFile(event.target.files?.[0]);
              upload.reset();
            }}
          />
        </div>
        <button className="ops-button ops-primary" disabled={!file || upload.isPending} type="submit">
          {upload.isPending ? '正在上传' : '上传文件'}
        </button>
      </form>
      <ErrorNotice error={upload.error} />
    </Panel>
  );

  return (
    <div className="ops-stack asset-library">
      {selected ? <Detail key={selected} workspace={workspace} path={path} id={selected} link={link} /> : uploadPanel}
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
      {selected && uploadPanel}
    </div>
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
  const quick =
    asset.data && factory
      ? optionsFor(asset.data).filter(
          (recipe) =>
            available.includes(recipe) || (recipe === 'table.workflow' && available.includes('table.xlsx_to_csv')),
        )
      : [];
  const actions: Record<string, string> = {
    'image.ocr': '识别文字',
    'image.convert': '转换图片',
    'document.extract': '提取文字',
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
          <div className="ops-actions asset-quick">
            {factory && (
              <Link
                className="ops-button ops-primary"
                href={dashboardLink({ workspace: workspace.id, view: 'factory', asset: id })}
              >
                <Sparkles size={15} />
                交给 Agent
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
          <AssetViewer asset={asset.data} path={target} onSheet={setSheet} />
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
