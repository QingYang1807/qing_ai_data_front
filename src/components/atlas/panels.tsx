import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowUpRight,
  Bookmark,
  Check,
  Copy,
  Download,
  ExternalLink,
  LoaderCircle,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import {
  healthLabels,
  type Entry,
  type Index,
  type Observation,
  label,
  parseSeries,
  seriesUrl,
  csv,
  world,
} from './catalog';
import { providers, searchRemote } from './remote';
import notices from './checks.json';
const check: Record<string, string> = notices;

export function download(filename: string, rows: (string | number | null)[][]) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([csv(rows)], { type: 'text/csv;charset=utf-8' }));
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(link.href), 5000);
}
export const external = { target: '_blank', rel: 'noreferrer noopener' };
export function Panel({
  title,
  onClose,
  children,
  wide = false,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dlg = ref.current!;
    const trigger = document.activeElement;
    dlg.showModal();
    return () => {
      dlg.close();
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus({ preventScroll: true });
    };
  }, []);
  return (
    <dialog
      className={'at-dialog' + (wide ? ' wide' : '')}
      aria-labelledby="at-title"
      ref={ref}
      onCancel={onClose}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="at-dialog-content">
        <header>
          <h2 id="at-title">{title}</h2>
          <button className="at-icon" aria-label="关闭" onClick={onClose}>
            <X size={20} />
          </button>
        </header>
        {children}
      </div>
    </dialog>
  );
}

function Trend({ rows }: { rows: Observation[] }) {
  const points = rows.filter((r) => r.value !== null).reverse();
  const values = points.map((p) => p.value!);
  const min = Math.min(...values),
    max = Math.max(...values);
  const start = Number(points[0].date),
    end = Number(points.at(-1)!.date);
  const coords = points.map((r) => ({
    x: 8 + ((Number(r.date) - start) / Math.max(end - start, 1)) * 490,
    y: max === min ? 60 : 110 - ((r.value! - min) * 100) / (max - min),
    year: Number(r.date),
    value: r.value!,
  }));
  const path = coords.map((p, i) => (coords[i - 1]?.year === p.year - 1 ? 'L' : 'M') + p.x + ',' + p.y).join(' ');
  return (
    <div className="at-trend">
      <b>{end} 年</b> <strong>{values.at(-1)!.toLocaleString('zh-CN', { maximumSignificantDigits: 17 })}</strong>
      <svg viewBox="0 0 506 120" role="img" aria-label={start + ' 至 ' + end + ' 年趋势，数值见下表'}>
        {[10, 60, 110].map((y) => (
          <path key={y} d={'M8,' + y + ' h490'} stroke="#d4e5ff" strokeDasharray="4 3" />
        ))}
        <path d={path} fill="none" stroke="#2563d4" strokeWidth="2.5" />
        {coords.map((p) => (
          <circle key={p.year} cx={p.x} cy={p.y} r="2.7" fill="#2563d4">
            <title>
              {p.year} 年 · {p.value}
            </title>
          </circle>
        ))}
      </svg>
      <div>
        <span>{start}</span>
        <span>{end}</span>
      </div>
    </div>
  );
}

