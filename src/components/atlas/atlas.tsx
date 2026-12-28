'use client';

import { useQuery } from '@tanstack/react-query';
import {
  ArrowLeft,
  ArrowUpRight,
  Bookmark,
  BookOpen,
  ChartNoAxesCombined,
  ChevronDown,
  ChevronRight,
  ChevronsDown,
  CircleHelp,
  CloudSun,
  Database,
  Download,
  Earth,
  Factory,
  Globe2,
  Grid2X2,
  HeartPulse,
  Landmark,
  Layers3,
  LayoutGrid,
  List,
  MapPin,
  Network,
  RefreshCcw,
  Satellite,
  Search,
  SearchX,
  SlidersHorizontal,
  Sprout,
  TrainFront,
  Trophy,
  Users,
  X,
  Zap,
  type LucideIcon,
} from 'lucide-react';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  assemble,
  type Entry,
  type Filter,
  type Index,
  displayCount as number,
  emptyIndex,
  initial,
  kinds,
  label,
  regions,
  search,
  topics,
  seriesUrl,
  suggestEnglish,
  parseQuery,
} from './catalog';
import international from './topics.json';
import national from './local.json';
import { Details, Online, Panel, download, external } from './panels';

const curated = [...international, ...national];
const icons: Record<string, LucideIcon> = {
  '': LayoutGrid,
  综合目录: Layers3,
  经济金融: ChartNoAxesCombined,
  贸易企业: Factory,
  人口社会: Users,
  医疗健康: HeartPulse,
  地理空间: Satellite,
  气候环境: CloudSun,
  能源资源: Zap,
  农业食品: Sprout,
  交通物流: TrainFront,
  科技教育: BookOpen,
  互联网与AI: Network,
  文化体育: Trophy,
};
const pins = [
  ['北美洲', 22, 31],
  ['南美洲', 34, 72],
  ['欧洲', 53, 25],
  ['非洲', 53, 60],
  ['亚洲', 76, 37],
  ['大洋洲', 87, 78],
] as const;
const storeKey = 'dataops:atlas:bookmarks:v1';
function Tile({ entry }: { entry: Entry }) {
  const icon =
    entry.kind === '统计指标'
      ? ChartNoAxesCombined
      : entry.kind === '开放门户'
        ? Landmark
        : (
            {
              'world-bank': Globe2,
              'un-data': Earth,
              imf: Landmark,
              owid: ChartNoAxesCombined,
              comtrade: Factory,
              who: HeartPulse,
            } as Record<string, LucideIcon>
          )[entry.id] ||
          icons[entry.topic] ||
          Database;
  const Icon = icon;
  const tone =
    (
      { 'world-bank': 'blue', 'un-data': 'sky', imf: 'violet', owid: 'jade', comtrade: 'orange', who: 'sky' } as Record<
        string,
        string
      >
    )[entry.id] ||
    ['blue', 'jade', 'orange', 'violet', 'sky', 'jade', 'sky', 'orange', 'jade', 'violet', 'blue', 'violet', 'orange'][
      topics.indexOf(entry.topic)
    ];
  return (
    <span className={'at-tile ' + tone}>
      <Icon size={23} strokeWidth={1.85} />
    </span>
  );
}
function Picker({
  title,
  value,
  change,
  children,
  icon: Icon,
}: {
  title: string;
  value: string;
  change: (v: string) => void;
  children: React.ReactNode;
  icon?: LucideIcon;
}) {
  return (
    <label className={'at-select' + (value ? ' active' : '')}>
      {Icon && <Icon size={15} />}
      <span>{title}</span>
      <ChevronDown size={14} />
      <select value={value} aria-label={title} onChange={(e) => change(e.target.value)}>
        {children}
      </select>
    </label>
  );
}
function Edition({ data, onClose }: { data: Index; onClose: () => void }) {
  return (
    <Panel title="目录来源与覆盖范围" onClose={onClose}>
      <p>目录快照 {data.asOf || '读取中'}，按入口网址去重。同一机构可能提供多个数据库。</p>
      <div className="at-guide">
        <b>精选来源</b>
        <p>整理常用机构、可查内容和获取步骤。访问条件描述常见入口，具体数据的收费、许可和配额以原站为准。</p>
        <b>开放门户</b>
        <p>
          来自{' '}
          <a href="https://public.opendatasoft.com/explore/dataset/open-data-sources/information/" {...external}>
            Open Data Inception
          </a>
          （{data.modified}，公共领域），过滤已标错及格式异常的网址。其余链接未逐条验证。
        </p>
        <b>统计指标</b>
        <p>
          来自{' '}
          <a href="https://datatopics.worldbank.org/world-development-indicators/" {...external}>
            世界银行 WDI
          </a>
          。指标数代表定义数量，各地实际可用年份和指标不同。查看时向世界银行发送所选地区和指标代码。
        </p>
        <b>地图与搜索</b>
        <p>
          地图数字按来源归属地统计，跨全球的来源和指标不计入大洲。搜索地区加主题时也展示相关全球来源。底图由{' '}
          <a href="https://www.naturalearthdata.com/" {...external}>
            Natural Earth
          </a>{' '}
          生成，仅作检索示意。
        </p>
      </div>
      <p>收藏仅存在当前浏览器，使用同一浏览器的人可见。导出清单会包含所有符合筛选的条目。</p>
    </Panel>
  );
}

