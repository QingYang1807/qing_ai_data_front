import { Expand, FileVideo, Pause, Play, Volume2, VolumeX } from 'lucide-react';
import { useEffect, useRef, useState, type RefObject } from 'react';
import { makePainter, type Cue, type Style } from './captions';

export function clock(seconds: number) {
  const minutes = Math.floor(seconds / 60);
  return [Math.floor(minutes / 60), minutes % 60, Math.floor(seconds % 60)]
    .map(value => String(value).padStart(2, '0')).join(':');
}

export function Player({ video, file, duration, onDuration, onError, pick, draw, style, busy }: {
  video: RefObject<HTMLVideoElement | null>;
  file?: File;
  duration: number;
  onDuration: (value: number) => void;
  onError: (message: string) => void;
  pick: () => void;
  draw: ReturnType<typeof makePainter>;
  style: Style;
  busy: boolean;
}) {
  const layer = useRef<HTMLCanvasElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [at, setAt] = useState(0);
  useEffect(() => {
    const player = video.current;
    if (!player || !file) return;
    const url = URL.createObjectURL(file);
    player.setAttribute('src', url);
    return () => URL.revokeObjectURL(url);
  }, [video, file]);

  useEffect(() => {
    const player = video.current;
    const canvas = layer.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    canvas.width = player?.videoWidth || 1280;
    canvas.height = player?.videoHeight || 720;
    const example: Cue = { start: 0, end: 4, text: '晚风吹过，山谷渐渐安静。' };
    const sample = makePainter([example], style);
    const start = performance.now();
    let timer = 0;
    function paint() {
      if (!ctx || !canvas) return;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      if (player) draw(ctx, player.currentTime);
      if (!player) sample(ctx, Math.min(1, (performance.now() - start) / 1000));
      if (player ? !player.paused : performance.now() - start < 1100) timer = requestAnimationFrame(paint);
    }
    function refresh() {
      cancelAnimationFrame(timer);
      paint();
    }
    refresh();
    for (const event of ['play', 'seeked', 'pause', 'timeupdate']) player?.addEventListener(event, refresh);
    return () => {
      cancelAnimationFrame(timer);
      for (const event of ['play', 'seeked', 'pause', 'timeupdate']) player?.removeEventListener(event, refresh);
    };
  }, [video, file, duration, draw, style]);

  function toggle() {
    const player = video.current;
    if (!player) return;
    if (!player.paused) return player.pause();
    void player.play().catch(() => onError('无法播放，请检查视频编码。'));
  }

  return (
    <div className="sub-frame" ref={frame}>
      <div className="sub-screen">
        {file ? (
          <video ref={video} playsInline muted={muted} onClick={toggle}
            onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)}
            onTimeUpdate={event => setAt(event.currentTarget.currentTime)}
            onLoadedMetadata={event => {
              const v = event.currentTarget;
              if (v.videoWidth && Number.isFinite(v.duration) && v.duration > 0) return onDuration(v.duration);
              onError('没有可播放的画面，请选择包含视频轨道的文件。');
            }}
            onError={() => onError('浏览器无法播放这个文件。请换用 H.264 编码的 MP4。')} />
        ) : (
          <div className={style.position === 'middle' ? 'sub-landscape sub-lift' : 'sub-landscape'}>
            <span className="sub-sample">样式预览</span>
            <div>
              <button className="sub-pick" onClick={pick} disabled={busy}><FileVideo size={19} />选择视频</button>
              <p>或将视频拖到这里</p>
            </div>
          </div>
        )}
        <canvas aria-hidden="true" ref={layer} />
      </div>
      {!!file && <div className="sub-controls">
        <button onClick={toggle} aria-label={playing ? '暂停' : '播放'}>{playing ? <Pause /> : <Play />}</button>
        <span>{clock(at)}</span>
        <input type="range" aria-label="播放位置" value={Math.min(at, duration)} min="0" max={duration} step="0.01"
          onChange={event => { if (video.current) video.current.currentTime = event.currentTarget.valueAsNumber; }} />
        <span>{clock(duration)}</span>
        <button onClick={() => setMuted(!muted)} aria-label={muted ? '打开声音' : '静音'}>
          {muted ? <VolumeX /> : <Volume2 />}
        </button>
        <button aria-label="切换全屏" onClick={() => {
          if (document.fullscreenElement) return void document.exitFullscreen();
          if (frame.current?.requestFullscreen) void frame.current.requestFullscreen();
        }}><Expand /></button>
      </div>}
    </div>
  );
}
