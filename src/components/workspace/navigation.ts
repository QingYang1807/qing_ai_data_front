import type { MenuKey, Tenant, Workspace } from './api';

export const consoleViews = ['overview', 'assets', 'jobs', 'datasets', 'governance'] as const satisfies MenuKey[];
export const sections = [
  {
    name: '工作台',
    items: ['factory', 'assistant', 'chat', 'steward', 'automations', 'messages', 'tools', 'assets', 'jobs', 'workflows', 'expert'],
  },
  { name: '数据产品', items: ['production', 'knowledge', 'chatbi', 'spider', 'video', 'datasets', 'products', 'integrations'] },
  {
    name: '采集与加工',
    items: ['sources', 'social', 'crawlers', 'schedules', 'annotations', 'analysis', 'sql', 'operators', 'private-media'],
  },
  { name: '管理', items: ['overview', 'governance', 'model-settings', 'search-admin'] },
] as const;
export type ConsoleView = (typeof sections)[number]['items'][number];
export const consoleSections: ConsoleView[] = sections.flatMap<ConsoleView>((group) => group.items);
export type View = ConsoleView | 'agent' | 'tenant';

export const menuNames: Record<Exclude<View, 'tenant'>, string> = {
  factory: '工作台',
  assistant: 'AI 问答',
  chat: 'AI 对话',
  steward: 'Agent 值班',
  automations: '自动化',
  messages: '协作消息',
  tools: '全部工具',
  expert: '高级处理',
  production: '训练集与评测集',
  knowledge: '知识库',
  chatbi: 'ChatBI 问数',
  spider: 'Spider 采集',
  video: '视频知识库',
  integrations: '应用接入',
  agent: 'Agent',
  overview: '概览',
  assets: '资产库',
  jobs: '处理任务',
  operators: '算子市场',
  workflows: '工作流',
  datasets: '数据集',
  products: '数据集市',
  sources: '数据采集',
  crawlers: '爬虫任务',
  schedules: '定时采集',
  'private-media': 'Mac 计算',
  annotations: '数据标注',
  analysis: '分析与合成',
  sql: 'SQL 工作台',
  governance: '权限中心',
  social: '社媒检索',
  'search-admin': '搜索服务',
  'model-settings': '系统设置',
};

export function canOpenView(workspace: Workspace | undefined, view: Exclude<View, 'tenant'>): boolean {
  const grants = workspace?.permissions?.allowed;
  if (grants && !grants.includes('page.' + view.replace(/-/g, '_') + '.view')) return false;
  if (view === 'social' || view === 'search-admin') return !!grants;
  if (view === 'assistant') return !!workspace?.assistant_enabled && canOpenView(workspace, 'factory');
  if (view === 'tools') return !!workspace?.menus.length;
  if (view === 'expert') return !!workspace?.menus.includes('agent');
  if (view === 'steward') return workspace?.role === 'admin' && canOpenView(workspace, 'factory');
  if (view === 'messages')
    return (
      workspace?.role === 'admin' &&
      workspace.menus.includes('governance') &&
      ['agent', 'assets', 'jobs'].every((key) => workspace.menus.some((menu) => menu === key))
    );
  if (view === 'factory' || view === 'chat' || view === 'automations')
    return (
      !!workspace?.menus.includes('agent') && workspace.menus.includes('assets') && workspace.menus.includes('jobs')
    );
  if (view === 'video' || view === 'chatbi' || view === 'spider') return canOpenView(workspace, 'factory');
  if (view === 'knowledge') return !!workspace?.menus.includes('agent') && workspace.menus.includes('assets');
  if (view === 'integrations' || view === 'model-settings')
    return workspace?.role === 'admin' && workspace.menus.includes('governance') && workspace.menus.includes('agent');
  if (view === 'sources' || view === 'schedules' || view === 'crawlers') return !!workspace?.menus.includes('assets');
  if (view === 'annotations' || view === 'production')
    return !!workspace?.menus.includes('assets') && workspace.menus.includes('datasets');
  if (view === 'analysis' || view === 'sql')
    return !!workspace?.menus.includes('assets') && workspace.menus.includes('jobs');
  if (view === 'products') return !!workspace?.menus.includes('datasets');
  return (
    workspace?.menus.includes(
      view === 'operators' || view === 'workflows' || view === 'private-media' ? 'jobs' : view,
    ) ?? false
  );
}

