'use client';

import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Database, FolderOpen, ListChecks, UploadCloud } from 'lucide-react';
import { FormEvent, useState } from 'react';
import { api, Dataset, formatDate, Job, Page, post, Role, roleNames, State, Version, Workspace } from './api';
import { JobTable } from './jobs';
import { Busy, Empty, ErrorNotice, Pager, Panel } from './shared';

export function Overview({ workspace }: { workspace: Workspace }) {
  const summary = useQuery({
    queryKey: [workspace.id, 'overview'],
    queryFn: () => api<{ assets: number; datasets: number; worker_ready: boolean; jobs: Partial<Record<State, number>>; recent_jobs: Job[] }>(
      '/workspaces/' + workspace.id + '/overview',
    ),
    refetchInterval: 8000,
  });
  if (summary.isPending) return <Busy />;
  if (!summary.data) return <ErrorNotice error={summary.error} retry={() => void summary.refetch()} />;
  const data = summary.data;
  const counts = [
    { label: '资产文件', value: data.assets, icon: FolderOpen, view: 'assets' },
    { label: '排队与执行中', value: (data.jobs.queued ?? 0) + (data.jobs.running ?? 0), icon: ListChecks, view: 'jobs' },
    { label: '已完成任务', value: data.jobs.succeeded ?? 0, icon: CheckCircle2, view: 'jobs' },
    { label: '已发布数据集', value: data.datasets, icon: Database, view: 'datasets' },
  ];
  return <div className="ops-stack">
    {!data.worker_ready && <div className="ops-status-notice" role="status">执行器暂时离线，提交的任务会保留在队列中。</div>}
    <div className="ops-stats">{counts.map(item => <Link key={item.label}
      href={'/dashboard?view=' + item.view + '&workspace=' + workspace.id} className="ops-stat">
      <span className="ops-stat-icon"><item.icon size={19} aria-hidden="true" /></span>
      <span>{item.label}</span><strong>{item.value.toLocaleString('zh-CN')}</strong>
    </Link>)}</div>
    <Panel title="最近的处理任务" action={workspace.role !== 'viewer' && <Link className="ops-button ops-primary"
      href={'/dashboard?view=assets&workspace=' + workspace.id}><UploadCloud size={16} aria-hidden="true" />导入文件</Link>}>
      <ErrorNotice error={summary.error} retry={() => void summary.refetch()} />
      {data.recent_jobs.length ? <JobTable rows={data.recent_jobs} workspace={workspace} /> :
        <Empty title="还没有任务">从资产库选择一个文件即可开始。</Empty>}
    </Panel>
  </div>;
}

export function Datasets({ workspace }: { workspace: Workspace }) {
  const [selected, setSelected] = useState('');
  const [offset, setOffset] = useState(0);
  const path = '/workspaces/' + workspace.id + '/datasets';
  const query = useQuery({ queryKey: [workspace.id, 'datasets', offset], queryFn: () => api<Page<Dataset>>(path + '?offset=' + offset) });
  const versions = useQuery({
    queryKey: [workspace.id, 'dataset', selected], enabled: !!selected,
    queryFn: () => api<Dataset & { versions: Version[] }>(path + '/' + encodeURIComponent(selected)),
  });
  return <div className="ops-stack">
    <Panel title="已发布数据集">
      {query.isPending && <Busy />}
      <ErrorNotice error={query.error} retry={() => void query.refetch()} />
      {query.data?.items.length === 0 && <Empty title="暂无已发布数据集">
        清洗任务通过质检后，才会发布到填写的数据集名称下。
      </Empty>}
      {!!query.data?.items.length && <div className="ops-table-wrap"><table className="ops-table">
        <thead><tr><th>数据集</th><th>当前版本</th><th><span className="sr-only">版本记录</span></th></tr></thead>
        <tbody>{query.data.items.map(item => <tr className={selected === item.name ? 'ops-active-row' : undefined} key={item.name}>
          <td><strong>{item.name}</strong></td><td className="ops-mono">{item.current_version_id.slice(0, 8)}</td>
          <td><button className="ops-link" onClick={() => setSelected(item.name)}>查看版本</button></td>
        </tr>)}</tbody>
      </table></div>}
      {query.data && <Pager offset={offset} next={query.data.next_offset} setOffset={setOffset} />}
    </Panel>
    {selected && <Panel title={selected + ' · 版本记录'}>
      {versions.isPending && <Busy />}
      <ErrorNotice error={versions.error} retry={() => void versions.refetch()} />
      {versions.data && <div className="ops-table-wrap"><table className="ops-table">
        <thead><tr><th>版本</th><th>发布时间</th><th>来源任务</th><th>数据文件</th></tr></thead>
        <tbody>{[...versions.data.versions].reverse().map(item => <tr key={item.id}>
          <td className="ops-mono">{item.id.slice(0, 8)}{item.id === versions.data?.current_version_id && <span className="ops-row-note">当前版本</span>}</td>
          <td>{formatDate(item.created_at)}</td>
          <td><Link className="ops-link" href={'/dashboard?view=jobs&workspace=' + workspace.id + '&job=' + item.job_id}>{item.job_id.slice(0, 8)}</Link></td>
          <td><Link className="ops-link" href={'/dashboard?view=assets&workspace=' + workspace.id + '&asset=' + item.asset_id}>查看 Parquet</Link></td>
        </tr>)}</tbody>
      </table></div>}
    </Panel>}
  </div>;
}

