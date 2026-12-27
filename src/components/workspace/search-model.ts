export type Product = {
  id: string;
  name: string;
  provider: string;
  family: 'search' | 'fetch' | 'company' | 'native';
  variants: string[];
  priority: number;
  fields: { key: string; label: string }[];
  permission: string;
  unit: string;
  platforms: string[];
  adapter: boolean;
  discovery?: boolean;
  quota_sync?: boolean;
  note: string;
  docs?: string;
};
export type Config = {
  priority: number;
  variant: string;
  platforms: string[];
  timeout: number;
  concurrency: number;
  qps: number;
  auto: boolean;
  fallback: string[];
  threshold: number;
  domains: string[];
  region: string;
};
export type Instance = {
  id: string;
  product: string;
  alias: string;
  enabled: boolean;
  version: number;
  configured?: boolean;
  credential_ref?: string;
  updated_at: string;
  health: string;
  today?: number;
  config: Config;
  actions: string[];
  quota?: {
    remaining: number | null;
    total?: number | null;
    unit: string;
    expires_at?: string | null;
    as_of?: string;
    source: string;
  };
  last_test?: Outcome | null;
};
export type Outcome = {
  trace_id: string;
  instance: string;
  product: string;
  kind: 'business' | 'test' | 'audit';
  status: string;
  message: string;
  duration_ms: number;
  at: string;
  version: number;
  reason?: string;
  remaining?: number;
  unit?: string;
  as_of?: string;
  before_version?: number | null;
  after_version?: number | null;
  sent: boolean;
  usage: number | null;
};
export type Directory = {
  products: Product[];
  instances: Instance[];
  platforms: Record<string, string>;
  metrics?: {
    available: number;
    total: number;
    today: number;
    success: number | null;
    average_ms: number | null;
    p95_ms: number | null;
    tests: number;
  };
  updated_at: string;
};
export type Family = Product['family'];
export type Filter = Family | 'all';
export type ServiceRow = { product: Product; instance?: Instance };
export type Group = { provider: string; rows: ServiceRow[] };
export type Draft = {
  id?: string;
  product: string;
  alias: string;
  version: number;
  enabled: boolean;
  config: Config;
  credentials?: Record<string, string>;
  bind?: string;
  clear?: boolean;
  archive?: boolean;
};
export type Receipt = { id: string; version: number; trace_id: string };
export type Route = { items: { id: string; alias: string; eligible: boolean; reason: string }[] };
export type Permission = (...keys: string[]) => boolean;
export const groups: Record<Filter, string> = {
  all: '全部',
  search: '网页搜索',
  fetch: '原文读取',
  native: '站内检索',
  company: '企业查询',
};
export const names: Record<Family, string> = { search: '搜索', fetch: '读取', native: '站内', company: '查询' };
export const health: Record<string, string> = {
  disabled: '已停用',
  untested: '待测试',
  expired: '验证过期',
  available: '已连接',
  error: '连接异常',
  unconfigured: '未配置',
  unsupported: '尚未开通',
};
export const outcomes: Record<string, string> = {
  success: '测试通过',
  valid: '静态校验通过',
  unconfigured: '未配置',
  empty: '有效空结果',
  quota: '余量耗尽',
  timeout: '超时',
  throttled: '限流',
  forbidden: '无权限',
  unsupported: '尚未开通',
  error: '失败',
  cancelled: '已取消',
  updated: '更新配置',
  created: '创建实例',
  archived: '归档实例',
  adjusted: '余量校准',
};
export const sources: Record<string, string> = {
  expired: '已到期',
  manual: '手工校准',
  official: '官方同步',
  estimated: '本地估算',
  local: '本地估算',
  unknown: '暂不可查',
  unconfirmed: '待重新同步',
};
export const format = (n: number | null | undefined) =>
  n == null ? '—' : n.toLocaleString('zh-CN', { maximumFractionDigits: 2 });
