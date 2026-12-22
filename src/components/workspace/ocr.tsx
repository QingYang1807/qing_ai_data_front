'use client';

import { useQuery } from '@tanstack/react-query';
import { Copy } from 'lucide-react';
import { useState } from 'react';
import { api, apiRoot, type Asset } from './api';
import { Busy, ErrorNotice } from './shared';
import './ocr.css';

type Layout = {
  width: number;
  height: number;
  tiles: number;
  review_count: number;
  lines: { text: string; top: number; bottom: number; confidence: number; review: boolean }[];
};

export function OcrHint({ asset }: { asset?: Asset }) {
  const width = asset?.metadata.width;
  const height = asset?.metadata.height;
  const narrow = width && height && height >= width * 2 && width < 480;
  return (
    <div className="ocr-hint">
      {width && height && <strong>{width} × {height} 像素 · </strong>}
      长截图自动分段，识别后可逐行对照原图。建议上传未压缩的截图。
      {narrow && <div role="alert">长图宽度较小，正文可能看不清。可改用原始文件或分段截图。</div>}
    </div>
  );
}

export function OcrResult({ workspace, layout, source }: { workspace: string; layout: string; source?: string }) {
  const base = '/workspaces/' + workspace + '/assets/';
  const [review, setReview] = useState(false);
  const [selected, setSelected] = useState<number>();
  const [copy, setCopy] = useState('');
  const [imageError, setImageError] = useState(false);
  const [zoom, setZoom] = useState(false);
  const result = useQuery({
    queryKey: [workspace, 'ocr-layout', layout],
    queryFn: ({ signal }) => api<Layout>(base + layout + '/content', { signal }),
  });
  if (result.isPending) return <Busy label="正在读取识别结果" />;
  if (result.isError) return <ErrorNotice error={result.error} retry={() => void result.refetch()} />;
  const data = result.data;
  const active = selected === undefined ? undefined : data.lines[selected];

  function copyAll() {
    if (!navigator.clipboard) return setCopy('无法访问剪贴板，请下载文本');
    void navigator.clipboard.writeText(data.lines.map(line => line.text).join('\n')).then(
      () => setCopy('已复制全文'),
      () => setCopy('复制失败，请下载文本'),
    );
  }

  return (
    <section className="ocr-result" aria-label="文字识别结果">
      <div className="ops-actions">
        <strong>识别结果</strong>
        <span>{data.tiles} 段 · {data.lines.length} 行</span>
        {data.review_count > 0 && (
          <button type="button" className="ops-button" aria-pressed={review} onClick={() => {
            setReview(!review);
            setSelected(undefined);
          }}>
            {review ? '显示全部 · ' + data.lines.length : '只看待核对 · ' + data.review_count} 行
          </button>
        )}
        <button type="button" className="ops-button" onClick={copyAll}><Copy size={14} />复制全文</button>
        <small role="status">{copy}</small>
      </div>
      {source && <p>点选一行查看原图。置信度仅供参考，请核对重要数字。</p>}
      {active && source && (
        <figure>
          <figcaption>
            第 {(selected ?? 0) + 1} 行 · 置信度 {active.confidence > 0.999 ? '＞99.9' : (active.confidence * 100).toFixed(1)}%
            {!imageError && (
              <button type="button" className="ops-link" aria-pressed={zoom} onClick={() => setZoom(!zoom)}>
                {zoom ? '适应宽度' : '放大原图'}
              </button>
            )}
          </figcaption>
          {imageError ? <p>无法载入图片，请打开原文件核对。</p> : (
            <div className="ocr-crop">
              <svg role="img" aria-label="对应原图" style={{ width: zoom ? '200%' : '100%' }}
                viewBox={`0 ${active.top - 6} ${data.width} ${active.bottom - active.top + 12}`}>
                <image href={apiRoot + base + source + '/inline'} width={data.width} height={data.height}
                  onError={() => setImageError(true)} />
              </svg>
            </div>
          )}
        </figure>
      )}
      <div className="ocr-lines" key={String(review)}>
        {data.lines.map((line, index) => (
          (!review || line.review) && (
            <button type="button" key={index} disabled={!source} aria-pressed={selected === index}
              onClick={() => setSelected(selected === index ? undefined : index)}>
              <small>{index + 1}</small>
              <span>{line.text}</span>
              {line.review && <strong>待核对</strong>}
            </button>
          )
        ))}
      </div>
    </section>
  );
}
