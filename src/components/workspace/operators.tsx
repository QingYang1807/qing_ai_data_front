'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { api, kindNames, type Workspace } from './api';
import { dashboardLink } from './navigation';
import { Busy, Empty, ErrorNotice } from './shared';

export type Operator = {
  id: string;
  version: string;
  title: string;
  description: string;
  category: string;
  inputs: Record<string, { kinds: string[]; required: boolean }>;
  outputs: Record<string, { kind: string; required: boolean }>;
  params_schema: { properties: Record<string, unknown>; required?: string[]; additionalProperties?: boolean };
  example: Record<string, unknown>;
  execution: { engines: string[]; strategy: 'batch' | 'global'; timeout_seconds: number };
  resources: { memory_bytes: number; scratch_bytes: number };
  policy: { network_access: boolean };
  limits: string[];
  tests: string[];
  available: boolean;
  availability_message: string | null;
  can_execute: boolean;
};

function status(operator: Operator) {
  if (!operator.available) return '当前不可用';
  return operator.can_execute ? '可执行' : '仅查看';
}

export function Operators({ workspace, operatorId }: { workspace: Workspace; operatorId: string | null }) {
  const [search, setSearch] = useState('');
  const scope = { tenant: workspace.tenant_id, workspace: workspace.id, view: 'operators' as const };
  const base = '/workspaces/' + encodeURIComponent(workspace.id) + '/operators';
  const validId = operatorId && /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(operatorId) ? operatorId : undefined;
  const listing = useQuery({
    queryKey: ['operators', workspace.id],
    queryFn: () => api<{ items: Operator[] }>(base),
    enabled: !operatorId,
  });
  const detail = useQuery({
    queryKey: ['operators', workspace.id, validId],
    queryFn: () => api<Operator>(base + '/' + encodeURIComponent(validId ?? '')),
    enabled: !!validId,
  });

  if (operatorId) {
    return <div className="ops-operator-detail">
      <Link className="ops-link" href={dashboardLink(scope)}>返回算子列表</Link>
      {!validId ? <Empty title="算子不存在" /> : <>
        {detail.isPending && <Busy label="正在加载算子详情" />}
        <ErrorNotice error={detail.error} retry={() => detail.refetch()} />
        {detail.data && <OperatorDetail operator={detail.data} />}
      </>}
    </div>;
  }

  if (listing.isPending) return <Busy label="正在加载算子目录" />;
  if (listing.error) return <ErrorNotice error={listing.error} retry={() => listing.refetch()} />;
  const query = search.trim().toLowerCase();
  const operators = listing.data.items.filter(operator =>
    [operator.title, operator.id, operator.category, operator.description].some(value => value.toLowerCase().includes(query))
  );

  return <section className="ops-panel ops-operator-catalog" aria-label="算子列表">
    <div className="ops-operator-search">
      <label htmlFor="operator-search">搜索算子</label>
      <input id="operator-search" className="ops-filter" type="search" value={search} onChange={event => setSearch(event.target.value)}
        placeholder="搜索名称、ID 或类别" />
    </div>
    {!operators.length ? <Empty title={listing.data.items.length ? '没有匹配的算子' : '暂无算子'}>
      {query && <button className="ops-button" type="button" onClick={() => setSearch('')}>清除搜索</button>}
    </Empty> : <ul className="ops-operator-list">
      {operators.map(operator => <li key={operator.id}>
        <Link href={dashboardLink({ ...scope, operator: operator.id })}>
          <span><strong>{operator.title}</strong><code>{operator.id}</code></span>
          <span className="ops-operator-category">{operator.category}</span>
          <span className="ops-badge">{status(operator)}</span>
        </Link>
      </li>)}
    </ul>}
  </section>;
}

function OperatorDetail({ operator }: { operator: Operator }) {
  return <section className="ops-panel">
    <div className="ops-panel-head">
      <div><h2>{operator.title}</h2><code>{operator.id}@{operator.version}</code></div>
      <span className="ops-badge">{status(operator)}</span>
    </div>
    <p>{operator.description}</p>
    {operator.availability_message && <p className="ops-status-notice" role="status">{operator.availability_message}</p>}
    <dl className="ops-detail-meta">
      <div><dt>引擎</dt><dd>{operator.execution.engines.join('、')}</dd></div>
      <div><dt>执行方式</dt><dd>{operator.execution.strategy === 'global' ? '全局处理' : '批处理'}</dd></div>
      <div><dt>执行超时</dt><dd>{operator.execution.timeout_seconds} 秒</dd></div>
      <div><dt>调度预留</dt><dd>{operator.resources.memory_bytes / 1024 ** 2} MiB 内存</dd></div>
      <div><dt>外部模型调用</dt><dd>{operator.policy.network_access ? '需要' : '无需'}</dd></div>
    </dl>
    <h3>输入和产物</h3>
    <ul className="ops-operator-ports">
      {Object.entries(operator.inputs).map(([name, port]) => <li key={'input-' + name}>
        输入 <code>{name}</code>　{port.kinds.map(kind => kindNames[kind] ?? kind).join('、')}
      </li>)}
      {Object.entries(operator.outputs).map(([name, port]) => <li key={'output-' + name}>
        产物 <code>{name}</code>　{kindNames[port.kind] ?? port.kind}　{port.required ? '必需' : '按处理结果生成'}
      </li>)}
    </ul>
    {operator.limits.length > 0 && <ul className="ops-operator-ports">
      {operator.limits.map(limit => <li key={limit}>{limit}</li>)}
    </ul>}
    <details><summary>参数示例</summary><pre>{JSON.stringify(operator.example, null, 2)}</pre></details>
    <details><summary>参数 JSON Schema</summary><pre>{JSON.stringify(operator.params_schema, null, 2)}</pre></details>
    {operator.tests.length > 0 && <details><summary>验证用例</summary><ul className="ops-operator-ports">
      {operator.tests.map(test => <li key={test}><code>{test}</code></li>)}
    </ul></details>}
  </section>;
}
