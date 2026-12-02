'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api, apiRoot, formatDate, post, type Page } from './api';
import { FieldSelect } from './select';
import { Busy, Empty, ErrorNotice, Pager } from './shared';

type CredentialStatus = 'active' | 'revoked' | 'expired' | 'stale';
type Credential = {
  id: string;
  version_id: string;
  fields: string[];
  row_limit: number;
  expires_at: string;
  status: CredentialStatus;
};
type Schema = { version_id: string; fields: string[] };
const statuses = { active: '有效', revoked: '已撤销', expired: '已到期', stale: '版本已变化' };

export function RowCredentials({ base, subscriptionId }: { base: string; subscriptionId: string }) {
  return <CredentialList key={base + subscriptionId} path={base + '/subscriptions/' + subscriptionId} />;
}

function CredentialList({ path }: { path: string }) {
  const client = useQueryClient();
  const [open, setOpen] = useState(false);
  const [offset, setOffset] = useState(0);
  const [confirm, setConfirm] = useState('');
  const [issued, setIssued] = useState<{ id: string; token: string }>();
  const list = useQuery({
    queryKey: ['row-credentials', path, offset],
    queryFn: () => api<Page<Credential>>(path + '/row-credentials?offset=' + offset),
    refetchInterval: 30000,
  });
  const refresh = () => {
    void client.invalidateQueries({ queryKey: ['row-credentials', path] });
  };
  const revoke = useMutation({
    mutationFn: (id: string) =>
      api<{ id: string }>(path + '/row-credentials/' + encodeURIComponent(id) + '/revoke', post()),
    onSuccess: (item) => {
      if (issued?.id === item.id) setIssued(undefined);
      setConfirm('');
      refresh();
    },
  });
  return (
    <div className="ops-stack">
      <div className="ops-panel-head">
        <h3 className="ops-subtitle">行查询凭证</h3>
        <button type="button" className="ops-button" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? '关闭签发表单' : '签发读取凭证'}
        </button>
      </div>
      {open && (
        <IssueCredential
          path={path}
          done={(value) => {
            setIssued(value);
            setOpen(false);
            setOffset(0);
            refresh();
          }}
        />
      )}
      {issued && !list.error && (
        <OneTimeCredential
          key={issued.id}
          secret={issued.token}
          path={path}
          close={() => setIssued(undefined)}
        />
      )}
      {list.isLoading && <Busy label="正在读取凭证" />}
      <ErrorNotice error={list.error} retry={() => void list.refetch()} />
      {list.data &&
        !list.error &&
        (list.data.items.length ? (
          <>
            <div className="ops-table-wrap">
              <table className="ops-table">
                <thead>
                  <tr>
                    <th>读取范围</th>
                    <th>到期时间</th>
                    <th>状态</th>
                    <th>操作</th>
                  </tr>
                </thead>
                <tbody>
                  {list.data.items.map((item) => (
                    <tr key={item.id}>
                      <td>
                        {item.fields.join('、')}
                        <small className="ops-row-note">
                          版本 {item.version_id.slice(0, 8)} · 前 {item.row_limit} 行
                        </small>
                      </td>
                      <td>{formatDate(item.expires_at)}</td>
                      <td>{statuses[item.status]}</td>
                      <td>
                        {item.status === 'active' &&
                          (confirm === item.id ? (
                            <div className="ops-actions">
                              <button
                                className="ops-link"
                                type="button"
                                disabled={revoke.isPending}
                                onClick={() => revoke.mutate(item.id)}
                              >
                                确认撤销凭证
                              </button>
                              <button className="ops-link" type="button" onClick={() => setConfirm('')}>
                                取消
                              </button>
                            </div>
                          ) : (
                            <button className="ops-link" type="button" onClick={() => setConfirm(item.id)}>
                              撤销凭证
                            </button>
                          ))}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pager offset={offset} next={list.data.next_offset} setOffset={setOffset} />
          </>
        ) : (
          <Empty title="还没有行查询凭证">为应用选择可读取的字段、行数和有效期。</Empty>
        ))}
      <ErrorNotice error={revoke.error} />
    </div>
  );
}

function IssueCredential({
  path,
  done,
}: {
  path: string;
  done: (value: { id: string; token: string }) => void;
}) {
  const schema = useQuery({
    queryKey: ['row-schema', path],
    queryFn: () => api<Schema>(path + '/row-schema'),
  });
  return (
    <>
      {schema.isLoading && <Busy label="正在读取版本字段" />}
      <ErrorNotice error={schema.error} retry={() => void schema.refetch()} />
      {schema.data && !schema.error && (
        <IssueForm
          key={schema.data.version_id}
          path={path}
          schema={schema.data}
          done={done}
          reload={() => void schema.refetch()}
        />
      )}
    </>
  );
}

function IssueForm({
  path,
  schema,
  done,
  reload,
}: {
  path: string;
  schema: Schema;
  done: (value: { id: string; token: string }) => void;
  reload: () => void;
}) {
  const [fields, setFields] = useState<string[]>([]);
  const [limit, setLimit] = useState('100');
  const [ttl, setTtl] = useState('900');
  const [search, setSearch] = useState('');
  const filtered = schema.fields.filter((name) =>
    name.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase())
  );
  const eligible =
    fields.length > 0 && Number.isInteger(Number(limit)) && Number(limit) >= 1 && Number(limit) <= 1000;
  const issue = useMutation({
    gcTime: 0,
    mutationFn: async () => {
      const value = await api<{ id: string; token: string }>(
        path + '/row-credentials',
        post({
          fields,
          row_limit: Number(limit),
          ttl_seconds: Number(ttl),
          expected_version_id: schema.version_id,
        })
      );
      // Return no secret to the shared mutation cache.
      done({ id: value.id, token: value.token });
    },
  });
  return (
    <form
      className="ops-form"
      onSubmit={(event) => {
        event.preventDefault();
        if (eligible) issue.mutate();
      }}
    >
      <fieldset>
        <legend>可读字段 · 已选 {fields.length}/16</legend>
        {schema.fields.length > 16 && (
          <label>
            搜索字段
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="输入字段名称"
            />
          </label>
        )}
        <div className="ops-actions">
          {filtered.slice(0, 40).map((name) => (
            <label key={name} className="ops-checkbox">
              <input
                type="checkbox"
                checked={fields.includes(name)}
                disabled={!fields.includes(name) && fields.length === 16}
                onChange={(event) =>
                  setFields(
                    event.target.checked ? [...fields, name] : fields.filter((field) => field !== name)
                  )
                }
              />
              {name}
            </label>
          ))}
        </div>
        {filtered.length > 40 && <p className="ops-muted">显示前 40 个匹配字段，可继续搜索。</p>}
        {!filtered.length && <p className="ops-muted">没有匹配的字段。</p>}
      </fieldset>
      <div className="ops-form-grid">
        <label>
          可读取的前几行
          <input
            type="number"
            min="1"
            max="1000"
            step="1"
            required
            value={limit}
            onChange={(event) => setLimit(event.target.value)}
          />
        </label>
        <FieldSelect
          label="凭证有效期"
          value={ttl}
          onChange={setTtl}
          options={[
            { id: '60', label: '1 分钟' },
            { id: '300', label: '5 分钟' },
            { id: '900', label: '15 分钟' },
            { id: '3600', label: '1 小时' },
          ]}
        />
      </div>
      <div className="ops-actions">
        <button type="submit" className="ops-button ops-primary" disabled={!eligible || issue.isPending}>
          确认签发
        </button>
        <span className="ops-muted">绑定版本 {schema.version_id.slice(0, 8)}</span>
      </div>
      <ErrorNotice error={issue.error} retry={reload} />
    </form>
  );
}

function OneTimeCredential({ secret, path, close }: { secret: string; path: string; close: () => void }) {
  const [state, setState] = useState('');
  const [testing, setTesting] = useState(false);
  const endpoint = apiRoot + path + '/rows';
  async function copy() {
    try {
      await navigator.clipboard.writeText(secret);
      setState('凭证已复制。');
    } catch {
      setState('浏览器未开放剪贴板，可选中凭证后手动复制。');
    }
  }
  async function verify() {
    setTesting(true);
    try {
      const response = await fetch(endpoint + '?limit=1', {
        headers: { Authorization: 'Bearer ' + secret },
        credentials: 'omit',
        cache: 'no-store',
      });
      if (!response.ok) {
        setState('试读失败，请检查凭证和订阅状态。');
        return;
      }
      const result = (await response.json()) as { rows: unknown[][]; version_id: string };
      setState('试读成功，返回 ' + result.rows.length + ' 行，版本 ' + result.version_id.slice(0, 8) + '。');
    } catch {
      setState('读取服务暂时不可用。');
    } finally {
      setTesting(false);
    }
  }
  return (
    <div className="ops-form">
      <label>
        一次性读取凭证
        <input
          type="password"
          autoComplete="off"
          readOnly
          value={secret}
          onFocus={(event) => event.target.select()}
        />
      </label>
      <p className="ops-muted">凭证仅本次可复制。调用时通过 Authorization 请求头传递 Bearer 凭证。</p>
      <label>
        行查询路径
        <input readOnly value={endpoint} onFocus={(event) => event.target.select()} />
      </label>
      <div className="ops-actions">
        <button type="button" className="ops-button" onClick={() => void copy()}>
          复制读取凭证
        </button>
        <button type="button" className="ops-link" disabled={testing} onClick={() => void verify()}>
          试读一行
        </button>
        <button type="button" className="ops-link" onClick={close}>
          关闭凭证
        </button>
      </div>
      {state && (
        <p className="ops-muted" role="status">
          {state}
        </p>
      )}
    </div>
  );
}