function Series({ entry, area, places, year }: { entry: Entry; area: string; places: Index['places']; year?: string }) {
  const [country, setCountry] = useState(places[area]?.iso ? area : '');
  const place = places[country] || world;
  const url = seriesUrl(entry.id, place.iso);
  const query = useQuery({
    queryKey: ['atlas-series', url],
    retry: false,
    staleTime: 300_000,
    queryFn: async ({ signal }) => {
      const response = await fetch(url, {
        signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
      });
      if (!response.ok) throw new Error('HTTP ' + response.status);
      return parseSeries(await response.json(), entry.id, place.iso);
    },
  });
  const rows = query.data;
  const count = rows?.filter((r) => r.value !== null).length;
  const value = rows?.find((r) => r.date === year)?.value;
  return (
    <section className="at-series">
      <div className="at-actions">
        <select aria-label="指标经济体" value={country} onChange={(e) => setCountry(e.target.value)}>
          <option value="">全球合计或汇总</option>
          {Object.entries(places)
            .filter(([, p]) => p.iso)
            .sort(([, a], [, b]) => a.name.localeCompare(b.name, 'zh-CN'))
            .map(([code, p]) => (
              <option key={code} value={code}>
                {p.name} · {p.iso}
              </option>
            ))}
        </select>
        <a href={url} {...external}>
          原始 JSON <ExternalLink size={14} />
        </a>
        <button
          className="at-main"
          disabled={!count}
          onClick={() =>
            download(entry.id + '-' + place.iso + '.csv', [
              ['经济体', '地区代码', '指标', '指标代码', '年份', '数值', '来源', '原始接口'],
              ...rows!.map((r) => [
                place.name,
                place.iso,
                entry.name,
                entry.id,
                r.date,
                r.value,
                'World Bank / World Development Indicators',
                url,
              ]),
            ])
          }
        >
          <Download size={15} />
          下载 CSV
        </button>
      </div>
      {query.isPending ? (
        <p role="status">正在向世界银行请求年度数据…</p>
      ) : query.isError ? (
        <p role="alert">
          未能取得完整数据。
          <button onClick={() => query.refetch()}>
            <RefreshCw size={15} />
            重试
          </button>{' '}
          或在下方打开指标原页。
        </p>
      ) : !count ? (
        <p role="status">该经济体没有可用观测值，请切换地区。</p>
      ) : (
        <>
          {year && (
            <p className="at-hint">
              {year} 年 · {value == null ? '无观测值' : value.toLocaleString('zh-CN', { maximumSignificantDigits: 17 })}
            </p>
          )}
          <Trend rows={rows!} />
          <details>
            <summary>
              查看年度明细 · {count} 个有效值，{rows!.length - count!} 个空值
            </summary>
            <div className="at-table" tabIndex={0}>
              <table>
                <thead>
                  <tr>
                    <th>年份</th>
                    <th>数值</th>
                  </tr>
                </thead>
                <tbody>
                  {rows!.map((r) => (
                    <tr key={r.date}>
                      <td>{r.date}</td>
                      <td>{r.value ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        </>
      )}
      <p className="at-note">
        World Bank · World Development Indicators · {entry.id}。再利用请注明世界银行及原始提供方，并核对
        <a href="https://data.worldbank.org/summary-terms-of-use" {...external}>
          指标许可
        </a>
        。
      </p>
    </section>
  );
}

export function Details({
  entry,
  places,
  area,
  year,
  onClose,
  save,
  saved,
}: {
  entry: Entry;
  places: Index['places'];
  area: string;
  year?: string;
  onClose: () => void;
  save: () => void;
  saved: boolean;
}) {
  const [copy, setCopy] = useState('');
  const isSeries = entry.kind === '统计指标';
  return (
    <Panel title={entry.name} onClose={onClose}>
      <p className="at-byline">
        {entry.publisher} · {label(places, entry.scope)} · {entry.topics.join(' · ')}
      </p>
      <p>{entry.description}</p>
      <div className="at-tags">
        {[entry.access, ...entry.formats].map((t) => (
          <span key={t}>{t}</span>
        ))}
      </div>
      {isSeries ? (
        <Series {...{ entry, places, area, year }} />
      ) : (
        <>
          <div className="at-guide">
            <b>如何获取</b>
            <p>{entry.guide}</p>
          </div>
          <p className="at-note">{entry.tags.join(' · ')}</p>
        </>
      )}
      {entry.kind === '精选来源' && (
        <p className="at-note">
          入口快照 · 2026-12-28　{check[entry.id] || '网址有响应，具体数据的下载条件以原站为准。'}
        </p>
      )}
      {entry.kind === '开放门户' && (
        <div className="at-guide at-condition">
          <b>
            {entry.origin} · {entry.health ? healthLabels[entry.health.state] : '未检测'}
          </b>
          {entry.health && (
            <p>
              检测于 {new Date(entry.health.at).toLocaleString('zh-CN')}
              {entry.health.code ? ' · HTTP ' + entry.health.code : ''}。仅抽查入口响应。
            </p>
          )}
          {entry.health?.alt && (
            <>
              <b>备用入口 · {entry.health.alt[2]}</b>
              <a href={entry.health.alt[1]} {...external}>
                {entry.health.alt[0]} ↗
              </a>
              <p>{new URL(entry.health.alt[1]).hostname} · 检测时有响应，需另行核对地区、年份和指标。</p>
            </>
          )}
        </div>
      )}
      <p className="at-address">{entry.url}</p>
      <div className="at-actions">
        {entry.health?.alt && (
          <a className="at-main" href={entry.health.alt[1]} {...external}>
            打开备用入口
            <ArrowUpRight size={16} />
          </a>
        )}
        {!['unsafe', 'parked'].includes(entry.health?.state || '') && (
          <a className={entry.health?.alt ? 'at-soft' : 'at-main'} href={entry.url} {...external}>
            {isSeries ? '指标原页' : '打开数据源'}
            <ArrowUpRight size={16} />
          </a>
        )}
        {entry.api && (
          <a className="at-soft" href={entry.api} {...external}>
            API 入口
            <ExternalLink size={14} />
          </a>
        )}
        <button
          className="at-soft"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(entry.url);
              setCopy('已复制');
            } catch {
              setCopy('请手动复制上方地址');
            }
          }}
        >
          {copy === '已复制' ? <Check size={15} /> : <Copy size={15} />}
          {copy || '复制链接'}
        </button>
        <button className="at-soft" aria-pressed={saved} onClick={save}>
          <Bookmark size={15} fill={saved ? 'currentColor' : 'none'} />
          {saved ? '已收藏' : '收藏'}
        </button>
      </div>
    </Panel>
  );
}

function OnlineResults({ provider, query }: { provider: string; query: string }) {
  const results = useQuery({
    queryKey: ['atlas-online', provider, query],
    retry: false,
    refetchOnWindowFocus: false,
    staleTime: 300_000,
    queryFn: ({ signal }) => searchRemote(provider, query, signal),
  });
  return (
    <section className="at-online">
      <h3>
        {provider} {results.data && <small>{results.data.length} 条</small>}
      </h3>
      {results.isPending ? (
        <p role="status">
          <LoaderCircle size={15} className="animate-spin" /> 检索中…
        </p>
      ) : results.isError ? (
        <p role="alert">
          {results.error.message} <button onClick={() => results.refetch()}>重试</button>
        </p>
      ) : results.data.length === 0 ? (
        <p>没有匹配结果，可换用英文关键词。</p>
      ) : (
        <ul>
          {results.data.map((hit, i) => (
            <li key={i}>
              <a href={hit.url} {...external}>
                {hit.title}
                <ArrowUpRight size={15} />
              </a>
              <small>{[hit.publisher, hit.year].filter(Boolean).join(' · ')}</small>
              <p>{hit.detail}</p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
export function Online({ initial, suggestion, onClose }: { initial: string; suggestion: string; onClose: () => void }) {
  const [value, setValue] = useState(initial);
  const [query, setQuery] = useState('');
  return (
    <Panel title="联网检索" onClose={onClose} wide>
      <p>提交后，将把搜索词发送给 {providers.join('、')}，每库最多展示 12 条。请勿输入私密信息。</p>
      <form
        className="at-search"
        onSubmit={(e) => {
          e.preventDefault();
          setQuery(value.trim());
        }}
      >
        <Search size={20} />
        <input
          aria-label="联网关键词"
          placeholder="试试 climate、traffic 或 satellite"
          maxLength={120}
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
        <button className="at-main" disabled={!value.trim()}>
          开始检索
        </button>
      </form>
      {suggestion && value !== suggestion && (
        <p className="at-hint">
          也可用英文搜索　<button onClick={() => setValue(suggestion)}>{suggestion}</button>
        </p>
      )}
      <p className="at-note">
        仅按关键词搜索，建议使用英文。也可前往
        <a
          {...external}
          href={'https://datasetsearch.research.google.com/search?query=' + encodeURIComponent(value.trim())}
        >
          Google 数据集搜索 <ArrowUpRight size={14} />
        </a>
        或{' '}
        <a {...external} href={'https://www.kaggle.com/datasets?search=' + encodeURIComponent(value.trim())}>
          Kaggle <ArrowUpRight size={14} />
        </a>
        。
      </p>
      {query && (
        <>
          <strong>“{query}” 的检索结果</strong>
          <div className="at-remote-grid">
            {providers.map((provider) => (
              <OnlineResults key={provider} provider={provider} query={query} />
            ))}
          </div>
        </>
      )}
    </Panel>
  );
}
