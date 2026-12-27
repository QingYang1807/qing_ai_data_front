import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowUpRight, ChevronLeft, Clipboard, Star, X } from 'lucide-react';
import { api, type Asset, type Page } from './api';
import { Dialog, Icon, Marked, Photo } from './social-shared';
import {
  articleState,
  dateLabel,
  kinds,
  mediaUrl,
  parseDraft,
  safeUrl,
  submit,
  type Article,
  type Context,
  type Document,
  type Draft,
} from './social-model';

type ImportResult = { id: string; created: boolean; version: number };
type Save = (draft: Draft, result: ImportResult) => void;

function Editor({ ctx, initial, close, saved }: { ctx: Context; initial: Draft; close: () => void; saved: Save }) {
  const [draft, setDraft] = useState(initial),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  const [remote, setRemote] = useState<'full' | 'summary'>();
  const [image, setImage] = useState<Asset>();
  const [offset, setOffset] = useState<number>();
  const allowImage = ['social.attachment.read', 'assets.list', 'assets.inline'].every(ctx.can);
  const images = useQuery({
    queryKey: [ctx.workspace, ctx.username, 'social-article-images', offset],
    queryFn: ({ signal }) =>
      api<Page<Asset>>('/workspaces/' + encodeURIComponent(ctx.workspace) + '/assets?offset=' + offset, { signal }),
    enabled: allowImage && offset !== undefined && !remote,
    gcTime: 0,
    retry: false,
  });
  const choices = images.data?.items.filter((a) =>
    a.kind === 'image' && ['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(a.media_type),
  );
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);
  const source = ctx.sources[draft.platform];
  const mayRead = source?.actions.includes('page') && ctx.can('social.preview') && ctx.can('social.document.read');
  const canSave = source?.actions.includes('save');
  const url = safeUrl(draft.url);
  const full = !!draft.content?.trim();
  async function fetchText() {
    setError('');
    setBusy(true);
    const c = (controller.current = new AbortController());
    try {
      const result = await submit<Draft & { status: string }>(
        ctx.base + '/preview',
        { platform: draft.platform, url: draft.url, document_id: draft.document_id, fetch: true },
        c.signal,
      );
      if (c.signal.aborted) return;
      if (!result.fetch_id || !result.content?.trim() || !['full', 'summary'].includes(result.status))
        throw new Error('未取得正文，可保留书签或手工补充正文。');
      setRemote(result.status === 'summary' ? 'summary' : 'full');
      setImage(undefined);
      setOffset(undefined);
      setDraft({ ...draft, ...result, platform: draft.platform });
    } catch (e) {
      if (!c.signal.aborted)
        setError(`获取失败（${new Date().toLocaleString('zh-CN')}）${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  }
  async function save(bookmark: boolean) {
    setError('');
    setBusy(true);
    const c = (controller.current = new AbortController());
    const body: Draft & { image_asset_id?: string } = {
      image_asset_id: allowImage && full && !bookmark && !remote ? image?.id : undefined,
      platform: draft.platform,
      title: draft.title?.trim() || undefined,
      url,
      content: bookmark ? undefined : draft.content?.trim(),
      author: draft.author?.trim() || undefined,
      published_at: draft.published_at ? new Date(draft.published_at).toISOString() : undefined,
      document_id: draft.document_id,
      fetch_id: bookmark ? undefined : draft.fetch_id,
    };
    try {
      const result = await submit<ImportResult>(ctx.base + '/import', body, c.signal);
      if (!c.signal.aborted) saved(body, result);
    } catch (e) {
      if (!c.signal.aborted) setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const invalid = !!draft.url && !url;
  return (
    <Dialog wide close={close} title="解析预览" action="S-parse.text">
      <fieldset className="sm-form" disabled={busy}>
        <label>
          平台
          <select
            value={draft.platform}
            data-qy-action="S-recognize.correct"
            onChange={(e) => {
              setDraft({ ...draft, platform: e.target.value, fetch_id: undefined, content: remote ? '' : draft.content });
              setRemote(undefined);
            }}
          >
            {ctx.catalog.platforms
              .filter((p) => p.actions.includes('save') || p.id === draft.platform)
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
          </select>
        </label>
        <label>
          作者
          <input
            value={draft.author || ''}
            data-qy-action="S-parse.text"
            onChange={(e) => setDraft({ ...draft, author: e.target.value })}
          />
        </label>
        <label className="span">
          标题
          <input
            value={draft.title || ''}
            data-qy-action="S-parse.text"
            onChange={(e) => setDraft({ ...draft, title: e.target.value })}
          />
        </label>
        <label className="span">
          原文链接
          <input
            type="url"
            data-qy-action="S-paste.url"
            value={draft.url || ''}
            onChange={(e) => {
              setDraft({ ...draft, url: e.target.value, fetch_id: undefined, content: remote ? '' : draft.content });
              setRemote(undefined);
            }}
          />
        </label>
        {invalid && (
          <small role="alert" className="span">
            请填写无账号密码的 HTTP 或 HTTPS 地址。
          </small>
        )}
        <label>
          发布时间
          <input
            type="date"
            data-qy-action="S-parse.text"
            value={draft.published_at?.slice(0, 10) || ''}
            onChange={(e) => setDraft({ ...draft, published_at: e.target.value })}
          />
        </label>
        <p>
          {remote === 'summary'
            ? '部分原文 · 读取结果已截断'
            : full ? (remote ? '原文读取 · 已获取正文' : '手工提交 · 已填写正文') : '仅书签 · 尚未获取正文'}
        </p>
        <label className="span">
          正文
          <textarea
            rows={7}
            data-qy-action="S-paste.body"
            placeholder="可直接粘贴有权使用的正文"
            value={draft.content || ''}
            onChange={(e) => {
              setDraft({ ...draft, content: e.target.value, fetch_id: undefined });
              setRemote(undefined);
            }}
          />
        </label>
        {allowImage && !remote && full && (
          <div className="span sm-attach">
            {offset === undefined ? (
              <button type="button" data-qy-action="S-body.media" onClick={() => setOffset(0)}>关联工作区图片</button>
            ) : (
              <>
                <label>
                  工作区图片
                  <select
                    aria-label="工作区图片"
                    data-qy-action="S-body.media"
                    value={image?.id ?? ''}
                    onChange={(e) => setImage(choices?.find((a) => a.id === e.target.value))}
                  >
                    <option value="">{images.isLoading ? '加载中…' : '不关联图片'}</option>
                    {image && !choices?.some((a) => a.id === image.id) && <option value={image.id}>{image.name}</option>}
                    {choices?.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                  </select>
                </label>
                {offset > 0 && (
                  <button type="button" data-qy-action="S-body.media" onClick={() => setOffset(Math.max(0, offset - 50))}>上一页</button>
                )}
                {images.data?.next_offset != null && (
                  <button type="button" data-qy-action="S-body.media" onClick={() => setOffset(images.data?.next_offset ?? 0)}>下一页</button>
                )}
                {images.error ? <small role="alert">{images.error.message}</small> :
                  !choices?.length && images.data && <small>本页没有可选图片，可先在资产库上传。</small>}
              </>
            )}
          </div>
        )}
      </fieldset>
      {!!url && (
        <small>
          {mayRead
            ? '获取原文会向获授权的读取服务发送链接，可能计费。'
            : '当前没有可用原文读取服务，可手工补充正文。'}
        </small>
      )}
      {error && <p role="alert">{error}</p>}
      <footer>
        {mayRead && url && (
          <button type="button" data-qy-action="S-parse.link S-read.fetch" disabled={busy} onClick={fetchText}>
            确认外发并获取原文
          </button>
        )}
        {ctx.can('social.bookmark.save') && url && (
          <button
            type="button"
            data-qy-action="S-save.bookmark"
            disabled={busy || !canSave}
            onClick={() => save(true)}
          >
            仅保存书签
          </button>
        )}
        {ctx.can('social.document.save') && (
          <button
            type="button"
            className="sm-primary"
            data-qy-action="S-save.save"
            disabled={!canSave || !full || busy || invalid}
            onClick={() => save(false)}
          >
            {busy ? '正在处理…' : '保存入库'}
          </button>
        )}
      </footer>
    </Dialog>
  );
}

function Composer({ ctx, saved }: { ctx: Context; saved: Save }) {
  const [raw, setRaw] = useState(''),
    [choice, setChoice] = useState(''),
    [draft, setDraft] = useState<Draft>();
  const [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  const saveSources = ctx.catalog.platforms.filter((p) => p.actions.includes('save'));
  const proposed = parseDraft(raw, saveSources, choice);
  const enabled = !!raw.trim() && !!proposed.platform && !busy;
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);
  useEffect(() => {
    const dirty = !!raw.trim() || !!draft;
    const notify = (detail: boolean) =>
      window.dispatchEvent(new CustomEvent('dataops-workspace-dirty', { detail }));
    notify(dirty);
    const warn = (e: BeforeUnloadEvent) => {
      if (dirty) e.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => {
      notify(false);
      window.removeEventListener('beforeunload', warn);
    };
  }, [raw, draft]);
  function clear() {
    setDraft(undefined);
    setError('');
    setRaw('');
    setChoice('');
  }
  async function save() {
    if (!enabled) return;
    if (proposed.url || !proposed.content || !ctx.can('social.document.save')) {
      setDraft(proposed);
      return;
    }
    setError('');
    setBusy(true);
    const c = (controller.current = new AbortController());
    try {
      const result = await submit<ImportResult>(ctx.base + '/import', proposed, c.signal);
      if (!c.signal.aborted) {
        clear();
        saved(proposed, result);
      }
    } catch (e) {
      if (!c.signal.aborted) setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  if (!ctx.can('social.paste') || !saveSources.length) return null;
  return (
    <section className="sm-compose" aria-label="粘贴文章">
      <header>
        <Clipboard size={20} />
        <strong>粘贴文章</strong>
        <select
          aria-label="识别平台"
          data-qy-anchor="S-recognize"
          data-qy-action="S-recognize.correct"
          value={choice}
          onChange={(e) => setChoice(e.target.value)}
          disabled={busy}
        >
          <option value="">
            {raw.trim() ? '识别为' + (ctx.sources[proposed.platform]?.name || '未知平台') : '自动识别平台'}
          </option>
          {saveSources.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </header>
      <textarea
        aria-label="粘贴文章链接、分享文案或正文"
        data-qy-action="S-paste.url S-paste.share S-paste.body"
        data-qy-anchor="S-paste"
        placeholder="粘贴文章链接、分享文案或正文..."
        value={raw}
        onChange={(e) => {
          setError('');
          setRaw(e.target.value);
        }}
        disabled={busy}
      />
      {!!raw && (
        <button
          type="button"
          className="sm-clear"
          data-qy-action="S-paste.clear"
          aria-label="清空输入"
          onClick={clear}
          disabled={busy}
        >
          <X size={15} />
        </button>
      )}
      {error && <p role="alert">{error}</p>}
      <footer>
        {ctx.can('social.preview') && (
          <button
            type="button"
            data-qy-action="S-parse.text"
            data-qy-anchor="S-parse"
            disabled={!enabled}
            onClick={() => setDraft(proposed)}
          >
            解析预览
          </button>
        )}
        {(ctx.can('social.document.save') || ctx.can('social.bookmark.save')) && (
          <button
            type="button"
            className="sm-primary"
            data-qy-action="S-save.save"
            data-qy-anchor="S-save"
            disabled={!enabled}
            onClick={save}
          >
            {busy ? '保存中…' : '保存入库'}
          </button>
        )}
      </footer>
      {draft && (
        <Editor
          ctx={ctx}
          initial={draft}
          close={() => setDraft(undefined)}
          saved={(draft, r) => {
            clear();
            saved(draft, r);
          }}
        />
      )}
    </section>
  );
}

type ReaderProps = {
  ctx: Context;
  item?: Article;
  query: string;
  saved: Save;
  back: () => void;
  photo: (url: string) => void;
  jump?: number;
  showInfo: boolean;
  favorite: (item: Article) => void;
};
export function Reader(props: ReaderProps) {
  return (
    <aside className="sm-reader">
      <Reading key={(props.item?.id ?? '') + ':' + props.jump + ':' + props.showInfo} {...props} />
      <Composer ctx={props.ctx} saved={props.saved} />
    </aside>
  );
}

function Reading({ ctx, item, query, saved, back, photo, jump, showInfo, favorite }: ReaderProps) {
  const { can, base } = ctx;
  const [info, setInfo] = useState(showInfo && can('social.provenance.read')),
    [version, setVersion] = useState(item?.id);
  const [fetch, setFetch] = useState<Draft>();
  const ref = useRef<HTMLDivElement>(null);
  const detail = useQuery({
    queryKey: ['social-document', ctx.username, ctx.workspace, version, query, ctx.grants],
    queryFn: ({ signal }) =>
      api<Document>(base + '/documents/' + encodeURIComponent(version!) + '?query=' + encodeURIComponent(query), {
        signal,
      }),
    enabled: !!version && !!item?.readable && can('social.document.read'),
    retry: false,
    gcTime: 0,
    staleTime: 2000,
  });
  useEffect(() => {
    if (jump !== undefined && detail.data)
      ref.current?.querySelector('[data-offset="' + jump + '"]')?.scrollIntoView({ block: 'center' });
  }, [jump, detail.data]);
  const doc = detail.data ?? item;
  const source = doc && ctx.sources[doc.platform],
    url = safeUrl(detail.data?.original_url || doc?.url);
  const mayRead = source?.actions.includes('page') && can('social.preview') && can('social.document.read') && url;
  return (
    <>
      <header className="sm-read-head">
        <button
          type="button"
          className="sm-back"
          aria-label="返回检索结果"
          data-qy-action="S-one.open"
          onClick={back}
        >
          <ChevronLeft size={18} />
          结果
        </button>
        <button
          type="button"
          data-qy-action="S-read.snapshot"
          data-qy-anchor="S-read"
          aria-pressed={!info}
          onClick={() => setInfo(false)}
        >
          原文阅读
        </button>
        {can('social.provenance.read') && (
          <button
            type="button"
            data-qy-action="S-src.info"
            data-qy-anchor="S-src"
            aria-pressed={info}
            onClick={() => setInfo(true)}
          >
            来源信息
          </button>
        )}
        {url && can('social.link.open') && (
          <a
            data-qy-action="S-url.open"
            data-qy-anchor="S-url"
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            referrerPolicy="no-referrer"
          >
            打开原文
            <ArrowUpRight size={19} />
          </a>
        )}
      </header>
      <div className="sm-reading" ref={ref} data-qy-anchor="S-body" data-qy-action="S-body.scroll" tabIndex={0}>
        {!doc ? (
          <div className="sm-blank">
            <b>原文阅读</b>选择检索结果查看获授权的内容
          </div>
        ) : (
          <>
            <h2>{doc.title || '未提供标题'}</h2>
            <div className="sm-by">
              <Icon id={doc.platform} name={source?.name} />
              {source?.name}
              {doc.author && (
                <>
                  {' '}
                  · <span>{doc.author}</span>
                </>
              )}
            </div>
            {info ? (
              <dl className="sm-info">
                <dt>获取方式</dt>
                <dd>
                  {kinds[doc.kind]} · {articleState(doc)}
                </dd>
                <dt>原文链接</dt>
                <dd>{url || '未提供'}</dd>
                <dt>发布时间</dt>
                <dd>{dateLabel(doc.published_at) || '未知'}</dd>
                <dt>入库时间</dt>
                <dd>{dateLabel(doc.saved) || '未入库'}</dd>
                <dt>版本</dt>
                <dd>{doc.version || '暂无版本'}</dd>
                {!!detail.data?.same_content?.length && (
                  <>
                    <dt>同文来源</dt>
                    <dd>
                      {detail.data.same_content.map((x) => ctx.sources[x.platform]?.name || x.platform).join('、')}
                    </dd>
                  </>
                )}
                <dt>证据</dt>
                <dd>高亮标出命中片段，内容真实性仍需核对原文。</dd>
              </dl>
            ) : (
              <>
                {detail.error ? (
                  <p role="alert">{detail.error.message}</p>
                ) : detail.isFetching && !detail.data ? (
                  <p>正在读取…</p>
                ) : (
                  <>
                    {doc.kind === 'fetched' && doc.status === 'summary' && <small>部分原文，读取结果已截断。</small>}
                    {!detail.data?.content && (
                      <small>{doc.status === 'bookmark' ? '仅保存链接' : '仅显示获准查看的摘要'}</small>
                    )}
                    <div className="sm-prose">
                      <Marked
                        text={detail.data?.content || doc.snippet}
                        evidence={can('social.evidence.read') ? detail.data?.evidence : undefined}
                      />
                    </div>
                    {can('social.attachment.read') &&
                      detail.data?.media?.map((path, i) => {
                        const url = mediaUrl(base, path);
                        return (
                          url && (
                            <Photo
                              key={i}
                              url={url}
                              alt={'原文图片 ' + (i + 1)}
                              open={() => photo(url)}
                              action="S-body.media"
                            />
                          )
                        );
                      })}
                  </>
                )}
              </>
            )}
            <div className="sm-options sm-read-actions">
              {can('favorites.list') && item && (
                <button
                  type="button"
                  aria-pressed={item.favorite}
                  data-qy-action="S-star.favorites"
                  onClick={() => favorite(item)}
                >
                  <Star size={16} />
                  {item.favorite ? '取消收藏' : '收藏'}
                </button>
              )}
              {mayRead && (
                <button
                  type="button"
                  data-qy-action="S-read.fetch"
                  onClick={() =>
                    setFetch({
                      platform: doc.platform,
                      url,
                      author: doc.author,
                      title: doc.title,
                      document_id: doc.id,
                    })
                  }
                >
                  获取远端原文
                </button>
              )}
              {can('social.document.version') && !!detail.data?.versions?.length && (
                <select
                  data-qy-action="S-read.history"
                  aria-label="历史版本"
                  value={version}
                  onChange={(e) => setVersion(e.target.value)}
                >
                  {detail.data.versions.map((v) => (
                    <option key={v.id} value={v.id}>
                      版本 {v.version} · {dateLabel(v.saved)}
                    </option>
                  ))}
                </select>
              )}
            </div>
          </>
        )}
      </div>
      {fetch && (
        <Editor
          ctx={ctx}
          initial={fetch}
          close={() => setFetch(undefined)}
          saved={(d, result) => {
            setFetch(undefined);
            saved(d, result);
          }}
        />
      )}
    </>
  );
}
