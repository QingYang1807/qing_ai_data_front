import { useId, useRef, useState, useEffect, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, ArrowRight, Check, ChevronRight, Download, Plus, X } from 'lucide-react';
import { api, apiRoot, ApiError } from './api';
import { commitPreview, fetchSubject, iamWrite, resolveGrants, type Evidence, type Page } from './iam-api';
import {
  describeChange,
  describeAudit,
  isRestorable,
  formatTime,
  sameCell,
  modeNames,
  scopeNames,
  stateNames,
  type AuditDetail,
  type AuditItem,
  type Capability,
  type Change,
  type IamClock,
  type Membership,
  type Mode,
  type Preview,
  type RuleChange,
  type Scope,
  type Subject,
} from './iam-model';

export function Modal({
  title,
  children,
  close,
  busy = false,
  wide = false,
}: {
  title: string;
  children: ReactNode;
  close: () => void;
  busy?: boolean;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className={'iam-dialog' + (wide ? ' iam-wide' : '')}
      aria-labelledby={id}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
    >
      <div className="iam-dialog-head">
        <h2 id={id}>{title}</h2>
        <button type="button" disabled={busy} aria-label="关闭" onClick={close}>
          <X size={21} />
        </button>
      </div>
      <div className="iam-body">{children}</div>
    </dialog>
  );
}

export function Problem({ error, retry }: { error: unknown; retry?: () => void }) {
  if (!error) return null;
  return (
    <div className="iam-alert" role="alert">
      <AlertTriangle size={19} />
      <span>{error instanceof Error ? error.message : '请求失败，请重试。'}</span>
      {retry && <button onClick={retry}>重试</button>}
    </div>
  );
}

type Completion = { close: () => void; reload: (message: string) => void; conflict: () => void };
type Data = {
  path: string;
  base: IamClock;
  permission: (...keys: string[]) => boolean;
  people: Subject[];
  catalog: Capability[];
};

function useAction(conflict: () => void) {
  const [busy, setBusy] = useState(false);
  const [error, fail] = useState<Error>();
  const sent = useRef(false);
  const request = useRef<{ digest: string; key: string }>(undefined);
  async function execute<T>(body: unknown, send: (key: string) => Promise<T>, done: (value: T) => void) {
    if (sent.current) return;
    const digest = JSON.stringify(body);
    if (request.current?.digest !== digest) request.current = { key: crypto.randomUUID(), digest };
    sent.current = true;
    setBusy(true);
    fail(undefined);
    try {
      done(await send(request.current.key));
    } catch (e) {
      if (e instanceof ApiError && e.status === 409 && /版本|预览|并发/.test(e.message)) conflict();
      fail(e instanceof Error ? e : new Error('请求失败。'));
    } finally {
      sent.current = false;
      setBusy(false);
    }
  }
  return { execute, busy, error };
}
function Reason({ reason, setReason }: { reason: string; setReason: (s: string) => void }) {
  return (
    <label className="iam-field">
      变更理由
      <textarea
        maxLength={500}
        value={reason}
        onChange={(e) => setReason(e.currentTarget.value)}
        placeholder="请填写这次变更的业务原因"
        required
      />
    </label>
  );
}
function Actions({ children, close, busy }: { children: ReactNode; close: () => void; busy?: boolean }) {
  return (
    <footer className="iam-footer">
      <button type="button" className="iam-outline" disabled={busy} onClick={close}>
        取消
      </button>
      {children}
    </footer>
  );
}

