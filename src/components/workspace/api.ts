export const apiRoot = '/api/dataops';

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  if (init?.method && init.method !== 'GET') headers.set('X-DataOps-Request', '1');
  const response = await fetch(apiRoot + path, { ...init, headers, cache: 'no-store' });
  if (!response.ok) {
    if (response.status === 401 && path !== "/session" && path !== "/login") {
      window.dispatchEvent(new Event("dataops-session-expired"));
    }
    const body = await response.json().catch(() => null);
    if ((path.startsWith('/workspaces/') || path.startsWith('/tenants/')) &&
      ((response.status === 403 && body?.code === 'menu_forbidden') ||
        (response.status === 404 && ['workspace_not_found', 'tenant_not_found'].includes(body?.code)))) {
      window.dispatchEvent(new Event('dataops-scope-changed'));
    }
    if (response.status === 403 && body?.code?.startsWith('iam_')) {
      window.dispatchEvent(new Event('dataops-permissions-changed'));
    }
    const fallback = response.status === 429 ? '请求受到限流，请稍后重试或检查模型设置。'
      : 'DataOps 请求未完成（HTTP ' + response.status + '），请稍后重试。';
    throw new ApiError(response.status, body?.message ?? body?.error?.message ?? (typeof body?.detail === "string" ? body.detail : fallback));
  }
  if (response.status === 204) return undefined as T;
  return response.json();
}

export function post(body?: unknown): RequestInit {
  return body === undefined ? { method: 'POST' } : jsonRequest('POST', body);
}

export function jsonRequest(method: 'POST' | 'PUT' | 'PATCH', body: unknown): RequestInit {
  return { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) };
}

export function uploadAsset(path: string, file: File) {
  return api<Asset>(path + '?name=' + encodeURIComponent(file.name), { method: 'POST', body: file });
}

export function submitJob(path: string, request: JobRequest | VersionJobRequest, key: string) {
  const init = post(request);
  const headers = new Headers(init.headers);
  headers.set('Idempotency-Key', key);
  return api<Job>(path, { ...init, headers });
}

export type Role = 'admin' | 'editor' | 'viewer';
export type TenantRole = 'admin' | 'member' | 'viewer';
export type MenuKey = 'agent' | 'overview' | 'assets' | 'jobs' | 'datasets' | 'governance';
export type Tenant = { id: string; name: string; role: TenantRole; menus: MenuKey[]; enabled_menus: MenuKey[] };
export type TenantMember = { username: string; role: TenantRole; menus: MenuKey[] | null };
export type PermissionSnapshot = { version: number; allowed: string[]; clock: Record<string, unknown> };
export type Workspace = { permissions?: PermissionSnapshot; visual_fixture?: boolean; assistant_enabled?: boolean; id: string; name: string; role: Role; tenant_id: string; menus: MenuKey[] };
export type Asset = {
  id: string; name: string; kind: string; size_bytes: number; created_at: string; sha256: string;
  media_type: string;
  metadata: { width?: number; height?: number; frames?: number; format?: string; duration_seconds?: number; columns?: string[]; rows?: number };
};
export type State = 'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled';
export type Job = {
  id: string; capability: string; status: State; attempt: number; created_at: string; finished_at: string | null;
  inputs: Record<string, string>; params: Record<string, unknown>; outputs: Record<string, string>;
  error: { code: string; message: string } | null; cancel_requested: boolean;
};
export type JobRequest = { capability: string; asset_id: string; params: Record<string, unknown> };
type VersionJobRequest = Omit<JobRequest, 'asset_id'> & { dataset_version_id: string };
export type Capability = { id: string; title: string; kinds: string[]; available: boolean };
export type Page<T> = { items: T[]; next_offset: number | null };
export type Dataset = { name: string; current_version_id: string };
export type Version = { id: string; asset_id: string; job_id: string; created_at: string; prev_version_id: string | null };
export type PreviewGrid = {
  columns: string[];
  rows: unknown[][];
  row_count?: number;
  column_count?: number;
  cell_truncated?: boolean;
  cell_character_limit?: number;
};

export type ArchiveEntry = {
  name: string;
  index: number;
  size_bytes?: number;
  compressed_bytes?: number;
  is_directory?: boolean;
  encrypted?: boolean;
  issue?: string;
};

