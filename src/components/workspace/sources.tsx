'use client';

import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import { api, type Asset, type Page, type Workspace, formatDate, post, sizeLabel } from './api';
import { useAssetChoices } from './asset-choices';
import { canOpenView, dashboardLink } from './navigation';
import { FieldSelect } from './select';
import { Busy, Empty, ErrorNotice, Pager, Panel } from './shared';

type SourceKind = 'asset' | 'http';
type Source = {
  id: string;
  name: string;
  kind: SourceKind;
  asset_id: string | null;
  connector_id: string | null;
  max_runs: number;
  run_count: number;
  last_asset_id: string | null;
  mode?: 'snapshot' | 'incremental';
  has_more?: boolean;
};
type Connector = { id: string; name: string; format: 'json' | 'rss'; max_bytes: number; mode?: 'snapshot' | 'incremental' };
type Ingestion = { id: string; asset_id: string | null; changed: boolean; created_at: string; has_more?: boolean; cursor_advanced?: boolean };
type Registration = {
  name: string;
  max_runs: number;
} & ({ kind: 'asset'; asset_id: string } | { kind: 'http'; connector_id: string });

const formats = new Set(['text/csv', 'text/tab-separated-values', 'application/x-ndjson', 'application/vnd.apache.parquet']);
const kinds = [{ id: 'asset', label: '工作区表格' }, { id: 'http', label: '授权外部连接器' }];

export function Sources({ workspace }: { workspace: Workspace }) {
  return <SourceWorkspace key={workspace.id} workspace={workspace} />;
}

function SourceWorkspace({ workspace }: { workspace: Workspace }) {
  const [offset, setOffset] = useState(0);
  const [selected, setSelected] = useState('');
  const detail = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (selected) detail.current?.focus();
  }, [selected]);
  const path = '/workspaces/' + workspace.id + '/sources';
  const listing = useQuery({
    queryKey: [workspace.id, 'sources', 'list', offset],
    queryFn: ({ signal }) => api<Page<Source>>(path + '?offset=' + offset, { signal }),
  });
  const catalog = useQuery({
    queryKey: [workspace.id, 'source-connectors'],
    queryFn: ({ signal }) => api<{ items: Connector[] }>(path + '/connectors', { signal }),
  });
  const connectors = catalog.data?.items ?? [];

  return <div className="ops-stack">
    {canOpenView(workspace, 'social') && <div className="ops-actions">
      <Link className="ops-button ops-primary" href={dashboardLink({workspace:workspace.id,view:'social'})}>社媒检索</Link>
    </div>}
    {workspace.role !== 'viewer' && <RegisterSource workspace={workspace} path={path} connectors={connectors}
      catalog={catalog} onSuccess={source => { setSelected(source.id); setOffset(0); }} />}
    {selected && <div ref={detail} tabIndex={-1}>
      <SourceHistory key={selected} workspace={workspace} path={path + '/' + selected}
        id={selected} close={() => setSelected('')} />
    </div>}
    <Panel title="工作区数据源">
      {listing.isPending && <Busy />}
      <ErrorNotice error={listing.error} retry={() => void listing.refetch()} />
      {listing.data?.items.length === 0 && <Empty title="还没有登记数据源" />}
      {!!listing.data?.items.length && <div className="ops-table-wrap">
        <table className="ops-table"><thead><tr><th>数据源</th><th>输入</th><th>导入次数</th><th>最新导入</th></tr></thead>
          <tbody>{listing.data.items.map(source => <tr key={source.id} className={source.id === selected ? 'ops-active-row' : undefined}>
            <td><button type="button" className="ops-link" aria-pressed={source.id === selected}
              onClick={() => setSelected(source.id)}>{source.name}</button></td>
            <td>{source.kind === 'http' ? connectors.find(item => item.id === source.connector_id)?.name ?? source.connector_id : '工作区表格'}</td>
            <td>{source.run_count} / {source.max_runs}</td>
            <td>{source.last_asset_id ? <Link className="ops-link" href={assetLink(workspace, source.last_asset_id)}
              aria-label={'查看 ' + source.name + ' 的最新导入'}>查看导入资产</Link> : '—'}</td>
          </tr>)}</tbody>
        </table>
      </div>}
      {listing.data && <Pager offset={offset} next={listing.data.next_offset} setOffset={setOffset} />}
    </Panel>
  </div>;
}

