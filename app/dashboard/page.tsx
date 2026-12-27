'use client';

import Link from 'next/link';
import { WorkspaceShell } from '@/components/workspace/workspace-shell';
import { SearchSettings } from '@/components/workspace/search-settings';
import { CompanySearch } from '@/components/workspace/company-search';
import { SocialWorkspace } from '@/components/workspace/social-workspace';
import { PermissionCenter } from '@/components/workspace/iam-center';
import type { PermissionSnapshot } from '@/components/workspace/api';
import dynamic from 'next/dynamic';
import { useRouter, useSearchParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Film,
  ScanSearch,
  ChartSpline,
  ChevronDown,
  Radar,
  PanelLeftClose,
  PanelLeftOpen,
  MessageSquareText,
  MessagesSquare,
  Blocks,
  PlusCircle,
  Zap,
  BookOpenText,
  Cable,
  Layers3,
  ChartNoAxesColumn,
  Building2,
  ClipboardCheck,
  Database,
  FolderOpen,
  Inbox,
  ListChecks,
  LogOut,
  Plus,
  ShieldCheck,
  Settings,
  SlidersHorizontal,
  Sparkles,
  Workflow,
} from 'lucide-react';
import { type FormEvent, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import {
  api,
  ApiError,
  post,
  roleNames,
  type Tenant,
  tenantRoleNames,
  type Workspace,
} from '@/components/workspace/api';
import { ToolLibrary, ToolGuide, toolIds } from '@/components/workspace/tool-library';
import { createUsage, usageKey, type ToolUsage, type UsageSnapshot } from '@/components/workspace/tool-usage';
import { Automations, Collaboration, WorkspacePulse } from '@/components/workspace/operations';
import '@/components/workspace/studio.css';
import { Steward, StewardPulse } from '@/components/workspace/steward';
import { Factory } from '@/components/workspace/factory';
import { Knowledge } from '@/components/workspace/knowledge';
import { Integrations } from '@/components/workspace/integrations';
import { ModelSettings } from '@/components/workspace/model-settings';
import { Production } from '@/components/workspace/production';
import { Brand, Busy, Empty, ErrorNotice } from '@/components/workspace/shared';
import { Products } from '@/components/workspace/products';
import { Crawlers } from '@/components/workspace/crawlers';
import { TrainingExport } from '@/components/workspace/training-export';
import { PrivateMedia } from '@/components/workspace/private-media';
import { Schedules } from '@/components/workspace/schedules';
import { SqlWorkbench } from '@/components/workspace/sql-workbench';
import { Sources } from '@/components/workspace/sources';
import { Annotations } from '@/components/workspace/annotations';
import { Analysis } from '@/components/workspace/analysis';
import { Agent } from '@/components/workspace/agent';
import { Assets } from '@/components/workspace/assets';
import { Jobs } from '@/components/workspace/jobs';
import { FieldSelect } from '@/components/workspace/select';
import { Workflows } from '@/components/workspace/workflows';
import { Operators } from '@/components/workspace/operators';
import { Datasets, Governance, Overview } from '@/components/workspace/sections';
import {
  canOpenView,
  consoleSections,
  dashboardLink,
  isPairing,
  researchSearch,
  menuNames,
  resolveDashboard,
  scopeLink,
  type ConsoleView,
} from '@/components/workspace/navigation';
import { TenantSettings } from '@/components/workspace/tenant';

const sectionDetails = {
  steward: { icon: Radar, description: '' },
  automations: { icon: Zap, description: '' },
  messages: { icon: MessagesSquare, description: '' },
  tools: { icon: Blocks, description: '' },
  expert: { icon: MessageSquareText, description: '' },
  assistant: { icon: Sparkles, description: '' },
  chat: { icon: MessageSquareText, description: '' },
  factory: { icon: Sparkles, description: '' },
  production: { icon: Layers3, description: '' },
  chatbi: { icon: ChartSpline, description: '' },
  spider: { icon: ScanSearch, description: '' },
  video: { icon: Film, description: '' },
  knowledge: { icon: BookOpenText, description: '' },
  integrations: { icon: Cable, description: '' },
  'model-settings': { icon: Settings, description: '' },
  overview: { icon: ChartNoAxesColumn, description: '查看当前工作区的运行状态。' },
  assets: { icon: FolderOpen, description: '上传、预览与追溯原始文件和处理产物。' },
  jobs: { icon: ListChecks, description: '查看处理任务的执行状态和产物记录。' },
  workflows: { icon: Workflow, description: '' },
  operators: { icon: SlidersHorizontal, description: '' },
  products: { icon: Database, description: '' },
  datasets: { icon: Database, description: '查看已通过质检的数据集与历史版本。' },
  crawlers: { icon: Workflow, description: '' },
  schedules: { icon: Inbox, description: '' },
  'private-media': { icon: ListChecks, description: '' },
  social: { icon: ScanSearch, description: '' },
  'search-admin': { icon: Settings, description: '' },
  sources: { icon: Inbox, description: '' },
  annotations: { icon: ClipboardCheck, description: '标注两条记录是否属于同一实体。问答样本请前往训练集与评测集。' },
  sql: { icon: Database, description: '' },
  analysis: { icon: ChartNoAxesColumn, description: '' },
  governance: { icon: ShieldCheck, description: '管理工作区成员，查阅操作记录。' },
};

const Assistant = dynamic(() => import('@/components/workspace/assistant'), { ssr: false });
const Chat = dynamic(() => import('@/components/workspace/chat'), { ssr: false, loading: () => <Busy /> });
const Spider = dynamic(() => import('@/components/workspace/spider'), { ssr: false });
const ChatBI = dynamic(() => import('@/components/workspace/chatbi'), { ssr: false });
const VideoLibrary = dynamic(() => import('@/components/workspace/video/main'), {
  ssr: false,
  loading: () => <Busy />,
});

export default function Dashboard() {
  return (
    <Suspense
      fallback={
        <main className="ops-page">
          <Busy />
        </main>
      }
    >
      <Workbench />
    </Suspense>
  );
}

function Workbench() {
  const router = useRouter();
  const params = useSearchParams();
  const pairing = isPairing(params);
  const client = useQueryClient();
  const [drawer, setDrawer] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const wide = window.matchMedia('(min-width:901px)');
    function collapse() {
      if (wide.matches) setDrawer(false);
    }
    wide.addEventListener('change', collapse);
    return () => wide.removeEventListener('change', collapse);
  }, []);
  const account = useQuery({ queryKey: ['session'], queryFn: () => api<{ username: string }>('/session') });
  const tenants = useQuery({
    queryKey: ['tenants'],
    queryFn: () => api<{ items: Tenant[] }>('/tenants'),
    enabled: !!account.data,
  });
  const workspaces = useQuery({
    queryKey: ['workspaces'],
    queryFn: () => api<{ items: Workspace[] }>('/workspaces'),
    enabled: !!account.data,
  });
  const selectedId = tenants.data && workspaces.data
    ? resolveDashboard(params, tenants.data.items, workspaces.data.items).workspace?.id : undefined;
  const access = useQuery({
    queryKey: ['iam-me', account.data?.username, selectedId],
    queryFn: ({signal}) => api<PermissionSnapshot>('/workspaces/' + selectedId + '/iam/me', {signal}),
    enabled: !!selectedId && !!account.data,
    refetchInterval: ['governance', 'search-admin', 'social', 'search-services', 'permissions'].includes(params.get('view') || '') ||
      ['social','search'].includes(params.get('tab') || '') ? 4000 : 15000,
    refetchOnWindowFocus: 'always',
  });
  useEffect(() => {
    const refresh = () => { void client.invalidateQueries({ queryKey: ['iam-me'] }); };
    window.addEventListener('dataops-permissions-changed', refresh);
    window.addEventListener('dataops-scope-changed', refresh);
    return () => {
      window.removeEventListener('dataops-permissions-changed', refresh);
      window.removeEventListener('dataops-scope-changed', refresh);
    };
  }, [client]);
  const logout = useMutation({
    mutationFn: () => api<void>('/logout', post()),
    onSuccess: () => {
      client.clear();
      router.replace(pairing ? '/login?view=assistant&pair=1' : params.has('workbench') ? login : '/login');
    },
  });
  const invalid = [account.error, tenants.error, workspaces.error].some(
    (error) => error instanceof ApiError && error.status === 401,
  );

  const login = '/login' + researchSearch(params);
  useEffect(() => {
    if (invalid) router.replace(login);
  }, [invalid, login, router]);

  useEffect(() => {
    const onExpired = () => {
      client.clear();
      router.replace(login);
    };
    const onScopeChanged = () => {
      void client.invalidateQueries({ queryKey: ['tenants'] }, { cancelRefetch: false });
      void client.invalidateQueries({ queryKey: ['workspaces'] }, { cancelRefetch: false });
    };
    window.addEventListener('dataops-session-expired', onExpired);
    window.addEventListener('dataops-scope-changed', onScopeChanged);
    return () => {
      window.removeEventListener('dataops-session-expired', onExpired);
      window.removeEventListener('dataops-scope-changed', onScopeChanged);
    };
  }, [client, login, router]);

  if (invalid || account.isPending)
    return (
      <main className="ops-page">
        <Busy label="正在检查登录状态" />
      </main>
    );
  if (!account.data)
    return (
      <main className="ops-page ops-unavailable">
        <Brand />
        <h1>暂时无法打开工作台</h1>
        <ErrorNotice error={account.error} retry={() => void account.refetch()} />
        <Link href="/login" className="ops-link">
          返回登录
        </Link>
      </main>
    );

  if (selectedId && (access.isError || !access.data))
    return <main className="ops-page">{access.isError
      ? <ErrorNotice error={access.error} retry={() => void access.refetch()} />
      : <Busy label="正在核对工作区权限" />}</main>;
  const route = tenants.data && workspaces.data ? resolveDashboard(params, tenants.data.items,
    workspaces.data.items.map(w => w.id === selectedId ? {...w, permissions: access.data} : w)) : undefined;
  const scope = { tenant: route?.tenant?.id, workspace: route?.workspace?.id };

  const isConsole = consoleSections.find((item) => item === route?.view);
  const asset = !pairing && route?.workspace?.menus.includes('assets') ? params.get('asset') : null;

  const view = route?.view;
  const workspace = route?.workspace;
  if (workspace && route && tenants.data && (view === 'social' || view === 'search-admin' || (view === 'governance' && params.get('iam') !== 'members'))) {
    return <WorkspaceShell key={workspace.id + view + account.data.username}
      view={view} workspace={workspace} username={account.data.username}
      tenants={tenants.data.items} workspaces={workspaces.data?.items || []}
      logout={() => logout.mutate()} logoutError={logout.error}>
      {view === 'search-admin' ? <SearchSettings workspace={workspace} username={account.data.username} />
        : view === 'social' && params.get('tab') === 'company' && workspace.permissions?.allowed.includes('page.company.view')
          ? <CompanySearch workspace={workspace} username={account.data.username} />
        : view === 'social' ? <SocialWorkspace workspace={workspace} username={account.data.username} />
        : <PermissionCenter workspace={workspace} username={account.data.username} sample={workspace.visual_fixture === true} />}
    </WorkspaceShell>;
  }
  return (
    <div
      data-qy-view={view}
      data-qy-layout={view && ['model-settings','integrations','tenant','governance'].includes(view) ? 'admin' : 'default'}
      className={'ops-shell studio' + (drawer ? ' expanded' : '')}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && drawer) {
          setDrawer(false);
          toggle.current?.focus();
        }
      }}
    >
      <a href="#workspace-content" className="ops-skip">
        跳到工作台内容
      </a>
      <header className="ops-topbar">
        <button
          type="button"
          className="ops-button ops-icon studio-toggle"
          ref={toggle}
          aria-label="工作区菜单"
          aria-expanded={drawer}
          onClick={() => setDrawer(!drawer)}
        >
          {drawer ? <PanelLeftClose size={18} /> : <PanelLeftOpen size={18} />}
        </button>
        <Brand href={pairing ? dashboardLink({ ...scope, view: 'assistant', pair: '1' }) : dashboardLink(scope)} />
        {route?.workspace && (
          <div className="studio-breadcrumb">
            <span>{route.workspace.name}</span>
            <span>/</span>
            {route.view && route.view !== 'tenant' ? menuNames[route.view] : '租户管理'}
          </div>
        )}
        <div className="ops-top-actions">
          {!pairing && route?.workspace &&
            canOpenView(route.workspace, 'factory') &&
            (canOpenView(route.workspace, 'steward') ? (
              <StewardPulse workspace={route.workspace} />
            ) : (
              <WorkspacePulse workspace={route.workspace} />
            ))}
          {!pairing && route?.workspace && canOpenView(route.workspace, 'model-settings') && (
            <Link className="studio-settings-link" href={dashboardLink({ ...scope, view: 'model-settings' })}
              aria-label="系统设置" title="系统设置 · 模型与连接">
              <Settings size={17} aria-hidden="true" /><span>系统设置</span>
            </Link>
          )}
          <span className="ops-account" title={account.data.username}>
            {account.data.username}
          </span>
          <button
            className="ops-button ops-logout"
            aria-label="退出"
            title="退出"
            disabled={logout.isPending}
            type="button"
            onClick={() => logout.mutate()}
          >
            <LogOut size={16} aria-hidden="true" />
          </button>
        </div>
      </header>
      {drawer && <button className="studio-shade" aria-label="收起菜单" onClick={() => setDrawer(false)} />}
      {route && tenants.data ? (
        <DashboardContent
          drawer={drawer}
          close={() => setDrawer(false)}
          route={route}
          tenants={tenants.data.items}
          username={account.data.username}
          logoutError={logout.error}
          asset={asset}
          section={isConsole}
        />
      ) : (
        <main id="workspace-content" className="ops-page" inert={drawer}>
          <ErrorNotice error={logout.error} />
          {(tenants.isPending || workspaces.isPending) && <Busy label="正在加载租户和工作区" />}
          <ErrorNotice error={tenants.error} retry={() => void tenants.refetch()} />
          <ErrorNotice error={workspaces.error} retry={() => void workspaces.refetch()} />
        </main>
      )}
    </div>
  );
}

