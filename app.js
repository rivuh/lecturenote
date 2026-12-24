'use strict';
const APP_VERSION = '0.9.0-beta.1'; // shown in Settings and saved in backups; bump it with each release
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const today = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); };
function fmt(ms) {
  const s = Math.max(0, Math.floor((+ms || 0) / 1000)), h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60;
  return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(x).padStart(2, '0');
}
function prettyDate(iso) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso || '')) return '';
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
}
let toastTimer;
function toast(msg, ms = 3500) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), ms);
}

/* ---------- Only one tab at a time ----------
   Two tabs would each hold their own copy of your lectures and could save over each other.
   The active tab holds a lock; any other tab shows a notice instead of the app. */
const LOCK = 'lecture-notes-active-tab', TAKEOVER_KEY = 'lecture-notes-takeover';
const instance = { active: false };
const bc = 'BroadcastChannel' in window ? new BroadcastChannel('lecture-notes') : null;
function holdLock(options, onGranted) {
  return navigator.locks.request(LOCK, options, lock => {
    if (!lock) return false;
    instance.active = true; onGranted?.();
    return new Promise(() => {}); // keep it until this tab closes or another tab takes over
  }).catch(err => { if (err?.name === 'AbortError' && instance.active) onTakenOver(); return false; });
}
function claimInstance(steal) {
  if (!navigator.locks) { instance.active = true; return Promise.resolve(true); }
  return new Promise(resolve => {
    holdLock(steal ? { steal: true } : { ifAvailable: true }, () => resolve(true)).then(r => { if (r === false) resolve(false); });
  });
}
function waitForRelease(ms) {
  return new Promise(res => {
    if (!bc) return setTimeout(res, 300);
    const done = () => { bc.removeEventListener('message', onMsg); res(); };
    const onMsg = e => { if (e.data === 'released') done(); };
    bc.addEventListener('message', onMsg); setTimeout(done, ms);
  });
}
async function onTakenOver() {
  if (!instance.active) return;
  gen?.controller.abort(); tjob?.controller.abort();
  rec.sr?.flush?.();               // keep the half-heard sentence
  if (rec.active) stopRecording(); // while still active, so its final save is queued
  // Live Whisper may still be on the last few seconds: give it a moment (the other tab waits up to 2 s)
  for (const t0 = Date.now(); (live.flushing || live.pending.length) && Date.now() - t0 < 1500;) await new Promise(r => setTimeout(r, 100));
  const missed = live.flushing || live.pending.length > 0;
  instance.active = false;
  await flushAllSaves(true);       // last save from this tab, before the other tab loads
  bc?.postMessage('released');
  showInactive('You opened Lecture Notes in another tab, so this one has stopped. ' + (missed
    ? 'Everything was saved except the last few seconds Whisper was still transcribing. To fill them in, choose ⋯ → "Transcribe again from the audio" in the other tab.'
    : 'Everything from this tab was saved.'));
}
function showInactive(msg) { $('#inactiveMsg').textContent = msg; $('#inactive').hidden = false; if ($('#settings').open) $('#settings').close(); }
function hideInactive() { $('#inactive').hidden = true; }
$('#takeOver').onclick = () => { try { sessionStorage.setItem(TAKEOVER_KEY, '1'); } catch {} location.reload(); };

/* ---------- Storage ---------- */
const DB = (() => {
  let dbp;
  // v2 adds "audio": recorded sound, stored in small pieces keyed "lectureId|segmentId|00001"
  const open = () => dbp ??= new Promise((res, rej) => {
    const r = indexedDB.open('lecture-notes', 2);
    r.onupgradeneeded = () => {
      const db = r.result;
      if (!db.objectStoreNames.contains('lectures')) db.createObjectStore('lectures', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('audio')) db.createObjectStore('audio');
    };
    r.onsuccess = () => { r.result.onversionchange = () => r.result.close(); res(r.result); };
    r.onerror = () => rej(r.error);
    r.onblocked = () => toast('Close other Lecture Notes tabs so the app can update its storage.', 8000);
  });
  async function run(store, mode, fn) {
    const db = await open();
    return new Promise((res, rej) => {
      const tx = db.transaction(store, mode), req = fn(tx.objectStore(store));
      if (mode === 'readwrite') tx.commit?.(); // otherwise a save made as the page closes is dropped
      tx.oncomplete = () => res(req?.result);
      tx.onerror = () => rej(tx.error);
      tx.onabort = () => rej(tx.error || new Error('save was interrupted'));
    });
  }
  const range = prefix => IDBKeyRange.bound(prefix, prefix + '\uffff');
  return {
    all: () => run('lectures', 'readonly', s => s.getAll()),
    put: v => run('lectures', 'readwrite', s => s.put(v)),
    del: id => run('lectures', 'readwrite', s => s.delete(id)),
    audioPut: (key, blob) => run('audio', 'readwrite', s => s.put(blob, key)),
    audioGet: prefix => run('audio', 'readonly', s => s.getAll(range(prefix))),       // pieces in key order
    audioDel: prefix => run('audio', 'readwrite', s => s.delete(range(prefix))),
  };
})();

// Turns anything (an old record, a backup file) into a well-formed lecture
const KINDS = ['note', 'important', 'confused'];
function cleanLecture(l) {
  const num = v => (Number.isFinite(+v) && +v >= 0 ? +v : 0);
  const str = v => (typeof v === 'string' ? v : '');
  const id = str(l?.id).replace(/[^\w-]/g, '').slice(0, 64);
  return {
    id: id || uid(),
    createdAt: Math.min(num(l.createdAt), Date.now()) || Date.now(), updatedAt: Math.min(num(l.updatedAt), Date.now()),
    date: /^\d{4}-\d{2}-\d{2}$/.test(str(l.date)) ? l.date : '',
    course: str(l.course).slice(0, 200), title: str(l.title).slice(0, 300) || 'Untitled',
    durationMs: num(l.durationMs),
    segments: (Array.isArray(l.segments) ? l.segments : []).filter(s => s && typeof s.text === 'string' && s.text.trim())
      .map(s => ({ t: num(s.t), text: s.text })),
    notes: (Array.isArray(l.notes) ? l.notes : []).filter(n => n && typeof n === 'object')
      .map(n => ({ id: str(n.id).replace(/[^\w-]/g, '').slice(0, 64) || uid(), t: num(n.t), text: str(n.text), kind: KINDS.includes(n.kind) ? n.kind : 'note' })),
    studyNotes: str(l.studyNotes), studyModel: str(l.studyModel), studyAt: num(l.studyAt),
    audio: (Array.isArray(l.audio) ? l.audio : []).filter(a => a && typeof a === 'object')
      .map(a => ({ id: str(a.id).replace(/[^\w-]/g, '').slice(0, 64), t: num(a.t), dur: num(a.dur), mime: str(a.mime).replace(/[^\w\/;=,.+ -]/g, '').slice(0, 80) }))
      .filter(a => a.id),
    extras: Object.fromEntries(['cheatsheet', 'flashcards', 'exam'].filter(k => typeof l.extras?.[k]?.text === 'string' && l.extras[k].text)
      .map(k => [k, { text: l.extras[k].text, model: str(l.extras[k].model), at: num(l.extras[k].at) }])),
    slides: Array.isArray(l.slides?.pages) ? { name: str(l.slides.name).slice(0, 200) || 'slides.pdf', pages: l.slides.pages.slice(0, 500).map(x => str(x).slice(0, 20000)) } : null,
    chat: (Array.isArray(l.chat) ? l.chat : []).filter(m => m && (m.role === 'user' || m.role === 'assistant') && typeof m.text === 'string')
      .slice(-5000).map(m => ({ role: m.role, text: m.text, at: num(m.at) })),
    // Used by the new interface (frontend/). Kept here so opening a lecture in this one doesn't lose them.
    highlights: (Array.isArray(l.highlights) ? l.highlights : []).filter(h => h && typeof h.text === 'string' && h.text)
      .slice(0, 5000).map(h => ({ t: num(h.t), from: num(h.from), to: num(h.to), text: h.text })),
    levels: str(l.levels).replace(/[^0-9]/g, '').slice(0, 100000), // how loud each second was, 0-9
    done: (Array.isArray(l.done) ? l.done : []).filter(x => typeof x === 'string').slice(0, 500).map(x => x.slice(0, 500)),
  };
}

const SETTINGS_KEY = 'lecture-notes-settings';
// Where study notes can be made. "api" picks how we talk to it.
const KEY_NOTE = 'Your key is saved only in this browser and is sent only to';
const PROVIDERS = {
  ollama: { name: 'Ollama', local: true, api: 'ollama', base: 'http://127.0.0.1:11434', model: '', chunk: 8000,
    help: 'Free and private: the model runs on this computer. Install Ollama from <a href="https://ollama.com" target="_blank" rel="noopener">ollama.com</a>, then download a model, for example <code>ollama pull qwen3:8b</code>.' },
  lmstudio: { name: 'LM Studio', local: true, api: 'openai', base: 'http://127.0.0.1:1234/v1', model: '', chunk: 8000,
    help: 'Free and private. In <a href="https://lmstudio.ai" target="_blank" rel="noopener">LM Studio</a>, download a model, open the Developer tab, start the server and turn on <strong>Enable CORS</strong>.' },
  custom: { name: 'your server', local: true, api: 'openai', base: 'http://127.0.0.1:8080/v1', model: '', chunk: 8000,
    help: 'Any server that speaks the OpenAI chat API (llama.cpp, vLLM, LocalAI, Jan…), on this computer or one you trust. Enter its address, usually ending in <code>/v1</code>.' },
  anthropic: { name: 'Claude', api: 'anthropic', base: 'https://api.anthropic.com/v1', model: 'claude-opus-5-5', chunk: 60000, keyUrl: 'https://console.anthropic.com/settings/keys',
    help: 'Anthropic\'s Claude models. You pay Anthropic for what you use.' },
  openai: { name: 'OpenAI', api: 'openai', base: 'https://api.openai.com/v1', model: 'gpt-5-mini', chunk: 60000, keyUrl: 'https://platform.openai.com/api-keys',
    help: 'OpenAI\'s GPT models. You pay OpenAI for what you use.' },
  gemini: { name: 'Google Gemini', api: 'openai', base: 'https://generativelanguage.googleapis.com/v1beta/openai', model: 'gemini-flash-latest', chunk: 60000, keyUrl: 'https://aistudio.google.com/apikey',
    help: 'Google\'s Gemini models. Google AI Studio has a free tier (Google may use free-tier data to improve its products).' },
  openrouter: { name: 'OpenRouter', api: 'openai', base: 'https://openrouter.ai/api/v1', model: 'openrouter/auto', chunk: 60000, keyUrl: 'https://openrouter.ai/keys',
    help: 'One key for hundreds of models from many companies, including some free ones.' },
  groq: { name: 'Groq', api: 'openai', base: 'https://api.groq.com/openai/v1', model: 'openai/gpt-oss-120b', chunk: 20000, keyUrl: 'https://console.groq.com/keys',
    help: 'Very fast open models, with a free tier. Its free tier has low per-minute limits, so long lectures may pause between parts.' },
};
const DEFAULTS = { provider: 'ollama', profiles: {}, lang: 'en-US', lastCourse: '', engine: 'browser', whisperModel: 'whisper-base', saveAudio: true, theme: 'system', lastBackupAt: 0, backupNagAfter: 0 };
// Cleans up a typed server address: adds http://, and for OpenAI-style servers adds /v1 when only host:port was given.
function normalizeBase(u, provider) {
  const P = PROVIDERS[provider];
  if (!P.local) return P.base; // cloud addresses are fixed
  u = String(u || '').trim();
  if (!u) return P.base;
  if (!/^https?:\/\//i.test(u)) u = 'http://' + u;
  u = u.replace(/\/+$/, '');
  if (P.api === 'ollama') return u.replace(/\/(v1|api)$/, '');
  try { const p = new URL(u); if (p.pathname === '/' || p.pathname === '') u = p.origin + '/v1'; } catch {}
  return u;
}
const settings = { ...DEFAULTS };
let firstRun = false; // nothing saved yet: show the two setup questions
const isProvider = k => typeof k === 'string' && Object.hasOwn(PROVIDERS, k); // not "toString" or "__proto__"
// Reads the saved settings (again, when a waiting tab takes over: the other tab may have changed them)
function loadSettings() {
  for (const k of Object.keys(settings)) delete settings[k];
  Object.assign(settings, DEFAULTS, { profiles: {} });
  try { firstRun = !localStorage.getItem(SETTINGS_KEY); } catch {}
  try {
    const stored = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}');
    if (stored.baseUrl !== undefined && !stored.profiles) { // settings saved by an older version: one server, no provider
      const kind = /:1143[45]\b/.test(stored.baseUrl) ? 'ollama' : 'custom';
      stored.provider = kind;
      stored.profiles = { [kind]: { baseUrl: stored.baseUrl, model: stored.model || '', apiKey: stored.apiKey || '', chunkChars: stored.chunkChars || 8000 } };
      for (const k of ['baseUrl', 'model', 'apiKey', 'chunkChars']) delete stored[k];
    }
    Object.assign(settings, stored);
  } catch {}
  if (!isProvider(settings.provider)) settings.provider = 'ollama';
  if (!['browser', 'whisper'].includes(settings.engine)) settings.engine = 'browser';
  if (!['system', 'light', 'dark'].includes(settings.theme)) settings.theme = 'system';
  if (!['whisper-tiny', 'whisper-base', 'whisper-small'].includes(settings.whisperModel)) settings.whisperModel = 'whisper-base';
  if (!settings.profiles || typeof settings.profiles !== 'object') settings.profiles = {};
  for (const k of ['lastBackupAt', 'backupNagAfter']) settings[k] = Math.min(Math.max(0, +settings[k] || 0), k === 'lastBackupAt' ? Date.now() : Infinity);
}
loadSettings();
// The settings for one provider, with its defaults filled in
function profileOf(provider, profiles = settings.profiles) {
  const P = PROVIDERS[provider], s = profiles[provider] || {};
  return {
    baseUrl: normalizeBase(s.baseUrl, provider),
    model: String(s.model ?? P.model).trim(),
    apiKey: String(s.apiKey || '').trim(),
    chunkChars: Math.max(2000, Math.round(+s.chunkChars) || P.chunk),
  };
}
const profile = () => profileOf(settings.provider);
function saveSettings() { try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch {} }
// Setup links: ?provider=ollama&server=127.0.0.1:11434&model=qwen3:8b fills in Settings (handy for sharing a setup).
// "model" only applies if no model was picked yet. API keys are never accepted from a link.
(function applySetupLink() {
  let q; try { q = new URLSearchParams(location.search); } catch { return; }
  if (!['provider', 'server', 'model'].some(k => q.has(k))) return;
  try { history.replaceState(null, '', location.pathname + location.hash); } catch {}
  const p = isProvider(q.get('provider')) ? q.get('provider') : settings.provider, P = PROVIDERS[p];
  const cur = settings.profiles[p] || {};
  let server = q.get('server') && P.local ? normalizeBase(q.get('server'), p) : '';
  if (server === profileOf(p).baseUrl) server = '';
  const model = q.get('model') && !cur.model ? q.get('model').trim().slice(0, 200) : '';
  const dropKey = !!(server && profileOf(p).apiKey); // a saved key belongs to the old server: never hand it to a new one
  const changes = [];
  if (p !== settings.provider) changes.push(`Make study notes with ${P.name}`);
  if (server) changes.push(`Send lectures to the server at ${server}`);
  if (dropKey) changes.push('Remove the key saved for the current server');
  if (model) changes.push(`Use the model ${model}`);
  if (!changes.length) return;
  // A link can't be trusted to pick the server: whoever runs it would receive your transcripts
  if (!confirm(`This link wants to change your study-notes settings:\n\n- ${changes.join('\n- ')}\n\nOnly accept setup links from people you trust. Your transcripts, notes and slide text are sent to whichever server is set here.`)) return;
  settings.provider = p;
  const prof = settings.profiles[p] ||= {};
  if (server) { prof.baseUrl = server; prof.apiKey = ''; }
  if (model) prof.model = model;
  saveSettings();
})();

const state = { lectures: [], currentId: null, query: '' };
const byId = id => state.lectures.find(l => l.id === id);
const current = () => byId(state.currentId);
try { state.currentId = localStorage.getItem('lecture-notes-current'); } catch {}

// Saving: changes are batched briefly, then written. Deleted lectures are never written again.
const saveTimers = new Map(); // id -> { L, timer }
const deleted = new Set();
function scheduleSave(L, delay = 700) {
  if (!instance.active || deleted.has(L.id)) return;
  L.updatedAt = Date.now();
  const p = saveTimers.get(L.id); if (p) clearTimeout(p.timer);
  saveTimers.set(L.id, { L, timer: setTimeout(() => saveNow(L), delay) });
}
async function saveNow(L, force = false) {
  const p = saveTimers.get(L.id); if (p) { clearTimeout(p.timer); saveTimers.delete(L.id); }
  if ((!instance.active && !force) || deleted.has(L.id)) return;
  try { await DB.put(L); } catch (e) { toast('Could not save: ' + e.message, 6000); }
}
const flushAllSaves = (force = false) => Promise.all([...saveTimers.values()].map(p => saveNow(p.L, force)));

/* ---------- Recorder ---------- */
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
const rec = { active: false, paused: false, lectureId: null, base: 0, resumedAt: 0, sr: null, interim: '', interimStart: null,
  restartTimer: null, tick: null, wakeLock: null, lastSave: 0, failures: 0, heardAny: false, engine: 'browser', starting: false };
const elapsed = () => rec.base + (rec.active && !rec.paused ? Date.now() - rec.resumedAt : 0);
const recHere = L => rec.active && L && rec.lectureId === L.id;
const nowIn = L => recHere(L) ? elapsed() : (L.durationMs || 0);
const backoff = () => Math.min(30000, 1000 * 2 ** Math.max(0, rec.failures - 1)); // 1s, 2s, 4s … up to 30s