export function CommitDialog({
  path,
  changes,
  rules,
  members,
  people,
  catalog,
  preview,
  close,
  reload,
  conflict,
}: Completion &
  Data & {
    changes: Change[];
    preview: Preview;
    rules: RuleChange[];
    members: Membership[];
  }) {
  const [reason, setReason] = useState('');
  const [accepted, acknowledge] = useState(false);
  const shared = changes.some((c) => 'key' in c && c.principal.kind === 'role');
  const { execute, busy, error } = useAction(conflict);
  const confirm = () => {
    if (!preview.can_commit || !reason.trim() || !accepted) return;
    if (Date.now() >= Date.parse(preview.expires)) {
      conflict();
      return;
    }
    void execute(
      [preview.preview_id, reason.trim()],
      (key) => commitPreview(path, preview, reason.trim(), key),
      (receipt) => reload('授权已保存，版本 ' + receipt.published.policy + '。审计编号 ' + receipt.audit_id + '。'),
    );
  };
  return (
    <Modal title="授权变更预览" close={close} busy={busy}>
      <div className="iam-pair">
        <strong>影响 {preview.members_affected} 人</strong>
        <span>新增允许 {preview.access_gained} 人</span>
        <span>失去允许 {preview.access_lost} 人</span>
      </div>
      {shared && <p className="iam-warning">修改角色会影响该范围内的所有成员，包含当前未选中的成员。</p>}
      <p>
        当前策略版本 {preview.base.policy}，预览有效至 {formatTime(preview.expires)}
        。未设置开始时间的规则将在提交后生效。
      </p>
      <ol>
        {changes.map((c, i) => {
          const previous =
            'key' in c
              ? rules.find((r) => sameCell(c, r))
              : members.find((m) => m.role_id === c.role_id && m.user_id === c.user_id);
          const before = previous
            ? 'op' in previous
              ? modeNames[previous.op] + ' · ' + formatTime(previous.until)
              : '已绑定'
            : 'key' in c
              ? '无直接授权'
              : '未绑定';
          return (
            <li key={i}>
              {describeChange(c, people, catalog)}
              <br />
              <small>变更前 · {before}</small>
            </li>
          );
        })}
      </ol>
      {preview.rows
        .filter((r) => r.draft && r.current.allowed !== r.draft.allowed)
        .map((r) => (
          <p key={r.target.key}>
            {catalog.find((c) => c.key === r.target.key)?.display}　{r.current.allowed ? '允许' : '拒绝'} →{' '}
            {r.draft!.allowed ? '允许' : '拒绝'}
          </p>
        ))}
      {preview.blockers.map((item, i) => (
        <p className="iam-warning" key={i}>
          {item}
        </p>
      ))}
      <Reason reason={reason} setReason={setReason} />
      <label className="iam-checkline">
        <input type="checkbox" checked={accepted} onChange={(e) => acknowledge(e.target.checked)} />
        我已核对全部 {changes.length} 项修改和 {preview.members_affected} 名受影响成员
        {shared ? '，确认修改共享角色' : ''}
      </label>
      <Problem error={error} />
      <Actions close={close} busy={busy}>
        <button
          className="iam-primary"
          data-qy-action="P-save.commit"
          onClick={confirm}
          disabled={busy || !preview.can_commit || !accepted || !reason.trim()}
        >
          {busy ? '正在提交…' : '确认保存授权'}
        </button>
      </Actions>
    </Modal>
  );
}
export function HistoryDialog({
  path,
  people,
  catalog,
  permission,
  close,
  restore,
}: Data & {
  close: () => void;
  restore: (changes: Change[]) => void;
}) {
  const [id, select] = useState('');
  const [cursor, move] = useState('');
  const [search, find] = useState('');
  const query = '?limit=50' + (cursor ? '&cursor=' + encodeURIComponent(cursor) : '');
  const list = useQuery({
    queryKey: [path, 'audit', query],
    gcTime: 0,
    queryFn: ({ signal }) => api<Page<AuditItem>>(path + '/audit' + query, { signal }),
  });
  const detail = useQuery({
    queryKey: [path, 'diff', id],
    enabled: !!id && permission('iam.grants.compare'),
    gcTime: 0,
    queryFn: ({ signal }) => api<AuditDetail>(path + '/audit/' + encodeURIComponent(id), { signal }),
  });
  const inverse = detail.data?.before ?? [];
  const shown = list.data?.items.filter((e) =>
    (e.summary + e.trace_id + e.actor_label).toLowerCase().includes(search.trim().toLowerCase()),
  );
  return (
    <Modal title="变更记录" wide close={close}>
      <div className="iam-pair">
        <input
          className="iam-text"
          aria-label="筛选本页审计"
          placeholder="按操作人、说明或追踪号筛选本页"
          value={search}
          onChange={(e) => find(e.target.value)}
        />
        {permission('iam.audit.export') && (
          <a className="iam-outline" data-qy-action="P-history.export" href={apiRoot + path + '/audit/export'} download>
            <Download size={18} />
            导出审计
          </a>
        )}
      </div>
      <Problem error={list.error} retry={() => void list.refetch()} />
      {list.isPending && <p>正在读取记录…</p>}
      {shown?.length === 0 && <p>没有匹配的记录。</p>}
      <div className="iam-history">
        {shown?.map((e) => (
          <section key={e.audit_id}>
            <button
              className="iam-history-row"
              data-qy-action="P-history.diff"
              aria-expanded={id === e.audit_id}
              disabled={!permission('iam.grants.compare')}
              onClick={() => select(e.audit_id === id ? '' : e.audit_id)}
            >
              <span>
                <strong>{e.summary}</strong>
                <small>
                  {e.actor_label} · {formatTime(e.created_at)} · 追踪号 {e.trace_id}
                </small>
              </span>
              <ChevronRight size={20} />
            </button>
            {id === e.audit_id && (
              <div className="iam-details">
                <Problem error={detail.error} retry={() => void detail.refetch()} />
                {detail.data && (
                  <>
                    <strong>变更前</strong>
                    {detail.data.before.map((c, i) => (
                      <p key={i}>{describeAudit(c, people, catalog)}</p>
                    ))}
                    <strong>变更后</strong>
                    {detail.data.changes.map((c, i) => (
                      <p key={i}>{describeAudit(c, people, catalog)}</p>
                    ))}
                    {inverse.length > 0 && inverse.every(isRestorable) && permission('iam.grants.preview') && (
                      <button
                        className="iam-outline"
                        data-qy-action="P-history.revert"
                        onClick={() => restore(inverse)}
                      >
                        从此版本创建恢复草稿
                      </button>
                    )}
                  </>
                )}
              </div>
            )}
          </section>
        ))}
      </div>
      <div className="iam-pair">
        {cursor && (
          <button
            onClick={() => {
              move('');
              select('');
            }}
          >
            返回首页
          </button>
        )}
        {list.data?.cursor && (
          <button
            onClick={() => {
              move(list.data.cursor!);
              select('');
            }}
          >
            下一页
          </button>
        )}
      </div>
    </Modal>
  );
}