// Newly registered views are discoverable after review even without a curated position.
const sidebarGroups: { title: string; views: string[] }[] = [
  { title: '', views: ['factory', 'assistant', 'chat', 'steward', 'automations', 'messages', 'tools'] },
  { title: '采集与分析', views: ['social', 'spider', 'chatbi', 'crawlers', 'schedules', 'analysis', 'sql'] },
  { title: '资料与成果', views: ['assets', 'knowledge', 'video', 'production', 'datasets', 'products', 'annotations'] },
  { title: '工作流', views: ['jobs', 'workflows', 'sources', 'operators', 'private-media', 'expert'] },
  { title: '设置', views: ['model-settings', 'search-admin', 'integrations', 'governance', 'overview'] },
];
const ungrouped = consoleSections.filter(view => !sidebarGroups.some(group => group.views.includes(view)));
if (ungrouped.length) sidebarGroups.push({ title: '更多', views: ungrouped });

function SectionVisit({ usage, section }: { usage: ToolUsage; section: ConsoleView }) {
  useEffect(() => {
    // Count entering a section, including a tool opened inside chat, not its internal tabs.
    if (section !== 'factory' && section !== 'tools') void usage.open(section);
  }, [usage, section]);
  return null;
}

function DashboardContent({
  drawer,
  close,
  route,
  tenants,
  username,
  logoutError,
  asset,
  section,
}: {
  drawer: boolean;
  close: () => void;
  route: ReturnType<typeof resolveDashboard>;
  tenants: Tenant[];
  username: string;
  logoutError: Error | null;
  asset: string | null;
  section: ConsoleView | undefined;
}) {
  const router = useRouter();
  const params = useSearchParams();
  const pairing = isPairing(params);
  const [creating, setCreating] = useState<{ kind: 'tenant' } | { kind: 'workspace'; tenant: string }>();
  const { tenant, workspace, tenantWorkspaces, view, notice } = route;
  const key = workspace && usageKey(username, workspace);
  const workspaceId = workspace?.id;
  const readHistory = !!workspace?.permissions?.allowed.includes('usage.read_tools');
  const writeHistory = !!workspace?.permissions?.allowed.includes('usage.save_tools');
  const usage = useMemo(() => key && createUsage(username, key, toolIds, visits =>
    api<UsageSnapshot>('/workspaces/' + workspaceId + '/tool-usage', {
      ...(visits ? post({ username, visits }) : {}),
      keepalive: true,
      signal: AbortSignal.timeout(5000),
    }),
    readHistory,
    writeHistory,
  ), [username, workspaceId, key, readHistory, writeHistory]);
  const scope = { tenant: tenant?.id, workspace: workspace?.id };
  const agentMode = view === 'expert' || view === 'agent';
  const canManageTenant = tenant?.role === 'admin';
  const canCreateWorkspace = !!tenant && tenant.role !== 'viewer';
  const creatingTenant = creating?.kind === 'tenant';
  const creatingWorkspace = creating?.kind === 'workspace' && canCreateWorkspace && creating.tenant === tenant.id;

  function renderSection(section: ConsoleView, params: Pick<URLSearchParams, 'get'>) {
    if (!workspace || !usage || !canOpenView(workspace, section)) return null;
    const asset = !pairing && workspace.menus.includes('assets') ? params.get('asset') : null;
    const job = workspace.menus.includes('jobs') ? params.get('job') : null;
    const operator = canOpenView(workspace, 'operators') ? params.get('operator') : null;
    const run = canOpenView(workspace, 'workflows') ? params.get('run') : null;
    return (
      <>
        {!pairing && <SectionVisit usage={usage} section={section} />}
        {section === 'expert' && <Agent workspace={workspace} initialAsset={asset} active />}
        {section === 'assistant' && (
          <Assistant key={JSON.stringify([workspace.id, username, asset, pairing])}
            workspace={workspace} username={username} asset={asset} pairing={pairing} />
        )}
        {section === 'social' && <Link href={dashboardLink({workspace:workspace.id,view:'social'})}>打开社媒检索</Link>}
        {section === 'search-admin' && <Link href={dashboardLink({workspace:workspace.id,view:'search-admin'})}>打开搜索服务</Link>}
        {section === 'tools' && <ToolLibrary workspace={workspace} />}
        {section === 'model-settings' && <ModelSettings workspace={workspace} />}
        {section === 'steward' && <Steward workspace={workspace} />}
        {section === 'automations' && (
          <Automations workspace={workspace} ruleId={params.get('rule')} taskId={params.get('task')} />
        )}
        {section === 'messages' && <Collaboration workspace={workspace} clientId={params.get('client')} />}
        {section === 'factory' && (
          <Factory
            key={[params.get('fresh'), params.get('recipe')].join(':')}
            workspace={workspace}
            usage={usage}
            recipe={params.get('recipe')}
            taskId={params.get('task')}
            assetId={asset}
            knowledge={params.get('knowledge') === '1'}
          />
        )}
        {section === 'production' && (
          <Production
            workspace={workspace}
            username={username}
            projectId={params.get('project')}
            assetId={asset}
          />
        )}
        {section === 'spider' && <Spider workspace={workspace} />}
        {section === 'chatbi' && <ChatBI workspace={workspace} assetId={asset} />}
        {section === 'video' && <VideoLibrary workspace={workspace} assetId={asset} />}
        {section === 'knowledge' && <Knowledge workspace={workspace} assetId={asset} />}
        {section === 'integrations' && <Integrations workspace={workspace} />}
        {section === 'overview' && <Overview workspace={workspace} />}
        {section === 'assets' && <Assets workspace={workspace} assetId={asset} />}
        {section === 'jobs' && <Jobs workspace={workspace} initialAsset={asset} jobId={job} />}
        {section === 'operators' && <Operators workspace={workspace} operatorId={operator} />}
        {section === 'workflows' && <Workflows workspace={workspace} runId={run} />}
        {section === 'products' && <Products workspace={workspace} />}
        {section === 'datasets' && <Datasets workspace={workspace} />}
        {section === 'crawlers' && <Crawlers workspace={workspace} />}
        {section === 'schedules' && <Schedules workspace={workspace} />}
        {section === 'private-media' && <PrivateMedia workspace={workspace} />}
        {section === 'sources' && <Sources workspace={workspace} />}
        {section === 'annotations' && <Annotations workspace={workspace} username={username} />}
        {section === 'sql' && <SqlWorkbench key={asset} workspace={workspace} initialAsset={asset} />}
        {section === 'analysis' && (
          <div className="ops-stack">
            <Analysis workspace={workspace} />
            {workspace.role !== 'viewer' && <TrainingExport workspace={workspace} />}
          </div>
        )}
        {section === 'governance' && (params.get('iam') === 'members'
          ? <Governance workspace={workspace} username={username} tenantAdmin={canManageTenant} />
          : <Link href={dashboardLink({workspace:workspace.id,view:'governance'})}>打开权限中心</Link>)}
      </>
    );
  }

  function toggleWorkspaceCreation() {
    if (tenant) setCreating(creatingWorkspace ? undefined : { kind: 'workspace', tenant: tenant.id });
  }

  return (
    <div className="ops-layout" onClickCapture={(event) => {
      // The standalone subtitle editor has no account context.
      if (usage && event.target instanceof Element && event.target.closest('a[href="/subtitles"], a[href^="/subtitles?"]')) {
        void usage.open('/subtitles');
      }
    }}>
      <aside
        className={'ops-sidebar' + (drawer ? ' fx-expanded' : '')}
        onClick={(event) => {
          if (event.target instanceof Element && event.target.closest('a')) close();
        }}
      >
        <details className="factory-scope" open={pairing || !!creating || !workspace}>
          <summary>
            <Building2 size={16} />
            {workspace?.name ?? '选择工作区'}
          </summary>
          <div className="ops-scope-selectors">
            <ScopePicker
              id="tenant-picker"
              label="租户"
              items={tenants}
              selected={tenant?.id}
              role={tenant && tenantRoleNames[tenant.role]}
              onChange={(id) => {
                setCreating(undefined);
                close();
                router.replace(scopeLink(params, { tenant: id }));
              }}
              onAdd={pairing ? undefined : () => setCreating(creatingTenant ? undefined : { kind: 'tenant' })}
            />
            {tenant && (
              <ScopePicker
                id="workspace-picker"
                label="工作区"
                items={tenantWorkspaces}
                selected={workspace?.id}
                role={workspace && roleNames[workspace.role]}
                onChange={(id) => {
                  const next = tenantWorkspaces.find((item) => item.id === id);
                  const nextView = view === 'tenant' || (view && canOpenView(next, view)) ? view : undefined;
                  const console =
                    route.consoleView && canOpenView(next, route.consoleView) ? route.consoleView : undefined;
                  setCreating(undefined);
                  close();
                  router.replace(
                    scopeLink(params, {
                      tenant: tenant.id,
                      workspace: id,
                      view: nextView,
                      console: nextView === 'agent' ? console : undefined,
                    }),
                  );
                }}
                onAdd={!pairing && canCreateWorkspace ? toggleWorkspaceCreation : undefined}
              />
            )}
          </div>
        </details>
        {!pairing && workspace && canOpenView(workspace, 'factory') && (
          <Link
            className="ops-button ops-primary studio-new"
            href={dashboardLink({ ...scope, view: 'factory', fresh: params.has('fresh') ? undefined : '1' })}
          >
            <PlusCircle size={17} />
            新任务
          </Link>
        )}
        {!pairing && workspace && (
          <nav aria-label="工作区导航">
            {sidebarGroups.map((group) => {
              const choices = consoleSections
                .filter((key) => group.views.includes(key) && canOpenView(workspace, key))
                .sort((a, b) => group.views.indexOf(a) - group.views.indexOf(b));
              if (!choices.length) return null;
              const links = choices.map((item) => {
                const Icon = sectionDetails[item].icon;
                return (
                  <Link
                    key={item}
                    href={dashboardLink({ ...scope, view: item })}
                    aria-current={view === item ? 'page' : undefined}
                  >
                    <Icon size={17} aria-hidden="true" />
                    {item === 'assets'
                      ? '我的文件'
                      : item === 'governance'
                        ? '权限中心'
                        : item === 'jobs'
                          ? '运行记录'
                          : item === 'workflows'
                            ? '编排流程'
                            : menuNames[item]}
                  </Link>
                );
              });
              if (group.title) {
                return (
                  <details
                    key={group.title}
                    className="studio-section"
                    open={choices.some((item) => item === view) || (group.title === '设置' && view === 'tenant')}
                  >
                    <summary>
                      {group.title}
                      <ChevronDown size={14} />
                    </summary>
                    <div>
                      {links}
                      {group.title === '设置' && canManageTenant && (
                        <Link
                          href={dashboardLink({ ...scope, view: 'tenant' })}
                          aria-current={view === 'tenant' ? 'page' : undefined}
                        >
                          <Building2 size={17} />
                          租户管理
                        </Link>
                      )}
                    </div>
                  </details>
                );
              }
              return (
                <div key={group.title} className="factory-group">
                  {group.title && <p>{group.title}</p>}
                  {links}
                </div>
              );
            })}
          </nav>
        )}
        {!pairing && canManageTenant && !canOpenView(workspace, 'governance') && !canOpenView(workspace, 'integrations') && (
          <nav className="ops-tenant-nav" aria-label="租户导航">
            <Link
              href={dashboardLink({ ...scope, view: 'tenant' })}
              aria-current={view === 'tenant' ? 'page' : undefined}
            >
              <Building2 size={17} aria-hidden="true" />
              租户管理
            </Link>
          </nav>
        )}
      </aside>
      <main id="workspace-content" className="ops-page" inert={drawer}>
        <ErrorNotice error={logoutError} />
        {creatingTenant && <CreateScope key="create-tenant" onClose={() => setCreating(undefined)} />}
        {creatingWorkspace && (
          <CreateScope key={'create-workspace:' + tenant.id} tenant={tenant} onClose={() => setCreating(undefined)} />
        )}
        {notice && (
          <div className="ops-status-notice" role="alert">
            {notice === 'scope'
              ? '当前账号无法访问链接指定的租户或工作区。请选择可访问的租户或工作区。'
              : pairing
                ? '此工作区未开放 AI 问答。请从工作区菜单选择其他租户或工作区。'
                : '当前账号无法打开此页面。请选择已开放的菜单。'}
          </div>
        )}
        {!notice && !view && !creatingTenant && !creatingWorkspace && (
          <Empty title={!tenant ? '还没有租户' : !workspace ? '暂无可访问的工作区' : '当前工作区暂无可用菜单'}>
            {!tenant && (
              <button
                type="button"
                className="ops-button ops-primary"
                onClick={() => setCreating({ kind: 'tenant' })}
              >
                <Plus size={16} aria-hidden="true" />
                新建租户
              </button>
            )}
            {canCreateWorkspace && !workspace && (
              <button type="button" className="ops-button ops-primary" onClick={toggleWorkspaceCreation}>
                <Plus size={16} aria-hidden="true" />
                新建工作区
              </button>
            )}
            {tenant && ((!workspace && !canCreateWorkspace) || workspace) && <p>请联系租户管理员开通访问权限。</p>}
          </Empty>
        )}
        {agentMode && workspace?.menus.includes('agent') && (
          <div>
            <Agent
              key={workspace.id + ':' + workspace.menus.join(',')}
              workspace={workspace}
              initialAsset={asset}
              active={agentMode}
            />
          </div>
        )}
        {workspace && section && (
          <>
            {![
              'factory',
              'assistant',
              'chat',
              'knowledge',
              'video',
              'chatbi',
              'spider',
              'production',
              'integrations',
              'model-settings',
              'expert',
              'tools',
              'steward',
              'automations',
              'messages',
            ].includes(section) && !(section === 'assets' && asset) && (
              <div className="ops-page-head">
                <h1>{menuNames[section]}</h1>
                <ToolGuide workspace={workspace} view={section} />
              </div>
            )}
            <div key={workspace.id + ':' + section}>
              {usage && (section === 'chat' || agentMode) && <SectionVisit usage={usage} section={section} />}
              {section === 'chat' ? (
                <Chat workspace={workspace} initialAsset={asset} id={params.get('chat')} renderSection={renderSection} />
              ) : !agentMode && renderSection(section, params)}
            </div>
          </>
        )}
        {view === 'tenant' && tenant && <TenantSettings key={tenant.id} tenant={tenant} username={username} />}
      </main>
    </div>
  );
}