function RegisterSource({ workspace, path, connectors, catalog, onSuccess }: {
  workspace: Workspace;
  path: string;
  connectors: Connector[];
  catalog: { error: Error | null; isPending: boolean; refetch: () => unknown };
  onSuccess: (source: Source) => void;
}) {
  const client = useQueryClient();
  const [kind, setKind] = useState<SourceKind>('asset');
  const [name, setName] = useState('');
  const [input, setInput] = useState('');
  const [limit, setLimit] = useState('20');
  const pending = useRef<{ signature: string; id: string } | null>(null);
  const assets = useAssetChoices(workspace.id, kind === 'asset');
  const tables = (assets.items ?? []).filter((item: Asset & { media_type?: string }) =>
    item.kind === 'table' && !!item.media_type && formats.has(item.media_type) && item.size_bytes <= 32 * 1024 ** 2);
  const registration = useMutation({
    mutationFn: (body: Registration) => {
      const signature = JSON.stringify(body);
      if (pending.current?.signature !== signature) pending.current = { signature, id: crypto.randomUUID() };
      return api<Source>(path, post({ ...body, id: pending.current.id }));
    },
    onSuccess: source => {
      pending.current = null;
      setName('');
      setInput('');
      void client.invalidateQueries({ queryKey: [workspace.id, 'sources'] });
      onSuccess(source);
    },
  });

  const maxRuns = Number(limit);
  const valid = !!name.trim() && !!input && Number.isInteger(maxRuns) && maxRuns >= 1 && maxRuns <= 1000;
  function register(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!valid || registration.isPending) return;
    registration.mutate({
      name: name.trim(),
      max_runs: maxRuns,
      ...(kind === 'asset' ? { kind, asset_id: input } : { kind, connector_id: input }),
    });
  }

  return <Panel title="登记数据源">
    <form className="ops-form" onSubmit={register}>
      <div className="ops-form-grid">
        <label>数据源名称<input value={name} onChange={event => setName(event.target.value)} maxLength={80}
          disabled={registration.isPending} required /></label>
        <FieldSelect label="来源类型" options={kinds} value={kind} onChange={value => {
          if (value === 'asset' || value === 'http') { setKind(value); setInput(''); }
        }} disabled={registration.isPending} required />
        {kind === 'asset' ? <FieldSelect key="asset" label="表格资产" placeholder="选择已上传的表格"
          options={tables.map(item => ({ id: item.id, label: item.name, detail: sizeLabel(item.size_bytes) }))}
          value={input || null} onChange={setInput} onOpenChange={assets.setOpen} searchable
          loading={assets.loading} disabled={registration.isPending} required /> :
          <FieldSelect key="http" label="连接器" placeholder="选择授权连接器" options={connectors.map(item => ({
            id: item.id, label: item.name, detail: (item.format === 'rss' ? 'RSS / Atom' : 'HTTP JSON') + ' · ' + sizeLabel(item.max_bytes),
          }))} value={input || null} onChange={setInput} loading={catalog.isPending}
          disabled={registration.isPending || !connectors.length} required />}
        <label>导入次数上限<input type="number" value={limit} onChange={event => setLimit(event.target.value)}
          min={1} max={1000} disabled={registration.isPending} required /></label>
      </div>
      {kind === 'asset' && <ErrorNotice error={assets.error}
        retry={() => void client.invalidateQueries({ queryKey: [workspace.id, 'assets', 'choices'] })} />}
      {kind === 'asset' && !assets.loading && !assets.error && tables.length === 0 &&
        <Link className="ops-link" href={dashboardLink({ workspace: workspace.id, view: 'assets' })}>先在资产库上传表格</Link>}
      {kind === 'http' && <ErrorNotice error={catalog.error} retry={() => void catalog.refetch()} />}
      {kind === 'http' && !catalog.isPending && !catalog.error && !connectors.length &&
        <p className="ops-muted">当前工作区还没有授权的外部连接器。</p>}
      <ErrorNotice error={registration.error} />
      <div className="ops-actions"><button type="submit" className="ops-button ops-primary"
        disabled={!valid || registration.isPending}>{registration.isPending ? '正在登记' : '登记数据源'}</button></div>
    </form>
  </Panel>;
}

