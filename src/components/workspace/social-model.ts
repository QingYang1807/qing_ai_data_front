import { api, apiRoot, post } from './api';

export const modes = { auto: '智能检索', local: '库内检索', web: '公开网页', native: '站内检索' };
export const platforms = ['weibo', 'zhihu', 'xiaohongshu', 'wechat', 'douyin', 'bilibili'];
export const states = { full: '已读原文', summary: '仅摘要', bookmark: '仅书签' };
export function articleState(item: Pick<Article, 'kind' | 'status'>) {
  return item.kind === 'fetched' && item.status === 'summary' ? '部分原文' : states[item.status];
}
export const kinds = { user_text: '手工提交', index: '索引摘要', fetched: '原文读取', bookmark: '手工书签' };
export const fields = {
  title: '标题',
  content: '正文',
  url: '原文链接',
  platform: '平台',
  author: '作者',
  published_at: '发布时间',
  saved: '入库时间',
  version: '版本',
  id: '记录 ID',
};
export type Field = keyof typeof fields;
export type Mode = keyof typeof modes;
export type Source = {
  id: string;
  name: string;
  channels: Mode[];
  actions: string[];
};
export type Article = {
  id: string;
  platform: string;
  title: string;
  url?: string;
  author?: string;
  published_at?: string | null;
  saved?: string;
  kind: keyof typeof kinds;
  status: keyof typeof states;
  version: number;
  snippet: string;
  readable: boolean;
  favorite: boolean;
  deliverable: boolean;
  thumbnail?: string;
  evidence?: Evidence[];
};
export type Evidence = { start: number; end: number; text: string; offset?: number };
export type Document = Article & {
  content?: string;
  evidence: Evidence[];
  versions: { id: string; version: number; saved: string }[];
  original_url?: string;
  media: string[];
  same_content?: { id: string; platform: string }[];
};
export type SourceResult = {
  platform: string;
  channel: Mode;
  status: 'ok' | 'failed' | 'cancelled';
  count: number;
  elapsed_ms: number;
  error?: string;
};
export type Search = {
  query: string;
  platforms: string[];
  channel: Mode;
  sort?: 'relevance' | 'recent';
  author?: string;
  from_date?: string;
  to_date?: string;
  status?: keyof typeof states;
  limit?: number;
  instance_id?: string;
};
export type HistoryItem = Search & { id: string };
export type SearchResult = {
  id: string;
  trace_id: string;
  items: Article[];
  total: number | null;
  cursor?: string;
  sources: SourceResult[];
  cancelled?: boolean;
};
export type Catalog = {
  platforms: Source[];
  allowed: string[];
  fields: Field[];
  canManage: boolean;
  restored?: { search: Search; result: SearchResult; selected: string[]; document_id?: string };
};
export type Context = {
  base: string;
  workspace: string;
  username: string;
  catalog: Catalog;
  grants: string[];
  can: (action: string) => boolean;
  sources: Record<string, Source>;
};
export type Draft = {
  platform: string;
  title?: string;
  url?: string;
  author?: string;
  content?: string;
  published_at?: string | null;
  document_id?: string;
  fetch_id?: string;
};
export type Delivery = {
  id: string;
  status: 'queued' | 'running' | 'succeeded' | 'failed';
  format: 'csv' | 'xlsx' | 'jsonl' | 'dataset';
  name: string;
  count: number;
  fields: Field[];
  error?: string;
  version_id?: string;
  expires: string;
  created: string;
  trace_id: string;
};

export function submit<T>(path: string, body: unknown, signal?: AbortSignal, key?: string) {
  const init = post(body);
  const headers = new Headers(init.headers);
  if (key) headers.set('Idempotency-Key', key);
  return api<T>(path, { ...init, headers, signal });
}

export function safeUrl(url?: string) {
  if (!url) return;
  try {
    const target = new URL(url);
    if (['https:', 'http:'].includes(target.protocol) && !target.username && !target.password) return target.href;
  } catch {
    return;
  }
}

// Media is always loaded through the authenticated workspace gateway.
export function mediaUrl(base: string, url?: string) {
  if (!url || !url.startsWith(apiRoot + base + '/')) return;
  const canonical = new URL(url, 'https://dataops.invalid');
  if (canonical.origin === 'https://dataops.invalid' && canonical.pathname.startsWith(apiRoot + base + '/')) {
    return canonical.pathname + canonical.search;
  }
}

export function dateLabel(date?: string | null, relative = false) {
  if (!date) return '';
  const value = new Date(date);
  if (isNaN(+value)) return '';
  if (relative) {
    const days = Math.floor((Date.now() - value.getTime()) / 86400000);
    if (days >= 0 && days < 31) return days ? days + ' 天前' : '今天';
  }
  return value.toLocaleDateString('zh-CN');
}

export function dayString(daysAgo = 0) {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai' }).format(
    new Date(Date.now() - daysAgo * 86400000),
  );
}

const domains: Record<string, string[]> = {
  weibo: ['weibo.com', 'weibo.cn'],
  zhihu: ['zhihu.com'],
  xiaohongshu: ['xiaohongshu.com', 'xhslink.com'],
  wechat: ['mp.weixin.qq.com'],
  douyin: ['douyin.com', 'iesdouyin.com'],
  bilibili: ['bilibili.com', 'b23.tv'],
};

export function parseDraft(raw: string, sources: Source[], override: string) {
  const candidate = raw.match(/https?:\/\/[^\s，。！？；【】“”《》]+/i)?.[0]?.replace(/[),.]+$/, '');
  const url = safeUrl(candidate);
  const domain = url && new URL(url).hostname;
  const match = Object.keys(domains).find((name) =>
    domains[name].some((d) => domain === d || domain?.endsWith('.' + d)),
  );
  const platform = override || (sources.find((s) => s.id === (match || 'internet')) ?? sources[0])?.id || '';
  const text = raw.trim();
  const remainder = (url ? text.replace(candidate!, '') : text).trim();
  // Keep pasted paragraphs alongside their source URL. A one-line share caption
  // is never promoted to document content just because it contains a link.
  const content = url && !remainder.includes('\n') ? '' : text;
  const title = remainder.split('\n')[0].trim().slice(0, 100);
  return { platform, title, url, content };
}

export function combine<T extends { id: string }>(previous: T[], incoming: T[]) {
  return Array.from(new Map([...previous, ...incoming].map((row) => [row.id, row])).values());
}