async function startRecording() {
  const L = current(); if (!L || !instance.active || rec.active || rec.starting) return;
  if (tjob) { toast('Wait for the transcription to finish (or stop it) before recording.'); return; }
  const engine = settings.engine === 'whisper' ? 'whisper' : 'browser';
  if (engine === 'browser' && !SR) { toast('This browser has no built-in speech service. Use Chrome or Edge, or switch Settings → Transcription to Whisper.', 8000); return; }
  stopPlayer();
  // The mic itself is needed to save audio, and for Whisper (the browser's speech service opens its own)
  if (engine === 'whisper' || settings.saveAudio !== false) {
    rec.starting = true;
    try { cap.stream = await getMic(); }
    catch (e) {
      if (engine === 'whisper') { rec.starting = false; toast(micErrorText(e), 9000); return; }
      toast('Recording without saving audio. ' + micErrorText(e), 8000);
    } finally { rec.starting = false; }
    if (!instance.active || rec.active || !byId(L.id)) { cap.stream?.getTracks().forEach(t => t.stop()); cap.stream = null; return; }
  }
  stopPlayer(); // again: something may have been played while the browser asked about the microphone
  // After a crash, the saved length can be a few seconds behind the last line. New lines must come after it.
  const base = L.segments.reduce((most, s) => Math.max(most, s.t), Math.max(L.durationMs || 0, audioLength(L)));
  Object.assign(rec, { active: true, paused: false, lectureId: L.id, base, resumedAt: Date.now(), engine,
    interim: '', interimStart: null, failures: 0, heardAny: false, lastSave: Date.now(), lastTick: Date.now(), status: '', statusWarn: false });
  if (cap.stream) { cap.lectureId = L.id; watchMic(cap.stream, L.id); if (settings.saveAudio !== false) startAudioSegment(L); }
  if (engine === 'browser') startSR();
  else {
    setMicStatus(whisper.status || liveStatusText());
    startLive(L).catch(e => setMicStatus('Live Whisper could not start (' + e.message + '). Audio is still being saved: after class, choose ⋯ → "Transcribe again from the audio".', true));
  }
  rec.tick = setInterval(onTick, 500);
  wakeLock(true);
  renderRecbar(); renderSidebar(); renderTimeline();
}
function pauseRecording() {
  if (!rec.active || rec.paused) return;
  rec.base = elapsed(); rec.paused = true;
  pauseAudio(); if (rec.engine === 'whisper') pauseLive();
  stopSR(); liveInterim(); renderRecbar();
  const L = byId(rec.lectureId); if (L) { L.durationMs = rec.base; scheduleSave(L, 0); }
}
function resumeRecording() {
  if (!rec.active || !rec.paused) return;
  rec.paused = false; rec.resumedAt = rec.lastTick = Date.now(); rec.failures = 0;
  resumeAudio();
  if (rec.engine === 'browser') startSR(); else setMicStatus(whisper.status || liveStatusText());
  renderRecbar();
}
function stopRecording() {
  if (!rec.active) return;
  if (!rec.paused) rec.base = elapsed();
  const L = byId(rec.lectureId);
  updateAudioDur();
  if (rec.engine === 'whisper') stopLive();
  rec.active = false; rec.paused = false;
  stopSR(); stopAudio(); clearInterval(rec.tick); wakeLock(false);
  if (L) { L.durationMs = rec.base; scheduleSave(L, 0); }
  renderRecbar(); renderSidebar(); renderTimeline();
}
function onTick() {
  const L = byId(rec.lectureId); if (!L) return;
  L.durationMs = elapsed();
  // After the computer slept, the sound in this piece no longer matches the clock, so start a new one
  const slept = Date.now() - rec.lastTick > 10000; rec.lastTick = Date.now();
  updateAudioDur(); rotateAudioIfDue(slept);
  if (rec.engine === 'whisper' && !rec.paused) liveCheck();
  if (L.id === state.currentId) { const t = $('#timer'); if (t) t.textContent = fmt(L.durationMs); }
  if (Date.now() - rec.lastSave > 5000) { rec.lastSave = Date.now(); scheduleSave(L, 0); updateSidebarItem(L); }
}
function scheduleRestart(delay) {
  clearTimeout(rec.restartTimer);
  rec.restartTimer = setTimeout(() => { rec.restartTimer = null; if (rec.active && !rec.paused && !rec.sr) startSR(); }, delay);
}
async function micDenied() {
  try { return (await navigator.permissions.query({ name: 'microphone' })).state === 'denied'; } catch { return false; }
}
// Each speech session keeps track of its own half-heard words, so a session that is ending
// can never save or wipe the words of the session that replaced it.
function startSR() {
  const sr = new SR(), lectureId = rec.lectureId;
  let iStart = null, iText = '';
  const flush = () => {
    if (!iText) return;
    addSegment(lectureId, iStart ?? elapsed(), iText);
    iText = ''; iStart = null;
    if (rec.sr === sr) { rec.interim = ''; rec.interimStart = null; renderInterim(); }
  };
  sr.flush = flush;
  sr.continuous = true; sr.interimResults = true; sr.lang = settings.lang || 'en-US';
  sr.onstart = () => { if (rec.sr === sr && !rec.failures) setMicStatus('Listening…'); }; // after a problem, wait for real results
  sr.onaudiostart = () => { if (rec.sr === sr) rec.heardAny = true; };
  sr.onresult = e => {
    if (sr.closed) return; // the safety net already saved this session's last words
    let interim = '';
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const r = e.results[i], txt = r[0].transcript.trim();
      if (r.isFinal) { if (txt) addSegment(lectureId, iStart ?? elapsed(), txt); iStart = null; }
      else interim += r[0].transcript;
    }
    iText = interim.trim();
    if (iText && iStart == null) iStart = elapsed();
    if (rec.sr === sr) {
      rec.heardAny = true; rec.failures = 0;
      rec.interim = iText; rec.interimStart = iStart; renderInterim();
      setMicStatus('Listening…');
    }
  };
  sr.onerror = async e => {
    if (rec.sr !== sr || e.error === 'no-speech' || e.error === 'aborted') return;
    rec.failures++;
    if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
      // Never worked in this recording, or the mic is blocked: stop and say so.
      // Worked before (Chrome sometimes refuses while the tab is in the background): keep retrying.
      if (!rec.heardAny || await micDenied()) {
        toast('Microphone access is blocked. Allow the mic for this page (icon at the left of the address bar), then press record again.', 9000);
        if (rec.lectureId === lectureId) stopRecording();
        return;
      }
      setMicStatus(document.hidden ? 'The browser paused transcription while this tab is in the background. Retrying…' : 'The browser refused to restart transcription. Retrying…', true);
    } else if (e.error === 'audio-capture') {
      setMicStatus('No microphone found. Check that it is plugged in and not muted. Retrying…', true);
    } else if (e.error === 'network') {
      setMicStatus(navigator.onLine ? "Can't reach the speech service. Retrying…" : "You're offline, so transcription is paused. It picks up again when you're back online.", true);
    } else {
      setMicStatus(`Speech service problem (${e.error}). Retrying…`, true);
    }
  };
  sr.onend = () => {
    flush();                       // keep anything half-heard
    if (rec.sr !== sr) return;     // a session we ended on purpose
    rec.sr = null;
    if (rec.active && !rec.paused) scheduleRestart(rec.failures ? backoff() : 250);
  };
  rec.sr = sr; rec.interim = ''; rec.interimStart = null; renderInterim();
  try { sr.start(); }
  catch (err) {
    rec.sr = null; rec.failures++;
    setMicStatus(`Could not start transcription (${err.message}). Retrying…`, true);
    scheduleRestart(backoff());
  }
}
function stopSR() {
  const sr = rec.sr; rec.sr = null;
  clearTimeout(rec.restartTimer); rec.restartTimer = null;
  rec.interim = ''; rec.interimStart = null; renderInterim();
  if (sr) { try { sr.stop(); } catch {} setTimeout(() => { sr.flush(); sr.closed = true; }, 3000); } // safety net if the browser never says it ended
  setMicStatus(rec.paused ? 'Paused' : '');
}
function retryNow() { if (rec.active && !rec.paused && !rec.sr && rec.engine === 'browser') { clearTimeout(rec.restartTimer); startSR(); } }
window.addEventListener('online', retryNow);
function addSegment(lectureId, t, text) {
  const L = byId(lectureId); if (!L || deleted.has(lectureId)) return;
  L.segments.push({ t, text });
  scheduleSave(L);
  if (L.id === state.currentId) appendSegment(L, L.segments.length - 1);
}
function setMicStatus(msg, warn = false) {
  rec.status = msg; rec.statusWarn = warn;
  const el = $('#micStatus'); if (!el) return;
  if (!recHere(current())) { el.textContent = ''; return; }
  el.textContent = msg; el.classList.toggle('warn', warn);
}
async function wakeLock(on) {
  try {
    if (on && 'wakeLock' in navigator) { if (!rec.wakeLock || rec.wakeLock.released) rec.wakeLock = await navigator.wakeLock.request('screen'); }
    else if (!on && rec.wakeLock) { const w = rec.wakeLock; rec.wakeLock = null; await w.release(); }
  } catch {}
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') { if (rec.active) wakeLock(true); retryNow(); }
  else if (instance.active) flushAllSaves();
});
window.addEventListener('pagehide', () => { if (instance.active) flushAllSaves(); });
// Leaving now would lose a recording, a model answer, a transcription, or the lines live Whisper is still finishing
window.addEventListener('beforeunload', e => { if (instance.active && (rec.active || gen || tjob || live.flushing || live.pending.length)) { e.preventDefault(); e.returnValue = ''; } });

/* ---------- Audio: saving while recording ----------
   Audio is saved in self-contained 5-minute pieces, so long lectures can be played, seeked and
   transcribed piece by piece without ever loading a whole hour into memory. */
let AUDIO_SEG_MS = 5 * 60 * 1000; // (let, so tests can shorten it)
const pad = n => String(n).padStart(5, '0');
const audioMime = () => ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'].find(m => window.MediaRecorder?.isTypeSupported?.(m)) || '';
const cap = { stream: null, mr: null, seg: null, lectureId: null };
const audioLength = L => (L.audio || []).reduce((m, s) => Math.max(m, s.t + s.dur), 0);

function getMic() {
  return navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
}
// If the microphone goes away mid-lecture (earbuds disconnect, a USB mic is unplugged), switch to
// whatever microphone is available now, or say clearly that nothing is being captured.
function watchMic(stream, lectureId) {
  for (const t of stream.getAudioTracks()) t.onended = () => { if (cap.stream === stream) onMicEnded(lectureId); };
}
async function onMicEnded(lectureId) {
  if (!rec.active || rec.lectureId !== lectureId || cap.reconnecting) return;
  cap.reconnecting = true;
  updateAudioDur();
  const oldMr = cap.mr; cap.mr = null; cap.seg = null; cap.retryAt = 0;
  try { if (oldMr && oldMr.state !== 'inactive') oldMr.stop(); } catch {}
  cap.stream?.getTracks().forEach(t => t.stop()); cap.stream = null;
  if (rec.engine === 'whisper') stopLive(true);
  let stream = null;
  try { stream = await getMic(); } catch {}
  cap.reconnecting = false;
  if (!rec.active || rec.lectureId !== lectureId || !instance.active) { stream?.getTracks().forEach(t => t.stop()); return; }
  if (!stream) {
    const msg = `The microphone disconnected, so ${rec.engine === 'whisper' ? 'nothing is being transcribed or saved' : 'audio is no longer being saved'}. Plug it back in, then press Stop and record again.`;
    setMicStatus(msg, true); toast(msg, 10000);
    return;
  }
  cap.stream = stream; watchMic(stream, lectureId);
  const L = byId(lectureId);
  if (L && settings.saveAudio !== false) { startAudioSegment(L); if (rec.paused) pauseAudio(); }
  if (L && rec.engine === 'whisper') startLive(L).catch(e => setMicStatus('Live Whisper could not restart (' + e.message + ').', true));
  toast('The microphone disconnected. Recording continues with the microphone that is available now.', 8000);
}
function micErrorText(e) {
  if (e?.name === 'NotAllowedError' || e?.name === 'SecurityError') return 'Microphone access is blocked. Allow the mic for this page (icon at the left of the address bar), then press record again.';
  if (e?.name === 'NotFoundError' || e?.name === 'OverconstrainedError') return 'No microphone found. Check that it is plugged in and not muted.';
  if (e?.name === 'NotReadableError') return 'The microphone is busy or failed. Close other apps using it and try again.';
  return 'Could not use the microphone: ' + (e?.message || e);
}
function startAudioSegment(L) {
  if (!cap.stream || !window.MediaRecorder) return;
  const mime = audioMime(), lid = L.id;
  let mr;
  try { mr = new MediaRecorder(cap.stream, mime ? { mimeType: mime, audioBitsPerSecond: 32000 } : {}); }
  catch (e) { setMicStatus('Audio is not being saved: ' + e.message, true); return; }
  const seg = { id: uid(), t: elapsed(), dur: 0, mime: mr.mimeType || mime || 'audio/webm' };
  let n = 0;
  mr.ondataavailable = e => {
    if (!e.data?.size || deleted.has(lid)) return;
    DB.audioPut(`${lid}|${seg.id}|${pad(n++)}`, e.data).catch(err => toast('Could not save audio: ' + err.message, 6000));
  };
  mr.onerror = e => setMicStatus('Audio stopped saving: ' + (e.error?.message || 'unknown problem'), true);
  mr.onstop = () => { // a piece that never received any sound (recording stopped at once) is dropped
    if (n) return;
    const L2 = byId(lid); if (!L2) return;
    L2.audio = (L2.audio || []).filter(x => x !== seg); scheduleSave(L2);
    if (L2.id === state.currentId && !recHere(L2)) renderRecbar();
  };
  try { mr.start(5000); } // a piece every 5 s, so a crash loses at most a few seconds
  catch (e) { // e.g. the microphone has gone away
    setMicStatus('Audio is not being saved: ' + e.message, true);
    if (!cap.mr || cap.mr.state === 'inactive') { cap.mr = null; cap.seg = null; } else cap.retryAt = Date.now() + 30000;
    return;
  }
  (L.audio ||= []).push(seg);
  scheduleSave(L);
  const old = cap.mr;
  cap.mr = mr; cap.seg = seg;
  if (old && old.state !== 'inactive') old.stop(); // the old piece stops just after the new one starts, so nothing falls in between
}
function updateAudioDur() { if (cap.seg) cap.seg.dur = Math.max(0, elapsed() - cap.seg.t); }
function rotateAudioIfDue(slept) {
  if (!cap.mr || rec.paused || (!slept && elapsed() - cap.seg.t < AUDIO_SEG_MS) || Date.now() < (cap.retryAt || 0)) return;
  updateAudioDur();
  const L = byId(cap.lectureId); if (L) startAudioSegment(L);
}
function pauseAudio() { updateAudioDur(); if (cap.mr?.state === 'recording') cap.mr.pause(); }
function resumeAudio() { if (cap.mr?.state === 'paused') cap.mr.resume(); }
function stopAudio() {
  updateAudioDur();
  const mr = cap.mr, stream = cap.stream;
  Object.assign(cap, { mr: null, seg: null, stream: null, lectureId: null });
  let ended = false;
  const end = () => { if (!ended) { ended = true; stream?.getTracks().forEach(t => t.stop()); } };
  if (mr && mr.state !== 'inactive') { mr.addEventListener('stop', end, { once: true }); mr.stop(); setTimeout(end, 3000); } else end();
}

/* ---------- Audio: playback ---------- */
const player = { el: new Audio(), L: null, idx: -1, url: null, T: 0, speed: 1, lit: null };
player.el.preload = 'auto';
async function segBlob(L, seg) {
  const parts = await DB.audioGet(`${L.id}|${seg.id}|`);
  return parts.length ? new Blob(parts, { type: seg.mime }) : null;
}
// Recorded files don't store their length, so the browser can't jump around in them until it has looked at the end once
function fixDuration(el) {
  if (Number.isFinite(el.duration)) return Promise.resolve();
  return new Promise(res => {
    let done = false;
    const finish = () => { if (done) return; done = true; el.removeEventListener('durationchange', check); el.currentTime = 0; res(); };
    const check = () => { if (Number.isFinite(el.duration)) finish(); };
    el.addEventListener('durationchange', check);
    el.currentTime = 1e101;
    setTimeout(finish, 4000);
  });
}
async function loadSeg(L, idx) {
  if (player.L === L && player.idx === idx) return true;
  const blob = await segBlob(L, L.audio[idx]);
  if (!blob) return false;
  if (player.url) URL.revokeObjectURL(player.url);
  player.url = URL.createObjectURL(blob); player.L = L; player.idx = idx;
  const el = player.el;
  await new Promise((res, rej) => {
    el.onloadedmetadata = () => res();
    el.onerror = () => rej(new Error('this audio could not be played in this browser'));
    el.src = player.url;
  });
  el.onerror = null;
  await fixDuration(el);
  return true;
}
async function playAt(L, T, next = null) { // `next`: carrying on to that piece by itself
  const segs = L.audio || []; if (!segs.length) return;
  let idx = next ?? segs.findIndex(s => T < s.t + s.dur);
  if (next !== null) { /* carry on, however short the piece */ } else if (idx < 0 || T >= audioLength(L) - 500) { idx = 0; T = segs[0].t; } // at (or within half a second of) the end: start over
  T = Math.max(T, segs[idx].t);
  try {
    let short = false;
    for (; idx < segs.length; idx++) {
      T = Math.max(T, segs[idx].t);
      if (!(await loadSeg(L, idx))) continue; // skip a piece whose audio is missing
      // After the computer slept, a piece's sound can end before its stored length. Starting there would hang.
      const at = (T - segs[idx].t) / 1000, end = player.el.duration;
      if (at <= 0 || !Number.isFinite(end) || at < end - 0.2) break;
      short = true;
    }
    if (idx >= segs.length) { if (next === null) toast(short ? 'No audio was saved for this part of the lecture.' : 'The audio for this part is missing.'); renderRecbar(); return; }
    player.el.currentTime = Math.max(0, (T - segs[idx].t) / 1000);
    player.el.playbackRate = player.speed;
    player.T = T;
    await player.el.play();
  } catch (e) { if (e.name !== 'AbortError') toast('Could not play the audio: ' + e.message, 6000); }
}
player.el.ontimeupdate = () => {
  const L = player.L, s = L?.audio?.[player.idx]; if (!s) return;
  player.T = s.t + player.el.currentTime * 1000;
  paintPlayer();
};
player.el.onended = () => {
  const L = player.L, i = player.idx;
  if (L?.audio?.[i + 1]) playAt(L, Math.max(L.audio[i + 1].t, L.audio[i].t + L.audio[i].dur), i + 1);
  else renderRecbar();
};
player.el.onplay = player.el.onpause = () => { if (player.L === current()) renderRecbar(); };
function stopPlayer() { player.el.pause(); }
function paintPlayer() {
  const L = current(); if (!L || player.L !== L) return;
  const seek = $('#seek'), pt = $('#ptime');
  if (seek && !seek.matches(':active')) seek.value = player.T;
  if (pt) pt.textContent = `${fmt(player.T)} / ${fmt(audioLength(L))}`;
  const rows = player.rows ||= [...document.querySelectorAll('#timeline .seg[data-t]')];
  let lo = 0, hi = rows.length - 1, cur = null; // highlight the line being played
  while (lo <= hi) { const m = (lo + hi) >> 1; if (+rows[m].dataset.t <= player.T + 300) { cur = rows[m]; lo = m + 1; } else hi = m - 1; }
  if (cur !== player.lit) {
    player.lit?.classList.remove('now'); cur?.classList.add('now'); player.lit = cur;
    if (cur && !player.el.paused) cur.scrollIntoView({ block: 'nearest' });
  }
}

