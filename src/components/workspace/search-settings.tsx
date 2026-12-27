'use client';
import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import {
  ChartNoAxesCombined,
  CheckCircle2,
  ChevronRight,
  CircleHelp,
  Clock3,
  Layers,
  Play,
  Plus,
  RefreshCw,
  Search,
  SquareChartGantt,
  TriangleAlert,
  X,
} from 'lucide-react';
import { api, ApiError, type Workspace } from './api';
import { SnapshotAge } from './snapshot-age';
import { dashboardLink } from './navigation';
import { iamWrite } from './iam-api';
import { Modal, Problem } from './iam-dialogs';
import { formatTime } from './iam-model';
import { ProviderIcon } from './iam-icons';
import { AddService, Docs, Logs, Probe, Quota } from './search-dialogs';
import { ServiceEditor } from './search-editor';
import {
  description,
  forInstance,
  format,
  groups,
  health,
  priority,
  ref,
  remaining,
  serviceDraft,
  serviceGroups,
  servicePath,
  shortCredential,
  type Directory,
  type Filter,
  type Group,
  type Permission,
  type Product,
  type Receipt,
  type ServiceRow,
} from './search-model';
import './iam.css';
import './search.css';

type Props = { workspace: Workspace; username: string };
type Panel = 'catalog' | 'docs' | 'logs' | 'add' | 'today' | 'success' | 'latency' | 'available' | 'batch' | 'toggle' | 'quota' | 'group';
type Snapshot = { data: Directory; path: string; permission: Permission };
const perPage = 10;
function Metrics({ data, permission, open }: Snapshot & { open: (panel: Panel) => void }) {
  const m = data.metrics;
  if (!m || !permission('search.metrics.read')) return null;
  const metrics = [
    { id: 'available', label: '可用服务', Icon: Layers, value: format(m.available) + ' / ' + format(m.total) },
    { id: 'today', label: '今日调用', Icon: ChartNoAxesCombined, value: format(m.today) + ' 次' },
    { id: 'success', label: '成功率', Icon: CheckCircle2, value: m.success == null ? '—' : format(m.success) + '%' },
    {
      id: 'latency',
      label: '平均耗时',
      Icon: Clock3,
      value: m.average_ms == null ? '—' : format(m.average_ms) + ' ms',
    },
  ] as const;
  return (
    <section className="ss-metrics iam-card" data-qy-anchor="A-metrics">
      {metrics.map(({ id, label, Icon, value }) => (
        <button
          key={id}
          disabled={!permission(id === 'available' ? 'search.provider.list' : 'search.logs.read')}
          data-qy-action={'A-metrics.' + id + ' A-metrics.' + id + '_details'}
          onClick={() => open(id)}
        >
          <span>
            <Icon size={22} strokeWidth={1.85} />
            {label}
            {id === 'available' && <i className={'ss-dot' + (m.available ? ' ss-live' : '')} />}
          </span>
          <strong>{value}</strong>
        </button>
      ))}
    </section>
  );
}

