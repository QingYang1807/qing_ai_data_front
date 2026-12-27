import { api, apiRoot, post, ApiError } from './api';
import { later, matchesReply, sameClock } from './iam-model';
import type {
  Capability,
  Change,
  Effective,
  IamClock,
  Membership,
  Preview,
  Receipt,
  RuleChange,
  Subject,
  Target,
} from './iam-model';

export type Page<T> = { clock: IamClock; items: T[]; cursor?: string };
export type MyPermissions = { version: number; allowed: string[]; clock: IamClock; recheck_at?: string };
export type GrantDraft = { base: IamClock; request_seq: number; targets: Target[]; changes: Change[] };
export type Evidence = {
  items: { id: string; display: string }[];
  ready: boolean;
  conflict?: boolean;
  input_schema?: Record<string, unknown> | null;
  output_schema?: Record<string, unknown> | null;
};

export function iamPath(workspaceId: string) {
  return '/workspaces/' + encodeURIComponent(workspaceId) + '/iam';
}
export function iamWrite<T>(path: string, body: unknown, idempotencyKey = crypto.randomUUID() as string) {
  const req = post(body);
  const headers = new Headers(req.headers);
  headers.set('Idempotency-Key', idempotencyKey);
  return api<T>(path, { ...req, headers });
}
export function commitPreview(path: string, preview: Preview, reason: string, idempotencyKey: string) {
  return iamWrite<Receipt>(
    path + '/commit',
    {
      preview_id: preview.preview_id,
      base: preview.base,
      draft_digest: preview.draft_digest,
      reason,
      acknowledged_members: preview.members_affected,
    },
    idempotencyKey,
  );
}
export function previewGrants(path: string, draft: GrantDraft, signal?: AbortSignal) {
  return api<Preview>(path + '/preview', { ...post(draft), signal });
}
export async function resolveGrants(path: string, input: GrantDraft, signal: AbortSignal) {
  if (input.changes.length) {
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(resolve, 150);
      signal.addEventListener(
        'abort',
        () => {
          clearTimeout(timer);
          reject(signal.reason);
        },
        { once: true },
      );
    });
  }
  signal.throwIfAborted();
  const result = input.changes.length
    ? await previewGrants(path, input, signal)
    : await api<Effective>(path + '/effective', { ...post(input), signal });
  signal.throwIfAborted();
  if (!matchesReply(result, input.base, input.request_seq, input.targets)) {
    throw new ApiError(409, '返回的策略版本或授权范围已变化，请刷新后重试。');
  }
  if (
    input.changes.length &&
    (!hasPreview(result) ||
      !result.draft_digest ||
      !result.rows.every((row) => row.draft) ||
      !(Date.parse(result.expires) > Date.now()))
  ) {
    throw new ApiError(409, '授权预览无效或已过期，需重新计算。');
  }
  return result;
}
export function hasPreview(r: Effective | undefined): r is Preview {
  return !!r && 'preview_id' in r && typeof r.preview_id === 'string';
}
function requireClock(actual: IamClock, expected: IamClock) {
  if (!sameClock(actual, expected)) throw new ApiError(409, '权限或成员已更新，请重新加载。');
}
async function allPages<T>(path: string, expected: IamClock, signal: AbortSignal): Promise<Page<T>> {
  const items: T[] = [];
  const seen = new Set<string>();
  let cursor = '';
  do {
    if (seen.has(cursor)) throw new ApiError(502, '目录游标重复，请刷新后重试。');
    seen.add(cursor);
    const url = path + '?limit=1000' + (cursor ? '&cursor=' + encodeURIComponent(cursor) : '');
    const page = await api<Page<T>>(url, { signal });
    requireClock(page.clock, expected);
    items.push(...page.items);
    cursor = page.cursor ?? '';
  } while (cursor);
  return { items, clock: expected };
}
export async function fetchDirectory(path: string, signal: AbortSignal) {
  const me = await api<MyPermissions>(path + '/me', { signal });
  if (
    !['iam.registry.read', 'iam.principals.read', 'iam.grants.read', 'iam.membership.read', 'iam.grants.explain'].every(
      (key) => me.allowed.includes(key),
    )
  ) {
    throw new ApiError(403, '当前账号没有查看授权矩阵所需的权限。');
  }
  const [catalog, people] = await Promise.all([
    allPages<Capability>(path + '/catalog', me.clock, signal),
    allPages<Subject>(path + '/principals', me.clock, signal),
  ]);
  return { me, catalog, people };
}
export function addedRoleRules(path: string, base: IamClock, roles: string[], signal: AbortSignal) {
  return Promise.all(
    roles.map(async (id) => {
      const rows = await api<Page<RuleChange>>(path + '/rules?role_id=' + encodeURIComponent(id), { signal });
      requireClock(rows.clock, base);
      return rows.items;
    }),
  ).then((groups) => groups.flat());
}
export async function fetchSubject(
  path: string,
  base: IamClock,
  kind: 'role' | 'user',
  id: string,
  signal: AbortSignal,
) {
  const suffix = '?' + kind + '_id=' + encodeURIComponent(id);
  const [membership, rules] = await Promise.all([
    api<Page<Membership>>(path + '/memberships' + suffix, { signal }),
    api<Page<RuleChange>>(path + '/rules' + suffix, { signal }),
  ]);
  requireClock(membership.clock, base);
  requireClock(rules.clock, base);
  return { membership: membership.items, rules: rules.items };
}

// Only versions cross this channel. On a broken stream, read the actor's current
// permissions from the API instead of relying on a stale subscription.
export function subscribePermissions(
  path: string,
  base: IamClock,
  canSubscribe: boolean,
  changed: (clock: IamClock | null) => void,
) {
  let stream: EventSource | undefined;
  let stopped = false;
  let checking = false;
  const controller = new AbortController();
  async function check() {
    if (stopped || checking) return;
    checking = true;
    try {
      const current = await api<MyPermissions>(path + '/me', { signal: controller.signal });
      if (!stopped && later(current.clock, base)) changed(current.clock);
    } catch {
      if (!stopped) changed(null);
    } finally {
      checking = false;
    }
  }
  if (canSubscribe && 'EventSource' in window) {
    const source = new EventSource(apiRoot + path + '/events');
    stream = source;
    source.onmessage = (event) => {
      try {
        const message = JSON.parse(event.data);
        if (later(message.clock, base)) void check();
      } catch {
        void check();
      }
    };
    // The API deliberately closes each short event stream. EventSource reconnects
    // with the last event id. Poll only on a terminal error or the fallback timer.
    source.onerror = () => {
      if (source.readyState === EventSource.CLOSED) void check();
    };
  }
  const timer = window.setInterval(check, 15000);
  window.addEventListener('focus', check);
  return () => {
    stopped = true;
    stream?.close();
    controller.abort();
    window.clearInterval(timer);
    window.removeEventListener('focus', check);
  };
}
