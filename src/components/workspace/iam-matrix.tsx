import type { CSSProperties } from 'react';
import { ArrowRight, Ban, Check, ChevronDown, ShieldCheck, UserRound, UsersRound } from 'lucide-react';
import { CapabilityIcon } from './iam-icons';
import {
  modeNames,
  stateNames,
  shortcuts,
  formatTime,
  type Subject,
  type Decision,
  type DecisionRow,
  type Mode,
  type Capability,
} from './iam-model';

export function Mark({ decision, compact = false }: { decision?: Decision; compact?: boolean }) {
  if (!decision) return <span className="iam-muted">待计算</span>;
  return (
    <span className={'iam-mark ' + (decision.allowed ? 'iam-granted' : 'iam-denied')} title={decision.reason}>
      {!compact && (decision.allowed ? <Check size={23} strokeWidth={3.5} /> : <Ban size={22} strokeWidth={2.1} />)}
      {decision.allowed ? '允许' : '拒绝'}
    </span>
  );
}

type MatrixProps = {
  user: Subject;
  roles: Subject[];
  capabilities: Capability[];
  active?: Capability;
  dirty: boolean;
  error: boolean;
  loading: boolean;
  decision: (key: string) => DecisionRow | undefined;
  mode: (p: Subject, c: Capability) => Mode;
  canEdit: (p: Subject, m: Mode) => boolean;
  setMode: (p: Subject, c: Capability, m: Mode) => void;
  inspect: (p: Subject) => void;
  select: (c: Capability, details?: boolean) => void;
};

