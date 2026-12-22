'use client';

import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowUpRight, ChevronRight, Database, GalleryVerticalEnd, Play, X } from 'lucide-react';
import Link from 'next/link';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { Dialog, Modal, ModalOverlay } from 'react-aria-components';
import {
  api, formatDate, operations, outputNames, submitJob,
  type Asset, type Dataset, type Job, type Page, type Version, type Workspace,
} from './api';
import type { DataPanel, DataSource, Exchange } from './chat-api';
import { ActionCard, ChatTable } from './chat-action';
import { destination, operatorRequest, type ChatBoard } from './chat-context';
import { canOpenView, consoleSections, dashboardLink, menuNames, type ConsoleView } from './navigation';
import type { Operator } from './operators';
import { FieldSelect } from './select';
import { AssetOutput, Badge, Busy, ErrorNotice } from './shared';
import { TableWorkbench } from './workbench';

type Choose = (source: DataSource) => void;
export type RenderSection = (view: ConsoleView, params: Pick<URLSearchParams, 'get'>) => ReactNode;
export type Target = NonNullable<ReturnType<typeof destination>>;

export function DatasetPicker({ workspace, choose, disabled, exclude }: {
  workspace: string; choose: Choose; disabled: boolean; exclude: string[];
}) {
  const [dataset, select] = useState('');
  const path = '/workspaces/' + workspace + '/datasets';
  const catalog = useInfiniteQuery({
    queryKey: [workspace, 'datasets', 'choices'],
    queryFn: ({ pageParam, signal }) => api<Page<Dataset>>(path + '?offset=' + pageParam, { signal }),
    initialPageParam: 0,
    getNextPageParam: page => page.next_offset ?? undefined,
  });
  const { hasNextPage, isFetching, isError, fetchNextPage } = catalog;
  useEffect(() => {
    if (hasNextPage && !isFetching && !isError) void fetchNextPage();
  }, [hasNextPage, isFetching, isError, fetchNextPage]);
  const versions = useQuery({
    queryKey: [workspace, 'dataset', dataset],
    queryFn: ({ signal }) => api<Dataset & { versions: Version[] }>(path + '/' + encodeURIComponent(dataset), { signal }),
    enabled: !!dataset,
  });
  const options = catalog.data?.pages.flatMap(page => page.items.map(item => ({
    id: item.name,
    label: item.name,
    detail: '当前版本 ' + item.current_version_id.slice(0, 8),
  }))) ?? [];
  return (
    <>
      <FieldSelect label="选择工作区数据集" options={options} placeholder="搜索数据集" searchable
        disabled={disabled} loading={catalog.isFetching} value={dataset || null} onChange={select} />
      <ErrorNotice error={catalog.error} retry={() => void catalog.refetch()} />
      {catalog.isSuccess && !options.length && <p>当前工作区还没有已发布的数据集。你也可以直接选择文件。</p>}
      {dataset && versions.isPending && <Busy label="正在读取版本…" />}
      <ErrorNotice error={versions.error} retry={() => void versions.refetch()} />
      {versions.data && (
        <form key={dataset} onSubmit={event => {
          event.preventDefault();
          const version = new FormData(event.currentTarget).get('version');
          const selected = versions.data.versions.find(item => item.id === version);
          if (selected && !exclude.includes(selected.asset_id)) choose({ asset_id: selected.asset_id, dataset, version: selected.id });
        }}>
          <label>选择数据版本
            <select name="version" aria-label="选择数据版本" required defaultValue={versions.data.current_version_id}>
              {[...versions.data.versions].reverse().map(item => (
                <option key={item.id} value={item.id} disabled={exclude.includes(item.asset_id)}>
                  {item.id.slice(0, 8)} · {formatDate(item.created_at)}{item.id === versions.data.current_version_id ? ' · 当前' : ''}
                  {exclude.includes(item.asset_id) && ' · 已添加'}
                </option>
              ))}
            </select>
          </label>
          <button className="ops-button ops-primary"
            disabled={disabled || !versions.data.versions.some(item => !exclude.includes(item.asset_id))}>用此数据</button>
        </form>
      )}
    </>
  );
}

