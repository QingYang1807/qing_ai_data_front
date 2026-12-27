'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Box,
  Building2,
  ChevronDown,
  ChevronUp,
  Clock3,
  Database,
  FileText,
  House,
  Layers,
  Link as LinkIcon,
  Users,
  UsersRound,
  LogOut,
  Menu,
  Search,
  Settings,
  ShieldPlus,
  SquareCheck,
  SquarePlay,
  Star,
  X,
  type LucideIcon,
} from 'lucide-react';
import { api, roleNames, post, type Workspace, type Tenant } from './api';
import { canOpenView, dashboardLink, type ConsoleView } from './navigation';
import { createUsage, usageKey, type UsageSnapshot } from './tool-usage';
import { toolIds } from './tool-library';
import './workspace-shell.css';

type View = 'governance' | 'social' | 'search-admin';
type Props = {
  view: View;
  workspace: Workspace;
  username: string;
  workspaces: Workspace[];
  tenants: Tenant[];
  children: ReactNode;
  logout: () => void;
  logoutError: Error | null;
};
type Menu = 'account' | 'scope';
type History = { items: { id: string; query: string }[] };

export function WorkspaceShell({
  view,
  workspace,
  username,
  workspaces,
  tenants,
  children,
  logout,
  logoutError,
}: Props) {
  const params = useSearchParams();
  const social = view === 'social',
    center = view === 'governance';
  const key = social ? 'S' : center ? 'P' : 'A';
  const router = useRouter(),
    cache = useQueryClient();
  const [popup, setPopup] = useState<Menu>(),
    [mobile, setMobile] = useState(false),
    [expanded, setExpanded] = useState(true);
  const [tenantId, setTenantId] = useState(workspace.tenant_id);
  const dirty = useRef(false),
    sidebar = useRef<HTMLElement>(null);
  const { id, role } = workspace,
    base = '/workspaces/' + id;
  const granted = (action: string) => workspace.permissions?.allowed.includes(action);
  const company = social && params.get('tab') === 'company' && granted('page.company.view');
  const historyKey = ['social-history', username, id];
  const history = useQuery({
    queryKey: historyKey,
    enabled: social && !!granted('social.history.read'),
    queryFn: ({ signal }) => api<History>(base + '/social/history', { signal }),
  });
  const identity = usageKey(username, workspace);
  const readHistory = !!granted('usage.read_tools');
  const writeHistory = !!granted('usage.save_tools');
  const usage = useMemo(
    () =>
      createUsage(
        username,
        identity,
        toolIds,
        (visits) =>
          api<UsageSnapshot>(base + '/tool-usage', {
            ...(visits ? post({ username, visits }) : {}),
            keepalive: true,
            signal: AbortSignal.timeout(5000),
          }),
        readHistory,
        writeHistory,
      ),
    [username, identity, base, readHistory, writeHistory],
  );
  useEffect(() => {
    void usage.open(view);
  }, [usage, view]);
  useEffect(() => {
    const changed = (event: Event) => {
      dirty.current = !!(event as CustomEvent<boolean>).detail;
    };
    const reset = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setPopup(undefined);
        setMobile(false);
      }
    };
    const dismiss = (event: PointerEvent) => {
      if (!sidebar.current?.contains(event.target as Node)) setPopup(undefined);
    };
    window.addEventListener('dataops-iam-dirty', changed);
    window.addEventListener('dataops-workspace-dirty', changed);
    window.addEventListener('keydown', reset);
    window.addEventListener('pointerdown', dismiss);
    return () => {
      window.removeEventListener('dataops-iam-dirty', changed);
      window.removeEventListener('dataops-workspace-dirty', changed);
      window.removeEventListener('keydown', reset);
      window.removeEventListener('pointerdown', dismiss);
    };
  }, []);
  const leave = () => !dirty.current || window.confirm('本页有未保存的修改，确认放弃并离开？');
  function guard(event: MouseEvent<HTMLAnchorElement>) {
    if (!leave()) {
      event.preventDefault();
      return;
    }
    setPopup(undefined);
    setMobile(false);
  }
  function switchScope(next: Workspace) {
    if (next.id !== id) {
      if (!leave()) return;
      void cache.cancelQueries();
      cache.removeQueries({
        predicate: (q) => q.queryKey.some((part) => typeof part === 'string' && part.includes(id)),
      });
      router.push(dashboardLink({ tenant: next.tenant_id, workspace: next.id, view }));
    }
    setPopup(undefined);
    setMobile(false);
  }
  function link(target: ConsoleView, Icon: LucideIcon, label: string, action: string, iam?: string) {
    if (!canOpenView(workspace, target)) return null;
    return (
      <Link
        href={dashboardLink({ workspace: id, view: target, iam })}
        prefetch={false}
        data-qy-action={key + '-' + action}
        onClick={guard}
        aria-current={view === target && !company && !iam ? 'page' : undefined}
        data-qy-anchor={center && target === 'governance' && !iam ? 'P-nav' : undefined}
      >
        <Icon size={21} strokeWidth={1.9} />
        {label}
      </Link>
    );
  }
  const nav = social ? 'nav' : center ? 'menu' : 'rail';
  const display = username;
  const [historyError, setHistoryError] = useState('');
  async function clearHistory() {
    if (!window.confirm('清空当前工作区中本人的最近检索记录？')) return;
    try {
      await api(base + '/social/history', { method: 'DELETE' });
      await cache.invalidateQueries({ queryKey: historyKey });
      setHistoryError('');
    } catch (e) {
      setHistoryError((e as Error).message);
    }
  }
  return (
    <div className="qy-shell" data-variant={key}>
      <button
        type="button"
        className="qy-opener"
        aria-label="工作区导航"
        aria-expanded={mobile}
        onClick={() => setMobile(!mobile)}
      >
        <Menu size={22} />
      </button>
      {mobile && <button aria-label="关闭导航" className="qy-shade" onClick={() => setMobile(false)} />}
      <aside ref={sidebar} className={'qy-rail' + (mobile ? ' is-open' : '')} data-qy-anchor={key + '-rail'}>
        <Link
          className="qy-wordmark"
          data-qy-anchor={center ? 'P-brand' : social ? 'S-logo' : undefined}
          data-qy-action={center ? 'P-brand.home' : social ? 'S-logo.home' : 'A-rail.home'}
          onClick={guard}
          href={dashboardLink({ workspace: id, view: canOpenView(workspace, 'factory') ? 'factory' : undefined })}
        >
          <span className="qy-mark" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
          DataOps
        </Link>
        <button
          className="qy-workspace"
          type="button"
          aria-expanded={popup === 'scope'}
          data-qy-action={center ? 'P-rail.switch' : key + '-rail.tenant ' + key + '-rail.workspace'}
          disabled={!granted('scope.switch')}
          onClick={() => {
            setTenantId(workspace.tenant_id);
            setPopup(popup === 'scope' ? undefined : 'scope');
          }}
        >
          <Building2 size={21} />
          <span>{workspace.name}</span>
          <ChevronDown size={18} />
        </button>
        {popup === 'scope' && (
          <div className="qy-pop qy-scope-menu" role="dialog" aria-label="切换工作区">
            <select aria-label="切换租户" value={tenantId} onChange={(e) => setTenantId(e.target.value)}>
              {tenants.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
            {workspaces
              .filter((w) => w.tenant_id === tenantId)
              .map((w) => (
                <button type="button" key={w.id} aria-pressed={id === w.id} onClick={() => switchScope(w)}>
                  {w.name}
                </button>
              ))}
            {!workspaces.some((w) => w.tenant_id === tenantId) && <p>该租户暂无可用工作区</p>}
            {tenants.find((t) => t.id === tenantId)?.role === 'admin' && (
              <Link onClick={guard} href={dashboardLink({ tenant: tenantId, view: 'tenant' })}>
                租户管理
              </Link>
            )}
          </div>
        )}
        <nav
          className="qy-primary"
          aria-label="工作区"
          data-qy-anchor={center ? 'P-menu' : social ? 'S-nav' : undefined}
        >
          {link('factory', House, '工作台', nav + '.home')}
          {social ? (
            <>
              <div className="qy-split">
                {link('sources', UsersRound, '数据采集', 'nav.sources')}
                <button
                  data-qy-action="S-nav.toggle"
                  aria-label="切换采集菜单"
                  aria-expanded={expanded}
                  onClick={() => setExpanded(!expanded)}
                >
                  {expanded ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
                </button>
              </div>
              {expanded && (
                <div className="qy-subdirs">
                  {link('social', Search, '社媒检索', 'nav.social')}
                  {granted('page.company.view') && (
                    <Link aria-current={company ? 'page' : undefined} data-qy-action="S-nav.company" prefetch={false} onClick={guard} href={dashboardLink({ view: 'social', workspace: id, tab: 'company' })}>
                      <Building2 size={18} />国内企业查询
                    </Link>
                  )}
                  {link('video', SquarePlay, '视频知识库', 'nav.video')}
                </div>
              )}
            </>
          ) : (
            link('sources', Layers, '数据采集', nav + '.sources')
          )}
          {link('assets', Database, '数据资产', nav + '.assets')}
          {link('jobs', SquareCheck, '任务中心', nav + '.jobs')}
          {social && granted('favorites.list') && granted('page.favorites.view') && (
            <Link
              onClick={guard}
              data-qy-anchor="S-star"
              data-qy-action="S-star.favorites"
              href={dashboardLink({ view: 'social', workspace: id, tab: 'favorites' })}
            >
              <Star size={23} />
              我的收藏
            </Link>
          )}
        </nav>
        {social ? (
          <>
            {granted('social.history.read') && (
              <section className="qy-history" data-qy-anchor="S-history">
                <div>
                  <Clock3 size={20} />
                  最近检索
                  {!!history.data?.items.length && granted('social.history.clear') && (
                    <button aria-label="清除最近记录" data-qy-action="S-history.clear" onClick={clearHistory}>
                      <X size={16} />
                    </button>
                  )}
                </div>
                {history.data?.items.slice(0, 2).map((row) => (
                  <Link
                    key={row.id}
                    data-qy-action="S-history.open"
                    onClick={guard}
                    title={row.query}
                    href={dashboardLink({ workspace: id, view: 'social', history: row.id })}
                  >
                    <Search size={19} />
                    <span>{row.query}</span>
                  </Link>
                ))}
                <small>
                  {historyError ||
                    history.error?.message ||
                    (!history.isPending && !history.data?.items.length ? '暂无记录' : '')}
                </small>
              </section>
            )}
            <div className="qy-bottom-settings" data-qy-anchor="S-settings">
              {granted('settings.open') && link('search-admin', Settings, '管理员设置', 'settings.open')}
            </div>
          </>
        ) : (
          <nav className="qy-settings" data-qy-anchor={key + '-settings'} aria-label="系统设置">
            <button
              type="button"
              data-qy-action={key + '-settings.' + (center ? 'expand' : 'toggle')}
              onClick={() => setExpanded(!expanded)}
              aria-expanded={expanded}
            >
              <Settings size={22} />
              系统设置{expanded ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
            </button>
            {expanded && (
              <>
                {link('model-settings', Box, '模型服务', 'settings.model')}
                {link('search-admin', Search, '搜索服务', 'settings.search')}
                {link('integrations', LinkIcon, '应用接入', 'settings.' + (center ? 'app' : 'apps'))}
                {link(
                  'governance',
                  center ? ShieldPlus : Users,
                  center ? '权限中心' : '角色与权限',
                  center ? 'nav.center' : 'settings.roles',
                )}
                {granted('iam.audit.read') && link('governance', FileText, '审计日志', 'settings.audit', 'audit')}
              </>
            )}
          </nav>
        )}
        <div className="qy-person" data-qy-anchor={center ? 'P-account' : social ? 'S-me' : 'A-user'}>
          <button
            aria-expanded={popup === 'account'}
            data-qy-action={center ? 'P-account.profile' : social ? 'S-me.account' : 'A-user.account'}
            onClick={() => setPopup(popup === 'account' ? undefined : 'account')}
          >
            <span className="qy-avatar">{display.slice(0, 1).toUpperCase()}</span>
            <span>
              {display}
              {!social && <small>{roleNames[role]}</small>}
            </span>
            <ChevronDown size={18} />
          </button>
          {popup === 'account' && (
            <div role="dialog" aria-label="账户菜单" className="qy-pop qy-account-menu">
              <strong>
                {username} · {roleNames[role]}
              </strong>
              {link('tools', Layers, '全部工具', nav + '.home')}
              {role === 'admin' && link('governance', Building2, '工作区成员', nav + '.home', 'members')}
              <button
                data-qy-action={center ? 'P-account.signout' : social ? 'S-me.logout' : 'A-user.logout'}
                onClick={() => {
                  if (leave()) logout();
                }}
              >
                <LogOut size={18} />
                退出登录
              </button>
              {logoutError && <p role="alert">{logoutError.message}</p>}
            </div>
          )}
        </div>
      </aside>
      <main className="qy-area" id="workspace-content" inert={mobile}>
        {children}
      </main>
    </div>
  );
}
