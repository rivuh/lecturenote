// Records a lecture: runs the clock and ties together the microphone, transcription and saving.
import { lectureEnd } from './lecture.js';
import { byId, dropFalseStart, recordingStarted, saveAll, update } from './library.js';
import { createLiveWhisper } from './liveWhisper.js';
import { closeMic, createAudioSaver, createMeter, LEVELS_PER_SECOND, micProblem, openMic } from './microphone.js';
import { closePlayer } from './player.js';
import { settings } from './settings.js';
import { createSpeech, speechSupported } from './speech.js';
import { createStore, notify } from './store.js';
import { isActive } from './tab.js';
import { whisperStatus } from './whisper.js';

const FILL_IN_LATER = 'Your audio is still being saved: after class, open this lecture in the full app and choose ⋯ → “Transcribe again from the audio”.';

/** What the interface shows. `finishing` lists the lecture of each piece Whisper still has to transcribe after the end.
 * `blocked` is the lecture whose recording ended because the speech service wasn't allowed the microphone. */
export const recording = createStore({ session: null, interim: null, status: '', warn: false, finishing: [], blocked: null });
const show = (fields) => recording.set((r) => ({ ...r, ...fields }));

const clock = { base: 0, since: null }; // ms
export const elapsedMs = () => clock.base + (clock.since === null ? 0 : Date.now() - clock.since);

let session = null; // { lectureId, engine, status, base, checked, lost }
let ended = null; // the last recording's speech session, which can still have words to hand over
let audioSaved = Promise.resolve();
let starting = false;
let stream = null;
let meter = null;
let speech = null;
let reconnecting = false;
let timer = null;
let lastSave = 0;
let lastTick = 0;
let wake = null;
let levels = []; // ten a second, from the start of the lecture
const isRecording = (id) => session?.status === 'recording' && session.lectureId === id;
function status(text, warn = false) {
  if (!session) return;
  // Once the microphone is gone for good, "Listening…" would be untrue
  if (session.lost && !warn) show({ status: session.lost, warn: true });
  else show({ status: text, warn });
}

// Saved right away, so closing the page just after the last words keeps them. The length goes with it:
// the next recording starts there, and must not start before these words.
function addLine(id, t, text) {
  const now = session?.lectureId === id;
  if (now) audio.measure();
  update(id, (l) => ({ segments: [...l.segments, { t, text }], durationMs: Math.max(l.durationMs, now ? elapsedMs() : t) }), 0);
}

const audio = createAudioSaver({
  elapsedMs,
  setAudio: (id, change) => update(id, (l) => ({ audio: change(l.audio) })),
  status,
  saveFailed: (message) => notify(message),
});

const whisper = createLiveWhisper({
  elapsedMs,
  isListening: isRecording,
  isActive: (id) => session?.lectureId === id,
  addLine,
  changed: showWhisper,
  problem(id, message) {
    if (session?.lectureId === id) status(`${message} ${FILL_IN_LATER}`, true);
    else notify(`${message} To fill in the end of the lecture, open it in the full app and choose ⋯ → “Transcribe again from the audio”.`, 9000);
  },
});

function showWhisper() {
  const waiting = whisper.waiting();
  if (session?.engine === 'whisper') {
    const mine = waiting.filter((p) => p.lectureId === session.lectureId);
    show({ interim: mine.length ? { t: mine[0].t0, text: `Transcribing…${mine.length > 1 ? ` (${mine.length} pieces waiting)` : ''}` } : null, finishing: [] });
    if (session.status === 'recording') {
      status(whisperStatus.get() || (waiting.length > 3
        ? 'Whisper is falling behind. It will catch up after class. A smaller Whisper model in Settings is faster.'
        : 'Listening, privately on this computer…'));
    }
  } else if (!session) show({ finishing: waiting.map((p) => p.lectureId) });
}
whisperStatus.subscribe(showWhisper);

