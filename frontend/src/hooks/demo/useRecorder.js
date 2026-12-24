import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { timeLines } from '../../data/build.js';
import { liveLevel } from '../../lib/waveform.js';
import { liveScripts } from '../../data/liveScripts.js';

const TICK = 120;
const NONE = [];
const LIVE_PACE = 3.1; // words per second
const MAX_LINES = 1000; // well over an hour

/** The course's lines from number `used` on. After the last one the script starts over, without its study items. */
function scriptFrom(course, used) {
  const script = liveScripts[course] ?? Object.values(liveScripts)[0];
  return Array.from({ length: MAX_LINES }, (_, i) => {
    const n = used + i;
    const line = script[n % script.length];
    if (n < script.length) return line;
    return { speaker: line.speaker, text: line.text, pause: n % script.length === 0 ? 6 : 1 };
  });
}

/**
 * A stand-in for the microphone and speech recognition. Everything shown is worked out
 * from the elapsed time, so a slow or hidden tab catches up instead of dropping lines.
 *
 */
export function useRecorder({ lectures, addLines: onLines, finishRecording: onFinish }) {
  const [session, setSession] = useState(null); // { lectureId, course, lines, linesUsed, status }
  const [elapsed, setElapsed] = useState(0);
  const ticker = useRef({ at: 0, since: null });
  const library = useRef(lectures);
  library.current = lectures;

  /** The exact time right now, for smooth animation between ticks. */
  const now = useCallback(() => {
    const { at, since } = ticker.current;
    return since === null ? at : at + (performance.now() - since) / 1000;
  }, []);

  const recording = session?.status === 'recording';
  useEffect(() => {
    if (!recording) return undefined;
    ticker.current.since = performance.now();
    const id = setInterval(() => setElapsed(now()), TICK);
    return () => {
      clearInterval(id);
      ticker.current = { at: now(), since: null };
      setElapsed(ticker.current.at);
    };
  }, [recording, now]);

  const lines = session?.lines;
  const lectureId = session?.lectureId;
  const saidCount = lines ? lines.filter((line) => line.end <= elapsed).length : 0;

  // A layout effect, so a finished line becomes a paragraph in the same frame it stops being the live line
  useLayoutEffect(() => {
    if (saidCount) onLines(lectureId, lines.slice(0, saidCount));
  }, [saidCount, lines, lectureId, onLines]);

  // The line being said right now, a few words at a time
  const current = lines?.[saidCount];
  const wordsSaid = current && elapsed >= current.t ? Math.ceil((elapsed - current.t) * LIVE_PACE) : 0;
  const interim = useMemo(() => {
    if (!wordsSaid) return null;
    return { ...current, text: current.text.split(' ').slice(0, wordsSaid).join(' ') };
  }, [current, wordsSaid]);

  const start = useCallback((id, created) => {
    const lecture = created ?? library.current.find((l) => l.id === id);
    const { course, duration: base } = lecture;
    const used = lecture.linesUsed[course] ?? 0;
    ticker.current = { at: base, since: null };
    setElapsed(base);
    setSession({
      lectureId: lecture.id,
      course,
      lines: timeLines(scriptFrom(course, used), { id: `${lecture.id}-${course}-${used}`, start: base + 1, pace: LIVE_PACE }),
      linesUsed: used,
      status: 'recording',
    });
    return true;
  }, []);

  const pause = useCallback(() => setSession((s) => s && { ...s, status: 'paused' }), []);
  const resume = useCallback(() => setSession((s) => s && { ...s, status: 'recording' }), []);

  const finish = useCallback(() => {
    const end = now();
    const said = lines.filter((line) => line.end <= end);
    const cut = interim && !said.some((line) => line.id === interim.id);
    // Study items belong to the whole sentence, so a sentence that was cut off doesn't bring them along
    const { id, t, speaker, text } = interim ?? {};
    onLines(lectureId, cut ? [...said, { id, t, speaker, text: `${text.replace(/[.,?!]+$/, '')}…`, end }] : said);
    onFinish(lectureId, end, session.course, session.linesUsed + said.length + (cut ? 1 : 0));
    setSession(null);
  }, [interim, lectureId, lines, now, onFinish, onLines, session]);

  const said = useRef([]);
  said.current = lines ? [...lines.slice(0, saidCount), ...(interim ? [{ ...interim, end: elapsed }] : [])] : [];
  const levelAt = useCallback((k) => liveLevel(said.current, k, 10), []);

  return { session, elapsed, interim, now, levelAt, status: '', warn: false, finishing: NONE, blocked: null, start, pause, resume, finish };
}
