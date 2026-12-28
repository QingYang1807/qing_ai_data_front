'use client';

import Link from 'next/link';
import { useEffect, useId, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft, ArrowRight, Check, ChevronDown, CircleAlert, Clock3, Download, ExternalLink, FileText, GitBranch,
  History, Loader2, Presentation, RefreshCw, Settings2, ShieldCheck,
} from 'lucide-react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { api, ApiError, apiRoot, post, roleNames, type Workspace } from './api';
import { dashboardLink } from './navigation';
import { Busy } from './shared';
import {
  accessPreview, active, checkedDetail, intervals, processing, readerRole, refreshPeriod, ruleFor, selectedVersion, userRule,
  consumers, productIds, productLink, switchProduct, sources, stages, states, type Detail, type Member, type Overview, type Policy, type SampleLimit, type Source, type Update,
} from './weekly-model';
import './weekly.css';

type Props = { workspace: Workspace; username: string };
type Controls = { submit: (action: Update) => void; busy: boolean };
const timestamp = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
  hour12: false,
});
const date = (value: string | number) => timestamp.format(new Date(typeof value === 'number' ? value * 1000 : value));
const options = { retry: false, gcTime: 0, refetchOnWindowFocus: 'always' } as const;

export default function Weekly(props: Props) {
  const [generation, reset] = useState(0);
  return <section className="ops-weekly">
    <Link className="ops-link" href={dashboardLink({ view: 'spider', workspace: props.workspace.id })}>
      <ArrowLeft size={15} /> Spider 采集
    </Link>
    <WeeklyView {...props} key={generation} retry={() => reset(n => n + 1)} />
  </section>;
}

