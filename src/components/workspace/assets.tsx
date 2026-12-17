'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, FileText, UploadCloud, X } from 'lucide-react';
import { FormEvent, useRef, useState } from 'react';
import { api, apiRoot, Asset, AssetPreview, formatDate, kindNames, Page, sizeLabel, uploadAsset, Workspace } from './api';
import { dashboardLink, canOpenView } from './navigation';
import { Busy, Empty, ErrorNotice, Pager, Panel } from './shared';

type Related = { id: string; name: string; job_id: string | null; kind?: 'source_ingestion' | 'annotation_export' | 'training_release' };

export function Assets({ workspace, assetId }: { workspace: Workspace; assetId: string | null }) {
  const router = useRouter();
  const client = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const [offset, setOffset] = useState(0);
  const [file, setFile] = useState<File>();
  const path = '/workspaces/' + workspace.id + '/assets';
  const selected = assetId;
  const files = useQuery({ queryKey: [workspace.id, 'assets', offset], queryFn: () => api<Page<Asset>>(path + '?offset=' + offset) });
  const upload = useMutation({
    mutationFn: (input: File) => uploadAsset(path, input),
    onSuccess: item => {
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
    return '/dashboard?' + new URLSearchParams({ view: 'assets', asset: id, workspace: workspace.id }).toString();
  }

  return <div className="ops-stack">
    {workspace.role !== 'viewer' && <Panel title="导入文件">
      <form className="ops-upload" onSubmit={submit}>
        <div className="ops-upload-icon"><UploadCloud size={22} aria-hidden="true" /></div>
        <div className="ops-upload-body">
          <label htmlFor="asset-file">选择本地文件</label>
          <p>CSV、TSV、JSONL、Parquet、文档、文本或图片。单个文件最多 32 MiB。</p>
          <input ref={input} id="asset-file" type="file" required
            accept=".csv,.tsv,.parquet,.jsonl,.ndjson,.txt,.md,.json,.pdf,.docx,.pptx,.xlsx,.png,.jpg,.jpeg,.webp"
            onChange={event => { setFile(event.target.files?.[0]); upload.reset(); }} />
        </div>
        <button className="ops-button ops-primary" disabled={!file || upload.isPending} type="submit">
          {upload.isPending ? '正在上传' : '上传文件'}
        </button>
      </form>
      <ErrorNotice error={upload.error} />
    </Panel>}
    {selected && <Detail key={selected} workspace={workspace} path={path} id={selected} link={link}
      onClose={<Link className="ops-button ops-icon" aria-label="关闭文件详情"
        href={'/dashboard?view=assets&workspace=' + workspace.id}><X size={17} aria-hidden="true" /></Link>} />}
    <Panel title="工作区文件">
      {files.isPending && <Busy />}
      <ErrorNotice error={files.error} retry={() => void files.refetch()} />
      {files.data?.items.length === 0 && <Empty title="还没有文件">{workspace.role !== 'viewer' && '上传文件后即可在这里预览。'}</Empty>}
      {!!files.data?.items.length && <div className="ops-table-wrap">
        <table className="ops-table ops-file-table"><thead><tr><th>文件名</th><th>类型</th><th>大小</th><th>时间</th></tr></thead>
          <tbody>{files.data.items.map(item => <tr key={item.id} className={item.id === selected ? 'ops-active-row' : undefined}>
            <td><Link className="ops-link ops-file-name" href={link(item.id)}><FileText size={16} aria-hidden="true" />{item.name}</Link></td>
            <td>{kindNames[item.kind] ?? item.kind}</td><td>{sizeLabel(item.size_bytes)}</td><td>{formatDate(item.created_at)}</td>
          </tr>)}</tbody>
        </table>
      </div>}
      {files.data && <Pager offset={offset} next={files.data.next_offset} setOffset={setOffset} />}
    </Panel>

  </div>;
}

function Detail({ workspace, path, id, link, onClose }: {
  workspace: Workspace; path: string; id: string; link: (id: string) => string; onClose: React.ReactNode;
}) {
  const target = path + '/' + encodeURIComponent(id);
  const asset = useQuery({ queryKey: [workspace.id, 'asset', id], queryFn: () => api<Asset>(target) });
  const preview = useQuery({ queryKey: [workspace.id, 'preview', id], queryFn: () => api<AssetPreview>(target + '/preview'), enabled: !!asset.data });
  const lineage = useQuery({
    queryKey: [workspace.id, 'lineage', id], enabled: !!asset.data,
    queryFn: () => api<{ upstream: Related[]; downstream: Related[] }>(target + '/lineage'),
  });
  return <Panel title={asset.data?.name ?? '文件详情'} action={onClose}>
    {asset.isPending && <Busy />}
    <ErrorNotice error={asset.error} retry={() => void asset.refetch()} />
    {asset.data && <>
      <div className="ops-actions ops-file-actions">
        {canOpenView(workspace,'factory') && <Link className="ops-button" href={dashboardLink({workspace:workspace.id,view:'factory',asset:id})}>交给 Agent</Link>}
        {canOpenView(workspace,'production') && ['table','text'].includes(asset.data.kind) && workspace.role!=='viewer' && <Link className="ops-button" href={dashboardLink({workspace:workspace.id,view:'production',asset:id})}>制作训练集</Link>}
        {canOpenView(workspace,'knowledge') && asset.data.kind==='text' && workspace.role!=='viewer' && <Link className="ops-button" href={dashboardLink({workspace:workspace.id,view:'knowledge',asset:id})}>加入知识库</Link>}
        <a className="ops-button" href={apiRoot + target + '/content'}><Download size={16} aria-hidden="true" />下载文件</a>
        {workspace.role !== 'viewer' && workspace.menus.includes('jobs') && <Link className="ops-button ops-primary"
          href={'/dashboard?view=jobs&workspace=' + workspace.id + '&asset=' + id}>新建处理任务</Link>}
      </div>
      {preview.isPending && <Busy label="正在生成预览" />}
      <ErrorNotice error={preview.error} retry={() => void preview.refetch()} />
      {preview.data && <Preview data={preview.data} />}
      <h3 className="ops-subtitle">数据血缘</h3>
      <ErrorNotice error={lineage.error} retry={() => void lineage.refetch()} />
      {lineage.data && <div className="ops-lineage">
        {(['upstream', 'downstream'] as const).map(direction => <div key={direction}>
          <strong>{direction === 'upstream' ? '来源' : '处理产物'}</strong>
          {lineage.data[direction].length === 0 && <p className="ops-muted">暂无记录</p>}
          {lineage.data[direction].map(item => <Link key={item.id + (item.job_id ?? item.kind)} href={link(item.id)} className="ops-link">
            {item.name}{item.kind && <span className="ops-row-note">{item.kind === 'source_ingestion' ? '来源快照' : item.kind === 'training_release' ? '问答交付' : '标注导出'}</span>}
          </Link>)}
        </div>)}
      </div>}
    </>}
  </Panel>;
}

export function Preview({ data, offset }: { data: AssetPreview; offset?: number }) {
  if (data.data.columns && data.data.rows) {
    return <>
      <p className="ops-muted ops-preview-caption">共 {data.data.row_count} 行{offset !== undefined && data.data.rows.length > 0
        ? `，当前第 ${offset + 1} 至 ${offset + data.data.rows.length} 行`
        : data.truncated && '，展示前 100 行'}</p>
      <div className="ops-table-wrap ops-preview-table"><table className="ops-table">
        <thead><tr>{data.data.columns.map((name, index) => <th key={index}>{name}</th>)}</tr></thead>
        <tbody>{data.data.rows.map((row, index) => <tr key={index}>{row.map((cell, column) =>
          <td key={column}>{cell === null ? <span className="ops-muted">空</span> : typeof cell === 'object' ? JSON.stringify(cell) : String(cell)}</td>
        )}</tr>)}</tbody>
      </table></div>
    </>;
  }
  if (data.data.text !== undefined) return <><pre className="ops-text-preview">{data.data.text || '文件没有可预览文字。'}</pre>
    {data.truncated && <p className="ops-muted">仅显示文件开头，可下载查看完整内容。</p>}</>;
  return <Empty title={data.data.message ?? '此格式可下载查看'} />;
}
