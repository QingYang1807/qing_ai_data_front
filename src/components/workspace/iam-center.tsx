'use client';

import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowRight,
  Check,
  ChevronDown,
  CircleHelp,
  Plus,
  RefreshCw,
  Save,
  Search,
  SquareChartGantt,
  UsersRound,
  X,
  Zap,
} from 'lucide-react';
import { ApiError, type Workspace } from './api';
import { SnapshotAge } from './snapshot-age';
import { dashboardLink } from './navigation';
import {
  addedRoleRules,
  fetchDirectory,
  fetchSubject,
  hasPreview,
  iamPath,
  iamWrite,
  resolveGrants,
  subscribePermissions,
} from './iam-api';
import {
  amend,
  deadline,
  defaultScope,
  describeChange,
  describeScope,
  directRule,
  formatTime,
  makeRule,
  modeNames,
  moduleNames,
  stateNames,
  visibleRoles,
  type Capability,
  type Change,
  type Mode,
  type Scope,
  type Subject,
} from './iam-model';
import {
  AccessByUser,
  BulkDialog,
  CommitDialog,
  HistoryDialog,
  Modal,
  Problem,
  ReviewDialog,
  RoleDialog,
  RolePicker,
  ScopeDialog,
  UserPicker,
} from './iam-dialogs';
import { Explanation, Matrix, Mark } from './iam-matrix';
import './iam.css';

type Props = { workspace: Workspace; username: string; sample?: boolean };
type Panel =
  | 'help'
  | 'history'
  | 'user'
  | 'role'
  | 'add'
  | 'scope'
  | 'module'
  | 'bulk'
  | 'commit'
  | 'review'
  | 'direct'
  | 'why'
  | 'inherited'
  | 'conflict'
  | 'members';
const PAGE = 6;
const uncached = { gcTime: 0, staleTime: Infinity, retry: false, refetchOnWindowFocus: false };
let sequence = 0;

export function PermissionCenter(props: Props) {
  return <Editor key={JSON.stringify([props.workspace.tenant_id, props.workspace.id, props.username])} {...props} />;
}

