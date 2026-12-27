'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from './api';
import { iamWrite } from './iam-api';
import { Modal, Problem } from './iam-dialogs';
import { formatTime } from './iam-model';
import { instancePath, type Instance, type Permission, type Product } from './search-model';
import './search.css';

type Tool = {
  name: string;
  key: string;
  rev: number;
  input_schema: Record<string, unknown>;
  output_schema?: Record<string, unknown> | null;
  verified: boolean;
  allowed: boolean;
};

type Directory = { version: number; tools: Tool[] };
export type CompanyInstance = Directory & Pick<Instance, 'id' | 'product' | 'alias'>;
type CompanyReply = {
  status: 'success' | 'empty';
  items: Record<string, string>[];
  observed_at: string;
  trace_id: string;
};
type Props = { path: string; close: () => void } & (
  | { instance: CompanyInstance; product?: never; permission?: never; refresh?: never }
  | { instance: Instance; product: Product; permission: Permission; refresh: () => void }
);

function parameters(value: string, rest: boolean): Record<string, unknown> | undefined {
  if (rest) return value.trim() ? { query: value.trim() } : undefined;
  try {
    const json: unknown = JSON.parse(value);
    if (json && typeof json === 'object' && !Array.isArray(json)) return json as Record<string, unknown>;
  } catch {
    return;
  }
}

function companyName(item: Record<string, string>) {
  return item.CompanyName || item.Name || item.companyName || item.name || item['企业名称'] || item['公司名称'];
}

function CompanyResults({ result, instance, tool }: {
  result: CompanyReply;
  instance: string;
  tool: string;
}) {
  const [choice, choose] = useState<number>();
  const candidates = result.items.length > 1 && result.items.every((r) => companyName(r));
  const items = candidates ? result.items.filter((_, index) => index === choice) : result.items;
  return (
    <>
      <p>来源为企查查 · {instance} · {tool}。以下授权字段仅供查看，未提供或未获许可的字段不展示。不能保存、导出或传给模型。</p>
      {candidates && (
        <fieldset className="ss-company-pick">
          <legend>请选择匹配的主体，核对信用代码及注册地</legend>
          {result.items.map((row, index) => (
            <label key={index}>
              <input type="radio" name="matched-company" checked={choice === index} onChange={() => choose(index)} />
              {companyName(row)} · {row.CreditCode || row['统一社会信用代码'] || '未提供信用代码'} ·{' '}
              {row['注册地'] || row.City || row.Province || '未提供注册地'}
            </label>
          ))}
        </fieldset>
      )}
      {items.map((item, i) => (
        <dl key={i}>
          {Object.entries(item).map(([name, content]) => (
            <div key={name}><dt>{name}</dt><dd>{content}</dd></div>
          ))}
        </dl>
      ))}
    </>
  );
}

