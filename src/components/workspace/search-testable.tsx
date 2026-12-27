'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Zap } from 'lucide-react';
import { api, type Workspace } from './api';
import { iamWrite } from './iam-api';
import { Modal, Problem } from './iam-dialogs';
import { instancePath, outcomes, servicePath, type Outcome } from './search-model';
import './iam.css';

type Item = {
  id: string;
  product: string;
  alias: string;
  version: number;
  platforms: string[];
  family: string;
  adapter: boolean;
};

export function DelegatedTests({ workspace }: { workspace: Workspace }) {
  const path = servicePath(workspace.id);
  const [opened, show] = useState(false);
  const canList = !!workspace.permissions?.allowed.includes('search.provider.list');
  // A grant can be limited to one instance and absent from a workspace-wide snapshot.
  const tests = useQuery({
    queryKey: [path, 'testable', workspace.permissions?.clock],
    enabled: !!workspace.permissions && !canList,
    gcTime: 0,
    staleTime: 0,
    retry: false,
    refetchInterval: 15000,
    refetchOnWindowFocus: 'always',
    queryFn: ({ signal }) => api<{ items: Item[] }>(path + '/testable', { signal }),
  });
  if (canList || tests.error || !tests.data?.items.length) return null;
  return (
    <div className="iam-root iam-delegated">
      <button className="iam-outline" onClick={() => show(true)}>
        <Zap size={17} />
        测试已授权的搜索服务
      </button>
      {opened && (
        <TestForm
          key={workspace.id}
          path={path}
          items={tests.data.items}
          close={() => show(false)}
          refresh={() => void tests.refetch()}
        />
      )}
    </div>
  );
}

function TestForm({
  path,
  items,
  close,
  refresh,
}: {
  path: string;
  items: Item[];
  close: () => void;
  refresh: () => void;
}) {
  const [selection, pick] = useState(items[0].id);
  const [busy, lock] = useState(false);
  const selected = items.find((i) => i.id === selection);
  return (
    <Modal title="测试已授权的搜索服务" close={close} busy={busy}>
      <label className="iam-field">
        服务实例
        <select disabled={busy} value={selection} onChange={(e) => pick(e.target.value)}>
          {!selected && <option value={selection}>此实例已不可用</option>}
          {items.map((item) => (
            <option key={item.id} value={item.id}>
              {item.alias} · {item.product} · 版本 {item.version}
            </option>
          ))}
        </select>
      </label>
      {selected && (
        <TestInstance
          key={selected.id + ':' + selected.version}
          path={path}
          item={selected}
          refresh={refresh}
          busy={busy}
          lock={lock}
        />
      )}
    </Modal>
  );
}

function TestInstance({
  item,
  path,
  refresh,
  busy,
  lock,
}: {
  item: Item;
  path: string;
  refresh: () => void;
  busy: boolean;
  lock: (v: boolean) => void;
}) {
  const [probe, setProbe] = useState(false);
  const [platform, select] = useState(item.platforms[0] ?? '');
  const [input, type] = useState('');
  const [confirmed, confirm] = useState(false);
  const [result, show] = useState<string>();
  const [error, fail] = useState<unknown>();
  const invalid = probe && (item.family === 'company' || !item.adapter || !platform || !input.trim() || !confirmed);
  async function run() {
    if (busy || invalid) return;
    lock(true);
    show(undefined);
    fail(undefined);
    try {
      const res = await iamWrite<Pick<Outcome, 'status' | 'sent'>>(instancePath(path, item.id) + '/test', {
        version: item.version,
        mode: probe ? 'probe' : 'static',
        ...(probe ? { platform, input: input.trim(), confirm_charge: true } : {}),
      });
      show((outcomes[res.status] ?? '测试未通过') + (res.sent ? ' · 已发出请求' : ' · 未外发'));
    } catch (e) {
      fail(e);
      refresh();
    } finally {
      confirm(false);
      lock(false);
    }
  }
  return (
    <>
      <label className="iam-checkline">
        <input
          type="radio"
          checked={!probe}
          disabled={busy}
          onChange={() => {
            setProbe(false);
            confirm(false);
            show(undefined);
          }}
        />
        静态校验，不连接外部服务
      </label>
      <label className="iam-checkline">
        <input
          type="radio"
          checked={probe}
          disabled={busy || item.family === 'company' || !item.adapter || !item.platforms.length}
          onChange={() => {
            setProbe(true);
            show(undefined);
          }}
        />
        真实探测
      </label>
      {probe && (
        <>
          <label className="iam-field">
            平台
            <select
              disabled={busy}
              value={platform}
              onChange={(e) => {
                select(e.target.value);
                confirm(false);
              }}
            >
              {item.platforms.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </label>
          <label className="iam-field">
            {item.family === 'fetch' ? '已许可的公开网址' : '公开测试词'}
            <input
              disabled={busy}
              maxLength={2000}
              value={input}
              onChange={(e) => {
                type(e.target.value);
                confirm(false);
              }}
            />
          </label>
          <label className="iam-checkline iam-warning">
            <input type="checkbox" disabled={busy} checked={confirmed} onChange={(e) => confirm(e.target.checked)} />
            我同意将测试输入发往该服务，可能产生费用。
          </label>
        </>
      )}
      <Problem error={error} />
      {result && <p role="status">{result}</p>}
      <footer className="iam-footer">
        <button className="iam-primary" disabled={invalid || busy} onClick={() => void run()}>
          {busy ? '正在测试…' : probe ? '确认发起真实探测' : '开始静态校验'}
        </button>
      </footer>
    </>
  );
}