/* How loud each moment was */
const levelText = (id) => {
  const saved = byId(id)?.levels ?? '';
  const from = Math.floor(session.base / 1000);
  let text = saved.slice(0, from).padEnd(from, '0');
  for (let s = from; s * LEVELS_PER_SECOND < levels.length; s++) {
    const second = levels.slice(s * LEVELS_PER_SECOND, (s + 1) * LEVELS_PER_SECOND).filter((x) => x !== undefined);
    text += second.length ? Math.round((second.reduce((a, b) => a + b, 0) / second.length) * 9) : 0;
  }
  return text;
};
/** Loudness (0–1) of the k-th tenth of a second in the lecture being recorded. */
export function levelAt(k) {
  if (levels[k] !== undefined) return levels[k];
  const saved = session ? byId(session.lectureId)?.levels[Math.floor(k / LEVELS_PER_SECOND)] : null;
  return saved ? Number(saved) / 9 : 0;
}

function measure() {
  if (!meter || session?.status !== 'recording') return;
  const k = Math.floor((elapsedMs() / 1000) * LEVELS_PER_SECOND);
  const level = meter.read();
  // A tab in the background is only called once a second, so fill in what it missed
  const from = Math.max(k - 2 * LEVELS_PER_SECOND, levels.length);
  for (let i = Math.min(from, k); i <= k; i++) levels[i] = level;
}

const progress = () => {
  audio.measure();
  update(session.lectureId, () => ({ durationMs: elapsedMs(), ...(meter && { levels: levelText(session.lectureId) }) }), 0);
};

function tick() {
  measure();
  if (session?.status !== 'recording' || Date.now() - session.checked < 500) return;
  const slept = Date.now() - lastTick > 10_000;
  session.checked = lastTick = Date.now();
  audio.rotateIfDue(stream, slept);
  if (session.engine === 'whisper') whisper.check();
  if (Date.now() - lastSave > 5000) { lastSave = Date.now(); progress(); }
}

async function keepAwake(on) {
  try {
    if (on && 'wakeLock' in navigator) { if (!wake || wake.released) wake = await navigator.wakeLock.request('screen'); }
    else if (!on && wake) { const old = wake; wake = null; await old.release(); }
  } catch { /* not allowed, for example on low battery */ }
}

function useStream(next) {
  stream = next;
  // If the microphone goes away mid-lecture (earbuds disconnect), carry on with whatever is there now
  for (const track of next.getAudioTracks()) track.onended = () => { if (stream === next) reconnect(); };
  meter?.close();
  meter = null;
  try { meter = createMeter(next); } catch { /* recording works without the waveform */ }
}

function dropStream() {
  const old = stream;
  stream = null;
  meter?.close();
  meter = null;
  return old;
}

async function reconnect() {
  if (!session || reconnecting) return;
  const mine = session;
  reconnecting = true;
  audio.stop();
  closeMic(dropStream());
  if (mine.engine === 'whisper') whisper.stop(true);
  let next = null;
  try { next = await openMic(); } catch { /* handled below */ }
  reconnecting = false;
  if (session !== mine || !isActive()) { closeMic(next); return; }
  if (!next) {
    const message = `The microphone disconnected, so ${mine.engine === 'whisper' ? 'nothing is being transcribed or saved' : 'audio is no longer being saved'}. Plug it back in, then press Finish and record again.`;
    mine.lost = message;
    status(message, true);
    notify(message, 10000);
    return;
  }
  useStream(next);
  if (settings().saveAudio !== false) { audio.begin(mine.lectureId, next); if (mine.status === 'paused') audio.pause(); }
  if (mine.engine === 'whisper') whisper.start(mine.lectureId, next).catch((e) => status(`Live Whisper could not restart (${e.message}). ${FILL_IN_LATER}`, true));
  notify('The microphone disconnected. Recording continues with the microphone that is available now.', 8000);
}

