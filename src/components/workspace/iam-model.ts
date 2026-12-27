// A draft describes changes only. It never grants access or replaces the server decision.
export type IamClock = { policy: number; catalog: number; membership: number; resource: number };
export type Principal = { kind: 'user' | 'role'; id: string };
export type Subject = Principal & { display: string; source: string };
export type Binding = { kind: string; entry_id: string; guard_id: string; scope_axes: string[] };
export type Capability = {
  key: string;
  display: string;
  module: string;
  rev: number;
  state: 'pending' | 'verified' | 'quarantined' | 'retired';
  updated_at?: number;
  risk: string;
  owner: string;
  dependencies: string[];
  bindings: Binding[];
};
export type Membership = { role_id: string; source: string; user_id?: string; until?: string };
export type Resource = Record<string, string>;
export type Mode = 'inherit' | 'allow' | 'deny';
export type RuleChange = {
  op: Mode;
  principal: Principal;
  key: string;
  rev: number;
  resource: Resource;
  rule_id?: string;
  from_time?: string;
  until?: string;
};
export type RoleChange = { op: 'attach_role' | 'detach_role'; user_id: string; role_id: string; until?: string };
export type Change = RuleChange | RoleChange;
export type Target = { user_id: string; key: string; resource: Resource };
export type Source = { kind: string; state: string; ref?: string; reason: string; valid_until?: string };
export type Decision = {
  allowed: boolean;
  reason: string;
  sources: Source[];
  evaluated_at: string;
  recheck_at?: string;
  operational: 'available' | 'unavailable' | 'unknown';
};
export type DecisionRow = { target: Target; current: Decision; draft?: Decision };
export type Effective = { request_seq: number; base: IamClock; rows: DecisionRow[] };
export type Preview = Effective & {
  preview_id: string;
  expires: string;
  draft_digest: string;
  members_affected: number;
  access_gained: number;
  access_lost: number;
  can_commit: boolean;
  blockers: string[];
};
export type Receipt = { previous: IamClock; published: IamClock; event_id: string; audit_id: string; trace_id: string };
export type AuditItem = {
  audit_id: string;
  actor_label: string;
  created_at: string;
  trace_id: string;
  summary: string;
  clock: IamClock;
};
type MetadataChange = {
  op?: 'role.create' | 'role.edit' | 'role.archive' | 'verify' | 'quarantine' | 'registry.sync';
  display?: string;
  role_id?: string;
  key?: string;
  keys?: string[];
  state?: Capability['state'];
  rev?: number;
};
type AuditChange = Change | MetadataChange;
export type AuditDetail = AuditItem & { changes: AuditChange[]; before: AuditChange[] };
export type Scope = { resource: Resource; from_time?: string; until?: string };

