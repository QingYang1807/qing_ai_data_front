'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useRef } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, operations, post, type Asset, type State, type Workspace } from './api';
import { dashboardLink } from './navigation';
import { Badge, Busy, ErrorNotice } from './shared';

type ProductionPlan = {
  id: string; asset_id: string; goal: string; run_id: string | null; status: State | 'awaiting_confirmation';
  trial?: { run_id: string | null; status: State | 'preparing'; sample_rows: number | null; quality_asset_id: string | null } | null;
  publication: { name: string; expected_version: string | null } | null;
  definition: { nodes: { id: string; operator: string; params: Record<string, unknown> }[] };
};

export function AgentProduction({ workspace, asset, goal, active }: {
  workspace: Workspace; asset: Asset; goal: string; active: boolean;
}) {
  const router = useRouter();
  const search = useSearchParams();
  const id = search.get('asset') === asset.id ? search.get('plan') : null;
  const base = '/workspaces/' + workspace.id + '/agent/plans';
  const cache = useQueryClient();
  const attempt = useRef<{ goal: string; key: string } | null>(null);
  const planKey = [workspace.id, 'production-plan', id];
  const originalQuery = search.toString();
  const saved = useQuery({
    queryKey: planKey, enabled: active && !!id,
    queryFn: () => api<ProductionPlan>(base + '/' + encodeURIComponent(id!)),
    refetchInterval: query => [query.state.data?.status, query.state.data?.trial?.status]
      .some(status => status === 'queued' || status === 'running' || status === 'preparing') ? 1500 : false,
  });
  const prepare = useMutation({
    mutationFn: (goal: string) => {
      if (attempt.current?.goal !== goal) attempt.current = { goal, key: crypto.randomUUID() };
      const init = post({ goal, asset_id: asset.id });
      const headers = new Headers(init.headers);
      headers.set('Idempotency-Key', attempt.current.key);
      return api<ProductionPlan>(base, { ...init, headers });
    },
  });
  const approve = useMutation({
    mutationFn: (plan: ProductionPlan) => api<{ id: string; status: State }>(
      base + '/' + encodeURIComponent(plan.id) + '/approve',
      post({ confirm_execution: true, confirm_publication: !!plan.publication }),
    ),
  });
  const trial = useMutation({
    mutationFn: (planId: string) => api<{ id: string }>(base + '/' + encodeURIComponent(planId) + '/trial', post()),
    onSettled: () => cache.invalidateQueries({ queryKey: planKey }),
  });
  const plan = saved.data?.asset_id === asset.id ? saved.data : undefined;
  const prompt = goal.trim();
  const busy = prepare.isPending || approve.isPending || trial.isPending;
  return <section aria-label="本地表格生产" className="agent-plan">
    <header><h2>表格生产计划</h2>{plan && plan.status !== 'awaiting_confirmation' && <Badge status={plan.status} />}</header>
    {(!plan || (prompt && prompt !== plan.goal)) && <>
      <p className="agent-hint">在上方描述整行去重、字段清洗或发布要求。计划在本地生成。</p>
      <button className="ops-button" type="button" disabled={busy || !prompt || prompt.length > 640} onClick={() =>
        prepare.mutate(prompt, { onSuccess: value => {
          cache.setQueryData([workspace.id, 'production-plan', value.id], value);
          if (window.location.pathname !== '/dashboard' || new URLSearchParams(window.location.search).toString() !== originalQuery) return;
          router.replace(dashboardLink({ tenant: workspace.tenant_id, workspace: workspace.id, view: 'agent', asset: asset.id, plan: value.id }), { scroll: false });
        } })}>准备生产计划</button>
      {prompt.length > 640 && <p className="agent-hint">生产需求最多 640 字。</p>}
    </>}
    {id && saved.isPending && <Busy label="读取生产计划" />}
    <ErrorNotice error={prepare.error ?? saved.error ?? approve.error ?? trial.error} />
    {plan && <>
      <p className="agent-plan-file">{plan.goal}</p>
      <ol className="ops-workflow-plan">{plan.definition.nodes.map(node => <li key={node.id}>
        {operations[node.operator.split('@')[0]] ?? node.operator}
      </li>)}</ol>
      {plan.publication && <p className="agent-hint">质检通过后发布至 {plan.publication.name}</p>}
      {plan.trial?.status === 'preparing' ? <Busy label="正在准备试跑样本" /> : plan.trial ? <div className="ops-actions" aria-label="样本试跑">
        <span className="agent-hint">样本试跑 · 开头 {plan.trial.sample_rows} 行</span>
        <Badge status={plan.trial.status} />
        {plan.trial.run_id && <Link className="ops-link" href={dashboardLink({ tenant: workspace.tenant_id, workspace: workspace.id,
          view: 'workflows', run: plan.trial.run_id })}>试跑详情</Link>}
        {plan.trial.quality_asset_id && <Link className="ops-link" href={dashboardLink({ tenant: workspace.tenant_id,
          workspace: workspace.id, view: 'assets', asset: plan.trial.quality_asset_id })}>样本质量报告</Link>}
      </div> : !plan.run_id && <button className="ops-button ops-fit" type="button"
        disabled={busy || !!(prompt && prompt !== plan.goal)} onClick={() => trial.mutate(plan.id)}>
        {trial.isPending ? '正在准备样本' : '试跑前 1,000 行'}
      </button>}
      {plan.run_id ? <Link className="ops-link" href={dashboardLink({ tenant: workspace.tenant_id,
        workspace: workspace.id, view: 'workflows', run: plan.run_id })}>查看运行与产物</Link>
        : <button type="button" className="ops-button ops-primary" disabled={busy || !!(prompt && prompt !== plan.goal)}
          onClick={() => approve.mutate(plan, { onSuccess: run => {
            cache.setQueryData(planKey, { ...plan, status: run.status, run_id: run.id });
            void cache.invalidateQueries({ queryKey: planKey });
          } })}>{plan.publication ? '确认运行并发布' : '确认运行计划'}</button>}
    </>}
  </section>;
}