function Editor({ workspace, username, sample }: Props) {
  const params = useSearchParams();
  const path = iamPath(workspace.id);
  const [epoch, restart] = useState(0);
  const [tick, recalculate] = useState(0);
  const [id, identify] = useState(params.get('iamUser') ?? '');
  const [moduleId, setModule] = useState(params.get('iamModule') ?? 'search');
  const [search, find] = useState(params.get('iamKey') ?? '');
  const [page, move] = useState(0);
  const [focus, highlight] = useState(params.get('iamKey') ?? 'social.export');
  const [scope, limit] = useState<Scope>(() =>
    params.get('iamInstance') ? { resource: { instance: params.get('iamInstance')! } } : defaultScope,
  );
  const [changes, edit] = useState<Change[]>([]);
  const [pendingRebase, rebase] = useState<Change[]>([]);
  const [stale, invalidate] = useState(false);
  const [message, report] = useState('');
  const [panel, open] = useState<Panel | undefined>(params.get('iam') === 'audit' ? 'history' : undefined);
  const [role, showRole] = useState<Subject>();
  const [reviewKey, showCap] = useState('');
  const [syncing, setSyncing] = useState(false);
  const [syncError, setSyncError] = useState<Error>();
  const directory = useQuery({
    ...uncached,
    queryKey: [path, username, epoch, 'directory'],
    queryFn: ({ signal }) => fetchDirectory(path, signal),
  });
  const me = directory.data?.me;
  const base = me?.clock;
  const permission = (...keys: string[]) => !!me && keys.every((k) => me.allowed.includes(k));
  const catalog = directory.data?.catalog.items ?? [];
  const people = directory.data?.people.items ?? [];
  const users = people.filter((p) => p.kind === 'user');
  const user = id ? users.find((p) => p.id === id) : users[0];
  const userId = user?.id;
  const policy = useQuery({
    ...uncached,
    queryKey: [path, username, epoch, base, userId, 'subject', tick],
    enabled: !!base && !!userId,
    queryFn: ({ signal }) => fetchSubject(path, base!, 'user', userId!, signal),
  });
  const members = policy.data?.membership ?? [];
  const attaching = changes.flatMap((c) => (c.op === 'attach_role' ? [c.role_id] : []));
  const extraRules = useQuery({
    ...uncached,
    queryKey: [path, username, epoch, base, attaching, 'extra-rules'],
    enabled: !!base && attaching.length > 0,
    queryFn: ({ signal }) => addedRoleRules(path, base!, attaching, signal),
  });
  const rules = [...(policy.data?.rules ?? []), ...(extraRules.data ?? [])];
  const bindings = visibleRoles(userId ?? '', members, changes);
  const allRoles = people.filter((p) => p.kind === 'role');
  const roles = bindings.flatMap((b) => allRoles.filter((r) => r.id === b.role_id));
  const available = allRoles.filter((r) => r.source === 'custom' && !bindings.some((b) => b.role_id === r.id));
  const filter = search.trim().toLowerCase();
  const modules = [...new Set(catalog.map((c) => c.module))];
  const activeModule = modules.includes(moduleId) ? moduleId : 'all';
  const filtered = catalog.filter(
    (c) =>
      (activeModule === 'all' || c.module === activeModule) &&
      (!filter ||
        [c.key, c.display, c.module, c.owner, ...c.bindings.map((b) => b.kind + ' ' + b.entry_id)]
          .join(' ')
          .toLowerCase()
          .includes(filter)),
  );
  const offset = Math.min(page, Math.max(0, Math.ceil(filtered.length / PAGE) - 1));
  const rows = filtered.slice(offset * PAGE, (offset + 1) * PAGE);
  const active = rows.find((c) => c.key === focus) ?? rows[0];
  const pending = catalog.reduce<Capability | undefined>((latest, cap) => {
    if (cap.state !== 'pending') return latest;
    return !latest || (cap.updated_at ?? 0) > (latest.updated_at ?? 0) ? cap : latest;
  }, undefined);
  const reviewing = catalog.find((c) => c.key === reviewKey);
  const targets = rows.map((c) => ({ user_id: userId ?? '', key: c.key, resource: scope.resource }));
  const dirty = changes.length > 0;
  const requestKey = [path, username, epoch, base, userId, targets, tick];
  const ready = !!base && !!policy.data && targets.length > 0 && !stale;
  const current = useQuery({
    ...uncached,
    queryKey: [...requestKey, 'effective'],
    enabled: ready,
    queryFn: ({ signal }) =>
      resolveGrants(path, { base: base!, request_seq: ++sequence, targets, changes: [] }, signal),
  });
  const candidate = useQuery({
    ...uncached,
    queryKey: [...requestKey, 'preview', changes],
    enabled: ready && dirty && permission('iam.grants.preview'),
    queryFn: ({ signal }) => resolveGrants(path, { base: base!, request_seq: ++sequence, targets, changes }, signal),
  });
  const preview =
    hasPreview(candidate.data) && !candidate.isFetching && !candidate.error && !stale ? candidate.data : undefined;
  const reply = preview ?? current.data;
  const decision = (key: string) => (stale ? undefined : reply?.rows.find((row) => row.target.key === key));
  const selected = active ? decision(active.key) : undefined;
  const resultError = extraRules.error ?? (dirty ? candidate.error : current.error);
  const conflicted = stale || (resultError instanceof ApiError && resultError.status === 409);
  const canSubmit =
    !!preview?.can_commit && !extraRules.isFetching && !resultError && permission('iam.grants.commit') && !conflicted;
  const eventPermission = permission('iam.grants.subscribe');
  const savedQuery = params.get('iam');
  const pastQuery = useRef(savedQuery);

  useEffect(() => {
    if (savedQuery === pastQuery.current) return;
    pastQuery.current = savedQuery;
    const task = window.setTimeout(() => open(savedQuery === 'audit' ? 'history' : undefined), 0);
    return () => clearTimeout(task);
  }, [savedQuery]);
  useEffect(() => {
    const announce = (value: boolean) => window.dispatchEvent(new CustomEvent('dataops-iam-dirty', { detail: value }));
    announce(dirty);
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener('beforeunload', warn);
    return () => {
      announce(false);
      window.removeEventListener('beforeunload', warn);
    };
  }, [dirty]);
  useEffect(() => {
    if (!base || stale) return;
    return subscribePermissions(path, base, eventPermission, (clock) => {
      window.dispatchEvent(new Event('dataops-permissions-changed'));
      if (!clock) {
        invalidate(true);
        open(undefined);
        return;
      }
      if (dirty) {
        invalidate(true);
        open('conflict');
      } else restart((n) => n + 1);
    });
  }, [base, path, eventPermission, dirty, stale]);
  useEffect(() => {
    if (stale) return;
    const nextCheck = me?.recheck_at ? Date.parse(me.recheck_at) : Infinity;
    const when = Math.min(nextCheck, reply ? deadline(reply) : Infinity);
    if (!Number.isFinite(when)) return;
    const timeout = window.setTimeout(
      () => {
        if (nextCheck <= Date.now()) {
          window.dispatchEvent(new Event('dataops-permissions-changed'));
          if (dirty) {
            invalidate(true);
            open('conflict');
          } else restart((n) => n + 1);
          return;
        }
        recalculate((n) => n + 1);
        open((old) => (old === 'commit' ? undefined : old));
      },
      Math.min(2147483647, Math.max(250, when - Date.now() + 20)),
    );
    return () => window.clearTimeout(timeout);
  }, [reply, stale, me?.recheck_at, dirty]);

  function close() {
    open(undefined);
  }
  function conflict() {
    invalidate(true);
    open('conflict');
  }
  function reload(text = '') {
    edit([]);
    invalidate(false);
    report(text);
    close();
    restart((n) => n + 1);
    window.dispatchEvent(new Event('dataops-permissions-changed'));
  }
  function allowDiscard() {
    return !dirty || window.confirm('当前有 ' + changes.length + ' 项尚未保存的授权修改，放弃这些修改并继续？');
  }
  function choose(next: string) {
    if (next !== userId) {
      if (!allowDiscard()) return;
      edit([]);
      identify(next);
      report('');
      rebase([]);
      if (stale) reload();
    }
    close();
  }
  function moduleSelect(next: string, q = '') {
    setModule(next);
    find(q);
    move(0);
    close();
  }
  function inspect(p?: Subject) {
    if (!permission('iam.role.read')) return;
    showRole(p);
    open('role');
  }
  function review(cap: Capability) {
    showCap(cap.key);
    open('review');
  }
  function setChanges(additions: Change[]) {
    if (stale) return;
    const next = amend(changes, additions, rules, members);
    if (next.length > 200) {
      report('每次最多提交 200 项变更，请先保存现有修改。');
      return;
    }
    edit(next);
    report('');
    close();
  }
  function canEdit(p: Subject, m: Mode) {
    return (
      !conflicted &&
      !!policy.data &&
      !extraRules.isFetching &&
      !extraRules.isError &&
      permission(
        'iam.grants.preview',
        'iam.' + p.kind + '.assign_policy',
        'iam.grants.' + (m === 'allow' ? 'write' : m === 'deny' ? 'deny' : 'revoke'),
      )
    );
  }
  function mode(p: Subject, c: Capability) {
    return directRule(p, c.key, scope.resource, rules, changes)?.op ?? 'inherit';
  }
  function update(p: Subject, cap: Capability, m: Mode) {
    if (!canEdit(p, m) || cap.state !== 'verified') return;
    highlight(cap.key);
    setChanges([makeRule(p, cap, scope, m)]);
  }
  function select(cap: Capability, details = false) {
    highlight(cap.key);
    if (cap.state !== 'verified') review(cap);
    else if (cap.key.startsWith('search.credentials.') || details) open('why');
  }
  async function sync() {
    if (syncing || !allowDiscard()) return;
    setSyncError(undefined);
    setSyncing(true);
    try {
      await iamWrite(path + '/sync', {});
      reload('可信目录已同步。');
    } catch (e) {
      setSyncError(e as Error);
    } finally {
      setSyncing(false);
    }
  }
  function refresh() {
    if (dirty) {
      open('conflict');
      return;
    }
    reload();
  }
  const bad = directory.error || policy.error;
  if (bad)
    return (
      <section className="iam-root">
        <Problem error={bad} retry={refresh} />
      </section>
    );
  if (!me || !base || policy.isLoading)
    return (
      <div role="status" className="iam-root iam-empty">
        正在读取权限和成员…
      </div>
    );
  if (!user)
    return (
      <section className="iam-root iam-empty">
        未找到可管理的用户。
        {id && (
          <button className="iam-link" onClick={() => choose('')}>
            返回当前工作区
          </button>
        )}
      </section>
    );
  const data = { path, base, permission, people, catalog, close };
  const completion = { ...data, reload, conflict };
  const detail = panel === 'inherited' ? roles : panel === 'direct' ? [user] : [...roles, user];
  const scoped = Object.keys(scope.resource).length > 0;
  const description = describeScope(scope.resource);
  const subjectName = (id?: string) => people.find((p) => p.id === id)?.display ?? id;
  const openEditor = dirty && !conflicted;
  return (
    <section className="iam-root">
      <header className="iam-header">
        <nav className="iam-tools">
          <div className="iam-crumb" data-qy-anchor="P-crumb">
            {permission('settings.open') ? (
              <a
                data-qy-action="P-crumb.back"
                href={dashboardLink({ workspace: workspace.id, view: 'model-settings' })}
              >
                系统设置
              </a>
            ) : (
              <span>系统设置</span>
            )}
            <i>/</i>
            <strong>权限中心</strong>
          </div>
          <button
            className="iam-refresh"
            data-qy-anchor="P-refresh"
            data-qy-action="P-refresh.read P-refresh.subscribe"
            title={'策略版本 ' + base.policy + ' · 目录版本 ' + base.catalog + ' · 点击刷新'}
            onClick={refresh}
          >
            <RefreshCw size={21} strokeWidth={1.8} />
            {stale ? '需要刷新' : <SnapshotAge at={directory.dataUpdatedAt} />}
          </button>
          <button
            className="iam-help"
            data-qy-anchor="P-help"
            data-qy-action="P-help.show"
            aria-label="授权说明"
            onClick={() => open('help')}
          >
            <CircleHelp size={25} strokeWidth={1.6} />
          </button>
        </nav>
        <div className="iam-titlebar">
          <h1>权限中心</h1>
          {sample && <span>示例数据</span>}
          <div className="iam-buttons">
            {permission('iam.audit.read') && (
              <button
                className="iam-outline"
                data-qy-anchor="P-history"
                data-qy-action="P-history.list"
                onClick={() => open('history')}
              >
                <SquareChartGantt size={24} />
                变更记录
              </button>
            )}
            {permission('iam.grants.preview') && (
              <button
                data-qy-anchor="P-save"
                data-qy-action="P-save.preview"
                className="iam-primary"
                title={!dirty ? '请先修改授权' : canSubmit ? '预览并确认修改' : '等待有效的变更预览'}
                disabled={!canSubmit}
                onClick={() => open('commit')}
              >
                <Save size={24} />
                保存授权
              </button>
            )}
          </div>
        </div>
      </header>
      {pending && permission('iam.registry.events') && (
        <section className="iam-notice" data-qy-anchor="P-notice" data-qy-action="P-notice.events">
          <strong>
            <Zap size={31} fill="currentColor" />
            新增能力已自动注册
          </strong>
          <button
            className="iam-new"
            data-qy-anchor="P-newcap"
            data-qy-action="P-newcap.open"
            onClick={() => review(pending)}
          >
            <span>{pending.display.replace(/^([A-Za-z]+)\s+/, '$1 · ')}</span>
            <em>待核验</em>
          </button>
          <span>默认拒绝</span>
          {permission('iam.registry.review') && (
            <button
              data-qy-anchor="P-review"
              data-qy-action="P-review.inspect"
              className="iam-review"
              onClick={() => review(pending)}
            >
              去核验 <ArrowRight size={24} />
            </button>
          )}
        </section>
      )}
      <div className="iam-principals iam-card">
        <div className="iam-user-label">
          <b>授权用户</b>
          <button
            className="iam-user iam-outline"
            data-qy-anchor="P-principal"
            data-qy-action="P-principal.find"
            onClick={() => open('user')}
            title={user.display + ' · ' + user.id}
          >
            <span>{user.display[0]}</span>
            <strong>{user.display}</strong>
            <ChevronDown size={21} />
          </button>
        </div>
        <div className="iam-roles-label">
          <span>角色组合</span>
          <div className="iam-roles" data-qy-anchor="P-roles" data-qy-action="P-roles.list">
            {roles.map((p) => {
              const binding = bindings.find((b) => b.role_id === p.id);
              return (
                <div
                  key={p.id}
                  className="iam-chip"
                  title={
                    (binding?.source === 'workspace' ? '来自工作区身份' : '直接绑定') +
                    ' · ' +
                    formatTime(binding?.until)
                  }
                >
                  <button
                    onClick={() => inspect(p)}
                    data-qy-action="P-roles.detail"
                    disabled={!permission('iam.role.read')}
                  >
                    <UsersRound size={27} />
                    <strong>{p.display}</strong>
                  </button>
                  {binding?.source !== 'workspace' && permission('iam.membership.remove', 'iam.grants.preview') && (
                    <button
                      aria-label={'移除角色' + p.display}
                      data-qy-action="P-roles.remove"
                      disabled={stale}
                      onClick={() => setChanges([{ op: 'detach_role', user_id: user.id, role_id: p.id }])}
                    >
                      <X size={19} />
                    </button>
                  )}
                </div>
              );
            })}
            {!roles.length && <small>未绑定角色</small>}
          </div>
          {permission('iam.role.read') && (
            <button
              data-qy-anchor="P-add"
              data-qy-action="P-add.picker"
              className="iam-outline iam-add"
              onClick={() => open('add')}
            >
              <Plus size={23} />
              添加角色
            </button>
          )}
        </div>
        <div className="iam-scope-label">
          范围
          <button
            data-qy-anchor="P-scope"
            data-qy-action="P-scope.select"
            className="iam-outline"
            title={description}
            onClick={() => open('scope')}
          >
            <span>
              {scoped ? description : workspace.name}
              {(scope.until || scope.from_time) && ' · 限时'}
            </span>
            <ChevronDown size={21} />
          </button>
        </div>
      </div>
      {message && (
        <div className="iam-status" data-qy-action="P-save.readback" role="status">
          {message}
          <button aria-label="关闭通知" onClick={() => report('')}>
            <X size={18} />
          </button>
        </div>
      )}
      {dirty && (
        <div className="iam-status" role="status">
          <strong>未保存 {changes.length} 项</strong>
          {changes.some((c) => 'key' in c && c.principal.kind === 'role') && (
            <span>修改角色会影响该范围内的所有成员</span>
          )}
          {preview ? (
            <span>
              影响 {preview.members_affected} 人 · 新增允许 {preview.access_gained} 人 · 失去允许 {preview.access_lost}{' '}
              人 {preview.blockers.join('、')}
            </span>
          ) : (
            !resultError && !conflicted && <span>计算中…</span>
          )}
          <button
            data-qy-action="P-save.discard"
            onClick={() => {
              if (allowDiscard()) reload();
            }}
          >
            放弃草稿
          </button>
        </div>
      )}
      {conflicted ? (
        <div className="iam-alert" role="alert">
          策略变更或连接中断，已暂停编辑。
          <button data-qy-action="P-save.conflict" onClick={refresh}>
            重新加载
          </button>
        </div>
      ) : (
        <Problem
          error={resultError}
          retry={() => (extraRules.error ? void extraRules.refetch() : recalculate((n) => n + 1))}
        />
      )}
      <div className="iam-content">
        <section className="iam-card iam-grants">
          <div className="iam-toolbar">
            <button
              data-qy-anchor="P-title"
              data-qy-action="P-title.module"
              className="iam-module"
              title="切换授权模块、批量设置或同步目录"
              onClick={() => open('module')}
            >
              {moduleNames[activeModule] ?? activeModule}授权
              <ChevronDown size={22} />
            </button>
            <div className="iam-search" data-qy-anchor="P-search">
              <Search size={23} />
              <input
                data-qy-action="P-search.find"
                aria-label="搜索能力"
                placeholder="搜索能力"
                value={search}
                onChange={(e) => {
                  find(e.target.value);
                  move(0);
                }}
              />
              {search && (
                <button
                  data-qy-action="P-search.clear"
                  aria-label="清除能力过滤"
                  onClick={() => {
                    find('');
                    move(0);
                  }}
                >
                  <X size={19} />
                </button>
              )}
            </div>
          </div>
          <Matrix
            user={user}
            roles={roles}
            capabilities={rows}
            active={active}
            dirty={dirty}
            error={!!resultError || conflicted}
            loading={!conflicted && (dirty ? candidate.isFetching : current.isFetching)}
            decision={decision}
            mode={mode}
            canEdit={canEdit}
            setMode={update}
            inspect={inspect}
            select={select}
          />
          <footer className="iam-legend">
            <button data-qy-anchor="P-legend" data-qy-action="P-legend.hint" onClick={() => open('help')}>
              <span>
                <span className="iam-square iam-allow">
                  <Check size={18} />
                </span>
                已勾选为角色授权
              </span>
              <span>
                <span className="iam-square iam-inherit" />
                未勾选为未授权
              </span>
            </button>
            {filtered.length > PAGE && (
              <div className="iam-pair" data-qy-action="P-matrix.more">
                <button data-qy-action="P-matrix.more" disabled={!offset} onClick={() => move(offset - 1)}>
                  上一页
                </button>
                <small>
                  {offset + 1} / {Math.ceil(filtered.length / PAGE)}
                </small>
                <button
                  data-qy-action="P-matrix.more"
                  disabled={(offset + 1) * PAGE >= filtered.length}
                  onClick={() => move(offset + 1)}
                >
                  下一页
                </button>
              </div>
            )}
          </footer>
        </section>
        <Explanation
          roles={roles}
          user={user}
          active={active}
          row={selected}
          dirty={dirty}
          open={(p) => (p === 'full' ? moduleSelect('all') : open(p))}
        />
      </div>
      {panel === 'help' && (
        <Modal title="授权说明" close={close}>
          <p>
            点击矩阵左上角的模块名切换模块、批量修改授权或同步目录。选择用户后，页面只显示当前工作区内的授权和成员关系。
          </p>
          <h3>角色与个人</h3>
          <p>
            勾选代表角色直接允许，空框表示未授予。取消勾选只撤销该条规则。点击右侧角色继承，可以设置显式拒绝。修改共享角色会影响该范围内的所有成员。工作区身份带入的角色应在成员管理中调整。
          </p>
          <p>
            个人允许仅为这个用户补权。继承会移除当前范围的个人规则。范围内任一显式拒绝优先。没有适用的允许时，默认拒绝。
          </p>
          <h3>授权边界</h3>
          <p>
            只有可委派的已核验能力才能授予他人。用户还必须满足资源、有效期和依赖约束。服务健康、额度和凭据另行检查。提交前，请核对预览中的变更与受影响成员。
          </p>
        </Modal>
      )}
      {panel === 'module' && (
        <Modal title="授权模块" close={close}>
          <div className="iam-pair">
            {permission('iam.grants.batch', 'iam.grants.preview') && (
              <button data-qy-action="P-matrix.bulk" className="iam-outline" onClick={() => open('bulk')}>
                批量设置
              </button>
            )}
            {permission('iam.registry.sync') && (
              <button
                data-qy-action="P-notice.sync"
                className="iam-outline"
                disabled={syncing}
                onClick={() => void sync()}
              >
                {syncing ? '同步中…' : '同步受信目录'}
              </button>
            )}
          </div>
          <Problem error={syncError} />
          {['all', ...modules].map((key) => (
            <button key={key} className="iam-history-row" onClick={() => moduleSelect(key)}>
              <span>
                {moduleNames[key] ?? key} ·{' '}
                {key === 'all' ? catalog.length : catalog.filter((c) => c.module === key).length}
              </span>
              {activeModule === key && <Check color="#1643ff" />}
            </button>
          ))}
        </Modal>
      )}
      {panel === 'members' && active && (
        <AccessByUser path={path} cap={active} users={users} scope={scope} base={base} choose={choose} close={close} />
      )}
      {panel === 'user' && <UserPicker people={people} selected={user.id} close={close} choose={choose} />}
      {panel === 'role' && (
        <RoleDialog
          {...completion}
          role={role}
          selectUser={choose}
          permission={(...keys) => permission(...keys) && (!dirty || keys.every((k) => k.endsWith('.read')))}
        />
      )}
      {panel === 'add' && (
        <RolePicker
          available={available}
          inspect={inspect}
          close={close}
          canCreate={!dirty && permission('iam.role.create')}
          create={() => inspect()}
          canAssign={!stale && permission('iam.membership.assign', 'iam.grants.preview')}
          attach={(ids) =>
            setChanges(ids.map((role_id) => ({ op: 'attach_role', role_id, user_id: user.id, until: scope.until })))
          }
        />
      )}
      {panel === 'scope' && (
        <ScopeDialog
          scope={scope}
          close={close}
          apply={(s) => {
            limit(s);
            close();
          }}
        />
      )}
      {panel === 'bulk' && (
        <BulkDialog
          catalog={filtered}
          people={[user, ...roles]}
          permission={permission}
          canEdit={canEdit}
          close={close}
          apply={(p, items, m) => setChanges(items.map((c) => makeRule(p, c, scope, m)))}
        />
      )}
      {panel === 'review' && reviewing && (
        <ReviewDialog
          {...completion}
          cap={reviewing}
          permission={(...keys) => !dirty && !stale && permission(...keys)}
        />
      )}
      {panel === 'history' && permission('iam.audit.read') && (
        <HistoryDialog
          {...data}
          restore={(items) => {
            if (!allowDiscard()) return;
            edit(items);
            report('已从历史版本创建恢复草稿。请核对预览，并按当前权限提交。');
            close();
          }}
        />
      )}
      {panel === 'commit' && preview && openEditor && (
        <CommitDialog {...completion} preview={preview} changes={changes} rules={rules} members={members} />
      )}
      {panel === 'conflict' && (
        <Modal title="重新加载授权版本" close={close}>
          <p>
            刷新会重新读取用户、角色和授权规则。可先选择需要保留的修改，再逐项与最新版本比较。所有修改均需重新预览与确认。
          </p>
          <ul>
            {changes.map((c, i) => (
              <li key={i}>{describeChange(c, people, catalog)}</li>
            ))}
          </ul>
          <footer className="iam-footer">
            <button className="iam-outline" data-qy-action="P-save.discard" onClick={() => reload()}>
              放弃修改并刷新
            </button>
            {permission('iam.grants.compare') && (
              <button
                className="iam-primary"
                data-qy-action="P-save.conflict"
                onClick={() => {
                  rebase(changes);
                  reload();
                }}
              >
                保留并对比
              </button>
            )}
          </footer>
        </Modal>
      )}
      {pendingRebase.length > 0 && (
        <Modal
          title="逐项对比新版本"
          close={() => {
            if (window.confirm('确认放弃剩余修改？')) rebase([]);
          }}
        >
          {pendingRebase.map((c, i) => {
            const old = 'key' in c ? directRule(c.principal, c.key, c.resource, rules, []) : undefined;
            const member = !('key' in c) && members.find((m) => m.role_id === c.role_id);
            const valid =
              'key' in c
                ? catalog.some((cap) => cap.key === c.key && cap.rev === c.rev && cap.state === 'verified') &&
                  people.some((p) => p.id === c.principal.id && p.kind === c.principal.kind)
                : c.user_id === user.id && allRoles.some((p) => p.id === c.role_id);
            function remove() {
              rebase(pendingRebase.filter((_, n) => n !== i));
            }
            return (
              <div className="iam-details" key={i}>
                <strong>{describeChange(c, people, catalog)}</strong>
                <p>
                  最新版本 ·{' '}
                  {'key' in c
                    ? old
                      ? describeChange(old, people, catalog)
                      : '无直接规则'
                    : member
                      ? '已绑定'
                      : '未绑定'}
                </p>
                {!valid && <p className="iam-warning">授权对象或能力版本已变化，不能重放。</p>}
                <div className="iam-pair">
                  <button className="iam-outline" onClick={remove}>
                    保留服务器版本
                  </button>
                  <button
                    className="iam-outline"
                    disabled={!valid}
                    onClick={() => {
                      setChanges(['key' in c ? { ...c, rule_id: old?.rule_id } : c]);
                      remove();
                    }}
                  >
                    重放到草稿
                  </button>
                </div>
              </div>
            );
          })}
        </Modal>
      )}
      {(panel === 'inherited' || panel === 'direct' || panel === 'why') && active && (
        <Modal
          title={
            active.display + ' · ' + (panel === 'inherited' ? '角色继承' : panel === 'direct' ? '个人授权' : '生效原因')
          }
          close={close}
        >
          <button className="iam-link" onClick={() => review(active)}>
            {active.key} · {stateNames[active.state]} · 查看能力信息
          </button>
          <p>
            当前版本 {base.policy} · {description}
          </p>
          {([selected?.current, selected?.draft] as const).map(
            (d, i) =>
              d && (
                <div key={i} className="iam-details">
                  <div className="iam-pair">
                    <strong>{i ? '保存后' : '当前生效'}</strong>
                    <Mark decision={d} />
                    <span>{d.reason}</span>
                  </div>
                  <small>
                    评估于 {formatTime(d.evaluated_at)} · 服务
                    {d.operational === 'available' ? '可用' : d.operational === 'unavailable' ? '不可用' : '状态未知'}
                  </small>
                  {d.recheck_at && <p>下次复核 {formatTime(d.recheck_at)}</p>}
                  <ul>
                    {d.sources.map((s, j) => (
                      <li key={j}>
                        {subjectName(s.ref) ?? s.kind} · {s.reason}
                        {s.valid_until && ' · 截至 ' + formatTime(s.valid_until)}
                      </li>
                    ))}
                  </ul>
                </div>
              ),
          )}
          {detail.map((p) => (
            <section key={p.id}>
              <div className="iam-pair">
                <strong>
                  {p.kind === 'role' ? '角色' : '用户'} · {p.display}
                </strong>
                {p.kind === 'role' && (
                  <small>成员关系至 {formatTime(bindings.find((b) => b.role_id === p.id)?.until)}</small>
                )}
              </div>
              {rules
                .filter((r) => r.key === active.key && r.principal.kind === p.kind && r.principal.id === p.id)
                .map((r, i) => (
                  <p key={i}>{describeChange(r, people, catalog)}</p>
                ))}
              <div className="iam-pair">
                {(['allow', 'deny', 'inherit'] as const).map((m) => (
                  <button
                    key={m}
                    className={mode(p, active) === m ? 'iam-primary' : 'iam-outline'}
                    data-qy-action={p.kind === 'role' && m === 'deny' ? 'P-columns.deny' : undefined}
                    disabled={!canEdit(p, m) || active.state !== 'verified'}
                    onClick={() => update(p, active, m)}
                  >
                    {m === 'inherit' && p.kind === 'role' ? '清除规则' : modeNames[m]}
                  </button>
                ))}
              </div>
            </section>
          ))}
          <div className="iam-pair">
            <button className="iam-outline" onClick={() => open('scope')}>
              设置范围与时限
            </button>
            <button className="iam-outline" onClick={() => open('members')}>
              查看各成员权限
            </button>
            {active.key.startsWith('search.credentials.') && (
              <button className="iam-outline" onClick={() => moduleSelect('all', 'search.credentials.')}>
                查看所有密钥操作
              </button>
            )}
          </div>
        </Modal>
      )}
    </section>
  );
}