/** Starts recording at the end of a lecture. Resolves to false, having said why, if it can't. */
export async function startRecording(id) {
  if (session || starting || !isActive() || !byId(id)) return false;
  const { engine, saveAudio, lang } = settings();
  if (engine === 'browser' && !speechSupported()) {
    notify('This browser has no built-in speech service. Use Chrome or Edge, or switch Settings → Transcription to Whisper.', 8000);
    return false;
  }
  closePlayer();
  // The microphone itself is needed to save audio, and for Whisper. The browser's speech service opens its own.
  let opened = null;
  if (engine === 'whisper' || saveAudio !== false) {
    starting = true;
    try { opened = await openMic(); }
    catch (e) {
      // The speech service needs the same permission, so it couldn't hear anything either
      if (engine === 'whisper' || e?.name === 'NotAllowedError' || e?.name === 'SecurityError') { notify(micProblem(e), 9000); return false; }
      notify(`Recording without saving audio. ${micProblem(e)}`, 8000);
    } finally { starting = false; }
    if (!isActive() || !byId(id)) { closeMic(opened); return false; }
  }

  closePlayer(); // again: something may have been played while the browser asked about the microphone
  recordingStarted(id);
  const base = lectureEnd(byId(id));
  clock.base = base;
  clock.since = Date.now();
  levels = [];
  lastSave = lastTick = Date.now();
  session = { lectureId: id, engine, status: 'recording', base, checked: 0 };
  show({ session: { lectureId: id, status: 'recording' }, interim: null, status: '', warn: false, blocked: null });
  if (opened) { useStream(opened); if (saveAudio !== false) audio.begin(id, opened); }
  if (engine === 'browser') {
    speech = createSpeech(lang, {
      elapsedMs,
      line: (t, text) => addLine(id, t, text),
      interim: (interim) => { if (session?.lectureId === id) show({ interim }); },
      status,
      async blocked() {
        notify('Microphone access is blocked. Allow the mic for this page (icon at the left of the address bar), then press Record again.', 9000);
        finishRecording();
        await audioSaved;
        if (!base) await dropFalseStart(id);
        show({ blocked: id });
      },
    });
    speech.start();
  } else {
    showWhisper();
    whisper.start(id, opened).catch((e) => status(`Live Whisper could not start (${e.message}). ${FILL_IN_LATER}`, true));
  }
  timer = setInterval(tick, 1000 / LEVELS_PER_SECOND);
  keepAwake(true);
  return true;
}

export function pauseRecording() {
  if (session?.status !== 'recording') return;
  clock.base = elapsedMs();
  clock.since = null;
  audio.pause();
  if (session.engine === 'whisper') whisper.pause(); else speech.stop();
  session.status = 'paused';
  show({ session: { lectureId: session.lectureId, status: 'paused' }, status: '', warn: false });
  progress();
}

export function resumeRecording() {
  if (session?.status !== 'paused') return;
  closePlayer();
  clock.since = lastTick = Date.now();
  session.status = 'recording';
  show({ session: { lectureId: session.lectureId, status: 'recording' }, status: '', warn: false });
  audio.resume();
  if (session.engine === 'whisper') showWhisper(); else speech.start();
}

export function finishRecording() {
  if (!session) return;
  clock.base = elapsedMs();
  clock.since = null;
  progress();
  const { engine } = session;
  if (engine === 'whisper') whisper.stop(); else speech.stop();
  const old = dropStream();
  audioSaved = new Promise((done) => audio.stop(() => { closeMic(old); done(); }));
  clearInterval(timer);
  keepAwake(false);
  session = null;
  ended = speech;
  speech = null;
  show({ session: null, interim: null, status: '', warn: false });
  showWhisper();
}

/** Saves words the speech service hasn't finished with. For when the page is about to close. */
function keepLastWords() { speech?.flush(); ended?.flush(); }

/** Before leaving for the full app: the last words, and the last seconds of sound. */
export async function settle() {
  keepLastWords();
  await Promise.race([audioSaved, new Promise((r) => setTimeout(r, 1000))]);
}

/** Another tab is taking over: stop, saving as much as possible. Resolves to false if a few seconds were lost. */
export async function stopForTakeover() {
  closePlayer();
  keepLastWords();
  finishRecording();
  const since = Date.now(); // live Whisper may still be on the last few seconds (the other tab waits up to 2 s)
  while (whisper.busy() && Date.now() - since < 1500) await new Promise((r) => setTimeout(r, 100));
  return !whisper.busy();
}

window.addEventListener('online', () => speech?.retryNow());
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  if (session) keepAwake(true);
  speech?.retryNow();
});
window.addEventListener('pagehide', () => { keepLastWords(); if (session && isActive()) progress(); saveAll(); });
// Leaving now would lose the recording, or the lines Whisper is still finishing
window.addEventListener('beforeunload', (e) => { if (isActive() && (session || whisper.busy())) { e.preventDefault(); saveAll(); } });
