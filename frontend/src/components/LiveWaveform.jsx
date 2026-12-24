import { useEffect, useState } from 'react';
import { useMediaQuery } from '../hooks/useMediaQuery.js';
import { useWidth } from '../hooks/useWidth.js';
import { barsPath } from '../lib/waveform.js';
import { BookmarkFlag } from './Timeline.jsx';

const BARS_PER_SECOND = 10;
const BAR_GAP = 4;
const HEIGHT = 36;
const PX_PER_SECOND = BARS_PER_SECOND * BAR_GAP;

/**
 * The last few seconds of sound, scrolling left as it's recorded. `levelAt(k)` is how loud (0–1) the k-th tenth of a second was.
 * With `focus` set (a time you jumped back to), it holds still there instead.
 */
export function LiveWaveform({ now, levelAt, focus, bookmarks, onJump }) {
  const [ref, width] = useWidth();
  const [time, setTime] = useState(now);
  const calm = useMediaQuery('(prefers-reduced-motion: reduce)');

  useEffect(() => {
    if (calm) {
      const id = setInterval(() => setTime(now()), 1000);
      return () => clearInterval(id);
    }
    let frame;
    let last = 0;
    const draw = (stamp) => {
      if (stamp - last > 30) { last = stamp; setTime(now()); }
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [now, calm]);

  const right = focus === null ? time : Math.min(time, focus + width / PX_PER_SECOND / 2);
  const x = (t) => width - (right - t) * PX_PER_SECOND;

  const lastBar = Math.floor(right * BARS_PER_SECOND);
  const count = Math.min(lastBar, Math.ceil(width / BAR_GAP) + 1);
  const levels = Array.from({ length: Math.max(0, count) }, (_, i) => levelAt(lastBar - count + i));

  return (
    <div ref={ref} data-live-waveform className="relative mt-3 min-w-0 flex-1" style={{ height: HEIGHT }}>
      <svg aria-hidden="true" width={width} height={HEIGHT} className="absolute inset-0 overflow-hidden text-brand">
        <path d={barsPath(levels, (i) => x((lastBar - count + i) / BARS_PER_SECOND), HEIGHT)} stroke="currentColor" strokeWidth="2" strokeLinecap="round" fill="none" />
      </svg>
      {bookmarks.filter((b) => x(b.t) >= 0 && b.t <= right).map((b) => <BookmarkFlag key={b.id} bookmark={b} left={x(b.t)} onJump={onJump} />)}
      <span aria-hidden="true" className={`absolute -inset-y-0.5 w-0.5 -translate-x-1/2 rounded-full ${focus === null ? 'bg-live' : 'bg-brand'}`} style={{ left: focus === null ? width : x(focus) }} />
    </div>
  );
}