export function Matrix({
  user,
  roles,
  capabilities,
  active,
  dirty,
  error,
  loading,
  decision,
  mode,
  canEdit,
  setMode,
  inspect,
  select,
}: MatrixProps) {
  if (!capabilities.length) return <p className="iam-empty">没有匹配的能力，请更换模块或搜索词。</p>;
  const layout = {
    '--iam-count': Math.max(1, roles.length),
    '--iam-roles': Math.max(255, roles.length * 125) + 'px',
  } as CSSProperties;
  return (
    <div className="iam-scroll" tabIndex={0} role="region" aria-label="授权矩阵，可横向滚动查看其他角色">
      <div className="iam-matrix" data-qy-anchor="P-matrix" style={layout}>
        <div className="iam-matrix-left">
          <div className="iam-row iam-row-heading">
            <span>能力与操作</span>
            <div className="iam-role-cells" data-qy-anchor="P-columns">
              {roles.map((p) => (
                <button
                  key={p.id}
                  title={p.display + ' · 查看角色详情'}
                  data-qy-action="P-roles.detail"
                  onClick={() => inspect(p)}
                >
                  {p.display}
                </button>
              ))}
              {!roles.length && <span>未绑定角色</span>}
            </div>
          </div>
          {capabilities.map((cap, index) => {
            const selected = cap.key === active?.key;
            const shortcut = shortcuts[cap.key];
            return (
              <div
                key={cap.key}
                data-order={index}
                className={'iam-row' + (selected ? ' iam-selected' : '')}
                data-qy-anchor={shortcut ? 'P-' + shortcut[0] : undefined}
                data-qy-key={cap.key}
              >
                <button
                  className="iam-cap"
                  data-qy-action={shortcut?.[1] ?? (cap.state === 'pending' ? 'P-pending.inspect' : 'P-panel.current')}
                  aria-pressed={selected}
                  title={cap.display + ' · ' + cap.key}
                  onClick={() => select(cap)}
                >
                  <span>
                    <CapabilityIcon code={cap.key} />
                  </span>
                  <strong>{cap.display}</strong>
                </button>
                <div className="iam-role-cells">
                  {roles.map((p) => {
                    const state = mode(p, cap);
                    const next = state === 'inherit' ? 'allow' : 'inherit';
                    const locked = cap.state !== 'verified';
                    const hint = locked ? stateNames[cap.state] : state === 'inherit' ? '未授予' : modeNames[state];
                    return (
                      <button
                        key={p.id}
                        aria-label={p.display + ' · ' + cap.display + ' · ' + hint}
                        role="checkbox"
                        aria-checked={state === 'deny' ? 'mixed' : state === 'allow'}
                        disabled={locked || !canEdit(p, next)}
                        data-qy-action={next === 'allow' ? 'P-columns.allow' : 'P-columns.clear'}
                        title={
                          locked
                            ? hint
                            : hint +
                              '。点击' +
                              (next === 'inherit' ? '清除规则' : '允许') +
                              '，修改角色会影响该范围内的所有成员'
                        }
                        onClick={() => setMode(p, cap, next)}
                      >
                        <span className={'iam-square iam-' + state + (locked ? ' iam-locked' : '')}>
                          {state === 'deny' ? (
                            <Ban size={24} />
                          ) : state === 'allow' ? (
                            <Check size={23} strokeWidth={2.5} />
                          ) : null}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
        <div className="iam-personal" data-qy-anchor="P-personal">
          <div className="iam-row-heading">个人授权</div>
          {capabilities.map((cap, index) => {
            const state = mode(user, cap);
            const locked = cap.state !== 'verified';
            return (
              <div data-order={index} key={cap.key}>
                <label className={'iam-dropdown iam-' + (locked ? 'pending' : state)}>
                  <select
                    aria-label={user.display + ' · ' + cap.display + ' · 个人授权'}
                    value={locked ? 'locked' : state}
                    data-qy-action="P-personal.allow P-personal.deny P-personal.inherit"
                    disabled={locked || !Object.keys(modeNames).some((m) => canEdit(user, m as Mode))}
                    onChange={(e) => setMode(user, cap, e.currentTarget.value as Mode)}
                  >
                    {locked ? (
                      <option value="locked">{stateNames[cap.state]}</option>
                    ) : (
                      (['inherit', 'allow', 'deny'] as const).map((m) => (
                        <option key={m} value={m} disabled={!canEdit(user, m)}>
                          {modeNames[m]}
                        </option>
                      ))
                    )}
                  </select>
                  <ChevronDown size={21} strokeWidth={2.4} />
                </label>
              </div>
            );
          })}
        </div>
        <div className="iam-result" data-qy-anchor="P-result" data-qy-action="P-result.preview" aria-live="polite">
          <div className="iam-row-heading">最终生效</div>
          {capabilities.map((cap, index) => {
            const row = decision(cap.key);
            return (
              <button
                data-order={index}
                key={cap.key}
                data-qy-action="P-decision.why"
                aria-label={cap.display + ' · 查看生效原因'}
                onClick={() => select(cap, true)}
              >
                {dirty && row?.current && <small>当前{row.current.allowed ? '允许' : '拒绝'}</small>}
                {loading ? (
                  <small>计算中…</small>
                ) : error ? (
                  <small>计算失败</small>
                ) : dirty ? (
                  <span className="iam-next">
                    保存后 <Mark decision={row?.draft} compact />
                  </span>
                ) : (
                  <Mark decision={row?.current} />
                )}
                {cap.key === active?.key && <ArrowRight size={22} color="#123dff" />}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export function Explanation({
  roles,
  user,
  active,
  row,
  dirty,
  open,
}: {
  roles: Subject[];
  user: Subject;
  active?: Capability;
  row?: DecisionRow;
  dirty: boolean;
  open: (panel: 'inherited' | 'direct' | 'why' | 'full') => void;
}) {
  const decision = dirty ? row?.draft : row?.current;
  const source = (person: Subject) => {
    const hit = decision?.sources.filter((s) => s.ref === person.id);
    const state =
      hit?.find((s) => s.state === 'deny')?.state ?? hit?.find((s) => s.state === 'allow')?.state ?? hit?.[0]?.state;
    return (
      <span key={person.id} className="iam-source" title={hit?.map((s) => s.reason).join('、')}>
        <span>{person.display}</span>
        <span className={'iam-state-' + state}>
          {!decision
            ? '待计算'
            : state === 'allow'
              ? '允许'
              : state === 'deny'
                ? '拒绝'
                : state === 'blocked'
                  ? '范围受限'
                  : state === 'expired'
                    ? '未生效'
                    : person.kind === 'role'
                      ? '未授权'
                      : '继承'}
        </span>
      </span>
    );
  };
  return (
    <aside className="iam-panel iam-card" data-qy-anchor="P-panel" data-qy-action="P-panel.current">
      <h3>
        <ShieldCheck size={34} strokeWidth={2.5} />
        生效权限{dirty && <small>保存后</small>}
      </h3>
      {active ? (
        <>
          <div className="iam-highlight">
            <strong title={active.display}>{active.display}</strong>
            <Mark decision={decision} compact />
          </div>
          <div className="iam-stack">
            <button data-qy-anchor="P-inherited" data-qy-action="P-inherited.role" onClick={() => open('inherited')}>
              <span className="iam-bullet">
                <UsersRound size={25} />
              </span>
              <span>
                <strong>角色继承</strong>
                {roles.length ? roles.map(source) : <span className="iam-muted">未绑定角色</span>}
              </span>
            </button>
            <button data-qy-anchor="P-direct" data-qy-action="P-direct.rule" onClick={() => open('direct')}>
              <span className="iam-bullet">
                <UserRound size={26} />
              </span>
              <span>
                <strong>个人授权</strong>
                {source(user)}
              </span>
            </button>
            <button
              data-qy-anchor="P-decision"
              data-qy-action="P-decision.why"
              onClick={() => open('why')}
              title={decision?.reason}
            >
              <span className="iam-bullet">
                <ShieldCheck size={26} />
              </span>
              <span>
                <strong>最终生效</strong>
                <Mark decision={decision} compact />
              </span>
            </button>
          </div>
          {dirty && row?.current && (
            <div className="iam-pair">
              <small>
                当前{row.current.allowed ? '允许' : '拒绝'} · {row.current.reason}
              </small>
            </div>
          )}
          {decision?.recheck_at && <small>下次复核 {formatTime(decision.recheck_at)}</small>}
          <div className="iam-tip">
            <p>显式拒绝优先，未授权默认拒绝。</p>
            <button data-qy-anchor="P-full" data-qy-action="P-full.all" onClick={() => open('full')}>
              查看完整权限 <ArrowRight size={22} />
            </button>
          </div>
        </>
      ) : (
        <p className="iam-empty">选择一项能力，查看生效原因。</p>
      )}
    </aside>
  );
}
