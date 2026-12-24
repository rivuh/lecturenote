import { useCallback, useEffect, useRef, useState } from 'react';

const TICK = 100;

/**
 * A stand-in for an audio player: a clock that moves `position` forward at `speed`.
 * `position` is null until the person plays or jumps somewhere.
 */
export function usePlayer(lecture, duration) {
  const [position, setPosition] = useState(null);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  // While recording, the duration changes many times a second. Reading it from a ref keeps `seek`
  // the same function, so the transcript doesn't redraw each time.
  const limit = useRef(duration);
  limit.current = duration;

  useEffect(() => {
    if (!playing) return undefined;
    let last = performance.now();
    const id = setInterval(() => {
      const now = performance.now();
      const step = ((now - last) / 1000) * speed;
      last = now;
      setPosition((p) => Math.min(duration, (p ?? 0) + step));
    }, TICK);
    return () => clearInterval(id);
  }, [playing, speed, duration]);

  useEffect(() => {
    if (playing && position >= duration) setPlaying(false);
  }, [playing, position, duration]);

  const toggle = useCallback(() => {
    if (!playing && (position === null || position >= duration)) setPosition(0);
    setPlaying(!playing);
  }, [playing, position, duration]);

  const seek = useCallback((t) => setPosition(t === null ? null : Math.max(0, Math.min(limit.current, t))), []);
  const stop = useCallback(() => setPlaying(false), []);

  return { position, playing, speed, setSpeed, toggle, seek, stop, unavailable: '' };
}
