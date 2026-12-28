'use client';

import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError, type Dataset, type Job, post, sizeLabel, type Version, type Workspace } from './api';
import { dashboardLink } from './navigation';
import { parseQuarkShare } from './quark-share';
import { FieldSelect } from './select';
import { Badge, Busy, Empty, ErrorNotice, Panel } from './shared';

type ShareFile = {
  id: string;
  name: string;
  path: string;
  size: number;
  media_type: string;
  downloadable: boolean;
  reason?: string;
};
type Inspection = { files: ShareFile[]; max_total_bytes: number };
type Share = NonNullable<ReturnType<typeof parseQuarkShare>>;
type Destination = 'assets' | 'dataset' | 'personal';
type ImportRequest = Share & { file_ids: string[]; destination: Destination; dataset_name?: string };
type ImportedFile = {
  name: string;
  path: string;
  size: number;
  asset_id?: string;
  status: 'imported' | 'failed';
  error?: string;
};
type ImportResult = {
  files: ImportedFile[];
  target_workspace_id: string;
  target_workspace_name: string;
  dataset_name?: string;
  dataset_status?: 'queued' | 'failed';
  dataset_job_id?: string;
  dataset_error?: string;
  dataset_partial?: boolean;
};
const datasetNamePattern = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;

export function QuarkSource({ workspace }: { workspace: Workspace }) {
  const client = useQueryClient();
  const path = '/workspaces/' + workspace.id + '/sources/quark';
  const [text, setText] = useState('');
  const [code, setCode] = useState('');
  const [selection, setSelection] = useState<string[]>([]);
  const [destination, setDestination] = useState<Destination>('assets');
  const [datasetName, setDatasetName] = useState('');
  const [completed, setCompleted] = useState('');
  const pending = useRef<{ signature: string; key: string } | null>(null);
  const canPublish = workspace.menus.includes('datasets') && workspace.menus.includes('jobs');
  const target = destination === 'dataset' && !canPublish ? 'assets' : destination;
  const share = parseQuarkShare(text, code);
  const inspection = useMutation({
    mutationFn: (body: Share) => api<Inspection>(path + '/inspect', post(body)),
    onSuccess: data => setSelection(data.files.filter(file => file.downloadable).map(file => file.id)),
  });
  const ingest = useMutation({
    mutationFn: (body: ImportRequest) => {
      const signature = JSON.stringify(body);
      if (pending.current?.signature !== signature) pending.current = { signature, key: crypto.randomUUID() };
      const request = post(body);
      const headers = new Headers(request.headers);
      headers.set('Idempotency-Key', pending.current.key);
      return api<ImportResult>(path + '/import', { ...request, headers });
    },
    onSuccess: (result, body) => {
      const allImported = result.files.length === body.file_ids.length
        && result.files.every(file => file.status === 'imported');
      const submitted = body.destination !== 'dataset' || result.dataset_status === 'queued';
      setCompleted(allImported && submitted ? JSON.stringify(body) : '');
      pending.current = null;
      for (const query of ['assets', 'overview', 'jobs', 'datasets']) {
        void client.invalidateQueries({ queryKey: [result.target_workspace_id, query] });
      }
      void client.invalidateQueries({ queryKey: ['workspaces'] });
    },
  });
  const files = inspection.data?.files ?? [];
  const candidates = files.filter(file => file.downloadable);
  const selectedFiles = candidates.filter(file => selection.includes(file.id));
  const importedFiles = new Map(ingest.data?.files.map(file => [file.path, file]));
  const selectedBytes = selectedFiles.reduce((total, file) => total + file.size, 0);
  const byteLimit = inspection.data?.max_total_bytes;
  const overLimit = byteLimit !== undefined && selectedBytes > byteLimit;
  const body: ImportRequest | null = share && {
    ...share,
    file_ids: selectedFiles.map(file => file.id),
    destination: target,
    ...(target === 'dataset' && { dataset_name: datasetName.trim() }),
  };
  const completedSelection = !!body && JSON.stringify(body) === completed;
  const canImport = !!body && !!selectedFiles.length && !overLimit
    && (target !== 'dataset' || datasetNamePattern.test(datasetName.trim()))
    && !completedSelection;
  const busy = inspection.isPending || ingest.isPending;
  const clearCompleted = useCallback(() => setCompleted(''), []);

  function resetShare() {
    inspection.reset();
    ingest.reset();
    setSelection([]);
    setCompleted('');
    pending.current = null;
  }

  function inspect(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!share || busy) return;
    resetShare();
    inspection.mutate(share);
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (body && canImport && !busy) ingest.mutate(body);
  }

  return <Panel title="夸克网盘导入">
    <div className="ops-stack">
      <form className="ops-form" onSubmit={inspect}>
        <label>分享链接
          <textarea value={text} rows={3} placeholder="粘贴 https://pan.quark.cn/s/… 或完整分享文案"
            disabled={busy} onChange={event => { setText(event.target.value); resetShare(); }} required />
        </label>
        <div className="ops-form-grid">
          <label>提取码（选填）
            <input value={code} maxLength={32} placeholder="分享需要提取码时填写"
              disabled={busy} onChange={event => { setCode(event.target.value); resetShare(); }} autoComplete="off" />
          </label>
          <div className="ops-actions" style={{ alignSelf: 'end' }}>
            <button type="submit" className="ops-button ops-primary" disabled={!share || busy}>
              {inspection.isPending ? '正在读取分享' : '读取分享文件'}
            </button>
          </div>
        </div>
        {text.trim() && !share && <p className="ops-muted">请提供一个有效的夸克分享链接，并检查提取码格式。</p>}
        <ErrorNotice error={inspection.error} />
      </form>
      {inspection.isPending && <Busy label="正在读取分享中的文件和目录" />}
      {inspection.data && <form className="ops-form" onSubmit={submit}>
        {files.length ? <>
          <div className="ops-actions">
            <label className="ops-checkbox">
              <input type="checkbox" checked={!!candidates.length && selectedFiles.length === candidates.length}
                disabled={busy || !candidates.length}
                onChange={event => setSelection(event.target.checked ? candidates.map(file => file.id) : [])} />
              全选可尝试导入的文件
            </label>
            <span className="ops-muted">{files.length} 个文件 · 已选择 {selectedFiles.length} 个 · {sizeLabel(selectedBytes)}</span>
            {byteLimit !== undefined && <span className="ops-muted">单次最多 {sizeLabel(byteLimit)}</span>}
          </div>
          <div className="ops-table-wrap">
            <table className="ops-table">
              <thead><tr><th scope="col">选择</th><th scope="col">文件</th><th scope="col">大小</th><th scope="col">状态</th></tr></thead>
              <tbody>{files.map(file => {
                const imported = importedFiles.get(file.path);
                const state = !file.downloadable ? file.reason || '当前不可下载'
                  : imported?.status === 'imported' ? '已保存' : imported?.status === 'failed' ? '导入失败' : '待下载';
                return <tr key={file.id}>
                  <td><input type="checkbox" aria-label={'选择 ' + file.path} checked={selection.includes(file.id)}
                    disabled={!file.downloadable || busy} onChange={event => setSelection(current =>
                      event.target.checked ? [...current, file.id] : current.filter(id => id !== file.id))} /></td>
                  <td><strong>{file.name}</strong>{file.path !== file.name && <span className="ops-row-note">{file.path}</span>}</td>
                  <td>{sizeLabel(file.size)}</td>
                  <td>{state}</td>
                </tr>;
              })}</tbody>
            </table>
          </div>
          <div className="ops-form-grid">
            <FieldSelect label="保存目标" value={target} onChange={value => {
              if (value === 'assets' || value === 'dataset' || value === 'personal') setDestination(value);
            }} options={[
              { id: 'assets', label: '当前工作区 · 我的文件' },
              { id: 'personal', label: '个人数据空间（仅本人访问）' },
              ...(canPublish ? [{ id: 'dataset', label: '发布文件目录数据集' }] : []),
            ]} disabled={busy} />
            {target === 'dataset' && <label>数据集名称
              <input value={datasetName} maxLength={128} placeholder="例如 quark-files"
                pattern="[A-Za-z0-9][A-Za-z0-9._\-]{0,127}" required disabled={busy}
                onChange={event => setDatasetName(event.target.value)} />
              <small>支持英文字母、数字、点、下划线和连字符。同名夸克目录数据集将发布新版本。</small>
            </label>}
          </div>
          <p className="ops-muted">{target === 'personal'
            ? '保存在当前租户下仅本人可访问的个人工作区，首次导入时自动创建。'
            : '当前工作区：' + workspace.name + '。'}
            {target === 'dataset' && ' 原始文件同时保存到该工作区，已导入文件的清单将发布为数据集。'}</p>
          {overLimit && <p className="ops-status-notice" role="status">所选文件超过单次导入容量，请减少选中的文件。</p>}
          <div className="ops-actions">
            <button type="submit" className="ops-button ops-primary" disabled={!canImport || busy}>
              {ingest.isPending ? '正在下载并保存'
                : completedSelection ? target === 'dataset' ? '已提交发布' : '已完成导入'
                : ingest.isError ? '重试导入' : '导入所选文件'}
            </button>
          </div>
        </> : <Empty title="分享中没有可列出的文件" />}
        <ErrorNotice error={ingest.error} />
        {ingest.isPending && <Busy label="正在获取完整原文件并保存到工作区，请等待结果" />}
      </form>}
      {ingest.data && <ImportSummary result={ingest.data} onPublicationFailed={clearCompleted} />}
    </div>
  </Panel>;
}

