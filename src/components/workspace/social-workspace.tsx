'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Fragment, useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronDown, Download, Filter, Folder, Search as SearchIcon, Settings, X } from 'lucide-react';
import { api, type Workspace } from './api';
import { dashboardLink, canOpenView } from './navigation';
import {
  articleState,
  combine,
  dateLabel,
  dayString,
  mediaUrl,
  modes,
  platforms,
  states,
  submit,
  type Article,
  type Catalog,
  type Context,
  type Draft,
  type HistoryItem,
  type Mode,
  type Search,
  type SearchResult,
} from './social-model';
import { Reader } from './social-reader';
import { DeliveryDialog } from './social-delivery';
import { Dialog, Icon, Marked, Photo, Tick } from './social-shared';
import './social.css';

type Overlay = 'health' | 'more' | 'filters' | 'time' | 'export' | 'dataset' | 'history' | 'batch' | 'failed';
type Info = { workspace: Workspace; username: string };
type Reading = { id?: string; jump?: number; info?: boolean };
const empty: SearchResult = { id: '', trace_id: '', total: null, items: [], sources: [] };

export function SocialWorkspace({ workspace, username }: Info) {
  const params = useSearchParams(),
    favorites = params.get('tab') === 'favorites',
    history = params.get('history');
  const base = '/workspaces/' + encodeURIComponent(workspace.id) + '/social';
  const grants = workspace.permissions?.allowed ?? [],
    can = (key: string) => grants.includes(key);
  const identity = [username, workspace.id, workspace.permissions?.clock];
  const catalog = useQuery({
    queryKey: ['social-catalog', ...identity],
    queryFn: ({ signal }) => api<Catalog>(base + '/catalog', { signal }),
    enabled: can('page.social.view') && can('social.platform.list'),
    staleTime: 30000,
    retry: false,
  });
  const recent = useQuery({
    queryKey: ['social-history', username, workspace.id],
    queryFn: ({ signal }) => api<{ items: HistoryItem[] }>(base + '/history', { signal }),
    enabled: !!history && can('social.history.read'),
    retry: false,
  });
  const stars = useQuery({
    queryKey: ['social-favorites', ...identity],
    queryFn: ({ signal }) => api<{ items: Article[] }>(base + '/favorites', { signal }),
    enabled: favorites && can('favorites.list') && can('page.favorites.view'),
    retry: false,
    gcTime: 0,
  });
  if (
    !can('page.social.view') ||
    !can('social.platform.list') ||
    (favorites && (!can('favorites.list') || !can('page.favorites.view')))
  )
    return <p className="sm-load">当前工作区无权打开此页面。</p>;
  const error = catalog.error || (history && recent.error) || (favorites && stars.error);
  if (error)
    return (
      <p className="sm-load" role="alert">
        {error.message}
      </p>
    );
  if (!catalog.data || (favorites && !stars.data) || (history && can('social.history.read') && !recent.data))
    return <p className="sm-load">正在读取可用来源…</p>;
  const ctx: Context = {
    base,
    workspace: workspace.id,
    username,
    catalog: catalog.data,
    grants,
    can,
    sources: Object.fromEntries(catalog.data.platforms.map((p) => [p.id, p])),
  };
  const previous = recent.data?.items.find((i) => i.id === history);
  const key = JSON.stringify([identity, history, favorites, params.get('document')]);
  return (
    <Workbench
      key={key}
      ctx={ctx}
      previous={previous}
      bookmarks={favorites ? stars.data?.items : undefined}
      documentId={params.get('document') || undefined}
      sample={!!workspace.visual_fixture}
      openSources={canOpenView(workspace, 'sources')}
    />
  );
}

