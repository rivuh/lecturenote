// Whisper speech recognition, run in the background so the page stays responsive.
// The libraries are bundled in vendor/ (nothing is loaded from a code CDN); the Whisper model itself
// downloads once from Hugging Face and is then kept in the browser's cache.
import { pipeline, env } from './vendor/transformers-4.3.2/transformers.min.js';
env.allowLocalModels = false;
env.useWasmCache = false; // load the engine straight from vendor/ (no copy into a blob: URL)
env.backends.onnx.wasm.wasmPaths = {
  mjs: new URL('./vendor/onnxruntime-web-1.31.0-dev.20260914/ort-wasm-simd-threaded.asyncify.mjs', import.meta.url).href,
  wasm: new URL('./vendor/onnxruntime-web-1.31.0-dev.20260914/ort-wasm-simd-threaded.asyncify.wasm', import.meta.url).href,
};
let asr = null, key = '', dev = '';
async function load(model, device) {
  if (asr && key === model) return dev;
  if (asr) { try { await asr.dispose(); } catch {} asr = null; }
  const make = d => pipeline('automatic-speech-recognition', 'onnx-community/' + model, {
    device: d,
    dtype: d === 'webgpu' ? { encoder_model: 'fp32', decoder_model_merged: 'q4' } : 'q8',
    progress_callback: p => postMessage({ type: 'progress', p }),
  });
  try { asr = await make(device); dev = device; }
  catch (e) { if (device !== 'webgpu') throw e; asr = await make('wasm'); dev = 'wasm'; } // graphics card didn't work: use the processor
  key = model;
  return dev;
}
async function handle(data) {
  try {
    if (data.type === 'load') postMessage({ type: 'done', id: data.id, device: await load(data.model, data.device) });
    else if (data.type === 'transcribe') {
      if (!asr) throw new Error('Whisper is not loaded yet.');
      const out = await asr(data.audio, { language: data.language, task: 'transcribe', return_timestamps: true, chunk_length_s: 30, stride_length_s: 5 });
      postMessage({ type: 'done', id: data.id, text: out.text || '', chunks: out.chunks || [] });
    }
  } catch (e) { postMessage({ type: 'error', id: data.id, message: String((e && e.message) || e) }); }
}
// One message at a time, so a model is never swapped out while it is still transcribing
let queue = Promise.resolve();
self.onmessage = ({ data }) => { queue = queue.then(() => handle(data)); };