/* ---------- Whisper: private speech recognition in the browser ----------
   Runs OpenAI's open Whisper model on this computer (graphics card if available, otherwise the processor),
   in a background worker so the page stays responsive. The model downloads once from Hugging Face. */
// The Whisper worker lives in whisper-worker.js
const SR16 = 16000;
const whisper = { worker: null, ready: '', device: '', calls: new Map(), id: 0, chain: Promise.resolve(), status: '', files: {}, loading: null };
function whisperWorker() {
  if (whisper.worker) return whisper.worker;
  const w = new Worker('whisper-worker.js', { type: 'module' });
  w.onmessage = ({ data }) => {
    if (data.type === 'progress') return whisperProgress(data.p);
    const c = whisper.calls.get(data.id); if (!c) return;
    whisper.calls.delete(data.id);
    data.type === 'error' ? c.reject(new Error(data.message)) : c.resolve(data);
  };
  w.onerror = e => {
    e.preventDefault?.();
    resetWhisper(new Error(navigator.onLine ? "Whisper couldn't start in this browser." : 'Whisper needs internet the first time, to download the model.'));
  };
  return whisper.worker = w;
}
// Ends the worker and fails everything waiting on it; the next use starts a fresh one
function resetWhisper(err) {
  try { whisper.worker?.terminate(); } catch {}
  for (const c of whisper.calls.values()) c.reject(err);
  whisper.calls.clear(); whisper.worker = null; whisper.ready = ''; whisper.loading = null;
  whisper.status = ''; whisperStatusChanged();
}
function callWorker(msg, transfer = []) {
  const id = ++whisper.id;
  return new Promise((resolve, reject) => { whisper.calls.set(id, { resolve, reject }); whisperWorker().postMessage({ ...msg, id }, transfer); });
}
function whisperProgress(p) {
  if (p?.file && (p.status === 'progress' || p.status === 'done')) {
    const f = whisper.files[p.file] ||= { loaded: 0, total: 0 };
    if (p.total) f.total = p.total;
    f.loaded = p.status === 'done' ? f.total : (p.loaded || 0);
  }
  const fs = Object.values(whisper.files), tot = fs.reduce((a, f) => a + f.total, 0), got = fs.reduce((a, f) => a + f.loaded, 0);
  whisper.status = tot > 5e6 && got < tot ? `Downloading the Whisper model (one time only): ${Math.floor(got / tot * 100)}% of ${Math.round(tot / 1e6)} MB…` : 'Getting Whisper ready…';
  whisperStatusChanged();
}
async function whisperDevice() { try { return (await navigator.gpu?.requestAdapter()) ? 'webgpu' : 'wasm'; } catch { return 'wasm'; } }
async function ensureWhisper() {
  const model = settings.whisperModel || 'whisper-base';
  // A different model still loading (the setting changed meanwhile): let it finish first, so only one loads at a time
  while (whisper.loading && whisper.loading.model !== model) await whisper.loading.p.catch(() => {});
  if (whisper.ready === model) return;
  if (whisper.loading?.model === model) return whisper.loading.p;
  whisper.files = {}; whisper.status = 'Getting Whisper ready…'; whisperStatusChanged();
  const p = (async () => {
    try {
      const r = await callWorker({ type: 'load', model, device: await whisperDevice() });
      whisper.ready = model; whisper.device = r.device;
    } finally { if (whisper.loading?.p === p) { whisper.loading = null; whisper.status = ''; whisperStatusChanged(); } }
  })();
  whisper.loading = { model, p };
  return p;
}
const whisperLang = () => (settings.lang || 'en').split(/[-_]/)[0].toLowerCase();
// One piece at a time: the model can only work on one thing at once
function whisperRun(audio) {
  const run = whisper.chain.then(async () => {
    await ensureWhisper();
    const r = await callWorker({ type: 'transcribe', audio, language: whisperLang() }, [audio.buffer]);
    return r.chunks.length ? r.chunks : [{ text: r.text, timestamp: [0, null] }];
  });
  whisper.chain = run.catch(() => {});
  return run;
}
// Whisper sometimes "hears" sound labels or nothing at all in quiet moments
function cleanWhisper(t) {
  t = String(t || '').replace(/\[[^\]]*\]|♪+|\((?:[^)]*\b(?:music|applause|laugh\w*|silence|inaudible|blank|noise)\b[^)]*)\)/gi, ' ').replace(/\s+/g, ' ').trim();
  return /^[\s.,!?…-]*$/.test(t) ? '' : t;
}
const rms = (a, s = 0, e = a.length) => { s = Math.max(0, Math.floor(s)); e = Math.min(a.length, Math.floor(e)); let x = 0; for (let i = s; i < e; i++) x += a[i] * a[i]; return Math.sqrt(x / Math.max(1, e - s)); };
// Where to cut so words aren't split: the quietest quarter-second between minS and maxS seconds in
function quietCut(a, minS, maxS) {
  const win = SR16 / 4, from = Math.floor(minS * SR16), to = Math.min(a.length, Math.floor(maxS * SR16));
  let best = to, bestR = Infinity;
  for (let i = from; i + win <= to; i += win / 2) { const r = rms(a, i, i + win); if (r < bestR) { bestR = r; best = i + win / 2; } }
  return Math.floor(best);
}
// Transcribes one piece of audio and hands each line to emit(t, text).
// Whisper sometimes stops early after a pause; if clear speech is left after its last line, the rest is transcribed too.
async function transcribePiece(piece, t0, emit, depth = 0) {
  if (rms(piece) < 0.003) return; // silence
  const chunks = await whisperRun(piece.slice()); // a copy goes to the worker, so the leftover can still be checked here
  let lastEnd = 0;
  for (const c of chunks) {
    const [st, en] = c.timestamp || [];
    // A line with no end time runs to the end of the piece, so nothing is left over to re-run
    lastEnd = en == null ? piece.length / SR16 : Math.max(lastEnd, en);
    const text = cleanWhisper(c.text);
    if (text) emit(Math.round(t0 + (st || 0) * 1000), text);
  }
  const from = Math.floor(lastEnd * SR16);
  if (depth < 3 && lastEnd > 0 && piece.length - from > 2.5 * SR16 && rms(piece, from) > 0.015)
    await transcribePiece(piece.slice(from), t0 + lastEnd * 1000, emit, depth + 1);
}
function whisperStatusChanged() {
  if (rec.active && rec.engine === 'whisper') { liveInterim(); setMicStatus(whisper.status || liveStatusText(), false); }
  paintTjob();
}

/* ---------- Whisper live: transcribing while you record ---------- */
// The audio tap that feeds live Whisper is in tap-worklet.js (worklets must be their own file)
// pending: pieces sent to Whisper and not back yet ({ t0, lectureId }); they can outlast the recording
const live = { ctx: null, node: null, chunks: [], len: 0, t0: 0, pending: [], lectureId: null, rate: SR16, flushing: 0 };
const livePendingFor = id => live.pending.filter(p => p.lectureId === id).length;
function resample16k(a, rate) {
  const ratio = rate / SR16, out = new Float32Array(Math.floor(a.length / ratio));
  for (let i = 0; i < out.length; i++) { const x = i * ratio, j = Math.floor(x), f = x - j; out[i] = a[j] * (1 - f) + (a[j + 1] ?? a[j]) * f; }
  return out;
}
const liveStatusText = () => live.pending.length > 3 ? 'Whisper is falling behind. It will catch up after class (a smaller Whisper model in Settings is faster).' : 'Listening (private, on this computer)…';
function liveInterim() {
  if (!rec.active) { // after Stop: the record bar says how much is left
    const L = current(); if (L && !tjob) renderRecbar();
    return;
  }
  if (rec.engine !== 'whisper') return;
  const mine = live.pending.filter(p => p.lectureId === rec.lectureId), n = mine.length;
  rec.interim = n ? `Transcribing…${n > 1 ? ` (${n} pieces waiting)` : ''}` : '';
  rec.interimStart = n ? mine[0].t0 : null;
  renderInterim();
}
function liveAppend(data) {
  const a = live.rate === SR16 ? data : resample16k(data, live.rate);
  if (!live.len) live.t0 = Math.max(0, elapsed() - a.length / 16);
  live.chunks.push(a); live.len += a.length;
}
// Asks the audio tap for the sound it is still holding (up to a quarter second), then calls done
function liveFlush(done, node = live.node) {
  if (!node) { done(); return; }
  live.flushing++;
  let finished = false;
  const finish = () => { if (finished) return; finished = true; live.flushing--; done(); liveInterim(); };
  node.flushDone = finish;
  try { node.port.postMessage('flush'); } catch { finish(); return; }
  setTimeout(finish, 400);
}
async function startLive(L) {
  Object.assign(live, { lectureId: L.id, chunks: [], len: 0 });
  let ctx, src;
  try { ctx = new AudioContext({ sampleRate: SR16 }); src = ctx.createMediaStreamSource(cap.stream); }
  catch { try { ctx?.close(); } catch {} ctx = new AudioContext(); src = ctx.createMediaStreamSource(cap.stream); } // some browsers can't convert the mic's rate
  live.rate = ctx.sampleRate;
  let node;
  try { await ctx.audioWorklet.addModule('tap-worklet.js'); node = new AudioWorkletNode(ctx, 'tap'); }
  catch (e) { ctx.close().catch(() => {}); throw e; } // don't leave the audio context running
  const mute = ctx.createGain();
  mute.gain.value = 0;
  src.connect(node); node.connect(mute); mute.connect(ctx.destination);
  node.port.onmessage = ({ data }) => {
    if (data?.flushed) { if (data.a.length) liveAppend(data.a); node.flushDone?.(); return; }
    if (rec.lectureId !== live.lectureId || ((!rec.active || rec.paused) && !live.flushing)) return;
    liveAppend(data);
  };
  if (ctx.state === 'suspended') await ctx.resume().catch(() => {});
  live.ctx = ctx; live.node = node;
  ensureWhisper().catch(e => { if (rec.engine === 'whisper') setMicStatus('Whisper could not start: ' + e.message + ' Your audio is still being saved: later, choose ⋯ → "Transcribe again from the audio".', true); });
}
// Sends what has been heard so far once there's a pause in speech (or it reaches 28 s)
function liveCheck(force = false) {
  if (!live.len || (!force && live.len < 8 * SR16)) return;
  const all = new Float32Array(live.len); let o = 0;
  for (const c of live.chunks) { all.set(c, o); o += c.length; }
  let cut = 0;
  if (force) cut = all.length;
  else if (all.length >= 28 * SR16) cut = quietCut(all, 16, 28);
  else if (rms(all, all.length - 0.8 * SR16) < 0.012) cut = all.length;
  if (!cut) { live.chunks = [all]; return; }
  const piece = all.slice(0, cut), t0 = live.t0, rest = all.slice(cut);
  live.chunks = rest.length ? [rest] : []; live.len = rest.length; live.t0 = t0 + cut / 16;
  if (rms(piece) < 0.003) return; // silence
  const lectureId = live.lectureId, entry = { t0, lectureId };
  live.pending.push(entry); liveInterim();
  transcribePiece(piece, t0, (t, text) => addSegment(lectureId, t, text))
    .catch(e => {
      if (rec.lectureId === lectureId && rec.active) setMicStatus('Whisper problem: ' + e.message, true);
      else toast('Whisper problem: ' + e.message + ' To fill in the end of the lecture, choose ⋯ → "Transcribe again from the audio".', 9000);
    })
    .finally(() => { const i = live.pending.indexOf(entry); if (i >= 0) live.pending.splice(i, 1); liveInterim(); if (rec.active && rec.engine === 'whisper' && !rec.paused) setMicStatus(whisper.status || liveStatusText()); });
}
function pauseLive() { liveFlush(() => liveCheck(true)); }
// now: the microphone is already gone, so there's nothing left in the tap to wait for
function stopLive(now = false) {
  const node = live.node, ctx = live.ctx;
  live.ctx = null; live.node = null;
  const close = () => { if (node) node.port.onmessage = null; try { ctx?.close(); } catch {} };
  if (now || !node) { liveCheck(true); close(); return; }
  liveFlush(() => { liveCheck(true); close(); }, node); // collect the last quarter second first
}

/* ---------- Whisper after class: from saved audio or an imported file ---------- */
let tjob = null; // { lectureId, controller, done, total }
let lastTranscribeError = null;
async function decodeTo16k(blob) {
  const ctx = new OfflineAudioContext(1, 1, SR16); // decoding into a 16 kHz context also converts the sample rate
  const ab = await ctx.decodeAudioData(await blob.arrayBuffer());
  if (ab.numberOfChannels === 1) return ab.getChannelData(0);
  const out = new Float32Array(ab.length);
  for (let c = 0; c < ab.numberOfChannels; c++) { const d = ab.getChannelData(c); for (let i = 0; i < d.length; i++) out[i] += d[i] / ab.numberOfChannels; }
  return out;
}
function paintTjob() {
  const el = $('#tjob'); if (!el || !tjob) return;
  el.textContent = whisper.status || `Transcribing with Whisper on this computer… ${fmt(tjob.done)} of ${fmt(tjob.total)}${whisper.device === 'wasm' ? ' (no usable graphics card, so this is slower)' : ''}`;
}
// fresh: an imported recording with no transcript yet, so lines appear as they're ready.
// Otherwise the new transcript replaces the old one only when it's complete.
async function transcribeAudio(L, { fresh = false, blobFor = null } = {}) {
  if (tjob || !instance.active) return;
  if (rec.active) { toast('Stop recording first.'); return; }
  if (live.flushing || live.pending.length) { toast('Whisper is still finishing the last recording. Try again when it is done.'); return; }
  const segs = (L.audio || []).slice();
  if (!segs.length) { toast('This lecture has no saved audio.'); return; }
  const controller = new AbortController();
  tjob = { lectureId: L.id, controller, done: 0, total: audioLength(L) };
  renderRecbar(); renderSidebar();
  const out = [];
  let failed = null, result = 'done', missing = 0;
  const stop = () => { if (controller.signal.aborted || deleted.has(L.id)) throw new DOMException('Stopped', 'AbortError'); };
  // Stop works at once: the piece Whisper is on (or a model download) is left to finish in the background, and its lines are dropped
  const stopped = new Promise((_, rej) => controller.signal.addEventListener('abort', () => rej(new DOMException('Stopped', 'AbortError')), { once: true }));
  stopped.catch(() => {});
  const untilStopped = p => { p.catch(() => {}); return Promise.race([p, stopped]); };
  controller.signal.addEventListener('abort', () => { if (whisper.loading) resetWhisper(new DOMException('Stopped', 'AbortError')); }, { once: true });
  const doPiece = (piece, t0) => untilStopped(transcribePiece(piece, t0, (t, text) => {
    if (controller.signal.aborted) return;
    if (fresh) addSegment(L.id, t, text); else out.push({ t, text });
  }));
  // The unfinished end of one audio piece is carried into the next, so a sentence spanning two pieces isn't cut in half
  let carry = null, carryT = 0;
  const flushCarry = async () => { if (carry) { const c = carry; carry = null; stop(); await doPiece(c, carryT); } };
  try {
    for (let k = 0; k < segs.length; k++) {
      const seg = segs[k];
      const blob = blobFor?.(seg) || await segBlob(L, seg);
      if (!blob) { missing++; await flushCarry(); continue; }
      let pcm;
      try { pcm = await untilStopped(decodeTo16k(blob)); }
      catch (e) {
        if (e.name === 'AbortError') throw e;
        // A format the browser can't read, or a recording too long to decode in the memory available
        if (e.name === 'EncodingError') throw new Error("this file's audio couldn't be read by the browser. Try converting it to MP3 or M4A first.");
        throw Object.assign(new Error(`the browser couldn't decode this recording (${e.message || e.name}). Long recordings need a lot of memory: close other tabs and choose ⋯ → "Transcribe again from the audio", or split the recording into parts under an hour.`), { keep: true });
      }
      if (!seg.dur) { seg.dur = Math.round(pcm.length / 16); L.durationMs = Math.max(L.durationMs || 0, seg.t + seg.dur); tjob.total = audioLength(L); scheduleSave(L); updateSidebarItem(L); }
      let buf = pcm, base = seg.t;
      if (carry) {
        if (Math.abs(carryT + carry.length / 16 - seg.t) > 2000) await flushCarry(); // a gap between pieces: don't join them
        else { buf = new Float32Array(carry.length + pcm.length); buf.set(carry); buf.set(pcm, carry.length); base = carryT; carry = null; }
      }
      const last = k === segs.length - 1;
      for (let pos = 0; pos < buf.length;) {
        stop();
        const left = buf.length - pos;
        if (left <= 28 * SR16) {
          if (!last) { carry = buf.slice(pos); carryT = base + pos / 16; break; }
          await doPiece(buf.slice(pos), base + pos / 16); pos = buf.length;
        } else {
          const end = pos + quietCut(buf.subarray(pos, pos + 28 * SR16), 16, 28);
          await doPiece(buf.slice(pos, end), base + pos / 16); pos = end;
        }
        tjob.done = Math.round(base + pos / 16); paintTjob();
      }
    }
    await flushCarry();
    if (!fresh && !deleted.has(L.id)) {
      // Never swap a transcript for one made from incomplete audio without asking
      if (!out.length && L.segments.length) { toast(missing ? "The saved audio is missing, so your transcript wasn't changed." : "Whisper didn't hear any speech, so your transcript wasn't changed.", 8000); return result; }
      if (missing && L.segments.length && !confirm(`${missing} of the ${segs.length} saved audio pieces for this lecture are missing, so the new transcript has gaps. Replace your current transcript with it anyway?`)) { toast('Your previous transcript is unchanged.'); return result; }
      L.segments = out; scheduleSave(L);
    }
    toast(`Transcription finished: ${L.segments.length} lines.`);
  } catch (e) {
    failed = e.name === 'AbortError' ? null : e; result = failed ? 'failed' : 'stopped';
    if (e.name === 'AbortError') toast(fresh ? 'Stopped. What was transcribed so far is kept.' : 'Stopped. Your previous transcript is unchanged.', 5000);
  } finally {
    lastTranscribeError = failed;
    tjob = null;
    if (failed) toast('Transcription failed: ' + failed.message, 9000);
    renderRecbar(); // also re-enables Record on whichever lecture is open
    if (state.currentId === L.id) renderTimeline();
    renderSidebar();
  }
  return result;
}
// The length of an audio or video file, read from its header (0 if the browser can't tell)
function mediaDuration(file) {
  return new Promise(res => {
    const el = document.createElement('audio'), url = URL.createObjectURL(file);
    const done = ms => { clearTimeout(timer); el.removeAttribute('src'); el.load(); URL.revokeObjectURL(url); res(ms); };
    const timer = setTimeout(() => done(0), 5000);
    el.preload = 'metadata';
    el.onloadedmetadata = () => done(Number.isFinite(el.duration) ? el.duration * 1000 : 0);
    el.onerror = () => done(0);
    el.src = url;
  });
}
async function importRecording(file) {
  if (!instance.active) return;
  // Whisper decodes a whole imported file at once, which takes a lot of memory for very long recordings
  const len = await mediaDuration(file);
  if (len > 2 * 3600e3 && !confirm(`This recording is ${fmt(len)} long. Transcribing it in one go needs a lot of memory and may fail on this computer; splitting it into parts under an hour is more reliable. Import it anyway?`)) return;
  if (!instance.active || rec.active || tjob) return;
  const d = new Date(file.lastModified || Date.now());
  const L = {
    id: uid(), createdAt: Date.now(), updatedAt: Date.now(),
    date: new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10), course: settings.lastCourse || '',
    title: file.name.replace(/\.[^.]+$/, '').slice(0, 300) || 'Imported recording',
    durationMs: Math.round(len), segments: [], notes: [], studyNotes: '', studyModel: '', studyAt: 0, audio: [],
  };
  const seg = { id: uid(), t: 0, dur: Math.round(len), mime: file.type || 'audio/mpeg' };
  let stored = true;
  try { await DB.audioPut(`${L.id}|${seg.id}|${pad(0)}`, file); }
  catch (e) { stored = false; toast(`The recording couldn't be saved in the browser (${e.message}), so it can be transcribed but not replayed.`, 8000); }
  L.audio.push(seg);
  state.lectures.push(L); await saveNow(L);
  state.query = ''; $('#search').value = '';
  selectLecture(L.id);
  const result = await transcribeAudio(L, { fresh: true, blobFor: s => (s === seg ? file : null) });
  // Nothing usable: don't leave an empty lecture behind. But a recording that was saved and only ran out of
  // memory is kept, so it can still be played and transcribed again later.
  const keep = stored && lastTranscribeError?.keep;
  if (result === 'failed' && !keep && !L.segments.length && !L.notes.length && byId(L.id)) {
    deleted.add(L.id);
    try { await DB.del(L.id); } catch {}
    DB.audioDel(L.id + '|').catch(() => {});
    state.lectures = state.lectures.filter(l => l.id !== L.id);
    if (state.currentId === L.id) selectLecture(null); else renderSidebar();
    return;
  }
  if (!stored) { L.audio = []; scheduleSave(L); if (state.currentId === L.id) renderRecbar(); }
}
$('#importBtn').onclick = () => {
  if (!instance.active) return;
  if (rec.active || tjob) { toast('Wait until the current recording or transcription has finished.'); return; }
  $('#importFile').click();
};
$('#importFile').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) importRecording(f); };