function SourceHistory({ workspace, path, id, close }: {
  workspace: Workspace;
  path: string;
  id: string;
  close: () => void;
}) {
  const client = useQueryClient();
  const [offset, setOffset] = useState(0);
  const storageKey = 'dataops-source-ingestion:' + workspace.id + ':' + id;
  const [pendingKey, setPendingKey] = useState(() => rememberedKey(storageKey));
  const source = useQuery({
    queryKey: [workspace.id, 'sources', id],
    queryFn: ({ signal }) => api<Source>(path, { signal }),
  });
  const history = useQuery({
    queryKey: [workspace.id, 'sources', id, 'history', offset],
    queryFn: ({ signal }) => api<Page<Ingestion>>(path + '/ingestions?offset=' + offset, { signal }),
  });
  const ingest = useMutation({
    mutationFn: () => {
      const key = pendingKey ?? crypto.randomUUID();
      rememberedKey(storageKey, key);
      setPendingKey(key);
      return api<Ingestion>(path + '/ingest', { method: 'POST', headers: { 'Idempotency-Key': key } });
    },
    onSuccess: () => {
      rememberedKey(storageKey, null);
      setPendingKey(null);
      setOffset(0);
      void client.invalidateQueries({ queryKey: [workspace.id, 'sources'] });
      void client.invalidateQueries({ queryKey: [workspace.id, 'assets'] });
      void client.invalidateQueries({ queryKey: [workspace.id, 'overview'] });
    },
  });
  const current = source.data;
  const exhausted = !!current && current.run_count >= current.max_runs;
  const canIngest = workspace.role !== 'viewer' && !!current && (!exhausted || !!pendingKey);

  return <Panel title={current?.name ?? '数据源详情'} action={<button type="button" className="ops-link" onClick={close}>关闭详情</button>}>
    <div className="ops-form">
      {source.isPending && <Busy />}
      <ErrorNotice error={source.error} retry={() => void source.refetch()} />
      {current && <div className="ops-actions">
        {canIngest && <button type="button" className="ops-button ops-primary" disabled={ingest.isPending}
          onClick={() => ingest.mutate()}>{ingest.isPending ? '正在导入' : pendingKey ? '重试导入' : current.has_more ? '继续导入下一页' : '手动导入'}</button>}
        {current.asset_id && <Link className="ops-link" href={assetLink(workspace, current.asset_id)}>查看原始文件</Link>}
        {exhausted && <span className="ops-muted">导入次数已用完</span>}
      </div>}
      {current?.mode === 'incremental' && <p className="ops-muted">源端增量，每次导入一页。{current.has_more && '还有后续数据页。'}</p>}
      <ErrorNotice error={ingest.error} />
      {ingest.data && <p role="status">
        {current?.mode === 'incremental'
          ? ingest.data.changed ? '已保存本页增量。' : '本次未返回变更记录。'
          : ingest.data.changed ? '已生成快照。' : '内容相同，已复用快照。'}
        {' '}{ingest.data.asset_id && <Link className="ops-link" href={assetLink(workspace, ingest.data.asset_id)}>查看导入资产</Link>}</p>}
      <h3 className="ops-subtitle">导入历史</h3>
      {history.isPending && <Busy />}
      <ErrorNotice error={history.error} retry={() => void history.refetch()} />
      {history.data?.items.length === 0 && <Empty title="还没有导入记录" />}
      {!!history.data?.items.length && <div className="ops-table-wrap">
        <table className="ops-table"><thead><tr><th>导入时间</th><th>结果</th><th>资产</th></tr></thead>
          <tbody>{history.data.items.map(item => <tr key={item.id}>
            <td>{formatDate(item.created_at)}</td><td>{current?.mode === 'incremental' ? item.changed ? '保存增量' : '无变更记录' : item.changed ? '生成快照' : '复用快照'}</td>
            <td>{item.asset_id ? <Link className="ops-link" href={assetLink(workspace, item.asset_id)}>查看导入资产</Link> : <span className="ops-muted">无资产</span>}</td>
          </tr>)}</tbody>
        </table>
      </div>}
      {history.data && <Pager offset={offset} next={history.data.next_offset} setOffset={setOffset} />}
    </div>
  </Panel>;
}

function assetLink(workspace: Workspace, asset: string) {
  return dashboardLink({ workspace: workspace.id, view: 'assets', asset });
}

function rememberedKey(key: string, value?: string | null) {
  try {
    if (value === null) sessionStorage.removeItem(key);
    if (value) sessionStorage.setItem(key, value);
    return sessionStorage.getItem(key);
  } catch {
    return null;
  }
}