function ScopePicker({
  id,
  label,
  items,
  selected,
  role,
  onChange,
  onAdd,
}: {
  id: string;
  label: string;
  items: { id: string; name: string }[];
  selected?: string;
  role?: string;
  onChange: (id: string) => void;
  onAdd?: () => void;
}) {
  return (
    <div className="ops-workspace-select">
      <div className="ops-scope-label">
        <span id={id}>{label}</span>
        {role && <span>{role}</span>}
      </div>
      <div className="ops-scope-controls">
        <FieldSelect
          label={label}
          hideLabel
          searchable={items.length > 7}
          value={selected ?? null}
          disabled={!items.length}
          placeholder={items.length ? '请选择' + label : '暂无' + label}
          options={items.map((item) => ({ id: item.id, label: item.name }))}
          onChange={onChange}
        />
        {onAdd && (
          <button
            className="ops-button ops-icon"
            type="button"
            title={'新建' + label}
            aria-label={'新建' + label}
            onClick={onAdd}
          >
            <Plus size={17} aria-hidden="true" />
          </button>
        )}
      </div>
    </div>
  );
}

function CreateScope({ tenant, onClose }: { tenant?: Tenant; onClose: () => void }) {
  const client = useQueryClient();
  const router = useRouter();
  const name = tenant ? '工作区' : '租户';
  const create = useMutation({
    mutationFn: async (name: string) => {
      if (tenant) {
        const item = await api<Workspace>('/workspaces', post({ name, tenant_id: tenant.id }));
        client.setQueryData<{ items: Workspace[] }>(['workspaces'], (data) => ({
          items: [...(data?.items ?? []), item],
        }));
        void client.invalidateQueries({ queryKey: ['workspaces'] });
        return dashboardLink({ tenant: tenant.id, workspace: item.id });
      }
      const item = await api<Tenant>('/tenants', post({ name }));
      client.setQueryData<{ items: Tenant[] }>(['tenants'], (data) => ({ items: [...(data?.items ?? []), item] }));
      void client.invalidateQueries({ queryKey: ['tenants'] });
      return dashboardLink({ tenant: item.id, view: 'tenant' });
    },
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = String(new FormData(event.currentTarget).get('name')).trim();
    if (!name) return;
    create.mutate(name, {
      onSuccess: (href) => {
        onClose();
        router.replace(href);
      },
    });
  }

  return (
    <section className="ops-panel ops-create-workspace">
      <h2>新建{name}</h2>
      <form className="ops-form" onSubmit={submit}>
        <label>
          {name}名称
          <input name="name" required maxLength={80} pattern=".*\S.*" autoFocus />
        </label>
        <ErrorNotice error={create.error} />
        <div className="ops-actions">
          <button className="ops-button ops-primary" type="submit" disabled={create.isPending}>
            创建{name}
          </button>
          <button className="ops-button" type="button" disabled={create.isPending} onClick={onClose}>
            取消
          </button>
        </div>
      </form>
    </section>
  );
}