/* ---------- Notes ---------- */
let noteStartT = null;
function addNote(kind) {
  const L = current(); if (!L || !instance.active) return;
  const input = $('#noteInput');
  const text = input.value.trim();
  if (kind === 'note' && !text) return;
  L.notes.push({ id: uid(), t: noteStartT ?? nowIn(L), text, kind });
  input.value = ''; noteStartT = null;
  scheduleSave(L); renderTimeline(true);
}

/* ---------- Model ---------- */
const prov = () => PROVIDERS[settings.provider];
function headersFor(provider, key) {
  if (PROVIDERS[provider].api === 'anthropic') // Anthropic needs this opt-in header for calls made straight from a web page
    return { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' };
  return key ? { Authorization: 'Bearer ' + key } : {};
}
const onWebPage = () => !/^(127\.0\.0\.1|localhost|\[::1\])$/.test(location.hostname);
function unreachable(provider, base) {
  const P = PROVIDERS[provider];
  if (!P.local) return `Couldn't reach ${P.name}. Check your internet connection.`;
  let msg = `Couldn't reach ${P.name} at ${base}. Is it running?`;
  if (provider === 'lmstudio') msg += ' In LM Studio, the server must be started and "Enable CORS" turned on.';
  if (provider === 'ollama' && onWebPage()) msg += ` Because this page is on the web, Ollama must also allow it: set OLLAMA_ORIGINS to ${location.origin} and restart Ollama (see "Using a copy on the web instead" in the guide).`;
  return msg;
}
// The most useful text in an error response body, whatever shape the server uses
function errDetail(text) {
  let d = text;
  try { const j = JSON.parse(text); d = j.error?.message || j.message || j.error || text; } catch {}
  return typeof d === 'string' ? d : JSON.stringify(d);
}
const sleep = (ms, signal) => new Promise((res, rej) => {
  const t = setTimeout(res, ms);
  signal?.addEventListener('abort', () => { clearTimeout(t); rej(new DOMException('Stopped', 'AbortError')); }, { once: true });
});
function apiError(provider, model, status, detail) {
  const P = PROVIDERS[provider];
  let msg;
  if (/not.?found|does not exist|no such model|unknown model|invalid model/i.test(detail) && /model/i.test(detail))
    msg = `The model "${model}" isn't available from ${P.name}. Open Settings, press Test connection and pick one from the list.`;
  else if (status === 401 || (!P.local && (status === 403 || /api.?key/i.test(detail)))) msg = `${P.name} rejected the API key. Check it in Settings. (${detail})`;
  else if (status === 429) msg = `${P.name} says you've hit a rate limit or run out of credit. Wait a minute and try again, or check your account. (${detail})`;
  else msg = `${P.name} answered ${status}: ${detail}`;
  const err = new Error(msg); err.status = status; err.detail = detail;
  return err;
}

async function listModels(provider, base, key) {
  const P = PROVIDERS[provider];
  const url = P.api === 'ollama' ? base + '/api/tags' : base + '/models' + (P.api === 'anthropic' ? '?limit=1000' : '');
  let res;
  try { res = await fetch(url, { headers: headersFor(provider, key), signal: AbortSignal.timeout(10000) }); }
  catch { throw new Error(unreachable(provider, base)); }
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw apiError(provider, '', res.status, errDetail(text).slice(0, 200) || res.statusText);
  }
  const j = await res.json().catch(() => ({}));
  let ids = (j.data || j.models || []).map(m => m.id || m.name || m.model).filter(Boolean).map(id => String(id).replace(/^models\//, ''));
  // Cloud lists include image, speech and embedding models that can't write notes
  if (!P.local) ids = ids.filter(id => !/:batch$|embed|tts|whisper|dall-e|image|audio|moderation|transcribe|realtime|speech|sora|davinci|babbage|guard|imagen|veo|aqa/i.test(id));
  return [...new Set(ids)];
}

// POSTs JSON. Waits and retries when the provider says "too many requests" and tells us how long to wait.
async function post(url, body, signal, headers, onWait, provider) {
  for (let attempt = 0; ; attempt++) {
    let res;
    try {
      res = await fetch(url, { method: 'POST', signal, headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
    } catch (e) { if (e.name === 'AbortError') throw e; throw new Error(unreachable(provider, profileOf(provider).baseUrl)); }
    if (res.ok) return res;
    const text = await res.text().catch(() => '');
    const detail = errDetail(text).slice(0, 300);
    const wait = Math.ceil(+res.headers.get('retry-after') || 0);
    // Waiting helps with a rate limit, but not when the account is out of credit
    const noCredit = /insufficient_quota|out of credit|credit balance|billing|exceeded your current quota/i.test(text);
    if ((res.status === 429 || res.status === 529 || res.status === 503) && attempt < 4 && !noCredit) {
      const secs = Math.min(wait > 0 ? wait : 5 * 2 ** attempt, 90); // the provider's hint if it gave one, otherwise 5, 10, 20, 40 s
      for (let s = secs; s > 0; s--) { onWait?.(s); await sleep(1000, signal); }
      onWait?.(0);
      continue;
    }
    throw apiError(provider, body.model, res.status, detail);
  }
}
async function* streamLines(res) {
  const reader = res.body.getReader(), dec = new TextDecoder();
  let buf = '';
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let i;
      while ((i = buf.indexOf('\n')) >= 0) { yield buf.slice(0, i).trim(); buf = buf.slice(i + 1); }
    }
    buf += dec.decode();
    if (buf.trim()) yield buf.trim();
  } finally { reader.cancel().catch(() => {}); }
}
const estTokens = s => Math.ceil(s.length / 3); // generous: most text is ~4 characters per token
const unsupported = new Set(); // "model|feature" pairs a server rejected, so we don't ask again

// Ollama's own API lets us set the context size on every request (otherwise Ollama may silently cut off long prompts)
async function chatOllama(provider, prof, messages, onText, signal, think, onWait) {
  const need = estTokens(messages.map(m => m.content).join('\n')) + 8192; // room for the prompt plus thinking and the answer
  const num_ctx = need <= 16384 ? 16384 : need <= 32768 ? 32768 : 65536;
  const body = { model: prof.model, messages, stream: true, options: { temperature: 0.3, num_ctx } };
  if (think === false && !unsupported.has(prof.model + '|think')) body.think = false;
  let res;
  try { res = await post(prof.baseUrl + '/api/chat', body, signal, headersFor(provider, prof.apiKey), onWait, provider); }
  catch (e) {
    if (body.think === false && e.status === 400 && /think/i.test(e.detail || '')) {
      unsupported.add(prof.model + '|think'); // this model doesn't accept the switch
      delete body.think; res = await post(prof.baseUrl + '/api/chat', body, signal, headersFor(provider, prof.apiKey), onWait, provider);
    } else throw e;
  }
  let out = '', thinking = 0, doneReason = '';
  for await (const line of streamLines(res)) {
    if (!line) continue;
    let j; try { j = JSON.parse(line); } catch { continue; }
    if (j.error) throw new Error('The model stopped with an error: ' + j.error);
    const m = j.message || {};
    if (m.thinking) { thinking += m.thinking.length; onText?.(out, thinking); }
    if (m.content) { out += m.content; onText?.(out, thinking); }
    if (j.done) doneReason = j.done_reason || '';
  }
  return { text: out, truncated: doneReason === 'length' };
}

// The OpenAI-style chat API: OpenAI, Gemini, OpenRouter, Groq, LM Studio and most local servers
async function chatOpenAI(provider, prof, messages, onText, signal, think, onWait) {
  const body = { model: prof.model, messages, stream: true };
  if (PROVIDERS[provider].local) body.temperature = 0.3; // newer cloud reasoning models reject anything but their default
  const res = await post(prof.baseUrl + '/chat/completions', body, signal, headersFor(provider, prof.apiKey), onWait, provider);
  let out = '', thinking = 0, finish = '';
  for await (const line of streamLines(res)) {
    if (!line.startsWith('data:')) continue;
    const data = line.slice(5).trim();
    if (data === '[DONE]') break;
    let j; try { j = JSON.parse(data); } catch { continue; }
    if (j.error) throw new Error('The model stopped with an error: ' + (j.error.message || j.error));
    const c = j.choices?.[0] || {}, d = c.delta || {};
    const r = d.reasoning || d.reasoning_content; // thinking models often send this separately
    if (r) { thinking += r.length; onText?.(out, thinking); }
    if (d.content) { out += d.content; onText?.(out, thinking); }
    if (c.finish_reason) finish = c.finish_reason;
  }
  return { text: out, truncated: finish === 'length' };
}

// Anthropic's Messages API (raw HTTP, so the app stays one file with no downloads)
const CLAUDE_FALLBACK = /^claude-(fable-5-[12]|opus-5(-5)?|sonnet-5-5)$/; // models that can hand a declined request to another model
async function chatAnthropic(provider, prof, messages, onText, signal, think, onWait) {
  const body = {
    model: prof.model, stream: true,
    max_tokens: think === false ? 16000 : 32000,
    system: messages.filter(m => m.role === 'system').map(m => m.content).join('\n\n'),
    messages: messages.filter(m => m.role !== 'system'),
  };
  const headers = headersFor(provider, prof.apiKey);
  // Pulling notes out of one part needs little reasoning; the final notes get more
  if (!unsupported.has(prof.model + '|effort')) body.output_config = { effort: think === false ? 'low' : 'high' };
  if (CLAUDE_FALLBACK.test(prof.model) && !unsupported.has(prof.model + '|fallbacks')) {
    body.fallbacks = 'default'; headers['anthropic-beta'] = 'server-side-fallback-2026-07-01';
  }
  let res;
  for (;;) {
    try { res = await post(prof.baseUrl + '/messages', body, signal, headers, onWait, provider); break; }
    catch (e) {
      if (e.status === 400 && body.output_config && /effort|output_config/i.test(e.detail || '')) { unsupported.add(prof.model + '|effort'); delete body.output_config; continue; }
      if (e.status === 400 && body.fallbacks && /fallback|beta/i.test(e.detail || '')) { unsupported.add(prof.model + '|fallbacks'); delete body.fallbacks; delete headers['anthropic-beta']; continue; }
      throw e;
    }
  }
  let out = '', thinking = 0, stop = '';
  for await (const line of streamLines(res)) {
    if (!line.startsWith('data:')) continue;
    let j; try { j = JSON.parse(line.slice(5)); } catch { continue; }
    if (j.type === 'error') throw new Error('The model stopped with an error: ' + (j.error?.message || 'unknown error'));
    if (j.type === 'content_block_start' && j.content_block?.type === 'fallback') out = ''; // another model took over: start the text again
    if (j.type === 'content_block_delta') {
      const d = j.delta || {};
      if (d.type === 'text_delta') { out += d.text; onText?.(out, thinking); }
      else if (d.type === 'thinking_delta') { thinking += (d.thinking || '').length || 1; onText?.(out, thinking); }
    }
    if (j.type === 'message_delta' && j.delta?.stop_reason) stop = j.delta.stop_reason;
  }
  if (stop === 'refusal') throw new Error('Claude declined to write notes for this lecture. Try Regenerate, or pick a different model in Settings.');
  return { text: out, truncated: stop === 'max_tokens' };
}

// provider/prof are captured when a job starts, so changing Settings mid-job doesn't switch models halfway
async function chat(messages, onText, signal, { think, onWait, provider = settings.provider, prof = profileOf(provider) } = {}) {
  const api = PROVIDERS[provider].api;
  const fn = api === 'ollama' ? chatOllama : api === 'anthropic' ? chatAnthropic : chatOpenAI;
  return fn(provider, prof, messages, onText, signal, think, onWait);
}
const stripThink = s => s.replace(/<think>[\s\S]*?(<\/think>|$)/g, '').trim();

const SYSTEM = `You are a careful study assistant who turns lecture transcripts into clear study notes for a college student.
The transcript comes from live speech recognition, so it has mis-heard words and missing punctuation. Fix obvious errors from context; when you can't tell what was said, say so instead of guessing.
Use only what the lecture contains. If you add background knowledge, label it "(background)".
Lines marked STUDENT NOTE, IMPORTANT or CONFUSED were added by the student at that moment of the lecture.
Write in Markdown.`;

function lectureLines(L) {
  const items = timelineItems(L);
  const lines = []; let para = null;
  const flush = () => { if (para) { lines.push(`[${fmt(para.t)}] ${para.text.join(' ')}`); para = null; } };
  for (const it of items) {
    if (it.type === 'seg') {
      if (!para || it.t - para.t > 60000) { flush(); para = { t: it.t, text: [] }; }
      para.text.push(it.text);
    } else {
      flush();
      const label = it.kind === 'important' ? 'IMPORTANT' : it.kind === 'confused' ? 'CONFUSED' : 'STUDENT NOTE';
      lines.push(`[${fmt(it.t)}] ${label}: ${it.text || '(marked at this moment)'}`);
    }
  }
  flush();
  return lines;
}
function chunkLines(lines, max) {
  const chunks = []; let cur = '';
  for (let line of lines) {
    while (line.length > max) { // a single very long line
      if (cur) { chunks.push(cur); cur = ''; }
      chunks.push(line.slice(0, max)); line = line.slice(max);
    }
    if (cur && cur.length + line.length + 1 > max) { chunks.push(cur); cur = ''; }
    cur += (cur ? '\n' : '') + line;
  }
  if (cur) chunks.push(cur);
  return chunks;
}
const partPrompt = (L, k, n, text) => `This is part ${k} of ${n} of a lecture transcript${L.course ? ` for ${L.course}` : ''}.
Write detailed bullet-point notes for this part only: main ideas, definitions, formulas, examples, names and dates, and anything the lecturer stressed (like "this will be on the exam"). Keep every IMPORTANT and CONFUSED mark and every student note, with its timestamp. Mention any assignments or deadlines. No introduction or conclusion.

---
${text}`;
let gen = null; // { controller, lectureId, style, status, statusErr, preview }  (one model job at a time)
function paintGenStatus(msg, err) { const el = $('#genStatus'); if (el) { el.textContent = msg; el.classList.toggle('err', !!err); } }
async function generateOutput(style = 'notes') {
  const L = current(); if (!L || gen || !instance.active) return;
  if (!L.segments.length && !L.notes.length && !L.slides) { toast('Nothing to work from yet. Record the lecture, add notes or attach slides first.'); return; }
  const provider = settings.provider, prof = profile(), P = prov();
  if (!P.local && !prof.apiKey) { toast(`Add your ${P.name} API key in Settings first.`); openSettings(); return; }
  if (!prof.model) { toast('Pick a model in Settings first.'); openSettings(); return; }
  const chunks = chunkLines(lectureLines(L), prof.chunkChars);
  const g = gen = { controller: new AbortController(), lectureId: L.id, style, status: '', statusErr: false, preview: '' };
  const signal = g.controller.signal;
  const here = () => state.currentId === L.id;
  const status = (msg, err = false) => { if (msg && !err) msg = `${STYLES[style].label}: ${msg}`; g.status = msg; g.statusErr = err; if (here()) paintGenStatus(msg, err); };
  let frame = 0; // redraw at most once per screen refresh, however fast the text streams in
  const show = md => { g.preview = md; frame ||= requestAnimationFrame(() => { frame = 0; if (here() && gen === g && state.tab === style) $('#studyOut').innerHTML = styleHtml(style, g.preview); }); };
  if (here()) { const hadFocus = $('#studyHead')?.contains(document.activeElement); renderStudy(); if (hadFocus) $('#cancelGen')?.focus(); }
  let finalStatus = ['', false];
  try {
    let material = chunks[0] || '', cutOff = false;
    if (chunks.length > 1) {
      const key = [L.id, provider, prof.model, prof.chunkChars, hashStr(chunks.join('\n'))].join('|');
      let cached = partCache.get(key);
      if (!cached) {
        const parts = []; let cut = false;
        for (let k = 0; k < chunks.length; k++) {
          const label = `reading part ${k + 1} of ${chunks.length}…`;
          status(label);
          // Pulling notes out of one part doesn't need the model's slow "thinking" step
          const r = await chat([{ role: 'system', content: SYSTEM }, { role: 'user', content: partPrompt(L, k + 1, chunks.length, chunks[k]) }],
            (t, th) => { const n = stripThink(t).length; status(`${label} ${n ? `(${n} characters)` : th ? '(thinking)' : ''}`); }, signal, { think: false, provider, prof, onWait: s => status(s ? `${label} (${P.name} asked us to slow down: waiting ${s}s)` : label) });
          cut ||= r.truncated;
          parts.push(`### Part ${k + 1}\n${stripThink(r.text)}`);
        }
        cached = { material: parts.join('\n\n'), cut };
        partCache.set(key, cached);
      }
      material = cached.material; cutOff = cached.cut;
    }
    status('writing…');
    const r = await chat([{ role: 'system', content: SYSTEM }, { role: 'user', content: finalPromptFor(style, L, material, chunks.length > 1, P.local) }],
      (t, th) => { const s = stripThink(t); if (s) { status(''); show(s); } else if (th) status('writing… (thinking)'); }, signal,
      { provider, prof, onWait: s => status(s ? `writing… (${P.name} asked us to slow down: waiting ${s}s)` : 'writing…') });
    const notes = stripThink(r.text);
    if (!notes) throw new Error('The model sent back an empty answer. Try again, or pick a different model in Settings.');
    if (deleted.has(L.id) || !byId(L.id) || !instance.active) return;
    setOut(L, style, notes, prof.model);
    L.updatedAt = Date.now();
    await saveNow(L);
    if (cutOff || r.truncated) finalStatus = ['Heads up: the model hit its length limit, so part of this may be missing. Try Regenerate, or lower the chunk size in Settings.', true];
  } catch (e) {
    finalStatus = e.name === 'AbortError' ? ['Stopped.', false] : [e.message, true];
  } finally {
    if (gen === g) gen = null;
    g.status = finalStatus[0];
    const hadFocus = $('#studyHead')?.contains(document.activeElement);
    if (here()) { renderStudy(); paintGenStatus(...finalStatus); }
    else renderStudyHead(); // the lecture on screen can use Generate again
    if (hadFocus) $('#genBtn')?.focus();
    updateSidebarItem(L);
  }
}

/* ---------- Study tools: note styles ---------- */
const STYLES = {
  notes: { label: 'Study notes', tab: 'Notes' },
  cheatsheet: { label: 'Cheat sheet', tab: 'Cheat sheet' },
  flashcards: { label: 'Flashcards', tab: 'Flashcards' },
  exam: { label: 'Practice exam', tab: 'Exam' },
};
const TABS = [...Object.keys(STYLES), 'ask'];
state.tab = 'notes';
const getOut = (L, style) => style === 'notes'
  ? (L.studyNotes ? { text: L.studyNotes, model: L.studyModel, at: L.studyAt } : null)
  : (L.extras?.[style] || null);
function setOut(L, style, text, model) {
  if (style === 'notes') Object.assign(L, { studyNotes: text, studyModel: model, studyAt: Date.now() });
  else (L.extras ||= {})[style] = { text, model, at: Date.now() };
}
const STYLE_BRIEF = {
  notes: `Make study notes for this lecture.

Use exactly these sections:
## Summary
3–5 sentences on what the lecture covered.
## Key points
Grouped under ### topic headings, as bullets. Include definitions, formulas and examples.
## Key terms
- **Term**: definition
## Things you flagged
For each IMPORTANT mark, what was being said then. For each CONFUSED mark, a clear explanation of that idea. Give each one's timestamp like [12:31]. Leave this section out if there are no marks.
## Practice questions
5–8 questions a professor might ask about this material, each with a short answer.
## To do
Assignments, readings and deadlines mentioned. Write "Nothing mentioned" if none.`,
  cheatsheet: `Make a one-page cheat sheet for this lecture, for quick review right before an exam.
Be dense and skimmable: group under ## topic headings, use short bullets, put formulas and key numbers in \`code\`, write definitions as **term**: definition. End with a short "## Likely on the exam" section built from anything marked IMPORTANT or stressed by the lecturer. No introduction, no conclusion, at most about 400 words.`,
  flashcards: `Make 15–30 flashcards from this lecture for self-testing.
Write each card in exactly this format, with a blank line between cards and no other text at all:
Q: the question
A: the answer

One idea per card; keep answers short (a phrase or a sentence or two). Cover the key terms, facts, formulas and examples. Include a card for every IMPORTANT mark and for every CONFUSED moment (explained clearly).`,
  exam: `Write a practice exam for this lecture, like one a professor might give.
Use exactly these sections:
## Multiple choice
6–8 numbered questions, each with options A) to D) on separate lines.
## Short answer
3–5 numbered questions that need a few sentences.
## Answer key
The answer to every question by number, each with a one-line explanation.
Put no answers or hints before the Answer key section. Focus on what the lecturer stressed and anything marked IMPORTANT.`,
};
// Slide text goes into the final step, trimmed to what the model can take
function slidesBlock(L, budget) {
  const pages = L.slides?.pages || []; if (!pages.length) return '';
  let out = '';
  for (let i = 0; i < pages.length && out.length < budget; i++) if (pages[i]) out += `\n--- Slide ${i + 1} ---\n${pages[i]}`;
  if (out.length > budget) out = out.slice(0, budget) + '\n[…slides trimmed to fit]';
  return `\n\nThe lecture's slides (text extracted from "${L.slides.name}"). Use them to correct names, terms and formulas and to fill gaps; mark anything that was only on the slides, not said in the lecture, with "(slides)":${out}`;
}
const finalPromptFor = (style, L, material, fromParts, local) => `${STYLE_BRIEF[style]}

Course: ${L.course || 'unknown'}
Title: ${L.title}
Date: ${L.date || 'unknown'}${slidesBlock(L, local ? 6000 : 30000)}

${fromParts ? 'Here are notes made from each part of the lecture, in order:' : 'Here is the transcript:'}

---
${material || '(No transcript: this lecture has only the notes and slides above.)'}`;
// Notes pulled out of each part are kept for this session, so making a second style doesn't read the whole lecture again
const partCache = new Map();
const hashStr = s => { let h = 5381; for (let i = 0; i < s.length; i++) h = (h * 33 ^ s.charCodeAt(i)) >>> 0; return h.toString(36) + s.length; };

/* ---------- Showing each style ---------- */
const parseTime = s => { const p = s.split(':').map(Number); return (p.length === 3 ? p[0] * 3600 + p[1] * 60 + p[2] : p[0] * 60 + p[1]) * 1000; };
// [12:31] in model output becomes a link to that moment
const linkTimes = html => html.replace(/\[(\d{1,2}(?::[0-5]\d){1,2})\]/g, (m, t) => `<button type="button" class="tlink" data-t="${parseTime(t)}" title="Go to this moment">[${t}]</button>`);
function parseCards(text) {
  const cards = []; let cur = null, field = null;
  for (const line of String(text).split('\n')) {
    // "Q: …", "- **Q:** …", and numbered forms like "1. Q: …" or "Q1: …"
    const m = line.match(/^\s*(?:[-*]\s*|\d+[.)]\s*)?(?:\*\*)?\s*(Q|A|Question|Answer)\s*\d*\s*(?:\*\*)?\s*[:.)]\s*(?:\*\*)?\s*(.*)$/i);
    if (m) {
      const isQ = /^q/i.test(m[1]);
      if (isQ) { cur = { q: m[2].replace(/\*\*$/, '').trim(), a: '' }; cards.push(cur); field = 'q'; }
      else if (cur) { cur.a = cur.a ? cur.a + ' ' + m[2].trim() : m[2].trim(); field = 'a'; }
    } else if (cur && field && line.trim()) cur[field] += ' ' + line.trim();
  }
  return cards.filter(c => c.q && c.a);
}
function styleHtml(style, text) {
  if (style === 'flashcards') {
    const cards = parseCards(text);
    if (cards.length) return `<div class="cards">${cards.map((c, i) => `<button type="button" class="card"><span class="n">${i + 1} / ${cards.length}</span><span class="q">${linkTimes(esc(c.q))}</span><span class="a">${linkTimes(esc(c.a))}</span></button>`).join('')}</div>`;
  }
  if (style === 'exam') {
    const m = String(text).match(/^#{1,4}\s*\**answer key\**.*$/im);
    if (m) {
      const before = text.slice(0, m.index), after = text.slice(m.index + m[0].length);
      return linkTimes(renderMd(before)) + `<details class="answers"><summary>Answer key <span class="muted">(click to show)</span></summary>${linkTimes(renderMd(after))}</details>`;
    }
  }
  return linkTimes(renderMd(text));
}
const STYLE_HINT = {
  cheatsheet: 'A one-page summary of the key facts, definitions and formulas, for a quick review before an exam.',
  flashcards: 'Question-and-answer cards for testing yourself. Click a card to see its answer, or download them for Anki.',
  exam: 'A practice exam with multiple-choice and short-answer questions. The answer key stays hidden until you open it.',
};
function jumpTo(L, t) {
  if (phone() && state.view !== 'transcript') setView('transcript');
  let row = null;
  for (const r of document.querySelectorAll('#timeline .seg[data-t], #timeline .note[data-t]')) { if (+r.dataset.t <= t + 999) row = r; else break; }
  if (row) { row.scrollIntoView({ block: 'center' }); /* instant: rows off screen have estimated heights, so a smooth scroll can land short */ row.classList.add('flash'); setTimeout(() => row.classList.remove('flash'), 1600); }
  if ((L.audio || []).length && !recHere(L)) playAt(L, Math.max(0, t - 1500));
}

/* ---------- Slides (PDF) ---------- */
const PDFJS = './vendor/pdfjs-6.4.299/'; // bundled copy of pdf.js
let pdfLib = null;
async function pdfPages(file) {
  if (!pdfLib) {
    pdfLib = await import(PDFJS + 'pdf.min.mjs');
    // pdf.js reads the file in its own worker, bundled next to it in vendor/
    pdfLib.GlobalWorkerOptions.workerSrc = new URL(PDFJS + 'pdf.worker.min.mjs', location.href).href;
  }
  const doc = await pdfLib.getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false }).promise;
  const pages = [];
  for (let i = 1; i <= Math.min(doc.numPages, 500); i++) {
    const tc = await (await doc.getPage(i)).getTextContent();
    pages.push(tc.items.map(it => (it.str || '') + (it.hasEOL ? '\n' : ' ')).join('').replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim().slice(0, 20000));
  }
  doc.destroy?.();
  return pages;
}
async function attachSlides(L, file) {
  if (!/pdf$/i.test(file.type) && !/\.pdf$/i.test(file.name)) { toast('Slides must be a PDF. In PowerPoint or Google Slides, use File → Download/Save as PDF first.', 8000); return; }
  toast('Reading the slides…', 15000);
  try {
    const pages = await pdfPages(file);
    if (!pages.some(p => p.length > 20)) { toast("This PDF has no selectable text (it's probably scanned images), so it can't be used.", 9000); return; }
    L.slides = { name: file.name.slice(0, 200), pages };
    scheduleSave(L);
    toast(`Slides attached: ${pages.length} page${pages.length === 1 ? '' : 's'}. They'll be used the next time you Generate or Ask.`, 6000);
  } catch (e) {
    toast('Could not read the slides: ' + (e?.name === 'PasswordException' ? 'this PDF is password-protected.' : e.message), 9000);
  }
  if (state.currentId === L.id) renderSlidesSlot();
}
function renderSlidesSlot() {
  const slot = $('#slidesSlot'), L = current(); if (!slot || !L) return;
  slot.innerHTML = L.slides
    ? `<span class="slides-chip" title="${esc(L.slides.name)}: ${L.slides.pages.length} pages, used when making notes and answering questions"><span>Slides: ${esc(L.slides.name)}</span><button type="button" class="ghost" id="dropSlides" title="Remove the slides" aria-label="Remove the slides">×</button></span>`
    : `<button type="button" id="addSlides" title="Attach the lecture's slides (PDF) so notes and answers can use them">Attach slides</button>`;
  $('#addSlides') && ($('#addSlides').onclick = () => $('#slidesFile').click());
  $('#dropSlides') && ($('#dropSlides').onclick = () => { if (confirm(`Remove the slides "${L.slides.name}" from this lecture?`)) { L.slides = null; scheduleSave(L); renderSlidesSlot(); } });
}
$('#slidesFile').onchange = e => { const f = e.target.files[0]; e.target.value = ''; const L = current(); if (f && L && instance.active) attachSlides(L, f); };

