import { queryOptions } from '@tanstack/react-query';
import { api, jsonRequest, post, type State } from '../api';

export type Params = {
  field?: string;
  trim?: boolean;
  lower?: boolean;
  email?: boolean;
  drop_empty?: boolean;
  keep?: 'latest' | 'earliest';
  order_by?: string;
  tie_break?: string;
  group_by?: string;
  min_rows?: number;
  blank_missing?: boolean;
};

export type Block = {
  id: string;
  type: 'rules' | 'metrics' | 'table' | 'diff' | 'bar' | 'quality' | 'downloads' | 'filter';
  title: string;
  ref?: 'source' | 'dataset' | 'removed' | 'changes' | 'reasons';
  fields?: string[];
  dimension?: string;
  measure?: string;
  target?: string;
  span?: 'half' | 'full';
};

export type View = {
  filters?: Record<string, { column: string; value: string | null }>;
  sorts?: Record<string, { column: string; desc: boolean }>;
  order?: string[];
  charts?: Record<string, string>;
};

export type Delivery = { label: string; url: string; role: string };
type Run = { id: string; status: State; error: string | null; rows: number | null };
export type Report = {
  quality_status: 'passed' | 'failed';
  input_rows: number;
  output_rows: number;
  changed_cells?: number;
  original_nonempty?: number;
  checks: { label: string; actual: string; passed: boolean }[];
  reasons: Record<string, number>;
  steps: { label: string; rows: number }[];
  examples?: string[];
};
export type Task = { id: string; title: string; dataset_version_id: string | null };
export type Workbench = Task & {
  asset_id: string;
  asset_name: string;
  columns: string[];
  revision: number;
  stage: string;
  busy: boolean;
  error: string | null;
  question: string | null;
  options: string[];
  model: string | null;
  spec: { blocks: Block[] };
  params: Params;
  view: View;
  messages: { role: string; text: string }[];
  history: {
    revision: number;
    title: string;
    params: Params;
    run_id: string | null;
    status: string;
    downloads: Delivery[];
  }[];
  trial: Run | null;
  full: Run | null;
  total: number | null;
  report: Report | null;
  downloads: Delivery[];
  plan_id: string | null;
};

export type Revision = { params: Params } | { message: string } | { restore: number };
export type Change =
  | { action: 'create'; body: { message: string; asset_id?: string; dataset_version_id?: string } }
  | { action: 'copy'; body: { asset_id: string; mapping?: Record<string, string> } }
  | { action: 'revisions'; body: Revision & { revision: number } }
  | { action: 'approve'; body: { revision: number; trial_id: string; confirm_execution: true; again?: boolean } }
  | { action: 'retry'; body: { revision: number } }
  | { action: 'view'; body: { revision: number; view: View } };

export async function update(path: string, change: Change) {
  const url = change.action === 'create' ? path : path + '/' + change.action;
  if (change.action === 'view') return api<{ id: string }>(url, jsonRequest('PATCH', change.body));

  // Retain only a request fingerprint and its key so an interrupted POST can be retried after reload.
  const request = post(change.body);
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(url + request.body));
  const intent = 'dataops.workbench.' + Array.from(new Uint8Array(hash)).join('.');
  const key = sessionStorage.getItem(intent) ?? crypto.randomUUID();
  sessionStorage.setItem(intent, key);
  const headers = new Headers(request.headers);
  headers.set('Idempotency-Key', key);
  const result = await api<{ id: string }>(url, { ...request, headers });
  sessionStorage.removeItem(intent);
  return result;
}

export function pending(board: Workbench) {
  return board.busy || [board.full, board.trial].some(run => run?.status === 'queued' || run?.status === 'running');
}

export function execution(board: Workbench): Change | undefined {
  if (pending(board) || board.report?.quality_status === 'failed') return;
  const revision = board.revision;
  const run = board.full ?? board.trial;
  if (board.error || run?.status === 'failed' || board.trial?.status === 'cancelled') {
    return { action: 'retry', body: { revision } };
  }
  if (board.question || board.trial?.status !== 'succeeded') return;
  // Cancelled full runs have no report. The server rechecks the original successful trial on approval.
  if (board.full?.status !== 'cancelled' && board.report?.quality_status !== 'passed') return;
  return { action: 'approve', body: {
    revision, trial_id: board.trial.id, confirm_execution: true, ...(board.full && { again: true }),
  } };
}

// A poll for an older set of rules can return after a revision's refresh.
export function acceptSnapshot(previous: unknown, incoming: unknown) {
  const prior = previous as Workbench | undefined;
  const next = incoming as Workbench;
  return prior && prior.revision > next.revision ? prior : next;
}

export type Rows = { columns: string[]; rows: unknown[][]; total: number };
export const pageSize = 50;
export function pageOptions(path: string, board: Workbench, block: Block, offset: number) {
  const filter = board.view.filters?.[block.id];
  const sort = board.view.sorts?.[block.id];
  const run = board.full?.id ?? board.trial?.id;
  const query = new URLSearchParams({ offset: String(offset), limit: String(pageSize), revision: String(board.revision) });
  if (run) query.set('run_id', run);
  if (filter) {
    query.set('column', filter.column);
    if (filter.value !== null) query.set('value', filter.value);
  }
  if (sort) {
    query.set('sort', sort.column);
    query.set('desc', String(sort.desc));
  }
  const url = path + '/data/' + block.ref + '?' + query;
  return queryOptions({
    queryKey: ['workbench-page', board.asset_id, url],
    queryFn: ({ signal }) => api<Rows>(url, { signal }),
    gcTime: 0,
  });
}
