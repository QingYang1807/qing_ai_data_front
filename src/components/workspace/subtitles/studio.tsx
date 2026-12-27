'use client';

import { ArrowLeft, AudioLines, CheckCircle2, CircleAlert, Download, FileUp, Film, Laptop, LoaderCircle, Upload, X } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { PermissionSnapshot } from '../api';
import { useEffect, useMemo, useRef, useState } from 'react';
import { api, apiRoot, type Asset, sizeLabel } from '../api';
import { Appearance, defaults } from './appearance';
import { formatCaptions, makePainter, parseCaptions, type Cue } from './captions';
import { encode } from './encode';
import { Player, clock } from './player';
import { recognize, type Recognition } from './recognize';
import { Timeline } from './timeline';
import './studio.css';

function save(blob: Blob, name: string) {
  const anchor = document.createElement('a');
  anchor.href = URL.createObjectURL(blob);
  anchor.download = name;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(anchor.href), 60000);
}

function issue(cue: Cue) {
  return !Number.isFinite(cue.start) || !Number.isFinite(cue.end) || cue.start < 0 ||
    Math.round(1000 * cue.end) <= Math.round(1000 * cue.start) || !cue.text.trim() || /\n\s*\n/.test(cue.text.trim());
}

export function SubtitleStudio() {
  return <Suspense fallback={<p>正在加载字幕编辑器…</p>}><ScopedStudio /></Suspense>;
}

function ScopedStudio() {
  const params = useSearchParams();
  const workspace = params.get('workspace');
  const scope = useQuery({
    queryKey: ['subtitle-permission', workspace],
    queryFn: ({signal}) => api<PermissionSnapshot>('/workspaces/' + encodeURIComponent(workspace!) + '/iam/me', {signal}),
    enabled: !!workspace,
    refetchInterval: 15000,
  });
  if (workspace && scope.isPending) return <p role="status">正在核对工作区权限…</p>;
  if (workspace && (scope.error || !scope.data?.allowed.includes('page.subtitles.view')))
    return <main><p role="alert">当前账号无法使用此工作区的字幕编辑器。</p><Link href="/dashboard">返回工作台</Link></main>;
  // The public, offline editor never fetches workspace data without a selected workspace.
  return <Editor key={params.toString()} />;
}