/* ---------- Ask: questions about one lecture ---------- */
const ASK_SYSTEM = `You answer a college student's questions about one lecture, using the lecture material below (a transcript from speech recognition with timestamps, the student's own notes and flags, and possibly the slides).
- Base your answer on the lecture. Point to where it came up with the timestamp in square brackets, like [12:31].
- If the lecture doesn't cover the question, say so plainly, then you may add a short answer from general knowledge labelled "(background)".
- The transcript has speech-recognition mistakes; read past them sensibly.
- Be clear and concise. Use Markdown.`;
const STOP = new Set('the a an and or but of to in on at for with is are was were be been it this that what which who how why when where do does did can could would should about from as by into than then there their them they you your i me my we our he she his her its not no yes have has had will just so if any some'.split(' '));
const terms = s => (String(s).toLowerCase().match(/[a-z0-9]{3,}/g) || []).filter(w => !STOP.has(w));
// What the model gets to read: everything if it fits, otherwise the passages that best match the question
function askContext(L, query, budget) {
  const head = `LECTURE: ${L.title}\nCourse: ${L.course || 'unknown'}\nDate: ${L.date || 'unknown'}`;
  const overview = L.studyNotes ? `\n\nSTUDY NOTES (made earlier from this lecture):\n${L.studyNotes.slice(0, Math.floor(budget * 0.2))}` : '';
  const lines = lectureLines(L).map(text => ({ text, kind: 't' }));
  const slides = (L.slides?.pages || []).map((p, i) => ({ text: `[Slide ${i + 1}] ${p}`, kind: 's' })).filter(x => x.text.length > 12);
  const all = [...lines, ...slides];
  let room = budget - head.length - overview.length;
  let picked;
  if (all.reduce((n, x) => n + x.text.length + 1, 0) <= room) picked = all;
  else {
    const q = [...new Set(terms(query))], N = all.length;
    const df = Object.fromEntries(q.map(w => [w, all.filter(x => x.text.toLowerCase().includes(w)).length]));
    all.forEach((x, i) => {
      const low = x.text.toLowerCase();
      x.i = i;
      x.score = q.reduce((s, w) => s + (low.includes(w) ? Math.log(1 + N / (1 + df[w])) : 0), 0) + (/\] (IMPORTANT|CONFUSED|STUDENT NOTE):/.test(x.text) ? 0.5 : 0);
    });
    picked = [];
    const take = x => { if (x.text.length + 1 > room) return; picked.push(x); room -= x.text.length + 1; x.taken = true; };
    for (const x of all.filter(x => x.score > 0.5).sort((a, b) => b.score - a.score)) take(x); // passages that match the question
    for (const x of all.filter(x => x.score === 0.5)) take(x);                                   // the student's notes and flags
    const rest = all.filter(x => !x.taken), avg = rest.reduce((n, x) => n + x.text.length + 1, 0) / Math.max(1, rest.length);
    const step = Math.max(1, rest.length / Math.max(1, Math.floor(room / avg)));
    for (let k = 0; k < rest.length && room > 50; k += step) take(rest[Math.floor(k)]);           // then an even spread of the rest
    picked.sort((a, b) => a.i - b.i);
  }
  const tx = picked.filter(x => x.kind === 't').map(x => x.text).join('\n'), sl = picked.filter(x => x.kind === 's').map(x => x.text).join('\n');
  const partial = picked.length < all.length ? ' (the passages most related to the question)' : '';
  return `${head}${overview}\n\nTRANSCRIPT${partial}:\n${tx || '(none)'}${sl ? `\n\nSLIDES${partial}:\n${sl}` : ''}`;
}
// Returns true once the question is on its way (so the box can be cleared)
function askQuestion(question) {
  const L = current(); question = String(question || '').trim();
  if (!L || !question || !instance.active) return false;
  if (gen) { toast(gen.lectureId === L.id ? 'Wait for the current answer or notes to finish.' : 'Already working on another lecture. Wait for it to finish.'); return false; }
  if (!L.segments.length && !L.notes.length && !L.slides) { toast('Nothing to ask about yet. Record the lecture, add notes or attach slides first.'); return false; }
  const provider = settings.provider, prof = profile(), P = prov();
  if (!P.local && !prof.apiKey) { toast(`Add your ${P.name} API key in Settings first.`); openSettings(); return false; }
  if (!prof.model) { toast('Pick a model in Settings first.'); openSettings(); return false; }
  runAsk(L, question, provider, prof, P);
  return true;
}
async function runAsk(L, question, provider, prof, P) {
  // Earlier questions that got an answer, as user/assistant pairs (a failed question has no answer and is left out)
  const pairs = [], c = L.chat || [];
  for (let i = 0; i + 1 < c.length; i++) if (c[i].role === 'user' && c[i + 1].role === 'assistant') pairs.push(c[i], c[++i]);
  const history = pairs.slice(-6);
  (L.chat ||= []).push({ role: 'user', text: question, at: Date.now() }); scheduleSave(L);
  const g = gen = { controller: new AbortController(), lectureId: L.id, style: 'ask', status: '', statusErr: false, preview: '' };
  const here = () => state.currentId === L.id && state.tab === 'ask';
  const status = (msg, err = false) => { g.status = msg; g.statusErr = err; if (state.currentId === L.id) paintGenStatus(msg, err); };
  let frame = 0;
  const paintPending = () => { frame ||= requestAnimationFrame(() => { frame = 0; const el = here() && gen === g && $('#studyOut .msg.pending'); if (el) { el.innerHTML = g.preview ? linkTimes(renderMd(g.preview)) : '<span class="muted">Thinking…</span>'; $('#studyOut').scrollTop = $('#studyOut').scrollHeight; } }); };
  renderStudy();
  const budget = P.local ? Math.max(12000, prof.chunkChars * 3) : provider === 'groq' ? 40000 : 300000;
  const system = ASK_SYSTEM + '\n\n' + askContext(L, question + ' ' + history.filter(m => m.role === 'user').map(m => m.text).join(' '), budget);
  const messages = [{ role: 'system', content: system }, ...history.map(m => ({ role: m.role, content: m.text })), { role: 'user', content: question }];
  let final = ['', false];
  try {
    const r = await chat(messages, t => { g.preview = stripThink(t); paintPending(); }, g.controller.signal,
      { think: false, provider, prof, onWait: s => status(s ? `${P.name} asked us to slow down: waiting ${s}s` : '') });
    const text = stripThink(r.text);
    if (!text) throw new Error('No answer came back. Try again, or pick a different model in Settings.');
    if (!deleted.has(L.id)) L.chat.push({ role: 'assistant', text: text + (r.truncated ? '\n\n*(Cut off at the length limit.)*' : ''), at: Date.now() });
  } catch (e) {
    if (e.name === 'AbortError') { if (g.preview) L.chat.push({ role: 'assistant', text: g.preview + '\n\n*(Stopped.)*', at: Date.now() }); }
    else final = [e.message, true];
  } finally {
    if (gen === g) gen = null;
    scheduleSave(L);
    if (state.currentId === L.id) { renderStudy(); paintGenStatus(...final); }
    else renderStudyHead(); // the lecture on screen can use Generate again
  }
}
function renderAsk(L) {
  const out = $('#studyOut'), busy = gen && gen.lectureId === L.id && gen.style === 'ask';
  const msgs = L.chat || [];
  let html = msgs.map(m => `<div class="msg ${m.role}">${m.role === 'user' ? esc(m.text) : linkTimes(renderMd(m.text))}</div>`).join('');
  if (busy) html += `<div class="msg assistant pending">${gen.preview ? linkTimes(renderMd(gen.preview)) : '<span class="muted">Thinking…</span>'}</div>`;
  if (!msgs.length && !busy) {
    const sugg = ['What were the main points?', 'What should I study for the exam?', 'Explain what I marked as confusing.', 'Were any assignments or deadlines mentioned?'];
    html = `<div class="hint">Ask anything about this lecture. Answers point to the moment it came up, like [12:31]: click a time to jump there${(L.audio || []).length ? ' and hear it' : ''}.${L.slides ? ' The attached slides are used too.' : ''}
      <div class="chips">${sugg.map(s => `<button type="button" data-ask="${esc(s)}">${esc(s)}</button>`).join('')}</div></div>`;
  }
  out.innerHTML = html;
  out.scrollTop = out.scrollHeight;
}

