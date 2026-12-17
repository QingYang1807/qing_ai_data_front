import { BlobSource, Conversion, Input, MATROSKA, MP4, NullTarget, Output, QTFF, WavOutputFormat, WEBM } from 'mediabunny';
import type { AutomaticSpeechRecognitionPipeline } from '@huggingface/transformers';
import type { Recognition, Update } from './recognize';
import type { Cue } from './captions';

const rate = 16_000;
const roundToMillisecond = (seconds: number) => Math.round(seconds * 1000) / 1000;

class RecognitionError extends Error {}

function send(update: Update) {
  self.postMessage(update);
}

self.onmessage = (event: MessageEvent<Recognition>) => {
  transcribe(event.data).then(() => send({ done: true }), (error) => {
    send({ error: error instanceof RecognitionError ? error.message : '读取音轨失败，请尝试含 AAC 音频的 MP4 视频，或导入现有字幕。' });
  });
};

async function transcribe(request: Recognition) {
  const input = new Input({ source: new BlobSource(request.video), formats: [MP4, QTFF, WEBM, MATROSKA] });
  const track = await input.getPrimaryAudioTrack();
  if (!track) throw new RecognitionError('这个视频没有音轨，请导入字幕或手动添加。');
  if (!await track.canDecode()) throw new RecognitionError('浏览器无法解码此音轨，请换用 AAC 音频或导入字幕。');

  const picture = await input.getPrimaryVideoTrack();
  const tracks = picture ? [picture, track] : [track];
  const start = Math.max(0, await input.getFirstTimestamp(tracks));
  const duration = await input.computeDuration(tracks) - start;
  const buffer = new Float32Array(28 * rate);
  let length = 0;
  let offset = 0;
  let asr: AutomaticSpeechRecognitionPipeline | undefined;
  let language: string = request.language;

  async function flush(count: number) {
    const samples = buffer.subarray(0, count);
    const active = (amplitude: number) => Math.abs(amplitude) > 0.003;
    const first = samples.findIndex(active);
    const cues: Cue[] = [];
    if (first >= 0) {
      let last = samples.length - 1;
      while (last > first && !active(samples[last])) last--;
      const from = Math.max(0, first - rate / 5);
      const to = Math.min(count, last + rate / 5);
      asr ??= await loadWhisper().catch(() => {
        throw new RecognitionError('未能加载 Whisper 模型，请检查网络和可用内存后重试，或导入字幕。');
      });
      const audio = samples.subarray(from, to);
      send({ message: '正在识别第 ' + (Math.floor((offset + from) / rate) + 1) + ' 秒起的语音…' });
      if (language === 'auto') language = await detectLanguage(asr, audio).catch(() => {
        throw new RecognitionError('未能判断语种，请选择中文或英文后重试。');
      });
      const result = await asr(audio, { language, task: 'transcribe', return_timestamps: true }).catch(() => {
        throw new RecognitionError('语音识别失败，请检查可用内存或尝试指定语言。');
      });
      const output = Array.isArray(result) ? result[0] : result;
      const base = (offset + from) / rate;
      const limit = (offset + to) / rate;
      for (const chunk of output.chunks ?? []) {
        const text = chunk.text.trim();
        const start = roundToMillisecond(Math.max(cues.at(-1)?.end ?? base, base + (chunk.timestamp[0] ?? 0)));
        const end = roundToMillisecond(Math.min(limit, base + (chunk.timestamp[1] ?? audio.length / rate)));
        if (text && end > start) cues.push({ start, end, text });
      }
    }
    buffer.copyWithin(0, count, length);
    length -= count;
    offset += count;
    send({ message: '已处理 ' + Math.floor(Math.min(duration, offset / rate)) + ' / ' + Math.ceil(duration) + ' 秒', cues });
  }

  // NullTarget keeps the resampled PCM out of storage. Awaiting each recognition
  // inside process prevents decoding the rest of a long recording ahead of it.
  const conversion = await Conversion.init({
    input,
    output: new Output({ format: new WavOutputFormat({ large: true }), target: new NullTarget() }),
    tracks: 'primary',
    trim: { start },
    video: { discard: true },
    audio: {
      sampleRate: rate,
      numberOfChannels: 1,
      sampleFormat: 'f32',
      async process(sample) {
        let cursor = 0;
        while (cursor < sample.numberOfFrames) {
          const size = Math.min(sample.numberOfFrames - cursor, buffer.length - length);
          sample.copyTo(buffer.subarray(length), { planeIndex: 0, frameOffset: cursor, frameCount: size, format: 'f32' });
          cursor += size;
          length += size;
          if (length === buffer.length) await flush(quietBoundary(buffer));
        }
        return sample;
      },
    },
  });
  await conversion.execute();
  if (length) await flush(length);
  input.dispose();
}

// Cut near a pause rather than splitting a word at a fixed 28-second boundary.
function quietBoundary(buffer: Float32Array) {
  const span = rate / 5;
  let score = Infinity;
  let split = buffer.length;
  for (let end = buffer.length; end > 22 * rate; end -= span) {
    let energy = 0;
    for (let i = end - span; i < end; ++i) energy += buffer[i] ** 2;
    if (energy < score) {
      score = energy;
      split = end - span / 2;
    }
  }
  return split;
}

async function loadWhisper() {
  send({ message: '正在加载本机识别模型…' });
  const { env, pipeline } = await import('@huggingface/transformers');
  env.allowRemoteModels = false;
  env.allowLocalModels = true;
  if (env.backends.onnx.wasm) {
    env.backends.onnx.wasm.wasmPaths = new URL('/models/', self.location.origin).href;
    env.backends.onnx.wasm.numThreads = 1;
  }
  return pipeline('automatic-speech-recognition', 'whisper-base', { device: 'wasm', dtype: 'q8' });
}

// Transformers.js 3 defaults to English if language is omitted. Whisper's
// first prediction from the start token gives the language probabilities.
async function detectLanguage(asr: AutomaticSpeechRecognitionPipeline, audio: Float32Array) {
  const { Tensor } = await import('@huggingface/transformers');
  const config = asr.model.generation_config as typeof asr.model.generation_config & {
    lang_to_id: Record<string, number>;
  };
  const features = await asr.processor(audio);
  const prediction = await asr.model.forward({
    input_features: features.input_features,
    decoder_input_ids: new Tensor('int64', [BigInt(config.decoder_start_token_id)], [1, 1]),
  });
  const scores: Float32Array = prediction.logits.data;
  const best = Object.entries(config.lang_to_id).reduce((a, b) => scores[a[1]] > scores[b[1]] ? a : b);
  return best[0].slice(2, -2);
}
