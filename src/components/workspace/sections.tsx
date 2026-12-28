'use client';

import { FieldSelect } from './select';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Database, FolderOpen, ListChecks, UploadCloud } from 'lucide-react';
import { FormEvent, useState } from 'react';
import { api, Dataset, formatDate, Job, jsonRequest, Page, post, Role, roleNames, sizeLabel, State, type TenantRole, Version, Workspace } from './api';
import { JobTable } from './jobs';
import { canOpenView, dashboardLink } from './navigation';
import { Busy, Empty, ErrorNotice, Pager, Panel } from './shared';
import { TableWorkbench } from './workbench';
import { MaterialShares } from './material-shares';

type WorkspaceOverview = {
  assets?: number; datasets?: number; worker_ready?: boolean; jobs?: Partial<Record<State, number>>; recent_jobs?: Job[];
  asset_logical_bytes?: number | null;
  compute_reservations?: { workers_with_running_attempts: number; reserved_memory_bytes: number; reserved_scratch_bytes: number } | null;
  inference_today?: { period_utc: string; dispatched_or_reserved: number; limit: number;
    priced_requests: number; unpriced_requests: number; estimated_nanousd: string | null } | null;
};

export function Overview({ workspace }: { workspace: Workspace }) {
  const summary = useQuery({
    queryKey: [workspace.id, 'overview'],
    queryFn: () => api<WorkspaceOverview>(
      '/workspaces/' + workspace.id + '/overview',
    ),
    refetchInterval: 8000,
  });
  if (summary.isPending) return <Busy />;
  if (!summary.data) return <ErrorNotice error={summary.error} retry={() => void summary.refetch()} />;
  const data = summary.data;
  const counts = ([
    { label: '资产文件', value: data.assets, icon: FolderOpen, view: 'assets' },
    { label: '排队与执行中', value: (data.jobs?.queued ?? 0) + (data.jobs?.running ?? 0), icon: ListChecks, view: 'jobs' },
    { label: '已完成任务', value: data.jobs?.succeeded ?? 0, icon: CheckCircle2, view: 'jobs' },
    { label: '已发布数据集', value: data.datasets, icon: Database, view: 'datasets' },
  ] as const).filter(item => workspace.menus.includes(item.view));
  const canJobs = workspace.menus.includes('jobs');
  const canAssets = workspace.menus.includes('assets');
  const compute = data.compute_reservations;
  const usage = data.inference_today;
  return <div className="ops-stack">
    <ErrorNotice error={summary.error} retry={() => void summary.refetch()} />
    {canJobs && data.worker_ready === false && <div className="ops-status-notice" role="status">执行器暂时离线，提交的任务会保留在队列中。</div>}
    {counts.length ? <div className="ops-stats">{counts.map(item => <Link key={item.label}
      href={dashboardLink({ view: item.view, workspace: workspace.id })} className="ops-stat">
      <span className="ops-stat-icon"><item.icon size={19} aria-hidden="true" /></span>
      <span>{item.label}</span><strong>{(item.value ?? 0).toLocaleString('zh-CN')}</strong>
    </Link>)}</div> : <Empty title="暂无可查看的统计" />}
    {(compute || usage) && <Panel title="工作区用量"><dl className="ops-detail-meta">
      {canAssets && data.asset_logical_bytes != null && <div><dt>资产逻辑大小</dt><dd>{sizeLabel(data.asset_logical_bytes)}</dd></div>}
      {compute && <>
        <div><dt>执行中 Worker</dt><dd>{compute.workers_with_running_attempts}</dd></div>
        <div><dt>任务预留内存 / 暂存</dt><dd>{sizeLabel(compute.reserved_memory_bytes)} / {sizeLabel(compute.reserved_scratch_bytes)}</dd></div>
      </>}
      {usage && <>
        <div><dt>文本推理请求 · {usage.period_utc} UTC</dt><dd>{usage.dispatched_or_reserved} / {usage.limit}</dd></div>
        {usage.estimated_nanousd !== null && <div><dt>已计价的 {usage.priced_requests} 次请求</dt>
          <dd>约 {(Number(usage.estimated_nanousd) / 1e9).toLocaleString('zh-CN', { maximumFractionDigits: 9 })} USD</dd></div>}
        {!!usage.unpriced_requests && <div><dt>待计价请求</dt><dd>{usage.unpriced_requests}</dd></div>}
      </>}
    </dl></Panel>}
    {canJobs && <Panel title="最近的处理任务" action={canAssets && workspace.role !== 'viewer' && <Link className="ops-button ops-primary"
      href={'/dashboard?view=assets&workspace=' + workspace.id}><UploadCloud size={16} aria-hidden="true" />导入文件</Link>}>
      {data.recent_jobs?.length ? <JobTable rows={data.recent_jobs} workspace={workspace} /> :
        <Empty title="还没有任务">{canAssets && workspace.role !== 'viewer' && '从资产库选择一个文件即可开始。'}</Empty>}
    </Panel>}
  </div>;
}

