'use client';

import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api, formatDate, type Page, post, type Workspace } from './api';
import { dashboardLink } from './navigation';
import { FieldSelect } from './select';
import { Busy, Empty, ErrorNotice, Pager, Panel } from './shared';

type Recipe = { id: string; name: string; host: string; fields: string[]; limit: number };
type CrawlRun = { id: string; recipe_id: string; pipeline_run_id?: string | null; pipeline_error_code?: string | null; status: string; asset_id: string | null; error_code: string | null; created_at: string };
const states: Record<string, string> = {
  dispatching: '正在派发', dispatch_unknown: '派发结果未确认', queued: '排队中', running: '执行中',
  completed: '已完成', partial: '部分完成', failed: '失败', cancelled: 'Factory 已取消', sync_stopped: '已停止同步', timed_out: '等待结果超时', rejected: '派发被拒绝',
};

export function Crawlers({ workspace }: { workspace: Workspace }) {
  const base = '/workspaces/' + workspace.id;
  const cache = useQueryClient();
  const [recipeId, chooseRecipe] = useState('');
  const [offset, setOffset] = useState(0);
  const [pipeline, setPipeline] = useState('none');
  const write = workspace.role !== 'viewer' && workspace.menus.includes('jobs');
  const recipes = useQuery({
    queryKey: [workspace.id, 'crawler-recipes'],
    queryFn: () => api<{ items: Recipe[] }>(base + '/crawler-recipes'),
  });
  const pipelines = useQuery({
    queryKey: [workspace.id, 'crawler-pipelines'],
    queryFn: () => api<Page<{ id: string; name: string; version: number }>>(base + '/pipelines'),
    enabled: write,
  });
  const runs = useQuery({
    queryKey: [workspace.id, 'crawler-runs', offset],
    queryFn: () => api<Page<CrawlRun>>(base + '/crawler-runs?offset=' + offset),
    refetchInterval: query => query.state.data?.items.some(item => ['queued', 'running', 'dispatching'].includes(item.status)) ? 3500 : false,
  });
  const refresh = () => { void cache.invalidateQueries({ queryKey: [workspace.id, 'crawler-runs'] }); };
  const run = useMutation({
    mutationFn: async ({ recipe, version }: { recipe: string; version: string }) => {
      const key = 'dataops-crawl:v1:' + workspace.id + ':' + recipe + ':' + version;
      const id = sessionStorage.getItem(key) ?? crypto.randomUUID();
      sessionStorage.setItem(key, id);
      const result = await api<CrawlRun>(base + '/crawler-runs', post({
        id, recipe_id: recipe, ...(version !== 'none' && { pipeline_version_id: version }),
      }));
      sessionStorage.removeItem(key);
      return result;
    },
    onSuccess: () => { setOffset(0); refresh(); },
  });
  const sync = useMutation({
    mutationFn: (id: string) => api<CrawlRun>(base + '/crawler-runs/' + id + '/sync', post()),
    onSuccess: refresh,
  });
  const stopSync = useMutation({
    mutationFn: (id: string) => api<CrawlRun>(base + '/crawler-runs/' + id + '/stop-sync', post()),
    onSuccess: refresh,
  });
  const recipe = recipes.data?.items.find(item => item.id === recipeId);
  return <div className="ops-stack">
    <Panel title="工作区已授权的爬虫">
      {recipes.isPending && <Busy />}
      <ErrorNotice error={run.error instanceof TypeError ? new Error('连接中断。重新选择原配方和工作流后可安全查询原任务。') : recipes.error ?? pipelines.error ?? run.error} />
      {recipes.data?.items.length === 0 && <Empty title="当前工作区没有已配置的爬虫" />}
      {!!recipes.data?.items.length && <form className="ops-form" onSubmit={event => {
        event.preventDefault();
        if (recipe && write && !run.isPending) run.mutate({ recipe: recipe.id, version: pipeline });
      }}>
        <FieldSelect label="选择爬虫" options={recipes.data.items.map(item => ({ id: item.id, label: item.name, detail: item.host }))}
          value={recipeId || null} onChange={chooseRecipe} required searchable />
        {recipe && <p>来源 {recipe.host} · 最多 {recipe.limit} 条 · 字段 {recipe.fields.join('、')}</p>}
        {write && <FieldSelect label="同步后运行工作流" value={pipeline} onChange={setPipeline}
          options={[{ id: 'none', label: '仅导入采集资产' }, ...(pipelines.data?.items ?? []).map(item => ({
            id: item.id, label: item.name + ' · v' + item.version,
          }))]} searchable />}
        {write && <button className="ops-button ops-primary" type="submit" disabled={!recipe || run.isPending}>派发采集任务</button>}
      </form>}
    </Panel>
    <Panel title="爬取任务">
      {runs.isPending && <Busy />}
      <ErrorNotice error={runs.error ?? sync.error ?? stopSync.error} />
      {runs.data?.items.length === 0 && <Empty title="暂无爬取任务" />}
      {!!runs.data?.items.length && <div className="ops-table-wrap"><table className="ops-table">
        <thead><tr><th>爬虫</th><th>状态</th><th>操作</th></tr></thead>
        <tbody>{runs.data.items.map(item => <tr key={item.id}>
          <td>{recipes.data?.items.find(recipe => recipe.id === item.recipe_id)?.name ?? item.recipe_id}<span className="ops-row-note">{formatDate(item.created_at)}</span></td>
          <td>{states[item.status] ?? item.status}{item.error_code && <span className="ops-row-note">{item.error_code}</span>}</td>
          <td>{item.pipeline_run_id && workspace.menus.includes('jobs') && <Link className="ops-link"
            href={dashboardLink({ workspace: workspace.id, view: 'workflows', run: item.pipeline_run_id })}>查看后续工作流</Link>}
            {item.pipeline_error_code && <span className="ops-row-note">工作流未入队，请检查绑定版本。</span>}
            {item.asset_id && <Link className="ops-link" href={dashboardLink({ workspace: workspace.id, view: 'assets', asset: item.asset_id })}>查看采集资产</Link>}
            {write && !item.asset_id && ['queued', 'running', 'completed', 'partial'].includes(item.status) &&
              <button type="button" className="ops-button" disabled={sync.isPending} onClick={() => sync.mutate(item.id)}>同步状态与结果</button>}
            {write && ['queued', 'running'].includes(item.status) &&
              <button type="button" className="ops-button" title="暂停平台结果采集，Factory 任务仍可继续执行"
                disabled={stopSync.isPending} onClick={() => stopSync.mutate(item.id)}>停止本地同步</button>}</td>
        </tr>)}</tbody>
      </table></div>}
      {runs.data && <Pager offset={offset} next={runs.data.next_offset} setOffset={setOffset} />}
    </Panel>
  </div>;
}