export function ReviewDialog({
  path,
  cap,
  base,
  permission,
  catalog,
  close,
  reload,
  conflict,
}: Data & Completion & { cap: Capability }) {
  const [reason, setReason] = useState('');
  const [ids, include] = useState<string[]>([]);
  const { execute, busy, error } = useAction(conflict);
  const evidence = useQuery({
    queryKey: [path, 'evidence', cap.key, base],
    gcTime: 0,
    queryFn: ({ signal }) => api<Evidence>(path + '/catalog/' + encodeURIComponent(cap.key) + '/evidence', { signal }),
  });
  const review = (decision: 'verify' | 'quarantine') => {
    const body = { base, decision, key: cap.key, rev: cap.rev, evidence_ids: ids, reason: reason.trim() };
    if (decision === 'quarantine' && !window.confirm('隔离后将停止新调用及后续交付，确认隔离该能力？')) return;
    void execute(
      body,
      (key) => iamWrite(path + '/review', body, key),
      () => reload(decision === 'verify' ? '能力已核验。仍需单独授权。' : '能力已隔离。'),
    );
  };
  const disabled = busy || !reason.trim() || !ids.length || cap.state === 'retired';
  return (
    <Modal title="能力核验" close={close} busy={busy}>
      <h3>
        {cap.display} · {stateNames[cap.state]}
      </h3>
      <p>
        {cap.key} · 版本 {cap.rev} · {cap.risk} · {cap.owner}
      </p>
      {!!cap.dependencies.length && (
        <p>依赖 {cap.dependencies.map((k) => catalog.find((c) => c.key === k)?.display ?? k).join('、')}</p>
      )}
      {cap.bindings.map((b, i) => (
        <div className="iam-details" key={i}>
          <strong>
            {b.kind} · {b.entry_id}
          </strong>
          <p>守卫 {b.guard_id}</p>
          <p>
            约束维度 {b.scope_axes.map((k) => (k === 'workspace' ? '工作区' : scopeNames[k] ?? k)).join('、') || '工作区'}
          </p>
        </div>
      ))}
      <Problem error={evidence.error} retry={() => void evidence.refetch()} />
      {evidence.data && (
        <>
          {evidence.data.conflict === undefined ? (
            <p>目录未提供冲突检查结果</p>
          ) : evidence.data.conflict ? (
            <p className="iam-warning">能力声明有冲突，请先检查版本和入口绑定。</p>
          ) : (
            <p>能力声明未发现冲突</p>
          )}
          {cap.bindings.some((b) => b.kind === 'tool' || b.kind === 'mcp') && (
            <details className="iam-details">
              <summary>工具 Schema</summary>
              <strong>输入</strong>
              <pre>{evidence.data.input_schema ? JSON.stringify(evidence.data.input_schema, null, 2) : '未提供'}</pre>
              <strong>输出</strong>
              <pre>{evidence.data.output_schema ? JSON.stringify(evidence.data.output_schema, null, 2) : '未提供'}</pre>
            </details>
          )}
        </>
      )}
      <p>请勾选已经检查的守卫和测试证据。核验不会授予角色或用户权限。</p>
      {evidence.data?.items.map((item) => (
        <label className="iam-checkline" key={item.id}>
          <input
            type="checkbox"
            checked={ids.includes(item.id)}
            onChange={(e) => include(e.target.checked ? [...ids, item.id] : ids.filter((t) => t !== item.id))}
          />
          {item.display}
        </label>
      ))}
      {evidence.data && !evidence.data.ready && <p className="iam-warning">证据不完整，当前不能通过核验。</p>}
      <Reason reason={reason} setReason={setReason} />
      <Problem error={error} />
      <Actions close={close} busy={busy}>
        {permission('iam.registry.quarantine') && (
          <button
            className="iam-outline"
            disabled={disabled}
            data-qy-action="P-review.block"
            onClick={() => review('quarantine')}
          >
            隔离能力
          </button>
        )}
        {permission('iam.registry.review') && (
          <button
            className="iam-primary"
            disabled={
              disabled ||
              !evidence.data?.ready ||
              evidence.data.conflict ||
              ids.length !== evidence.data.items.length ||
              cap.state === 'verified'
            }
            data-qy-action="P-review.verify"
            onClick={() => review('verify')}
          >
            核验通过
          </button>
        )}
      </Actions>
    </Modal>
  );
}