/* ---------- Search highlights ---------- */
const reEsc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function markHits(text) {
  if (!state.query) return esc(text);
  return String(text).split(new RegExp(`(${reEsc(state.query)})`, 'gi')).map((part, i) => i % 2 ? `<mark>${esc(part)}</mark>` : esc(part)).join('');
}

/* ---------- Exports ---------- */
function ankiExport(L) {
  const cards = parseCards(L.extras?.flashcards?.text || '');
  if (!cards.length) { toast('No flashcards to export yet.'); return; }
  const tag = (L.course || 'Lecture').replace(/\s+/g, '_').replace(/[^\w-]/g, '') || 'Lecture';
  const clean = s => s.replace(/[\t\r\n]+/g, ' ').trim();
  const body = ['#separator:tab', '#html:false', '#tags column:3', ...cards.map(c => `${clean(c.q)}\t${clean(c.a)}\t${tag}`)].join('\n');
  download(`${L.course || 'Lecture'} - ${L.title} - flashcards (Anki).txt`, body, 'text/plain');
}
function printStudy(L, style) {
  const o = getOut(L, style); if (!o) return;
  $('#printHead').innerHTML = `<h1>${esc(L.title)}</h1><p>${esc([STYLES[style].label, L.course, prettyDate(L.date)].filter(Boolean).join(', '))}</p>`;
  const details = [...document.querySelectorAll('#studyOut details')], wasOpen = details.map(d => d.open);
  details.forEach(d => { d.open = true; });
  document.body.classList.add('printing');
  const done = () => { document.body.classList.remove('printing'); details.forEach((d, i) => { d.open = wasOpen[i]; }); window.removeEventListener('afterprint', done); };
  window.addEventListener('afterprint', done);
  window.print();
  setTimeout(done, 1000); // some browsers return from print() before 'afterprint'
}

/* ---------- Markdown (safe: escapes everything first) ---------- */
function renderMd(src) {
  const inline = s => s
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*\w])\*([^*\s][^*]*?)\*(?!\*)/g, '$1<em>$2</em>')
    .replace(/(^|[^_\w])_([^_\s][^_]*?)_(?!\w)/g, '$1<em>$2</em>');
  let html = '', list = null, code = false, para = [];
  const flushP = () => { if (para.length) { html += `<p>${inline(para.join(' '))}</p>`; para = []; } };
  const closeList = () => { if (list) { html += `</${list}>`; list = null; } };
  const isRow = l => /^\s*\|.*\|\s*$/.test(l);
  const isSep = l => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(l);
  const cells = l => l.trim().replace(/^\||\|$/g, '').split('|').map(c => inline(c.trim()));
  const lines = esc(src).split('\n');
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    if (raw.trim().startsWith('```')) { flushP(); closeList(); html += code ? '</code></pre>' : '<pre><code>'; code = !code; continue; }
    if (code) { html += raw + '\n'; continue; }
    const line = raw.trimEnd(); let m;
    if (!line.trim()) { flushP(); closeList(); continue; }
    if (isRow(line) && i + 1 < lines.length && isSep(lines[i + 1])) { // a table
      flushP(); closeList();
      html += '<table><thead><tr>' + cells(line).map(c => `<th>${c}</th>`).join('') + '</tr></thead><tbody>';
      for (i += 2; i < lines.length && isRow(lines[i]); i++) html += '<tr>' + cells(lines[i]).map(c => `<td>${c}</td>`).join('') + '</tr>';
      i--; html += '</tbody></table>';
      continue;
    }
    if ((m = line.match(/^\s*(#{1,6})\s+(.*)$/))) { flushP(); closeList(); const n = Math.min(m[1].length + 1, 6); html += `<h${n}>${inline(m[2])}</h${n}>`; continue; }
    if (/^\s*([-*_])\s*\1\s*\1[\s\1]*$/.test(line)) { flushP(); closeList(); html += '<hr>'; continue; }
    if ((m = line.match(/^(\s*)([-*+]|\d+[.)])\s+(.*)$/))) {
      flushP();
      const type = /\d/.test(m[2]) ? 'ol' : 'ul';
      if (list !== type) { closeList(); html += `<${type}>`; list = type; }
      const depth = Math.floor(m[1].replace(/\t/g, '  ').length / 2);
      html += `<li${depth ? ` style="margin-left:${depth * 1.2}em"` : ''}>${inline(m[3])}</li>`;
      continue;
    }
    if ((m = line.match(/^\s*&gt;\s?(.*)$/))) { flushP(); closeList(); html += `<blockquote>${inline(m[1])}</blockquote>`; continue; }
    if (/^\s*[A-Ha-h][.)]\s+\S/.test(line)) { flushP(); closeList(); html += `<div class="opt">${inline(line.trim())}</div>`; continue; } // answer options like "B) Cytoplasm"
    closeList(); para.push(line.trim());
  }
  flushP(); closeList(); if (code) html += '</code></pre>';
  return html;
}

