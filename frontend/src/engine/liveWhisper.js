// Transcribes with Whisper while you record: collects the microphone's sound and sends a piece
// to Whisper at each pause in speech.
import { ensureWhisper, loudness, quietCut, RATE, tapWorklet, transcribePiece } from './whisper.js';

/**
 * `rec` is what the recorder shares: elapsedMs(), isListening(lectureId), addLine(lectureId, t, text),
 * changed() after any change to what's waiting, and problem(lectureId, message).
 */
export function createLiveWhisper(rec) {
  let ctx = null;
  let node = null;
  let rate = RATE;
  let chunks = [];
  let length = 0;
  let startedAt = 0;
  let lectureId = null;
  let flushing = 0;
  let run = 0; // goes up with every start and stop, so a start that's still loading knows it's out of date
  const pending = []; // pieces sent to Whisper and not back yet: { t0, lectureId }. They can outlast the recording.

  function toWhisperRate(a) {
    if (rate === RATE) return a;
    const ratio = rate / RATE;
    const out = new Float32Array(Math.floor(a.length / ratio));
    for (let i = 0; i < out.length; i++) {
      const x = i * ratio;
      const j = Math.floor(x);
      out[i] = a[j] * (1 - (x - j)) + (a[j + 1] ?? a[j]) * (x - j);
    }
    return out;
  }

  function append(data) {
    const a = toWhisperRate(data);
    if (!length) startedAt = Math.max(0, rec.elapsedMs() - a.length / 16);
    chunks.push(a);
    length += a.length;
  }

  /** Sends what's been heard once there's a pause in speech, or it reaches 28 s. */
  function check(force = false) {
    if (!length || (!force && length < 8 * RATE)) return;
    const all = new Float32Array(length);
    let o = 0;
    for (const c of chunks) { all.set(c, o); o += c.length; }
    let cut = 0;
    if (force) cut = all.length;
    else if (all.length >= 28 * RATE) cut = quietCut(all, 16, 28);
    else if (loudness(all, all.length - 0.8 * RATE) < 0.012) cut = all.length;
    if (!cut) { chunks = [all]; return; }
    const piece = all.slice(0, cut);
    const rest = all.slice(cut);
    const entry = { t0: startedAt, lectureId };
    chunks = rest.length ? [rest] : [];
    length = rest.length;
    startedAt = entry.t0 + cut / 16;
    if (loudness(piece) < 0.003) return; // silence
    pending.push(entry);
    rec.changed();
    transcribePiece(piece, entry.t0, (t, text) => rec.addLine(entry.lectureId, t, text))
      .finally(() => { pending.splice(pending.indexOf(entry), 1); rec.changed(); })
      .catch((e) => rec.problem(entry.lectureId, `Whisper problem: ${e.message}`)); // last, so nothing replaces the message
  }

  /** Asks the audio tap for the sound it's still holding (up to a quarter second), then calls done. */
  function flush(from, done) {
    if (!from) { done(); return; }
    flushing++;
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      flushing--;
      done();
      rec.changed();
    };
    from.flushDone = finish;
    try { from.port.postMessage('flush'); } catch { finish(); return; }
    setTimeout(finish, 400);
  }

  async function start(id, stream) {
    const mine = ++run;
    lectureId = id;
    chunks = [];
    length = 0;
    let source;
    let context;
    try { context = new AudioContext({ sampleRate: RATE }); source = context.createMediaStreamSource(stream); }
    catch { context?.close().catch(() => {}); context = new AudioContext(); source = context.createMediaStreamSource(stream); } // some browsers can't convert the mic's rate
    let tap;
    try { await context.audioWorklet.addModule(tapWorklet); tap = new AudioWorkletNode(context, 'tap'); }
    catch (e) { context.close().catch(() => {}); if (mine !== run) return; throw e; }
    // Recording may have stopped, or changed microphone, while that loaded
    if (mine !== run || !rec.isActive(id)) { context.close().catch(() => {}); return; }
    rate = context.sampleRate;
    const mute = context.createGain();
    mute.gain.value = 0;
    source.connect(tap);
    tap.connect(mute);
    mute.connect(context.destination);
    tap.port.onmessage = ({ data }) => {
      if (data?.flushed) { if (data.a.length) append(data.a); tap.flushDone?.(); return; }
      if (rec.isListening(lectureId) || flushing) append(data);
    };
    ctx = context;
    node = tap;
    if (context.state === 'suspended') await context.resume().catch(() => {});
    ensureWhisper().catch((e) => rec.problem(id, `Whisper could not start: ${e.message}`));
  }

  const pause = () => flush(node, () => check(true));

  /** `now`: the microphone is already gone, so there's nothing left in the tap to wait for. */
  function stop(now = false) {
    run++;
    const oldNode = node;
    const oldCtx = ctx;
    node = null;
    ctx = null;
    const close = () => { if (oldNode) oldNode.port.onmessage = null; oldCtx?.close().catch(() => {}); };
    if (now || !oldNode) { check(true); close(); return; }
    flush(oldNode, () => { check(true); close(); }); // collect the last quarter second first
  }

  return { start, check, pause, stop, waiting: () => pending, busy: () => flushing > 0 || pending.length > 0 };
}
