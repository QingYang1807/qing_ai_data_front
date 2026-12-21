'use client';

import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Activity, ArrowRight, Database, Pause, Plus, RefreshCw, Save, Trash2, X } from 'lucide-react';
import { api, apiRoot, post, type Workspace } from './api';
import ChangeFeed from './change-feed';
import './live.css';

type Driver = { id: string; name: string; port: number; family: string };
type Source = { id: string; name: string; engine: string; fields: string[] };
type Plan = {
  op: string;
  group: string;
  field: string;
  where: string;
  value: string;
  compare: string;
  limit: number;
  question: string;
  order: string;
};
type Card = { name: string; id: string; plan: Plan; source: string; seconds: number; above: number | null };
type Catalog = { engines: Driver[]; sources: Source[]; cards: Card[]; admin: boolean };
type Result = {
  as_of: string;
  elapsed_ms: number;
  fields: string[];
  rows: Record<string, string | null>[];
  plan: Plan;
  query: string;
  error?: string;
  status?: number;
};
type View = { source: string; plan: Plan; seconds: number };
const initial: Plan = {
  op: 'count',
  group: '',
  field: '',
  where: '',
  value: '',
  compare: '=',
  limit: 30,
  question: '',
  order: 'highest',
};
const labels: Record<string, string> = {
  rows: '明细',
  count: '记录数',
  distinct: '去重计数',
  sum: '求和',
  avg: '平均值',
  max: '最大值',
  min: '最小值',
};
const blank = {
  host: '',
  port: 5432,
  engine: 'postgres',
  name: '',
  table: '',
  namespace: '',
  database: '',
  username: '',
  password: '',
  warehouse: '',
};
const time = (s: string) => new Date(s).toLocaleTimeString('zh-CN', { hour12: false });
const number = (n: number) => n.toLocaleString('zh-CN', { maximumFractionDigits: 6 });
const errorText = (e: unknown) => (e instanceof Error ? e.message : '连接失败，请重试。');