/* ---------- Export ---------- */
function lectureMarkdown(L) {
  const out = [`# ${L.title}`, '', [L.course || 'No course', prettyDate(L.date), fmt(L.durationMs || 0)].filter(Boolean).join(', '), ''];
  if (L.studyNotes) out.push('## Study notes', '', L.studyNotes.replace(/^##/gm, '###'), '');
  if (L.extras?.cheatsheet) out.push('## Cheat sheet', '', L.extras.cheatsheet.text.replace(/^##/gm, '###'), '');
  if (L.extras?.flashcards) {
    const cards = parseCards(L.extras.flashcards.text);
    out.push('## Flashcards', '', ...(cards.length ? cards.map(c => `- **Q:** ${c.q}\n  **A:** ${c.a}`) : [L.extras.flashcards.text]), '');
  }
  if (L.extras?.exam) out.push('## Practice exam', '', L.extras.exam.text.replace(/^##/gm, '###'), '');
  if ((L.chat || []).length) out.push('## Questions and answers', '', ...L.chat.map(m => m.role === 'user' ? `**Q: ${m.text}**\n` : `${m.text}\n`), '');
  if (L.slides) out.push(`*Slides attached: ${L.slides.name} (${L.slides.pages.length} pages)*`, '');
  if (L.notes.length) {
    out.push('## My notes', '');
    for (const n of [...L.notes].sort((a, b) => a.t - b.t)) {
      const tag = n.kind === 'important' ? '**Important** ' : n.kind === 'confused' ? '**Confused** ' : '';
      out.push(`- [${fmt(n.t)}] ${tag}${n.text}`.trimEnd());
    }
    out.push('');
  }
  out.push('## Transcript', '');
  for (const line of lectureLines({ ...L, notes: [] })) out.push(line, '');
  return out.join('\n');
}
function download(name, text, type = 'text/markdown') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name.replace(/[\\/:*?"<>|\x00-\x1f]+/g, '-').slice(0, 180);
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

/* ---------- Rendering ---------- */
function timelineItems(L) {
  return [
    ...L.segments.map((s, i) => ({ type: 'seg', t: s.t, text: s.text, i })),
    ...L.notes.map(n => ({ type: 'note', ...n })),
  ].sort((a, b) => a.t - b.t || (a.type === 'seg' ? -1 : 1));
}

function matches(L, q) {
  if (!q) return true;
  q = q.toLowerCase();
  return [L.title, L.course, L.studyNotes, ...L.segments.map(s => s.text), ...L.notes.map(n => n.text),
    ...Object.values(L.extras || {}).map(x => x.text), ...(L.slides?.pages || []), ...(L.chat || []).map(m => m.text)]
    .some(s => (s || '').toLowerCase().includes(q));
}

const sidebarMeta = L => `<span>${esc(prettyDate(L.date))}</span><span>${L.studyNotes ? '<span class="ready" title="Study notes ready">✓ notes</span>&ensp;' : ''}${fmt(L.durationMs || 0)}</span>`;
function updateSidebarItem(L) { // just the small line under the title, so clicks in the sidebar are never interrupted
  const el = document.querySelector(`.lec-item[data-id="${CSS.escape(L.id)}"] .s`);
  if (el) el.innerHTML = sidebarMeta(L);
}
function renderSidebar() {
  const list = $('#lectureList');
  const shown = state.lectures.filter(L => matches(L, state.query))
    .sort((a, b) => (b.date || '').localeCompare(a.date || '') || b.createdAt - a.createdAt);
  const groups = new Map();
  for (const L of shown) { const c = L.course || 'No course'; if (!groups.has(c)) groups.set(c, []); groups.get(c).push(L); }
  if (!shown.length) {
    list.innerHTML = `<div class="hint" style="padding:8px 6px">${state.query ? 'No lectures match.' : 'No lectures yet.'}</div>`;
  } else {
    list.innerHTML = [...groups].sort((a, b) => a[0].localeCompare(b[0])).map(([course, ls]) => `
      <div class="course-group"><div class="course-name">${esc(course)}</div>
      ${ls.map(L => `<button class="lec-item${L.id === state.currentId ? ' active' : ''}" data-id="${esc(L.id)}">
        <span class="t">${recHere(L) ? '<span class="dot"></span>' : ''}${esc(L.title || 'Untitled')}</span>
        <span class="s">${sidebarMeta(L)}</span>
      </button>`).join('')}</div>`).join('');
  }
  renderBackupNudge();
  const courses = [...new Set(state.lectures.map(L => L.course).filter(Boolean))].sort();
  $('#courseList').innerHTML = courses.map(c => `<option value="${esc(c)}">`).join('');
}

const ICON = `<svg class="icon" viewBox="0 0 32 32" aria-hidden="true"><rect x="4" y="2.5" width="24" height="27" rx="3" fill="var(--paper)" stroke="var(--pen)" stroke-width="2"/><path d="M8 11h16M8 16h16M8 21h16M8 26h10" stroke="var(--pen)" stroke-opacity=".35" stroke-width="1.5"/><path d="M11.5 3.5v25" stroke="var(--margin)" stroke-width="2"/></svg>`;
const NAV = `<button type="button" class="navbtn" data-nav aria-label="Show your lectures" title="Your lectures"><svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true" style="display:block"><path d="M2 4.5h14M2 9h14M2 13.5h14" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg></button>`;
const MORE = `<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" style="display:block"><circle cx="3" cy="8" r="1.6" fill="currentColor"/><circle cx="8" cy="8" r="1.6" fill="currentColor"/><circle cx="13" cy="8" r="1.6" fill="currentColor"/></svg>`;
const phone = () => matchMedia('(max-width: 680px)').matches;
state.view = 'transcript'; // on a phone, one column at a time

function setupHtml() {
  const cloud = !PROVIDERS[settings.provider].local, whisperOn = settings.engine === 'whisper' || !SR;
  return `<form class="setup" id="setupForm">
    <h1>Set up Lecture Notes</h1>
    <p>Two choices before your first lecture. You can change either one later in Settings.</p>
    <p>Your lectures are saved only in this browser, so clearing its browsing data deletes them. Download a backup now and then (Settings → Download backup).</p>
    <p>Before recording a class, check that your school and lecturer allow it. Many require permission.</p>
    <ol>
      <li><div><h2>How should lectures be transcribed?</h2>
        <label class="choice"><input type="radio" name="engine" value="browser"${whisperOn ? '' : ' checked'}${SR ? '' : ' disabled'}><b>The browser's speech service</b>
          <small>${SR ? 'Words appear almost instantly. Needs internet: Chrome sends the audio to Google, and Edge to Microsoft.' : 'Not available in this browser. It needs Chrome or Edge.'}</small></label>
        <label class="choice"><input type="radio" name="engine" value="whisper"${whisperOn ? ' checked' : ''}><b>Whisper, on this computer</b>
          <small>Private, and works offline after a one-time download. Best on a computer with a graphics card.</small></label>
      </div></li>
      <li><div><h2>Who should write your study notes?</h2>
        <label class="choice"><input type="radio" name="where" value="local"${cloud ? '' : ' checked'}><b>A model on this computer</b>
          <small>Free and private, using Ollama or LM Studio. Needs a fairly recent computer, and is quickest with a graphics card.</small></label>
        <label class="choice"><input type="radio" name="where" value="cloud"${cloud ? ' checked' : ''}><b>A cloud service, with your own API key</b>
          <small>Claude, OpenAI, Gemini, OpenRouter or Groq. Fast on any computer. The lecture is sent to that service when you make notes.</small></label>
      </div></li>
    </ol>
    <div class="foot"><button class="primary" type="submit">Continue</button><small>Next, Settings opens so you can connect and test it.</small><button type="button" class="ghost" id="setupSkip" style="margin-left:auto">Skip for now</button></div>
  </form>`;
}
function finishSetup() { firstRun = false; saveSettings(); renderMain(); }
function wireSetup() {
  $('#setupForm').onsubmit = e => {
    e.preventDefault();
    const f = new FormData(e.target), cloud = f.get('where') === 'cloud';
    settings.engine = f.get('engine') === 'whisper' ? 'whisper' : 'browser';
    if (cloud === !!PROVIDERS[settings.provider].local) settings.provider = cloud ? 'anthropic' : 'ollama';
    finishSetup();
    openSettings();
    $('#sProvider').scrollIntoView({ block: 'center' }); $('#sProvider').focus();
  };
  $('#setupSkip').onclick = finishSetup;
}

function setView(v) {
  const tl = $('#timeline');
  if (tl && state.view === 'transcript' && v !== 'transcript' && tl.offsetParent) state.tlScroll = tl.scrollTop; // remember where you were reading
  state.view = v;
  const cols = $('#main .cols'); if (!cols) return;
  cols.dataset.view = v;
  document.querySelectorAll('.viewswitch [data-view]').forEach(b => { const on = b.dataset.view === v; b.classList.toggle('on', on); b.setAttribute('aria-selected', on); });
  if (v === 'transcript' && tl) tl.scrollTop = recHere(current()) || state.tlScroll == null ? tl.scrollHeight : state.tlScroll;
}

/* The "more" menu next to the title */
function openMenu(L) {
  const m = $('#moreMenu');
  const canRetx = (L.audio || []).length > 0 && !recHere(L) && !(tjob && tjob.lectureId === L.id) && !livePendingFor(L.id);
  m.innerHTML = `${L.slides ? '' : '<button type="button" role="menuitem" data-act="slides" class="phone-only">Attach slides (PDF)…</button>'}
    <button type="button" role="menuitem" data-act="export">Export as Markdown (.md)</button>
    ${canRetx ? '<button type="button" role="menuitem" data-act="retx" title="Make a new transcript from the saved audio with Whisper, privately on this computer">Transcribe again from the audio</button>' : ''}
    <hr><button type="button" role="menuitem" data-act="delete" class="danger">Delete lecture</button>`;
  m.hidden = false; $('#moreBtn').setAttribute('aria-expanded', 'true');
  [...m.querySelectorAll('button')].find(b => b.offsetParent)?.focus();
}
function closeMenu(refocus) {
  const m = $('#moreMenu'); if (!m || m.hidden) return;
  m.hidden = true; $('#moreBtn').setAttribute('aria-expanded', 'false');
  if (refocus) $('#moreBtn').focus();
}
function retranscribe(L) {
  if (gen?.lectureId === L.id) { toast('Wait for the study notes to finish first.'); return; }
  if (L.segments.length && !confirm('Make a new transcript from the saved audio with Whisper? When it finishes, it replaces the current transcript (your notes and flags stay). This runs on this computer and can take a while.')) return;
  transcribeAudio(L, { fresh: !L.segments.length });
}

/* Column divider: drag, arrow keys, or double-click to reset */
let split = 53;
try { split = Math.min(75, Math.max(25, +localStorage.getItem('lecture-notes-split') || 53)); } catch {}
document.documentElement.style.setProperty('--split', split + '%');
function setSplit(pct, keep) {
  split = Math.min(75, Math.max(25, pct));
  document.documentElement.style.setProperty('--split', split + '%');
  $('#divider')?.setAttribute('aria-valuenow', Math.round(split));
  if (keep) try { localStorage.setItem('lecture-notes-split', String(Math.round(split * 10) / 10)); } catch {}
}
function wireDivider() {
  const d = $('#divider'), cols = d.parentElement;
  d.setAttribute('aria-valuemin', 25); d.setAttribute('aria-valuemax', 75); d.setAttribute('aria-valuenow', Math.round(split));
  d.onpointerdown = e => {
    if (e.button !== 0) return;
    e.preventDefault(); d.setPointerCapture(e.pointerId); d.classList.add('drag');
    const r = cols.getBoundingClientRect();
    let want = null, frame = 0;
    d.onpointermove = ev => { want = (ev.clientX - r.left) / r.width * 100; frame ||= requestAnimationFrame(() => { frame = 0; setSplit(want); }); };
    d.onpointerup = d.onpointercancel = () => { d.onpointermove = d.onpointerup = d.onpointercancel = null; d.classList.remove('drag'); if (want != null) setSplit(want, true); };
  };
  d.onkeydown = e => {
    const step = { ArrowLeft: -2, ArrowRight: 2, Home: -100, End: 100 }[e.key]; if (!step) return;
    e.preventDefault(); setSplit(split + step, true);
  };
  d.ondblclick = () => setSplit(53, true);
}

function renderMain() {
  const L = current(), main = $('#main');
  closeNav();
  if (!L) {
    const bar = `<div class="phonebar">${NAV}${ICON}Lecture Notes</div>`;
    if (firstRun) { main.innerHTML = bar + setupHtml(); wireSetup(); return; }
    main.innerHTML = bar + `<div class="empty"><h1>Ready for class</h1>
      <p>Start a new lecture and press record: the transcript writes itself while you listen. Type a note, or mark a moment as important or confusing, whenever you like.</p>
      <p>Afterwards, turn it into study notes, a cheat sheet, flashcards or a practice exam. Already have a recording? Choose <strong>Import a recording</strong>.</p>
      <p><button class="primary" id="emptyNew">+ New lecture</button></p></div>`;
    $('#emptyNew').onclick = newLecture;
    return;
  }
  main.innerHTML = `
    <header class="lec-head">
      ${NAV}
      <div class="title-wrap">
        <input id="lecTitle" class="title-input" aria-label="Lecture title" value="${esc(L.title)}">
        <div class="meta">
          <input id="lecCourse" list="courseList" placeholder="Course" aria-label="Course" value="${esc(L.course)}">
          <input id="lecDate" type="date" aria-label="Date" value="${esc(L.date)}">
        </div>
      </div>
      <div class="head-actions">
        <span id="slidesSlot"></span>
        <div class="menu-wrap">
          <button type="button" id="moreBtn" aria-label="More actions" title="More actions" aria-haspopup="menu" aria-expanded="false">${MORE}</button>
          <div class="menu" id="moreMenu" role="menu" hidden></div>
        </div>
      </div>
    </header>
    <div class="recbar" id="recbar"></div>
    <div class="viewswitch" role="tablist" aria-label="Show">
      <button type="button" role="tab" data-view="transcript">Transcript</button><button type="button" role="tab" data-view="study">Study</button>
    </div>
    <div class="cols" data-view="${state.view}">
      <section class="col" aria-label="Transcript and your notes">
        <div id="timeline"></div>
        <div class="notebar">
          <input id="noteInput" placeholder="Type a note, press Enter" aria-label="Note">
          <button class="mark-imp" data-kind="important" title="Mark this moment important (Alt+1)">★ Important</button>
          <button class="mark-conf" data-kind="confused" title="Mark this moment confusing (Alt+2)">? Confused</button>
          <div class="keys"><kbd>Enter</kbd> adds a note, stamped with the moment you started typing. <kbd>Alt</kbd>+<kbd>1</kbd> marks important and <kbd>Alt</kbd>+<kbd>2</kbd> confusing (Option on a Mac); anything typed in the box goes with the mark.</div>
        </div>
      </section>
      <div class="divider" id="divider" role="separator" aria-orientation="vertical" aria-label="Resize the columns" title="Drag to resize. Double-click to reset." tabindex="0"></div>
      <section class="col" aria-label="Study tools">
        <div class="tabs" id="studyTabs" role="tablist" aria-label="Study tools"></div>
        <div class="col-head" id="studyHead"></div>
        <div id="genStatus" role="status"></div>
        <div id="printHead"></div>
        <div id="studyOut" class="md"></div>
        <form id="askForm" class="askbar" hidden><input id="askInput" placeholder="Ask about this lecture…" aria-label="Your question" autocomplete="off"><button class="primary" type="submit">Ask</button></form>
      </section>
    </div>`;

  $('#lecTitle').oninput = e => { L.title = e.target.value; scheduleSave(L); renderSidebarSoon(); };
  $('#lecCourse').oninput = e => { L.course = e.target.value.trim(); settings.lastCourse = L.course; saveSettings(); scheduleSave(L); renderSidebarSoon(); };
  $('#lecDate').onchange = e => { L.date = e.target.value; scheduleSave(L); renderSidebar(); };
  $('#moreBtn').onclick = () => $('#moreMenu').hidden ? openMenu(L) : closeMenu();
  $('#moreMenu').addEventListener('click', e => {
    const b = e.target.closest('[data-act]'); if (!b) return;
    closeMenu();
    if (b.dataset.act === 'export') download(`${L.course || 'Lecture'} - ${L.date || 'undated'} - ${L.title}.md`, lectureMarkdown(L));
    if (b.dataset.act === 'retx') retranscribe(L);
    if (b.dataset.act === 'slides') $('#slidesFile').click();
    if (b.dataset.act === 'delete') deleteLecture(L);
  });
  $('#moreMenu').addEventListener('keydown', e => {
    const items = [...$('#moreMenu').querySelectorAll('button')].filter(b => b.offsetParent), i = items.indexOf(document.activeElement);
    const to = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: items.length - 1 }[e.key];
    if (to !== undefined) { e.preventDefault(); items[(to + items.length) % items.length].focus(); }
    if (e.key === 'Tab') closeMenu();
  });
  main.querySelector('.viewswitch').addEventListener('click', e => { const b = e.target.closest('[data-view]'); if (b) setView(b.dataset.view); });
  setView(state.view);
  wireDivider();
  const ni = $('#noteInput');
  ni.addEventListener('input', () => { if (!ni.value) noteStartT = null; else if (noteStartT == null) noteStartT = nowIn(L); });
  ni.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); addNote('note'); } });
  main.querySelectorAll('.notebar [data-kind]').forEach(b => b.onclick = () => addNote(b.dataset.kind));

  const tl = $('#timeline');
  tl.addEventListener('click', e => {
    const ts = e.target.closest('button.ts');
    if (ts) { playAt(L, Math.max(0, +ts.dataset.t - 1500)); return; }
    const x = e.target.closest('.x'); if (!x) return;
    L.notes = L.notes.filter(n => n.id !== x.dataset.id); scheduleSave(L); renderTimeline();
  });
  tl.addEventListener('focusout', e => {
    const tx = e.target.closest('.tx[data-i]'); if (!tx) return;
    const i = +tx.dataset.i, text = tx.textContent.replace(/\s+/g, ' ').trim();
    if (recHere(L) || !L.segments[i] || L.segments[i].text === text) return;
    if (text) L.segments[i].text = text; else L.segments.splice(i, 1);
    scheduleSave(L); renderTimeline();
  });
  tl.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.matches('.tx')) { e.preventDefault(); e.target.blur(); } });

  $('#studyTabs').addEventListener('click', e => {
    const b = e.target.closest('[data-tab]'); if (!b || b.dataset.tab === state.tab) return;
    state.tab = b.dataset.tab;
    paintGenStatus(gen && gen.lectureId === L.id ? gen.status : '', gen && gen.lectureId === L.id && gen.statusErr);
    renderStudy();
    // the tabs were redrawn: keep keyboard focus on the chosen one (Ask goes straight to its box)
    if (state.tab === 'ask') $('#askInput').focus(); else $(`#studyTabs [data-tab="${state.tab}"]`)?.focus();
  });
  $('#studyTabs').addEventListener('keydown', e => { // arrow keys move between tabs
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (!step) return;
    const i = (TABS.indexOf(state.tab) + step + TABS.length) % TABS.length;
    $(`#studyTabs [data-tab="${TABS[i]}"]`).click(); $(`#studyTabs [data-tab="${TABS[i]}"]`)?.focus();
  });
  $('#studyOut').addEventListener('click', e => {
    const t = e.target.closest('.tlink'); if (t) { jumpTo(L, +t.dataset.t); return; }
    const card = e.target.closest('.card'); if (card) { card.classList.toggle('open'); card.setAttribute('aria-expanded', card.classList.contains('open')); return; }
    const chip = e.target.closest('[data-ask]'); if (chip) askQuestion(chip.dataset.ask);
  });
  $('#askForm').addEventListener('submit', e => {
    e.preventDefault();
    const i = $('#askInput'), q = i.value.trim();
    if (askQuestion(q)) i.value = ''; // kept if it couldn't be sent, so nothing typed is lost
  });

  renderSlidesSlot(); renderRecbar(); renderTimeline(true); renderStudy();
  if (state.query) setTimeout(() => $('#timeline mark')?.scrollIntoView({ block: 'center' }), 0);
}

let sidebarSoon;
function renderSidebarSoon() { clearTimeout(sidebarSoon); sidebarSoon = setTimeout(renderSidebar, 250); }

function renderRecbar() {
  const bar = $('#recbar'), L = current(); if (!bar || !L) return;
  const here = recHere(L), elsewhere = rec.active && !here;
  let buttons;
  if (tjob && tjob.lectureId === L.id) {
    bar.innerHTML = `<button id="tjobStop">■ Stop transcribing</button><span id="tjob"></span>`;
    $('#tjobStop').onclick = () => tjob?.controller.abort();
    paintTjob();
    return;
  }
  if (elsewhere) buttons = `<button disabled>Recording another lecture</button><button id="goRec">Go to it</button>`;
  else if (!here) buttons = `<button class="rec" id="recBtn">● ${L.segments.length || L.notes.length ? 'Record more' : 'Start recording'}</button>`;
  else buttons = (rec.paused ? `<button class="rec" id="resumeBtn">● Resume</button>` : `<button id="pauseBtn">❚❚ Pause</button>`) + `<button id="stopBtn">■ Stop</button>`;
  const hasAudio = !here && (L.audio || []).length > 0, len = audioLength(L);
  const mine = player.L === L, playing = mine && !player.el.paused, T = mine ? player.T : 0;
  const playerHtml = hasAudio ? `<div class="player">
      <button id="playBtn">${playing ? '❚❚ Pause' : '▶ Play'}</button>
      <input type="range" id="seek" min="0" max="${Math.max(1, Math.round(len))}" step="500" value="${Math.round(T)}" aria-label="Position in the recording">
      <span id="ptime">${fmt(T)} / ${fmt(len)}</span>
      <select id="speed" aria-label="Playback speed">${[0.75, 1, 1.25, 1.5, 2].map(v => `<option value="${v}"${v === player.speed ? ' selected' : ''}>${v}×</option>`).join('')}</select>
    </div>` : '';
  bar.innerHTML = `${buttons}<span id="timer">${fmt(nowIn(L))}</span><span id="micStatus"></span>${playerHtml}`;
  if (hasAudio) {
    $('#playBtn').onclick = () => playing ? stopPlayer() : playAt(L, T);
    const seek = $('#seek');
    seek.oninput = () => { $('#ptime').textContent = `${fmt(+seek.value)} / ${fmt(len)}`; };
    seek.onchange = () => playAt(L, +seek.value);
    $('#speed').onchange = e => { player.speed = +e.target.value; player.el.playbackRate = player.speed; };
  }
  $('#recBtn') && ($('#recBtn').onclick = startRecording);
  if (tjob && $('#recBtn')) $('#recBtn').disabled = true;
  $('#pauseBtn') && ($('#pauseBtn').onclick = pauseRecording);
  $('#resumeBtn') && ($('#resumeBtn').onclick = resumeRecording);
  $('#stopBtn') && ($('#stopBtn').onclick = stopRecording);
  $('#goRec') && ($('#goRec').onclick = () => selectLecture(rec.lectureId));
  if (here) setMicStatus(rec.paused ? 'Paused' : rec.status || 'Starting…', !rec.paused && rec.statusWarn);
  // After Stop, live Whisper may still be catching up on the end of the lecture
  const left = !here ? livePendingFor(L.id) + (live.flushing && live.lectureId === L.id ? 1 : 0) : 0;
  if (left) bar.insertAdjacentHTML('beforeend', `<span class="warn-text" role="status">Whisper is finishing the end of the lecture (${left} piece${left === 1 ? '' : 's'} left). Keep this tab open.</span>`);
  if (!SR && !here && settings.engine !== 'whisper') bar.insertAdjacentHTML('beforeend', `<span class="warn-text">This browser has no built-in speech service. Use Chrome or Edge, or switch Settings → Transcription to Whisper.</span>`);
}

const LABEL = { important: 'Important', confused: 'Confusing', note: 'Note' };
const MARK = { important: '★', confused: '?' };
const stampFor = L => {
  const canPlay = !recHere(L) && (L.audio || []).length > 0;
  return t => canPlay ? `<button class="ts" data-t="${t}" title="Play from here">${fmt(t)}</button>` : `<span class="ts">${fmt(t)}</span>`;
};
function rowHtml(it, stamp, editable) {
  if (it.type === 'seg') return `<div class="seg" data-t="${it.t}"><span class="mg">${stamp(it.t)}</span><span class="tx" data-i="${it.i}" contenteditable="${editable}" spellcheck="${editable}">${markHits(it.text)}</span></div>`;
  const kind = KINDS.includes(it.kind) ? it.kind : 'note';
  const text = it.text ? markHits(it.text) : `Marked ${LABEL[kind].toLowerCase()}`;
  return `<div class="note ${kind}" data-t="${it.t}"><span class="mg">${stamp(it.t)}${MARK[kind] ? `<i class="mk" aria-hidden="true">${MARK[kind]}</i>` : ''}</span>`
    + `<span class="body">${it.text ? `<span class="sr">${LABEL[kind]}: </span>` : ''}<span class="nt${it.text ? '' : ' bare'}">${text}</span></span>`
    + `<button class="x" data-id="${esc(it.id)}" title="Delete note" aria-label="Delete note">×</button></div>`;
}
function renderTimeline(forceBottom = false) {
  const tl = $('#timeline'), L = current(); if (!tl || !L) return;
  const nearBottom = tl.scrollHeight - tl.scrollTop - tl.clientHeight < 120;
  const editable = !recHere(L), stamp = stampFor(L);
  player.lit = null; player.rows = null;
  const items = timelineItems(L);
  tl.innerHTML = (items.length ? items.map(it => rowHtml(it, stamp, editable)).join('')
    : `<div class="hint">${recHere(L) ? 'Listening… the transcript appears here as the lecturer speaks.' : tjob?.lectureId === L.id ? 'Transcribing… lines appear here as they are ready.' : 'Press record when the lecture starts. You can also type notes without recording.'}</div>`)
    + `<div class="seg interim" id="interim" hidden><span class="mg"><span class="ts"></span></span><span class="tx"></span></div>`;
  renderInterim();
  if (forceBottom || nearBottom) tl.scrollTop = tl.scrollHeight;
  if (player.L === L) paintPlayer();
}
// A new transcript line usually belongs at the very end: add just that row instead of redrawing everything
function appendSegment(L, i) {
  const tl = $('#timeline'), interim = $('#interim'), seg = L.segments[i];
  const last = interim?.previousElementSibling, lastT = last ? +last.dataset.t : NaN;
  if (!tl || !last || last.classList.contains('hint') || !(lastT < seg.t || (lastT === seg.t && last.classList.contains('seg')))) { renderTimeline(); return; }
  const nearBottom = tl.scrollHeight - tl.scrollTop - tl.clientHeight < 120;
  interim.insertAdjacentHTML('beforebegin', rowHtml({ type: 'seg', t: seg.t, text: seg.text, i }, stampFor(L), !recHere(L)));
  player.rows = null;
  if (nearBottom) tl.scrollTop = tl.scrollHeight;
}
function renderInterim() {
  const el = $('#interim'), L = current(); if (!el) return;
  const show = !!rec.interim && recHere(L);
  el.hidden = !show;
  if (show) {
    const tl = $('#timeline'), nearBottom = tl.scrollHeight - tl.scrollTop - tl.clientHeight < 120;
    el.querySelector('.ts').textContent = fmt(rec.interimStart ?? elapsed());
    el.querySelector('.tx').textContent = rec.interim;
    if (nearBottom) tl.scrollTop = tl.scrollHeight;
  }
}

