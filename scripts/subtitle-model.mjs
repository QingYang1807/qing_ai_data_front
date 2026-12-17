// Pin the multilingual ONNX artifacts. A browser only requests them when recognition starts.
import { createHash } from 'node:crypto';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';

const revision = '64da57285918e20ea79ea5c88eed7197933abaa8';
const files = {
  'config.json': 'd1d347fdb422e6347c2f843a90d375aa67ea3f4b3e20d2c3075f9a9f6243685b',
  'preprocessor_config.json': 'a6a76d28c93edb273669eb9e0b0636a2bddbb1272c3261e47b7ca6dfdbac1b8d',
  'generation_config.json': '3bba359e33fdd6dc1c10f71846a477d339b0242f462f70ea1dd73274caa38d05',
  'tokenizer_config.json': '2a4c4281cf9f51ac6ccc406fdc711a087afe6530f671fa7b80953edc498275ce',
  'tokenizer.json': '27fc476bfe7f17299480be2273fc0608e4d5a99aba2ab5dec5374b4482d1a566',
  'onnx/encoder_model_quantized.onnx': '3e345e977b55620a37c0c2b2af0644e019afdfad562dcf71eb929bb7274285f9',
  'onnx/decoder_model_merged_quantized.onnx': 'a6beb6baabb66f00b6a686d828c95ffca6146d51900cbad0266cad38f64cf861',
};
const root = 'public/models/whisper-base';
await mkdir(root + '/onnx', { recursive: true });
for (const suffix of ['mjs', 'wasm']) {
  const name = 'ort-wasm-simd-threaded.jsep.' + suffix;
  await copyFile('node_modules/@huggingface/transformers/dist/' + name, 'public/models/' + name);
}
const digest = data => createHash('sha256').update(data).digest('hex');
await Promise.all(Object.entries(files).map(async ([name, hash]) => {
  const dest = root + '/' + name;
  const current = await readFile(dest).catch(() => null);
  if (current && digest(current) === hash) return;
  for (const host of ['huggingface.co', 'hf-mirror.com']) {
    const url = 'https://' + host + '/Xenova/whisper-base/resolve/' + revision + '/' + name;
    const data = await fetch(url, { signal: AbortSignal.timeout(90000) })
      .then(response => response.ok ? response.arrayBuffer() : null)
      .catch(() => null);
    if (!data || digest(new Uint8Array(data)) !== hash) continue;
    await writeFile(dest, new Uint8Array(data));
    return;
  }
  throw new Error('Whisper download or SHA-256 check failed for ' + name);
}));
console.log('Verified Whisper base (' + revision + ')');
