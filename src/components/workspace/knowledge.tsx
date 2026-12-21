'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowUpRight, BookOpenText, CheckCircle2, FileText, MessageSquareText, Plus, Search, UploadCloud, X } from 'lucide-react';
import { useRef, useState } from 'react';
import { api, type Asset, formatDate, kindNames, type Page, post, sizeLabel, uploadAsset, type Workspace } from './api';
import { useAssetChoices } from './asset-choices';
import { canOpenView, dashboardLink } from './navigation';
import { FieldSelect } from './select';
import { Busy, Empty, ErrorNotice, Pager } from './shared';
import './knowledge.css';

type Source = { asset_id: string; name: string; sha256: string };
type Indexed = Source & { passages: number; created_at: string };
type Passage = Source & { start: number; end: number; text: string };
const maxSize = 4 * 1024 ** 2;

export function Knowledge({ workspace, assetId }: { workspace: Workspace; assetId: string | null }) {
  const router = useRouter();
  const client = useQueryClient();
  const [offset, setOffset] = useState(0);
  const [input, setInput] = useState('');
  const [keyword, setKeyword] = useState('');
  const [adding, setAdding] = useState(false);
  const [confirming, setConfirming] = useState('');
  const [notice, setNotice] = useState('');
  const writable = workspace.role !== 'viewer';
  const path = '/workspaces/' + workspace.id + '/knowledge';
  const docs = useQuery({
    queryKey: [workspace.id, 'knowledge', 'documents', offset],
    queryFn: ({ signal }) => api<Page<Indexed>>(path + '?offset=' + offset, { signal }),
  });
  const results = useQuery({
    queryKey: [workspace.id, 'knowledge', 'search', keyword],
    queryFn: ({ signal }) => api<{ items: Passage[] }>(path + '/search?q=' + encodeURIComponent(keyword), { signal }),
    enabled: !!keyword,
  });
  const empty = offset === 0 && docs.data?.items.length === 0;
  const showAdd = writable && (adding || !!assetId || empty);
  function closeAdd() {
    setAdding(false);
    if (assetId) router.replace(dashboardLink({ workspace: workspace.id, view: 'knowledge' }));
  }
  function refresh(message: string) {
    setNotice(message);
    setConfirming('');
    void client.invalidateQueries({ queryKey: [workspace.id, 'knowledge'] });
  }
  const remove = useMutation({
    mutationFn: (source: Indexed) => api<void>(path + '/' + source.asset_id, { method: 'DELETE' }),
    onSuccess: (_, source) => {
      if (offset && docs.data?.items.length === 1) setOffset(offset - 50);
      refresh('已从知识库移出「' + source.name + '」，原文件仍在资产库。');
    },
  });
  return <section className="knowledge">
    <header className="knowledge-head">
      <div><h1>知识库</h1><p>检索工作区内已入库的资料，查看命中段落和原文出处。</p></div>
      {canOpenView(workspace, 'video') && <Link className="ops-button" href={dashboardLink({workspace:workspace.id,view:'video',library:'library'})}>视频知识库</Link>}
      {workspace.menus.includes('jobs') && !empty &&
        <Link className="ops-button" href={dashboardLink({ workspace: workspace.id, view: 'factory', knowledge: '1' })}>
          <MessageSquareText size={16} aria-hidden="true" />问 Agent
        </Link>}
    </header>
    {notice && <div className="knowledge-notice" role="status">
      <CheckCircle2 size={16} aria-hidden="true" />{notice}
      <button type="button" aria-label="关闭提示" onClick={() => setNotice('')}><X size={16} aria-hidden="true" /></button>
    </div>}
    {(!empty || keyword) && <section className="knowledge-card">
      <form className="knowledge-search" role="search" onSubmit={event => {
        event.preventDefault();
        const value = input.trim();
        if (value && keyword === value) void results.refetch();
        setKeyword(value);
      }}>
        <label>
          <Search size={18} aria-hidden="true" />
          <input aria-label="检索知识库" type="search" maxLength={200} placeholder="输入关键词检索原文"
            value={input} onChange={event => {
              setInput(event.target.value);
              if (!event.target.value.trim()) setKeyword('');
            }} />
        </label>
        <button type="submit" className="ops-button ops-primary" disabled={!input.trim() || results.isFetching}>检索</button>
      </form>
      {keyword && <>
        {results.isPending && <Busy label="正在检索" />}
        <ErrorNotice error={results.error} retry={() => void results.refetch()} />
        {results.data && <div className="knowledge-results">
          <div className="knowledge-split">
            <p role="status">「{keyword}」{results.data.items.length ? '的相关段落，最多显示 6 条' : '没有匹配的段落'}</p>
            <button type="button" className="ops-link" onClick={() => { setInput(''); setKeyword(''); }}>清除检索</button>
          </div>
          {results.data.items.map(hit => <article key={hit.asset_id + '-' + hit.start} className="knowledge-hit">
            <div className="knowledge-split">
              <SourceLink workspace={workspace} item={hit} />
              <span>第 {hit.start + 1}–{hit.end} 字符</span>
            </div>
            <p><Highlight text={hit.text} term={keyword} /></p>
            <TrainingLink workspace={workspace} item={hit} />
          </article>)}
        </div>}
      </>}
    </section>}
    <section className="knowledge-card">
      <header className="knowledge-split">
        <h2>{empty && writable ? '添加第一份资料' : '已入库的资料'}</h2>
        {writable && !showAdd && <button type="button" className="ops-button" onClick={() => {
          setAdding(true); setNotice(''); setConfirming('');
        }}><Plus size={16} aria-hidden="true" />添加资料</button>}
      </header>
      {showAdd && <AddSource key={workspace.id + ':' + assetId} workspace={workspace} initial={assetId}
        indexed={docs.data?.items ?? []} onClose={empty && !assetId ? undefined : closeAdd}
        onAdded={item => {
          closeAdd();
          setOffset(0);
          refresh('「' + item.name + '」已入库，共 ' + item.passages + ' 个段落。');
        }} />}
      {docs.isPending && <Busy />}
      <ErrorNotice error={docs.error} retry={() => void docs.refetch()} />
      <ErrorNotice error={remove.error} />
      {empty && !writable && <Empty title="当前工作区还没有已入库的资料" />}
      {docs.data && <>
        <div>
          {docs.data.items.map(item => <article key={item.asset_id} className="knowledge-doc">
            <div>
              <SourceLink workspace={workspace} item={item} />
              <p>{item.passages} 个段落 · {formatDate(item.created_at)} 入库</p>
            </div>
            {writable && (confirming === item.asset_id ? <div className="ops-actions">
              <span>仅移出索引，保留原文件。</span>
              <button type="button" className="ops-button" disabled={remove.isPending} onClick={() => setConfirming('')}>取消</button>
              <button type="button" className="ops-button ops-danger" disabled={remove.isPending}
                onClick={() => remove.mutate(item)}>{remove.isPending ? '移出中…' : '确认移出'}</button>
            </div> : <div className="ops-actions">
              <TrainingLink workspace={workspace} item={item} />
              <button type="button" className="knowledge-remove" disabled={remove.isPending}
                onClick={() => { setConfirming(item.asset_id); setNotice(''); remove.reset(); }}>移出索引</button>
            </div>)}
          </article>)}
        </div>
        <Pager offset={offset} next={docs.data.next_offset} setOffset={value => { setConfirming(''); setOffset(value); }} />
      </>}
    </section>
  </section>;
}