type Work = {
  ctx: Context;
  previous?: HistoryItem;
  bookmarks?: Article[];
  documentId?: string;
  sample: boolean;
  openSources: boolean;
};
function Workbench({ ctx, previous, bookmarks, documentId, sample, openSources }: Work) {
  const { can, catalog, sources, base, workspace, username } = ctx,
    cache = useQueryClient();
  const resume = previous || bookmarks ? undefined : catalog.restored,
    init = previous || resume?.search;
  const initialResult = bookmarks ? { ...empty, items: bookmarks, total: bookmarks.length } : resume?.result;
  const [query, setQuery] = useState(init?.query ?? ''),
    [channel, setChannel] = useState<Mode>(init?.channel || 'auto');
  const [chosen, setChosen] = useState<string[]>(init?.platforms?.filter((k) => sources[k]) ?? []);
  const [sort, setSort] = useState<Search['sort']>(init?.sort || 'relevance');
  const [filters, setFilters] = useState<Filters>({
    author: init?.author,
    from_date: init?.from_date,
    to_date: init?.to_date,
    status: init?.status,
  });
  const [range, setRange] = useState(() =>
    init?.from_date === dayString(6) && init?.to_date === dayString()
      ? '近 7 天'
      : init?.from_date || init?.to_date
        ? '自定义'
        : '不限时间',
  );
  const [pageItems, setPageItems] = useState(() => new Set(initialResult?.items.map((i) => i.id)));
  const [result, setResult] = useState<SearchResult | undefined>(initialResult),
    [submitted, setSubmitted] = useState<Search | undefined>(resume?.search);
  const [reading, setReading] = useState<Reading>({
    id: documentId || resume?.document_id || initialResult?.items[0]?.id,
  });
  const [picks, setPicks] = useState(new Set(resume?.selected ?? []));
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [notice, setNotice] = useState('');
  const [overlay, setOverlay] = useState<Overlay>(),
    [photo, setPhoto] = useState<string>(),
    [mobileRead, setMobileRead] = useState(false);
  const [menu, setMenu] = useState<'channel' | 'time' | 'sort'>();
  const controller = useRef<AbortController | null>(null),
    active = useRef(''),
    used = useRef(new Set<string>());
  const composing = useRef(false),
    list = useRef<HTMLDivElement>(null);
  const rows = result?.items || [],
    focused = rows.find((r) => r.id === reading.id);
  const failed = result?.sources.filter((i) => i.status === 'failed') || [];
  const choices = catalog.platforms.filter(
    (p) => p.channels.length && (channel === 'auto' || p.channels.includes(channel)),
  );
  const eligible = choices.map((v) => v.id),
    main = platforms.filter((k) => eligible.includes(k)),
    rest = choices.filter((p) => !platforms.includes(p.id));
  const selected = chosen.length ? chosen.filter((k) => eligible.includes(k)) : eligible;
  const canSearch = !!query.trim() && selected.length > 0 && can('social.query') && can('social.result.read');
  const closable = () => {
    setOverlay(undefined);
    setMenu(undefined);
  };
  useEffect(() => {
    const outside = (e: PointerEvent) => {
      if (!(e.target as Element).closest('.sm-menu')) setMenu(undefined);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenu(undefined);
    };
    window.addEventListener('pointerdown', outside);
    window.addEventListener('keydown', key);
    return () => {
      controller.current?.abort();
      window.removeEventListener('pointerdown', outside);
      window.removeEventListener('keydown', key);
    };
  }, []);
  function pick(key: string) {
    if (!eligible.includes(key)) return;
    setChosen((old) => (old.includes(key) ? old.filter((x) => x !== key) : [...old, key]));
  }
  function open(item: Article, info = false, jump?: number) {
    setReading({ id: item.id, info, jump });
    setMobileRead(window.matchMedia('(max-width: 1023px)').matches);
  }
  function toggle(id: string) {
    setPicks((old) => {
      const next = new Set(old);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }
  function stop() {
    const stopped = controller.current;
    stopped?.abort();
    setBusy(false);
    const id = active.current;
    active.current = '';
    if (id && can('social.query.cancel')) {
      setNotice('已停止接收结果，正在通知各来源取消。');
      void submit(base + '/search/' + encodeURIComponent(id) + '/cancel', {})
        .then(() => {
          if (controller.current === stopped) setNotice('已请求中止，已经发出的请求可能仍会计费。');
        })
        .catch((e) => {
          if (controller.current === stopped) setError('已停止接收结果。' + e.message);
        });
    }
  }
  async function run(input: Search, cursor?: string, retry?: string[]) {
    if (!input.query.trim() || !input.platforms.length || !can('social.query') || !can('social.result.read'))
      return;
    if (cursor && used.current.has(cursor)) return;
    if (controller.current && !controller.current.signal.aborted && active.current) stop();
    const id = crypto.randomUUID(),
      c = (controller.current = new AbortController());
    active.current = id;
    setBusy(true);
    setError('');
    setNotice('');
    setMenu(undefined);
    setOverlay(undefined);
    const fresh = !cursor && !retry;
    if (fresh) {
      used.current.clear();
      setResult(undefined);
      setSubmitted(input);
      setReading({});
      setMobileRead(false);
      if (picks.size) {
        setPicks(new Set());
        setNotice('新检索已清空之前的勾选。');
      }
    }
    try {
      const endpoint = retry ? '/search/' + encodeURIComponent(result!.id) + '/retry' : '/search';
      const response = await submit<SearchResult>(
        base + endpoint,
        retry ? { platforms: retry } : { ...input, cursor, request_id: id },
        c.signal,
        id,
      );
      if (c.signal.aborted || active.current !== id) return;
      if (cursor) used.current.add(cursor);
      const items = fresh ? response.items : combine(rows, response.items);
      setPageItems(new Set(response.items.map((i) => i.id)));
      setResult({
        ...response,
        items,
        cursor: response.cursor && !used.current.has(response.cursor) ? response.cursor : undefined,
      });
      if (fresh || !reading.id) setReading({ id: items[0]?.id });
      if (fresh && list.current) list.current.scrollTop = 0;
      if (can('social.history.read'))
        void cache.invalidateQueries({ queryKey: ['social-history', username, workspace] });
    } catch (e) {
      if (!c.signal.aborted) setError((e as Error).message);
    } finally {
      if (active.current === id) {
        setBusy(false);
        active.current = '';
      }
    }
  }
  function search(opts: Partial<Search> = {}) {
    if (!canSearch) return;
    const params = { query: query.trim(), platforms: selected, channel, sort, ...filters, ...opts };
    void run(params);
  }
  function changeFilters(next: Filters, label: string) {
    setRange(label);
    setFilters(next);
    closable();
    search({ author: undefined, status: undefined, from_date: undefined, to_date: undefined, ...next });
  }
  function recentDays(n: number) {
    changeFilters(
      { ...filters, from_date: n ? dayString(n - 1) : undefined, to_date: n ? dayString() : undefined },
      n ? '近 ' + n + ' 天' : '不限时间',
    );
  }
  async function saved(draft: Draft, res: { id: string; created: boolean; version: number }) {
    if (active.current) stop();
    const c = (controller.current = new AbortController());
    const value = draft.title?.trim() || draft.content?.trim().slice(0, 32) || draft.url || '';
    setError('');
    setNotice((res.created ? '已保存到资料库' : '已有同一份资料') + ' · 版本 ' + res.version);
    setQuery(value.slice(0, 80));
    setChosen([draft.platform]);
    setChannel('local');
    setFilters({});
    setRange('不限时间');
    setPicks(new Set());
    setSubmitted(undefined);
    setResult(undefined);
    setReading({});
    if (
      !sources[draft.platform]?.actions.includes('read') ||
      !can('social.document.read') ||
      !can('social.result.read')
    )
      return;
    try {
      const row = await api<Article>(base + '/documents/' + encodeURIComponent(res.id), { signal: c.signal });
      if (c.signal.aborted || controller.current !== c) return;
      cache.setQueryData(['social-document', ctx.username, ctx.workspace, res.id, '', ctx.grants], row);
      setResult({ ...empty, items: [row], total: 1 });
      setReading({ id: res.id });
      setPageItems(new Set([res.id]));
    } catch (e) {
      if (!c.signal.aborted && controller.current === c) setError('资料已入库，回读失败。' + (e as Error).message);
    }
  }
  async function favorite(item: Article) {
    try {
      await api(base + '/favorites/' + encodeURIComponent(item.id), { method: item.favorite ? 'DELETE' : 'PUT' });
      setResult(
        (old) =>
          old && {
            ...old,
            items: old.items
              .map((row) => (row.id === item.id ? { ...row, favorite: !row.favorite } : row))
              .filter((row) => !bookmarks || row.favorite),
          },
      );
      void cache.invalidateQueries({ queryKey: ['social-favorites', username, workspace] });
    } catch (e) {
      setError((e as Error).message);
    }
  }
  const shortSource = (id: string) => sources[id]?.name || id;
  const activeMessage = error || notice;
  const availableSources = catalog.platforms.filter((source) => source.channels.length);
  const unknown = availableSources.flatMap((source) =>
    source.channels
      .filter(
        (mode) =>
          mode !== 'local' &&
          !result?.sources.some((row) => row.platform === source.id && row.channel === mode && row.status !== 'cancelled'),
      )
      .map((mode) => source.name + ' · ' + modes[mode]),
  );
  return (
    <section className={'sm-work' + (mobileRead ? ' is-reading' : '')} aria-label="社媒检索">
      <header className="sm-top">
        <span data-qy-anchor="S-crumb">
          {openSources ? (
            <Link data-qy-action="S-crumb.sources" href={dashboardLink({ workspace, view: 'sources' })}>
              数据采集
            </Link>
          ) : (
            '数据采集'
          )}
          <span>/</span>社媒检索
        </span>
        {can('social.health.read') && (
          <button
            type="button"
            data-qy-anchor="S-health"
            data-qy-action="S-health.sources"
            onClick={() => setOverlay('health')}
          >
            <i data-state={failed.length ? 'warn' : unknown.length || !availableSources.length ? 'off' : 'ok'} />
            {failed.length
              ? failed.length === result?.sources.length ? '来源查询失败' : '部分来源失败'
              : unknown.length ? '部分状态未知' : availableSources.length ? '数据源正常' : '暂无可用来源'}
          </button>
        )}
        {can('page.search_admin.view') && (
          <Link
            data-qy-anchor="S-services"
            data-qy-action="S-services.admin"
            href={dashboardLink({ workspace, view: 'search-admin' })}
          >
            <Settings size={22} />
            搜索服务
          </Link>
        )}
      </header>
      <h1>
        {bookmarks ? '我的收藏' : '社媒检索'}
        {sample && <span>示例数据</span>}
      </h1>
      {bookmarks ? (
        <div className="sm-favorite-title">
          <Link data-qy-action="S-nav.social" href={dashboardLink({ workspace, view: 'social' })}>
            返回社媒检索
          </Link>
        </div>
      ) : (
        <>
          <form
            className="sm-search"
            onSubmit={(e) => {
              e.preventDefault();
              if (!composing.current && canSearch) search();
            }}
          >
            <div data-qy-anchor="S-question" className="sm-question">
              <SearchIcon size={25} strokeWidth={1.6} />
              <input
                type="search"
                aria-label="检索问题"
                placeholder="输入关键词或问题"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onCompositionStart={() => {
                  composing.current = true;
                }}
                onCompositionEnd={() => {
                  composing.current = false;
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229))
                    e.preventDefault();
                }}
                data-qy-action="S-question.input S-question.enter"
                disabled={!can('social.query')}
              />
              <div className="sm-menu">
                <button
                  type="button"
                  data-qy-action={'S-mode.' + channel}
                  data-qy-anchor="S-mode"
                  disabled={!can('social.channel.select')}
                  aria-expanded={menu === 'channel'}
                  onClick={() => setMenu(menu === 'channel' ? undefined : 'channel')}
                >
                  {modes[channel]}
                  <ChevronDown size={17} />
                </button>
                {menu === 'channel' && (
                  <div className="sm-popup">
                    {(Object.keys(modes) as Mode[])
                      .filter((m) => m === 'auto' || catalog.platforms.some((p) => p.channels.includes(m)))
                      .map((m) => (
                        <button
                          type="button"
                          key={m}
                          data-qy-action={'S-mode.' + m}
                          aria-pressed={m === channel}
                          onClick={() => {
                            setChannel(m);
                            setChosen([]);
                            setMenu(undefined);
                          }}
                        >
                          {modes[m]}
                        </button>
                      ))}
                  </div>
                )}
              </div>
            </div>
            {busy ? (
              <button
                type="button"
                className="sm-primary"
                data-qy-anchor="S-go"
                data-qy-action="S-go.stop"
                onClick={(event) => {
                  // React can reuse this button as a submit button before the click's default action.
                  event.preventDefault();
                  stop();
                }}
              >
                中止
              </button>
            ) : (
              <button
                type="submit"
                className="sm-primary"
                data-qy-anchor="S-go"
                data-qy-action="S-go.start"
                disabled={!canSearch}
              >
                搜索
              </button>
            )}
          </form>
          <div className="sm-channels">
            <button
              type="button"
              data-qy-anchor="S-all"
              data-qy-action="S-all.select"
              aria-pressed={!chosen.length}
              onClick={() => setChosen([])}
            >
              全部平台
            </button>
            <div data-qy-anchor="S-platforms">
              {main.map((id) => (
                <button
                  type="button"
                  key={id}
                  aria-pressed={chosen.includes(id)}
                  onClick={() => pick(id)}
                  data-qy-action={'S-platforms.' + id}
                >
                  <Icon id={id} name={shortSource(id)} />
                  {shortSource(id)}
                </button>
              ))}
            </div>
            {rest.length > 0 && (
              <button
                type="button"
                data-qy-anchor="S-more"
                data-qy-action="S-more.open"
                onClick={() => setOverlay('more')}
                aria-pressed={rest.some((p) => chosen.includes(p.id))}
              >
                更多
                <ChevronDown size={18} />
              </button>
            )}
          </div>
        </>
      )}
      <section className="sm-body">
        <div className="sm-left">
          <section className="sm-results" data-qy-anchor="S-results">
            <div className="sm-tools">
              <h2 data-qy-action="S-results.total">
                检索结果 {!!result && <span>{result.total ?? '已加载 ' + rows.length}</span>}
              </h2>
              {!bookmarks && (
                <>
                  <div className="sm-menu">
                    <button
                      type="button"
                      data-qy-anchor="S-time"
                      data-qy-action="S-time.range"
                      onClick={() => setMenu(menu === 'time' ? undefined : 'time')}
                    >
                      {range}
                      <ChevronDown size={16} />
                    </button>
                    {menu === 'time' && (
                      <div className="sm-popup">
                        {[0, 7, 30, 90].map((n) => (
                          <button
                            key={n}
                            type="button"
                            data-qy-action="S-time.range"
                            onClick={() => recentDays(n)}
                          >
                            {n ? '近 ' + n + ' 天' : '不限时间'}
                          </button>
                        ))}
                        <button
                          type="button"
                          data-qy-action="S-time.custom"
                          onClick={() => {
                            setMenu(undefined);
                            setOverlay('time');
                          }}
                        >
                          自定义
                        </button>
                      </div>
                    )}
                  </div>
                  <div className="sm-menu">
                    <button
                      type="button"
                      data-qy-anchor="S-sort"
                      data-qy-action={'S-sort.' + sort}
                      onClick={() => setMenu(menu === 'sort' ? undefined : 'sort')}
                    >
                      {sort === 'recent' ? '最新' : '相关度'}
                      <ChevronDown size={16} />
                    </button>
                    {menu === 'sort' && (
                      <div className="sm-popup">
                        {(['relevance', 'recent'] as const).map((value) => (
                          <button
                            key={value}
                            type="button"
                            data-qy-action={'S-sort.' + value}
                            onClick={() => {
                              setMenu(undefined);
                              setSort(value);
                              search({ sort: value });
                            }}
                          >
                            {value === 'recent' ? '最新' : '相关度'}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    data-qy-anchor="S-filters"
                    data-qy-action="S-filters.open"
                    onClick={() => setOverlay('filters')}
                  >
                    <Filter size={18} />
                    筛选
                  </button>
                </>
              )}
            </div>
            {failed.length > 0 && (
              <button
                type="button"
                className="sm-issue"
                data-qy-action="S-results.failed"
                onClick={() => setOverlay('failed')}
              >
                {failed.length} 个来源失败，查看详情与重试
              </button>
            )}
            <div ref={list} className="sm-cards" aria-busy={busy}>
              {!rows.length && (
                <div className="sm-blank">
                  <SearchIcon size={30} />
                  <b>{busy ? '正在检索…' : bookmarks ? '还没有收藏' : result ? '没有匹配结果' : '开始检索'}</b>
                  {busy
                    ? '可随时中止本次请求'
                    : bookmarks
                      ? '打开资料后可收藏'
                      : result
                        ? '可调整时间、关键词或来源再试。'
                        : previous
                          ? '已恢复最近的检索条件，点击搜索以重新查询。'
                          : '输入关键词，或粘贴有权使用的文章。'}
                </div>
              )}
              {rows.map((item, i) => (
                <Fragment key={item.id}>
                  {submitted?.sort === 'recent' && !item.published_at && (!i || rows[i - 1].published_at) && (
                    <h3 className="sm-undated">未标注发布时间</h3>
                  )}
                  <Card
                    ctx={ctx}
                    item={item}
                    first={i === 0}
                    checked={picks.has(item.id)}
                    focused={focused?.id === item.id}
                    toggle={() => toggle(item.id)}
                    open={open}
                    photo={setPhoto}
                  />
                </Fragment>
              ))}
              {result?.cursor && submitted && (
                <button
                  type="button"
                  data-qy-action="S-results.next"
                  className="sm-row"
                  disabled={busy}
                  onClick={() => run(submitted, result.cursor)}
                >
                  继续加载
                </button>
              )}
            </div>
          </section>
          <footer className="sm-bulk">
            <button
              type="button"
              data-qy-action="S-bulk.page S-bulk.clear"
              data-qy-anchor="S-bulk"
              disabled={!can('social.result.select')}
              onClick={() => setOverlay('batch')}
            >
              <Tick checked={picks.size > 0} />
              已选 {picks.size} 条
            </button>
            {can('social.export') && (
              <button
                type="button"
                data-qy-anchor="S-export"
                data-qy-action="S-export.csv S-export.xlsx S-export.jsonl S-export.progress"
                onClick={() => setOverlay('export')}
              >
                <Download size={20} />
                导出
              </button>
            )}
            {can('social.dataset.write') && (
              <button
                type="button"
                data-qy-anchor="S-dataset"
                data-qy-action="S-dataset.target S-dataset.append"
                className="sm-primary"
                disabled={!picks.size}
                onClick={() => setOverlay('dataset')}
              >
                <Folder size={21} />
                保存到数据集
              </button>
            )}
          </footer>
          <button
            type="button"
            className="sm-mobile-paste"
            data-qy-action="S-paste.body"
            onClick={() => setMobileRead(true)}
          >
            {focused ? '阅读与粘贴文章' : '粘贴文章'}
          </button>
        </div>
        <Reader
          ctx={ctx}
          item={focused}
          back={() => setMobileRead(false)}
          photo={setPhoto}
          saved={saved}
          query={submitted?.query || ''}
          jump={reading.jump}
          showInfo={!!reading.info}
          favorite={favorite}
        />
      </section>
      {activeMessage && (
        <div className="sm-notice" role={error ? 'alert' : 'status'}>
          {activeMessage}
          <button
            aria-label="关闭通知"
            data-qy-action="S-results.total"
            type="button"
            onClick={() => {
              setError('');
              setNotice('');
            }}
          >
            <X size={18} />
          </button>
        </div>
      )}
      {overlay === 'batch' && (
        <Dialog title="勾选结果" close={closable} action="S-bulk.page">
          <p>仅勾选最近加载的一页中可交付的结果，保留之前的勾选。</p>
          <footer>
            <button
              data-qy-action="S-bulk.clear"
              onClick={() => {
                setPicks(new Set());
                closable();
              }}
            >
              清空已选
            </button>
            <button
              data-qy-action="S-bulk.page"
              className="sm-primary"
              onClick={() => {
                setPicks(
                  new Set([
                    ...picks,
                    ...rows.filter((r) => pageItems.has(r.id) && r.deliverable).map((r) => r.id),
                  ]),
                );
                closable();
              }}
            >
              全选当前页
            </button>
          </footer>
        </Dialog>
      )}
      {overlay === 'more' && <More choices={rest} checked={chosen} pick={pick} close={closable} />}
      {(overlay === 'time' || overlay === 'filters') && (
        <FilterDialog
          value={filters}
          title={overlay === 'time' ? '自定义时间' : '筛选结果'}
          close={closable}
          platforms={selected.map(shortSource)}
          apply={changeFilters}
        />
      )}
      {(overlay === 'dataset' || overlay === 'history' || overlay === 'export') && (
        <DeliveryDialog ctx={ctx} ids={[...picks]} start={overlay} close={closable} />
      )}
      {(overlay === 'health' || overlay === 'failed') && (
        <Dialog title="数据源状态" action="S-health.sources" close={closable}>
          {availableSources.map((p) => (
            <p key={p.id}>
              <strong>{p.name}</strong>　{p.channels.map((c) => modes[c]).join('、')}
            </p>
          ))}
          {!availableSources.length && <p>未获授权，或尚未配置来源。</p>}
          {!!unknown.length && <p>状态未知（本次未查询）　{unknown.join('、')}</p>}
          <small>可用渠道来自工作区配置。远端服务状态以实际查询结果为准。</small>
          {result?.sources.filter((row) => sources[row.platform]?.channels.includes(row.channel)).map((row) => (
            <section key={row.platform + '-' + row.channel}>
              <p>
                {shortSource(row.platform)} · {modes[row.channel]} ·{' '}
                {row.status === 'ok' ? row.count + ' 条' : row.status === 'cancelled' ? '已取消' : '失败'} ·{' '}
                {row.elapsed_ms} ms
              </p>
              {row.error && <p role="alert">{row.error}</p>}
              {row.status === 'failed' && can('social.retry') && submitted && (
                <button
                  type="button"
                  data-qy-action="S-go.retry"
                  onClick={() => run(submitted, undefined, [row.platform])}
                >
                  重试此来源
                </button>
              )}
            </section>
          ))}
          {result?.trace_id && <small>追踪号 {result.trace_id}</small>}
        </Dialog>
      )}
      {photo && (
        <Dialog wide title="原文图片" action="S-body.media" close={() => setPhoto(undefined)}>
          <Photo url={photo} action="S-body.media" alt="原图" />
        </Dialog>
      )}
    </section>
  );
}

function Card({
  ctx,
  item,
  first,
  checked,
  focused,
  toggle,
  open,
  photo,
}: {
  ctx: Context;
  item: Article;
  first: boolean;
  checked: boolean;
  focused: boolean;
  toggle: () => void;
  open: (doc: Article, info?: boolean, jump?: number) => void;
  photo: (url: string) => void;
}) {
  const name = ctx.sources[item.platform]?.name,
    date = dateLabel(item.published_at, true);
  const thumb = ctx.can('social.attachment.read') && mediaUrl(ctx.base, item.thumbnail);
  return (
    <article className={'sm-card' + (focused ? ' current' : '')} data-qy-anchor={first ? 'S-one' : undefined}>
      <button
        className="sm-pick"
        data-qy-action={checked ? 'S-check.unpick' : 'S-check.pick'}
        aria-label={'勾选 ' + item.title}
        data-qy-anchor={first ? 'S-check' : undefined}
        type="button"
        role="checkbox"
        aria-checked={checked}
        onClick={toggle}
        disabled={!item.deliverable || !ctx.can('social.result.select')}
      >
        <Tick checked={checked} />
      </button>
      <div className="sm-meta">
        <Icon id={item.platform} name={name} />
        <b>{name}</b>
        {item.author && <span>·　{item.author}</span>}
        {date && <span>·　{date}</span>}
        <button
          type="button"
          className={'sm-state ' + item.status}
          data-qy-action="S-one.state"
          onClick={() => open(item, true)}
        >
          {articleState(item)}
        </button>
      </div>
      {thumb && (
        <Photo url={thumb} alt={'查看 ' + item.title + ' 缩略图'} open={() => photo(thumb)} action="S-one.thumb" />
      )}
      <h3>
        <button type="button" data-qy-action="S-one.open" onClick={() => open(item)}>
          {item.title || '未提供标题'}
        </button>
      </h3>
      <p>
        <Marked
          text={item.snippet}
          highlight={first}
          evidence={ctx.can('social.evidence.read') ? item.evidence : undefined}
          jump={(start) => open(item, false, start)}
        />
      </p>
    </article>
  );
}

function More({
  choices,
  checked,
  pick,
  close,
}: {
  choices: Catalog['platforms'];
  checked: string[];
  pick: (id: string) => void;
  close: () => void;
}) {
  const [count, setCount] = useState(20);
  return (
    <Dialog title="更多来源" action="S-more.open" close={close}>
      <div className="sm-options">
        {choices.slice(0, count).map((p) => (
          <button
            key={p.id}
            type="button"
            aria-pressed={checked.includes(p.id)}
            data-qy-action="S-more.pick"
            onClick={() => pick(p.id)}
          >
            {p.name}
          </button>
        ))}
      </div>
      {choices.length > count && (
        <button type="button" data-qy-action="S-more.open" onClick={() => setCount(count + 20)}>
          继续加载
        </button>
      )}
      <footer>
        <button type="button" className="sm-primary" data-qy-action="S-more.pick" onClick={close}>
          完成
        </button>
      </footer>
    </Dialog>
  );
}

type Filters = Pick<Search, 'author' | 'status' | 'from_date' | 'to_date'>;
function FilterDialog({
  value,
  title,
  platforms,
  close,
  apply,
}: {
  value: Filters;
  title: string;
  platforms: string[];
  close: () => void;
  apply: (v: Filters, label: string) => void;
}) {
  const [filters, set] = useState(value);
  const invalid = !!(filters.from_date && filters.to_date && filters.from_date > filters.to_date);
  return (
    <Dialog title={title} close={close} action="S-filters.open">
      <p>检索来源　{platforms.join('、') || '无可用来源'}</p>
      <div className="sm-form">
        <label>
          作者
          <input
            data-qy-action="S-filters.apply"
            value={filters.author || ''}
            onChange={(e) => set({ ...filters, author: e.target.value || undefined })}
          />
        </label>
        <label>
          获取状态
          <select
            data-qy-action="S-filters.apply"
            value={filters.status || ''}
            onChange={(e) => set({ ...filters, status: (e.target.value as Filters['status']) || undefined })}
          >
            <option value="">全部状态</option>
            {Object.entries(states).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
        <label>
          开始日期
          <input
            data-qy-action="S-time.custom"
            type="date"
            value={filters.from_date || ''}
            onChange={(e) => set({ ...filters, from_date: e.target.value || undefined })}
          />
        </label>
        <label>
          结束日期
          <input
            data-qy-action="S-time.custom"
            type="date"
            value={filters.to_date || ''}
            onChange={(e) => set({ ...filters, to_date: e.target.value || undefined })}
          />
        </label>
      </div>
      <small>按北京时间筛选。限定日期时不包含未标注时间的资料。重新检索会清空已选。</small>
      {invalid && <p role="alert">结束日期不能早于开始日期。</p>}
      <footer>
        <button type="button" data-qy-action="S-filters.reset" onClick={() => apply({}, '不限时间')}>
          清空筛选
        </button>
        <button
          type="button"
          data-qy-action="S-filters.apply"
          className="sm-primary"
          disabled={invalid}
          onClick={() => apply(filters, filters.from_date || filters.to_date ? '自定义' : '不限时间')}
        >
          应用筛选
        </button>
      </footer>
    </Dialog>
  );
}