function WeeklyView({ workspace, username, retry }: Props & { retry: () => void }) {
  const root = '/workspaces/' + workspace.id;
  const path = root + '/spider/weekly';
  const client = useQueryClient();
  const scope = ['weekly', username, workspace.id, workspace.role, useId()];
  const summaryKey = [...scope, 'summary'];
  const [settings, configure] = useState(false);
  const [selected, select] = useState('');
  const [message, notify] = useState('');
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);

  async function verify(signal: AbortSignal) {
    const user = await api<{ username: string }>('/session', { signal });
    if (user.username !== username) throw new Error('账号已切换，请刷新工作台。');
  }

  const change = useMutation({
    retry: false, gcTime: 0,
    mutationFn: async ({ path: action, body }: Update) => {
      const controller = new AbortController();
      pending.current = controller;
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]);
      await client.cancelQueries({ queryKey: scope });
      await verify(signal);
      const next = await api<Overview>(path + '/' + action, { ...post(body), signal });
      if (signal.aborted) return;
      client.setQueryData(summaryKey, next);
      if (action === 'revoke' || action === 'start' || action === 'sync') {
        configure(false);
        select('');
      }
      notify(({ policy: '阅读权限已保存', schedule: '同步设置已保存，下次采集生效。', start: '', sync: '', revoke: '' })[action]);
    },
  });
  const info = useQuery({
    ...options, queryKey: summaryKey,
    enabled: !change.isPending && !change.isError,
    queryFn: async ({ signal }) => {
      await verify(signal);
      return api<Overview>(path, { signal });
    },
    refetchInterval: query => query.state.error ? false : refreshPeriod(query.state.data),
  });
  const data = info.error || change.isError ? undefined : info.data;
  const manage = !!data?.admin && active(data.state) && settings;
  const version = selectedVersion(data, selected);
  const details = useQuery({
    ...options, queryKey: [...scope, 'details', data?.admin, version?.version_id, version?.digest],
    enabled: !!version && !manage && !change.isPending,
    queryFn: async ({ signal }) => {
      if (!version || !data) throw new Error('没有可查看的版本。');
      const item = await api<Detail>(path + '/versions/' + encodeURIComponent(version.version_id), { signal });
      return checkedDetail(data, version, item);
    },
  });
  const members = useQuery({
    ...options, queryKey: [...scope, 'members'], enabled: manage && !change.isPending,
    queryFn: ({ signal }) => api<{ items: Member[] }>(root + '/members', { signal }),
  });
  const download = useMutation({
    retry: false, gcTime: 0,
    mutationFn: async (kind: 'slides' | 'report') => {
      if (!data?.can_download || !version) throw new Error('请先确认下载权限与版本。');
      const controller = new AbortController();
      pending.current = controller;
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(30000)]);
      await verify(signal);
      const url = apiRoot + path + '/versions/' + encodeURIComponent(version.version_id) + '/' + kind;
      const response = await fetch(url, { signal, cache: 'no-store' });
      if (!response.ok) throw new ApiError(response.status, '无法下载该版本，请刷新并确认权限。');
      const blob = await response.blob();
      const slides = kind === 'slides';
      const expected = slides ? 'application/vnd.openxmlformats-officedocument.presentationml.presentation' : 'text/markdown';
      if (!blob.size || !blob.type.startsWith(expected)) throw new Error('下载文件格式异常，请稍后重试。');
      if (slides && version.slides_sha256 && window.crypto.subtle) {
        const digest = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
        const hex = Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2, '0')).join('');
        if (hex !== version.slides_sha256) throw new Error('演示文件与所选版本不一致，请重新下载。');
      }
      if (signal.aborted) return;
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'weekly-' + version.week_start + '-' + version.version_id.slice(0, 8) + (slides ? '.pptx' : '.md');
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 30000);
    },
  });

  const problem = change.error || info.error || download.error || (manage ? members.error : version && details.error);
  if (problem) return <div className="wk-blocked" role="alert">
    <CircleAlert size={24} /><h1>暂时无法打开需求周报</h1>
    <p>{problem.message}</p>
    {problem instanceof ApiError && problem.status === 403 &&
      <p>请确认已开通 Agent、资产库、处理任务和数据集，并向工作区管理员申请周报权限。</p>}
    <button className="ops-button" onClick={retry}>重新检查</button>
  </div>;
  if (!data) return <Busy label="正在核对周报权限" />;

  const busy = change.isPending || download.isPending;
  const enabled = active(data.state);
  const controls = { busy, submit(action: Update) { notify(''); change.mutate(action); } };
  return <>
    <header className="wk-header">
      <div className="ops-actions">
        <h1>需求周报</h1>
        <span className={'wk-state wk-' + data.state} role="status">{states[data.state]}</span>
      </div>
      <div className="ops-actions">
        {data.admin && enabled && <button className="ops-button" disabled={busy} aria-expanded={manage}
          onClick={() => { configure(!manage); notify(''); }}>
          <Settings2 size={16} />{manage ? '返回周报' : '更新与权限'}
        </button>}
        {data.admin && enabled && !manage &&
          <button className="ops-button ops-primary" disabled={busy || !data.available || processing(data.state)}
            onClick={() => controls.submit({ path: 'sync', body: {} })}>
            <RefreshCw size={15} className={processing(data.state) ? 'animate-spin' : ''} />
            {processing(data.state) ? '更新中' : data.state === 'failed' ? '重试同步' : '立即同步'}
          </button>}
        {(!data.admin || !data.available) && <button className="ops-button" onClick={() => void info.refetch()}
          disabled={busy || info.isFetching}><RefreshCw size={15} /> 刷新</button>}
      </div>
    </header>
    {!data.available && <p className="wk-warning" role="alert">交付服务尚未连接，暂时无法启用或同步。</p>}
    {enabled && <div className="wk-meta">
      <span><GitBranch size={15} />{sources[data.source].repo}</span>
      <span><Clock3 size={15} />{intervals[data.interval]}</span>
      <span>下次最多采集 {data.sample_limit ?? 20} 条</span>
      {data.last_at && <span>上次运行 {date(data.last_at)}</span>}
      {data.next_at && !processing(data.state) && <span>下次运行 {date(data.next_at)}</span>}
    </div>}
    {!manage && <Pipeline key={data.state} info={data} />}
    {data.state === 'failed' && <p className="wk-warning" role="alert">{data.error || '本次同步失败，请联系管理员重试。'}
      {data.versions.length > 0 && ' 本次没有发布。下方保留上次通过质检的版本。'}</p>}
    {message && <p className="wk-note" role="status"><Check size={16} />{message}</p>}
    {data.admin && !!data.unconfirmed && Object.values(data.unconfirmed).some(n => n > 0) &&
      <details className="wk-receipts">
        <summary>独立产品中仍在使用或尚未确认清理的页面</summary>
        <p>{productIds.map(k => consumers[k].title + ' ' + (data.unconfirmed?.[k] || 0)).join(' · ')}</p>
        <p>打开的页面会定期验权。失联的页面需等清理回执。此处不含个人已下载的文件。</p>
      </details>}
    {!enabled && data.admin && <Setup key={data.state} info={data} {...controls} />}
    {manage && data.policy &&
      (members.data ? <AccessSettings info={data} members={members.data.items} policy={data.policy}
        key={JSON.stringify([data.policy, data.interval, data.sample_limit])} {...controls} /> : <Busy label="正在读取工作区成员" />)}
    {enabled && !manage && (data.state === 'failed' || !data.error) && <>
      {data.stage === 'unchanged' && <p className="wk-note wk-reused">本次样本没有变化，沿用上次交付版本。</p>}
      {processing(data.state) && <p className="wk-note" role="status">
        <Loader2 size={16} className="animate-spin" />{data.state === 'queued' ? '等待采集' : '正在生成周报'}
        {version ? '，下方为已交付版本。' : '，完成后将自动显示。'}
      </p>}
      {!!data.versions.length && <div className="wk-version">
        <label><History size={16} /> 交付版本
          <select value={selected} disabled={busy} onChange={e => select(e.target.value)}>
            <option value="">{data.state === 'failed' ? '上次成功版本' : '最新版本'} · {date(data.versions[0].as_of)}</option>
            {data.versions.slice(1).map(v => <option key={v.version_id} value={v.version_id}>
              {date(v.as_of)} · {v.version_id.slice(0, 8)}
            </option>)}
          </select>
        </label>
        <span>按上海时间归入采集周 · 共 {data.versions.length} 版</span>
      </div>}
      {version && !!data.products?.length && <nav className="wk-products" aria-label="在独立产品中打开">
        <strong>{selected ? '打开此版本' : '跟随最新版本'}</strong>
        {productIds.filter(id => data.products?.includes(id)).map(id =>
          <a key={id} className="ops-link" href={productLink(id, workspace.id, selected)} target="_blank" rel="noreferrer">
            {consumers[id].title}<ExternalLink size={14} />
          </a>)}
      </nav>}
      {version ? details.data
        ? <Report key={version.version_id} detail={details.data} admin={data.admin}
            download={data.can_download ? download.mutate : undefined} busy={busy} />
        : <Busy label="正在核对问数结果与版本" />
        : !!selected && <button className="ops-link" onClick={() => select('')}>此版本已移出历史，查看最新版本</button>}
    </>}
  </>;
}

