'use client';

import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { api, formatDate, type Page, post, type Workspace } from './api';
import { dashboardLink } from './navigation';
import { FieldSelect } from './select';
import { Busy, Empty, ErrorNotice, Pager, Panel } from './shared';

type Schedule = { id: string; source_id: string; pipeline_version_id: string | null; interval_seconds: number;
  max_runs: number; run_count: number; enabled: boolean; next_run_at: string | null };
type Occurrence = { id: string; sequence: number; scheduled_at: string; status: string; attempts: number;
  asset_id: string | null; changed: boolean | null; pipeline_run_id: string | null; error_code: string | null };
type SourceChoice = { id: string; name: string; mode?: 'snapshot' | 'incremental' };
type WorkflowChoice = { id: string; name: string; version: number };

export function Schedules({ workspace }: { workspace: Workspace }) {
  const base = '/workspaces/' + workspace.id;
  const cache = useQueryClient();
  const [offset, setOffset] = useState(0);
  const [selected, setSelected] = useState('');
  const [source, setSource] = useState('');
  const [pipeline, setPipeline] = useState('none');
  const createIntent = useRef<{ value: string; id: string } | null>(null);
  const editable = workspace.role !== 'viewer';
  const list = useQuery({
    queryKey: [workspace.id, 'schedules', offset],
    queryFn: () => api<Page<Schedule>>(base + '/source-schedules?offset=' + offset),
    refetchInterval: 6000,
  });
  const sources = useQuery({
    queryKey: [workspace.id, 'schedule-sources'],
    queryFn: () => api<Page<SourceChoice>>(base + '/sources?limit=50'),
  });
  const workflows = useQuery({
    queryKey: [workspace.id, 'schedule-workflows'],
    queryFn: () => api<Page<WorkflowChoice>>(base + '/pipelines'),
    enabled: editable && workspace.menus.includes('jobs'),
  });
  const create = useMutation({
    mutationFn: (values: { source_id: string; interval_seconds: number; max_runs: number; pipeline_version_id?: string }) => {
      const value = JSON.stringify(values);
      if (createIntent.current?.value !== value) createIntent.current = { value, id: crypto.randomUUID() };
      return api<Schedule>(base + '/source-schedules', post({ id: createIntent.current.id, ...values }));
    },
    onSuccess: item => {
      createIntent.current = null;
      setOffset(0);
      setSelected(item.id);
      void cache.invalidateQueries({ queryKey: [workspace.id, 'schedules'] });
    },
  });
  const toggle = useMutation({
    mutationFn: (item: Schedule) => api<Schedule>(base + '/source-schedules/' + item.id + (item.enabled ? '/pause' : '/resume'), post()),
    onSuccess: () => { void cache.invalidateQueries({ queryKey: [workspace.id, 'schedules'] }); },
  });
  const sourcesById = new Map(sources.data?.items.map(item => [item.id, item]));
  return <div className="ops-stack">
    {editable && <Panel title="定时导入数据源">
      <form className="ops-form" onSubmit={event => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        if (source) create.mutate({ source_id: source, interval_seconds: Number(data.get('interval')), max_runs: Number(data.get('runs')),
          ...(pipeline !== 'none' && { pipeline_version_id: pipeline }) });
      }}>
        <FieldSelect label="数据源" options={(sources.data?.items ?? []).map(item => ({ id: item.id, label: item.name }))}
          value={source || null} onChange={setSource} searchable required />
        {workspace.menus.includes('jobs') && <FieldSelect label="变更后运行的工作流" value={pipeline} onChange={setPipeline}
          options={[{ id: 'none', label: '仅导入数据' }, ...(workflows.data?.items ?? []).map(item => ({ id: item.id, label: item.name + ' · v' + item.version }))]}
          searchable />}
        <label>间隔（秒）<input name="interval" type="number" min="5" max="86400" defaultValue="3600" required /></label>
        <label>最多运行次数<input name="runs" type="number" min="1" max="1000" defaultValue="20" required /></label>
        <p className="ops-muted">按 UTC 时间间隔运行。快照内容变化或收到非空增量页后，触发所选工作流。</p>
        <ErrorNotice error={sources.error ?? workflows.error ?? create.error} />
        <button type="submit" className="ops-button ops-primary" disabled={!source || create.isPending}>创建计划</button>
      </form>
    </Panel>}
    <Panel title="采集计划">
      {list.isPending && <Busy />}
      <ErrorNotice error={list.error ?? toggle.error} retry={list.error ? () => void list.refetch() : undefined} />
      {list.data?.items.length === 0 && <Empty title="暂无采集计划" />}
      {!!list.data?.items.length && <div className="ops-table-wrap"><table className="ops-table">
        <thead><tr><th>数据源</th><th>进度</th><th>下次运行</th><th>操作</th></tr></thead>
        <tbody>{list.data.items.map(item => <tr key={item.id}>
          <td><button type="button" className="ops-link" onClick={() => setSelected(item.id)}>{sourcesById.get(item.source_id)?.name ?? item.source_id.slice(0, 8)}</button></td>
          <td>{item.run_count} / {item.max_runs}</td><td>{item.enabled && item.next_run_at ? formatDate(item.next_run_at) : '已停止'}</td>
          <td>{editable && item.run_count < item.max_runs && <button type="button" className="ops-button" onClick={() => toggle.mutate(item)} disabled={toggle.isPending}>{item.enabled ? '暂停' : '恢复'}</button>}</td>
        </tr>)}</tbody>
      </table></div>}
      {list.data && <Pager offset={offset} next={list.data.next_offset} setOffset={setOffset} />}
    </Panel>
    {selected && <ScheduleHistory key={selected} workspace={workspace} schedule={selected}
      incremental={sourcesById.get(list.data?.items.find(item => item.id === selected)?.source_id ?? '')?.mode === 'incremental'} />}
  </div>;
}

