// Only call this adapter for an explicitly submitted public search. Record URLs are
// built from catalog identifiers, never from publisher-supplied landing pages.
export type RemoteHit = { title: string; url: string; publisher: string; detail: string; year?: string };

type Row = Record<string, unknown>;
type Catalog = {
  endpoint: string;
  rows: (body: unknown) => unknown;
  hit: (row: Row) => RemoteHit | undefined;
};

function object(value: unknown): Row {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Row) : {};
}

function plain(value: unknown, max = 240): string {
  if (typeof value !== 'string') return '';
  const text = value
    .slice(0, 4096)
    .replace(/<[^>]*>/g, ' ')
    .replace(/\[([^\]]+)\]\(https?:\/\/[^)]*\)/g, '$1')
    .replace(/\*\*|[\u202a-\u202e\u2066-\u2069]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return text.length > max ? text.slice(0, max - 1) + '…' : text;
}

function year(value: unknown) {
  return typeof value === 'string' || typeof value === 'number' ? /^\d{4}(?=-|$)/.exec(String(value))?.[0] : undefined;
}

const safeSegment = /^[a-zA-Z0-9_-][a-zA-Z0-9._~-]{0,239}$/;

const catalogs: Record<string, Catalog> = {
  欧盟开放数据: {
    endpoint:
      'https://data.europa.eu/api/hub/search/search?filters=dataset&includes=title,description.en,publisher.name,id,issued&limit=12&q=',
    rows: (body) => object(object(body).result).results,
    hit(row) {
      if (typeof row.id !== 'string' || !safeSegment.test(row.id)) return;
      const names = object(row.title);
      return {
        title: plain(names.en || Object.values(names).find((v) => typeof v === 'string' && v.trim())),
        url: 'https://data.europa.eu/data/datasets/' + row.id + '?locale=en',
        publisher: plain(object(row.publisher).name, 100) || 'data.europa.eu',
        detail: plain(object(row.description).en),
        year: year(row.issued),
      };
    },
  },
  OpenAlex: {
    endpoint:
      'https://api.openalex.org/works?filter=type:dataset,is_oa:true&per_page=12&select=id,title,doi,publication_year,primary_location,keywords&search=',
    rows: (body) => object(body).results,
    hit(row) {
      if (typeof row.id !== 'string' || !/^https:\/\/openalex\.org\/W\d+$/.test(row.id)) return;
      const source = object(object(row.primary_location).source);
      const keywords = Array.isArray(row.keywords)
        ? row.keywords
            .slice(0, 6)
            .map((k) => plain(object(k).display_name, 40))
            .filter(Boolean)
        : [];
      return {
        title: plain(row.title),
        url: 'https://openalex.org/works/' + row.id.split('/').pop(),
        publisher: plain(source.display_name, 100) || 'OpenAlex',
        detail: keywords.join(' · ') || plain(row.doi),
        year: year(row.publication_year),
      };
    },
  },
  'Hugging Face': {
    endpoint: 'https://huggingface.co/api/datasets?limit=12&sort=downloads&direction=-1&gated=false&search=',
    rows: (body) => body,
    hit(row) {
      if (typeof row.id !== 'string' || row.private || row.disabled || row.gated) return;
      const parts = row.id.split('/');
      if (parts.length > 2 || !parts.every((part) => safeSegment.test(part))) return;
      return {
        title: row.id,
        url: 'https://huggingface.co/datasets/' + row.id,
        publisher: plain(row.author, 100) || (parts.length === 2 ? parts[0] : 'Hugging Face'),
        detail: plain(row.description),
        year: year(row.createdAt),
      };
    },
  },
  'NASA Earthdata': {
    endpoint: 'https://cmr.earthdata.nasa.gov/search/collections.json?page_size=12&has_granules=true&keyword=',
    rows: (body) => object(object(body).feed).entry,
    hit(row) {
      if (typeof row.id !== 'string' || !/^C\d+-[a-zA-Z0-9_-]+$/.test(row.id)) return;
      return {
        title: plain(row.title),
        url: 'https://cmr.earthdata.nasa.gov/search/concepts/' + row.id + '.html',
        publisher: plain(row.archive_center, 100) || plain(row.data_center, 100) || 'NASA Earthdata',
        detail: plain(row.summary),
      };
    },
  },
};

export const providers: string[] = Object.keys(catalogs);

export async function searchRemote(provider: string, query: string, signal: AbortSignal): Promise<RemoteHit[]> {
  const term = query.trim();
  if (!term) return [];
  if (term.length > 200) throw new Error('检索词过长，请缩短到 200 字以内');
  if (!Object.prototype.hasOwnProperty.call(catalogs, provider)) throw new Error('未知数据目录');
  signal.throwIfAborted();
  const catalog = catalogs[provider];
  const controller = new AbortController();
  const cancel = () => controller.abort();
  signal.addEventListener('abort', cancel, { once: true });
  const timer = setTimeout(cancel, 12000);
  const invalid = new Error('目录返回格式异常，请稍后重试');
  try {
    const response = await fetch(catalog.endpoint + encodeURIComponent(term), {
      signal: controller.signal,
      credentials: 'omit',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
    });
    if (response.status === 429) throw new Error('请求过于频繁，请稍后重试');
    if (!response.ok) throw new Error('目录暂时不可用（HTTP ' + response.status + '）');
    const rows = catalog.rows(await response.json());
    if (!Array.isArray(rows)) throw invalid;
    const hits = new Map<string, RemoteHit>();
    for (const row of rows) {
      const hit = catalog.hit(object(row));
      if (hit?.title) hits.set(hit.url, hit);
      if (hits.size === 12) break;
    }
    if (rows.length && !hits.size) throw invalid;
    return [...hits.values()];
  } catch (error) {
    signal.throwIfAborted();
    if (controller.signal.aborted) throw new Error('检索超时，请稍后重试');
    if (error instanceof SyntaxError) throw invalid;
    if (error instanceof TypeError) throw new Error('无法连接该目录，请检查网络后重试');
    throw error;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', cancel);
  }
}