function Editor() {
  const pickVideo = useRef<HTMLInputElement>(null);
  const pickCaptions = useRef<HTMLInputElement>(null);
  const player = useRef<HTMLVideoElement>(null);
  const [file, setFile] = useState<File>();
  const [duration, setDuration] = useState(0);
  const [language, setLanguage] = useState<Recognition['language']>('auto');
  const [style, setStyle] = useState(defaults);
  const [cues, setCues] = useState<Cue[]>([]);
  const [task, setTask] = useState<AbortController>();
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const rows = useMemo(() => cues.filter(cue => !issue(cue)).sort((a, b) => a.start - b.start), [cues]);
  const draw = useMemo(() => makePainter(rows, style), [rows, style]);
  const invalid = cues.findIndex(issue);
  const outside = duration > 0 ? rows.filter(cue => cue.start >= duration).length : 0;
  const problem = invalid >= 0 ? `请检查第 ${invalid + 1} 条，填写正文、有效的起止时间，删除多余空行。` : '';
  const base = file?.name.replace(/\.[^.]+$/, '') || '字幕';
  const busy = !!task;

  useEffect(() => () => task?.abort(), [task]);

  useEffect(() => {
    const query = new URLSearchParams(location.search);
    const workspace = query.get('workspace');
    const movie = query.get('video');
    const subtitles = query.get('captions');
    if (!workspace || !movie) return;
    const controller = new AbortController();
    const signal = controller.signal;
    const root = '/workspaces/' + encodeURIComponent(workspace) + '/assets/';
    async function read(id: string) {
      const response = await fetch(apiRoot + root + encodeURIComponent(id) + '/content', { signal });
      if (!response.ok) throw new Error('文件读取失败，请检查登录状态和工作区权限。');
      return response;
    }
    async function load(id: string) {
      setTask(controller);
      setStatus('正在读取工作区文件…');
      const asset = await api<Asset>(root + encodeURIComponent(id), { signal });
      if (subtitles) {
        const response = await read(subtitles);
        setCues(parseCaptions(await response.text()));
      }
      if (asset.kind !== 'video') {
        if (!subtitles) throw new Error('请选择包含画面的视频文件。');
        setStatus('已载入字幕。请选择与这段录音匹配的视频。');
        return;
      }
      const blob = await (await read(asset.id)).blob();
      signal.throwIfAborted();
      setFile(new File([blob], asset.name, { type: asset.media_type }));
      setStatus('');
    }
    void load(movie).catch(reason => {
      if (signal.aborted) setStatus('已取消读取，可以选择本机视频。');
      if (!signal.aborted) fail(reason);
    }).finally(() => {
      setTask(current => current === controller ? undefined : current);
    });
    return () => controller.abort();
  }, []);

  function edit(value: Cue[]) {
    setCues(value);
    setStatus('');
    setError('');
  }

  function replace() {
    return !cues.length || window.confirm('将替换当前字幕。需要保留的修改请先下载 SRT。继续吗？');
  }

  async function select(next?: File) {
    if (!next || busy) return;
    if (/\.(srt|vtt)$/i.test(next.name)) {
      const parsed = parseCaptions(await next.text());
      if (!replace()) return;
      edit(parsed);
      setRevision(value => value + 1);
      return;
    }
    if (!/\.(mov|mp4|m4v|webm|mkv)$/i.test(next.name)) throw new Error('请选择 MP4、MOV、WebM、MKV 视频或 SRT / VTT 字幕。');
    if (file && !replace()) return;
    if (file) edit([]);
    setDuration(0);
    setStatus('');
    setError('');
    setFile(next);
  }

  function fail(reason: unknown) {
    setStatus('');
    setError(reason instanceof Error ? reason.message : '处理未完成，请检查输入文件后重试。');
  }

  async function run(kind: 'transcribe' | 'encode' | 'simplify') {
    if (task || (kind !== 'simplify' && !file)) return;
    if (kind === 'transcribe' && !replace()) return;
    const controller = new AbortController();
    const signal = controller.signal;
    setTask(controller);
    setError('');
    player.current?.pause();
    try {
      if (kind === 'simplify') {
        setStatus('正在转换简体中文…');
        const { Converter } = await import('opencc-js/t2cn');
        signal.throwIfAborted();
        const convert = Converter({ from: 't', to: 'cn' });
        setCues(cues.map(cue => ({ ...cue, text: convert(cue.text) })));
        setStatus('已转为简体，请核对专有名词。');
        return;
      }
      if (!file) return;
      if (kind === 'transcribe') {
        setStatus('正在准备识别…');
        const result = await recognize(file, language, (message, partial) => {
          setStatus(message);
          if (partial.length) setCues(partial);
        }, signal);
        setCues(result);
        setRevision(value => value + 1);
        setStatus(`已生成 ${result.length} 条字幕。请校对人名、数字和时间，再导出成片。`);
        return;
      }
      setStatus('正在准备导出…');
      const result = await encode(file, draw, ratio => setStatus('正在压制字幕 · ' + Math.round(ratio * 100) + '%'), signal);
      if (result) save(result, base + '-字幕.mp4');
      setStatus(result ? 'MP4 已生成，请在浏览器下载列表中查看。' : '已将带字幕的 MP4 保存到所选位置。');
    } catch (reason) {
      if (!signal.aborted && !(reason instanceof DOMException && reason.name === 'AbortError')) return fail(reason);
      setStatus('已取消。当前字幕仍可编辑和下载。');
    } finally {
      setTask(undefined);
    }
  }

  function download(format: 'srt' | 'vtt') {
    if (problem) return fail(new Error(problem));
    const body = formatCaptions(rows, format);
    save(new Blob([body], { type: format === 'srt' ? 'application/x-subrip' : 'text/vtt' }), base + '.' + format);
  }

  return (
    <main className="sub-studio" onDragOver={event => event.preventDefault()} onDrop={event => {
      event.preventDefault();
      void select(event.dataTransfer.files[0]).catch(fail);
    }}>
      <input type="file" hidden accept="video/*,.mkv,.m4v" ref={pickVideo} onChange={event => {
        void select(event.target.files?.[0]).catch(fail);
        event.target.value = '';
      }} />
      <input type="file" hidden accept=".srt,.vtt" ref={pickCaptions} onChange={event => {
        void select(event.target.files?.[0]).catch(fail);
        event.target.value = '';
      }} />
      <div className="sub-bar">
        <nav>
          <Link href="/dashboard"><ArrowLeft size={16} />清扬 DataOps</Link>
          <span><Laptop size={16} />浏览器本地处理</span>
        </nav>
      </div>
      <div className="sub-body">
        <header className="sub-heading">
          <div>
            <h1>视频字幕</h1>
            <p>校对文字和时间，导出字幕文件或带硬字幕的 MP4。</p>
          </div>
          <div className="sub-actions">
            <button className="sub-btn" onClick={() => pickCaptions.current?.click()} disabled={busy}><FileUp />导入 SRT / VTT</button>
            <button className="sub-btn sub-primary" onClick={() => void run('encode')}
              disabled={busy || !duration || !rows.length || !!problem || outside === rows.length}><Download />导出 MP4</button>
          </div>
        </header>
        <div className="sub-work">
          <section className="sub-source">
            <Player video={player} file={file} duration={duration} onDuration={setDuration} busy={busy}
              onError={message => { setDuration(0); fail(new Error(message)); }} pick={() => pickVideo.current?.click()}
              style={style} draw={draw} />
            {file && <div className="sub-file"><Film size={16} /><strong>{file.name}</strong>
              <span>{sizeLabel(file.size)} · {clock(duration)}</span>
              <button className="sub-link" disabled={busy} onClick={() => pickVideo.current?.click()}><Upload />更换</button>
            </div>}
            <div className="sub-auto">
              <label>识别语言
                <select disabled={busy} value={language} onChange={event => setLanguage(event.target.value as Recognition['language'])}>
                  <option value="auto">自动检测</option><option value="zh">中文</option><option value="en">英语</option>
                </select>
              </label>
              <button className="sub-btn sub-blue" disabled={busy || !duration} onClick={() => void run('transcribe')}>
                <AudioLines />自动生成字幕
              </button>
            </div>
            <p className="sub-tip">视频不会上传。首次识别下载约 100 MB。长视频请用桌面版 Chrome 或 Edge 直接保存到磁盘。</p>
          </section>
          <Appearance busy={busy} style={style} apply={setStyle} />
        </div>
        {(status || error || problem || outside > 0) && (
          <div className={'sub-status' + (error || problem ? ' warn' : '')} role={error || problem ? 'alert' : 'status'}>
            {busy ? <LoaderCircle className="sub-spin" /> : error || problem || outside ? <CircleAlert /> : <CheckCircle2 />}
            <span>{error || problem || status}{busy && '，请保持页面打开。'} {outside > 0 && `${outside} 条字幕起点超出片长，无法压入画面。`}</span>
            {busy && <button className="sub-btn" onClick={() => task.abort()}><X />取消</button>}
          </div>
        )}
        <Timeline key={revision} cues={cues} change={edit} duration={duration} busy={busy} download={download}
          simplify={() => void run('simplify')} current={() => player.current?.currentTime || 0}
          seek={seconds => {
            if (!player.current) return;
            player.current.pause();
            player.current.currentTime = seconds;
          }} />
      </div>
    </main>
  );
}
