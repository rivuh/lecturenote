// Whisper: private speech recognition on this computer, in the current app's background worker.
// The model downloads once from Hugging Face; the engine is bundled in vendor/.
import { createStore } from './store.js';
import { settings } from './settings.js';

export const RATE = 16000;
/** What Whisper is busy with ("Downloading the Whisper model…"), or ''. */
export const whisperStatus = createStore('');

const calls = new Map();
let worker = null;
let lastId = 0;
let ready = '';
let loading = null; // { model, promise }
let files = {};
let queue = Promise.resolve();

// The app's own files sit one folder above this interface
const appFile = (name) => new URL(`../${name}`, document.baseURI).href;
export const tapWorklet = appFile('tap-worklet.js');

function getWorker() {
  if (worker) return worker;
  worker = new Worker(appFile('whisper-worker.js'), { type: 'module' });
  worker.onmessage = ({ data }) => {
    if (data.type === 'progress') { showProgress(data.p); return; }
    const call = calls.get(data.id);
    if (!call) return;
    calls.delete(data.id);
    if (data.type === 'error') call.reject(new Error(data.message)); else call.resolve(data);
  };
  worker.onerror = (e) => {
    e.preventDefault?.();
    reset(new Error(navigator.onLine ? 'Whisper couldn’t start in this browser.' : 'Whisper needs internet the first time, to download the model.'));
  };
  return worker;
}

/** Ends the worker and fails everything waiting on it. The next use starts a fresh one. */
function reset(err) {
  worker?.terminate();
  for (const call of calls.values()) call.reject(err);
  calls.clear();
  worker = null; ready = ''; loading = null;
  whisperStatus.set('');
}

function callWorker(message, transfer = []) {
  const id = ++lastId;
  return new Promise((resolve, reject) => {
    calls.set(id, { resolve, reject });
    getWorker().postMessage({ ...message, id }, transfer);
  });
}

function showProgress(p) {
  if (p?.file && (p.status === 'progress' || p.status === 'done')) {
    const f = (files[p.file] ||= { loaded: 0, total: 0 });
    if (p.total) f.total = p.total;
    f.loaded = p.status === 'done' ? f.total : p.loaded || 0;
  }
  const all = Object.values(files);
  const total = all.reduce((sum, f) => sum + f.total, 0);
  const got = all.reduce((sum, f) => sum + f.loaded, 0);
  whisperStatus.set(total > 5e6 && got < total
    ? `Downloading the Whisper model (one time only): ${Math.floor((got / total) * 100)}% of ${Math.round(total / 1e6)} MB…`
    : 'Getting Whisper ready…');
}

async function device() {
  try { return (await navigator.gpu?.requestAdapter()) ? 'webgpu' : 'wasm'; } catch { return 'wasm'; }
}

export async function ensureWhisper() {
  const model = settings().whisperModel;
  // A different model still loading (the setting changed meanwhile): only one loads at a time
  while (loading && loading.model !== model) await loading.promise.catch(() => {});
  if (ready === model) return undefined;
  if (loading) return loading.promise;
  files = {};
  whisperStatus.set('Getting Whisper ready…');
  const mine = { model };
  mine.promise = (async () => {
    try {
      await callWorker({ type: 'load', model, device: await device() });
      ready = model;
    } finally { if (loading === mine) { loading = null; whisperStatus.set(''); } }
  })();
  loading = mine;
  return mine.promise;
}

// One piece at a time: the model can only work on one thing at once
function transcribe(audio) {
  const run = queue.then(async () => {
    await ensureWhisper();
    const language = (settings().lang || 'en').split(/[-_]/)[0].toLowerCase();
    const r = await callWorker({ type: 'transcribe', audio, language }, [audio.buffer]);
    return r.chunks.length ? r.chunks : [{ text: r.text, timestamp: [0, null] }];
  });
  queue = run.catch(() => {});
  return run;
}

/** Whisper sometimes "hears" sound labels or nothing at all in quiet moments. */
function clean(text) {
  const t = String(text || '')
    .replace(/\[[^\]]*\]|♪+|\((?:[^)]*\b(?:music|applause|laugh\w*|silence|inaudible|blank|noise)\b[^)]*)\)/gi, ' ')
    .replace(/\s+/g, ' ').trim();
  return /^[\s.,!?…-]*$/.test(t) ? '' : t;
}

export function loudness(a, from = 0, to = a.length) {
  const s = Math.max(0, Math.floor(from));
  const e = Math.min(a.length, Math.floor(to));
  let sum = 0;
  for (let i = s; i < e; i++) sum += a[i] * a[i];
  return Math.sqrt(sum / Math.max(1, e - s));
}

/** Where to cut so words aren't split: the quietest quarter-second between two times, in seconds. */
export function quietCut(a, minS, maxS) {
  const win = RATE / 4;
  const to = Math.min(a.length, Math.floor(maxS * RATE));
  let best = to;
  let bestLevel = Infinity;
  for (let i = Math.floor(minS * RATE); i + win <= to; i += win / 2) {
    const level = loudness(a, i, i + win);
    if (level < bestLevel) { bestLevel = level; best = i + win / 2; }
  }
  return Math.floor(best);
}

/**
 * Transcribes one piece of audio starting at t0 (ms) and hands each line to emit(t, text).
 * Whisper sometimes stops early after a pause; clear speech after its last line is transcribed too.
 */
export async function transcribePiece(piece, t0, emit, depth = 0) {
  if (loudness(piece) < 0.003) return; // silence
  const chunks = await transcribe(piece.slice()); // a copy goes to the worker, so the leftover can be checked here
  let lastEnd = 0;
  for (const c of chunks) {
    const [start, end] = c.timestamp || [];
    // A line with no end time runs to the end of the piece, so nothing is left over to run again
    lastEnd = end == null ? piece.length / RATE : Math.max(lastEnd, end);
    const text = clean(c.text);
    if (text) emit(Math.round(t0 + (start || 0) * 1000), text);
  }
  const from = Math.floor(lastEnd * RATE);
  if (depth < 3 && lastEnd > 0 && piece.length - from > 2.5 * RATE && loudness(piece, from) > 0.015) {
    await transcribePiece(piece.slice(from), t0 + lastEnd * 1000, emit, depth + 1);
  }
}