type Member = { username: string; role: Role };
type Audit = { id: string; actor: string; action: string; resource_id: string; created_at: string };
const auditActions: Record<string, string> = {
  'workspace.created': '创建工作区', 'asset.uploaded': '上传文件', 'job.submitted': '提交任务',
  'job.cancel_requested': '请求取消任务', 'job.succeeded': '任务完成', 'job.failed': '任务失败',
  'job.cancelled': '任务取消', 'job.queued': '任务重新排队', 'member.added': '添加成员', 'member.removed': '移除成员',
};

export function Governance({ workspace, username }: { workspace: Workspace; username: string }) {
  const [offset, setOffset] = useState(0);
  const [confirmName, setConfirmName] = useState('');
  const [memberName, setMemberName] = useState('');
  const client = useQueryClient();
  const base = '/workspaces/' + workspace.id;
  const members = useQuery({ queryKey: [workspace.id, 'members'], queryFn: () => api<{ items: Member[] }>(base + '/members') });
  const audit = useQuery({ queryKey: [workspace.id, 'audit', offset], queryFn: () => api<Page<Audit>>(base + '/audit?offset=' + offset) });
  const refresh = () => {
    void client.invalidateQueries({ queryKey: [workspace.id, 'members'] });
    void client.invalidateQueries({ queryKey: [workspace.id, 'audit'] });
  };
  const add = useMutation({
    mutationFn: (body: Member) => api<Member>(base + '/members', post(body)),
    onSuccess: () => { setMemberName(''); refresh(); },
  });
  const remove = useMutation({
    mutationFn: (name: string) => api<void>(base + '/members/' + encodeURIComponent(name), { method: 'DELETE' }),
    onSuccess: () => { setConfirmName(''); refresh(); },
  });
  function addMember(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    add.mutate({ username: memberName, role: form.get('role') as Role });
  }

  return <div className="ops-stack">
    <Panel title="工作区成员">
      <form className="ops-form ops-invite" onSubmit={addMember}>
        <label>账号<input name="username" value={memberName} onChange={event => setMemberName(event.target.value)}
          required minLength={3} maxLength={64} placeholder="输入已创建的账号" /></label>
        <label>角色<select name="role" defaultValue="viewer">
          {Object.entries(roleNames).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </select></label>
        <button className="ops-button ops-primary" type="submit" disabled={add.isPending}>添加成员</button>
      </form>
      <ErrorNotice error={add.error ?? remove.error ?? members.error} />
      {members.isPending && <Busy />}
      {members.data && <div className="ops-table-wrap"><table className="ops-table">
        <thead><tr><th>账号</th><th>角色</th><th><span className="sr-only">操作</span></th></tr></thead>
        <tbody>{members.data.items.map(item => <tr key={item.username}>
          <td>{item.username}{item.username === username && <span className="ops-row-note">当前账号</span>}</td>
          <td>{roleNames[item.role]}</td>
          <td>{item.username !== username && (confirmName === item.username ? <div className="ops-actions">
            <button type="button" className="ops-button ops-danger" disabled={remove.isPending} onClick={() => remove.mutate(item.username)}>确认移除</button>
            <button type="button" className="ops-button" disabled={remove.isPending} onClick={() => setConfirmName('')}>取消</button>
          </div> : <button type="button" className="ops-link" onClick={() => setConfirmName(item.username)}>移除</button>)}</td>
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