function Pipeline({ info }: { info: Overview }) {
  const [expanded, expand] = useState(false);
  const id = useId();
  const current = Object.keys(stages).indexOf(info.stage);
  const pipeline = <ol id={id} className="wk-pipeline" aria-label="交付进度">
    {Object.entries(stages).map(([stage, name], i) => {
      const reused = info.stage === 'unchanged' && i > Object.keys(stages).indexOf('quality');
      const done = !reused && (info.state === 'ready' || current > i);
      const here = stage === info.stage;
      return <li key={stage} className={done ? 'done' : here && info.state === 'failed' ? 'failed' : ''}
        aria-current={here ? 'step' : undefined}>
        <span>{done ? <Check size={15} /> : reused ? <History size={14} aria-label="沿用上次结果" /> : i + 1}</span>{name}
      </li>;
    })}
  </ol>;
  if (info.state !== 'ready') return pipeline;
  return <div>
    <button className="wk-progress-toggle" aria-expanded={expanded} aria-controls={id}
      onClick={() => expand(!expanded)}>
      <Check size={16} />
      {info.stage === 'unchanged' ? '本次沿用上版' : '6 个步骤已完成'}
      <ChevronDown size={16} />
    </button>
    {pipeline}
  </div>;
}

type Schedule = { interval: number; sample_limit: SampleLimit };

