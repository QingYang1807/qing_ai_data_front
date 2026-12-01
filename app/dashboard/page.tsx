'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Database, FolderOpen, LayoutDashboard, ListChecks, LogOut, Plus, ShieldCheck, Sparkles } from 'lucide-react';
import { FormEvent, Suspense, useEffect, useState } from 'react';
import { api, ApiError, post, roleNames, Workspace } from '@/components/workspace/api';
import { Brand, Busy, Empty, ErrorNotice } from '@/components/workspace/shared';
import { Agent } from '@/components/workspace/agent';
import { Assets } from '@/components/workspace/assets';
import { Jobs } from '@/components/workspace/jobs';
import { Datasets, Governance, Overview } from '@/components/workspace/sections';

const sections = [
  { id: 'overview', label: '概览', icon: LayoutDashboard, description: '查看当前工作区的数据和任务状态。' },
  { id: 'assets', label: '资产库', icon: FolderOpen, description: '上传、预览与追溯原始文件和处理产物。' },
  { id: 'jobs', label: '处理任务', icon: ListChecks, description: '提交处理任务，查看执行状态和产物。' },
  { id: 'datasets', label: '数据集', icon: Database, description: '查看已通过质检的数据集与历史版本。' },
  { id: 'governance', label: '权限与审计', icon: ShieldCheck, description: '管理工作区成员，查阅操作记录。' },
];

export default function Dashboard() {
  return <Suspense fallback={<main className="ops-page"><Busy /></main>}><Workbench /></Suspense>;
}