export function ScopeDialog({ scope, apply, close }: { scope: Scope; apply: (s: Scope) => void; close: () => void }) {
  const [fields, edit] = useState(scope.resource);
  const local = (s?: string) =>
    s ? new Date(Date.parse(s) - new Date(s).getTimezoneOffset() * 60000).toISOString().slice(0, 16) : '';
  const [start, setStart] = useState(local(scope.from_time));
  const [end, setEnd] = useState(local(scope.until));
  const values = Object.entries(fields)
    .filter(([, v]) => v.trim())
    .map(([k, v]) => [k, v.trim()]);
  const [now] = useState(Date.now);
  const invalid =
    !!(end && start && end <= start) || !!(end && Date.parse(end) <= now) || values.some(([, v]) => v.includes('*'));
  return (
    <Modal title="授权范围与时限" close={close}>
      <p>
        只填写需要限制的资源标识。留空表示整个工作区。范围变化后，矩阵只编辑对应范围的规则。有效期用于接下来的新修改。
      </p>
      <div className="iam-formgrid">
        {Object.entries(scopeNames).map(([k, v]) => (
          <label className="iam-field" key={k}>
            {v}
            <input
              value={fields[k] ?? ''}
              placeholder="不限"
              onChange={(e) => edit({ ...fields, [k]: e.target.value })}
            />
          </label>
        ))}
      </div>
      <div className="iam-formgrid">
        <label className="iam-field">
          开始时间（本地）
          <input type="datetime-local" value={start} onChange={(e) => setStart(e.target.value)} />
        </label>
        <label className="iam-field">
          结束时间（本地）
          <input type="datetime-local" value={end} onChange={(e) => setEnd(e.target.value)} />
        </label>
      </div>
      {invalid && <p className="iam-warning">结束时间应晚于当前时间和开始时间。范围不能包含通配符。</p>}
      <Actions close={close}>
        <button className="iam-outline" onClick={() => apply({ resource: {} })}>
          重置为工作区
        </button>
        <button
          className="iam-primary"
          data-qy-action="P-scope.limit"
          disabled={invalid}
          onClick={() =>
            apply({
              resource: Object.fromEntries(values),
              ...(start ? { from_time: new Date(start).toISOString() } : {}),
              ...(end ? { until: new Date(end).toISOString() } : {}),
            })
          }
        >
          应用范围
        </button>
      </Actions>
    </Modal>
  );
}