export type AssetPreview = {
  kind: string;
  truncated: boolean;
  data: Partial<PreviewGrid> & {
    text?: string; value?: unknown; message?: string; media_type?: string; format?: string;
    next_offset?: number; has_more?: boolean;
    sheets?: (PreviewGrid & { name: string })[]; sheet_names?: string[];
    entries?: ArchiveEntry[];
    entry_count?: number; entry_count_is_exact?: boolean;
    page_count?: number; slide_count?: number;
  };
};

export const roleNames: Record<Role, string> = { admin: '管理员', editor: '编辑者', viewer: '只读成员' };
export const tenantRoleNames: Record<TenantRole, string> = { admin: '管理员', member: '成员', viewer: '只读成员' };
export const statusNames: Record<State, string> = { queued: '排队中', running: '处理中', succeeded: '已完成', failed: '失败', cancelled: '已取消' };
export const operations: Record<string, string> = {
  'text.clean': '清洗文本', 'media.trim': '裁剪视频',
  'table.xlsx_to_csv': 'Excel 转 CSV', 'image.convert': '图片转换', 'media.transcribe': 'Whisper 转写',
  'table.profile': '表格画像', 'table.clean': '清洗与质检', 'table.transform': '字段转换',
  'table.workflow': '表格质量流水线', 'table.training_export': '训练数据切分', 'table.preference_export': '偏好训练数据切分', 'table.query': '只读 SQL 分析', 'table.aggregate': '表格分组统计', 'data.synthesize': '企业数据合成',
  'document.extract': '提取文字', 'image.ocr': '高精度图片 OCR', 'text.summarize': 'AI 摘要', 'text.classify': 'AI 分类',
};
export const outputNames: Record<string, string> = {
  video: '视频片段 MP4', image: '图片', srt: 'SRT 字幕', vtt: 'VTT 字幕', segments: '时间分段',
  profile: '字段画像', dataset: '数据文件', quality: '质量报告', rejects: '剔除记录',
  layout: '文字位置与置信度', text: '提取文本', analysis: 'AI 分析结果', summary: '执行报告', train: '训练集', validation: '验证集', test: '测试集',
};
export const kindNames: Record<string, string> = { table: '表格', document: '文档', text: '文本', json: 'JSON', image: '图片', video: '视频', audio: '音频', archive: '压缩包', file: '文件' };
export const formatDate = (value: string) => new Intl.DateTimeFormat('zh-CN', {
  month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
}).format(new Date(value));

export function sizeLabel(bytes: number) {
  if (bytes >= 1024 ** 2) return (bytes / 1024 ** 2).toFixed(1) + ' MB';
  if (bytes >= 1024) return (bytes / 1024).toFixed(1) + ' KB';
  return bytes + ' B';
}

export function optionsFor(file: Asset) {
  if (['text/plain', 'text/markdown'].includes(file.media_type) && file.size_bytes <= 4 * 1024 ** 2)
    return ['text.clean', 'document.extract'];
  if (file.name.toLowerCase().endsWith('.xlsx')) return ['table.xlsx_to_csv', 'table.workflow', 'document.extract'];
  if (file.kind === 'table') return ['table.workflow', 'table.profile'];
  if (file.kind === 'image') {
    const convertible = ['image/jpeg', 'image/png', 'image/webp', 'image/tiff', 'image/gif', 'image/bmp'].includes(file.media_type) &&
      (file.metadata.frames ?? 1) === 1 &&
      (file.metadata.width ?? 0) * (file.metadata.height ?? 0) <= 40000000;
    return convertible ? ['image.ocr', 'image.convert'] : ['image.ocr'];
  }
  if (['video', 'audio'].includes(file.kind)) return ['media.transcribe'];
  return ['document', 'text', 'json'].includes(file.kind) ? ['document.extract'] : [];
}

export function canTrain(file: Asset) {
  if (file.size_bytes > 32 * 1024 ** 2) return false;
  if (['text/plain', 'text/markdown'].includes(file.media_type)) return true;
  const columns = file.metadata.columns ?? [];
  const rows = file.metadata.rows ?? 0;
  return ['text/csv', 'text/tab-separated-values', 'application/x-ndjson', 'application/vnd.apache.parquet'].includes(file.media_type) &&
    rows > 0 && rows <= 10000 && columns.filter(name => name && name.length <= 200).length >= 2 &&
    new Set(columns.map(name => name.toLowerCase())).size === columns.length;
}

export function canIndex(file: Asset) {
  return file.kind === 'text' && file.size_bytes <= 4 * 1024 ** 2;
}
