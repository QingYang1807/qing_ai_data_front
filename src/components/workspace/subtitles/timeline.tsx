import { Captions, ChevronLeft, ChevronRight, Download, LocateFixed, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import type { Cue } from './captions';
import { clock } from './player';

const perPage = 40;

export function Timeline({ cues, change, seek, current, duration, busy, download, simplify }: {
  cues: Cue[]; change: (value: Cue[]) => void; seek: (seconds: number) => void;
  current: () => number; duration: number; busy: boolean;
  download: (format: 'srt' | 'vtt') => void; simplify: () => void;
}) {
  const [requested, setPage] = useState(0);
  const pages = Math.ceil(cues.length / perPage);
  const page = Math.min(requested, Math.max(0, pages - 1));
  const offset = page * perPage;
  function update(index: number, patch: Partial<Cue>) {
    change(cues.map((item, i) => i === index ? { ...item, ...patch } : item));
  }

  function add() {
    const start = Math.round(Math.min(current(), Math.max(0, duration - 0.1)) * 1000) / 1000;
    const cue = { start, end: Math.min(start + 3, duration), text: '' };
    const next = [...cues, cue].sort((a, b) => a.start - b.start);
    const index = next.indexOf(cue);
    change(next);
    setPage(Math.floor(index / perPage));
    requestAnimationFrame(() => document.getElementById('cue-' + index)?.focus());
  }

  return <fieldset disabled={busy} className="sub-card sub-timeline">
    <header>
      <h2><Captions />校对字幕 <small>{cues.length} 条</small></h2>
      <div className="sub-actions">
        <button className="sub-link" onClick={add} disabled={!duration}><Plus />在当前时间添加</button>
        {!!cues.length && <>
          <button className="sub-link" onClick={simplify}>转为简体</button>
          <button className="sub-btn" onClick={() => download('srt')}><Download />下载 SRT</button>
          <button className="sub-btn" onClick={() => download('vtt')}><Download />下载 VTT</button>
        </>}
      </div>
    </header>
    {!cues.length && <p className="sub-empty">选择视频后，可以自动生成字幕、导入字幕文件，或在播放位置手动添加。</p>}
    {cues.length > 0 && <div className="sub-row sub-columns">
      <span>定位</span><span>开始（秒）</span><span>结束（秒）</span><span>字幕文本</span>
    </div>}
    {cues.slice(offset, offset + perPage).map((cue, item) => {
      const i = offset + item;
      const n = i + 1;
      return <div key={i} className="sub-row">
        <button className="sub-link" aria-label={'定位第 ' + n + ' 条'} title={clock(cue.start)}
          onClick={() => seek(cue.start + Math.min(0.22, Math.max(0, (cue.end - cue.start) / 2) || 0))} disabled={!duration || !Number.isFinite(cue.start)}>
          <LocateFixed />{n}
        </button>
        {(['start', 'end'] as const).map(key => (
          <input key={key} type="number" min={0} step="0.001" aria-label={'第 ' + n + ' 条' + (key === 'start' ? '开始' : '结束') + '秒数'}
            value={Number.isFinite(cue[key]) ? cue[key] : ''}
            onChange={event => update(i, { [key]: event.target.valueAsNumber })} />
        ))}
        <textarea id={'cue-' + i} aria-label={'第 ' + n + ' 条字幕'} rows={Math.min(5, cue.text.split('\n').length)}
          value={cue.text} onChange={event => update(i, { text: event.target.value })} />
        <button className="sub-link" aria-label={'删除第 ' + n + ' 条'}
          onClick={() => change(cues.filter((_, index) => i !== index))}><Trash2 /></button>
      </div>;
    })}
    {pages > 1 && <div className="sub-actions sub-pages">
      <button className="sub-btn" disabled={page <= 0} onClick={() => setPage(page - 1)}><ChevronLeft />上一页</button>
      <label>第 <input aria-label="跳到字幕页" type="number" min="1" max={pages} value={page + 1}
        onChange={event => setPage(Math.max(0, Math.floor(Number(event.target.value)) - 1))} /> / {pages} 页</label>
      <button className="sub-btn" disabled={page >= pages - 1} onClick={() => setPage(page + 1)}>下一页<ChevronRight /></button>
    </div>}
  </fieldset>;
}