export function Datasets({ workspace }: { workspace: Workspace }) {
  const params = useSearchParams();
  const router = useRouter();
  const selected = params.get('dataset') ?? '';
  const [offset, setOffset] = useState(0);
  const path = '/workspaces/' + workspace.id + '/datasets';
  const canJobs = workspace.menus.includes('jobs');
  const canAssets = workspace.menus.includes('assets');
  const writable = canOpenView(workspace, 'factory') && workspace.role !== 'viewer';
  const link = (dataset?: string, version?: string) => dashboardLink({ workspace: workspace.id, view: 'datasets', dataset, version });
  const query = useQuery({ queryKey: [workspace.id, 'datasets', offset], queryFn: () => api<Page<Dataset>>(path + '?offset=' + offset) });
  const versions = useQuery({
    queryKey: [workspace.id, 'dataset', selected], enabled: !!selected,
    queryFn: () => api<Dataset & { versions: Version[] }>(path + '/' + encodeURIComponent(selected)),
  });
  const version = params.get('version') ?? versions.data?.current_version_id;
  const current = versions.data?.versions.find(item => item.id === version);
  return <div className="ops-stack wb-datasets">
    {selected && <div className="wb-source">
      <Link className="ops-link" href={link()}>返回数据集列表</Link>
      <strong>{selected}</strong>
      {versions.data && writable && <label>输入版本
        <select aria-label="输入版本" value={current?.id ?? ''} onChange={event => router.push(link(selected, event.target.value))}>
          {!current && <option value="" disabled>请选择版本</option>}
          {[...versions.data.versions].reverse().map(item => <option value={item.id} key={item.id}>
            {item.id.slice(0, 8)} · {formatDate(item.created_at)}{item.id === versions.data?.current_version_id ? ' · 当前' : ''}
          </option>)}
        </select>
      </label>}
    </div>}
    {writable && versions.data && !current && <p className="ops-error" role="alert">未找到所选版本，请重新选择。</p>}
    {!writable && params.has('workbench') && <p className="ops-error" role="alert">你没有此工作台的访问权限。</p>}
    {writable && current && <TableWorkbench workspace={workspace.id} dataset={selected} version={current.id} asset={current.asset_id} />}
    {selected && <Panel title={selected + ' · 版本记录'}>
      {versions.isPending && <Busy />}
      <ErrorNotice error={versions.error} retry={() => void versions.refetch()} />
      {versions.data && <div className="ops-table-wrap"><table className="ops-table">
        <thead><tr><th>版本</th><th>发布时间</th>{canJobs && <th>来源任务</th>}{canAssets && <th>数据文件</th>}</tr></thead>
        <tbody>{[...versions.data.versions].reverse().map(item => <tr key={item.id} className={current?.id === item.id ? 'ops-active-row' : undefined}>
          <td className="ops-mono">{item.id.slice(0, 8)}{item.id === versions.data?.current_version_id && <span className="ops-row-note">当前版本</span>}</td>
          <td>{formatDate(item.created_at)}</td>
          {canJobs && <td><Link className="ops-link" href={dashboardLink({ view: 'jobs', workspace: workspace.id, job: item.job_id })}>{item.job_id.slice(0, 8)}</Link></td>}
          {canAssets && <td><Link className="ops-link" href={dashboardLink({ view: 'assets', workspace: workspace.id, asset: item.asset_id })}>查看 Parquet</Link></td>}
        </tr>)}</tbody>
      </table></div>}
    </Panel>}
    <MaterialShares workspace={workspace} kind="dataset" />
    <Panel title="已发布数据集">
      {query.isPending && <Busy />}
      <ErrorNotice error={query.error} retry={() => void query.refetch()} />
      {query.data?.items.length === 0 && <Empty title="暂无已发布数据集">
        {canJobs && '清洗任务通过质检后，才会发布到填写的数据集名称下。'}
      </Empty>}
      {!!query.data?.items.length && <div className="ops-table-wrap"><table className="ops-table">
        <thead><tr><th>数据集</th><th>当前版本</th><th><span className="sr-only">版本记录</span></th></tr></thead>
        <tbody>{query.data.items.map(item => <tr className={selected === item.name ? 'ops-active-row' : undefined} key={item.name}>
          <td><strong>{item.name}</strong></td><td className="ops-mono">{item.current_version_id.slice(0, 8)}</td>
          <td><button className="ops-link" onClick={() => router.push(link(item.name, item.current_version_id))}>查看版本</button></td>
        </tr>)}</tbody>
      </table></div>}
      {query.data && <Pager offset={offset} next={query.data.next_offset} setOffset={setOffset} />}
    </Panel>
  </div>;
}