function SyncOptions({ value, change }: { value: Schedule; change: (value: Schedule) => void }) {
  return <div className="wk-options">
    <label className="wk-frequency">更新频率
      <select value={value.interval} onChange={e => change({ ...value, interval: Number(e.target.value) })}>
        {Object.entries(intervals).map(([n, name]) => <option key={n} value={n}>{name}</option>)}
      </select>
    </label>
    <label className="wk-frequency">每次采集上限
      <select value={value.sample_limit} onChange={e =>
        change({ ...value, sample_limit: e.target.value === '10' ? 10 : 20 })}>
        <option value="10">10 条</option><option value="20">20 条</option>
      </select>
    </label>
  </div>;
}

function Setup({ info, submit, busy }: Controls & { info: Overview }) {
  const [source, choose] = useState<Source>(info.source);
  const [options, schedule] = useState<Schedule>({ interval: info.interval, sample_limit: info.sample_limit ?? 20 });
  const [approved, consent] = useState(false);
  return <div className="wk-panel wk-start">
    <fieldset disabled={busy}>
      <legend>跟踪哪个项目的功能需求？</legend>
      <p>每次读取 GitHub 最近最多 {options.sample_limit} 条开放的功能请求，排除合并请求并去重。结果只代表本次样本。</p>
      <div className="wk-sources">
        {(Object.keys(sources) as Source[]).map(key => <label key={key}>
          <input type="radio" name="weekly-source" value={key} checked={key === source}
            onChange={() => { choose(key); consent(false); }} />
          <strong>{sources[key].title}</strong>
          <span>{sources[key].use}</span>
          <small>{sources[key].repo}</small>
        </label>)}
      </div>
      <SyncOptions value={options} change={value => { schedule(value); consent(false); }} />
      <label className="wk-check">
        <input type="checkbox" checked={approved} onChange={e => consent(e.target.checked)} />
        <span>我同意采集 {sources[source].title} 公开需求，自动分类并在本工作区发布周报和演示文稿。
          默认仅管理员可查看周报，Spider 原始记录沿用工作区权限。</span>
      </label>
      <button className="ops-button ops-primary" disabled={!approved || !info.available || busy}
        onClick={() => submit({ path: 'start', body: { source, ...options, approved: true } })}>
        启用并立即生成 <ArrowRight size={16} />
      </button>
    </fieldset>
  </div>;
}