export function ModuleSheet({ workspace, target, renderSection, close }: {
  workspace: Workspace; target: Target; renderSection: RenderSection; close: () => void;
}) {
  const [current, navigate] = useState(target);
  const body = useRef<HTMLDivElement>(null);
  function dismiss() {
    const form = body.current?.querySelector<HTMLElement>('.model-connection');
    const pending = form?.dataset.submitted === 'true';
    if ((pending || form?.dataset.unsaved === 'true') && !window.confirm(pending
      ? '请求已提交，返回对话后仍可能生效。确定离开？'
      : '模型设置尚未保存。放弃修改并返回对话？')) return;
    close();
  }
  if (!canOpenView(workspace, current.view)) return null;
  const title = menuNames[current.view];
  return (
    <ModalOverlay isOpen isDismissable onOpenChange={open => { if (!open) dismiss(); }} className="qc-overlay">
      <Modal className="studio qc-module">
        <Dialog aria-label={title} className="qc-dialog">
          <header>
            <strong>{title}</strong>
            <FullLink href={current.href} />
            <button className="ops-button ops-icon" aria-label="返回对话" onClick={dismiss}><X size={18} /></button>
          </header>
          <div ref={body} key={current.href} className="qc-module-content" onClickCapture={event => {
            if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
            const link = event.target instanceof Element && event.target.closest('a');
            if (!link || link.target || link.hasAttribute('download')) return;
            const url = new URL(link.href);
            const params = url.searchParams;
            if (url.origin !== location.origin || url.pathname !== '/dashboard' || params.get('workspace') !== workspace.id) return;
            const view = consoleSections.find(name => name === params.get('view'));
            if (!view || view === 'chat' || !canOpenView(workspace, view)) return;
            if (params.has('workbench') || params.has('dataset') || params.has('plan') || url.hash) return;
            event.preventDefault();
            navigate({ view, href: url.pathname + url.search });
          }}>
            {renderSection(current.view, new URL(current.href, location.origin).searchParams)}
          </div>
        </Dialog>
      </Modal>
    </ModalOverlay>
  );
}

function FullLink({ href }: { href: string }) {
  return (
    <Link className="qc-full" href={href} target="_blank" rel="noopener">
      打开完整页面 <ArrowUpRight size={14} />
    </Link>
  );
}

type Actions = {
  workspace: Workspace;
  choose: Choose;
  disabled: boolean;
  open: (target: Target) => void;
};

export function ChatPanels({ workspace, row, boards, active, latest, fallback, choose, disabled, open, suggest }: Actions & {
  row: Exchange;
  latest: boolean;
  boards: Map<string, ChatBoard>;
  active?: string;
  fallback?: ChatBoard;
  suggest: (message: string) => void;
}) {
  const panels = row.context.panels ?? [];
  return (
    <>
      {(fallback ? [...panels, fallback] : panels).map((panel, index) => {
        if (panel.kind === 'workbench') {
          const link = destination(workspace, panel);
          const live = active === panel.workbench_id && (panel === fallback || boards.get(active) === panel);
          if (!link || workspace.role === 'viewer') return null;
          return (
            <section key={panel.workbench_id} className="qc-board">
              <div className="qc-data-head">
                {live ? (
                  <span><GalleryVerticalEnd size={15} />当前工作台</span>
                ) : (
                  <button disabled={disabled} onClick={() => choose(panel)}>
                    <GalleryVerticalEnd size={15} />继续此工作台 · {panel.title}
                  </button>
                )}
                <FullLink href={link.href} />
              </div>
              {live && <TableWorkbench workspace={workspace.id} asset={panel.asset_id}
                version={panel.version} dataset={panel.dataset}
                inline={{
                  id: panel.workbench_id,
                  edit: suggest,
                  copy: (asset_id, workbench_id) => choose({ asset_id, workbench_id }),
                }} />}
            </section>
          );
        }
        if (panel.kind === 'list') {
          return <Catalog key={index} panel={panel} workspace={workspace} choose={choose} disabled={disabled} open={open} />;
        }
        if (panel.kind === 'table') return (
          <section key={index} className="qc-data">
            <div className="qc-data-head"><strong>{panel.title}</strong><small>{panel.rows.length} 行</small></div>
            <ChatTable title={panel.title} columns={panel.columns} rows={panel.rows} />
          </section>
        );
        if (panel.kind === 'action' && row.status === 'done') {
          return <ActionCard key={row.id} workspace={workspace} exchange={row.id} title={panel.title}
            disabled={disabled} choose={choose} latest={latest} suggest={suggest} />;
        }
        if (panel.kind === 'operator' && canOpenView(workspace, 'jobs')) {
          if (panel.version && !canOpenView(workspace, 'datasets')) return null;
          return <OperatorCard key={index} panel={panel} workspace={workspace} requestId={'chat-' + row.id + '-' + index}
            disabled={disabled || row.status !== 'done'} />;
        }
        return null;
      })}
    </>
  );
}