type MemberChange = { username: string; role: Role };
type Member = MemberChange & { tenant_role: TenantRole };
type Audit = { id: string; actor: string; action: string; resource_id: string; created_at: string };
const auditActions: Record<string, string> = {
  'workspace.created': '创建工作区', 'asset.uploaded': '上传文件', 'job.submitted': '提交任务',
  'job.cancel_requested': '请求取消任务', 'job.succeeded': '任务完成', 'job.failed': '任务失败',
  'job.cancelled': '任务取消', 'job.queued': '任务重新排队', 'member.added': '添加成员',
  'member.removed': '移除成员', 'member.role_changed': '更新成员角色',
};

export function Governance({ workspace, username, tenantAdmin }: { workspace: Workspace; username: string; tenantAdmin: boolean }) {
  const [offset, setOffset] = useState(0);
  const [confirmName, setConfirmName] = useState('');
  const [adding, setAdding] = useState<MemberChange>();
  const [editing, setEditing] = useState('');
  const [formVersion, setFormVersion] = useState(0);
  const client = useQueryClient();
  const base = '/workspaces/' + workspace.id;
  const members = useQuery({ queryKey: [workspace.id, 'members'], queryFn: () => api<{ items: Member[] }>(base + '/members') });
  const audit = useQuery({ queryKey: [workspace.id, 'audit', offset], queryFn: () => api<Page<Audit>>(base + '/audit?offset=' + offset) });
  const refresh = () => {
    void client.invalidateQueries({ queryKey: [workspace.id, 'members'] });
    void client.invalidateQueries({ queryKey: [workspace.id, 'audit'] });
    void client.invalidateQueries({ queryKey: ['workspaces'] });
  };
  const add = useMutation({
    mutationFn: (body: MemberChange) => api<void>(base + '/members', post(body)),
    onSuccess: () => { setAdding(undefined); setFormVersion(value => value + 1); refresh(); },
  });
  const update = useMutation({
    mutationFn: (input: MemberChange) => api<void>(base + '/members/' + encodeURIComponent(input.username), jsonRequest('PATCH', { role: input.role })),
    onSuccess: () => { setEditing(''); refresh(); },
  });
  const remove = useMutation({
    mutationFn: (name: string) => api<void>(base + '/members/' + encodeURIComponent(name), { method: 'DELETE' }),
    onSuccess: () => { setConfirmName(''); refresh(); },
  });
  const busy = add.isPending || update.isPending || remove.isPending;
  function addMember(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setEditing('');
    setConfirmName('');
    add.reset();
    setAdding({ username: String(form.get('username')).trim().toLowerCase(), role: form.get('role') as Role });
  }

  return <div className="ops-stack">
    <Panel title="工作区成员">
      <form key={formVersion} className="ops-form ops-invite" onSubmit={addMember} hidden={!!adding}>
        <label>账号<input name="username" disabled={busy}
          required minLength={3} maxLength={64} placeholder={tenantAdmin ? '输入已创建的账号' : '输入本租户的账号'} /></label>
        <FieldSelect label="角色" name="role" defaultValue="viewer" disabled={busy}
          options={Object.entries(roleNames).map(([id, label]) => ({ id, label }))} />
        <button className="ops-button ops-primary" type="submit" disabled={busy}>添加成员</button>
      </form>
      {adding && <div className="ops-compact-confirm ops-actions">
        <p className="ops-muted">将 <strong>{adding.username}</strong> 添加为{roleNames[adding.role]}？</p>
        <button type="button" className="ops-button ops-primary" autoFocus disabled={busy} onClick={() => add.mutate(adding)}>确认添加</button>
        <button type="button" className="ops-button" disabled={busy} onClick={() => { setAdding(undefined); add.reset(); }}>取消</button>
      </div>}
      <ErrorNotice error={add.error ?? update.error ?? remove.error ?? members.error} />
      {members.isPending && <Busy />}
      {members.data && <div className="ops-table-wrap"><table className="ops-table">
        <thead><tr><th>账号</th><th>角色</th><th><span className="sr-only">操作</span></th></tr></thead>
        <tbody>{members.data.items.map(item => <tr key={item.username}>
          <td>{item.username}{item.username === username && <span className="ops-row-note">当前账号</span>}</td>
          <td>{roleNames[item.tenant_role === 'viewer' ? 'viewer' : item.role]}
            {item.tenant_role === 'viewer' && item.role !== 'viewer' && <span className="ops-row-note">租户限制为只读，工作区原角色为{roleNames[item.role]}</span>}
          </td>
          <td>{item.username !== username && (confirmName === item.username ? <div className="ops-actions">
            <button type="button" className="ops-button ops-danger" autoFocus disabled={busy} onClick={() => remove.mutate(item.username)}>确认移除</button>
            <button type="button" className="ops-button" disabled={busy} onClick={() => { setConfirmName(''); remove.reset(); }}>取消</button>
          </div> : editing === item.username ? <form className="ops-form" onSubmit={event => {
            event.preventDefault();
            update.mutate({ username: item.username, role: new FormData(event.currentTarget).get('role') as Role });
          }}>
            <FieldSelect label="工作区角色" name="role" autoFocus
              defaultValue={item.tenant_role === 'viewer' ? 'viewer' : item.role} disabled={busy}
              options={Object.entries(roleNames).filter(([id]) => item.tenant_role !== 'viewer' || id === 'viewer')
                .map(([id, label]) => ({ id, label }))} />
            <div className="ops-actions">
              <button type="submit" className="ops-button ops-primary" disabled={busy}>保存角色</button>
              <button type="button" className="ops-button" disabled={busy} onClick={() => { setEditing(''); update.reset(); }}>取消</button>
            </div>
          </form> : <div className="ops-actions">
            <button type="button" className="ops-link" disabled={busy || !!adding || (item.tenant_role === 'viewer' && item.role === 'viewer')}
              onClick={() => { setEditing(item.username); setConfirmName(''); update.reset(); }}>修改角色</button>
            <button type="button" className="ops-link" disabled={busy || !!adding}
              onClick={() => { setConfirmName(item.username); setEditing(''); remove.reset(); }}>移除</button>
          </div>)}</td>
        </tr>)}</tbody>
      </table></div>}
    </Panel>
    <Panel title="操作审计" action={<button className="ops-button" onClick={() => void audit.refetch()}>刷新</button>}>
      {audit.isPending && <Busy />}
      <ErrorNotice error={audit.error} retry={() => void audit.refetch()} />
      {audit.data?.items.length === 0 && <Empty title="暂无操作记录" />}
      {!!audit.data?.items.length && <div className="ops-table-wrap"><table className="ops-table">
        <thead><tr><th>操作</th><th>执行者</th><th>对象编号</th><th>时间</th></tr></thead>
        <tbody>{audit.data.items.map(item => <tr key={item.id}>
          <td>{auditActions[item.action] ?? item.action}</td><td>{item.actor}</td>
          <td className="ops-mono">{item.resource_id.slice(0, 8)}</td><td>{formatDate(item.created_at)}</td>
        </tr>)}</tbody>
      </table></div>}
      {audit.data && <Pager offset={offset} next={audit.data.next_offset} setOffset={setOffset} />}
    </Panel>
  </div>;
}