function ServiceTable({
  data,
  permission,
  shown,
  active,
  sort,
  ascending,
  category,
  categorize,
  query,
  search,
  focus,
  show,
  offset,
  page,
  busy,
}: Snapshot & {
  shown: Group[];
  active?: ServiceRow;
  sort: () => void;
  ascending: boolean;
  category: Filter;
  categorize: (value: Filter) => void;
  query: string;
  search: (s: string) => void;
  focus: (r: ServiceRow) => void;
  show: (panel: Panel, row?: ServiceRow) => void;
  offset: number;
  page: (n: number) => void;
  busy: boolean;
}) {
  const visible = shown.slice(offset * perPage, offset * perPage + perPage);
  const rows = visible.map((g) => ({
    group: g,
    row: g.rows.find((r) => ref(r) === (active && ref(active))) ?? g.rows[0],
    subtitle: description(g),
  }));
  return (
    <section data-qy-anchor="A-table" data-qy-action="A-table.list" className="iam-card ss-table">
      <div className="ss-pair ss-heading">
        <h2>服务商管理</h2>
        <div className="ss-find" data-qy-anchor="A-find">
          <Search size={20} />
          <input
            aria-label="搜索服务商"
            placeholder="搜索服务商"
            data-qy-action="A-find.search"
            value={query}
            onChange={(e) => search(e.target.value)}
          />
          {!!query && (
            <button aria-label="清空搜索" data-qy-action="A-find.clear" onClick={() => search('')}>
              <X size={18} />
            </button>
          )}
        </div>
      </div>
      <nav className="ss-tabs" aria-label="服务分类" data-qy-anchor="A-tabs">
        {(Object.keys(groups) as Filter[]).map((key) => (
          <button
            key={key}
            aria-pressed={category === key}
            data-qy-action={'A-tabs.' + key}
            onClick={() => categorize(key)}
          >
            {groups[key]}
          </button>
        ))}
      </nav>
      {!!rows.length ? (
        <div className="ss-scroll" role="region" aria-label="服务商列表，可水平滚动查看余量与操作" tabIndex={0}>
          <div className="ss-table-head">
            <span>服务商</span>
            <span>API Key</span>
            <span>资源包余量</span>
            <span>今日调用</span>
            <button
              data-qy-anchor="A-priority"
              data-qy-action="A-priority.sort"
              aria-label={ascending ? '按优先级降序' : '按优先级升序'}
              onClick={sort}
            >
              优先级
              <svg width="12" height="16" viewBox="0 0 12 16" aria-hidden="true" fill="currentColor">
                <path d="M1 7 6 1 11 7Z" opacity={ascending ? 1 : 0.58} />
                <path d="M1 9 6 15 11 9Z" opacity={!ascending ? 1 : 0.58} />
              </svg>
            </button>
            <span>启用</span>
          </div>
          <div className="ss-table-body">
            <div className="ss-items">
              {rows.map(({ group, row, subtitle }, index) => {
                const { instance, product } = row;
                const selected = active?.product.provider === group.provider;
                const allowed = forInstance(permission, instance);
                const title =
                  group.rows.length > 1
                    ? group.rows.length + ' 个可选产品或实例 · 点击展开'
                    : (instance?.alias ?? product.name);
                return (
                  <button
                    key={group.provider}
                    data-qy-anchor={index === 0 ? 'A-row' : undefined}
                    data-qy-action="A-row.select A-table.expand"
                    disabled={!allowed('search.provider.read') || busy}
                    data-order={index}
                    className="ss-item"
                    aria-pressed={selected}
                    title={title}
                    onClick={() => (selected && group.rows.length > 1 ? show('group', row) : focus(row))}
                  >
                    <span className="ss-name">
                      <ProviderIcon name={product.provider} />
                      <span>
                        <strong>{group.provider}</strong>
                        {subtitle && <small>{subtitle}</small>}
                      </span>
                    </span>
                    <span title="凭据版本编号，非密钥尾号" className={instance?.configured ? 'ss-key' : 'ss-muted'}>
                      {allowed('search.credentials.status') && product.fields.length ? shortCredential(instance) : '—'}
                    </span>
                    <span />
                    <span>{allowed('search.metrics.read') ? format(instance?.today) : '—'}</span>
                    <span>{['search', 'fetch'].includes(product.family) ? priority(row) : '—'}</span>
                  </button>
                );
              })}
            </div>
            <div className="ss-usage" data-qy-anchor="A-quota">
              {rows.map(({ group, row }, i) => {
                const { quota, config } = row.instance ?? {};
                const pct = remaining(quota);
                const alert = quota?.remaining != null && config && quota.remaining <= config.threshold;
                const visible = !!row.instance && forInstance(permission, row.instance)('search.quota.read');
                return (
                  <button
                    key={group.provider}
                    data-order={i}
                    onClick={() => show('quota', row)}
                    data-qy-action="A-quota.inspect"
                    disabled={!visible}
                    title={
                      visible
                        ? format(quota?.remaining) + ' ' + (quota?.unit ?? row.product.unit) + ' · 查看余量详情'
                        : undefined
                    }
                  >
                    {!visible || !row.instance?.configured ? (
                      '—'
                    ) : pct === null ? (
                      quota?.remaining == null ? (
                        '暂不可查'
                      ) : (
                        format(quota.remaining) + ' ' + quota.unit
                      )
                    ) : (
                      <span className={'ss-ratio' + (alert ? ' ss-low' : '')}>
                        <span>
                          {pct}%{alert && <TriangleAlert color="#ff9612" fill="#ff9612" size={17} />}
                        </span>
                        <progress value={Math.min(100, pct)} max={100} />
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
            <div data-qy-anchor="A-switch" className="ss-switches">
              {rows.map(({ group, row }, i) => {
                const enabled = !!row.instance?.enabled;
                return (
                  <div key={group.provider} data-order={i}>
                    <button
                      role="switch"
                      aria-label={(enabled ? '停用' : '启用') + (row.instance?.alias ?? row.product.name)}
                      className="ss-switch"
                      disabled={
                        !row.instance ||
                        busy ||
                        !forInstance(permission, row.instance)(
                          'search.provider.toggle',
                          enabled ? 'search.provider.disable' : 'search.provider.enable',
                        )
                      }
                      aria-checked={enabled}
                      data-qy-action={enabled ? 'A-switch.disable' : 'A-switch.enable'}
                      onClick={() => show('toggle', row)}
                    />
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      ) : (
        <div className="ss-empty">
          {data.products.length ? '没有符合筛选条件的产品。' : '当前工作区还没有已登记的服务产品。'}
        </div>
      )}
      <footer className="ss-pair ss-table-bottom">
        <button
          data-qy-action="A-table.list"
          title={'当前工作区可见 ' + data.products.length + ' 个产品、' + data.instances.length + ' 个实例'}
          onClick={() => show('catalog')}
        >
          共 {shown.length} 个服务
        </button>
        {shown.length > perPage && (
          <div className="iam-pair">
            <button data-qy-action="A-table.list" disabled={!offset} onClick={() => page(offset - 1)}>
              上一页
            </button>
            <span>
              {offset + 1}/{Math.ceil(shown.length / perPage)}
            </span>
            <button
              data-qy-action="A-table.list"
              disabled={(offset + 1) * perPage >= shown.length}
              onClick={() => page(offset + 1)}
            >
              下一页
            </button>
          </div>
        )}
        {permission('search.provider.test_batch', 'search.provider.test') && (
          <button
            className="iam-outline"
            data-qy-anchor="A-batch"
            data-qy-action="A-batch.submit"
            disabled={busy || !data.instances.length}
            onClick={() => show('batch')}
          >
            <Play size={20} />
            批量测试
          </button>
        )}
      </footer>
    </section>
  );
}

export function SearchSettings(props: Props) {
  return <ServiceWorkspace key={props.workspace.id + ':' + props.username} {...props} />;
}
function ServiceWorkspace({ workspace, username }: Props) {
  const params = useSearchParams();
  const path = servicePath(workspace.id);
  const permission = (...keys: string[]) =>
    !!workspace.permissions && keys.every((k) => workspace.permissions?.allowed.includes(k));
  const directory = useQuery({
    queryKey: [path, username, 'services'],
    enabled: permission('search.provider.list'),
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
    queryFn: ({ signal }) => api<Directory>(path, { signal }),
  });
  const [selected, choose] = useState(params.get('instance') ?? '');
  const [creating, create] = useState<Product>();
  const [category, categorize] = useState<Filter>('all');
  const [query, search] = useState('');
  const [page, move] = useState(0);
  const [ascending, sort] = useState(true);
  const [panel, open] = useState<Panel>();
  const [focusRow, inspect] = useState<ServiceRow>();
  const [editorMode, begin] = useState<'options' | 'add'>();
  const [iteration, reset] = useState(0);
  const [message, announce] = useState('');
  const [error, fail] = useState<unknown>();
  const [saving, lock] = useState(false);
  const dirty = useRef(false);
  const signature = JSON.stringify(workspace.permissions?.clock);
  const lastVersion = useRef(signature);
  const refetch = directory.refetch;
  useEffect(() => {
    if (lastVersion.current === signature) return;
    lastVersion.current = signature;
    if (workspace.permissions?.allowed.includes('search.provider.list')) void refetch();
  }, [signature, refetch, workspace.permissions]);
  useEffect(() => {
    const changed = (event: Event) => {
      dirty.current = !!(event as CustomEvent<boolean>).detail;
    };
    window.addEventListener('dataops-workspace-dirty', changed);
    return () => window.removeEventListener('dataops-workspace-dirty', changed);
  }, []);
  if (!permission('search.provider.list'))
    return <div className="iam-root ss-empty">当前账号无权查看搜索服务目录。</div>;
  if (!directory.data || (directory.error instanceof ApiError && [401, 403, 404].includes(directory.error.status)))
    return (
      <div className="iam-root ss-empty">
        {directory.isLoading ? (
          '正在读取服务配置…'
        ) : (
          <Problem error={directory.error} retry={() => void directory.refetch()} />
        )}
      </div>
    );
  const data = directory.data;
  const shown = serviceGroups(data, category, query, ascending);
  const all = serviceGroups(data, 'all', '', true);
  const selectedIndex = selected ? shown.findIndex((g) => g.rows.some((r) => ref(r) === selected)) : -1;
  const offset = selectedIndex >= 0
    ? Math.floor(selectedIndex / perPage)
    : Math.min(page, Math.max(0, Math.ceil(shown.length / perPage) - 1));
  const visible = shown.slice(offset * perPage, offset * perPage + perPage);
  const active = creating
    ? { product: creating, instance: undefined }
    : (visible.flatMap((g) => g.rows).find((r) => ref(r) === selected) ?? visible[0]?.rows[0]);
  const group = all.find((g) => g.provider === active?.product.provider);
  const shared = { data, path, permission };
  const dismiss = () => {
    open(undefined);
    fail(undefined);
  };
  const confirmLeave = () => !dirty.current || window.confirm('有未保存的配置或授权。确认放弃并清除临时凭据？');
  function clear() {
    create(undefined);
    begin(undefined);
    announce('');
    reset((n) => n + 1);
    dismiss();
  }
  function change(action: () => void) {
    if (!confirmLeave()) return;
    clear();
    action();
  }
  function focus(row: ServiceRow) {
    if (active && ref(active) === ref(row)) {
      dismiss();
      return;
    }
    change(() => choose(ref(row)));
  }
  function show(next: Panel, row?: ServiceRow) {
    inspect(row);
    open(next);
    fail(undefined);
  }
  async function refresh() {
    const result = await directory.refetch();
    if (result.error) fail(result.error);
    return result.data;
  }
  async function saved(message: string, id?: string) {
    clear();
    announce(message);
    const next = await refresh();
    if (id && next) {
      choose(id);
      categorize('all');
      search('');
      const index = serviceGroups(next, 'all', '', ascending).findIndex((g) =>
        g.rows.some((r) => r.instance?.id === id),
      );
      move(Math.max(0, Math.floor(index / perPage)));
    }
  }
  async function toggleService(row: ServiceRow) {
    const inst = row.instance;
    if (!inst || saving || !confirmLeave()) return;
    lock(true);
    fail(undefined);
    try {
      const ack = await iamWrite<Receipt>(path, { ...serviceDraft(row.product, inst), enabled: !inst.enabled });
      await saved(inst.alias + (inst.enabled ? ' 已停用' : ' 已启用') + ' · 版本 ' + ack.version, ack.id);
    } catch (e) {
      fail(e);
    } finally {
      lock(false);
    }
  }
  return (
    <section className="iam-root ss-root">
      <nav className="ss-nav">
        <div data-qy-anchor="A-breadcrumb">
          {permission('settings.open') ? (
            <a
              data-qy-action="A-breadcrumb.open"
              href={dashboardLink({ workspace: workspace.id, view: 'model-settings' })}
            >
              系统设置
            </a>
          ) : (
            <span>系统设置</span>
          )}
          <span>/</span>
          <strong>搜索服务</strong>
        </div>
        {permission('search.status.read') && (
          <button
            data-qy-anchor="A-refresh"
            data-qy-action="A-refresh.refresh"
            title={'更新时间 ' + formatTime(data.updated_at) + ' · 刷新不会清除草稿或发起探测'}
            onClick={() => void refresh()}
            disabled={directory.isFetching}
          >
            <RefreshCw size={20} />
            {directory.isFetching ? '刷新中' : <SnapshotAge at={Date.parse(data.updated_at)} />}
          </button>
        )}
        {permission('search.help.read') && (
          <button data-qy-anchor="A-help" data-qy-action="A-help.docs" aria-label="帮助" onClick={() => show('docs')}>
            <CircleHelp size={24} strokeWidth={1.7} />
          </button>
        )}
      </nav>
      <header className="ss-header">
        <h1>搜索服务</h1>
        {workspace.visual_fixture === true && <span>示例数据</span>}
        <div>
          {permission('search.logs.read') && (
            <button
              className="iam-outline"
              data-qy-anchor="A-log"
              data-qy-action="A-log.view"
              onClick={() => show('logs')}
            >
              <SquareChartGantt size={21} />
              调用日志
            </button>
          )}
          {permission('search.provider.create') && (
            <button
              className="iam-primary"
              data-qy-anchor="A-add"
              data-qy-action="A-add.picker"
              onClick={() => show('add')}
            >
              <Plus size={26} />
              添加服务
            </button>
          )}
        </div>
      </header>
      <Metrics {...shared} open={show} />
      {!panel && <Problem error={error || directory.error} retry={() => void refresh()} />}
      {message && (
        <div className="iam-status" role="status">
          {message}
          <button data-qy-action="A-detail.read" onClick={() => announce('')} aria-label="关闭通知">
            <X size={16} />
          </button>
        </div>
      )}
      <div className="ss-main">
        <ServiceTable
          {...shared}
          active={active}
          shown={shown}
          sort={() => change(() => sort(!ascending))}
          ascending={ascending}
          category={category}
          categorize={(key) =>
            change(() => {
              categorize(key);
              move(0);
              choose('');
            })
          }
          query={query}
          search={(s) =>
            change(() => {
              search(s);
              move(0);
              choose('');
            })
          }
          focus={focus}
          show={show}
          page={(n) =>
            change(() => {
              move(n);
              choose('');
            })
          }
          offset={offset}
          busy={saving}
        />
        {active && group && forInstance(permission, active.instance)('search.provider.read') ? (
          <ServiceEditor
            key={iteration + ':' + ref(active)}
            {...shared}
            group={group}
            row={active}
            workspace={workspace.id}
            username={username}
            permission={forInstance(permission, active.instance)}
            focus={focus}
            openGroup={() => show('group', active)}
            initial={editorMode}
            saved={saved}
            reset={clear}
            refresh={() => void refresh()}
          />
        ) : (
          <section className="iam-card ss-empty">{active ? '没有查看服务详情的权限。' : '暂无选中的服务。'}</section>
        )}
      </div>
      {panel === 'docs' && <Docs product={active?.product} close={dismiss} />}
      {panel === 'add' && (
        <AddService
          data={data}
          close={dismiss}
          create={(product) =>
            change(() => {
              create(product);
              begin('add');
              categorize('all');
              search('');
            })
          }
        />
      )}
      {(panel === 'logs' || panel === 'today' || panel === 'success' || panel === 'latency') && (
        <Logs
          {...shared}
          kind={panel === 'logs' ? undefined : 'business'}
          metric={panel === 'logs' ? undefined : panel}
          instance={focusRow?.instance?.id}
          close={dismiss}
        />
      )}
      {panel === 'catalog' && (
        <Modal title="服务目录" close={dismiss}>
          <p>
            工作区可见 {all.length} 家服务商、{data.products.length} 个产品、{data.instances.length} 个实例。
          </p>
          {all.map((g) => (
            <details key={g.provider}>
              <summary>{g.provider}</summary>
              {g.rows.map((r) => (
                <p key={ref(r)}>
                  {r.product.name} · {r.instance ? r.instance.alias + ' · 版本 ' + r.instance.version : '未配置'}
                </p>
              ))}
            </details>
          ))}
        </Modal>
      )}
      {panel === 'available' && (
        <Modal title="可用服务明细" close={dismiss}>
          <p>
            按实例计数，需已启用、配置完整且仍在健康有效期内。今日测试 {format(data.metrics?.tests)} 次，业务 P95{' '}
            {format(data.metrics?.p95_ms)} ms。
          </p>
          {!data.instances.length && <p>还没有已保存的实例。</p>}
          {data.instances
            .filter((i) => i.actions.includes('search.metrics.read'))
            .map((i) => (
              <div className="iam-history-row" key={i.id}>
                <span>
                  {i.alias} · 版本 {i.version}
                </span>
                <span>{health[i.health] ?? i.health}</span>
              </div>
            ))}
        </Modal>
      )}
      {panel === 'batch' && <Probe {...shared} close={dismiss} refresh={() => void refresh()} />}
      {panel === 'quota' && focusRow?.instance && (
        <Quota
          {...shared}
          permission={forInstance(permission, focusRow.instance)}
          close={dismiss}
          instance={focusRow.instance}
          product={focusRow.product}
          reload={(text) => {
            dismiss();
            announce(text);
            void refresh();
          }}
          usage={() => show('logs', focusRow)}
          alerts={() =>
            change(() => {
              choose(ref(focusRow));
              begin('options');
            })
          }
        />
      )}
      {panel === 'toggle' && focusRow?.instance && (
        <Modal busy={saving} title={focusRow.instance.enabled ? '停用实例' : '启用实例'} close={dismiss}>
          <p>
            确认立即{focusRow.instance.enabled ? '停用' : '启用'}「{focusRow.instance.alias}」版本{' '}
            {focusRow.instance.version}？本操作将直接提交，取消其他草稿不会撤销它。
          </p>
          <Problem error={error} />
          <footer className="iam-footer">
            <button className="iam-outline" disabled={saving} onClick={dismiss}>
              取消
            </button>
            <button className="iam-primary" disabled={saving} onClick={() => void toggleService(focusRow)}>
              确认{focusRow.instance.enabled ? '停用' : '启用'}
            </button>
          </footer>
        </Modal>
      )}
      {panel === 'group' && group && (
        <Modal title={group.provider + ' · 产品与实例'} close={dismiss}>
          {group.rows.map((r) => (
            <button className="iam-history-row" key={ref(r)} onClick={() => focus(r)}>
              <span>
                {r.product.name} · {groups[r.product.family]}
                <small>
                  {r.instance
                    ? r.instance.alias +
                      ' · 版本 ' +
                      r.instance.version +
                      ' · ' +
                      (health[r.instance.health] ?? r.instance.health)
                    : '未创建实例'}
                </small>
              </span>
              <ChevronRight size={18} />
            </button>
          ))}
          {permission('search.provider.create') && (
            <button className="iam-outline" onClick={() => show('add')}>
              <Plus size={17} />
              添加实例
            </button>
          )}
        </Modal>
      )}
    </section>
  );
}