function ImportSummary({ result, onPublicationFailed }: { result: ImportResult; onPublicationFailed: () => void }) {
  const client = useQueryClient();
  const workspaceId = result.target_workspace_id;
  const base = '/workspaces/' + workspaceId;
  const job = useQuery({
    queryKey: [workspaceId, 'job', result.dataset_job_id],
    queryFn: ({ signal }) => api<Job>(base + '/jobs/' + encodeURIComponent(result.dataset_job_id!), { signal }),
    enabled: !!result.dataset_job_id,
    refetchInterval: query => ['queued', 'running'].includes(query.state.data?.status ?? '') ? 1500 : false,
  });
  const dataset = useQuery({
    queryKey: [workspaceId, 'dataset', result.dataset_name],
    queryFn: ({ signal }) => api<Dataset & { versions: Version[] }>(
      base + '/datasets/' + encodeURIComponent(result.dataset_name!), { signal }),
    enabled: !!result.dataset_name && job.data?.status === 'succeeded',
  });
  const version = job.data && dataset.data?.versions.find(item => item.job_id === job.data?.id);
  const versionMissing = !dataset.isFetching && ((dataset.isSuccess && !version)
    || (dataset.error instanceof ApiError && dataset.error.status === 404));
  const publicationFailed = job.data?.status === 'failed' || job.data?.status === 'cancelled'
    || (job.data?.status === 'succeeded' && versionMissing);
  useEffect(() => {
    if (version) void client.invalidateQueries({ queryKey: [workspaceId, 'datasets'] });
  }, [client, version, workspaceId]);
  useEffect(() => {
    if (publicationFailed) onPublicationFailed();
  }, [onPublicationFailed, publicationFailed]);
  const count = result.files.filter(file => file.status === 'imported').length;

  return <section className="ops-form">
    <h3 className="ops-subtitle">导入结果</h3>
    <p role="status">已保存 {count} 个文件 · 失败 {result.files.length - count} 个</p>
    <Link className="ops-link" href={dashboardLink({ workspace: workspaceId, view: 'assets' })}>
      保存位置：{result.target_workspace_name}
    </Link>
    <div className="ops-table-wrap">
      <table className="ops-table">
        <thead><tr><th scope="col">文件</th><th scope="col">大小</th><th scope="col">结果</th></tr></thead>
        <tbody>{result.files.map((file, index) => <tr key={file.asset_id || file.path + ':' + index}>
          <td>{file.name}{file.path !== file.name && <span className="ops-row-note">{file.path}</span>}</td>
          <td>{sizeLabel(file.size)}</td>
          <td>{file.status === 'imported' ? <>
            <Badge status="succeeded" />{' '}
            {file.asset_id && <Link className="ops-link" href={dashboardLink({
              workspace: workspaceId, view: 'assets', asset: file.asset_id,
            })}>查看资产</Link>}
          </> : <><Badge status="failed" /><span className="ops-row-note">{file.error || '无法取得完整原文件'}</span></>}</td>
        </tr>)}</tbody>
      </table>
    </div>
    {result.dataset_status === 'failed' && <ErrorNotice error={new Error(result.dataset_error || '文件目录数据集未提交。')} />}
    {result.dataset_partial && <p className="ops-status-notice" role="status">仅已成功导入的文件进入目录数据集。</p>}
    {result.dataset_job_id && <div className="ops-actions">
      {version ? <Link className="ops-link" href={dashboardLink({
        workspace: workspaceId, view: 'datasets', dataset: result.dataset_name, version: version.id,
      })}>查看已发布数据集 {result.dataset_name}</Link> : <>
        <span>文件目录数据集 {result.dataset_name} · 发布任务</span>
        {job.data ? <Badge status={job.data.status} /> : <span className="ops-muted">等待任务状态</span>}
      </>}
      <Link className="ops-link" href={dashboardLink({
        workspace: workspaceId, view: 'jobs', job: result.dataset_job_id,
      })}>查看发布任务</Link>
    </div>}
    <ErrorNotice error={job.error ?? dataset.error} retry={() => {
      if (job.error) void job.refetch();
      else void dataset.refetch();
    }} />
    {job.data?.error && <ErrorNotice error={new Error(job.data.error.message)} />}
    {job.data?.status === 'succeeded' && dataset.isSuccess && !version &&
      <p className="ops-status-notice" role="status">任务已完成，尚未确认对应的数据集版本。</p>}
  </section>;
}
