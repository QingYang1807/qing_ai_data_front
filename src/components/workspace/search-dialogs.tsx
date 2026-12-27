import { useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Download, ExternalLink, Plus } from 'lucide-react';
import { api, apiRoot } from './api';
import { iamWrite } from './iam-api';
import { Modal, Problem } from './iam-dialogs';
import { formatTime } from './iam-model';
import { ProviderIcon } from './iam-icons';
import {
  externalDocs,
  format,
  groups,
  instancePath,
  outcomes,
  sources,
  toggle,
  type Directory,
  type Draft,
  type Instance,
  type Outcome,
  type Product,
  type Permission,
  type Route,
  type Receipt,
} from './search-model';

type Dialog = { close: () => void };
type Server = { path: string; data: Directory; permission: Permission };
type Form = Dialog & Server & { product: Product; draft: Draft; apply: (draft: Draft) => void };
type Saved = Dialog & Server & { instance: Instance; product: Product; reload: (message: string) => void };

export function AddService({ data, create, close }: Dialog & { data: Directory; create: (product: Product) => void }) {
  const [q, search] = useState('');
  const products = data.products.filter((p) =>
    (p.name + ' ' + p.id + ' ' + groups[p.family] + ' ' + p.provider).toLowerCase().includes(q.trim().toLowerCase()),
  );
  return (
    <Modal title="添加服务" close={close}>
      <p>从已登记的产品创建独立实例。配置、凭据、健康和授权分别管理，创建后默认停用。</p>
      <input
        className="iam-text"
        type="search"
        aria-label="搜索可添加产品"
        value={q}
        placeholder="输入产品、服务商或能力"
        onChange={(e) => search(e.target.value)}
      />
      {!products.length && <p>没有可配置的产品。</p>}
      {products.map((p) => (
        <button className="iam-history-row" key={p.id} data-qy-action="A-add.picker" onClick={() => create(p)}>
          <ProviderIcon name={p.provider} size={30} />
          <span className="ss-grow">
            <strong>{p.name}</strong>
            <small>
              {groups[p.family]} · {p.id} · {p.adapter ? '可配置' : '待开通'}
            </small>
          </span>
          <Plus size={20} />
        </button>
      ))}
    </Modal>
  );
}

