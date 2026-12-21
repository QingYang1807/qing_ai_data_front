import { api, post } from './api';
import type { Task } from './factory';

export type Conversation = { id: string; title: string; updated_at: string; archived: boolean };
export type Options = { memory: boolean; mcp: string[]; knowledge: boolean; asset_id: string | null };
export type Exchange = {
  id: string;
  message: string;
  answer: string;
  status: 'running' | 'done' | 'failed' | 'stopped';
  model: string | null;
  error: string | null;
  created_at: string;
  options: Options;
  context: { recent?: number; recipes?: number; older?: number; memory_ids?: string[] };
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
