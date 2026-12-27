'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Building2, ChevronRight, RefreshCw } from 'lucide-react';
import { api, type Workspace } from './api';
import { CompanyDialog, type CompanyInstance } from './search-company';
import { Problem } from './iam-dialogs';
import { servicePath } from './search-model';
import './company-search.css';

export function CompanySearch({ workspace, username }: { workspace: Workspace; username: string }) {
  const [selection, select] = useState('');
  const path = servicePath(workspace.id);
  const directory = useQuery({
    queryKey: ['company', username, workspace.id, workspace.permissions],
    queryFn: ({ signal }) => api<{ items: CompanyInstance[] }>(path + '/company', { signal }),
    refetchInterval: 15000,
    retry: false,
    gcTime: 0,
  });
  const current = directory.data?.items.find((instance) => instance.id === selection);
  return (
    <main className="qy-company">
      <header>
        <h1>国内企业查询</h1>
        <button disabled={directory.isFetching} onClick={() => void directory.refetch()}>
          <RefreshCw size={16} /> 刷新目录
        </button>
      </header>
      <p>选择已授权的服务，核对查询字段后再发送。每次查询可能产生费用。</p>
      {directory.isPending ? (
        <p role="status">正在读取工具目录…</p>
      ) : directory.error ? (
        <Problem error={directory.error} />
      ) : (
        <>
          {!directory.data.items.length && <p role="status">暂无可用工具，请联系管理员核验并授权。</p>}
          {directory.data.items.map((instance) => (
            <button key={instance.id} onClick={() => select(instance.id)}>
              <Building2 size={22} />
              <strong>{instance.alias}</strong>
              {instance.tools.length} 项工具 <ChevronRight size={18} />
            </button>
          ))}
          {current && (
            <CompanyDialog key={current.id + ':' + current.version} path={path} instance={current} close={() => select('')} />
          )}
        </>
      )}
    </main>
  );
}