function Workbench() {
  const router = useRouter();
  const params = useSearchParams();
  const client = useQueryClient();
  const account = useQuery({ queryKey: ['session'], queryFn: () => api<{ username: string }>('/session') });
  const workspaces = useQuery({
    queryKey: ['workspaces'], queryFn: () => api<{ items: Workspace[] }>('/workspaces'), enabled: !!account.data,
  });
  const [selected, setSelected] = useState('');
  const [creating, setCreating] = useState(false);
  const workspace = workspaces.data?.items.find(item => item.id === (params.get('workspace') || selected)) ?? workspaces.data?.items[0];
  const visible = sections.filter(item => item.id !== 'governance' || workspace?.role === 'admin');
  const view = params.get('view');
  const agentMode = !view || view === 'agent';
  const section = visible.find(item => item.id === (agentMode ? params.get('console') : view)) ?? sections[0];
  const asset = params.get('asset');
  const job = params.get('job');
  const focus = { ...(workspace && { workspace: workspace.id }), ...(asset && { asset }), ...(job && { job }) };
  const agentLink = '/dashboard?' + new URLSearchParams({ ...focus, view: 'agent', console: section.id });
  const consoleLink = '/dashboard?' + new URLSearchParams({ ...focus, view: section.id });
  const add = useMutation({
    mutationFn: (name: string) => api<Workspace>('/workspaces', post({ name })),
    onSuccess: async item => {
      setSelected(item.id);
      await client.invalidateQueries({ queryKey: ['workspaces'] });
      setCreating(false);
      router.replace(dashboardLink(agentMode ? 'agent' : 'overview', item.id));
    },
  });
  const logout = useMutation({
    mutationFn: () => api<void>('/logout', post()),
    onSuccess: () => { client.clear(); router.replace('/login'); },
  });
  const invalid = [account.error, workspaces.error].some(error => error instanceof ApiError && error.status === 401);

  useEffect(() => {
    if (invalid) router.replace('/login');
  }, [invalid, router]);

  useEffect(() => {
    const onExpired = () => { client.clear(); router.replace('/login'); };
    window.addEventListener('dataops-session-expired', onExpired);
    return () => window.removeEventListener('dataops-session-expired', onExpired);
  }, [client, router]);

  function createWorkspace(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    add.mutate(String(new FormData(event.currentTarget).get('name')));
  }

  if (invalid || account.isPending) return <main className="ops-page"><Busy label="正在检查登录状态" /></main>;
  if (!account.data) return <main className="ops-page ops-unavailable">
    <Brand /><h1>暂时无法打开工作台</h1><ErrorNotice error={account.error} retry={() => void account.refetch()} />
    <Link href="/login" className="ops-link">返回登录</Link>
  </main>;

  return <div className="ops-shell">
    <a href="#workspace-content" className="ops-skip">跳到工作区内容</a>
    <header className="ops-topbar">
      <Brand />
      <nav className="ops-mode-switch" aria-label="工作台模式">
        <Link href={agentLink} aria-current={agentMode ? 'page' : undefined}><Sparkles size={15} aria-hidden="true" />Agent</Link>
        <Link href={consoleLink} aria-current={!agentMode ? 'page' : undefined}><LayoutDashboard size={15} aria-hidden="true" />业务控制台</Link>
      </nav>
      <div className="ops-top-actions">
        <span className="ops-account">{account.data.username}</span>
        <button className="ops-button ops-logout" disabled={logout.isPending} type="button" onClick={() => logout.mutate()}>
          <LogOut size={16} aria-hidden="true" />退出
        </button>
      </div>
    </header>
    <div className={'ops-layout' + (agentMode ? ' ops-layout-agent' : '')}>
      <aside className="ops-sidebar">
        <div className="ops-workspace-select">
          <label htmlFor="workspace-picker">工作区</label>
          <div>
            <select id="workspace-picker" value={workspace?.id ?? ''} onChange={event => {
              setSelected(event.target.value);
              router.replace(dashboardLink(agentMode ? 'agent' : 'overview', event.target.value));
            }}>
              {!workspace && <option value="">暂无工作区</option>}
              {workspaces.data?.items.map(item => <option value={item.id} key={item.id}>{item.name}</option>)}
            </select>
            <button className="ops-button ops-icon" type="button" aria-label="新建工作区" onClick={() => setCreating(value => !value)}>
              <Plus size={17} aria-hidden="true" />
            </button>
          </div>
          {workspace && <span>{roleNames[workspace.role]}</span>}
        </div>
        {workspace && !agentMode && <nav aria-label="工作台导航">
          {visible.map(item => <Link key={item.id} href={dashboardLink(item.id, workspace.id)}
            aria-current={item.id === section.id ? 'page' : undefined}>
            <item.icon size={17} aria-hidden="true" />{item.label}
          </Link>)}
        </nav>}
      </aside>
      <main id="workspace-content" className="ops-page">
        <ErrorNotice error={logout.error} />
        {creating && <section className="ops-panel ops-create-workspace">
          <h2>新建工作区</h2>
          <form className="ops-form" onSubmit={createWorkspace}>
            <label>工作区名称<input name="name" required maxLength={80} autoFocus placeholder="例如 客户反馈分析" /></label>
            <ErrorNotice error={add.error} />
            <div className="ops-actions">
              <button className="ops-button ops-primary" type="submit" disabled={add.isPending}>创建工作区</button>
              <button className="ops-button" type="button" onClick={() => { add.reset(); setCreating(false); }}>取消</button>
            </div>
          </form>
        </section>}
        {workspaces.isPending && <Busy label="正在加载工作区" />}
        <ErrorNotice error={workspaces.error} retry={() => void workspaces.refetch()} />
        {!workspace && workspaces.data && !creating && <Empty title="创建你的第一个工作区">
          <p>工作区保存团队文件、任务和数据集。</p>
          <button className="ops-button ops-primary" onClick={() => setCreating(true)}><Plus size={16} />新建工作区</button>
        </Empty>}
        {workspace && <div hidden={!agentMode}>
          <Agent key={workspace.id} workspace={workspace} initialAsset={asset} active={agentMode} />
        </div>}
        {workspace && !agentMode && <>
          <div className="ops-page-head"><h1>{section.label}</h1><p>{section.description}</p></div>
          <div key={workspace.id + section.id}>
            {section.id === 'overview' && <Overview workspace={workspace} />}
            {section.id === 'assets' && <Assets workspace={workspace} assetId={asset} />}
            {section.id === 'jobs' && <Jobs workspace={workspace} initialAsset={asset} jobId={job} />}
            {section.id === 'datasets' && <Datasets workspace={workspace} />}
            {section.id === 'governance' && <Governance workspace={workspace} username={account.data.username} />}
          </div>
        </>}
      </main>
    </div>
  </div>;
}

function dashboardLink(section: string, workspace: string) {
  return '/dashboard?' + new URLSearchParams({ view: section, workspace }).toString();
}