export function CompanyDialog(props: Props) {
  const { path, instance, close, permission, product, refresh } = props;
  const endpoint = instancePath(path, instance.id);
  const rest = instance.product === 'qcc';
  const canDiscover = !!(product?.discovery && permission?.('search.product.discover'));
  const canProbe = permission?.('search.provider.test');
  const [busy, lock] = useState(false);
  const [accepted, approve] = useState(false);
  const [discover, consent] = useState(false);
  const [message, notify] = useState('');
  const [error, fail] = useState<unknown>();
  const [selection, select] = useState('');
  const [value, edit] = useState(rest ? '' : '{}');
  const [result, show] = useState<CompanyReply>();
  const [tested, report] = useState(false);
  const catalog = useQuery({
    queryKey: [endpoint, 'company-tools', instance.version],
    queryFn: ({ signal }) => api<Directory>(endpoint + '/tools', { signal }),
    enabled: !!product?.discovery,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
  });
  const directory = props.product ? catalog.data : props.instance;
  const tools = directory?.tools ?? [];
  const active = selection ? tools.find((t) => t.key === selection) : tools[0];
  const input = parameters(value, rest);
  const properties = active?.input_schema.properties;
  const simpleName = !!properties && typeof properties === 'object' &&
    Object.keys(properties).find((name) => ['query', 'keyword', 'searchKey', 'companyName'].includes(name));
  const ready = !product || (props.product && props.instance.configured && product.adapter);
  const tool = rest && props.product ? props.instance.config.variant : active?.name;
  const stale = !!directory && directory.version !== instance.version;
  const invalid = busy || !ready || !tool || !input || !accepted || stale || !active?.verified;

  function reset() {
    approve(false);
    consent(false);
    show(undefined);
    fail(undefined);
    notify('');
  }

  async function discoverTools() {
    if (!canDiscover || !discover || !ready || busy) return;
    lock(true);
    reset();
    select('');
    edit('{}');
    try {
      const data = await iamWrite<Directory>(endpoint + '/discover', { version: instance.version, confirm_charge: true });
      await catalog.refetch();
      notify('已读取 ' + data.tools.length + ' 项工具。新增或变更的工具需在权限管理中重新核验。');
      refresh?.();
    } catch (e) {
      fail(e);
    } finally {
      lock(false);
    }
  }

  async function request(mode: 'probe' | 'lookup') {
    if (invalid || (mode === 'probe' ? !canProbe : !active?.allowed)) return;
    lock(true);
    reset();
    try {
      const data = await iamWrite<CompanyReply>(endpoint + '/company', {
        version: instance.version,
        confirm_charge: true,
        tool,
        arguments: input,
        mode,
      });
      report(mode === 'probe');
      show(data);
      refresh?.();
    } catch (e) {
      fail(e);
    } finally {
      lock(false);
    }
  }

  return (
    <Modal title={instance.alias + ' · 企业查询'} busy={busy} close={close} wide>
      <p>{product?.name ?? instance.product} · 已保存版本 {instance.version}</p>
      {product && !ready && <p className="iam-warning">{!product.adapter ? product.note : '请先保存实例凭据。'}</p>}
      {canDiscover && (
        <section>
          <label className="iam-checkline">
            <input type="checkbox" disabled={!ready || busy} checked={discover} onChange={(e) => consent(e.target.checked)} />
            同意连接此实例的服务商刷新工具目录，可能消耗额度。
          </label>
          <button
            data-qy-action="A-detail.discover"
            className="iam-outline"
            disabled={!discover || !ready || busy}
            onClick={() => void discoverTools()}
          >
            刷新工具目录
          </button>
        </section>
      )}
      {message && <p role="status">{message}</p>}
      {catalog.isFetching && <p>正在读取工具目录…</p>}
      {product && <Problem error={catalog.error} retry={() => void catalog.refetch()} />}
      {stale && <p className="iam-warning">目录与当前版本不一致，请关闭并刷新服务配置。</p>}
      {!tools.length && !catalog.isFetching && !catalog.error && ready && <p>当前实例暂无可用工具。</p>}
      {tools.length > 0 && (
        <label className="iam-field">
          选择工具
          <select disabled={busy} value={active?.key ?? ''} onChange={(e) => {
            reset();
            select(e.target.value);
            edit(rest ? '' : '{}');
          }}>
            {!active && <option value="">请重新选择</option>}
            {tools.map((t) => (
              <option key={t.key} value={t.key}>{t.name} · 版本 {t.rev}{t.verified ? '' : ' · 待核验'}</option>
            ))}
          </select>
        </label>
      )}
      {active && (
        <>
          <details className="ss-company-schema">
            <summary>查看输入与输出结构</summary>
            <pre>{JSON.stringify(active.input_schema, null, 2)}</pre>
            <pre>{active.output_schema ? JSON.stringify(active.output_schema, null, 2) : '服务商未提供输出结构'}</pre>
          </details>
          {!active.verified && <p className="iam-warning">此工具尚未通过核验，暂不可调用。</p>}
          {active.verified && !active.allowed && <p className="iam-warning">业务查询需要产品和工具授权，并启用已测实例。</p>}
          {!rest && simpleName && (
            <label className="iam-field">
              企业名称或统一社会信用代码
              <input
                autoComplete="off"
                disabled={busy || !active.verified}
                value={typeof input?.[simpleName] === 'string' ? String(input[simpleName]) : ''}
                maxLength={160}
                placeholder="输入名称后先核对匹配主体"
                onChange={(event) => {
                  reset();
                  edit(JSON.stringify({ ...input, [simpleName]: event.target.value }));
                }}
              />
            </label>
          )}
          <label className="iam-field">
            {rest ? '公开企业名称' : '查询参数（JSON 对象）'}
            <textarea
              autoComplete="off"
              spellCheck={false}
              disabled={busy || !active.verified}
              value={value}
              maxLength={16384}
              rows={rest ? 1 : 5}
              onChange={(e) => { reset(); edit(e.target.value); }}
            />
          </label>
          {!input && !rest && <p className="iam-warning">请输入有效的 JSON 对象。</p>}
          <label className="iam-checkline iam-warning">
            <input type="checkbox" checked={accepted} disabled={busy || !active.verified || !input}
              onChange={(e) => approve(e.target.checked)} />
            同意将上述查询参数发往此服务商，确认本次调用可能产生费用。
          </label>
          <footer className="iam-footer">
            {canProbe && (
              <button className="iam-outline" disabled={invalid} onClick={() => void request('probe')}>
                测试连接
              </button>
            )}
            <button className="iam-primary" disabled={invalid || !active.allowed} onClick={() => void request('lookup')}>
              查询企业
            </button>
          </footer>
        </>
      )}
      <Problem error={error} />
      {result && (
        <section aria-live="polite" className="ss-company-result">
          <strong>{tested ? '测试通过，未返回企业数据' : result.status === 'empty' ? '未找到匹配记录' : '查询成功 · ' + result.items.length + ' 条'}</strong>
          <p>{formatTime(result.observed_at)} · 追踪号 {result.trace_id}</p>
          {!tested && result.items.length > 0 && (
            <CompanyResults key={result.trace_id} result={result} instance={instance.alias} tool={tool ?? ''} />
          )}
        </section>
      )}
    </Modal>
  );
}