export function RoleDialog({
  path,
  base,
  role,
  people,
  catalog,
  permission,
  close,
  conflict,
  reload,
  selectUser,
}: Data & Completion & { role?: Subject; selectUser: (id: string) => void }) {
  const [display, setDisplay] = useState(role?.display ?? '');
  const [copy, setCopy] = useState('');
  const [reason, setReason] = useState('');
  const { execute, busy, error } = useAction(conflict);
  const detail = useQuery({
    queryKey: [path, 'role', role?.id, base],
    enabled: !!role && permission('iam.role.read', 'iam.membership.read'),
    gcTime: 0,
    queryFn: ({ signal }) => fetchSubject(path, base, 'role', role!.id, signal),
  });
  function submit(archive = false) {
    if (archive && !window.confirm('确认归档此角色？归档后将无法继续分配。')) return;
    const body = {
      base,
      reason: reason.trim(),
      ...(archive ? { archive: true } : { display: display.trim() }),
      ...(copy ? { copy_from: copy } : {}),
    };
    void execute(
      body,
      (key) => iamWrite(path + '/roles' + (role ? '/' + encodeURIComponent(role.id) : ''), body, key),
      () => reload(archive ? '角色已归档。' : role ? '角色已更新。' : '角色已创建，可将其分配给用户。'),
    );
  }
  const editable = role ? role.source === 'custom' && permission('iam.role.edit') : permission('iam.role.create');
  const archivable = role?.source === 'custom' && permission('iam.role.archive');
  return (
    <Modal title={role ? '角色详情' : '创建角色'} close={close} busy={busy}>
      <Problem error={detail.error} retry={() => void detail.refetch()} />
      {role && (
        <>
          <h3>
            {role.display} · {role.source === 'custom' ? '自定义角色' : '工作区内置角色'}
          </h3>
          {detail.data && (
            <>
              <p>当前成员 {detail.data.membership.length} 人</p>
              <div className="iam-pair">
                {detail.data.membership.map((m) => {
                  const user = people.find((p) => p.kind === 'user' && p.id === m.user_id);
                  return (
                    user && (
                      <button key={user.id} className="iam-outline" onClick={() => selectUser(user.id)}>
                        {user.display}
                        <ArrowRight size={15} />
                      </button>
                    )
                  );
                })}
              </div>
              <details>
                <summary>直接授权 · {detail.data.rules.length} 条</summary>
                {detail.data.rules.map((rule, i) => (
                  <p key={i}>{describeChange(rule, people, catalog)}</p>
                ))}
              </details>
            </>
          )}
        </>
      )}
      {editable && (
        <label className="iam-field">
          角色名称
          <input value={display} onChange={(e) => setDisplay(e.target.value)} maxLength={80} />
        </label>
      )}
      {!role && (
        <label className="iam-field">
          从角色复制
          <select value={copy} onChange={(e) => setCopy(e.target.value)}>
            <option value="">空角色，不附带任何授权</option>
            {people
              .filter((p) => p.kind === 'role')
              .map((r) => (
                <option key={r.id} value={r.id}>
                  {r.display}
                </option>
              ))}
          </select>
        </label>
      )}
      {(editable || archivable) && <Reason reason={reason} setReason={setReason} />}
      <Problem error={error} />
      <Actions close={close} busy={busy}>
        {archivable && (
          <button
            className="iam-outline"
            data-qy-action="P-columns.archive"
            disabled={busy || !reason.trim() || !detail.data || !!detail.data.membership.length}
            title="归档前需移除在用成员"
            onClick={() => submit(true)}
          >
            归档角色
          </button>
        )}
        {editable && (
          <button
            data-qy-action={role ? 'P-columns.edit' : 'P-add.create'}
            className="iam-primary"
            disabled={busy || !reason.trim() || !display.trim() || display.trim() === role?.display}
            onClick={() => submit()}
          >
            {role ? '更新角色' : '创建角色'}
          </button>
        )}
      </Actions>
    </Modal>
  );
}

