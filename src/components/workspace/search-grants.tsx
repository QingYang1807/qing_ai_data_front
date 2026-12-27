import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Ban, Check, ChevronRight, Plus, UserRound, UsersRound } from 'lucide-react';
import { dashboardLink } from './navigation';
import { fetchDirectory, fetchSubject, hasPreview, iamPath, resolveGrants } from './iam-api';
import { Modal, Problem } from './iam-dialogs';
import {
  amend,
  describeChange,
  directRule,
  formatTime,
  makeRule,
  modeNames,
  stateNames,
  type Change,
  type Mode,
  type Scope,
  type Subject,
} from './iam-model';
import { names, type Permission, type ServiceRow } from './search-model';

const noCache = { gcTime: 0, retry: false, refetchOnWindowFocus: false, staleTime: Infinity };
let sequence = 0;

export function useServiceGrants(workspace: string, user: string, rows: ServiceRow[], permission: Permission) {
  const path = iamPath(workspace);
  const enabled =
    !!rows.length &&
    permission(
      'iam.registry.read',
      'iam.membership.read',
      'iam.grants.read',
      'iam.grants.explain',
      'iam.principals.read',
    );
  const [changes, edit] = useState<Change[]>([]);
  const [selected, include] = useState<string[]>([]);
  const [scope, setScope] = useState<Scope>({ resource: {} });
  const [tick, refresh] = useState(0);
  const root = [path, user, 'service-grants', rows.map((r) => r.instance?.id), tick];
  const directory = useQuery({
    ...noCache,
    queryKey: [...root, 'directory'],
    enabled,
    queryFn: ({ signal }) => fetchDirectory(path, signal),
  });
  const base = directory.data?.me.clock;
  const catalog = directory.data?.catalog.items ?? [];
  const people = directory.data?.people.items ?? [];
  const users = people.filter((p) => p.kind === 'user');
  const roles = people.filter((p) => p.kind === 'role');
  const initial = [...roles.slice(0, 2), ...users.slice(0, 1)];
  const visible = [...initial, ...people.filter((p) => selected.includes(p.id) && !initial.includes(p))];
  const subjects = useQuery({
    ...noCache,
    queryKey: [...root, base, 'rules', visible.map((p) => [p.kind, p.id])],
    enabled: enabled && !!base && !!visible.length,
    queryFn: async ({ signal }) => Promise.all(visible.map((p) => fetchSubject(path, base!, p.kind, p.id, signal))),
  });
  const rules = subjects.data?.flatMap((row) => row.rules) ?? [];
  const resources = (row: ServiceRow) => ({ ...scope.resource, instance: row.instance?.id ?? '' });
  const capFor = (row: ServiceRow) => catalog.find((c) => c.key === row.product.permission);
  const targets = visible
    .filter((p) => p.kind === 'user')
    .flatMap((p) =>
      rows
        .filter((r) => r.instance && capFor(r))
        .map((r) => ({
          user_id: p.id,
          key: r.product.permission,
          resource: resources(r),
        })),
    );
  const result = useQuery({
    ...noCache,
    queryKey: [...root, base, 'effective', targets, changes],
    enabled: enabled && !!base && targets.length > 0,
    queryFn: ({ signal }) => resolveGrants(path, { base: base!, targets, changes, request_seq: ++sequence }, signal),
  });
  const preview = !result.error && !result.isFetching && hasPreview(result.data) ? result.data : undefined;
  function mode(person: Subject, row: ServiceRow) {
    return directRule(person, row.product.permission, resources(row), rules, changes)?.op ?? 'inherit';
  }
  function canEdit(person: Subject, row: ServiceRow, action: Mode) {
    return (
      !!row.instance &&
      !!subjects.data &&
      !!targets.length &&
      capFor(row)?.state === 'verified' &&
      permission(
        'iam.grants.preview',
        'iam.' + person.kind + '.assign_policy',
        'iam.grants.' + (action === 'deny' ? 'deny' : action === 'inherit' ? 'revoke' : 'write'),
      )
    );
  }
  function update(person: Subject, row: ServiceRow, mode: Mode) {
    const cap = capFor(row);
    if (!cap || !canEdit(person, row, mode)) return;
    edit(amend(changes, [makeRule(person, cap, { ...scope, resource: resources(row) }, mode)], rules, []));
  }
  function decision(person: Subject, row: ServiceRow) {
    return result.data?.rows.find(
      (d) =>
        d.target.user_id === person.id &&
        d.target.key === row.product.permission &&
        d.target.resource.instance === row.instance?.id,
    );
  }
  function retry() {
    refresh((n) => n + 1);
  }
  return {
    enabled,
    base,
    workspace,
    path,
    catalog,
    people,
    users,
    roles,
    visible,
    rows,
    permission,
    changes,
    preview,
    mode,
    canEdit,
    update,
    decision,
    capFor,
    scope,
    setScope,
    add: (id: string) => include((prev) => [...new Set([...prev, id])]),
    retry,
    error: directory.error || subjects.error || result.error,
    pending: directory.isFetching || subjects.isFetching || result.isFetching,
  };
}