function AccessSettings({ info, members, policy, busy, submit }: Controls & {
  info: Overview; members: Member[]; policy: Policy;
}) {
  const [options, schedule] = useState<Schedule>({ interval: info.interval, sample_limit: info.sample_limit ?? 20 });
  const [rule, setRule] = useState(policy);
  const [confirmed, confirm] = useState(false);
  const readers = members.filter(member => readerRole(member) !== 'admin');
  const previous = Object.keys(rule.users).filter(user => !readers.some(member => member.username === user));
  return <div className="wk-grid">
    <section className="wk-panel">
      <h2><ShieldCheck size={19} /> 阅读权限</h2>
      <p>管理员始终可管理。个人设置优先于角色，未指定时跟随角色。</p>
      <fieldset disabled={busy}>
        <legend>允许查看的角色</legend>
        <div className="ops-actions">
          {(['editor', 'viewer'] as const).map(role => <label key={role} className="wk-check">
            <input type="checkbox" checked={rule.roles.includes(role)} onChange={e => setRule({
              ...rule, roles: e.target.checked ? [...rule.roles, role] : rule.roles.filter(item => item !== role),
            })} />
            {roleNames[role]}
          </label>)}
        </div>
        <h3>按成员调整</h3>
        <p>以下权限以成员已开通 Agent、资产库、处理任务和数据集为前提。</p>
        <div className="wk-members">
          {!readers.length && <p>工作区暂时没有其他成员。</p>}
          {readers.map(member => {
            const { current, pending } = accessPreview(policy, rule, member);
            return <label key={member.username}>
              <span>{member.username}<small>{roleNames[readerRole(member)]}</small>
                <span className="wk-permission">当前{current}
                  {pending && <strong>待保存 · {pending}</strong>}
                </span>
              </span>
              <select aria-label={member.username + ' 的阅读权限'} value={userRule(rule, member.username)}
                onChange={e => setRule(ruleFor(rule, member.username, e.target.value as 'allow' | 'deny' | 'inherit'))}>
                <option value="inherit">跟随角色</option><option value="allow">允许</option><option value="deny">拒绝</option>
              </select>
            </label>;
          })}
          {previous.map(user => <div key={user}>{user} 已不在可设置的成员中。
            <button className="ops-link" onClick={() => setRule(ruleFor(rule, user, 'inherit'))}>移除旧规则</button>
          </div>)}
        </div>
        <label className="wk-check">
          <input type="checkbox" checked={rule.download} onChange={e => setRule({ ...rule, download: e.target.checked })} />
          允许获授权的读者下载报告和 PPTX
        </label>
        <p>撤权后无法收回已下载到个人设备的文件。</p>
        <h3>同步到独立产品</h3>
        <p>使用当前浏览器登录的 DataOps 账号，沿用上方权限。只提供已发布的汇总和文档，不共享原帖。</p>
        {productIds.map(id => <label key={id} className="wk-check wk-product">
          <input type="checkbox" checked={!!rule.products?.includes(id)}
            onChange={e => setRule(switchProduct(rule, id, e.target.checked))} />
          <span>{consumers[id].title}<small>{consumers[id].usage}</small></span>
        </label>)}
        <p>关闭产品后停止同步，下次验权时清除该产品页面。DataOps 原版和其他已授权产品继续可用。</p>
        <button className="ops-button ops-primary" disabled={busy || !!previous.length || JSON.stringify(policy) === JSON.stringify(rule)}
          onClick={() => submit({ path: 'policy', body: rule })}>保存阅读权限</button>
      </fieldset>
    </section>
    <div className="ops-stack">
      <section className="wk-panel">
        <h2><Clock3 size={18} /> 同步设置</h2>
        <p>当前项目为 {sources[info.source].title}。调整频率和上限会保留已交付版本，下次采集生效。</p>
        <SyncOptions value={options} change={schedule} />
        <button className="ops-button" disabled={busy ||
          (options.interval === info.interval && options.sample_limit === (info.sample_limit ?? 20))}
          onClick={() => submit({ path: 'schedule', body: options })}>保存同步设置</button>
      </section>
      <section className="wk-panel">
        <h2>撤销周报</h2>
        <p>更换项目需先撤销。此操作将停止更新，清除当前工作区的全部周报版本、授权和下载入口。Spider 原始记录、审计和个人已下载副本会保留。</p>
        <label className="wk-check"><input type="checkbox" checked={confirmed} onChange={e => confirm(e.target.checked)} />
          我确认清除全部历史周报</label>
        <button className="ops-button ops-danger" disabled={!confirmed || busy}
          onClick={() => submit({ path: 'revoke', body: { confirm: true } })}>撤销并清除历史</button>
      </section>
    </div>
  </div>;
}

