/// <reference lib="es2022.intl" />

export type Cue = { start: number; end: number; text: string };

export function parseCaptions(text: string): Cue[] {
  const input = text.replace(/\r\n?/g, '\n').trim();
  const vtt = /^WEBVTT(?:\s|$)/.test(input);
  const cues: Cue[] = [];
  for (const block of input.split(/\n(?:[ \t]*\n)+/)) {
    if (vtt && /^(?:NOTE|STYLE|REGION)(?:\s|$)/.test(block)) continue;
    if (vtt && block.startsWith('WEBVTT') && !block.includes('-->')) continue;
    const lines = block.trim().split('\n');
    const index = lines[0].includes('-->') ? 0 : 1;
    const range = lines[index]?.trim().match(/^(\S+)\s*-->\s*(\S+)(?:\s+.*)?$/);
    const label = '第 ' + (cues.length + 1) + ' 条字幕';
    const start = timestamp(range?.[1]);
    const end = timestamp(range?.[2]);
    if (!Number.isFinite(start) || !Number.isFinite(end))
      throw new Error(label + '时间格式错误，请使用 00:00:01,000 --> 00:00:03,000。');
    if (end <= start) throw new Error(label + '的结束时间必须晚于开始时间。');
    const body = lines.slice(index + 1).join('\n');
    if (/^\s*\d+:\S+\s*-->/m.test(body)) throw new Error(label + '内有多条时间轴，请用空行分隔字幕。');
    const content = body
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/?(?:b|i|u|font|c|v|lang|ruby|rt)(?:[.\s][^>]*)?>|<[\d:.]+>/gi, '')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&nbsp;/g, '\u00a0')
      .replace(/&amp;/g, '&')
      .trim();
    if (!content) throw new Error(label + '缺少正文。');
    cues.push({ start, end, text: content });
  }
  if (!cues.length) throw new Error('未找到字幕，请选择含时间轴的 SRT 或 WebVTT 文件。');
  return cues.sort((a, b) => a.start - b.start);
}

function timestamp(value?: string) {
  const parts = value?.match(/^(?:(\d+):)?([0-5]\d):([0-5]\d)[,.](\d{1,3})$/);
  if (!parts) return NaN;
  const seconds = Number(parts[1] ?? 0) * 3600 + Number(parts[2]) * 60 + Number(parts[3]);
  const ms = seconds * 1000 + Number(parts[4].padEnd(3, '0'));
  return Number.isSafeInteger(ms) ? ms / 1000 : NaN;
}

export function formatCaptions(cues: Cue[], format: 'srt' | 'vtt'): string {
  const vtt = format === 'vtt';
  const time = (seconds: number) => {
    const ms = Math.round(seconds * 1000);
    const clock = [Math.floor(ms / 3600000), Math.floor(ms / 60000) % 60, Math.floor(ms / 1000) % 60]
      .map((part) => String(part).padStart(2, '0'))
      .join(':');
    return clock + (vtt ? '.' : ',') + String(ms % 1000).padStart(3, '0');
  };
  const blocks = cues.map((cue, index) => {
    const content = cue.text.trim();
    const text = vtt ? content.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;') : content;
    const timing = time(cue.start) + ' --> ' + time(cue.end);
    return (vtt ? '' : index + 1 + '\n') + timing + '\n' + text + '\n';
  });
  return (vtt ? 'WEBVTT\n\n' : '') + blocks.join('\n');
}

export type Style = {
  font: string;
  size: number;
  color: string;
  position: 'top' | 'middle' | 'bottom';
  animation: 'none' | 'fade' | 'pop' | 'slide';
  backdrop: boolean;
};

type Context = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

