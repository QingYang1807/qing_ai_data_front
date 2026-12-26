import type { Workspace } from './api';
import type { Task } from './factory';

type Visit = { id: string; at: number };
const day = 86_400_000;
const defaults = ['video', 'table.workflow', 'image.ocr', 'document.extract', '/subtitles', 'chatbi', 'assets', 'knowledge'];

export function usageKey(username: string, workspace: Workspace) {
  return 'dataops:home:v1:' + JSON.stringify([username, workspace.tenant_id, workspace.id]);
}

function recent(at: number, now: number) {
  return Number.isFinite(at) && at <= now && now - at < 30 * day;
}

export function recentOpens(key: string, now = Date.now()): Visit[] {
  try {
    const data = JSON.parse(localStorage.getItem(key) ?? '[]');
    if (!Array.isArray(data)) return [];
    return data.slice(-120).filter((item) => typeof item?.id === 'string' && recent(item.at, now));
  } catch {
    return [];
  }
}

export function recordOpen(key: string, id: string, now = Date.now()) {
  const visits = recentOpens(key, now);
  const last = visits.at(-1);
  if (last?.id === id && now - last.at < 2000) return;
  try {
    localStorage.setItem(key, JSON.stringify([...visits.slice(-119), { id, at: now }]));
  } catch {
    // Storage can be disabled. Account task history still works without it.
  }
}

export function rankTools(available: string[], visits: Visit[], tasks: Task[], now: number) {
  const allowed = new Set(available);
  const ids = [...new Set([...defaults, ...available])].filter((id) => allowed.has(id) && id !== 'factory' && id !== 'tools');
  const opens = new Map<string, number>();
  const runs = new Map<string, number>();
  function add(scores: Map<string, number>, id: string, at: number) {
    if (!allowed.has(id) || !recent(at, now)) return;
    const weight = 2 ** (-(now - at) / (14 * day));
    scores.set(id, (scores.get(id) ?? 0) + weight);
  }
  for (const visit of visits) add(opens, visit.id, visit.at);
  for (const task of tasks) {
    if (task.status !== 'succeeded' || task.client_id || task.automation_id) continue;
    for (const id of new Set(task.steps.map((step) => step.capability))) add(runs, id, Date.parse(task.created_at));
  }
  // Opening a recipe and completing it often describe the same use.
  const score = (id: string) => Math.max(opens.get(id) ?? 0, runs.get(id) ?? 0);
  return ids.sort((a, b) => score(b) - score(a)).slice(0, 6);
}