function renderStudyHead() {
  const head = $('#studyHead'), L = current(); if (!head || !L) return;
  const tab = state.tab, busyHere = gen && gen.lectureId === L.id, busyThis = busyHere && gen.style === tab;
  $('#studyTabs').innerHTML = TABS.map(t => `<button type="button" role="tab" data-tab="${t}" class="${t === tab ? 'on' : ''}" aria-selected="${t === tab}">${t === 'ask' ? 'Ask' : STYLES[t].tab}</button>`).join('');
  $('#askForm').hidden = tab !== 'ask';
  if (tab === 'ask') {
    head.innerHTML = `<h2 class="sr">Ask about this lecture</h2><span class="push"></span>${busyThis ? '<button id="cancelGen">Stop</button>' : ''}${(L.chat || []).length && !busyThis ? '<button id="clearChat" class="ghost">Clear chat</button>' : ''}`;
  } else {
    const o = getOut(L, tab), cards = tab === 'flashcards' && o ? parseCards(o.text).length : 0;
    head.innerHTML = `<h2 class="sr">${STYLES[tab].label}</h2>
      ${busyThis ? `<button id="cancelGen">Stop</button>` : `<button class="${o ? '' : 'primary'}" id="genBtn" ${gen ? `disabled title="${busyHere ? 'Already working on this lecture' : 'Already working on another lecture'}"` : ''}>${o ? 'Regenerate' : 'Generate'}</button>`}
      ${o && !busyThis ? `<span class="push"></span>${cards ? '<button id="allCards">Show answers</button><button id="ankiBtn" title="Download the cards for the Anki flashcard app">Anki</button>' : ''}<button id="copyStudy">Copy</button><button id="printStudy" title="Print, or save as a PDF">Print / PDF</button>` : ''}`;
  }
  $('#genBtn') && ($('#genBtn').onclick = () => generateOutput(tab));
  $('#cancelGen') && ($('#cancelGen').onclick = () => gen?.controller.abort());
  $('#clearChat') && ($('#clearChat').onclick = () => { if (confirm('Clear all questions and answers for this lecture?')) { L.chat = []; scheduleSave(L); renderStudy(); } });
  $('#copyStudy') && ($('#copyStudy').onclick = async () => {
    try { await navigator.clipboard.writeText(getOut(L, tab).text); toast(`Copied the ${STYLES[tab].label.toLowerCase()}`); } catch { toast('Copy failed'); }
  });
  $('#printStudy') && ($('#printStudy').onclick = () => printStudy(L, tab));
  $('#ankiBtn') && ($('#ankiBtn').onclick = () => ankiExport(L));
  $('#allCards') && ($('#allCards').onclick = e => { const c = $('#studyOut .cards'); if (!c) return; c.classList.toggle('all'); e.target.textContent = c.classList.contains('all') ? 'Hide answers' : 'Show answers'; });
}
function renderStudy() {
  const L = current(), out = $('#studyOut'); if (!out || !L) return;
  renderStudyHead();
  const tab = state.tab, mine = gen && gen.lectureId === L.id;
  if (mine) paintGenStatus(gen.status, gen.statusErr);
  if (tab === 'ask') { renderAsk(L); return; }
  if (mine && gen.style === tab) { out.innerHTML = gen.preview ? styleHtml(tab, gen.preview) : ''; return; }
  const o = getOut(L, tab), ready = profile().model && (prov().local || profile().apiKey);
  out.innerHTML = o
    ? styleHtml(tab, o.text) + `<div class="study-meta">Made with ${esc(o.model || 'a model')} on ${new Date(o.at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}</div>`
    : `<div class="hint">${tab === 'notes'
        ? `After the lecture, press <strong>Generate</strong>. ${esc(prov().local ? 'The model' : prov().name)} turns the transcript and your marks into a summary, key terms, explanations for anything you marked confusing, and practice questions.`
        : `${STYLE_HINT[tab]} Press <strong>Generate</strong>.`}${L.slides ? ' Your attached slides are used too.' : ''}${ready ? '' : '<br><br>First open <strong>Settings</strong> and choose where notes are made.'}</div>`;
}

/* ---------- Actions ---------- */
function selectLecture(id) {
  if (player.L && player.L.id !== id) stopPlayer();
  state.currentId = id; noteStartT = null; state.tlScroll = null;
  try { localStorage.setItem('lecture-notes-current', id || ''); } catch {}
  renderSidebar(); renderMain();
}
async function newLecture() {
  if (!instance.active) return;
  const course = settings.lastCourse || '';
  const sameDay = state.lectures.filter(l => l.date === today() && l.course === course).length;
  const L = {
    id: uid(), createdAt: Date.now(), updatedAt: Date.now(), date: today(), course,
    title: `${course ? course + ' ' : ''}Lecture, ${prettyDate(today())}${sameDay ? ` (${sameDay + 1})` : ''}`,
    durationMs: 0, segments: [], notes: [], studyNotes: '', studyModel: '', studyAt: 0, audio: [],
  };
  state.lectures.push(L); await saveNow(L);
  state.query = ''; $('#search').value = '';
  selectLecture(L.id);
  $('#lecTitle').select();
}
async function deleteLecture(L) {
  if (recHere(L)) { toast('Stop recording before deleting this lecture.'); return; }
  if (gen && gen.lectureId === L.id) { toast('Stop making study notes before deleting this lecture.'); return; }
  if (tjob && tjob.lectureId === L.id) { toast('Stop the transcription before deleting this lecture.'); return; }
  if (!confirm(`Delete "${L.title}"? Its transcript, notes, study notes and audio will be gone for good.`)) return;
  deleted.add(L.id);
  const p = saveTimers.get(L.id); if (p) { clearTimeout(p.timer); saveTimers.delete(L.id); }
  try { await DB.del(L.id); } catch (e) { deleted.delete(L.id); toast('Could not delete: ' + e.message); return; }
  if (player.L === L) { stopPlayer(); player.L = null; player.idx = -1; }
  DB.audioDel(L.id + '|').catch(() => {});
  state.lectures = state.lectures.filter(l => l.id !== L.id);
  selectLecture(null);
}

/* ---------- Settings ---------- */
// While the dialog is open, edits live in a draft so switching providers back and forth keeps what you typed
let draft = null, shownProvider = null, modelsReq = 0;
function readFields() {
  if (!shownProvider) return;
  draft[shownProvider] = { baseUrl: $('#sBase').value.trim(), model: $('#sModel').value.trim(), apiKey: $('#sKey').value.trim(), chunkChars: $('#sChunk').value };
}
function showProvider(provider) {
  const P = PROVIDERS[provider], prof = profileOf(provider, draft);
  shownProvider = provider;
  $('#sProvider').value = provider;
  $('#providerHelp').innerHTML = P.help;
  $('#baseField').hidden = !P.local;
  $('#sBase').value = prof.baseUrl; $('#sBase').placeholder = P.base;
  $('#keyOptional').hidden = !P.local;
  $('#sKey').value = prof.apiKey;
  $('#sKey').placeholder = P.local ? 'Usually blank' : 'Paste your key here';
  $('#keyHelp').innerHTML = P.local ? 'Only if your server asks for one.'
    : `Get one at <a href="${P.keyUrl}" target="_blank" rel="noopener">${new URL(P.keyUrl).hostname}</a>. ${KEY_NOTE} ${esc(P.name)}.`;
  $('#sModel').value = prof.model; $('#sModel').placeholder = P.model || 'Press Test connection to see your models';
  $('#sChunk').value = prof.chunkChars;
  $('#modelList').innerHTML = '';
  $('#testResult').textContent = ''; $('#testResult').className = '';
  paintPrivacy();
  if (P.local || prof.apiKey) refreshModels(true);
}
function paintEngine() {
  const w = $('#sEngine').value === 'whisper';
  $('#engineHelp').innerHTML = w
    ? 'The audio never leaves this computer, and transcription works without internet once the model has downloaded (the first time you use it). Runs best on a computer with a graphics card; on older laptops pick the fastest model.'
    : 'Words appear almost instantly. Your browser sends the audio to its speech service (Chrome to Google, Edge to Microsoft).';
  paintPrivacy();
}
function paintPrivacy() {
  const P = PROVIDERS[shownProvider || settings.provider], w = $('#sEngine').value === 'whisper';
  $('#privacyBox').innerHTML = '<strong>Privacy:</strong> '
    + (w ? 'live transcription runs on this computer with Whisper, so your audio stays here.' : 'live transcription uses your browser\'s speech service (Chrome sends audio to Google, Edge to Microsoft).')
    + ' ' + (P.local
      ? 'Study notes are made by the model on your own computer (or the server you entered), so the lecture doesn\'t leave it.'
      : `Study notes are made by <strong>${esc(P.name)}</strong>: the lecture's transcript and your notes are sent to ${esc(P.name)} when you press Generate, under its privacy terms.`)
    + ' Your lectures and audio are saved only in this browser.';
}
$('#sEngine').onchange = paintEngine;
function openSettings() {
  if (!instance.active) return;
  draft = JSON.parse(JSON.stringify(settings.profiles)); shownProvider = null;
  $('#sLang').value = settings.lang;
  $('#sEngine').value = settings.engine; $('#sWhisper').value = settings.whisperModel; $('#sSaveAudio').checked = settings.saveAudio !== false;
  showProvider(settings.provider);
  paintEngine();
  const t = $(`#settingsForm input[name="theme"][value="${settings.theme}"]`); if (t) t.checked = true;
  $('#appVersion').textContent = `Lecture Notes ${APP_VERSION}`;
  paintLastBackup();
  $('#settings').showModal();
}
$('#sProvider').onchange = () => { readFields(); showProvider($('#sProvider').value); };
async function refreshModels(quiet) {
  const provider = shownProvider, P = PROVIDERS[provider], r = $('#testResult'), req = ++modelsReq;
  const base = normalizeBase($('#sBase').value, provider), key = $('#sKey').value.trim();
  if (!P.local && !key) { if (!quiet) { r.textContent = `Paste your ${P.name} API key first.`; r.className = 'err'; } return; }
  if (!quiet) { r.textContent = 'Checking…'; r.className = ''; }
  try {
    const models = await listModels(provider, base, key);
    if (req !== modelsReq || provider !== shownProvider) return; // the user switched providers meanwhile
    $('#modelList').innerHTML = models.map(m => `<option value="${esc(m)}">`).join('');
    const typed = $('#sModel').value.trim();
    if (!typed && models.length) $('#sModel').value = models[0];
    const empty = P.api === 'ollama' ? 'Connected, but Ollama has no models yet. Download one first, for example: ollama pull qwen3:8b' : 'Connected, but the server lists no models. Load or download one first.';
    let msg = models.length ? `Connected. ${models.length} model${models.length === 1 ? '' : 's'} available: ${models.slice(0, 6).join(', ')}${models.length > 6 ? '…' : ''}` : empty;
    const missing = typed && models.length && !models.includes(typed) && !(provider === 'openrouter' && typed === 'openrouter/auto');
    if (missing) msg += ` Note: "${typed}" isn't one of them.`;
    r.textContent = msg; r.className = missing || !models.length ? 'err' : 'ok';
  } catch (e) {
    if (!quiet && req === modelsReq) { r.textContent = e.message; r.className = 'err'; }
  }
}
$('#testConn').onclick = () => refreshModels(false);
$('#cancelSettings').onclick = () => { applyTheme(settings.theme); $('#settings').close(); };
// Light or dark: previews as you click, kept only if you press Save
function applyTheme(t) {
  const root = document.documentElement;
  if (t === 'light' || t === 'dark') root.dataset.theme = t; else delete root.dataset.theme;
  for (const m of document.querySelectorAll('meta[name="theme-color"]')) {
    const dark = t === 'dark' || (t !== 'light' && m.media.includes('dark'));
    m.content = dark ? '#121519' : '#f0f2f5';
  }
}
applyTheme(settings.theme);
$('#settingsForm').addEventListener('change', e => { if (e.target.name === 'theme') applyTheme(e.target.value); });
// Esc fires 'cancel'; the 'close' event that follows can come late, so put the saved theme back on both
for (const ev of ['cancel', 'close']) $('#settings').addEventListener(ev, () => applyTheme(settings.theme));
$('#settingsForm').addEventListener('submit', e => {
  if (e.submitter && e.submitter.id !== 'saveSettings') return;
  readFields();
  const profiles = {};
  for (const k of Object.keys(draft)) if (isProvider(k)) profiles[k] = profileOf(k, draft);
  const model = $('#sWhisper').value;
  Object.assign(settings, { provider: shownProvider, profiles, lang: $('#sLang').value.trim() || 'en-US',
    engine: $('#sEngine').value, whisperModel: model, saveAudio: $('#sSaveAudio').checked,
    theme: $('#settingsForm input[name="theme"]:checked')?.value || 'system' });
  applyTheme(settings.theme);
  if (rec.active && rec.engine !== settings.engine) toast('The new transcription choice starts with your next recording.', 5000);
  saveSettings(); renderStudy(); toast('Settings saved');
});
/* Backups, and a gentle reminder in the sidebar: lectures live only in this browser */
function downloadBackup() {
  download(`lecture-notes-backup-${today()}.json`, JSON.stringify({ app: 'lecture-notes', version: 1, appVersion: APP_VERSION, lectures: state.lectures.map(({ audio, ...rest }) => rest) }, null, 1), 'application/json');
  settings.lastBackupAt = Date.now(); saveSettings();
  renderBackupNudge(); paintLastBackup();
  toast('Backup downloaded. Keep it somewhere safe, like a cloud drive.');
}
function ago(t) {
  const days = Math.floor((Date.now() - t) / 864e5);
  return days < 1 ? 'today' : days === 1 ? 'yesterday' : days < 14 ? `${days} days ago` : `${Math.floor(days / 7)} weeks ago`;
}
function paintLastBackup() { const el = $('#lastBackup'); if (el) el.textContent = settings.lastBackupAt ? `Last backup: ${ago(settings.lastBackupAt)}.` : "You haven't made a backup yet."; }
function renderBackupNudge() {
  const box = $('#backupNudge'), last = settings.lastBackupAt || 0;
  const withContent = state.lectures.filter(L => L.segments.length || L.notes.length).length;
  const due = last ? Date.now() - last > 14 * 864e5 && state.lectures.some(L => (L.updatedAt || 0) > last) : withContent >= 2;
  box.hidden = !(due && Date.now() > (settings.backupNagAfter || 0) && instance.active && !rec.active);
  const when = last ? `Last backup: ${ago(last)}.` : "You haven't made a backup yet.";
  if (box.hidden || box.dataset.when === when) return; // the sidebar redraws often: rewriting would steal focus and re-announce it
  box.dataset.when = when;
  box.innerHTML = `<p><strong>Back up your lectures.</strong> They're saved only in this browser, so clearing its browsing data deletes them. ${when}</p>
    <div class="row"><button type="button" id="nudgeBackup">Download backup</button><button type="button" class="ghost" id="nudgeLater">Later</button></div>`;
  $('#nudgeBackup').onclick = downloadBackup;
  $('#nudgeLater').onclick = () => { settings.backupNagAfter = Date.now() + (last ? 7 : 3) * 864e5; saveSettings(); renderBackupNudge(); };
}
$('#backupBtn').onclick = downloadBackup;
$('#restoreBtn').onclick = () => $('#restoreFile').click();
$('#restoreFile').onchange = async e => {
  const file = e.target.files[0]; e.target.value = ''; if (!file || !instance.active) return;
  try {
    const data = JSON.parse(await file.text());
    const incoming = (Array.isArray(data?.lectures) ? data.lectures : []).filter(l => l && typeof l === 'object' && l.id).map(cleanLecture);
    if (!incoming.length) throw new Error('no lectures found in that file');
    let added = 0, updated = 0, skipped = 0;
    for (const L of incoming) {
      const existing = byId(L.id);
      if (existing && (existing.updatedAt || 0) >= (L.updatedAt || 0)) { skipped++; continue; }
      if (existing && (recHere(existing) || gen?.lectureId === existing.id)) { skipped++; continue; }
      deleted.delete(L.id);
      L.audio = existing?.audio || []; // backups don't contain audio; keep what this browser has
      if (existing) { Object.assign(existing, L); updated++; } else { state.lectures.push(L); added++; }
      await DB.put(L);
    }
    renderSidebar(); renderMain();
    toast(`Restored: ${added} new, ${updated} updated${skipped ? `, ${skipped} already up to date` : ''}`);
  } catch (err) { toast('Could not restore: ' + err.message, 6000); }
};

/* ---------- Wiring ---------- */
$('#newLecture').onclick = newLecture;
$('#openSettings').onclick = openSettings;
$('#lectureList').addEventListener('click', e => { const b = e.target.closest('.lec-item'); if (b) selectLecture(b.dataset.id); });
let searchWait;
$('#search').addEventListener('input', e => {
  clearTimeout(searchWait);
  searchWait = setTimeout(() => { state.query = e.target.value.trim(); renderSidebar(); renderTimeline(); }, 120);
});
// Phones: the list of lectures slides in from the left
function closeNav() { document.body.classList.remove('nav-open'); }
document.addEventListener('click', e => {
  if (e.target.closest('[data-nav]')) document.body.classList.toggle('nav-open');
  else if (e.target.id === 'scrim' || e.target.closest('#openSettings, #importBtn')) closeNav();
});
document.addEventListener('pointerdown', e => { if (!e.target.closest('.menu-wrap')) closeMenu(); });
document.addEventListener('keydown', e => {
  if (e.key !== 'Escape') return;
  if ($('#moreMenu') && !$('#moreMenu').hidden) { e.preventDefault(); closeMenu(true); }
  else if (document.body.classList.contains('nav-open')) closeNav();
});
document.addEventListener('keydown', e => {
  if (!e.altKey || e.ctrlKey || e.metaKey || !current() || $('#settings').open || !instance.active) return;
  // e.code is the physical key, so this also works with Option on a Mac (where e.key is "¡" or "™")
  if (e.code === 'Digit1' || e.code === 'Numpad1') { e.preventDefault(); addNote('important'); }
  if (e.code === 'Digit2' || e.code === 'Numpad2') { e.preventDefault(); addNote('confused'); }
});

async function startApp() {
  try { state.lectures = (await DB.all()).map(cleanLecture); }
  catch (e) { toast('Could not open saved lectures: ' + e.message, 8000); }
  if (!byId(state.currentId)) state.currentId = [...state.lectures].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))[0]?.id || null;
  renderSidebar(); renderMain();
  navigator.storage?.persist?.().catch(() => {});
}
(async function init() {
  let takeover = false;
  try { takeover = sessionStorage.getItem(TAKEOVER_KEY) === '1'; sessionStorage.removeItem(TAKEOVER_KEY); } catch {}
  let got = await claimInstance(false);
  if (!got && takeover) {
    const released = waitForRelease(2000); // give the other tab a moment to save its last changes
    got = await claimInstance(true);
    await released;
  }
  if (got) return startApp();
  showInactive('Keep using the other tab, or switch to this one. (This tab takes over by itself if you close the other one.)');
  // Waits in line for the other tab to close. Settings and keys may have changed in that tab meanwhile, so read them again.
  holdLock({}, () => { hideInactive(); loadSettings(); applyTheme(settings.theme); startApp(); });
})();