export const scopeNames: Record<string, string> = {
  platform: '平台',
  product: '产品',
  instance: '服务实例',
  dataset: '数据集',
  field: '字段',
  purpose: '用途',
  object: '对象',
  asset_id: '资产 ID',
  source_id: '数据源 ID',
  job_id: '任务 ID',
  client_id: '应用 ID',
  row: '行',
  capability: '委派能力编码',
};
export const modeNames = { allow: '允许', deny: '拒绝', inherit: '继承' } as const;
export const stateNames = { verified: '已核验', pending: '待核验', quarantined: '已隔离', retired: '已退役' } as const;
export const moduleNames: Record<string, string> = {
  search: '搜索服务',
  social: '社媒检索',
  iam: '权限管理',
  company: '企业查询',
  assets: '数据资产',
  jobs: '任务中心',
  datasets: '数据集',
  tools: '工具',
  page: '页面',
  model: '模型',
  operator: '算子',
  api: '业务接口',
  workflow: '工作流',
  navigation: '导航',
  app: '应用',
  settings: '系统设置',
  all: '全部模块',
};
export const shortcuts: Record<string, [string, string]> = {
  'search.use.tavily': ['web', 'P-web.query'],
  'social.dataset.write': ['dataset', 'P-dataset.write'],
  'search.use.ali_fetch': ['fetch', 'P-fetch.read'],
  'social.export': ['export', 'P-export.focus'],
  'search.credentials.rotate': ['key', 'P-key.expand'],
  'search.use.deepseek_fetch': ['pending', 'P-pending.inspect'],
};
export const defaultScope: Scope = { resource: {} };
export function formatTime(value?: string) {
  return value ? new Date(value).toLocaleString('zh-CN', { hour12: false }) : '长期有效';
}
export function describeScope(resource: Resource) {
  return (
    Object.entries(resource)
      .map(([k, v]) => (scopeNames[k] || k) + ' ' + v)
      .join('、') || '整个工作区'
  );
}
export function sameClock(a: IamClock, b: IamClock) {
  return a.policy === b.policy && a.catalog === b.catalog && a.membership === b.membership && a.resource === b.resource;
}
export function later(a: IamClock, b: IamClock) {
  return a.policy > b.policy || a.catalog > b.catalog || a.membership !== b.membership || a.resource > b.resource;
}
export function sameResource(a: Resource, b: Resource) {
  return Object.keys(a).length === Object.keys(b).length && Object.entries(a).every(([k, v]) => b[k] === v);
}
export function sameCell(a: Change, b: Change) {
  if ('key' in a)
    return (
      'key' in b &&
      a.key === b.key &&
      a.principal.id === b.principal.id &&
      a.principal.kind === b.principal.kind &&
      sameResource(a.resource, b.resource)
    );
  return !('key' in b) && a.user_id === b.user_id && a.role_id === b.role_id;
}
export function makeRule(subject: Principal, cap: Capability, scope: Scope, op: Mode): RuleChange {
  return {
    principal: { id: subject.id, kind: subject.kind },
    key: cap.key,
    rev: cap.rev,
    ...(op === 'inherit' ? { resource: scope.resource } : scope),
    op,
  };
}
export function visibleRoles(userId: string, members: Membership[], changes: Change[]) {
  const roles = new Map(members.map((m) => [m.role_id, m]));
  for (const rule of changes) {
    if ('key' in rule || rule.user_id !== userId) continue;
    if (rule.op === 'detach_role') roles.delete(rule.role_id);
    else roles.set(rule.role_id, { role_id: rule.role_id, source: 'draft', until: rule.until });
  }
  return [...roles.values()];
}
export function amend(changes: Change[], next: Change[], rules: RuleChange[], members: Membership[]): Change[] {
  let list = [...changes];
  for (const delta of next) {
    list = list.filter((c) => !sameCell(c, delta));
    if ('key' in delta) {
      const old = rules.find((c) => sameCell(delta, c));
      if (!old && delta.op === 'inherit') continue;
      if (
        old &&
        old.op === delta.op &&
        old.rev === delta.rev &&
        old.from_time === delta.from_time &&
        old.until === delta.until
      )
        continue;
      list.push(old?.rule_id ? { ...delta, rule_id: old.rule_id } : delta);
    } else {
      const old = members.find((m) => m.role_id === delta.role_id);
      if (delta.op === 'detach_role' ? !old : !!old && old.until === delta.until) continue;
      list.push(delta);
    }
  }
  return list;
}
export function directRule(
  subject: Principal,
  key: string,
  resource: Resource,
  rules: RuleChange[],
  changes: Change[],
) {
  const candidate = { principal: subject, key, resource, rev: 0, op: 'inherit' } as RuleChange;
  return (
    (changes.find((c) => sameCell(c, candidate)) as RuleChange | undefined) ?? rules.find((c) => sameCell(c, candidate))
  );
}
export function matchesReply(r: Effective, base: IamClock, seq: number, targets: Target[]) {
  if (r.request_seq !== seq || !sameClock(r.base, base) || r.rows.length !== targets.length) return false;
  const identity = (target: Target) =>
    JSON.stringify([target.user_id, target.key, Object.entries(target.resource).sort()]);
  const actual = new Set(r.rows.map((row) => identity(row.target)));
  return targets.every((t) => actual.delete(identity(t)));
}
export function deadline(response: Effective) {
  const dates = response.rows.flatMap((r) => [r.current.recheck_at, r.draft?.recheck_at]);
  if ('expires' in response && typeof response.expires === 'string') dates.push(response.expires);
  return Math.min(...dates.filter((x): x is string => !!x).map(Date.parse));
}
export function describeChange(change: Change, people: Subject[], catalog: Capability[]) {
  const name = (kind: string, id: string) => people.find((p) => p.kind === kind && p.id === id)?.display ?? id;
  if (!('key' in change))
    return (
      name('user', change.user_id) +
      ' ' +
      (change.op === 'attach_role' ? '添加' : '移除') +
      '角色「' +
      name('role', change.role_id) +
      '」' +
      (change.until ? ' 至 ' + formatTime(change.until) : '')
    );
  const cap = catalog.find((c) => c.key === change.key);
  return [
    (change.principal.kind === 'user' ? '用户' : '角色') +
      '「' +
      name(change.principal.kind, change.principal.id) +
      '」',
    cap?.display ?? change.key,
    modeNames[change.op],
    describeScope(change.resource),
    change.from_time ? '自 ' + formatTime(change.from_time) : '',
    change.until ? '至 ' + formatTime(change.until) : '',
  ]
    .filter(Boolean)
    .join(' · ');
}

// The same audit stream also carries registry and role-definition changes.
// Only a grant or a membership can be replayed in a policy preview.
export function isRestorable(c: AuditChange): c is Change {
  return (
    ('principal' in c || 'user_id' in c) && ['allow', 'deny', 'inherit', 'attach_role', 'detach_role'].includes(c.op)
  );
}
export function describeAudit(c: AuditChange, people: Subject[], catalog: Capability[]) {
  if (isRestorable(c)) return describeChange(c, people, catalog);
  if (c.op === 'registry.sync') return '同步能力目录 · ' + (c.keys?.length ?? 0) + ' 项变更';
  if (c.key) {
    const status = c.state ? stateNames[c.state] : c.op === 'verify' ? '已核验' : '已隔离';
    return (
      (catalog.find((cap) => cap.key === c.key)?.display ?? c.key) + ' · ' + status + (c.rev ? ' · 版本 ' + c.rev : '')
    );
  }
  const action =
    c.op === 'role.archive'
      ? '归档角色'
      : c.op === 'role.edit'
        ? '更新角色'
        : c.op === 'role.create'
          ? '创建角色'
          : '角色';
  return action + ' · ' + (c.display ?? c.role_id ?? '未命名');
}

export function snapshotAge(at: number, now: number) {
  if (!Number.isFinite(at) || at <= 0) return '更新时间未知';
  const minutes = Math.floor((now - at) / 60_000);
  if (minutes < -1) return '时间有偏差';
  if (minutes < 1) return '刚刚更新';
  if (minutes < 60) return minutes + ' 分钟前';
  if (minutes < 1440) return Math.floor(minutes / 60) + ' 小时前';
  return Math.floor(minutes / 1440) + ' 天前';
}
