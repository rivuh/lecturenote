import { useEffect, useMemo, useState } from 'react';
import { elapsedMs, finishRecording, levelAt, pauseRecording, recording, resumeRecording, startRecording } from '../../engine/recorder.js';
import { useStore } from '../../engine/store.js';

const now = () => elapsedMs() / 1000;

export function useRecorder() {
  const { session, interim, status, warn, finishing, blocked } = useStore(recording);
  const [elapsed, setElapsed] = useState(now);
  const running = session?.status === 'recording';
  useEffect(() => {
    setElapsed(now());
    if (!running) return undefined;
    const id = setInterval(() => setElapsed(now()), 200);
    return () => clearInterval(id);
  }, [running, session]);
  const line = useMemo(() => interim && { id: 'interim', speaker: null, t: interim.t / 1000, text: interim.text }, [interim]);
  return {
    session, elapsed, interim: line, now, levelAt, status, warn, finishing, blocked,
    start: startRecording, pause: pauseRecording, resume: resumeRecording, finish: finishRecording,
  };
}