export const servicePath = (id: string) => '/workspaces/' + encodeURIComponent(id) + '/social/services';
export const instancePath = (path: string, id: string) => path + '/' + encodeURIComponent(id);
export const ref = (row: ServiceRow) => row.instance?.id ?? 'new:' + row.product.id;
export function serviceGroups(data: Directory, filter: Filter, raw: string, ascending: boolean) {
  const q = raw.trim().toLowerCase();
  const groups = new Map<string, ServiceRow[]>();
  for (const product of data.products) {
    if (filter !== 'all' && product.family !== filter) continue;
    const registered = data.instances.filter((instance) => instance.product === product.id);
    const rows = registered.length
      ? registered.map((instance) => ({ product, instance }))
      : [{ product, instance: undefined }];
    for (const row of rows) {
      const { instance } = row;
      if (
        q &&
        ![
          product.name,
          product.provider,
          product.id,
          product.permission,
          product.family,
          names[product.family],
          instance?.id,
          instance?.alias,
          ...(instance?.actions ?? []),
        ]
          .join(' ')
          .toLowerCase()
          .includes(q)
      )
        continue;
      const parent = groups.get(product.provider) ?? [];
      parent.push(row);
      groups.set(product.provider, parent);
    }
  }
  return [...groups]
    .map(([provider, rows]) => ({
      provider,
      rows: rows.sort(
        (a, b) =>
          Number(!!b.instance) - Number(!!a.instance) ||
          priority(a) - priority(b) ||
          Number(b.product.family === 'search') - Number(a.product.family === 'search'),
      ),
    }))
    .sort((a, b) => (ascending ? 1 : -1) * (priority(a.rows[0]) - priority(b.rows[0])));
}
export function priority(row: ServiceRow) {
  return row.instance?.config.priority ?? row.product.priority;
}
export function remaining(quota: Instance['quota']) {
  if (quota?.remaining == null || !quota.total || quota.total <= 0) return null;
  return Math.round((quota.remaining / quota.total) * 100);
}
export function isCurrent(instance: Instance) {
  return instance.last_test?.version === instance.version;
}
export function serviceDraft(product: Product, instance?: Instance): Draft {
  if (instance)
    return {
      product: product.id,
      id: instance.id,
      alias: instance.alias,
      version: instance.version,
      enabled: instance.enabled,
      config: instance.config,
    };
  return {
    product: product.id,
    alias: product.name,
    version: 0,
    enabled: false,
    config: {
      priority: Math.min(100, Math.max(1, product.priority)),
      variant: product.variants[0] ?? '',
      platforms: [...product.platforms],
      timeout: 8,
      concurrency: 1,
      qps: 1,
      auto: false,
      fallback: [],
      threshold: 15,
      domains: [],
      region: 'default',
    },
  };
}
export function validateDraft(product: Product, draft: Draft) {
  const { config, credentials } = draft;
  if (!draft.alias.trim()) return '请填写实例别名。';
  if (credentials && product.fields.some((f) => !credentials[f.key]?.trim()))
    return '请填写所有凭据字段。留空则继续沿用现有凭据。';
  if (!config.platforms.length && product.family !== 'company') return '请至少选择一个许可平台。';
  if (draft.enabled && product.family === 'fetch' && !config.domains.length)
    return '启用原文读取前，请在产品参数中填写许可域名或路径。';
  if (!config.region.trim()) return '请填写服务区域。';
  if (product.variants.length && !product.variants.includes(config.variant)) return '请选择受信版本。';
  const checks: [number, number, number, string][] = [
    [config.priority, 1, 100, '优先级'],
    [config.timeout, 1, 30, '超时秒数'],
    [config.qps, 1, 100, 'QPS'],
    [config.concurrency, 1, 20, '并发数'],
    [config.threshold, 0, 1000000000000, '预警阈值'],
  ];
  for (const [value, min, max, key] of checks) {
    if (!Number.isInteger(value) || value < min || value > max) return key + '应为 ' + min + ' 到 ' + max + ' 的整数。';
  }
  return '';
}
export function description(group: Group) {
  if (group.rows.length > 1 && group.rows.some((r) => r.product.family === 'company')) return '企业数据 · MCP';
  if (group.rows.some((r) => /serpapi/i.test(r.product.id + ' ' + r.product.name))) return '经 SerpApi';
  const names = [...new Set(group.rows.map((r) => r.product.name.replace(group.provider, '').trim()).filter(Boolean))];
  return group.rows.length > 1 ? names.slice(0, 2).join(' · ') : '';
}
export function shortCredential(instance?: Instance) {
  if (!instance?.configured) return '未配置';
  if (!instance.credential_ref) return '已配置';
  return '•••• ' + instance.credential_ref.slice(-4);
}
export function toggle<T>(values: T[], v: T, checked: boolean) {
  return checked ? [...new Set([...values, v])] : values.filter((x) => x !== v);
}
export function externalDocs(href?: string) {
  if (!href) return;
  try {
    const url = new URL(href);
    if (url.protocol === 'https:' && !url.username && !url.password) return url.toString();
  } catch {
    return;
  }
}

export function forInstance(permission: Permission, instance?: Instance): Permission {
  return (...keys) =>
    keys.every((key) => (instance && key.startsWith('search.') ? instance.actions.includes(key) : permission(key)));
}
export function hasChanges(draft: Draft, instance: Instance) {
  return !!(
    draft.archive ||
    draft.clear ||
    draft.credentials ||
    draft.bind ||
    draft.alias !== instance.alias ||
    draft.enabled !== instance.enabled ||
    (Object.keys(draft.config) as (keyof Config)[]).some(
      (key) => JSON.stringify(draft.config[key]) !== JSON.stringify(instance.config[key]),
    )
  );
}
export function canSubmit(draft: Draft, permission: Permission, instance?: Instance) {
  const prev = instance?.config;
  const changed = (...keys: (keyof Config)[]) =>
    keys.some((k) => JSON.stringify(prev?.[k]) !== JSON.stringify(draft.config[k]));
  if (!instance && !permission('search.provider.create')) return false;
  if (
    instance &&
    (draft.alias !== instance.alias || changed(...(Object.keys(draft.config) as (keyof Config)[]))) &&
    !permission('search.provider.update')
  )
    return false;
  if (changed('variant', 'platforms', 'domains', 'region') && !permission('search.product.configure')) return false;
  if (changed('priority', 'auto', 'fallback', 'timeout', 'concurrency', 'qps') && !permission('search.route.configure'))
    return false;
  if (changed('threshold') && !permission('search.quota.alert')) return false;
  if (
    draft.enabled !== !!instance?.enabled &&
    !permission('search.provider.toggle', draft.enabled ? 'search.provider.enable' : 'search.provider.disable')
  )
    return false;
  if (draft.archive && !permission('search.provider.archive', 'search.provider.disable')) return false;
  if (
    (draft.clear || (draft.archive && instance?.configured)) &&
    !permission('search.credentials.clear', 'search.provider.disable')
  )
    return false;
  if (draft.bind && !permission('search.credentials.bind')) return false;
  if (
    (draft.credentials || draft.bind) &&
    !permission(instance?.configured ? 'search.credentials.rotate' : 'search.credentials.create')
  )
    return false;
  return true;
}
