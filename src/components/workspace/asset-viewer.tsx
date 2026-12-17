'use client';

import { useQuery } from '@tanstack/react-query';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Copy,
  FileText,
  Folder,
  Maximize,
  Minimize,
  RotateCw,
  Search,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import Image from 'next/image';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { api, apiRoot, type ArchiveEntry, type Asset, type AssetPreview, type PreviewGrid, sizeLabel } from './api';
import { Busy, Empty, ErrorNotice } from './shared';
import './asset-viewer.css';

export function AssetViewer({
  asset,
  path,
  onSheet,
  archiveLink,
}: {
  asset: Asset;
  path: string;
  onSheet?: (name: string) => void;
  archiveLink?: string;
}) {
  const root = useRef<HTMLElement>(null);
  const [full, setFull] = useState(false);
  const [mode, setMode] = useState<'preview' | 'text' | 'hex'>('preview');
  const [sheet, setSheet] = useState(0);
  const pdf = asset.media_type === 'application/pdf';
  // Files uploaded before Office support may still be classified as archives or binary files.
  const format = asset.metadata.format ?? '';
  const office = /^(docx?|pptx?|odt|odp)$/.test(format) || /\.(docx?|pptx?|odt|odp)$/i.test(asset.name);
  const textMode = pdf || format === 'docx' || format === 'pptx';
  const inline = apiRoot + path + '/inline';

  useEffect(() => {
    const update = () => setFull(document.fullscreenElement === root.current);
    document.addEventListener('fullscreenchange', update);
    return () => document.removeEventListener('fullscreenchange', update);
  }, []);
  useEffect(() => {
    if (!full) return;
    function escape(event: KeyboardEvent) {
      if (event.key === 'Escape' && !document.fullscreenElement) setFull(false);
    }
    document.addEventListener('keydown', escape);
    return () => document.removeEventListener('keydown', escape);
  }, [full]);

  function toggleFull() {
    if (document.fullscreenElement) {
      void document.exitFullscreen();
      return;
    }
    if (!full && root.current?.requestFullscreen) {
      void root.current.requestFullscreen().catch(() => setFull(true));
      return;
    }
    setFull(!full);
  }

  return (
    <section className={'asset-viewer' + (full ? ' is-full' : '')} ref={root} aria-label="文件预览">
      <div className="av-bar av-modes">
        <button aria-pressed={mode === 'preview'} onClick={() => setMode('preview')}>
          {pdf ? 'PDF 原件' : office ? '原版式' : asset.kind === 'archive' ? '压缩包目录' : '预览'}
        </button>
        {textMode && (
          <button aria-pressed={mode === 'text'} onClick={() => setMode('text')}>
            文本模式
          </button>
        )}
        {(asset.kind !== 'file' || office) && (
          <button aria-pressed={mode === 'hex'} onClick={() => setMode('hex')}>
            十六进制
          </button>
        )}
        <button
          className="av-full"
          onClick={toggleFull}
          aria-label={full ? '退出全屏' : '全屏预览'}
          title={full ? '退出全屏' : '全屏预览'}
        >
          {full ? <Minimize size={16} /> : <Maximize size={16} />}
        </button>
      </div>
      {mode === 'preview' && pdf ? (
        <iframe className="asset-pdf" title="PDF 预览" src={inline + '#view=FitH'} />
      ) : mode === 'preview' && office ? (
        <OfficeReader path={path} />
      ) : mode === 'preview' && asset.kind === 'image' ? (
        <ImageReader asset={asset} src={inline} />
      ) : mode === 'preview' && ['audio', 'video'].includes(asset.kind) ? (
        <Media asset={asset} src={inline} />
      ) : (
        <PageReader
          key={mode + sheet}
          asset={asset}
          path={path}
          archiveLink={archiveLink}
          hex={mode === 'hex' || asset.kind === 'file'}
          sheet={sheet}
          select={(index, name) => {
            setSheet(index);
            onSheet?.(name);
          }}
        />
      )}
    </section>
  );
}

