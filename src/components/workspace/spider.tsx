'use client';

import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { ArrowRight, ChartColumn, Clock3, Files, Globe, Play, Plus, RefreshCw, ScanSearch, Store, WandSparkles } from 'lucide-react';
import { api, apiRoot, post, type Workspace } from './api';
import { dashboardLink } from './navigation';
import './research.css';

type Row = Record<string, string>;
type Settings = {
  profile?: string;
  actions?: string[];
  origins?: string[];
  mode?: string;
  wait?: number;
  selector?: string;
  scroll?: number;
  url: string;
  fields: string[];
  limit: number;
  pages: number;
};
type Edition = {
  id: string;
  title: string;
  description: string;
  listed: number;
  created_at: string;
  hours: number;
  next_run: number | null;
  spec: { kind: string; rules?: unknown };
  settings: Settings;
  runs: number;
  success: number;
};
type Shared = Pick<Edition, 'settings' | 'title' | 'description' | 'id' | 'spec' | 'created_at'> & {
  scope: 'tenant' | 'public';
  own: boolean;
  publisher: string;
  installs: number;
};
type Profile = {
  rendered: boolean;
  url: string;
  kind: string;
  count: number;
  matches: number;
  next: string | null;
  chars: number;
  fields: Record<string, number>;
  sample: Row[];
  request: Settings;
  edition?: Edition;
};
type Entry = {
  id: string;
  position: number;
  status: string;
  url: string;
  pages: number;
  count: number;
  progress: string;
  stop_reason: string;
  created_at: string;
  error?: string;
  asset_id?: string;
  cancel: number;
};
type Result = Entry & { rows: Row[]; request: Settings; market_action: string };
type Template = { title: string; text: string; fields: string; rules?: unknown };
type Overview = { templates: Template[]; editions: Edition[]; jobs: Entry[]; ai: boolean; dynamic: boolean };
const examples = [
  ['科技新闻 · RSS', '从 https://hnrss.org/frontpage 采集 10 条标题、链接和发布时间，最多 1 页'],
  ['航空航天 · RSS', '从 https://www.nasa.gov/feed/ 采集 8 条标题、摘要、发布时间和链接，最多 1 页'],
  ['Python 招聘 · HTML', '从 https://www.python.org/jobs/ 采集 12 条标题、链接和发布时间，最多 1 页'],
  ['清扬博客 · 正文', '从 https://blog.qingyang.ai/ 采集 5 篇文章的标题、链接和正文'],
];
const sections = [
  { label: '新建采集', icon: Plus },
  { label: '爬虫商店', icon: Store },
  { label: '草稿', icon: Files },
  { label: '任务记录', icon: Clock3 },
];
const states: Record<string, string> = {
  queued: '排队中',
  running: '采集中',
  completed: '已完成',
  partial: '部分完成',
  failed: '失败',
  cancelled: '已取消',
};
const reasons: Record<string, string> = {
  item_limit: '已达到条数上限',
  page_limit: '已达到页数上限',
  source_exhausted: '没有更多记录',
  next_outside_source: '下一页不在同一站点，已停止',
};
const ongoing = (job: Entry) => ['queued', 'running'].includes(job.status);
const date = (value: string) => new Date(value.replace(' ', 'T') + 'Z').toLocaleString('zh-CN', { hour12: false });
const blank = {
  profile: '',
  actions: '',
  origins: '',
  mode: 'auto',
  wait: '900',
  selector: '',
  scroll: '0',
  text: '',
  fields: '',
  limit: '',
  pages: '',
  title: '',
  description: '',
  rules: '',
};