export default function Atlas({ snapshot }: { snapshot?: Index }) {
  const workspace =
    snapshot || process.env.NEXT_PUBLIC_ATLAS_PREVIEW === '1' ? 'https://data.qingyang.ai/dashboard' : '/dashboard';
  const [filter, setFilter] = useState<Filter>(initial);
  const [saved, setSaved] = useState<Set<string>>(new Set());
  const [storageIssue, setStorageIssue] = useState(false);
  const [onlySaved, setOnlySaved] = useState(false);
  const [panel, setPanel] = useState<Entry | 'online' | 'info'>();
  const [list, setList] = useState(false);
  const [limit, setLimit] = useState(24);
  const box = useRef<HTMLInputElement>(null);
  const browser = useRef<HTMLDivElement>(null);
  const index = useQuery({
    queryKey: ['atlas-index'],
    initialData: snapshot,
    staleTime: Infinity,
    retry: 1,
    queryFn: async () => {
      const r = await fetch('/atlas/index.json', { credentials: 'omit' });
      if (!r.ok) throw new Error('目录加载失败');
      const data: Index = await r.json();
      if (!Array.isArray(data.indicators) || !data.places || !Array.isArray(data.portals))
        throw new Error('目录不完整');
      return data;
    },
  });
  const data = index.data || emptyIndex;
  const { places } = data;
  const entries = useMemo(() => assemble(curated, data), [data]);
  const totals = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const entry of entries) {
      const region = places[entry.scope]?.region || entry.scope;
      counts[region] = (counts[region] || 0) + 1;
    }
    return counts;
  }, [entries, places]);
  const { items, area, byTopic, byKind, year, city } = useMemo(
    () => search(entries, places, filter, onlySaved ? saved : undefined),
    [entries, places, filter, saved, onlySaved],
  );
  const bookmarks = useMemo(() => entries.filter((e) => saved.has(e.id)).length, [entries, saved]);
  const close = () => setPanel(undefined);
  function update(change: Partial<Filter>) {
    const next = { ...filter, ...change };
    setFilter(next);
    setLimit(24);
    // Hash parameters keep searches out of access logs and referrers.
    const params = new URLSearchParams();
    for (const key of Object.keys(initial) as (keyof Filter)[])
      if (next[key] !== initial[key]) params.set(key, next[key]);
    history.replaceState(history.state, '', location.href.split('#')[0] + (params.size ? '#' + params : ''));
  }
  function selectArea(area: string) {
    const parsed = parseQuery(filter.q, places);
    const q = parsed.area ? [parsed.keywords, parsed.year].filter(Boolean).join(' ') : filter.q;
    update({ area, q });
  }
  function reset() {
    setOnlySaved(false);
    update(initial);
  }
  function toggle(id: string) {
    const next = new Set(saved);
    if (!next.delete(id)) next.add(id);
    setSaved(next);
    try {
      localStorage.setItem(storeKey, JSON.stringify([...next]));
      setStorageIssue(false);
    } catch {
      setStorageIssue(true);
    }
  }
  useEffect(() => {
    function restore() {
      const params = new URLSearchParams(location.hash.slice(1));
      const kind = kinds.find((k) => k === params.get('kind')) || '全部';
      setFilter({
        ...initial,
        kind,
        ...Object.fromEntries(
          ['q', 'area', 'format', 'topic', 'access'].map((key) => [key, (params.get(key) || '').slice(0, 120)]),
        ),
      });
      setLimit(24);
    }
    function sync() {
      try {
        const ids = JSON.parse(localStorage.getItem(storeKey) || '[]');
        if (Array.isArray(ids)) setSaved(new Set(ids.filter((id) => typeof id === 'string')));
      } catch {
        setStorageIssue(true);
      }
    }
    function shortcut(e: KeyboardEvent) {
      if (
        e.key === '/' &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey &&
        !document.querySelector('dialog[open]') &&
        !(e.target instanceof HTMLInputElement) &&
        !(e.target instanceof HTMLSelectElement)
      ) {
        e.preventDefault();
        box.current?.focus();
      }
    }
    restore();
    sync();
    window.addEventListener('hashchange', restore);
    window.addEventListener('storage', sync);
    window.addEventListener('keydown', shortcut);
    return () => {
      window.removeEventListener('hashchange', restore);
      window.removeEventListener('storage', sync);
      window.removeEventListener('keydown', shortcut);
    };
  }, []);
  function exportList() {
    download('清扬数据源地图-' + data.asOf + '.csv', [
      [
        '类型',
        '名称',
        '机构',
        '地区',
        '领域',
        '访问条件',
        '获取方式',
        '说明',
        '链接',
        '接口或文档',
        '来源',
        '快照日期',
      ],
      ...items.map((e) => [
        e.kind,
        e.name,
        e.publisher,
        label(places, e.scope),
        e.topic,
        e.access,
        e.formats.join(' / '),
        e.description,
        e.url,
        e.kind === '统计指标' ? seriesUrl(e.id, places[area]?.iso || 'WLD') : e.api || '',
        e.kind === '开放门户'
          ? 'Open Data Inception'
          : e.kind === '统计指标'
            ? 'World Bank / World Development Indicators'
            : '清扬 DataOps',
        data.asOf,
      ]),
    ]);
  }
  const active = onlySaved || Object.entries(initial).some(([key, v]) => filter[key as keyof Filter] !== v);
  const filters = (
    <div className="at-filters">
      <Picker title={label(places, area) || '国家或地区'} value={area} icon={MapPin} change={selectArea}>
        <option value="">全部地区</option>
        <option value="全球">全球性来源</option>
        {regions.map((region) => (
          <optgroup key={region} label={region}>
            <option value={region}>{region}全区</option>
            {Object.entries(places)
              .filter(([, p]) => p.region === region)
              .sort(([, a], [, b]) => a.name.localeCompare(b.name, 'zh-CN'))
              .map(([code, p]) => (
                <option key={code} value={code}>
                  {p.name} · {code}
                </option>
              ))}
          </optgroup>
        ))}
      </Picker>
      <Picker title={filter.format || '获取方式'} value={filter.format} change={(format) => update({ format })}>
        <option value="">所有方式</option>
        {[...new Set(entries.flatMap((e) => e.formats))].sort().map((f) => (
          <option key={f}>{f}</option>
        ))}
      </Picker>
      <Picker title={filter.access || '访问条件'} value={filter.access} change={(access) => update({ access })}>
        <option value="">所有条件</option>
        {['开放', '需注册', '部分开放', '付费', '待核实'].map((a) => (
          <option key={a}>{a}</option>
        ))}
      </Picker>
      {active && (
        <button className="at-reset" onClick={reset}>
          <RefreshCcw size={13} />
          重置
        </button>
      )}
    </div>
  );
  return (
    <div className="at-root">
      <header className="at-top">
        <div className="at-wrap">
          <a href={workspace} className="ops-brand">
            <span className="ops-brand-icon">
              <Database size={20} />
            </span>
            清扬 DataOps
          </a>
          <span className="at-slash">/</span>
          <span className="at-section">数据源地图</span>
          <nav>
            <button
              aria-pressed={onlySaved}
              onClick={() => {
                update(initial);
                setOnlySaved(!onlySaved);
              }}
            >
              <Bookmark size={17} fill={onlySaved ? 'currentColor' : 'none'} />
              我的收藏{bookmarks > 0 && <b>{bookmarks}</b>}
            </button>
            <a href={workspace} className="at-soft">
              <ArrowLeft size={16} />
              工作台
            </a>
          </nav>
        </div>
      </header>
      <main>
        <section className="at-hero">
          <div className="at-wrap">
            <div className="at-intro">
              <h1>全球数据源地图</h1>
              {index.data ? (
                <p>
                  探索 <b>{number(entries.length - data.indicators.length)}</b> 个数据入口，检索{' '}
                  <b>{number(data.indicators.length)}</b> 项世界发展指标
                </p>
              ) : (
                <p>{index.isError ? '已载入精选来源，扩展目录暂不可用' : '正在读取全球数据目录…'}</p>
              )}
              <form
                role="search"
                className="at-search"
                onSubmit={(e) => {
                  e.preventDefault();
                  browser.current?.focus({ preventScroll: true });
                  browser.current?.scrollIntoView({ block: 'start' });
                }}
              >
                <Search size={21} />
                <input
                  type="text"
                  aria-label="搜索数据源"
                  ref={box}
                  value={filter.q}
                  maxLength={120}
                  placeholder="搜索数据、机构或国家"
                  onChange={(e) =>
                    update({ q: e.target.value, area: parseQuery(e.target.value, places).area ? '' : filter.area })
                  }
                />
                {filter.q ? (
                  <button
                    type="button"
                    aria-label="清空关键词"
                    onClick={() => {
                      update({ q: '' });
                      box.current?.focus();
                    }}
                  >
                    <X size={17} />
                  </button>
                ) : (
                  <kbd>/</kbd>
                )}
                <button className="at-main">搜索</button>
              </form>
              <div className="at-hot">
                <span>热门搜索</span>
                {['中国 GDP', '碳排放', '上市公司', '卫星影像'].map((q) => (
                  <button
                    key={q}
                    onClick={() => {
                      setOnlySaved(false);
                      update({ ...initial, q });
                    }}
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>
            <div className="at-map" role="group" aria-label="按大洲筛选数据入口">
              {pins.map(([name, x, y]) => (
                <button
                  key={name}
                  style={{ left: x + '%', top: y + '%' }}
                  aria-pressed={(places[area]?.region || area) === name}
                  aria-label={name + ' ' + (totals[name] || 0) + ' 个入口'}
                  onClick={() => {
                    selectArea(area === name ? '' : name);
                  }}
                >
                  <span className="at-dot" />
                  <span>
                    {name} <b>{index.data ? number(totals[name] || 0) : '·'}</b>
                  </span>
                </button>
              ))}
            </div>
          </div>
        </section>
        <div className="at-wrap at-body" tabIndex={-1} aria-label="筛选与结果" ref={browser}>
          <aside>
            <h2>
              <SlidersHorizontal size={16} />
              主题领域
            </h2>
            <div className="at-categories">
              {['', ...topics].map((t) => {
                const Icon = icons[t];
                return (
                  <button key={t} aria-pressed={filter.topic === t} onClick={() => update({ topic: t })}>
                    <Icon size={17} />
                    {t || '全部领域'}
                    <span>{number(byTopic.get(t) || 0)}</span>
                  </button>
                );
              })}
            </div>
            <button className="at-info" onClick={() => setPanel('info')}>
              <CircleHelp size={15} />
              收录说明
            </button>
          </aside>
          <section className="at-results" aria-label="检索结果">
            <div className="at-tabs">
              <div>
                {kinds.map((kind) => (
                  <button key={kind} aria-pressed={filter.kind === kind} onClick={() => update({ kind })}>
                    {kind}
                    <small>{number(byKind.get(kind) || 0)}</small>
                  </button>
                ))}
              </div>
              <button className="at-remote" onClick={() => setPanel('online')}>
                <Globe2 size={16} />
                联网检索
                <ArrowUpRight size={14} />
              </button>
            </div>
            <div className="at-tools">
              {filters}
              <div className="at-display">
                <span className="at-amount">{number(items.length)} 条结果</span>
                <button disabled={!items.length || index.isPending} title="导出所有筛选结果为 CSV" onClick={exportList}>
                  <Download size={15} />
                  导出清单
                </button>
                <div>
                  <button className="at-icon" aria-pressed={!list} aria-label="卡片视图" onClick={() => setList(false)}>
                    <Grid2X2 size={16} />
                  </button>
                  <button className="at-icon" aria-pressed={list} aria-label="列表视图" onClick={() => setList(true)}>
                    <List size={17} />
                  </button>
                </div>
              </div>
            </div>
            <span aria-live="polite" className="sr-only">
              共 {items.length} 条结果
            </span>
            {index.isError && (
              <p className="at-hint" role="alert">
                扩展目录加载失败，当前仅展示精选来源。<button onClick={() => index.refetch()}>重试</button>
              </p>
            )}
            {storageIssue && (
              <p className="at-hint" role="alert">
                浏览器存储不可用，新收藏仅本次有效。
              </p>
            )}
            {onlySaved && (
              <p className="at-hint">
                我的收藏 · 仅保存在当前浏览器 <button onClick={reset}>查看全部</button>
              </p>
            )}
            {year && <p className="at-hint">检索年份 · {year} 年，打开统计指标可查看该年是否有数据。</p>}
            {area && (
              <p className="at-hint">
                当前地区 · {city || label(places, area)}{' '}
                {city
                  ? ' · 优先展示城市和全国来源，请在原站确认城市覆盖。'
                  : filter.q && ' · 全球来源需在原站确认当地覆盖情况'}
              </p>
            )}
            {filter.kind === '开放门户' && (
              <p className="at-hint">Open Data Inception 社区目录，链接和开放条件待核实。</p>
            )}
            <div className={'at-cards' + (list ? ' list' : '')}>
              {items.slice(0, limit).map((entry) => {
                const liked = saved.has(entry.id);
                return (
                  <article className="at-card" key={entry.id}>
                    <Tile entry={entry} />
                    <div className="at-name">
                      <h3>
                        <button onClick={() => setPanel(entry)} title={entry.name}>
                          {entry.name}
                        </button>
                      </h3>
                      <p title={entry.publisher}>{entry.publisher}</p>
                    </div>
                    <button
                      className="at-star at-icon"
                      aria-label={(liked ? '取消收藏' : '收藏') + entry.name}
                      aria-pressed={liked}
                      onClick={() => toggle(entry.id)}
                    >
                      <Bookmark size={17} fill={liked ? 'currentColor' : 'none'} />
                    </button>
                    <p className="at-desc">{entry.description}</p>
                    <div className="at-tags">
                      <span>{entry.kind === '精选来源' ? entry.topic : entry.kind}</span>
                      {entry.kind === '统计指标' && <span>{entry.id}</span>}
                      {entry.kind === '精选来源' &&
                        [...entry.formats]
                          .sort((a, b) => Number(b === 'API') - Number(a === 'API'))
                          .slice(0, 2)
                          .map((tag) => <span key={tag}>{tag}</span>)}
                      {entry.kind === '开放门户' && <span>{entry.topic}</span>}
                    </div>
                    <footer>
                      <Globe2 size={14} />
                      <span>
                        {entry.kind === '统计指标' && places[area]?.iso
                          ? places[area].name
                          : label(places, entry.scope)}
                      </span>
                      <i data-access={entry.access} />
                      {entry.access}
                      <ChevronRight size={16} />
                    </footer>
                  </article>
                );
              })}
            </div>
            {!items.length && !index.isPending && (
              <div className="at-empty">
                <SearchX size={35} />
                <h3>{onlySaved && !bookmarks ? '暂时没有收藏' : '目录中没有匹配结果'}</h3>
                <p>
                  {onlySaved && !bookmarks
                    ? '点击卡片右上角的书签，将常用数据源留在这里。'
                    : '可清除筛选，或把关键词发到其他数据平台检索。'}
                </p>
                <div>
                  <button className="at-soft" onClick={reset}>
                    查看全部
                  </button>
                  <button className="at-main" onClick={() => setPanel('online')}>
                    联网检索
                  </button>
                </div>
              </div>
            )}
            {items.length > limit && (
              <button className="at-more" onClick={() => setLimit((n) => n + 24)}>
                加载更多 · {limit} / {number(items.length)}
                <ChevronsDown size={16} />
              </button>
            )}
            <button className="at-info" onClick={() => setPanel('info')}>
              <CircleHelp size={15} />
              收录说明与数据来源 · {data.asOf}
            </button>
          </section>
        </div>
      </main>
      {panel === 'info' ? (
        <Edition data={data} onClose={close} />
      ) : panel === 'online' ? (
        <Online initial={filter.q} suggestion={suggestEnglish(filter.q, places)} onClose={close} />
      ) : (
        panel && (
          <Details
            {...{ places, area, year }}
            entry={panel}
            saved={saved.has(panel.id)}
            save={() => toggle(panel.id)}
            onClose={close}
          />
        )
      )}
    </div>
  );
}
