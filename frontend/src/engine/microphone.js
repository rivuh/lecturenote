// The microphone: opening it, saving its sound, and measuring how loud it is.
import { db } from './db.js';
import { uid } from './store.js';

const PIECE_MS = 5 * 60 * 1000; // audio is saved in self-contained five-minute pieces
export const LEVELS_PER_SECOND = 10;

export const openMic = () => navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
export const closeMic = (stream) => stream?.getTracks().forEach((t) => t.stop());

export function micProblem(e) {
  if (e?.name === 'NotAllowedError' || e?.name === 'SecurityError') return 'Microphone access is blocked. Allow the mic for this page (icon at the left of the address bar), then press Record again.';
  if (e?.name === 'NotFoundError' || e?.name === 'OverconstrainedError') return 'No microphone found. Check that it is plugged in and not muted.';
  if (e?.name === 'NotReadableError') return 'The microphone is busy or failed. Close other apps using it and try again.';
  return `Could not use the microphone: ${e?.message || e}`;
}

const format = () => ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'].find((m) => window.MediaRecorder?.isTypeSupported?.(m)) || '';

/**
 * Saves the microphone's sound into the lecture while recording.
 * `rec` has elapsedMs(), setAudio(lectureId, change) to change the lecture's list of pieces, status(text, warn) and saveFailed(message).
 */
export function createAudioSaver(rec) {
  let recorder = null;
  let piece = null; // { id, t, dur, mime } as stored in the lecture
  let lectureId = null;
  let retryAt = 0;

  function begin(id, stream) {
    if (!stream || !window.MediaRecorder) return;
    const mimeType = format();
    let mr;
    try { mr = new MediaRecorder(stream, mimeType ? { mimeType, audioBitsPerSecond: 32000 } : {}); }
    catch (e) { rec.status(`Audio is not being saved: ${e.message}`, true); return; }
    const mine = { id: uid(), t: rec.elapsedMs(), dur: 0, mime: mr.mimeType || mimeType || 'audio/webm' };
    let count = 0;
    mr.ondataavailable = (e) => {
      if (!e.data?.size) return;
      db.putAudio(`${id}|${mine.id}|${String(count++).padStart(5, '0')}`, e.data).catch((err) => rec.saveFailed(`Could not save audio: ${err.message}`));
    };
    mr.onerror = (e) => rec.status(`Audio stopped saving: ${e.error?.message || 'unknown problem'}`, true);
    // A piece that never received any sound (recording stopped at once) is dropped
    mr.onstop = () => { if (!count) rec.setAudio(id, (audio) => audio.filter((a) => a.id !== mine.id)); };
    try { mr.start(5000); } // a part every 5 s, so a crash loses at most a few seconds
    catch (e) { // for example, the microphone has gone away
      rec.status(`Audio is not being saved: ${e.message}`, true);
      if (!recorder || recorder.state === 'inactive') { recorder = null; piece = null; } else retryAt = Date.now() + 30000;
      return;
    }
    rec.setAudio(id, (audio) => [...audio, mine]);
    const old = recorder;
    recorder = mr;
    piece = mine;
    lectureId = id;
    if (old && old.state !== 'inactive') old.stop(); // stops just after the new one starts, so nothing falls in between
  }

  /** Writes how long the current piece is so far. */
  function measure() {
    if (!piece) return;
    const { id, t } = piece;
    const dur = Math.max(0, rec.elapsedMs() - t);
    rec.setAudio(lectureId, (audio) => audio.map((a) => (a.id === id ? { ...a, dur } : a)));
  }

  return {
    begin,
    measure,
    /** `slept`: the computer was asleep, so the sound in this piece no longer matches the clock and a new one is needed. */
    rotateIfDue(stream, slept) {
      if (!piece || (!slept && rec.elapsedMs() - piece.t < PIECE_MS) || Date.now() < retryAt) return;
      measure();
      begin(lectureId, stream);
    },
    pause() { measure(); if (recorder?.state === 'recording') recorder.pause(); },
    resume() { if (recorder?.state === 'paused') recorder.resume(); },
    /** Stops saving; done() runs once the last sound has been handed over. */
    stop(done = () => {}) {
      measure();
      const old = recorder;
      recorder = null;
      piece = null;
      retryAt = 0;
      let called = false;
      const once = () => { if (!called) { called = true; done(); } };
      if (!old || old.state === 'inactive') { once(); return; }
      old.addEventListener('stop', once, { once: true });
      old.stop();
      setTimeout(once, 3000);
    },
  };
}

/** How loud the microphone is right now, 0 to 1. */
export function createMeter(stream) {
  const ctx = new AudioContext();
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 2048;
  ctx.createMediaStreamSource(stream).connect(analyser);
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  const samples = new Float32Array(analyser.fftSize);
  return {
    read() {
      analyser.getFloatTimeDomainData(samples);
      let sum = 0;
      for (const x of samples) sum += x * x;
      // Speech is mostly between 0.01 and 0.2; the square root keeps quiet talking visible
      return Math.min(1, Math.sqrt(Math.sqrt(sum / samples.length) / 0.2));
    },
    close() { ctx.close().catch(() => {}); },
  };
}