export function UserPicker({
  people,
  selected,
  close,
  choose,
}: {
  people: Subject[];
  selected: string;
  close: () => void;
  choose: (id: string) => void;
}) {
  const [q, search] = useState('');
  const results = people.filter(
    (p) => p.kind === 'user' && (p.display + ' ' + p.id).toLowerCase().includes(q.trim().toLowerCase()),
  );
  return (
    <Modal title="选择授权用户" close={close}>
      <input
        className="iam-text"
        type="search"
        data-qy-action="P-principal.find"
        aria-label="搜索授权用户"
        value={q}
        placeholder="搜索姓名或账号编号"
        onChange={(e) => search(e.target.value)}
      />
      {results.length === 0 && <p>未找到匹配的工作区成员。</p>}
      {results.map((p) => (
        <button className="iam-history-row" key={p.id} data-qy-action="P-principal.select" onClick={() => choose(p.id)}>
          <span>
            {p.display}
            <small>{p.id}</small>
          </span>
          {selected === p.id && <Check color="#1643f5" />}
        </button>
      ))}
    </Modal>
  );
}

export function RolePicker({
  available,
  canCreate,
  create,
  attach,
  close,
  inspect,
  canAssign,
}: {
  available: Subject[];
  canCreate: boolean;
  canAssign: boolean;
  create: () => void;
  attach: (ids: string[]) => void;
  close: () => void;
  inspect: (p: Subject) => void;
}) {
  const [picked, pick] = useState<string[]>([]);
  const [text, search] = useState('');
  const results = available.filter((r) => r.display.includes(text.trim()));
  return (
    <Modal title="添加角色" close={close}>
      <div className="iam-pair">
        <input
          className="iam-text"
          type="search"
          aria-label="搜索角色"
          placeholder="搜索角色"
          value={text}
          onChange={(e) => search(e.target.value)}
        />
        {canCreate && (
          <button className="iam-outline" data-qy-action="P-add.create" onClick={create}>
            <Plus size={18} />
            新建角色
          </button>
        )}
      </div>
      {!results.length && <p>没有更多可分配的自定义角色。</p>}
      {results.map((r) => (
        <div className="iam-history-row" key={r.id}>
          <label className="iam-checkline">
            <input
              type="checkbox"
              disabled={!canAssign}
              checked={picked.includes(r.id)}
              onChange={(e) => pick(e.target.checked ? [...picked, r.id] : picked.filter((id) => id !== r.id))}
            />
            {r.display}
          </label>
          <button className="iam-link" onClick={() => inspect(r)}>
            详情
          </button>
        </div>
      ))}
      <Actions close={close}>
        <button
          className="iam-primary"
          disabled={!picked.length || !canAssign}
          data-qy-action="P-add.attach"
          onClick={() => attach(picked)}
        >
          添加到草稿
        </button>
      </Actions>
    </Modal>
  );
}
export function BulkDialog({
  catalog,
  people,
  permission,
  apply,
  close,
  canEdit,
}: {
  catalog: Capability[];
  people: Subject[];
  permission: Data['permission'];
  apply: (p: Subject, items: Capability[], mode: Mode) => void;
  close: () => void;
  canEdit: (p: Subject, m: Mode) => boolean;
}) {
  const [subject, select] = useState(0);
  const [picked, pick] = useState<string[]>([]);
  const [mode, setMode] = useState<Mode>('allow');
  const [q, search] = useState('');
  const results = catalog.filter(
    (c) => c.state === 'verified' && (c.display + c.key).toLowerCase().includes(q.trim().toLowerCase()),
  );
  const visible = results.map((c) => c.key);
  const count = visible.filter((k) => picked.includes(k)).length;
  const all = !!visible.length && count === visible.length;
  const selected = catalog.filter((c) => picked.includes(c.key));
  return (
    <Modal title="批量设置授权" close={close}>
      <div className="iam-formgrid">
        <label className="iam-field">
          授权对象
          <select value={subject} onChange={(e) => select(Number(e.target.value))}>
            {people.map((p, i) => (
              <option key={p.id} value={i}>
                {p.kind === 'role' ? '角色' : '用户'} · {p.display}
              </option>
            ))}
          </select>
        </label>
        <label className="iam-field">
          批量动作
          <select value={mode} onChange={(e) => setMode(e.target.value as Mode)}>
            {(['allow', 'deny', 'inherit'] as const).map((m) => (
              <option key={m} value={m} disabled={!canEdit(people[subject], m)}>
                {modeNames[m]}
              </option>
            ))}
          </select>
        </label>
      </div>
      <input
        type="search"
        className="iam-text"
        aria-label="筛选待选能力"
        value={q}
        placeholder="搜索能力或编码"
        onChange={(e) => search(e.target.value)}
      />
      <label className="iam-checkline">
        <input
          type="checkbox"
          ref={(node) => {
            if (node) node.indeterminate = !!count && !all;
          }}
          checked={all}
          onChange={() =>
            pick(all ? picked.filter((k) => !visible.includes(k)) : [...new Set([...picked, ...visible])])
          }
        />
        全选当前结果 · {visible.length} 项
      </label>
      <div className="iam-selection">
        {results.map((c) => (
          <label className="iam-checkline" key={c.key}>
            <input
              type="checkbox"
              checked={picked.includes(c.key)}
              onChange={(e) => pick(e.target.checked ? [...picked, c.key] : picked.filter((k) => k !== c.key))}
            />
            {c.display} · {c.key}
          </label>
        ))}
      </div>
      <details>
        <summary>已选 {selected.length} 项</summary>
        {selected.map((c) => (
          <p key={c.key}>
            {c.display} · {c.key}
          </p>
        ))}
      </details>
      {people[subject].kind === 'role' && <p className="iam-warning">修改角色会影响该范围内的所有成员。</p>}
      {selected.length > 200 && <p className="iam-warning">单次提交最多 200 项，请缩小范围。</p>}
      <Actions close={close}>
        <button
          className="iam-primary"
          disabled={
            !selected.length ||
            selected.length > 200 ||
            !permission('iam.grants.batch') ||
            !canEdit(people[subject], mode)
          }
          data-qy-action="P-matrix.bulk"
          onClick={() => apply(people[subject], selected, mode)}
        >
          预览 {selected.length} 项修改
        </button>
      </Actions>
    </Modal>
  );
}