function Report({ detail, admin, download, busy }: {
  detail: Detail; admin: boolean; download?: (kind: 'slides' | 'report') => void; busy: boolean;
}) {
  const [topic, choose] = useState('');
  const links = detail.links.filter(item => !topic || item.topic === topic);
  return <div className="ops-stack">
    <div className="wk-grid">
      <section className="wk-panel">
        <div className="wk-kicker">ChatBI 问数</div>
        <h2>{detail.question === '按 topic 统计 source_count' ? '每个主题有多少条需求？' : detail.question}</h2>
        <div className="wk-totals"><strong>{detail.total}</strong> 条公开需求
          <span>{detail.rows.length} 个主题 · 排除 {detail.excluded} 条</span>
        </div>
        {admin && <div className="wk-filter">
          <span role="status">{topic ? '已筛选“' + topic + '” · ' + links.length + ' 条原帖' : '点击主题可筛选下方原帖。'}</span>
          {topic && <button className="ops-link" onClick={() => choose('')}>清除筛选</button>}
        </div>}
        <ul className="wk-bars" aria-label="需求主题分布">
          {detail.rows.map(item => {
            const label = <>
              <span>{item.topic}</span>
              <span className="wk-track"><span style={{ width: (item.source_count / detail.total) * 100 + '%' }} /></span>
              <strong>{item.source_count} 条</strong>
            </>;
            return <li key={item.topic}>{admin ?
              <button onClick={() => choose(topic === item.topic ? '' : item.topic)} aria-pressed={topic === item.topic}
                title="按主题筛选下方原帖">{label}</button> : <div>{label}</div>}</li>;
          })}
        </ul>
        <p>按本次采集的去重样本统计，本版采集上限为 {detail.sample_limit ?? 20} 条。</p>
      </section>
      <aside className="wk-panel wk-files">
        <div className="wk-kicker">报告中心 · PPT Studio</div>
        <h2>{detail.week_start} 当周</h2>
        <p>来源 {detail.source}<br />采集于 {date(detail.as_of)}（上海时间）</p>
        {download ? <>
          <button className="ops-button ops-primary" disabled={busy} onClick={() => download('slides')}>
            <Presentation size={17} />下载演示文稿 PPTX<Download size={15} />
          </button>
          <button className="ops-button" disabled={busy} onClick={() => download('report')}>
            <FileText size={17} />下载报告 Markdown<Download size={15} />
          </button>
        </> : <p>你可以在线阅读，下载需要管理员授权。</p>}
        <details>
          <summary>版本追溯</summary>
          <dl>
            {[
              ['周报版本', detail.version_id], ['运行记录', detail.run_id], ['Spider 任务', detail.job_id],
              ['ChatBI 数据源', detail.dataset_id], ['动态卡片', detail.card_id], ['ChatBI 查询', detail.question],
              ['报告编号', detail.report_id], ['报告修订', detail.revision_id],
              ['统计摘要', detail.digest],
              ['PPTX · SHA-256', detail.slides_sha256],
            ].map(([name, value]) => value && <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}
          </dl>
        </details>
      </aside>
    </div>
    {admin && !!detail.links.length &&
      <details className="wk-panel wk-links" key={topic} open={!!topic}>
        <summary>需求雷达 · {topic || '全部原帖'}（{links.length}）</summary>
        {topic && <button className="ops-link" onClick={() => choose('')}>清除主题筛选</button>}
        {links.map(item => <a key={item.url} href={item.url} target="_blank" rel="noreferrer">
          <span>{item.topic}</span><strong>{item.title}</strong><ExternalLink size={14} />
        </a>)}
      </details>}
    <article className="wk-panel wk-report">
      <div className="wk-kicker">报告正文</div>
      <Markdown remarkPlugins={[remarkGfm]} skipHtml unwrapDisallowed allowedElements={[
        'h1','h2','h3','h4','p','strong','em','ul','ol','li','blockquote','pre','code','table','thead',
        'tbody','tr','td','th','br','hr',
      ]}>{detail.markdown}</Markdown>
    </article>
  </div>;
}