function AddSource({ workspace, initial, indexed, onClose, onAdded }: {
  workspace: Workspace; initial: string | null; indexed: Indexed[];
  onClose?: () => void; onAdded: (item: Omit<Indexed, 'created_at'>) => void;
}) {
  const client = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const [assetId, setAssetId] = useState(initial ?? '');
  const assets = useAssetChoices(workspace.id);
  const root = '/workspaces/' + workspace.id;
  const source = useQuery({
    queryKey: [workspace.id, 'asset', assetId],
    queryFn: ({ signal }) => api<Asset>(root + '/assets/' + encodeURIComponent(assetId), { signal }),
    enabled: !!assetId,
  });
  const index = useMutation({
    mutationFn: async (file: File | null) => {
      if (file && (!/\.(txt|md)$/i.test(file.name) || !file.size || file.size > maxSize)) {
        throw new Error('请选择不超过 4 MiB 的非空 TXT 或 Markdown 文件。');
      }
      const asset = file ? await uploadAsset(root + '/assets', file) : source.data;
      if (!asset) throw new Error('请先选择资料。');
      if (file) {
        setAssetId(asset.id);
        void client.invalidateQueries({ queryKey: [workspace.id, 'assets'] });
        void client.invalidateQueries({ queryKey: [workspace.id, 'overview'] });
      }
      return api<Omit<Indexed, 'created_at'>>(root + '/knowledge', post({ asset_id: asset.id }));
    },
    onSuccess: item => { setAssetId(''); onAdded(item); },
  });
  const selected = source.data;
  const known = indexed.some(item => item.asset_id === assetId);
  const options = (assets.items ?? []).map(item => ({
    id: item.id, label: item.name,
    detail: (kindNames[item.kind] ?? item.kind) + ' · ' + sizeLabel(item.size_bytes) + ' · ' + formatDate(item.created_at),
  }));
  if (selected && !options.some(option => option.id === selected.id)) {
    options.unshift({ id: selected.id, label: selected.name, detail: sizeLabel(selected.size_bytes) });
  }
  return <div className="knowledge-add">
    <p>上传 UTF-8 文本，或选择已有资产。单份不超过 4 MiB，入库后可供当前工作区检索和引用。</p>
    <div className="knowledge-choose">
      <input hidden ref={input} type="file" aria-label="上传知识库文档" accept=".txt,.md" onChange={event => {
        const file = event.target.files?.[0];
        if (file) index.mutate(file);
        event.target.value = '';
      }} />
      <button type="button" className="ops-button" disabled={index.isPending} onClick={() => input.current?.click()}>
        <UploadCloud size={16} aria-hidden="true" />上传并入库
      </button>
      <span>或</span>
      <FieldSelect label="从资产库选择" hideLabel searchable placeholder="从资产库选择文件"
        options={options} loading={assets.loading} disabled={index.isPending} value={assetId || null}
        onOpenChange={assets.setOpen} onChange={value => { index.reset(); setAssetId(value); }} />
      {selected?.kind === 'text' && selected.size_bytes <= maxSize &&
        <button className="ops-button ops-primary" type="button" disabled={known || index.isPending}
          onClick={() => index.mutate(null)}>{known ? '已入库' : '加入知识库'}</button>}
      {onClose && <button type="button" className="ops-link" disabled={index.isPending} onClick={onClose}>取消</button>}
    </div>
    {selected && selected.kind !== 'text' && <div className="ops-actions">
      <span>请先把「{selected.name}」转换成文本。</span>
      {workspace.menus.includes('jobs') && <Link className="ops-link" href={dashboardLink({
        workspace: workspace.id, view: 'factory', asset: selected.id,
      })}>去加工厂提取文字<ArrowUpRight size={14} aria-hidden="true" /></Link>}
    </div>}
    {selected?.kind === 'text' && selected.size_bytes > maxSize && <p className="ops-status-notice">文本超过 4 MiB，请先拆分。</p>}
    {index.isPending && <Busy label="正在加入知识库" />}
    <ErrorNotice error={assets.error} />
    <ErrorNotice error={source.error} retry={() => void source.refetch()} />
    <ErrorNotice error={index.error} />
  </div>;
}

function SourceLink({ workspace, item }: { workspace: Workspace; item: Source }) {
  return <Link className="knowledge-source" href={dashboardLink({ workspace: workspace.id, view: 'assets', asset: item.asset_id })}
    title={'查看原文件 · SHA-256 ' + item.sha256}>
    <FileText size={16} aria-hidden="true" /><span>{item.name}</span>
  </Link>;
}

function TrainingLink({ workspace, item }: { workspace: Workspace; item: Source }) {
  if (workspace.role === 'viewer' || !workspace.menus.includes('datasets') || !/\.(txt|md|markdown)$/i.test(item.name)) return null;
  return <Link className="ops-link" href={dashboardLink({ workspace: workspace.id, view: 'production', asset: item.asset_id })}>
    <BookOpenText size={15} aria-hidden="true" />用整篇原文制作训练集
  </Link>;
}

function Highlight({ text, term }: { text: string; term: string }) {
  const pattern = new RegExp('(' + term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')', 'gi');
  return text.split(pattern).map((part, index) => index % 2 ? <mark key={index}>{part}</mark> : part);
}
