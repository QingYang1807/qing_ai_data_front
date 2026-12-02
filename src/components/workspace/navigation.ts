import type { MenuKey, Tenant, Workspace } from './api';

export const consoleViews = ['overview', 'assets', 'jobs', 'datasets', 'governance'] as const satisfies MenuKey[];
export const consoleSections = ['overview', 'sources', 'crawlers', 'schedules', 'assets', 'jobs', 'private-media', 'operators', 'workflows', 'datasets', 'products', 'annotations', 'analysis', 'sql', 'governance'] as const;
export type ConsoleView = (typeof consoleSections)[number];
export type View = ConsoleView | 'agent' | 'tenant';

export const menuNames: Record<Exclude<View, 'tenant'>, string> = {
  agent: 'Agent', overview: '概览', assets: '资产库', jobs: '处理任务', operators: '算子市场', workflows: '工作流',
  datasets: '数据集', products: '数据集市', sources: '数据采集', crawlers: '爬虫任务', schedules: '定时采集', 'private-media': 'Mac 计算', annotations: '数据标注', analysis: '分析与合成', sql: 'SQL 工作台', governance: '工作区权限与审计',
};

export function canOpenView(workspace: Workspace | undefined, view: Exclude<View, 'tenant'>) {
  if (view === 'sources' || view === 'schedules' || view === 'crawlers') return !!workspace?.menus.includes('assets');
  if (view === 'annotations') return !!workspace?.menus.includes('assets') && workspace.menus.includes('datasets');
  if (view === 'analysis' || view === 'sql') return !!workspace?.menus.includes('assets') && workspace.menus.includes('jobs');
  if (view === 'products') return !!workspace?.menus.includes('datasets');
  return workspace?.menus.includes((view === 'operators' || view === 'workflows' || view === 'private-media') ? 'jobs' : view) ?? false;
}

export function resolveDashboard(params: Pick<URLSearchParams, 'get'>, tenants: Tenant[], workspaces: Workspace[]) {
  const tenantId = params.get('tenant');
  const workspaceId = params.get('workspace');
  const requestedWorkspace = workspaces.find(item => item.id === workspaceId);
  const requestedTenant = tenantId ?? requestedWorkspace?.tenant_id;
  const tenant = requestedTenant ? tenants.find(item => item.id === requestedTenant) : tenants[0];
  const tenantWorkspaces = tenant ? workspaces.filter(item => item.tenant_id === tenant.id) : [];

  if ((requestedTenant && !tenant) || (workspaceId && !tenantWorkspaces.some(item => item.id === workspaceId))) {
    return { tenant, tenantWorkspaces, notice: 'scope' as const, view: undefined, consoleView: undefined, workspace: undefined };
  }

  const workspace = requestedWorkspace ?? tenantWorkspaces.find(item => item.menus.length) ?? tenantWorkspaces[0];
  const visible = consoleSections.filter(item => canOpenView(workspace, item));
  const request = params.get('view');
  const canAgent = workspace?.menus.includes('agent');
  const canManage = tenant?.role === 'admin';
  const consoleView = visible.find(item => item === (request === 'agent' ? params.get('console') : request)) ?? visible[0];
  const view: View | undefined = !request ? (canAgent ? 'agent' : consoleView ?? (canManage ? 'tenant' : undefined)) :
    request === 'agent' && canAgent ? 'agent' :
      request === 'tenant' && canManage ? 'tenant' : visible.find(item => item === request);

  return { tenant, tenantWorkspaces, workspace, view, consoleView, notice: request && !view ? 'view' as const : undefined };
}

export function dashboardLink(scope: { tenant?: string; workspace?: string; view?: View; console?: ConsoleView; asset?: string; job?: string; operator?: string; run?: string; plan?: string }) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(scope)) {
    if (value) params.set(key, value);
  }
  return params.size ? '/dashboard?' + params.toString() : '/dashboard';
}