export function AccessByUser({
  path,
  cap,
  users,
  scope,
  base,
  choose,
  close,
}: {
  path: string;
  cap: Capability;
  users: Subject[];
  scope: Scope;
  base: IamClock;
  choose: (id: string) => void;
  close: () => void;
}) {
  const [page, move] = useState(0);
  const [text, search] = useState('');
  const members = users.filter((p) => (p.display + ' ' + p.id).toLowerCase().includes(text.trim().toLowerCase()));
  const rows = members.slice(page * 25, page * 25 + 25);
  const targets = rows.map((p) => ({ user_id: p.id, key: cap.key, resource: scope.resource }));
  const evaluations = useQuery({
    queryKey: [path, base, 'effective-users', targets],
    enabled: !!rows.length,
    gcTime: 0,
    queryFn: ({ signal }) => resolveGrants(path, { base, targets, request_seq: page + 1, changes: [] }, signal),
  });
  return (
    <Modal title={cap.display + ' · 当前生效权限'} close={close} wide>
      <p>按已发布的策略版本 {base.policy} 计算，不含未保存的草稿。点击用户查看完整授权。</p>
      <input
        type="search"
        className="iam-text"
        placeholder="搜索成员或编号"
        aria-label="搜索成员或编号"
        value={text}
        onChange={(e) => {
          search(e.target.value);
          move(0);
        }}
      />
      <Problem error={evaluations.error} retry={() => void evaluations.refetch()} />
      {evaluations.isLoading && <p>正在校验授权…</p>}
      {!rows.length && <p>没有匹配的成员。</p>}
      {evaluations.data &&
        rows.map((person) => {
          const state = evaluations.data.rows.find((r) => r.target.user_id === person.id)?.current;
          return (
            <button className="iam-history-row" key={person.id} onClick={() => choose(person.id)}>
              <span>
                <strong>{person.display}</strong>
                <small>{person.id}</small>
              </span>
              <span>
                {state?.allowed ? '允许' : '拒绝'} · {state?.reason}
              </span>
            </button>
          );
        })}
      <div className="iam-pair">
        <button className="iam-outline" disabled={page === 0} onClick={() => move(page - 1)}>
          上一页
        </button>
        <span>共 {members.length} 名成员</span>
        <button className="iam-outline" disabled={(page + 1) * 25 >= members.length} onClick={() => move(page + 1)}>
          下一页
        </button>
      </div>
    </Modal>
  );
}