function ScheduleHistory({ workspace, schedule, incremental }: { workspace: Workspace; schedule: string; incremental: boolean }) {
  const [offset, setOffset] = useState(0);
  const query = useQuery({
    queryKey: [workspace.id, 'schedule-history', schedule, offset],
    queryFn: () => api<Page<Occurrence>>('/workspaces/' + workspace.id + '/source-schedules/' + schedule + '/occurrences?offset=' + offset),
    refetchInterval: 4000,
  });
  const labels: Record<string, string> = { running: '运行中', retrying: '等待重试', succeeded: '已完成', failed: '失败' };
  return <Panel title="计划运行记录">
    {query.isPending && <Busy />}
    <ErrorNotice error={query.error} />
    {query.data?.items.length === 0 && <Empty title="等待首次运行" />}
    {!!query.data?.items.length && <div className="ops-table-wrap"><table className="ops-table">
      <thead><tr><th>运行时间</th><th>状态</th><th>结果</th></tr></thead>
      <tbody>{query.data.items.map(item => <tr key={item.id}>
        <td>{formatDate(item.scheduled_at)}</td><td>{labels[item.status] ?? item.status}{item.error_code && <span className="ops-row-note">{item.error_code}</span>}</td>
        <td>{item.asset_id && <Link className="ops-link" href={dashboardLink({ workspace: workspace.id, view: 'assets', asset: item.asset_id })}>{incremental ? '查看增量批次' : item.changed ? '新快照' : '复用快照'}</Link>}
          {item.pipeline_run_id && workspace.menus.includes('jobs') && <Link className="ops-link"
            href={dashboardLink({ workspace: workspace.id, view: 'workflows', run: item.pipeline_run_id })}>工作流</Link>}</td>
      </tr>)}</tbody>
    </table></div>}
    {query.data && <Pager offset={offset} next={query.data.next_offset} setOffset={setOffset} />}
  </Panel>;
}
