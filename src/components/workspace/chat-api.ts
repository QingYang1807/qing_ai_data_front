import { api, post } from './api';
import type { Task } from './factory';
import type { ConsoleView } from './navigation';

export type Conversation = { id: string; title: string; updated_at: string; archived: boolean };
export type Options = {
  memory: boolean;
  mcp: string[];
  knowledge: boolean;
  asset_id: string | null;
  additional_inputs?: { asset_id: string; dataset_version_id?: string }[];
  dataset_version_id?: string | null;
  workbench_id?: string | null;
};
export type DataSource = { asset_id?: string; dataset?: string; version?: string; workbench_id?: string };
export type DataItem = DataSource & {
  name: string;
  detail: string;
  view?: ConsoleView;
  operator?: string;
  job?: string;
  run?: string;
};
export type DataPanel =
  | { kind: 'list'; title: string; items: DataItem[]; total?: number }
  | { kind: 'table'; title: string; columns: string[]; rows: unknown[][] }
  | { kind: 'action'; title: string }
  | (DataSource & { kind: 'workbench'; title: string; workbench_id: string; asset_id: string })
  | (DataSource & { kind: 'operator'; title: string; asset_id: string; operator: string; params: Record<string, unknown> });
export type ActionState = {
  title: string;
  action: 'workflow' | 'automation' | 'update' | 'pause' | 'resume' | 'run' | 'inspect';
  confirmed: boolean;
  inputs: { key: string; name: string; asset_id: string; version?: string }[];
  nodes: {
    id: string;
    operator: string;
    title: string;
    inputs: Record<string, string>;
    params: Record<string, unknown>;
    status?: string;
    error?: string;
  }[];
  run_id?: string;
  status?: string;
  outputs: { name: string; asset_id: string; kind: string; rows?: number; truncated?: boolean }[];
  schedule?: { name: string; trigger: 'interval' | 'upload'; interval_minutes: number | null; prefix: string };
  rule?: {
    name: string;
    enabled: boolean;
    next_run_at: string | null;
    run_count: number;
    last_error: string | null;
    history: {
      status: string;
      trigger: string;
      asset_name: string;
      run_id: string | null;
      created_at: string;
      error: string | null;
    }[];
  };
};
export type Exchange = {
  id: string;
  message: string;
  answer: string;
  status: 'running' | 'done' | 'failed' | 'stopped';
  model: string | null;
  error: string | null;
  created_at: string;
  options: Options;
  context: {
    recent?: number;
    recipes?: number;
    older?: number;
    memory_ids?: string[];
    panels?: DataPanel[];
    dataset?: string;
    source?: DataSource;
  };
  trace: { name: string; arguments?: string; result?: string }[];
  sources: Task['sources'];
  task: Task | null;
};
export type Transcript = Conversation & { items: Exchange[]; before: string | null };
export type Note = { id?: string; kind: 'preference' | 'correction' | 'example'; text: string };

export function agentModel(workspace: string) {
  return {
    queryKey: [workspace, 'agent-model'],
    queryFn: () =>
      api<{ available: boolean; model: string | null; provider: string | null }>('/workspaces/' + workspace + '/agent'),
  };
}

export function importTask(workspace: string, task: string) {
  return api<Conversation>('/workspaces/' + workspace + '/chat/import/' + encodeURIComponent(task), post());
}

export function askChat(
  workspace: string,
  key: string,
  body: Partial<Options> & { message: string; chat_id?: string },
) {
  const init = post(body);
  const headers = new Headers(init.headers);
  headers.set('Idempotency-Key', key);
  return api<Conversation>('/workspaces/' + workspace + '/chat/messages', { ...init, headers });
}