function OfficeReader({ path }: { path: string }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const rendition = useQuery({
    queryKey: ['office-preview', path],
    staleTime: Infinity,
    gcTime: 0,
    retry: false,
    queryFn: async ({ signal }) => {
      const response = await fetch(apiRoot + path + '/office.pdf', { signal, cache: 'no-store' });
      if (!response.ok) {
        const body = await response.json().catch(() => null);
        throw new Error(body?.message ?? '原版式预览暂时不可用，请稍后重试。');
      }
      if (!response.headers.get('content-type')?.startsWith('application/pdf'))
        throw new Error('预览服务没有返回有效的 PDF 文件。');
      return response.blob();
    },
  });
  useEffect(() => {
    if (!rendition.data || !frame.current) return;
    const preview = URL.createObjectURL(rendition.data);
    frame.current.src = preview + '#view=FitH';
    return () => URL.revokeObjectURL(preview);
  }, [rendition.data]);
  if (rendition.error) return <ErrorNotice error={rendition.error} retry={() => void rendition.refetch()} />;
  if (!rendition.data) return <Busy label="正在渲染页面、图片和表格…" />;
  return <iframe className="asset-pdf" title="原版式预览" ref={frame} />;
}

function Media({ asset, src }: { asset: Asset; src: string }) {
  const [attempt, setAttempt] = useState(0);
  const [url, setUrl] = useState(src);
  const [failed, setFailed] = useState(false);
  const pending = attempt > 0 && url === src;
  function prepare() {
    setFailed(false);
    setUrl(src);
    setAttempt(attempt + 1);
  }
  useEffect(() => {
    if (!attempt) return;
    const controller = new AbortController();
    let objectUrl: string | undefined;
    // Back the player with one local copy so seeking never restarts the transcode.
    void fetch(src + '?compatible=true', { signal: controller.signal, cache: 'no-store' })
      .then((response) => {
        if (!response.ok) throw new Error('兼容版不可用');
        return response.blob();
      })
      .then((blob) => {
        if (controller.signal.aborted) return;
        objectUrl = URL.createObjectURL(blob);
        setUrl(objectUrl);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [attempt, src]);
  const playback = {
    controls: true,
    preload: 'metadata',
    'aria-label': asset.name,
    src: url,
    onError: () => (attempt ? setFailed(true) : prepare()),
  };
  return (
    <div className={'asset-media ' + asset.kind}>
      {failed ? (
        <p role="alert">
          兼容版播放失败，请检查网络或切换到十六进制查看内容。
          <button className="ops-button" onClick={prepare}>
            重试播放
          </button>
        </p>
      ) : pending ? (
        <p role="status">浏览器无法直接播放原件，正在准备兼容版…</p>
      ) : (
        <>
          {asset.kind === 'audio' ? <audio {...playback} /> : <video playsInline {...playback} />}
          {attempt > 0 && <p role="status">正在使用兼容版播放，原文件保持不变。</p>}
        </>
      )}
    </div>
  );
}

function ImageReader({ asset, src }: { asset: Asset; src: string }) {
  const [frame, setFrame] = useState(0);
  const frames = asset.media_type === 'image/tiff' ? (asset.metadata.frames ?? 1) : 1;
  return (
    <>
      <CanvasImage key={frame} asset={asset} src={frames > 1 ? src + '?frame=' + frame : src} />
      {frames > 1 && (
        <div className="av-bar av-pages">
          <button disabled={!frame} onClick={() => setFrame(frame - 1)}>
            上一帧
          </button>
          <span>
            {frame + 1} / {frames}
          </span>
          <button disabled={frame >= frames - 1} onClick={() => setFrame(frame + 1)}>
            下一帧
          </button>
        </div>
      )}
    </>
  );
}

function CanvasImage({ asset, src }: { asset: Asset; src: string }) {
  const viewport = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  const [bounds, setBounds] = useState({ width: 0, height: 0 });
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [angle, setAngle] = useState(0);
  const [zoom, setZoom] = useState<number>();
  const drag = useRef<{ x: number; y: number } | null>(null);
  const width = angle % 180 ? size.height : size.width;
  const height = angle % 180 ? size.width : size.height;
  const fit = width && height ? Math.min(8, bounds.width / width, bounds.height / height) : 0;
  const scale = zoom ?? fit;

  useEffect(() => {
    const area = viewport.current;
    if (!area) return;
    const observer = new ResizeObserver(([entry]) =>
      setBounds({ width: entry.contentRect.width, height: entry.contentRect.height }),
    );
    observer.observe(area);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    const area = viewport.current;
    if (!area) return;
    area.scrollLeft = (area.scrollWidth - area.clientWidth) / 2;
    area.scrollTop = (area.scrollHeight - area.clientHeight) / 2;
  }, [angle, scale]);
  if (failed) return <Empty title="图片无法显示">请检查文件或切换到十六进制查看内容。</Empty>;
  return (
    <>
      <div className="av-bar av-image-tools">
        <button
          aria-label="缩小"
          title="缩小"
          disabled={!scale || scale <= 0.01}
          onClick={() => setZoom(Math.max(0.01, scale / 1.25))}
        >
          <ZoomOut size={17} />
        </button>
        <span className="asset-zoom">{scale ? Math.round(scale * 100) + '%' : '…'}</span>
        <button
          aria-label="放大"
          title="放大"
          disabled={!scale || scale >= 16}
          onClick={() => setZoom(Math.min(16, scale * 1.25))}
        >
          <ZoomIn size={17} />
        </button>
        <button aria-label="顺时针旋转" title="顺时针旋转" onClick={() => setAngle((angle + 90) % 360)}>
          <RotateCw size={16} />
        </button>
        <button aria-pressed={zoom === 1} onClick={() => setZoom(1)}>
          原始大小
        </button>
        <button aria-pressed={zoom === undefined} onClick={() => setZoom(undefined)}>
          适应窗口
        </button>
        {size.width > 0 && (
          <span className="av-dimensions">
            {size.width} × {size.height} px
          </span>
        )}
      </div>
      <div
        className={'asset-image' + (scale > fit ? ' can-pan' : '')}
        ref={viewport}
        onPointerDown={(e) => {
          if (e.pointerType !== 'mouse' || e.button !== 0 || scale <= fit) return;
          drag.current = { x: e.clientX + e.currentTarget.scrollLeft, y: e.clientY + e.currentTarget.scrollTop };
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (!drag.current) return;
          e.currentTarget.scrollLeft = drag.current.x - e.clientX;
          e.currentTarget.scrollTop = drag.current.y - e.clientY;
        }}
        onLostPointerCapture={() => {
          drag.current = null;
        }}
      >
        <div className="av-stage" style={{ width: width * scale, height: height * scale }}>
          {!size.width && <Busy label="正在读取图片" />}
          <Image
            unoptimized
            loading="eager"
            draggable={false}
            alt={asset.name}
            src={src}
            width={size.width || 1}
            height={size.height || 1}
            onError={() => setFailed(true)}
            onLoad={(e) => setSize({ width: e.currentTarget.naturalWidth, height: e.currentTarget.naturalHeight })}
            style={{
              width: size.width * scale,
              height: size.height * scale,
              transform: 'translate(-50%, -50%) rotate(' + angle + 'deg)',
            }}
          />
        </div>
      </div>
    </>
  );
}

function asGrid(data: AssetPreview['data']): PreviewGrid | undefined {
  if (data.sheets) return data.sheets[0];
  if (data.entries)
    return {
      columns: ['文件名', '类型', '原始大小', '压缩后大小', '加密'],
      rows: data.entries.map((entry) => [
        entry.name,
        entry.is_directory ? '文件夹' : '文件',
        entry.size_bytes !== undefined ? sizeLabel(entry.size_bytes) : '—',
        entry.compressed_bytes !== undefined ? sizeLabel(entry.compressed_bytes) : '—',
        entry.encrypted === undefined ? '—' : entry.encrypted ? '是' : '否',
      ]),
      row_count: data.entry_count_is_exact === false ? undefined : data.entry_count,
    };
  if (data.columns && data.rows) return { ...data, columns: data.columns, rows: data.rows };
}

function PageReader({
  asset,
  path,
  archiveLink,
  hex,
  sheet,
  select,
}: {
  asset: Asset;
  path: string;
  archiveLink?: string;
  hex: boolean;
  sheet: number;
  select: (index: number, name: string) => void;
}) {
  const [offsets, setOffsets] = useState([0]);
  const [column, setColumn] = useState(0);
  const [search, setSearch] = useState('');
  const offset = offsets.at(-1) ?? 0;
  const params = new URLSearchParams({ offset: String(offset) });
  if (hex) params.set('mode', 'hex');
  if (!hex && asset.metadata.format === 'xlsx') params.set('sheet', String(sheet));
  if (column) params.set('column_offset', String(column));
  const preview = useQuery({
    queryKey: ['asset-reader', path, params.toString()],
    queryFn: ({ signal }) => api<AssetPreview>(path + '/preview?' + params, { signal }),
    staleTime: 60000,
  });
  const data = preview.data?.data;
  if (preview.error) return <ErrorNotice error={preview.error} retry={() => void preview.refetch()} />;
  if (!data) return <Busy label="正在生成预览" />;
  const grid = asGrid(data);
  const columns = grid?.column_count ?? 0;
  const next = data.next_offset;
  const sheets = data.sheet_names;
  const total = data.page_count ?? data.slide_count;
  const range = grid
    ? (grid.rows.length
        ? '第 ' + (offset + 1) + '–' + (offset + grid.rows.length) + (data.entries ? ' 项' : ' 行')
        : '本页无记录') +
      (grid.row_count !== undefined ? ' / 共 ' + grid.row_count + (data.entries ? ' 项' : ' 行') : '')
    : hex
      ? '十六进制 · 字节 ' + offset + '–' + Math.max(offset, (next ?? offset) - 1)
      : total
        ? '第 ' + (offset + 1) + '–' + (next ?? total) + ' 页 / 共 ' + total + ' 页'
        : '第 ' + offsets.length + ' 页';
  return (
    <>
      {sheets && (
        <div className="av-bar av-sheets">
          <label>
            工作表
            <select
              aria-label="切换工作表"
              value={sheet}
              onChange={(event) => {
                const index = Number(event.target.value);
                select(index, sheets[index]);
              }}
            >
              {sheets.map((name, index) => (
                <option key={index} value={index}>
                  {name}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}
      {grid || data.text ? (
        <Contents
          key={offset + '-' + column}
          grid={grid}
          entries={data.entries}
          archiveLink={archiveLink}
          text={data.text ?? ''}
          search={search}
          setSearch={setSearch}
          offset={offset}
          hex={hex}
        />
      ) : (
        <Empty title={data.message || '文件没有可预览的文字'}>
          {asset.media_type === 'application/pdf' && '可切换到 PDF 原件阅读。'}
        </Empty>
      )}
      {grid?.cell_truncated && (
        <p className="av-warning">部分单元格只显示前 {grid.cell_character_limit} 个字符，复制时也只保留可见内容。</p>
      )}
      {data.entries && (
        <p className="av-warning">
          {archiveLink
            ? '点击文件名直接预览。需要加工时，可将单个文件转存到工作区。'
            : '这是嵌套压缩包，转存到工作区后可查看其中的文件。'}
        </p>
      )}
      {columns > 100 && (
        <div className="av-bar av-pages">
          <span>
            第 {column + 1}–{column + (grid?.columns.length ?? 0)} 列 / 共 {columns} 列
          </span>
          <button disabled={!column} onClick={() => setColumn(column - 100)}>
            前 100 列
          </button>
          <button disabled={column + 100 >= columns} onClick={() => setColumn(column + 100)}>
            后 100 列
          </button>
        </div>
      )}
      <div className="av-bar av-pages">
        <span aria-live="polite">{range}</span>
        {(offset > 0 || data.has_more) && (
          <>
            <button disabled={!offset} onClick={() => setOffsets(offsets.slice(0, -1))}>
              <ChevronLeft size={14} />
              上一页
            </button>
            <button
              disabled={!data.has_more || next === undefined || next <= offset}
              onClick={() => next !== undefined && setOffsets([...offsets, next])}
            >
              下一页
              <ChevronRight size={14} />
            </button>
          </>
        )}
      </div>
    </>
  );
}

function display(cell: unknown) {
  if (cell === null) return '';
  return typeof cell === 'object' ? JSON.stringify(cell) : String(cell);
}

function Contents({
  grid,
  entries,
  archiveLink,
  text,
  search,
  setSearch,
  offset,
  hex,
}: {
  grid?: PreviewGrid;
  entries?: ArchiveEntry[];
  archiveLink?: string;
  text: string;
  search: string;
  setSearch: (value: string) => void;
  offset: number;
  hex: boolean;
}) {
  const body = useRef<HTMLDivElement>(null);
  const [copied, setCopied] = useState('');
  const [match, setMatch] = useState(0);
  const query = search.toLowerCase();
  const rows =
    grid?.rows
      .map((row, index) => ({ index: index + offset + 1, values: row.map(display) }))
      .filter((row) => !query || row.values.some((value) => value.toLowerCase().includes(query))) ?? [];
  const fragments =
    query && !grid ? text.split(new RegExp('(' + query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')', 'gi')) : [text];
  const count = grid ? rows.length : Math.floor(fragments.length / 2);
  useEffect(() => {
    if (search && !grid) {
      const hit = body.current?.querySelector('mark.av-current');
      if (hit && body.current)
        body.current.scrollTop =
          hit.getBoundingClientRect().top - body.current.getBoundingClientRect().top + body.current.scrollTop - 48;
    }
  }, [match, search, grid]);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(''), 2500);
    return () => window.clearTimeout(timer);
  }, [copied]);

  function copy() {
    const value = grid
      ? [grid.columns, ...rows.map((row) => row.values)]
          .map((row) =>
            row.map((cell) => (/[\t\n\r"]/.test(cell) ? '"' + cell.replace(/"/g, '""') + '"' : cell)).join('\t'),
          )
          .join('\n')
      : text;
    const fallback = () => {
      if (body.current) window.getSelection()?.selectAllChildren(body.current);
      setCopied('请手动复制选中内容');
    };
    if (!navigator.clipboard) return fallback();
    void navigator.clipboard.writeText(value).then(() => setCopied('已复制'), fallback);
  }

  return (
    <>
      <div className="av-bar av-find">
        <label>
          <Search size={15} />
          <input
            type="search"
            value={search}
            aria-label="查找本页"
            placeholder={entries ? '查找本页文件' : grid ? '查找本页的行' : '查找本页'}
            onChange={(event) => {
              setSearch(event.target.value);
              setMatch(0);
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && count && !grid)
                setMatch((match + (event.shiftKey ? -1 : 1) + count) % count);
            }}
          />
        </label>
        {query && (
          <span aria-live="polite">{!count ? '没有匹配' : grid ? count + ' 行匹配' : match + 1 + ' / ' + count}</span>
        )}
        {query && count > 1 && !grid && (
          <>
            <button aria-label="上一处" onClick={() => setMatch((match + count - 1) % count)}>
              <ChevronUp size={16} />
            </button>
            <button aria-label="下一处" onClick={() => setMatch((match + 1) % count)}>
              <ChevronDown size={16} />
            </button>
          </>
        )}
        <button className="av-copy" onClick={copy} disabled={!!grid && !rows.length}>
          <Copy size={15} />
          {query && grid ? '复制匹配行' : '复制本页'}
        </button>
        {copied && <span role="status">{copied}</span>}
      </div>
      <div ref={body} className={'av-content' + (grid ? ' ops-table-wrap' : '') + (hex ? ' is-hex' : '')}>
        {grid ? (
          <table className={'ops-table' + (entries ? ' av-archive' : '')}>
            <thead>
              <tr>
                <th scope="col">#</th>
                {grid.columns.map((name, index) => (
                  <th scope="col" key={index}>
                    {name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.index}>
                  <th scope="row">{row.index}</th>
                  {row.values.map((cell, index) => (
                    <td key={index} className={query && cell.toLowerCase().includes(query) ? 'av-hit' : ''}>
                      {entries && index === 0 ? (
                        <MemberLink entry={entries[row.index - offset - 1]} archiveLink={archiveLink} />
                      ) : (
                        cell || <span className="ops-muted">空</span>
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <pre className="ops-text-preview">
            {fragments.map((value, index) =>
              index % 2 ? (
                <mark className={index === match * 2 + 1 ? 'av-current' : ''} key={index}>
                  {value}
                </mark>
              ) : (
                value
              ),
            )}
          </pre>
        )}
      </div>
    </>
  );
}

function MemberLink({ entry, archiveLink }: { entry: ArchiveEntry; archiveLink?: string }) {
  if (archiveLink && !entry.issue && !entry.is_directory && !entry.encrypted && entry.index !== undefined)
    return (
      <Link className="ops-link av-entry" href={archiveLink + '&member=' + entry.index}>
        <FileText size={16} aria-hidden="true" />
        <span>{entry.name}</span>
      </Link>
    );
  return (
    <>
      <span className="av-entry">
        {entry.is_directory ? <Folder size={16} aria-hidden="true" /> : <FileText size={16} aria-hidden="true" />}
        <span>{entry.name}</span>
      </span>
      {entry.issue && <small className="ops-row-note">{entry.issue}</small>}
    </>
  );
}