function Catalog({ panel, workspace, choose, disabled, open }: Actions & { panel: Extract<DataPanel, { kind: 'list' }> }) {
  const rows = panel.items.flatMap((item, index) => {
    const target = destination(workspace, item);
    if (!target && (item.view || item.dataset || item.asset_id || item.job || item.operator || item.run)) return [];
    const selectable = item.asset_id && (target?.view === 'assets' || target?.view === 'datasets');
    return [(
      <li key={index}>
        <div><strong>{item.name}</strong><p>{item.detail}</p></div>
        <div className="ops-actions">
          {selectable && (
            <button className="qc-action" disabled={disabled} onClick={() => choose(item)}>
              <Database size={14} />用此数据
            </button>
          )}
          {target && target.view !== 'chat' && !item.dataset && !item.workbench_id && (
            <button className="qc-action" onClick={() => open(target)}>
              在对话中打开 <ChevronRight size={14} />
            </button>
          )}
          {target && <FullLink href={target.href} />}
        </div>
      </li>
    )];
  });
  return (
    <section className="qc-data" aria-label={panel.title}>
      <div className="qc-data-head">
        <strong>{panel.title}</strong>
        <small>{panel.total && panel.total > panel.items.length ? '显示 ' + rows.length + ' / ' + panel.total : rows.length + ' 项'}</small>
      </div>
      {rows.length ? <ul>{rows}</ul> : <p>没有可显示的项目。</p>}
    </section>
  );
}

function OperatorCard({ workspace, panel, requestId, disabled }: {
  workspace: Workspace;
  panel: Extract<DataPanel, { kind: 'operator' }>;
  requestId: string;
  disabled: boolean;
}) {
  const cache = useQueryClient();
  const base = '/workspaces/' + workspace.id;
  const key = 'dataops.job.' + workspace.id + '.' + requestId;
  const [saved] = useState(() => sessionStorage.getItem(key));
  const submit = useMutation({
    mutationFn: () => submitJob(base + '/jobs', operatorRequest(panel), requestId),
    onSuccess: job => {
      cache.setQueryData([workspace.id, 'job', job.id], job);
      void cache.invalidateQueries({ queryKey: [workspace.id, 'jobs'] });
      sessionStorage.setItem(key, job.id);
    },
  });
  const job = submit.data?.id ?? saved;
  const status = useQuery({
    queryKey: [workspace.id, 'job', job],
    queryFn: ({ signal }) => api<Job>(base + '/jobs/' + encodeURIComponent(job ?? ''), { signal }),
    enabled: !!job,
    refetchInterval: query => ['running', 'queued'].includes(query.state.data?.status ?? '') ? 1200 : false,
  });
  const asset = useQuery({
    queryKey: [workspace.id, 'asset', panel.asset_id],
    queryFn: ({ signal }) => api<Asset>(base + '/assets/' + encodeURIComponent(panel.asset_id), { signal }),
  });
  const catalog = useQuery({
    queryKey: [workspace.id, 'job-operators', panel.asset_id, workspace.role, workspace.menus],
    queryFn: ({ signal }) => api<{ items: Operator[] }>(base + '/operators?asset_id=' + encodeURIComponent(panel.asset_id), { signal }),
    enabled: !job && workspace.role !== 'viewer',
  });
  const operator = catalog.data?.items.find(item => item.id === panel.operator);
  return (
    <section className="qc-data qc-operator" aria-label={panel.title}>
      <div className="qc-data-head">
        <strong>{panel.title}</strong>
        {status.data && <Badge status={status.data.status} cancelling={status.data.cancel_requested} />}
      </div>
      <p>
        {panel.dataset ?? asset.data?.name ?? panel.asset_id}
        {panel.version && ' · 版本 ' + panel.version.slice(0, 8)} · {operations[panel.operator] ?? operator?.title ?? panel.operator}
        {operator?.policy.network_access && ' · 需要调用外部模型'}
      </p>
      <details open={!job}>
        <summary>运行参数 · {panel.operator}</summary>
        <pre>{JSON.stringify(panel.params, null, 2)}</pre>
      </details>
      <ErrorNotice error={submit.error ?? asset.error ?? catalog.error} />
      <ErrorNotice error={status.error} retry={() => void status.refetch()} />
      {!job && (workspace.role === 'viewer' || (catalog.isSuccess && !operator?.can_execute)
        ? <p>{operator?.availability_message ?? '当前无法运行此算子。'}</p>
        : <button className="ops-button ops-primary" disabled={!asset.data || !operator?.can_execute || disabled || submit.isPending}
            onClick={() => submit.mutate()}><Play size={15} />{submit.isPending ? '正在提交…' : '确认运行算子'}</button>)}
      {job && <div className="ops-actions">
        <Link className="ops-link" href={dashboardLink({ workspace: workspace.id, view: 'jobs', job })}>任务详情</Link>
        {status.isPending && <Busy />}
        {status.data?.error && <p role="alert">{status.data.error.message}</p>}
        {status.data?.status === 'succeeded' && Object.entries(status.data.outputs).map(([role, id]) => (
          <AssetOutput key={role} workspace={workspace.id} asset={id} label={outputNames[role] ?? role} />
        ))}
      </div>}
    </section>
  );
}