function Records({ rows }: { rows: Row[] }) {
  if (!rows.length) return null;
  const keys = Array.from(new Set(rows.flatMap((row) => Object.keys(row))));
  return (
    <div className="scroll">
      <table>
        <thead>
          <tr>
            {keys.map((key) => (
              <th key={key}>{key}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i}>
              {keys.map((key) => (
                <td key={key}>
                  <div>
                    {key === 'url' && /^https?:\/\//i.test(row[key]) ? (
                      <a href={row[key]} target="_blank" rel="noreferrer">
                        {row[key]}
                      </a>
                    ) : (
                      (row[key] ?? '—')
                    )}
                  </div>
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function Spider({ workspace }: { workspace: Workspace }) {
  const router = useRouter();
  const client = useQueryClient();
  const root = '/workspaces/' + workspace.id + '/spider';
  const writable = workspace.role !== 'viewer';
  const [tab, select] = useState(writable ? 0 : 1);
  const [form, setForm] = useState(() => {
    const source = new URLSearchParams(window.location.hash.slice(1)).get('source');
    return source && /^https:\/\//i.test(source) ? { ...blank, text: '从 ' + source + ' 采集 10 条标题和链接' } : blank;
  });
  const [profile, preview] = useState<Profile>();
  const [selected, inspect] = useState('');
  const [before, page] = useState<number>();
  const [search, filter] = useState('');
  const [busy, wait] = useState('');
  const [error, fail] = useState('');
  const [notice, report] = useState('');
  const query = useQuery({
    queryKey: [root, before ?? 'latest'],
    queryFn: () => api<Overview>(root + '/overview' + (before ? '?before=' + before : '')),
    refetchInterval: (q) => (q.state.data?.jobs.some(ongoing) ? 1400 : 30000),
  });
  const [scope, choose] = useState('all');
  const grants = useQuery({
    queryKey: [root, 'profiles'],
    queryFn: () =>
      api<{ admin: boolean; items: { id: string; name: string; origin: string; expires: number; kind: string }[] }>(
        root + '/profiles',
      ),
    enabled: writable && tab === 0,
  });
  const exchange = useQuery({
    queryKey: [root, 'exchange'],
    queryFn: () => api<Shared[]>(root + '/exchange'),
    enabled: tab === 1,
    refetchInterval: 30000,
  });
  const shared = (exchange.data ?? []).filter(
    (item) =>
      !item.own &&
      (scope === 'all' || item.scope === scope) &&
      [item.title, item.description, item.publisher, item.settings.url, ...item.settings.fields]
        .join(' ')
        .toLowerCase()
        .includes(search.toLowerCase().trim()),
  );
  const jobPath = root + '/jobs/' + selected;
  const result = useQuery({
    queryKey: [jobPath],
    enabled: !!selected && tab === 3,
    queryFn: () => api<Result>(jobPath),
    refetchInterval: (q) => (q.state.data && ongoing(q.state.data) ? 1400 : false),
  });
  const editionList = query.data?.editions ?? [];
  const jobs = query.data?.jobs ?? [];
  const job = result.data;
  const current = jobs.find((j) => j.id === selected);
  const base = { workspace: workspace.id };
  const name = (item: Edition) => item.title + ' · ' + item.id.slice(0, 6);
  function switchTab(index: number) {
    select(index);
    filter('');
    report('');
    fail('');
  }
  function change(patch: Partial<typeof blank>) {
    setForm({ ...form, ...patch });
    preview(undefined);
    fail('');
    report('');
  }
  async function act(label: string, task: () => Promise<void>) {
    wait(label);
    fail('');
    report('');
    try {
      await task();
      await client.invalidateQueries({ queryKey: [root] });
    } catch (e) {
      fail(e instanceof Error ? e.message : '操作失败，请重试。');
    } finally {
      wait('');
    }
  }
  function demand() {
    return {
      ...form,
      actions:
        form.mode === 'static'
          ? []
          : form.actions
              .split('\n')
              .map((s) => s.trim())
              .filter(Boolean),
      origins:
        form.mode === 'static'
          ? []
          : form.origins
              .split('\n')
              .map((s) => s.trim())
              .filter(Boolean),
      wait: Number(form.wait),
      scroll: Number(form.scroll),
      limit: form.limit ? Number(form.limit) : null,
      pages: form.pages ? Number(form.pages) : null,
      rules: form.rules.trim() ? JSON.parse(form.rules) : null,
    };
  }
  function run(path: string) {
    return act('正在提交采集任务', async () => {
      const receipt = await api<{ id: string }>(root + path, post(path === '/jobs' ? demand() : undefined));
      page(undefined);
      inspect(receipt.id);
      switchTab(3);
    });
  }
  function listing(item: Edition) {
    const publish = !item.listed;
    return act(publish ? '正在复验样本并上架' : '正在下架', async () => {
      await api(root + '/editions/' + item.id + '/listing?listed=' + publish, post());
      switchTab(publish ? 1 : 2);
      preview(undefined);
      report(name(item) + (publish ? ' 已上架，工作区成员可以复用。' : ' 已下架，定时采集已暂停。'));
    });
  }
  function share(item: Edition, enabled: boolean, level = 'tenant') {
    const label = level === 'public' ? '公共商店（全部组织）' : '组织商店';
    if (
      !window.confirm(
        enabled
          ? '将名称、说明、网址、字段、交互步骤和规则发布到' + label + '。请先检查可公开范围，确保不含私密信息。'
          : '撤回后无法再安装，已安装的副本会保留。',
      )
    )
      return;
    return act(enabled ? '正在发布到' + label : '正在撤回', async () => {
      await api(root + '/editions/' + item.id + '/share?enabled=' + enabled + '&scope=' + level, post());
      report(enabled ? '已发布到' + label + '。' : '已撤回分享。');
    });
  }
  function install(item: Shared) {
    return act('正在重新试采并安装', async () => {
      const receipt = await api<{ created: boolean }>(root + '/exchange/' + item.id + '/install', post());
      switchTab(2);
      report(
        receipt.created ? '已安装到本工作区草稿，确认样本后即可上架。' : '该版本已安装。可在草稿或本地商店中查看。',
      );
    });
  }
  function save(analyze: boolean) {
    return act('正在保存 CSV', async () => {
      const asset = await api<{ id: string }>(jobPath + '/save', post());
      await client.invalidateQueries({ queryKey: [workspace.id, 'assets'] });
      if (analyze) return router.push(dashboardLink({ ...base, view: 'chatbi', asset: asset.id }));
      report('已保存到我的文件。');
    });
  }
  function edit(item: Edition) {
    switchTab(0);
    change({
      profile: item.settings.profile ?? '',
      actions: item.settings.actions?.join('\n') ?? '',
      origins: item.settings.origins?.join('\n') ?? '',
      mode: item.settings.mode ?? 'static',
      wait: String(item.settings.wait ?? 900),
      selector: item.settings.selector ?? '',
      scroll: String(item.settings.scroll ?? 0),
      text: item.settings.url,
      title: item.title,
      description: item.description,
      limit: String(item.settings.limit),
      pages: String(item.settings.pages),
      fields: item.settings.fields.join(', '),
      rules: item.spec.rules ? JSON.stringify(item.spec.rules, null, 2) : '',
    });
  }
  const items = editionList.filter(
    (item) =>
      !!item.listed === (tab === 1) &&
      [item.title, item.settings.url, item.description, item.spec.kind, ...item.settings.fields]
        .join(' ')
        .toLowerCase()
        .includes(search.trim().toLowerCase()),
  );
  const draft = profile?.edition;
  const templates = (query.data?.templates ?? []).filter((item) =>
    [item.title, item.text, item.fields].join(' ').toLowerCase().includes(search.trim().toLowerCase()),
  );
  const chooseTemplate = (item: Template) => {
    switchTab(0);
    change({
      ...blank,
      title: item.title,
      text: item.text,
      fields: item.fields,
      rules: item.rules ? JSON.stringify(item.rules, null, 2) : '',
    });
  };
  const problem =
    error || query.error?.message || (tab === 1 && exchange.error?.message) || (tab === 3 ? result.error?.message : '');
  return (
    <section className="ops-spider">
      <div className="bar">
        <div>
          <h1>Spider 采集</h1>
          <p className="hint">从公开或已授权的网站提取结构化数据，保存到工作区或交给 ChatBI。</p>
        </div>
        <Link href={dashboardLink({ ...base, view: 'crawlers' })}>
          已授权配方 <ArrowRight size={14} />
        </Link>
      </div>
      <nav aria-label="Spider 功能">
        {sections.map((section, i) => (
          <button key={i} aria-pressed={tab === i} disabled={!!busy || (!writable && !i)} onClick={() => switchTab(i)}>
            <section.icon size={16} />
            {section.label}
            {i === 1 || i === 2
              ? ' ' +
                (editionList.filter((item) => !!item.listed === (i === 1)).length +
                  (i === 1 ? (query.data?.templates.length ?? 0) + shared.length : 0))
              : ''}
          </button>
        ))}
        <Link className="ops-link" href={dashboardLink({ ...base, view: 'spider', weekly: '1' })}>
          <ChartColumn size={16} /> 需求周报
        </Link>
      </nav>
      {!writable && <p className="hint">只读模式，可浏览商店、任务记录和下载结果。</p>}
      {problem && (
        <div role="alert" className="status">
          {problem}
        </div>
      )}
      {(busy || notice) && (
        <div className="status" role="status">
          {busy || notice}
        </div>
      )}
      {tab === 0 && (
        <div className="compose">
          <div>
            <div className="panel">
              <h2>想从哪个网站采集什么？</h2>
              <textarea
                aria-label="采集需求"
                value={form.text}
                maxLength={2048}
                disabled={!!busy}
                onChange={(e) => change({ text: e.target.value })}
                placeholder="例如，从 https://www.nasa.gov/feed/ 采集 10 条标题、链接和发布时间"
              />
              {form.text.trim() && !/https?:\/\//i.test(form.text) && (
                <div className="status">
                  没有网址？选择下方来源补全需求，或先在 ChatBI 联网问数中查找公开名录。
                  <div className="actions">
                    {[...templates, ...examples.map(([title, text]) => ({ title, text }))].map((item) => (
                      <button
                        key={item.title}
                        disabled={!!busy}
                        onClick={() => change({ text: form.text + ' ' + item.text.match(/https?:\/\/\S+/)?.[0] })}
                      >
                        {item.title}
                      </button>
                    ))}
                    <Link
                      href={dashboardLink({ ...base, view: 'chatbi' }) + '#discover=' + encodeURIComponent(form.text)}
                    >
                      查找公开名录
                    </Link>
                  </div>
                </div>
              )}
              <div className="renderer">
                <label>
                  页面读取
                  <select value={form.mode} onChange={(e) => change({ mode: e.target.value })}>
                    <option value="auto">自动判断</option>
                    <option value="static">静态请求</option>
                    <option value="dynamic">动态渲染 · Chromium</option>
                  </select>
                </label>
                {form.mode !== 'dynamic' && (
                  <p className="hint">
                    {form.mode === 'auto' ? '常规列表不足时尝试运行网页脚本。' : '直接解析 HTML、订阅源和 JSON。'}
                  </p>
                )}
                {form.mode === 'dynamic' && (
                  <>
                    <label>
                      等待元素
                      <input
                        placeholder=".item 或 #list"
                        value={form.selector}
                        onChange={(e) => change({ selector: e.target.value })}
                      />
                    </label>
                    <label>
                      等待毫秒
                      <input
                        type="number"
                        min="100"
                        max="7000"
                        step="100"
                        value={form.wait}
                        onChange={(e) => change({ wait: e.target.value })}
                      />
                    </label>
                    <label>
                      滚动次数
                      <input
                        type="number"
                        min="0"
                        max="6"
                        value={form.scroll}
                        onChange={(e) => change({ scroll: e.target.value })}
                      />
                    </label>
                  </>
                )}
              </div>
              <details className="spider-grants">
                <summary>
                  授权登录态与跨域交互{form.profile ? ' · 已选授权' : ''}
                  {form.actions ? ' · 已设步骤' : ''}
                </summary>
                <label>
                  登录授权
                  <select value={form.profile} onChange={(e) => change({ profile: e.target.value })}>
                    <option value="">匿名访问</option>
                    {grants.data?.items.map((item) => (
                      <option key={item.id} value={item.id} disabled={item.expires * 1000 <= grants.dataUpdatedAt}>
                        {item.name} · {item.origin} · {new Date(item.expires * 1000).toLocaleString('zh-CN')} 到期
                      </option>
                    ))}
                    {form.profile && grants.data && !grants.data.items.some((g) => g.id === form.profile) && (
                      <option value={form.profile} disabled>
                        已撤销，请重新选择
                      </option>
                    )}
                  </select>
                </label>
                {grants.error && <p role="alert">{grants.error.message}</p>}
                <p className="hint">授权仅发送到对应 HTTPS 来源。授权版本只在当前工作区使用，样本不发送给模型。</p>
                {grants.data?.admin && (
                  <details>
                    <summary>管理工作区授权</summary>
                    {grants.data.items.map((item) => (
                      <div key={item.id} className="actions">
                        <small>
                          {item.name} · {item.origin} · {item.kind}
                        </small>
                        <button
                          disabled={!!busy}
                          onClick={() => {
                            if (window.confirm('撤销后关联任务将无法再使用该授权，继续吗？'))
                              void act('正在撤销', async () => {
                                await api(root + '/profiles/' + item.id + '/revoke', post());
                                if (form.profile === item.id) change({ profile: '' });
                                report('已撤销授权。');
                              });
                          }}
                        >
                          撤销
                        </button>
                      </div>
                    ))}
                    <form
                      autoComplete="off"
                      onSubmit={(e) => {
                        e.preventDefault();
                        const element = e.currentTarget;
                        const fields = new FormData(element);
                        void act('正在保存授权', async () => {
                          const result = await api<{ id: string }>(
                            root + '/profiles',
                            post({ ...Object.fromEntries(fields.entries()), hours: Number(fields.get('hours')) }),
                          );
                          element.reset();
                          change({ profile: result.id });
                          report('已加密保存并选中授权。');
                        });
                      }}
                    >
                      <p className="hint">
                        仅使用有权共享的专用只读会话。工作区编辑者可在该来源的所有路径采集，结果可由成员查看。请勿使用个人主账号。
                      </p>
                      <div className="grant-grid">
                        <label>
                          授权名称
                          <input name="name" required maxLength={60} placeholder="例如 供应商目录" />
                        </label>
                        <label>
                          授权来源
                          <input name="origin" required type="url" maxLength={255} placeholder="https://example.org" />
                        </label>
                        <label>
                          认证方式
                          <select name="kind">
                            <option value="cookie">Cookie</option>
                            <option value="bearer">Bearer</option>
                          </select>
                        </label>
                        <label>
                          有效期（小时）
                          <input name="hours" required type="number" defaultValue={24} min={1} max={720} />
                        </label>
                      </div>
                      <label>
                        会话凭据
                        <input
                          type="password"
                          autoComplete="new-password"
                          required
                          name="secret"
                          maxLength={4096}
                          placeholder="仅填 Cookie 键值对或令牌，不含标头名"
                        />
                      </label>
                      <button className="major" disabled={!!busy}>
                        保存并使用授权
                      </button>
                    </form>
                  </details>
                )}
                {form.mode !== 'static' && (
                  <>
                    <label>
                      额外允许的 HTTPS 来源
                      <textarea
                        value={form.origins}
                        placeholder={'https://cdn.example.org\nhttps://catalog.example.org'}
                        onChange={(e) => change({ origins: e.target.value })}
                      />
                    </label>
                    <p className="hint">
                      每行一个来源，最多 5
                      个。仅添加受信任的来源，页面脚本可以读取页面内容。跨域接口须允许当前来源访问。
                    </p>
                    <label>
                      浏览器交互步骤
                      <textarea
                        value={form.actions}
                        placeholder={'wait .catalog\nframe iframe\nclick .more\nwait .item'}
                        onChange={(e) => change({ actions: e.target.value })}
                      />
                    </label>
                    <p className="hint">
                      每行一步，最多 12 步。支持 wait 等待、click 点击、frame 进入内嵌页，后接简单 CSS 选择器。scroll
                      滚动，main 返回主页面。提取最后所在页面，只允许 GET 请求。
                    </p>
                  </>
                )}
              </details>
              {form.mode !== 'static' && query.data && !query.data.dynamic && (
                <p role="alert">动态浏览器暂不可用，可选择静态请求。</p>
              )}
              <div className="form">
                <label>
                  提取字段
                  <input
                    placeholder="按需求识别，逗号分隔"
                    value={form.fields}
                    onChange={(e) => change({ fields: e.target.value })}
                  />
                </label>
                <label>
                  条数上限
                  <input
                    type="number"
                    min={1}
                    max={200}
                    value={form.limit}
                    onChange={(e) => change({ limit: e.target.value })}
                    placeholder="默认 10"
                  />
                </label>
                <label>
                  页数上限
                  <input
                    type="number"
                    min={1}
                    max={10}
                    value={form.pages}
                    onChange={(e) => change({ pages: e.target.value })}
                    placeholder="默认 3"
                  />
                </label>
              </div>
              <details>
                <summary>命名、上架说明与自定义规则</summary>
                <div className="form">
                  <label className="wide">
                    爬虫名称
                    <input
                      maxLength={80}
                      value={form.title}
                      onChange={(e) => change({ title: e.target.value })}
                      placeholder="默认使用站点域名"
                    />
                  </label>
                  <label className="wide">
                    用途说明
                    <input
                      value={form.description}
                      onChange={(e) => change({ description: e.target.value })}
                      maxLength={300}
                    />
                  </label>
                  <label className="wide">
                    HTML 选择器规则 · JSON
                    <textarea
                      aria-label="自定义规则"
                      value={form.rules}
                      onChange={(e) => change({ rules: e.target.value })}
                      placeholder={
                        '{"item":"article","fields":{"title":{"selector":"h2"},"url":{"selector":"a","attr":"href"}}}'
                      }
                    />
                  </label>
                </div>
              </details>
              <p className="hint">
                仅采集已获许可的页面。需求和网址中请勿填写密钥。
                {!form.profile && query.data?.ai
                  ? '生成或直接采集时，常规提取失败会将裁剪后的公开 HTML 样本交给模型生成选择器。'
                  : '当前使用内置解析或自定义规则。'}
              </p>
              <div className="actions">
                <button
                  disabled={!!busy || !form.text.trim()}
                  onClick={() =>
                    act('正在检查站点与字段', async () =>
                      preview(await api<Profile>(root + '/analyze', post(demand()))),
                    )
                  }
                >
                  <ScanSearch size={15} />
                  分析站点
                </button>
                <button
                  className="major"
                  disabled={!!busy || !form.text.trim()}
                  onClick={() =>
                    act('正在生成规则与试采样本', async () =>
                      preview(await api<Profile>(root + '/drafts', post(demand()))),
                    )
                  }
                >
                  <WandSparkles size={15} />
                  生成爬虫
                </button>
                <button disabled={!!busy || !form.text.trim() || !!form.rules.trim()} onClick={() => run('/jobs')}>
                  <Play size={14} />
                  直接采集
                </button>
              </div>
            </div>
            {profile && (
              <div className="panel results">
                <div className="title">
                  <h2>{draft ? '草稿已保存 · ' + name(draft) : '站点分析'}</h2>
                  <span className="tag">
                    {profile.rendered ? 'Chromium · ' : ''}
                    {profile.kind.toUpperCase()}
                  </span>
                </div>
                <p>{profile.url}</p>
                <p className="hint">
                  首屏 {profile.chars.toLocaleString()} 字符 · 找到 {profile.count} 条，{profile.matches} 条字段齐全 ·{' '}
                  {profile.next ? '发现同站下一页' : '未发现同站下一页'}
                </p>
                <p>
                  本次将取 {profile.request.fields.join('、')}，最多 {profile.request.limit} 条、
                  {profile.request.pages} 页。
                </p>
                <div className="title">
                  {Object.entries(profile.fields).map(([key, n]) => (
                    <span className="tag" key={key}>
                      {key} · {n}/{profile.count}
                    </span>
                  ))}
                </div>
                {profile.sample.length > 0 && profile.sample.every((row) => row.url === profile.url) && (
                  <p className="hint">这些条目没有独立详情页。保留来源页网址，按记录内容去重。</p>
                )}
                <Records rows={profile.sample} />
                {!profile.matches && <p>常规解析未找到完整记录。请检查字段、生成选择器或改用公开订阅链接。</p>}
                {draft && (
                  <>
                    <details>
                      <summary>查看已验证的爬虫清单</summary>
                      <pre>{JSON.stringify(draft.spec, null, 2)}</pre>
                    </details>
                    <div className="actions">
                      <button className="major" disabled={!!busy} onClick={() => run('/editions/' + draft.id + '/run')}>
                        运行此版本
                      </button>
                      <button disabled={!!busy} onClick={() => listing(draft)}>
                        上架到工作区商店
                      </button>
                    </div>
                  </>
                )}
              </div>
            )}
          </div>
          <aside>
            <h2>从示例开始</h2>
            <p className="hint">选择示例填入需求，确认后再发起请求。</p>
            <button
              disabled={!!busy}
              onClick={() =>
                change({
                  ...blank,
                  title: '动态语录',
                  mode: 'dynamic',
                  selector: '.quote',
                  text: '从 https://quotes.toscrape.com/js/ 采集 8 条标题、链接和作者，最多 1 页',
                })
              }
            >
              动态语录 · JavaScript
            </button>
            {examples.map(([title, text]) => (
              <button key={title} disabled={!!busy} onClick={() => change({ ...blank, text, title })}>
                {title}
              </button>
            ))}
            <p className="hint">
              支持动态列表、静态 HTML、RSS、Atom 和 JSON 列表。动态浏览器默认只读同源资源。最多 8 个字段、200 条、10
              页。采集遵守站点 robots.txt。
            </p>
            <p className="hint">直接采集会优先匹配已上架的规则。新规则保存在工作区草稿中。</p>
          </aside>
        </div>
      )}
      {(tab === 1 || tab === 2) && (
        <>
          <div className="bar">
            <input
              aria-label="搜索爬虫"
              value={search}
              onChange={(e) => filter(e.target.value)}
              placeholder="按站点、字段、名称搜索"
            />
            {writable && (
              <button onClick={() => switchTab(0)}>
                <Plus size={15} />
                新建爬虫
              </button>
            )}
          </div>
          {tab === 1 && (
            <div className="organization">
              <div className="bar">
                <h2>公共商店与组织商店</h2>
                <select aria-label="商店范围" value={scope} onChange={(e) => choose(e.target.value)}>
                  <option value="all">全部共享规则</option>
                  <option value="public">公共商店 · 跨组织</option>
                  <option value="tenant">组织商店 · 跨工作区</option>
                </select>
              </div>
              <p className="hint">
                公共版本对所有组织开放，组织版本仅在本组织可见。请先检查站点与规则。安装会重新试采，仅复制规则到草稿。
              </p>
              {shared.length === 0 && (
                <p className="hint">
                  {search ? '未匹配共享模板。' : '当前范围暂无可安装版本。管理员可在下方选择已上架的无授权版本发布。'}
                </p>
              )}
              <div className="catalog">
                {shared.map((item) => (
                  <article key={item.id} className="shelf">
                    <div className="title">
                      <Store size={17} />
                      <h2>{item.title}</h2>
                      <span className="tag">{item.scope === 'public' ? '公共 · 跨组织' : item.publisher}</span>
                    </div>
                    <small>{item.settings.url}</small>
                    <p>{item.description}</p>
                    <p>{item.settings.fields.join(' · ')}</p>
                    <small>
                      版本 {item.id.slice(0, 6)} · 已安装 {item.installs} 次
                    </small>
                    <details>
                      <summary>检查公开规则</summary>
                      <pre>{JSON.stringify({ settings: item.settings, spec: item.spec }, null, 2)}</pre>
                    </details>
                    {writable && (
                      <div className="actions">
                        <button className="major" disabled={!!busy} onClick={() => install(item)}>
                          验证并安装到草稿
                        </button>
                      </div>
                    )}
                  </article>
                ))}
              </div>
              <h2>本工作区</h2>
            </div>
          )}
          <div className="catalog">
            {items.map((item) => (
              <article className="shelf" key={item.id}>
                <div className="title">
                  <Globe size={17} />
                  <h2>{item.title}</h2>
                  <span className="tag">
                    {item.settings.profile ? '授权 · ' : ''}
                    {item.settings.mode === 'dynamic' ? '动态 · ' : ''}
                    {item.spec.kind}
                  </span>
                  {exchange.data?.some((v) => v.id === item.id) && (
                    <span className="tag">
                      {exchange.data.find((v) => v.id === item.id)?.scope === 'public' ? '全平台公开' : '组织可见'}
                    </span>
                  )}
                </div>
                <small>{item.settings.url}</small>
                {item.description && <p>{item.description}</p>}
                <p>
                  {item.settings.fields.join(' · ')}　{item.settings.limit} 条 / {item.settings.pages} 页
                </p>
                <small>
                  版本 {item.id.slice(0, 6)} · {date(item.created_at)} · 完成 {item.success}/{item.runs} 次
                </small>
                <details>
                  <summary>规则清单</summary>
                  <pre>{JSON.stringify({ settings: item.settings, spec: item.spec }, null, 2)}</pre>
                </details>
                {!!item.listed && (
                  <label>
                    定时采集
                    <select
                      aria-label={item.title + '的定时采集'}
                      disabled={!writable || !!busy}
                      value={item.hours}
                      onChange={(e) =>
                        act('正在更新计划', async () => {
                          await api(
                            root + '/editions/' + item.id + '/schedule',
                            post({ hours: Number(e.target.value) }),
                          );
                        })
                      }
                    >
                      {[0, 1, 6, 12, 24, 168].map((h) => (
                        <option key={h} value={h}>
                          {h ? '每 ' + h + ' 小时' : '关闭'}
                        </option>
                      ))}
                    </select>
                    {item.next_run && <small>下次运行 {new Date(item.next_run * 1000).toLocaleString('zh-CN')}</small>}
                  </label>
                )}
                {writable && (
                  <div className="actions">
                    <button className="major" disabled={!!busy} onClick={() => run('/editions/' + item.id + '/run')}>
                      <Play size={14} />
                      运行
                    </button>
                    {!!item.listed && workspace.role === 'admin' && !item.settings.profile && exchange.data && (
                      <>
                        {exchange.data.some((v) => v.id === item.id) && (
                          <button disabled={!!busy} onClick={() => share(item, false)}>
                            撤回分享
                          </button>
                        )}
                        {!exchange.data.some((v) => v.id === item.id && v.scope === 'tenant') && (
                          <button disabled={!!busy} onClick={() => share(item, true)}>
                            发布到组织
                          </button>
                        )}
                        {!exchange.data.some((v) => v.id === item.id && v.scope === 'public') && (
                          <button disabled={!!busy} onClick={() => share(item, true, 'public')}>
                            发布到公共商店
                          </button>
                        )}
                      </>
                    )}
                    <button disabled={!!busy} onClick={() => edit(item)}>
                      另存新版本
                    </button>
                    <button disabled={!!busy} onClick={() => listing(item)}>
                      {item.listed ? '下架并停用计划' : '验证并上架'}
                    </button>
                  </div>
                )}
              </article>
            ))}
          </div>
          {tab === 1 && !!templates.length && (
            <div className="results">
              <h2>Spider 原站模板</h2>
              <p className="hint">选择模板后可修改字段与条数。生成时会重新检查站点，验证通过后才能上架。</p>
              <div className="catalog results">
                {templates.map((item) => (
                  <article key={item.title} className="shelf">
                    <h2>{item.title}</h2>
                    <small>{item.text}</small>
                    <p>{item.fields}</p>
                    {writable && (
                      <div className="actions">
                        <button onClick={() => chooseTemplate(item)}>
                          使用模板 <ArrowRight size={15} />
                        </button>
                      </div>
                    )}
                  </article>
                ))}
              </div>
            </div>
          )}
          {!items.length && !(tab === 1 && templates.length) && (
            <div className="panel empty">
              {query.isPending
                ? '加载中…'
                : search
                  ? '没有匹配的爬虫。'
                  : tab === 1
                    ? '商店还没有爬虫。生成草稿并验证上架后，工作区成员即可复用。'
                    : '暂无草稿。生成规则后，可以先试跑再上架。'}
            </div>
          )}
        </>
      )}
      {tab === 3 && (
        <>
          <div className="bar">
            <h2>采集任务</h2>
            <button
              onClick={() => {
                page(undefined);
                void query.refetch();
              }}
            >
              <RefreshCw size={14} />
              最新记录
            </button>
          </div>
          {job && (
            <div className="panel">
              <div className="title">
                <h2>
                  {states[job.status]} · {job.rows.length} 条
                </h2>
                <small>
                  {job.pages} 页 ·{' '}
                  {job.market_action === 'reused'
                    ? '复用规则'
                    : job.market_action === 'generated'
                      ? '自动生成'
                      : '等待规则'}{' '}
                  · {reasons[job.stop_reason] ?? current?.progress}
                </small>
              </div>
              <p>{job.request.url}</p>
              <small>
                {job.request.fields.join(' / ')}　最多 {job.request.limit} 条、{job.request.pages} 页
              </small>
              {job.error && (
                <p role="alert" className="status">
                  {job.error}
                </p>
              )}
              <div className="actions">
                {writable &&
                  (ongoing(job) ? (
                    <button
                      disabled={!!busy || !!current?.cancel}
                      onClick={() =>
                        act('正在请求取消', async () => {
                          await api(jobPath + '/cancel', post());
                          await result.refetch();
                        })
                      }
                    >
                      {current?.cancel ? '等待当前页结束' : '取消任务'}
                    </button>
                  ) : (
                    <button disabled={!!busy} onClick={() => run('/jobs/' + selected + '/retry')}>
                      重新采集
                    </button>
                  ))}
                {job.rows.length > 0 && (
                  <>
                    {writable && (
                      <>
                        <button className="major" disabled={!!busy} onClick={() => save(true)}>
                          用 ChatBI 分析 <ArrowRight size={15} />
                        </button>
                        {current?.asset_id ? (
                          <Link href={dashboardLink({ ...base, view: 'assets', asset: current.asset_id })}>
                            查看已存文件
                          </Link>
                        ) : (
                          <button disabled={!!busy} onClick={() => save(false)}>
                            存入我的文件
                          </button>
                        )}
                      </>
                    )}
                    {['csv', 'json'].map((format) => (
                      <a key={format} href={apiRoot + jobPath + '/export?format=' + format} download>
                        下载 {format.toUpperCase()}
                      </a>
                    ))}
                  </>
                )}
              </div>
              <Records rows={job.rows} />
            </div>
          )}
          {jobs.map((item) => (
            <button
              key={item.id}
              className="job"
              aria-pressed={item.id === selected}
              onClick={() => {
                inspect(item.id);
                fail('');
                report('');
              }}
            >
              <span>
                {item.url}
                <small>
                  {date(item.created_at)} · {item.id.slice(0, 8)}
                </small>
              </span>
              <span>{item.count} 条</span>
              <span className={'tag' + (item.status === 'completed' ? ' success' : '')}>{states[item.status]}</span>
            </button>
          ))}
          {!jobs.length && <p className="empty">{query.isPending ? '加载中…' : '本页暂无采集记录。'}</p>}
          {jobs.length === 30 && (
            <div className="actions">
              <button
                onClick={() => {
                  page(jobs[29].position);
                  inspect('');
                }}
              >
                更早的记录
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