export function makePainter(cues: Cue[], style: Style) {
  const timeline = [...cues].sort((a, b) => a.start - b.start);
  // An earlier, longer cue can remain visible after later cues have ended.
  const latestEnd: number[] = [];
  timeline.forEach((cue, i) => latestEnd.push(Math.max(latestEnd[i - 1] ?? 0, cue.end)));
  const words = new Intl.Segmenter('zh', { granularity: 'word' });
  const letters = new Intl.Segmenter('zh', { granularity: 'grapheme' });
  let cached: ReturnType<typeof layout> | undefined;

  return (ctx: Context, seconds: number) => {
    const width = ctx.canvas.width;
    const height = ctx.canvas.height;
    if (!width || !height) return;
    const size = Math.min((style.size * height) / 1080, width / 8);
    ctx.save();
    ctx.font = '700 ' + size + 'px ' + style.font;
    // Reuse measured lines until a cue enters or leaves, the playhead seeks back, or the canvas resizes.
    if (!cached || cached.width !== width || cached.height !== height || seconds < cached.from || seconds >= cached.until)
      cached = layout(ctx, seconds, size);
    const frame = cached;
    if (!frame.blocks.length) {
      ctx.restore();
      return;
    }

    const scale = Math.min(1, (height * 0.8) / frame.total);
    const free = height - scale * frame.total;
    const top = style.position === 'middle' ? free / 2 : style.position === 'top' ? height * 0.08 : free - height * 0.08;
    ctx.translate(width / 2, top);
    ctx.scale(scale, scale);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.92)';
    ctx.lineWidth = size * 0.11;

    for (const block of frame.blocks) {
      ctx.save();
      ctx.translate(0, block.height / 2);
      const duration = Math.min(0.2, (block.cue.end - block.cue.start) / 3);
      const enter = Math.min(1, (seconds - block.cue.start) / duration);
      if (style.animation === 'fade') ctx.globalAlpha *= Math.min(enter, (block.cue.end - seconds) / duration);
      if (style.animation === 'slide') {
        ctx.globalAlpha *= enter;
        ctx.translate(0, size * 0.7 * (1 - enter) ** 2);
      }
      if (style.animation === 'pop') {
        const zoom = 1 + (1 - enter) ** 2 * (enter - 0.32);
        ctx.scale(zoom, zoom);
      }
      if (block.backdrop) {
        ctx.fillStyle = 'rgba(0, 0, 0, 0.64)';
        ctx.fill(block.backdrop);
      }
      ctx.fillStyle = style.color;
      block.lines.forEach((line, i) => {
        const y = (i - (block.lines.length - 1) / 2) * frame.lineHeight;
        ctx.strokeText(line, 0, y);
        ctx.fillText(line, 0, y);
      });
      ctx.restore();
      ctx.translate(0, block.height + frame.gap);
    }
    ctx.restore();
  };

  function layout(ctx: Context, from: number, size: number) {
    const width = ctx.canvas.width;
    const height = ctx.canvas.height;
    const lineHeight = size * 1.32;
    const gap = size * 0.16;
    let low = 0;
    let high = timeline.length;
    while (low < high) {
      const mid = Math.floor((low + high) / 2);
      if (timeline[mid].start <= from) low = mid + 1;
      else high = mid;
    }

    let until = timeline[low]?.start ?? Infinity;
    const blocks = [];
    for (let i = low - 1; i >= 0 && latestEnd[i] > from; i--) {
      const cue = timeline[i];
      if (cue.end <= from) continue;
      until = Math.min(until, cue.end);
      const lines = cue.text.trim().split('\n').flatMap((line) => wrap(ctx, line, width * 0.84));
      const blockHeight = lines.length * lineHeight;
      const backdrop = style.backdrop ? new Path2D() : undefined;
      if (backdrop) {
        const widest = lines.reduce((max, line) => Math.max(max, ctx.measureText(line).width), 0);
        const padded = widest + 0.7 * size;
        backdrop.roundRect(-padded / 2, -blockHeight / 2, padded, blockHeight, size * 0.18);
      }
      blocks.push({ cue, lines, height: blockHeight, backdrop });
    }
    const total = blocks.reduce((sum, block) => sum + block.height + gap, -gap);
    return { from, until, width, height, blocks: blocks.reverse(), total, lineHeight, gap };
  }

  function wrap(ctx: Context, text: string, limit: number) {
    if (ctx.measureText(text).width <= limit) return [text];
    const lines: string[] = [];
    let line = '';
    function append(token: string) {
      if (line && ctx.measureText(line + token).width > limit) {
        lines.push(line.trimEnd());
        line = '';
      }
      line += line ? token : token.trimStart();
    }
    const tokens: string[] = [];
    for (const word of words.segment(text)) {
      if (tokens.length && /^[。，、！？：；…）》」』】”’.,!?:;)]/u.test(word.segment)) {
        tokens[tokens.length - 1] += word.segment;
        continue;
      }
      tokens.push(word.segment);
    }
    for (const token of tokens) {
      if (ctx.measureText(token).width <= limit) {
        append(token);
        continue;
      }
      for (const letter of letters.segment(token)) append(letter.segment);
    }
    if (line) lines.push(line.trimEnd());
    return lines;
  }
}
