import type { Workspace } from './api';
import type { Task } from './factory';

export type Visit = { id: string; at: number };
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
    return data.slice(-120).filter((item) => typeof item?.id === 'string' && Number.isSafeInteger(item.at) && recent(item.at, now));
  } catch {
    return [];
  }
}

function save(key: string, visits: Visit[]) {
  try {
    localStorage.setItem(key, JSON.stringify(visits.slice(-120)));
    return true;
  } catch {
    return false;
  }
}

export function recordOpen(key: string, id: string, now = Date.now()) {
  const visits = recentOpens(key, now);
  const last = visits.at(-1);
  if (last?.id === id && now - last.at < 2000) return;
  const visit = { id, at: now };
  if (!save(key, [...visits, visit])) return visit;
}

export type UsageSnapshot = { username: string; visits: Visit[]; now: number };
export type ToolUsage = ReturnType<typeof createUsage>;

export function createUsage(
  username: string,
  key: string,
  catalog: ReadonlySet<string>,
  request: (visits?: Visit[]) => Promise<UsageSnapshot>,
  canRead = true,
  canWrite = true,
) {
  // The v1 browser history doubles as the outbox. Never re-upload the server snapshot.
  const cacheKey = key + ':synced';
  let memory: Visit[] = [];
  let clockOffset: number | undefined;
  let inFlight: Promise<UsageSnapshot> | undefined;

  function pending() {
    return [...recentOpens(key), ...memory].filter(v => catalog.has(v.id)).slice(-120);
  }

  async function exchange(visits?: Visit[]) {
    const snapshot = await request(visits);
    if (snapshot.username !== username) throw new Error('账号已切换');
    clockOffset = snapshot.now - Date.now();
    save(cacheKey, snapshot.visits);
    return snapshot;
  }

  const empty = (): UsageSnapshot => ({ username, visits: [], now: Date.now() });
  async function sync() {
    if (!canRead) {
      save(cacheKey, []);
      return empty();
    }
    try {
      if (!canWrite) return await exchange();
      // Calibrate before the first upload, including opens from an older browser version.
      let state = clockOffset === undefined || !pending().length ? await exchange() : undefined;
      const batch = pending();
      if (batch.length) {
        const offset = clockOffset ?? 0;
        const now = Date.now() + offset;
        // Keep original millisecond keys for retries and migration on clocks that agree.
        state = await exchange(batch.map(({ id, at }) => ({
          id, at: Math.abs(offset) > 2000 ? at + offset : Math.min(at, now),
        })));
        // An open in another tab may have arrived while the request was in progress.
        const remaining = (v: Visit) => catalog.has(v.id) && !batch.some(sent => sent.id === v.id && sent.at === v.at);
        save(key, recentOpens(key).filter(remaining));
        memory = memory.filter(remaining);
      }
      return state ?? await exchange();
    } catch (error) {
      if (error && typeof error === 'object' && 'status' in error && [401,403,404].includes(Number(error.status))) {
        save(cacheKey, []);
        return empty();
      }
      const now = Date.now() + (clockOffset ?? 0);
      const unsent = pending().map(({ id, at }) => ({ id, at: at + (clockOffset ?? 0) }));
      return { username, visits: [...recentOpens(cacheKey, now), ...unsent].slice(-120), now };
    }
  }

  function refresh(): Promise<UsageSnapshot> {
    if (inFlight) return inFlight;
    inFlight = sync().finally(() => { inFlight = undefined; });
    return inFlight;
  }

  async function open(id: string) {
    if (!canWrite || !catalog.has(id)) return;
    if (!canRead) {
      // Write-only authorization does not permit replaying a locally cached history.
      try { await request([{ id, at: Date.now() }]); } catch { /* No local retention for this scope. */ }
      return;
    }
    const unsaved = recordOpen(key, id);
    if (unsaved) memory = [...memory.slice(-119), unsaved];
    if (inFlight) await inFlight;
    if (pending().length) await refresh();
  }

  return { key: key + ':' + Number(canRead) + Number(canWrite), refresh, open };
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
