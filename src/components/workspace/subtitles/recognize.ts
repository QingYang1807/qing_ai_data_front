import type { Cue } from './captions';

export type Recognition = { video: File; language: 'auto' | 'zh' | 'en' };
export type Update =
  | { message: string; cues?: Cue[] }
  | { error: string }
  | { done: true };

export async function recognize(
  video: File,
  language: Recognition['language'],
  report: (message: string, cues: Cue[]) => void,
  signal: AbortSignal,
): Promise<Cue[]> {
  signal.throwIfAborted();
  if (typeof AudioDecoder === 'undefined' || typeof Worker === 'undefined') {
    throw new Error('当前环境不支持本机音频解码，请用桌面版 Chrome 或 Edge 通过 HTTPS 打开，或导入现有字幕。');
  }
  report('正在读取音轨…', []);
  const worker = new Worker(new URL('./recognize.worker.ts', import.meta.url), { type: 'module' });
  const cues: Cue[] = [];
  // Terminating the worker also stops a synchronous WASM inference already in flight.
  const listeners = new AbortController();
  try {
    return await new Promise<Cue[]>((resolve, reject) => {
      signal.throwIfAborted();
      signal.addEventListener('abort', () => reject(signal.reason), { signal: listeners.signal });
      worker.onerror = () => reject(new Error('无法启动转写，请检查网络和可用内存，或直接导入字幕。'));
      worker.onmessage = (event: MessageEvent<Update>) => {
        const data = event.data;
        if ('error' in data) return reject(new Error(data.error));
        if ('done' in data) {
          if (!cues.length) return reject(new Error('没有识别到语音，请检查音轨或指定语言后重试。'));
          return resolve(cues);
        }
        if (data.cues) cues.push(...data.cues);
        report(data.message, cues.slice());
      };
      worker.postMessage({ video, language } satisfies Recognition);
    });
  } finally {
    listeners.abort();
    worker.terminate();
  }
}