export type ServiceGrants = ReturnType<typeof useServiceGrants>;
export function GrantSummary({ grants }: { grants: ServiceGrants }) {
  const { preview, changes, people, catalog, error, pending } = grants;
  return (
    <>
      <Problem error={error} retry={grants.retry} />
      {pending && <p role="status">正在读取生效结果…</p>}
      {preview && (
        <p>
          涉及 {preview.members_affected} 人 · 新增允许 {preview.access_gained} 人 · 失去允许 {preview.access_lost} 人
        </p>
      )}
      {!!changes.length && (
        <ol>
          {changes.map((c, index) => (
            <li key={index}>{describeChange(c, people, catalog)}</li>
          ))}
        </ol>
      )}
      {preview?.rows.map(({ target, current, draft }) => (
        <p key={JSON.stringify(target)}>
          {people.find((p) => p.id === target.user_id)?.display} · {catalog.find((c) => c.key === target.key)?.display}
          　当前{current.allowed ? '允许' : '拒绝'} → 保存后{draft?.allowed ? '允许' : '拒绝'} · {draft?.reason}
        </p>
      ))}
      {preview?.blockers.map((x) => (
        <p className="iam-warning" key={x}>
          {x}
        </p>
      ))}
    </>
  );
}

export function GrantMatrix({ grants }: { grants: ServiceGrants }) {
  const {
    workspace,
    enabled,
    rows,
    users,
    roles,
    visible,
    permission,
    pending,
    preview,
    changes,
    canEdit,
    mode,
    update,
    decision,
  } = grants;
  const [modal, open] = useState<'add' | 'subject'>();
  const [id, select] = useState('');
  const [query, search] = useState('');
  const [kind, choose] = useState<'user' | 'role'>('role');
  const [object, setObject] = useState(grants.scope.resource.object ?? '');
  const [end, setEnd] = useState('');
  const person = visible.find((p) => p.id === id);
  const filtered = (kind === 'role' ? roles : users).filter((p) =>
    (p.display + ' ' + p.id).toLowerCase().includes(query.trim().toLowerCase()),
  );
  const close = () => open(undefined);
  const selectPerson = (p: Subject) => {
    select(p.id);
    grants.add(p.id);
    open('subject');
  };
  const focus = (person: Subject) =>
    dashboardLink({ workspace, view: 'governance' }) +
    '&' +
    new URLSearchParams({
      ...(person.kind === 'user' ? { iamUser: person.id } : {}),
      iamModule: 'search',
      iamInstance: rows[0]?.instance?.id ?? '',
      iamKey: rows[0]?.product.permission ?? '',
    });
  return (
    <section className="ss-grants" data-qy-anchor="A-auth">
      <div className="ss-pair">
        <h3>
          <UsersRound size={23} />
          角色与用户授权
        </h3>
        {enabled && (
          <button
            data-qy-anchor="A-grant"
            data-qy-action="A-grant.roles A-grant.users"
            className="ss-link"
            onClick={() => open('add')}
          >
            <Plus size={20} />
            添加授权
          </button>
        )}
      </div>
      {!enabled ? (
        <p>{rows.length ? '当前账号没有查看授权矩阵的权限。' : '请先保存实例，再单独配置此实例的授权。'}</p>
      ) : (
        <>
          <Problem error={grants.error} retry={grants.retry} />
          {!visible.length && <p>{pending ? '正在读取授权…' : '没有可管理的成员。'}</p>}
          {!!visible.length && (
            <div className="ss-grants-list">
              <div>
                {visible.map((p) => (
                  <button
                    key={p.id}
                    data-qy-action={p.kind === 'role' ? 'A-auth.roles' : 'A-auth.users'}
                    className="ss-person"
                    onClick={() => selectPerson(p)}
                  >
                    {p.kind === 'role' ? (
                      <UsersRound color="#9074ff" fill="#9074ff" size={24} />
                    ) : (
                      <span>
                        <UserRound size={18} fill="white" color="white" />
                      </span>
                    )}
                    <strong>
                      {p.kind === 'role' ? '角色' : '用户'} · {p.display}
                    </strong>
                  </button>
                ))}
              </div>
              <div data-qy-anchor="A-boxes" className="ss-actions">
                {visible.map((p) => (
                  <div key={p.id}>
                    {rows.map((row) => {
                      const state = mode(p, row);
                      const next = state === 'inherit' ? 'allow' : 'inherit';
                      const label = names[row.product.family];
                      const effective = decision(p, row);
                      const hint = effective
                        ? ' · 当前' + (effective.current.allowed ? '允许' : '拒绝') + '，' + effective.current.reason
                        : '';
                      return (
                        <button
                          key={row.instance?.id}
                          role="checkbox"
                          aria-label={p.display + ' · ' + row.product.name + ' · ' + modeNames[state]}
                          aria-checked={state === 'deny' ? 'mixed' : state === 'allow'}
                          disabled={!canEdit(p, row, next)}
                          data-qy-action={
                            'A-boxes.' +
                            p.kind +
                            '_' +
                            (next === 'inherit' ? 'reset' : row.product.family === 'fetch' ? 'fetch' : 'search')
                          }
                          title={row.instance?.alias + ' · ' + modeNames[state] + hint}
                          onClick={() => update(p, row, next)}
                        >
                          <span className={'ss-tick ' + state}>
                            {state === 'allow' ? <Check size={16} /> : state === 'deny' ? <Ban size={16} /> : null}
                          </span>
                          {label}
                        </button>
                      );
                    })}
                  </div>
                ))}
              </div>
            </div>
          )}
          {changes.length > 0 && (
            <button className="ss-link" data-qy-action="A-grant.preview" onClick={() => open('add')}>
              {pending
                ? '计算中…'
                : preview
                  ? '预览授权修改 · 影响 ' + preview.members_affected + ' 人'
                  : '查看授权修改'}
            </button>
          )}
        </>
      )}
      {modal === 'add' && (
        <Modal close={close} title="添加授权">
          <p>
            每项授权只适用于对应产品的当前实例。点击成员查看生效原因或设置显式拒绝。修改角色会影响该范围内的所有成员。
          </p>
          {changes.length > 0 && <GrantSummary grants={grants} />}
          <div className="iam-pair">
            <button
              className={kind === 'role' ? 'iam-primary' : 'iam-outline'}
              data-qy-action="A-grant.roles"
              onClick={() => choose('role')}
            >
              角色
            </button>
            <button
              className={kind === 'user' ? 'iam-primary' : 'iam-outline'}
              data-qy-action="A-grant.users"
              onClick={() => choose('user')}
            >
              用户
            </button>
          </div>
          <input
            className="iam-text"
            type="search"
            aria-label="搜索主体"
            value={query}
            placeholder="名称或编号"
            onChange={(e) => search(e.target.value)}
          />
          {filtered.map((p) => (
            <button className="iam-history-row" key={p.id} onClick={() => selectPerson(p)}>
              <span>
                {p.display}
                <small>{p.id}</small>
              </span>
              <ChevronRight size={18} />
            </button>
          ))}
          {!filtered.length && <p>{pending ? '正在读取授权…' : '没有匹配的成员或角色。'}</p>}
        </Modal>
      )}
      {modal === 'subject' && person && (
        <Modal title={person.display + ' · 实例授权'} close={close}>
          {grants.base && <p>当前策略版本 {grants.base.policy} · {person.id}</p>}
          <p>勾选表示直接允许，取消后恢复继承。拒绝会覆盖该范围的全部允许。授权范围包含实例以及填写的对象。</p>
          <div className="iam-formgrid">
            <label className="iam-field">
              对象编号
              <input value={object} placeholder="不限" onChange={(e) => setObject(e.target.value)} />
            </label>
            <label className="iam-field">
              到期时间
              <input type="datetime-local" value={end} onChange={(e) => setEnd(e.target.value)} />
            </label>
          </div>
          <button
            className="iam-outline"
            data-qy-action="A-grant.scope"
            disabled={object.includes('*') || !permission('iam.grants.write')}
            onClick={() =>
              grants.setScope({
                resource: object.trim() ? { object: object.trim() } : {},
                ...(end ? { until: new Date(end).toISOString() } : {}),
              })
            }
          >
            应用到接下来的修改
          </button>
          {rows.map((row) => {
            const cap = grants.capFor(row);
            const result = decision(person, row);
            return (
              <div className="iam-details" key={row.instance?.id}>
                <strong>
                  {row.instance?.alias} · {cap ? stateNames[cap.state] : '未登记'}
                </strong>
                <p>
                  当前范围　{grants.scope.resource.object ?? '整个实例'} ·{' '}
                  {grants.scope.until ? new Date(grants.scope.until).toLocaleString('zh-CN') : '长期有效'}
                </p>
                {result && (
                  <p data-qy-action="A-auth.explain">
                    当前{result.current.allowed ? '允许' : '拒绝'} · {result.current.reason}
                    {result.draft &&
                      '。保存后' + (result.draft.allowed ? '允许' : '拒绝') + ' · ' + result.draft.reason}
                  </p>
                )}
                {result?.current.sources.map((source, index) => (
                  <small key={index}>
                    {source.kind === 'role' ? '继承角色' : source.kind === 'user' ? '个人授权' : '生效依据'} · {source.reason}
                    {source.valid_until && ' · 至 ' + formatTime(source.valid_until)}
                  </small>
                ))}
                <div className="iam-pair">
                  {(['allow', 'deny', 'inherit'] as const).map((m) => (
                    <button
                      key={m}
                      disabled={!canEdit(person, row, m)}
                      className={mode(person, row) === m ? 'iam-primary' : 'iam-outline'}
                      data-qy-action={
                        'A-boxes.' +
                        person.kind +
                        '_' +
                        (m === 'inherit'
                          ? 'reset'
                          : m === 'deny'
                            ? 'deny'
                            : row.product.family === 'fetch'
                              ? 'fetch'
                              : 'search')
                      }
                      onClick={() => update(person, row, m)}
                    >
                      {modeNames[m]}
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
          <GrantSummary grants={grants} />
          {permission('page.governance.view') && (
            <a className="iam-link" href={focus(person)}>
              打开权限中心查看完整规则
            </a>
          )}
          <button className="iam-outline" onClick={close}>
            返回配置
          </button>
        </Modal>
      )}
    </section>
  );
}
