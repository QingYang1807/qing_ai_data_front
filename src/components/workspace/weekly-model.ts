import type { Role, TenantRole } from './api';

export const sources = {
  metabase: { title: 'Metabase', repo: 'metabase/metabase', use: '自助问数与报表' },
  grafana: { title: 'Grafana', repo: 'grafana/grafana', use: '监控与仪表盘' },
  pandas: { title: 'pandas', repo: 'pandas-dev/pandas', use: '数据清洗与转换' },
};
export type Source = keyof typeof sources;
export type SampleLimit = 10 | 20;
export const intervals: Record<number, string> = {
  0: '仅手动', 5: '每 5 分钟', 60: '每小时', 360: '每 6 小时', 1440: '每天', 10080: '每周',
};
export const states = {
  off: '未启用', queued: '排队中', running: '更新中', ready: '已交付', failed: '更新失败', revoked: '已撤销',
};
export const stages = {
  spider: 'Spider 采集', radar: '需求雷达', quality: 'DataOps 质检',
  chatbi: 'ChatBI 问数', report: '报告中心', slides: 'PPT Studio',
};
export type Member = { username: string; role: Role; tenant_role: TenantRole };
export const consumers = {
  chatbi: { title: 'ChatBI', host: 'chatbi', usage: '问数和查看图表' },
  report: { title: '报告中心', host: 'report', usage: '阅读和搜索周报' },
  slides: { title: 'PPT Studio', host: 'ppt', usage: '预览和放映文稿' },
} as const;
export type Consumer = keyof typeof consumers;
export const productIds = Object.keys(consumers) as Consumer[];

export function productLink(id: Consumer, workspace: string, version = '') {
  const product = consumers[id];
  const link = new URL('/s/dataops/', 'https://' + product.host + '.qingyang.ai');
  link.hash = new URLSearchParams({ workspace, ...(version ? { version } : {}) }).toString();
  return link.href;
}

export function switchProduct(policy: Policy, id: Consumer, on: boolean): Policy {
  const next = new Set(policy.products ?? []);
  if (on) next.add(id);
  else next.delete(id);
  return { ...policy, products: [...next].sort() };
}

export type Policy = {
  products?: Consumer[];
  roles: ('editor' | 'viewer')[];
  users: Record<string, 'allow' | 'deny'>;
  download: boolean;
};
export type Version = {
  version_id: string; week_start: string; as_of: string; source: string; total: number; excluded: number;
  sample_limit: SampleLimit;
  digest: string; report_id: string; revision_id: string; job_id: string; run_id: string; slides_sha256: string;
  dataset_id?: string; card_id?: string;
};
export type Overview = {
  admin: boolean; available: boolean; source: Source; interval: number; sample_limit: SampleLimit;
  state: keyof typeof states; stage: keyof typeof stages | 'published' | 'unchanged' | '';
  last_at: number | null; next_at: number | null; error: string; runs: number;
  products?: Consumer[]; unconfirmed?: Partial<Record<Consumer, number>>;
  versions: Version[]; can_download: boolean; policy?: Policy;
};
export type Detail = Version & {
  rows: { topic: string; source_count: number }[]; question: string; engine: string; markdown: string;
  links: { title: string; url: string; topic: string }[];
};
export type Update =
  | { path: 'start'; body: { source: Source; interval: number; sample_limit: SampleLimit; approved: true } }
  | { path: 'schedule'; body: { interval: number; sample_limit: SampleLimit } }
  | { path: 'policy'; body: Policy }
  | { path: 'revoke'; body: { confirm: true } }
  | { path: 'sync'; body: Record<string, never> };

export function active(state: Overview['state']) {
  return state !== 'off' && state !== 'revoked';
}

export function processing(state: Overview['state']) {
  return state === 'queued' || state === 'running';
}

export function refreshPeriod(info: Overview | undefined) {
  if (info?.state === 'revoked' && Object.values(info.unconfirmed ?? {}).some(n => n > 0)) return 5000;
  if (!info || !active(info.state)) return false;
  return processing(info.state) ? 1500 : 15000;
}

export function selectedVersion(info: Overview | undefined, selected: string) {
  if (!info || !active(info.state) || (info.state !== 'failed' && info.error)) return undefined;
  return selected ? info.versions.find(item => item.version_id === selected) : info.versions[0];
}

export function checkedDetail(info: Overview, version: Version, data: Detail) {
  if (data.version_id !== version.version_id || data.digest !== version.digest ||
      data.source !== sources[info.source].repo || data.total !== version.total ||
      (data.sample_limit ?? 20) !== (version.sample_limit ?? 20) || data.total > (version.sample_limit ?? 20) ||
      data.rows.reduce((sum, item) => sum + item.source_count, 0) !== version.total)
    throw new Error('问数结果与所选周报不一致，请刷新后重试。');
  const prefix = 'https://github.com/' + data.source + '/issues/';
  return { ...data, links: info.admin ? data.links.filter(({ url }) =>
    url.startsWith(prefix) && /^[1-9][0-9]*$/.test(url.slice(prefix.length))) : [] };
}

export function readerRole(member: Member) {
  return member.tenant_role === 'viewer' ? 'viewer' : member.role;
}

export function userRule(policy: Policy, username: string) {
  return Object.prototype.hasOwnProperty.call(policy.users, username) ? policy.users[username] : 'inherit';
}

function accessLabel(policy: Policy, member: Member) {
  const role = readerRole(member);
  const rule = userRule(policy, member.username);
  if (role === 'admin') return '可查看和下载';
  if (rule === 'deny' || (rule === 'inherit' && !policy.roles.includes(role))) return '不可查看';
  return policy.download ? '可查看和下载' : '仅可查看';
}

export function accessPreview(saved: Policy, draft: Policy, member: Member) {
  const current = accessLabel(saved, member);
  const next = accessLabel(draft, member);
  const changed = current !== next || userRule(saved, member.username) !== userRule(draft, member.username);
  return { current, pending: changed ? next : null };
}

export function ruleFor(policy: Policy, username: string, rule: 'allow' | 'deny' | 'inherit') {
  const users = { ...policy.users };
  if (rule === 'inherit') delete users[username];
  else users[username] = rule;
  return { ...policy, users };
}
