import type { StreamTargetChunk } from 'mediabunny';

type SaveWindow = Window & {
  showSaveFilePicker?: (options: {
    suggestedName: string;
    types: { description: string; accept: Record<string, string[]> }[];
  }) => Promise<FileSystemFileHandle>;
};

class ExportError extends Error {}

export async function encode(
  video: File,
  draw: (ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, seconds: number) => void,
  progress: (ratio: number) => void,
  signal: AbortSignal,
): Promise<Blob | null> {
  signal.throwIfAborted();
  if (typeof VideoEncoder === 'undefined' || typeof VideoDecoder === 'undefined') {
    throw new ExportError('当前环境不支持视频编解码，请使用桌面版 Chrome 或 Edge 通过 HTTPS 打开。');
  }

  // Open the picker before loading the codec bundle, while the click still has user activation.
  const handle = await (window as SaveWindow).showSaveFilePicker?.({
    suggestedName: video.name.replace(/\.[^.]+$/, '') + '-字幕.mp4',
    types: [{ description: 'MP4 视频', accept: { 'video/mp4': ['.mp4'] } }],
  }).catch((error: unknown) => {
    if (error instanceof DOMException && error.name === 'AbortError') throw error;
    throw new ExportError('无法打开保存窗口，请允许浏览器保存文件，并从字幕编辑页面重新点击导出。');
  });
  signal.throwIfAborted();
  const { BlobSource, Conversion, Input, MATROSKA, MP4, Mp4OutputFormat, Output, QTFF, StreamTarget, WEBM } =
    await import('mediabunny').catch(() => {
      throw new ExportError('无法加载视频导出组件，请检查网络连接后重试。');
    });
  const input = new Input({ source: new BlobSource(video), formats: [MP4, QTFF, WEBM, MATROSKA] });
  let file: FileSystemWritableFileStream | undefined;
  let blob = new Blob();
  try {
    // StreamTarget closes its stream even on cancellation. Commit the actual file only after successful muxing.
    const target = new StreamTarget(new WritableStream<StreamTargetChunk>({
      write(chunk) {
        signal.throwIfAborted();
        if (file) return file.write(chunk);
        const end = chunk.position + chunk.data.byteLength;
        if (end > 256 * 1024 ** 2) {
          throw new ExportError('当前浏览器无法直接写入磁盘，下载模式仅支持 256 MiB 以内的成片。请用桌面版 Chrome 或 Edge 直接保存。');
        }
        // MP4 finalization patches the media size near the beginning of the file.
        blob = new Blob([blob.slice(0, chunk.position), chunk.data, blob.slice(end)], { type: 'video/mp4' });
      },
    }), { chunked: true, chunkSize: 4 * 1024 ** 2 });
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new ExportError('无法创建字幕画布，请关闭其他视频编辑页面后重试。');

    const conversion = await Conversion.init({
      input,
      output: new Output({ format: new Mp4OutputFormat({ fastStart: false }), target }),
      tracks: 'primary',
      showWarnings: false,
      video: {
        codec: 'avc',
        allowTransformationMetadata: false,
        process(sample) {
          signal.throwIfAborted();
          if (canvas.width !== sample.displayWidth) canvas.width = sample.displayWidth;
          if (canvas.height !== sample.displayHeight) canvas.height = sample.displayHeight;
          sample.draw(ctx, 0, 0);
          ctx.save();
          draw(ctx, sample.timestamp);
          ctx.restore();
          return canvas;
        },
      },
    });
    if (!conversion.isValid || !conversion.utilizedTracks.some(track => track.isVideoTrack())) {
      throw new ExportError('无法读取画面或编码 H.264，请使用桌面版 Chrome 或 Edge，并确认源视频可正常播放。');
    }
    if (conversion.discardedTracks.some(item => item.track.isAudioTrack())) {
      throw new ExportError('无法保留原视频的音轨，请先将音频转为 AAC 后重试。');
    }

    signal.throwIfAborted();
    file = await handle?.createWritable();
    signal.throwIfAborted();
    const cancel = () => { void conversion.cancel().catch(() => {}); };
    signal.addEventListener('abort', cancel, { once: true });
    let previous = -1;
    conversion.onProgress = ratio => {
      const percent = Math.min(Math.floor(ratio * 100), 99);
      if (percent <= previous) return;
      previous = percent;
      progress(percent / 100);
    };
    try {
      await conversion.execute();
    } finally {
      signal.removeEventListener('abort', cancel);
    }
    signal.throwIfAborted();
    await file?.close();
    progress(1);
    return file ? null : blob;
  } catch (error) {
    await file?.abort().catch(() => {});
    signal.throwIfAborted();
    if (error instanceof ExportError) throw error;
    throw new ExportError('视频导出失败，请检查源文件、保存权限和磁盘空间，或尝试 H.264 + AAC 的 MP4 视频。');
  } finally {
    input.dispose();
  }
}