function Grid({ result }: { result: Result }) {
  return (
    <div className="lv-table">
      <table>
        <thead>
          <tr>
            {result.fields.map((f) => (
              <th key={f}>{f}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {result.rows.map((r, i) => (
            <tr key={i}>
              {result.fields.map((f) => (
                <td key={f}>{r[f] ?? '—'}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {!result.rows.length && <p>查询成功，当前条件没有记录。</p>}
    </div>
  );
}

function Connect({
  catalog,
  root,
  onClose,
  done,
}: {
  catalog: Catalog;
  root: string;
  onClose: () => void;
  done: (s: Source) => Promise<void>;
}) {
  const [form, set] = useState(blank);
  const [preview, show] = useState<Result>();
  const [busy, wait] = useState(false);
  const [error, fail] = useState('');
  const engine = catalog.engines.find((d) => d.id === form.engine)!;
  const cloud = ['snowflake', 'bigquery', 'databricks'].includes(engine.family);
  function update(fields: Partial<typeof blank>) {
    set({ ...form, ...fields });
    show(undefined);
    fail('');
  }
  async function test(save: boolean) {
    wait(true);
    fail('');
    try {
      if (save) {
        const result = await api<Source>(root + '/connections?save=true', post(form));
        set(blank);
        await done(result);
      } else show(await api<Result>(root + '/connections', post(form)));
    } catch (e) {
      fail(errorText(e));
    } finally {
      wait(false);
    }
  }
  function input(key: keyof typeof blank, label: string, placeholder: string, required = true) {
    return (
      <label>
        {label}
        <input
          autoComplete={key === 'password' ? 'new-password' : 'off'}
          required={required}
          type={key === 'password' ? 'password' : key === 'port' ? 'number' : 'text'}
          placeholder={placeholder}
          value={form[key]}
          onChange={(e) => update({ [key]: key === 'port' ? Number(e.target.value) : e.target.value })}
        />
      </label>
    );
  }
  return (
    <section className="lv-box lv-connect">
      <div className="lv-row">
        <h3>连接数据库或数据仓库</h3>
        <button aria-label="关闭连接表单" onClick={onClose}>
          <X size={17} />
        </button>
      </div>
      <p>
        请使用只读账号，绑定一张表或视图。保存后，本工作区所有具备问数权限的成员都可查询该表的全部行列。敏感数据请先在源端视图中脱敏。
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void test(false);
        }}
      >
        <fieldset disabled={busy}>
          <label>
            连接类型
            <select
              value={form.engine}
              onChange={(e) => {
                const d = catalog.engines.find((v) => v.id === e.target.value)!;
                update({
                  ...blank,
                  engine: d.id,
                  host: d.id === 'bigquery' ? 'bigquery.googleapis.com' : '',
                  port: d.port,
                });
              }}
            >
              {catalog.engines.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </label>
          {input('name', '连接名称', '例如 销售订单')}
          {input('host', '主机名', 'db.example.com')}
          {input('port', '端口', '')}
          {input(
            'database',
            engine.id === 'bigquery'
              ? '项目 ID'
              : engine.id === 'oracle'
                ? '服务名'
                : ['trino', 'databricks'].includes(engine.id)
                  ? '目录'
                  : '数据库',
            'sales',
          )}
          {input(
            'namespace',
            engine.id === 'bigquery' ? '数据集' : engine.id === 'mongo' ? '认证库' : '模式 / Schema',
            engine.id === 'postgres' ? 'public' : '可选',
            cloud || engine.id === 'trino',
          )}
          {input('table', engine.id === 'mongo' ? '集合' : '表或视图', 'orders')}
          {cloud &&
            input(
              'warehouse',
              engine.id === 'bigquery' ? '区域' : engine.id === 'databricks' ? 'SQL 仓库 ID' : '计算仓库',
              engine.id === 'bigquery' ? '可选' : 'warehouse',
              engine.id !== 'bigquery',
            )}
          {!cloud && input('username', '只读用户名', 'reader')}
          {input('password', cloud ? '访问令牌' : '密码', cloud ? '有效的访问令牌' : '仅存储在服务端')}
        </fieldset>
        <p>
          外部连接使用 TLS，内网地址须预先授权。测试仅读取前 5 条。{cloud ? '令牌到期需重新连接。' : ''}
          {engine.id === 'bigquery' ? '单次扫描上限 1 GiB。' : ''}
          {engine.id === 'mongo' ? '字段由 5 条样本推断。' : ''}
        </p>
        <div className="lv-actions">
          <button className="lv-primary" disabled={busy}>
            {busy ? '连接中…' : '测试连接'}
          </button>
          {preview && (
            <button disabled={busy} type="button" onClick={() => test(true)}>
              保存并打开
            </button>
          )}
        </div>
      </form>
      {error && <p role="alert">{error}</p>}
      {preview && (
        <>
          <h4>连接成功 · {preview.fields.length} 个字段</h4>
          <Grid result={preview} />
        </>
      )}
    </section>
  );
}

async function subscribe(path: string, view: View, signal: AbortSignal, receive: (r: Result) => void) {
  const response = await fetch(apiRoot + path + '/stream?seconds=' + view.seconds, {
    ...post(view.plan),
    signal,
    headers: { 'X-DataOps-Request': '1', 'Content-Type': 'application/json' },
    cache: 'no-store',
  });
  if (response.status === 401) window.dispatchEvent(new Event('dataops-session-expired'));
  if (!response.ok || !response.body) throw new Error('无法打开实时连接，请检查权限与源端状态。');
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let pending = '';
  let count = 0;
  while (true) {
    const chunk = await reader.read();
    if (chunk.done) break;
    pending += chunk.value;
    const lines = pending.split('\n');
    pending = lines.pop() ?? '';
    for (const line of lines) {
      if (!line.startsWith('data: ')) continue;
      const result: Result = JSON.parse(line.slice(6));
      if (result.status === 401) window.dispatchEvent(new Event('dataops-session-expired'));
      if (result.error) throw new Error(result.error);
      receive(result);
      count++;
    }
  }
  if (!count) throw new Error('数据流已中断，请重新查询。');
}

function Reading({
  root,
  view,
  threshold,
  onSnapshot,
}: {
  root: string;
  view: View;
  threshold: string;
  onSnapshot?: (plan: Plan) => void;
}) {
  const path = root + '/sources/' + view.source;
  const [result, show] = useState<Result>();
  const [history, track] = useState<number[]>([]);
  const [error, fail] = useState('');
  const [paused, pause] = useState(false);
  const [retry, again] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const signal = controller.signal;
    let timer: ReturnType<typeof setTimeout>;
    function receive(r: Result) {
      if (signal.aborted) return;
      const metric = r.rows[0]?.metric;
      show(r);
      fail('');
      if (!r.plan.group && metric != null && Number.isFinite(Number(metric)))
        track((prev) => [...prev.slice(-39), Number(metric)]);
    }
    function start() {
      if (signal.aborted) return;
      const call = view.seconds
        ? subscribe(path, view, signal, receive)
        : api<Result>(path + '/query', { ...post(view.plan), signal }).then(receive);
      call
        .then(() => {
          if (view.seconds && !signal.aborted) timer = setTimeout(start, view.seconds * 1000);
        })
        .catch((e: unknown) => {
          if (!signal.aborted) fail(errorText(e));
        });
    }
    if (!paused) start();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [path, view, paused, retry]);
  const metric = result?.rows[0]?.metric;
  const max = Math.max(0.001, ...(result?.rows.map((r) => Math.abs(Number(r.metric)) || 0) ?? []));
  const alert =
    threshold !== '' && result?.rows.some((row) => row.metric != null && Number(row.metric) >= Number(threshold));
  const delta = history.length >= 2 ? history[history.length - 1] - history[history.length - 2] : undefined;
  const bottom = Math.min(...history);
  const spread = Math.max(...history) - bottom || 1;
  return (
    <section className="lv-box lv-reading">
      <div className="lv-row">
        <div className="lv-badges">
          <b className={error ? 'stale' : view.seconds && !paused ? 'active' : ''}>
            <Activity size={14} />
            {error ? '已中断' : paused ? '已暂停' : view.seconds ? '实时 · ' + view.seconds + ' 秒' : '按需查询'}
          </b>
          {result && (
            <span>
              取数于 {time(result.as_of)} · {result.elapsed_ms} ms
            </span>
          )}
        </div>
        <div className="lv-actions">
          {!!view.seconds && (
            <button onClick={() => pause(!paused)}>
              <Pause size={14} />
              {paused ? '恢复' : '暂停'}
            </button>
          )}
          <button
            disabled={paused}
            onClick={() => {
              fail('');
              again(retry + 1);
            }}
          >
            <RefreshCw size={14} />
            刷新
          </button>
        </div>
      </div>
      {error && (
        <p role="alert">
          {error}
          {result ? ' 下方保留上次成功结果。' : ''}
        </p>
      )}
      {!result && !error && <p>正在读取源端数据…</p>}
      {result && (
        <>
          {alert && <p className="lv-warning">已达到提醒阈值 {threshold}</p>}
          {result.plan.op !== 'rows' && !result.plan.group && (
            <div className="lv-kpi">
              <span>
                {result.plan.field} {labels[result.plan.op]}
              </span>
              <strong>
                {metric == null ? '—' : Number.isFinite(Number(metric)) ? number(Number(metric)) : metric}
              </strong>
              {delta !== undefined && (
                <small>
                  较上次 {delta > 0 ? '+' : ''}
                  {number(delta)} · {history.length} 次观测
                </small>
              )}
              {history.length > 1 && (
                <svg viewBox="0 0 480 86" preserveAspectRatio="none" aria-label="最近观测趋势">
                  <polyline
                    points={history
                      .map((n, i) => (i * 480) / (history.length - 1) + ',' + (79 - (70 * (n - bottom)) / spread))
                      .join(' ')}
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={2.5}
                    vectorEffect="non-scaling-stroke"
                  />
                </svg>
              )}
            </div>
          )}
          {result.plan.group && result.plan.op !== 'rows' && (
            <div className="lv-bars">
              {result.rows.slice(0, 12).map((row, i) => (
                <div key={i}>
                  <span title={row.dimension ?? ''}>{row.dimension ?? '未填写'}</span>
                  <div>
                    <i style={{ width: (100 * Math.abs(Number(row.metric) || 0)) / max + '%' }} />
                  </div>
                  <b>{row.metric ?? '—'}</b>
                </div>
              ))}
            </div>
          )}
          {(result.plan.op === 'rows' || result.plan.group) && <Grid result={result} />}
          <div className="lv-row">
            <details>
              <summary>查询依据 · 返回 {result.rows.length} 行</summary>
              <pre>{result.query}</pre>
            </details>
            {onSnapshot && (
              <button disabled={!result.rows.length || !!error} onClick={() => onSnapshot(result.plan)}>
                重新取数并交给问数 <ArrowRight size={14} />
              </button>
            )}
          </div>
        </>
      )}
    </section>
  );
}

export default function Live({ workspace, analyze }: { workspace: Workspace; analyze: (id: string) => void }) {
  const root = '/workspaces/' + workspace.id + '/live';
  const catalog = useQuery({ queryKey: [root], queryFn: () => api<Catalog>(root + '/catalog') });
  const [connect, open] = useState(false);
  const [source, select] = useState('jobs');
  const [form, change] = useState<Plan>(initial);
  const [seconds, interval] = useState(0);
  const [view, run] = useState<View>({ source: 'jobs', plan: initial, seconds: 0 });
  const [rev, bump] = useState(0);
  const [threshold, alertAt] = useState('');
  const [name, title] = useState('');
  const [message, notify] = useState('');
  const [error, fail] = useState('');
  const [busy, wait] = useState(false);
  const data = catalog.data;
  const current = data?.sources.find((s) => s.id === source);
  const edit = workspace.role !== 'viewer';
  function apply(s: string, plan: Plan, sec: number) {
    select(s);
    change(plan);
    interval(sec);
    run({ source: s, plan, seconds: sec });
    bump((n) => n + 1);
    fail('');
    notify('');
  }
  function switchTo(s: string) {
    apply(s, initial, 0);
    title('');
    alertAt('');
  }
  function update(patch: Partial<Plan>) {
    change({ ...form, question: '', ...patch });
  }
  async function act(task: () => Promise<void>) {
    wait(true);
    fail('');
    notify('');
    try {
      await task();
      await catalog.refetch();
    } catch (e) {
      fail(errorText(e));
    } finally {
      wait(false);
    }
  }
  function columns() {
    return current?.fields.map((f) => (
      <option value={f} key={f}>
        {f}
      </option>
    ));
  }
  const example =
    source === 'jobs'
      ? '按 status 统计记录数'
      : source === 'assets'
        ? '按 kind 统计 size_bytes 合计'
        : '按 ' + (current?.fields[0] ?? 'region') + ' 统计记录数';
  return (
    <div className="live-bi">
      <div className="lv-body">
        <div className="lv-row">
          <div>
            <h2>实时分析</h2>
            <p>直接在源端计算，按需查询或持续接收最新结果。</p>
          </div>
          {data?.admin && (
            <button className="lv-primary" onClick={() => open(!connect)}>
              <Plus size={16} />
              连接数据库
            </button>
          )}
        </div>
        {catalog.error && <p role="alert">{catalog.error.message}</p>}
        {data && connect && (
          <Connect
            root={root}
            catalog={data}
            onClose={() => open(false)}
            done={async (s) => {
              await catalog.refetch();
              switchTo(s.id);
              open(false);
            }}
          />
        )}
        {data && !connect && (
          <>
            <div className="lv-sources">
              <Database size={18} />
              <select aria-label="直连数据源" value={source} onChange={(e) => switchTo(e.target.value)}>
                {data.sources.map((s) => (
                  <option value={s.id} key={s.id}>
                    {s.name} · {s.engine === 'platform' ? 'DataOps' : s.engine}
                  </option>
                ))}
              </select>
              <span>{current?.fields.length} 个字段</span>
              {data.admin && current && current.engine !== 'platform' && (
                <button
                  aria-label="移除连接"
                  disabled={busy}
                  onClick={() => {
                    if (window.confirm('移除连接、关联看板及本地投递记录？源端数据和触发器会保留。'))
                      void act(async () => {
                        await api(root + '/connections/' + source + '/remove', post());
                        switchTo('jobs');
                      });
                  }}
                >
                  <Trash2 size={15} />
                  移除
                </button>
              )}
            </div>
            {current && (
              <ChangeFeed
                key={root + source}
                path={root + '/sources/' + source + '/cdc'}
                fields={current.fields}
                platform={current.engine === 'platform'}
                admin={data.admin}
              />
            )}
            {data.cards.length > 0 && (
              <div className="lv-saved">
                <span>共享看板</span>
                {data.cards.map((c) => (
                  <div key={c.id}>
                    <button
                      onClick={() => {
                        apply(c.source, c.plan, c.seconds);
                        alertAt(c.above?.toString() ?? '');
                        title(c.name);
                      }}
                    >
                      {c.name}
                    </button>
                    {edit && (
                      <button
                        aria-label={'删除看板 ' + c.name}
                        onClick={() => {
                          if (window.confirm('删除共享看板「' + c.name + '」？'))
                            void act(async () => {
                              await api(root + '/cards/' + c.id + '/remove', post());
                            });
                        }}
                      >
                        <X size={13} />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
            <form
              className="lv-box"
              onSubmit={(e) => {
                e.preventDefault();
                apply(source, form, seconds);
              }}
            >
              <div className="lv-ask">
                <input
                  aria-label="直连问数"
                  placeholder={example}
                  value={form.question}
                  onChange={(e) => update({ question: e.target.value })}
                />
                <button type="button" onClick={() => update({ question: example })}>
                  试填示例
                </button>
              </div>
              <div className="lv-fields">
                {current?.fields.map((f) => (
                  <button key={f} type="button" onClick={() => update({ question: form.question + ' ' + f + ' ' })}>
                    {f}
                  </button>
                ))}
              </div>
              {form.question.trim() ? (
                <p>按问题查询，支持按字段分组、求和、平均、去重与排名。清空问题可切回字段配置。</p>
              ) : (
                <fieldset>
                  <label>
                    计算方式
                    <select value={form.op} onChange={(e) => update({ op: e.target.value })}>
                      {Object.entries(labels).map(([k, v]) => (
                        <option key={k} value={k}>
                          {v}
                        </option>
                      ))}
                    </select>
                  </label>
                  {!['rows', 'count'].includes(form.op) && (
                    <label>
                      度量字段
                      <select required value={form.field} onChange={(e) => update({ field: e.target.value })}>
                        <option value="">请选择</option>
                        {columns()}
                      </select>
                    </label>
                  )}
                  <label>
                    {form.op === 'rows' ? '排序字段' : '分组字段'}
                    <select value={form.group} onChange={(e) => update({ group: e.target.value })}>
                      <option value="">全部</option>
                      {columns()}
                    </select>
                  </label>
                  {form.group && (
                    <label>
                      排序
                      <select value={form.order} onChange={(e) => update({ order: e.target.value })}>
                        {form.op !== 'rows' && (
                          <>
                            <option value="highest">指标降序</option>
                            <option value="lowest">指标升序</option>
                          </>
                        )}
                        <option value="recent">字段降序</option>
                        <option value="oldest">字段升序</option>
                      </select>
                    </label>
                  )}
                  <label>
                    筛选字段
                    <select value={form.where} onChange={(e) => update({ where: e.target.value })}>
                      <option value="">不筛选</option>
                      {columns()}
                    </select>
                  </label>
                  {form.where && (
                    <>
                      <label>
                        条件
                        <select value={form.compare} onChange={(e) => update({ compare: e.target.value })}>
                          {['=', '<>', '>', '>=', '<', '<='].map((k) => (
                            <option key={k}>{k}</option>
                          ))}
                        </select>
                      </label>
                      <label>
                        筛选值
                        <input value={form.value} required onChange={(e) => update({ value: e.target.value })} />
                      </label>
                    </>
                  )}
                  <label>
                    行数上限
                    <input
                      value={form.limit}
                      type="number"
                      min={1}
                      max={500}
                      required
                      onChange={(e) => update({ limit: Number(e.target.value) })}
                    />
                  </label>
                </fieldset>
              )}
              <div className="lv-row lv-controls">
                <div className="lv-actions">
                  <label>
                    刷新频率
                    <select value={seconds} onChange={(e) => interval(Number(e.target.value))}>
                      {[0, 5, 15, 30, 60].map((n) => (
                        <option key={n} value={n}>
                          {n ? '每 ' + n + ' 秒' : '手动'}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    页面提醒 ≥
                    <input
                      type="number"
                      step="any"
                      placeholder="可选"
                      value={threshold}
                      onChange={(e) => alertAt(e.target.value)}
                    />
                  </label>
                </div>
                <button className="lv-primary">
                  <Activity size={15} />
                  {seconds ? '启动实时分析' : '运行查询'}
                </button>
              </div>
              {seconds > 0 && <p>打开页面期间持续查询，可能产生源端计算费用。可随时暂停。</p>}
            </form>
            {error && <p role="alert">{error}</p>}
            {message && <p role="status">{message}</p>}
            <Reading
              key={rev}
              root={root}
              view={view}
              threshold={threshold}
              onSnapshot={
                edit
                  ? (plan) =>
                      void act(async () => {
                        const asset = await api<{ id: string }>(
                          root + '/sources/' + view.source + '/snapshot',
                          post(plan),
                        );
                        analyze(asset.id);
                      })
                  : undefined
              }
            />
            {edit && (
              <div className="lv-sources">
                <input
                  placeholder="为当前结果命名"
                  aria-label="看板名称"
                  maxLength={65}
                  value={name}
                  onChange={(e) => title(e.target.value)}
                />
                <button
                  disabled={busy || !name.trim()}
                  onClick={() =>
                    act(async () => {
                      await api(
                        root + '/sources/' + view.source + '/cards',
                        post({
                          name,
                          plan: view.plan,
                          seconds: view.seconds,
                          above: threshold === '' ? null : Number(threshold),
                        }),
                      );
                      notify('已保存当前查询和刷新设置。');
                    })
                  }
                >
                  <Save size={15} />
                  保存到共享看板
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