export function Options({ product, draft, data, close, apply, permission }: Form) {
  const [alias, rename] = useState(draft.alias);
  const [cfg, change] = useState(draft.config);
  const [text, edit] = useState(cfg.domains.join('\n'));
  const canConfig = permission('search.product.configure') || !draft.id;
  const canRoute = permission('search.route.configure') || !draft.id;
  const allowUpdate = permission('search.provider.update') || !draft.id;
  const domains = text
    .split(/[\n,，]/)
    .map((s) => s.trim())
    .filter(Boolean);
  return (
    <Modal title={draft.id ? '实例与产品参数' : '创建 ' + product.name + ' 实例'} close={close} wide>
      <p>{product.note}</p>
      <div className="iam-formgrid">
        <label className="iam-field">
          实例别名
          <input maxLength={80} disabled={!allowUpdate} value={alias} onChange={(e) => rename(e.target.value)} />
        </label>
        <label className="iam-field">
          产品版本
          <select
            value={cfg.variant}
            disabled={!canConfig}
            onChange={(e) => change({ ...cfg, variant: e.target.value })}
          >
            {product.variants.map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </label>
        <label className="iam-field">
          区域
          <select value={cfg.region} disabled={!canConfig} onChange={(e) => change({ ...cfg, region: e.target.value })}>
            {['default', 'global', 'mainland_china', 'cn', 'CN', 'global_auto'].map((region) => (
              <option key={region} value={region}>
                {region}
              </option>
            ))}
          </select>
        </label>
        <label className="iam-field">
          并发数（1–20）
          <input
            type="number"
            min="1"
            max="20"
            disabled={!canRoute}
            value={cfg.concurrency}
            onChange={(e) => change({ ...cfg, concurrency: Number(e.target.value) })}
          />
        </label>
        <label className="iam-field">
          每秒请求数（1–100）
          <input
            type="number"
            min="1"
            max="100"
            disabled={!canRoute}
            value={cfg.qps}
            onChange={(e) => change({ ...cfg, qps: Number(e.target.value) })}
          />
        </label>
        <label className="iam-field">
          余量预警阈值（{product.unit}）
          <input
            type="number"
            min="0"
            max={1e12}
            data-qy-action="A-balance.alerts"
            disabled={!permission('search.quota.alert')}
            value={cfg.threshold}
            onChange={(e) => change({ ...cfg, threshold: Number(e.target.value) })}
          />
        </label>
      </div>
      {!!product.platforms.length && (
        <>
          <h3>允许的平台</h3>
          <div className="iam-pair">
            {product.platforms.map((p) => (
              <label key={p} className="iam-checkline">
                <input
                  type="checkbox"
                  checked={cfg.platforms.includes(p)}
                  disabled={!canConfig}
                  onChange={(e) => change({ ...cfg, platforms: toggle(cfg.platforms, p, e.target.checked) })}
                />
                {data.platforms[p] ?? p}
              </label>
            ))}
          </div>
        </>
      )}
      <label className="iam-field">
        允许的域名或路径，每行一项
        <textarea value={text} disabled={!canConfig} onChange={(e) => edit(e.target.value)} maxLength={6000} />
      </label>
      <div className="iam-pair">
        {(['timeout', 'throttled'] as const).map((item, i) => (
          <label key={item} className="iam-checkline">
            <input
              type="checkbox"
              disabled={!canRoute}
              checked={cfg.fallback.includes(item)}
              data-qy-action={'A-limits.' + item}
              onChange={(e) => change({ ...cfg, fallback: toggle(cfg.fallback, item, e.target.checked) })}
            />
            {i ? '限流时切换' : '超时切换'}
          </label>
        ))}
      </div>
      <footer className="iam-footer">
        <button className="iam-outline" onClick={close}>
          取消
        </button>
        <button
          className="iam-primary"
          disabled={!alias.trim() || domains.length > 50}
          onClick={() => apply({ ...draft, alias: alias.trim(), config: { ...cfg, domains } })}
        >
          应用到草稿
        </button>
      </footer>
    </Modal>
  );
}

export function Credentials({ product, draft, data, close, apply, permission }: Form) {
  const instance = data.instances.find((i) => i.id === draft.id);
  const [input, write] = useState<Record<string, string>>({});
  const [bind, link] = useState('');
  const [confirmed, confirm] = useState(false);
  const canWrite = permission(instance?.configured ? 'search.credentials.rotate' : 'search.credentials.create');
  const canBind = permission('search.credentials.bind');
  const candidates = data.instances.filter(
    (i) =>
      i.id !== draft.id && i.product === product.id && i.configured && i.actions.includes('search.credentials.bind'),
  );
  const some = Object.values(input).some((v) => v.trim());
  const complete = product.fields.every((f) => input[f.key]?.trim());
  const invalid = bind ? !confirmed : some && !complete;
  function submit() {
    if (invalid) return;
    apply({
      ...draft,
      credentials: !bind && complete ? input : undefined,
      bind: bind || undefined,
      clear: false,
      enabled: bind || complete ? false : draft.enabled,
    });
  }
  return (
    <Modal title={instance?.configured ? '更换凭据' : '配置凭据'} close={close}>
      <p>
        只写入 {draft.alias} 的 {product.name} 凭据。留空沿用已保存的值。更换后需要重新验证，实例将停用。
      </p>
      {!!instance?.credential_ref && permission('search.credentials.status') && (
        <p>当前凭据版本编号 · {instance.credential_ref}</p>
      )}
      {canBind && !!candidates.length && (
        <label className="iam-field">
          关联同一产品的凭据
          <select
            data-qy-action="A-key.bind"
            value={bind}
            onChange={(e) => {
              link(e.target.value);
              write({});
              confirm(false);
            }}
          >
            <option value="">独立配置</option>
            {candidates.map((i) => (
              <option key={i.id} value={i.id}>
                {i.alias} · 版本 {i.version}
              </option>
            ))}
          </select>
        </label>
      )}
      {bind ? (
        <label className="iam-checkline">
          <input type="checkbox" checked={confirmed} onChange={(e) => confirm(e.target.checked)} />
          我确认关联所选凭据，并已核对授权和共享消耗。
        </label>
      ) : (
        canWrite &&
        product.fields.map((field) => (
          <label className="iam-field" key={field.key}>
            {field.label}
            <input
              type="password"
              spellCheck={false}
              autoComplete="new-password"
              autoCapitalize="off"
              value={input[field.key] ?? ''}
              onChange={(e) => write({ ...input, [field.key]: e.target.value })}
              placeholder={instance?.configured ? '留空保持不变' : '输入新凭据'}
            />
          </label>
        ))
      )}
      {some && !complete && <p className="iam-warning">请同时填写这项产品需要的全部凭据。</p>}
      <footer className="iam-footer">
        <button className="iam-outline" onClick={close}>
          取消
        </button>
        <button
          className="iam-primary"
          disabled={invalid}
          data-qy-action={bind ? 'A-key.bind' : instance?.configured ? 'A-replace.rotate' : 'A-key.create'}
          onClick={submit}
        >
          应用到草稿
        </button>
      </footer>
    </Modal>
  );
}
export function Quota({
  path,
  product,
  instance,
  close,
  permission,
  reload,
  usage,
  alerts,
}: Saved & { usage: () => void; alerts: () => void }) {
  const { quota } = instance;
  const [remaining, edit] = useState('');
  const [confirmSync, ask] = useState(false);
  const [expired, markExpired] = useState(false);
  const [expires, until] = useState('');
  const [reason, justify] = useState('');
  const [busy, submit] = useState(false);
  const [error, fail] = useState<unknown>();
  const valid =
    remaining !== '' &&
    Number.isInteger(Number(remaining)) &&
    Number(remaining) >= 0 &&
    Number(remaining) <= 1e12 &&
    !!reason.trim();
  const sync = async () => {
    if (busy || !confirmSync || !permission('search.quota.sync') || !product.quota_sync || !instance.configured) return;
    submit(true);
    fail(undefined);
    try {
      const { quota } = await iamWrite<Pick<Instance, 'quota'>>(instancePath(path, instance.id) + '/quota/sync', {
        version: instance.version,
        confirm_charge: true,
      });
      if (quota?.source !== 'official') throw new Error('服务商未返回官方余量，请稍后重试。');
      reload('已同步官方余量 · ' + format(quota.remaining) + ' ' + quota.unit);
    } catch (e) {
      markExpired(true);
      fail(e);
    } finally {
      ask(false);
      submit(false);
    }
  };
  const submitChange = async () => {
    if (busy || !valid) return;
    submit(true);
    fail(undefined);
    try {
      const result = await iamWrite<Receipt>(instancePath(path, instance.id) + '/quota', {
        version: instance.version,
        remaining: Number(remaining),
        unit: product.unit,
        reason: reason.trim(),
        ...(expires ? { expires_at: new Date(expires).toISOString() } : {}),
      });
      reload('余量已经校准。追踪号 ' + result.trace_id);
    } catch (e) {
      fail(e);
    } finally {
      submit(false);
    }
  };
  return (
    <Modal title={instance.alias + ' · 资源包余量'} close={close} busy={busy}>
      <div className="iam-details">
        <strong>
          {format(quota?.remaining)} {quota?.unit ?? product.unit} · {sources[quota?.source ?? 'unknown'] ?? '来源未知'}
        </strong>
        <p>
          上次校准 {quota?.as_of ? formatTime(quota.as_of) : '暂无记录'} · 到期日{' '}
          {quota?.expires_at ? formatTime(quota.expires_at) : '未提供'}
        </p>
        <p>
          预警阈值 {format(instance.config.threshold)} {product.unit}
        </p>
      </div>
      <p>手工基数和本地估算可能与服务商账单不同。未知余量不会当作零处理。</p>
      {expired && <p className="iam-warning">同步未成功，保留的上次余量可能已过期。</p>}
      <Problem error={error} />
      <div className="iam-pair">
        {permission('search.quota.sync') && (
          <button className="iam-outline" data-qy-action="A-balance.sync" disabled={busy || !product.quota_sync || !instance.configured} onClick={() => ask(true)}>
            {!product.quota_sync ? '此产品未提供官方同步' : !instance.configured ? '配置密钥后同步' : '同步官方余量'}
          </button>
        )}
        {permission('search.usage.view', 'search.logs.read') && (
          <button className="iam-outline" data-qy-action="A-balance.usage" disabled={busy} onClick={usage}>
            查看用量流水
          </button>
        )}
        {permission('search.quota.alert') && (
          <button className="iam-outline" data-qy-action="A-balance.alerts" disabled={busy} onClick={alerts}>
            设置预警
          </button>
        )}
      </div>
      {confirmSync && (
        <section>
          <p>以「{instance.alias}」版本 {instance.version} 连接服务商，成功后将以官方数据更新余量，可能产生费用。</p>
          <footer className="iam-footer">
            <button className="iam-outline" disabled={busy} onClick={() => ask(false)}>取消</button>
            <button className="iam-primary" disabled={busy} onClick={() => void sync()}>确认同步</button>
          </footer>
        </section>
      )}
      {!confirmSync && permission('search.quota.adjust') && (
        <>
          <div className="iam-formgrid">
            <label className="iam-field">
              当前可用余量（{product.unit}）
              <input type="number" min="0" max={1e12} value={remaining} onChange={(e) => edit(e.target.value)} />
            </label>
            <label className="iam-field">
              到期日（可选）
              <input type="datetime-local" value={expires} onChange={(e) => until(e.target.value)} />
            </label>
          </div>
          <label className="iam-field">
            校准理由
            <textarea maxLength={200} value={reason} onChange={(e) => justify(e.target.value)} />
          </label>
          <footer className="iam-footer">
            <button
              className="iam-primary"
              data-qy-action="A-balance.adjust"
              disabled={busy || !valid}
              onClick={() => void submitChange()}
            >
              确认校准余量
            </button>
          </footer>
        </>
      )}
    </Modal>
  );
}

export function OutcomeDetail({ item }: { item: Outcome }) {
  return (
    <div className="iam-details">
      <strong>
        {outcomes[item.status] ?? item.status} · 版本 {item.before_version != null && item.after_version != null
          ? item.before_version + ' → ' + item.after_version
          : item.version}{item.kind !== 'audit' && ' · ' + item.duration_ms + ' ms'}
      </strong>
      <p>{item.kind === 'audit' && '操作人 '}{item.message}</p>
      {item.kind === 'audit' && item.reason && (
        <p>校准基数 {format(item.remaining)} {item.unit} · {item.as_of && formatTime(item.as_of)} · 理由 {item.reason}</p>
      )}
      <p>
        {formatTime(item.at)}　{item.sent ? '已发出请求' : '未外发'} · 计量 {format(item.usage)}
      </p>
      <small>追踪号 {item.trace_id}</small>
    </div>
  );
}

export function Logs({
  path,
  data,
  permission,
  close,
  instance,
  kind,
  metric,
}: Server & Dialog & { instance?: string; kind?: Outcome['kind']; metric?: 'today' | 'success' | 'latency' }) {
  const [target, select] = useState(instance ?? '');
  const [category, setKind] = useState(kind ?? '');
  const [onlyToday, limit] = useState(!!metric);
  const fromMetric = onlyToday && category === 'business' && metric;
  const [trace, search] = useState('');
  const [statusCode, filter] = useState('');
  const [traceId, submit] = useState('');
  const q = new URLSearchParams();
  if (target) q.set('instance', target);
  if (category) q.set('kind', category);
  if (onlyToday) q.set('today', 'true');
  if (fromMetric) q.set('metric', fromMetric);
  if (traceId) q.set('trace_id', traceId);
  if (statusCode) q.set('status', statusCode);
  const query = q.toString();
  const audit = category === 'audit';
  const logs = useQuery({
    queryKey: [path, 'logs', query],
    gcTime: 0,
    queryFn: ({ signal }) => api<{ items: Outcome[]; truncated: boolean }>(path + '/logs?' + query, { signal }),
  });
  return (
    <Modal title={audit ? '实例审计' : '调用日志'} close={close} wide>
      {fromMetric && (
        <p>仅统计今天（北京时间）当前可见服务中已发送的业务调用。{metric !== 'today' && '成功率与耗时只统计已结束且未撤销的请求。'}</p>
      )}
      <div className="iam-formgrid">
        <label className="iam-field">
          服务实例
          <select value={target} onChange={(e) => select(e.target.value)} disabled={audit}>
            <option value="">全部实例</option>
            {data.instances.map((i) => (
              <option key={i.id} value={i.id}>
                {i.alias}
              </option>
            ))}
          </select>
        </label>
        <label className="iam-field">
          记录类型
          <select value={category} disabled={audit} onChange={(e) => setKind(e.target.value)}>
            {audit ? (
              <option value="audit">实例审计</option>
            ) : (
              <>
                <option value="">全部调用</option>
                <option value="business">业务调用</option>
                <option value="test">连接测试</option>
              </>
            )}
          </select>
        </label>
      </div>
      {!audit && (
        <>
          <form
            className="iam-pair"
            onSubmit={(e) => {
              e.preventDefault();
              submit(trace.trim());
            }}
          >
            <input
              type="search"
              className="iam-text"
              placeholder="输入追踪号"
              value={trace}
              aria-label="追踪号"
              onChange={(e) => search(e.target.value)}
            />
            <button className="iam-outline">查询</button>
          </form>
          <div className="iam-pair">
            <label className="iam-checkline">
              <input type="checkbox" checked={onlyToday} onChange={(e) => limit(e.target.checked)} />
              只看今天
            </label>
            <select
              className="iam-text"
              aria-label="按状态筛选"
              value={statusCode}
              onChange={(e) => filter(e.target.value)}
            >
              <option value="">全部状态</option>
              {Object.entries(outcomes).map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
            {permission('search.logs.export') && (
              <a
                className="iam-outline"
                data-qy-action="A-log.export"
                download
                href={apiRoot + path + '/logs/export?' + query}
              >
                <Download size={16} />
                导出明细
              </a>
            )}
          </div>
        </>
      )}
      <Problem error={logs.error} retry={() => void logs.refetch()} />
      {logs.isLoading && <p>读取中…</p>}
      {logs.data?.truncated && <p>记录较多，只显示最近 500 条。请缩小筛选范围。</p>}
      {logs.data && !logs.data.items.length && <p>没有匹配的记录。</p>}
      {logs.data?.items.map((item, index) => (
        <section key={item.trace_id + index}>
          <h3>{data.instances.find((i) => i.id === item.instance)?.alias ?? item.product}</h3>
          <OutcomeDetail item={item} />
        </section>
      ))}
    </Modal>
  );
}

export function Docs({ product, close }: { product?: Product } & Dialog) {
  const href = externalDocs(product?.docs);
  return (
    <Modal title="搜索服务使用说明" close={close}>
      {product && (
        <>
          <h3>{product.name}</h3>
          <p>{product.note}</p>
        </>
      )}
      {href && (
        <a href={href} className="iam-link" rel="noopener noreferrer" target="_blank">
          查看服务商文档 <ExternalLink size={16} />
        </a>
      )}
      <p>
        按产品创建独立实例。填写凭据后保存，先做静态校验。经确认后再发起可能计费的真实探测。通过验证后按需启用。配置服务与授予调用权限分开进行。
      </p>
      <p>密钥只能写入。界面上的短编号指凭据版本，无法据此还原密钥。更换、清除和关联凭据后，应重新验证。</p>
      <p>
        今日调用为本工作区当天的业务尝试数，测试另计。成功率和平均耗时统计已结束的业务尝试，有效空结果属于技术成功。余量和可用性均以最近一次记录为准。
      </p>
      <p>自动切换仍会检查产品、渠道、权限和授权范围。无权限或未获准外发时不会尝试其他渠道。</p>
    </Modal>
  );
}

export function Probe({
  path,
  data,
  permission,
  close,
  instance,
  refresh,
}: Server & Dialog & { instance?: Instance; refresh: () => void }) {
  const batch = !instance;
  const scope = instance
    ? [instance]
    : data.instances.filter(
        (i) => i.actions.includes('search.provider.test_batch') && i.actions.includes('search.provider.test'),
      );
  const [selection, select] = useState<string[]>(scope.map((i) => i.id));
  const [mode, setMode] = useState<'static' | 'probe'>('static');
  const [platform, choose] = useState(instance?.config.platforms[0] ?? 'internet');
  const [input, edit] = useState('');
  const [ack, agree] = useState(false);
  const [running, work] = useState(false);
  const [results, record] = useState<Record<string, { outcome?: Outcome; error?: string; cancelled?: boolean }>>({});
  const cancel = useRef(false);
  const [stopping, stop] = useState(false);
  function supportsProbe(i: Instance) {
    const product = data.products.find((p) => p.id === i.product);
    return !!product?.adapter && product.family !== 'company' && i.config.platforms.length > 0;
  }
  const picked = scope.filter((i) => selection.includes(i.id) && (mode === 'static' || supportsProbe(i)));
  const platforms = Object.entries(data.platforms).filter(([id]) => picked.every((i) => i.config.platforms.includes(id)));
  const selectedPlatform = platforms.some(([id]) => id === platform) ? platform : platforms[0]?.[0];
  const failed = picked.filter((i) => {
    const item = results[i.id];
    return (
      item &&
      (item.cancelled || item.error || (item.outcome && !['valid', 'success', 'empty'].includes(item.outcome.status)))
    );
  });
  const disabled = running || !picked.length || (mode === 'probe' && (!selectedPlatform || !input.trim() || !ack));
  async function run(items: Instance[]) {
    if (disabled) return;
    cancel.current = false;
    stop(false);
    work(true);
    for (const item of items) {
      if (cancel.current) {
        record((r) => ({ ...r, [item.id]: { cancelled: true } }));
        continue;
      }
      try {
        const outcome = await iamWrite<Outcome>(instancePath(path, item.id) + '/test', {
          mode,
          version: item.version,
          batch,
          ...(mode === 'probe' ? { confirm_charge: true, platform: selectedPlatform, input: input.trim() } : {}),
        });
        record((r) => ({ ...r, [item.id]: { outcome } }));
      } catch (e) {
        record((r) => ({ ...r, [item.id]: { error: e instanceof Error ? e.message : '请求失败' } }));
      }
    }
    work(false);
    agree(false);
    refresh();
  }
  return (
    <Modal title={batch ? '批量测试' : '测试连接'} close={close} busy={running} wide={batch}>
      <p>只使用已保存的实例版本。静态校验不会发出外部请求，也无法证明真实连接可用。</p>
      <div className="iam-pair">
        <label className="iam-checkline">
          <input
            type="radio"
            checked={mode === 'static'}
            disabled={running}
            onChange={() => {
              setMode('static');
              agree(false);
            }}
          />
          静态校验
        </label>
        <label className="iam-checkline">
          <input type="radio" checked={mode === 'probe'} disabled={running || !scope.some(supportsProbe)} onChange={() => setMode('probe')} />
          真实探测
        </label>
      </div>
      {!scope.length && <p>尚无已保存实例。</p>}
      {scope.map((i) => {
        const result = results[i.id];
        return (
          <section key={i.id}>
            <label className="iam-checkline">
              {batch && (
                <input
                  type="checkbox"
                  disabled={running || (mode === 'probe' && !supportsProbe(i))}
                  checked={picked.includes(i)}
                  onChange={(e) => {
                    select(toggle(selection, i.id, e.target.checked));
                    agree(false);
                  }}
                />
              )}
              {i.alias} · {data.products.find((p) => p.id === i.product)?.name} · 版本 {i.version}
              {mode === 'probe' && !supportsProbe(i) && ' · 不支持通用探测'}
            </label>
            {result?.error && <p className="iam-warning">{result.error}</p>}
            {result?.cancelled && <p>未发出，已取消。</p>}
            {result?.outcome && (
              <div data-qy-action="A-batch.report">
                {permission('search.provider.probe_report') ? (
                  <OutcomeDetail item={result.outcome} />
                ) : (
                  <p>{outcomes[result.outcome.status] ?? result.outcome.status}</p>
                )}
              </div>
            )}
          </section>
        );
      })}
      {mode === 'probe' && (
        <>
          <label className="iam-field">
            测试平台
            <select
              value={selectedPlatform ?? ''}
              disabled={running || !platforms.length}
              onChange={(e) => {
                choose(e.target.value);
                agree(false);
              }}
            >
              {!platforms.length && <option value="">所选实例没有共同许可平台，请分批测试</option>}
              {platforms.map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label className="iam-field">
            公开测试词或已许可的网址
            <input
              maxLength={2000}
              disabled={running}
              value={input}
              onChange={(e) => {
                edit(e.target.value);
                agree(false);
              }}
            />
          </label>
          <label className="iam-checkline iam-warning">
            <input type="checkbox" disabled={running} checked={ack} onChange={(e) => agree(e.target.checked)} />
            我同意将测试输入发往所选的 {picked.length} 个服务实例，并确认可能消耗额度或产生费用。
          </label>
        </>
      )}
      <footer className="iam-footer">
        {running && batch && permission('search.provider.cancel_test') && (
          <button
            className="iam-outline"
            disabled={stopping}
            data-qy-action="A-batch.cancel"
            onClick={() => {
              cancel.current = true;
              stop(true);
            }}
          >
            停止未发出的测试
          </button>
        )}
        {batch && failed.length > 0 && (
          <button
            className="iam-outline"
            disabled={disabled}
            data-qy-action="A-batch.retry"
            onClick={() => void run(failed)}
          >
            重试失败项
          </button>
        )}
        <button
          className="iam-primary"
          data-qy-action={batch ? 'A-batch.submit' : 'A-test.probe'}
          disabled={disabled}
          onClick={() => void run(picked)}
        >
          {running ? '正在测试…' : mode === 'static' ? '开始静态校验' : '确认发起真实探测'}
        </button>
      </footer>
    </Modal>
  );
}

export function useRoute(
  path: string,
  product: Product,
  instance: Instance | undefined,
  platform: string,
  simulate: string,
  permission: Permission,
) {
  const family = product.family;
  return useQuery({
    queryKey: [path, 'route', family, instance?.id, instance?.version, platform, simulate],
    gcTime: 0,
    enabled: !!instance && permission('search.route.preview') && (!simulate || permission('search.route.test')),
    queryFn: () => iamWrite<Route>(path + '/route', { family, platform, ...(simulate ? { simulate } : {}) }),
  });
}

export function RouteDialog({
  path,
  data,
  product,
  instance,
  permission,
  close,
}: Server & Dialog & { product: Product; instance: Instance }) {
  const [platform, select] = useState(instance.config.platforms[0] ?? 'internet');
  const [reason, choose] = useState('');
  const route = useRoute(path, product, instance, platform, reason, permission);
  return (
    <Modal title="自动切换链" close={close}>
      <p>按当前账号、产品类型、平台和已保存的配置计算可用性。数字越小越优先，同优先级按实例编号升序排列。模拟不会外发请求。</p>
      <label className="iam-field">
        平台
        <select value={platform} onChange={(e) => select(e.target.value)}>
          {Object.entries(data.platforms).map(([id, label]) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </select>
      </label>
      {permission('search.route.test') && (
        <label className="iam-field">
          模拟异常
          <select data-qy-action="A-chain.simulate" value={reason} onChange={(e) => choose(e.target.value)}>
            <option value="">按当前状态</option>
            <option value="timeout">超时</option>
            <option value="throttled">限流</option>
            <option value="quota">余量耗尽</option>
          </select>
        </label>
      )}
      <Problem error={route.error} retry={() => void route.refetch()} />
      {route.isLoading && <p>正在获取路由…</p>}
      {route.data?.items.length === 0 && <p>该平台暂无已配置的同类实例。</p>}
      {route.data?.items.map((row) => (
        <div key={row.id} className="iam-details">
          <strong>
            {row.alias} · {row.eligible ? '可用' : '不可用'}
          </strong>
          <p>{row.reason}</p>
        </div>
      ))}
    </Modal>
  );
}