export function resolveDashboard(params: Pick<URLSearchParams, 'get'>, tenants: Tenant[], workspaces: Workspace[]) {
  const tenantId = params.get('tenant');
  const workspaceId = params.get('workspace');
  const requestedWorkspace = workspaces.find((item) => item.id === workspaceId);
  const requestedTenant = tenantId ?? requestedWorkspace?.tenant_id;
  const tenant = requestedTenant ? tenants.find((item) => item.id === requestedTenant) : tenants[0];
  const tenantWorkspaces = tenant ? workspaces.filter((item) => item.tenant_id === tenant.id) : [];

  if ((requestedTenant && !tenant) || (workspaceId && !tenantWorkspaces.some((item) => item.id === workspaceId))) {
    return {
      tenant,
      tenantWorkspaces,
      notice: 'scope' as const,
      view: undefined,
      consoleView: undefined,
      workspace: undefined,
    };
  }

  const workspace = requestedWorkspace ?? tenantWorkspaces.find((item) => item.menus.length) ?? tenantWorkspaces[0];
  const visible = consoleSections.filter((item) => canOpenView(workspace, item));
  const raw = params.get('view');
  const supplied = raw === 'sources' && params.get('tab') === 'social' ? 'social'
    : (raw === 'model-settings' && params.get('tab') === 'search') || raw === 'search-services' ? 'search-admin'
    : raw === 'permissions' ? 'governance' : raw;
  const request =
    supplied === 'agent' && canOpenView(workspace, 'factory')
      ? params.get('plan')
        ? 'expert'
        : 'factory'
      : supplied;
  const canAgent = canOpenView(workspace, 'agent');
  const canManage = tenant?.role === 'admin';
  const consoleView =
    visible.find((item) => item === (request === 'agent' ? params.get('console') : request)) ?? visible[0];
  const view: View | undefined = !request
    ? consoleView === 'factory'
      ? consoleView
      : canAgent
        ? 'agent'
        : (consoleView ?? (canManage ? 'tenant' : undefined))
    : request === 'agent' && canAgent
      ? 'agent'
      : request === 'tenant' && canManage
        ? 'tenant'
        : visible.find((item) => item === request);

  return {
    tenant,
    tenantWorkspaces,
    workspace,
    view,
    consoleView,
    notice: request && !view ? ('view' as const) : undefined,
  };
}

export function isPairing(params: Pick<URLSearchParams, 'get'>) {
  return params.get('view') === 'assistant' && params.get('pair') === '1';
}

// A scope switch must preserve the consent screen even when the interim
// workspace has no assistant permission. Never forward the previous asset.
export function scopeLink(
  params: Pick<URLSearchParams, 'get'>,
  next: { tenant: string; workspace?: string; view?: View; console?: ConsoleView },
) {
  return isPairing(params)
    ? dashboardLink({ tenant: next.tenant, workspace: next.workspace, view: 'assistant', pair: '1' })
    : dashboardLink(next);
}

export function researchSearch(params: Pick<URLSearchParams, 'get'>) {
  const view = params.get('view');
  if (view && ['governance','permissions','search-admin','search-services','social','sources','model-settings'].includes(view)) {
    const query = new URLSearchParams({view});
    for (const key of ['workspace','tenant','tab','iam','iamUser','iamKey','iamInstance','instance','document']) {
      const value = params.get(key);
      if (value) query.set(key,value);
    }
    return '?' + query.toString();
  }
  const table = view === 'datasets' || view === 'assets';
  if (view === 'assistant') {
    const query = new URLSearchParams({ view });
    for (const name of ['tenant', 'workspace', isPairing(params) ? 'pair' : 'asset']) {
      const value = params.get(name);
      if (value) query.set(name, value);
    }
    return '?' + query.toString();
  }
  if (!table && view !== 'chatbi' && view !== 'spider' && view !== 'chat') return '';
  const query = new URLSearchParams({ view });
  const keys = table ? ['tenant', 'workspace', 'asset', 'dataset', 'version', 'workbench'] : ['tenant', 'workspace', 'asset', 'chat'];
  for (const key of keys) {
    const value = params.get(key);
    if (value) query.set(key, value);
  }
  return '?' + query.toString();
}

export function dashboardLink(scope: {
  tenant?: string;
  workspace?: string;
  view?: View;
  iam?: string;
  tab?: string;
  document?: string;
  history?: string;
  instance?: string;
  pair?: '1';
  console?: ConsoleView;
  asset?: string;
  dataset?: string;
  version?: string;
  workbench?: string;
  job?: string;
  operator?: string;
  run?: string;
  plan?: string;
  project?: string;
  task?: string;
  chat?: string;
  knowledge?: string;
  library?: string;
  recipe?: string;
  sheet?: string;
  client?: string;
  rule?: string;
  fresh?: string;
}) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(scope)) {
    if (value) params.set(key, value);
  }
  return params.size ? '/dashboard?' + params.toString() : '/dashboard';
}
