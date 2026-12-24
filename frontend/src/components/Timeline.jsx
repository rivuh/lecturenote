import { memo, useMemo, useState } from 'react';
import { Bookmark } from 'lucide-react';
import { useWidth } from '../hooks/useWidth.js';
import { clock, spokenTime } from '../lib/time.js';
import { barsPath, overviewLevels } from '../lib/waveform.js';
import { cx } from './ui.jsx';

const BAR_GAP = 4;
const HEIGHT = 36;

const Bars = memo(function Bars({ d, width, className }) {
  return (
    <svg aria-hidden="true" width={width} height={HEIGHT} className={cx('block max-w-none', className)}>
      <path d={d} stroke="currentColor" strokeWidth="2" strokeLinecap="round" fill="none" />
    </svg>
  );
});

/** Where each highlight falls in time, estimated from how far into its paragraph it starts and ends. */
function highlightBands(segments, highlights) {
  return segments.flatMap((s) => (highlights[s.id] ?? []).map(([from, to]) => {
    const at = (chars) => s.t + (chars / s.text.length) * (s.end - s.t);
    return { id: `${s.id}-${from}`, from: at(from), to: at(to) };
  }));
}

/** The whole lecture as a waveform you can scrub, with highlights and bookmarks marked where they happened. */
export function Timeline({ segments, levels, duration, position, bookmarks, highlights, onSeek, onJump }) {
  const [ref, width] = useWidth();
  const [hover, setHover] = useState(null);
  const d = useMemo(() => {
    const count = Math.floor(width / BAR_GAP);
    return count > 0 && duration > 0 ? barsPath(overviewLevels(segments, duration, count, levels), (i) => i * BAR_GAP + 2, HEIGHT) : '';
  }, [segments, levels, duration, width]);
  const bands = useMemo(() => highlightBands(segments, highlights), [segments, highlights]);
  const percent = (t) => (duration ? Math.min(100, (t / duration) * 100) : 0);

  return (
    <div
      ref={ref}
      className="relative mt-3 min-w-0 flex-1"
      style={{ height: HEIGHT }}
      onPointerMove={(e) => { if (e.pointerType === 'mouse') setHover((e.clientX - e.currentTarget.getBoundingClientRect().left) / width); }}
      onPointerLeave={() => setHover(null)}
    >
      {bands.map((band) => (
        <span key={band.id} aria-hidden="true" data-band className="absolute inset-y-0 min-w-1 rounded-xs bg-key" style={{ left: `${percent(band.from)}%`, width: `${percent(band.to) - percent(band.from)}%` }} />
      ))}
      <div className="absolute inset-0 text-zinc-400"><Bars d={d} width={width} /></div>
      <div className="absolute inset-y-0 left-0 overflow-hidden text-brand" style={{ width: `${percent(position)}%` }}><Bars d={d} width={width} /></div>
      <input
        type="range"
        min={0}
        max={duration}
        step={0.1}
        value={position}
        disabled={!duration}
        onChange={(e) => onSeek(Number(e.target.value))}
        onKeyDown={(e) => {
          const step = { ArrowLeft: -5, ArrowDown: -5, ArrowRight: 5, ArrowUp: 5, PageDown: -30, PageUp: 30 }[e.key];
          if (step) { e.preventDefault(); onSeek(position + step); }
        }}
        aria-label="Position in the lecture"
        aria-valuetext={`${spokenTime(position)} of ${spokenTime(duration)}`}
        className="peer scrubber absolute inset-0 size-full"
      />
      <span aria-hidden="true" className="pointer-events-none absolute -inset-y-0.5 w-0.5 -translate-x-1/2 rounded-full bg-brand" style={{ left: `${percent(position)}%` }} />
      <span aria-hidden="true" className="pointer-events-none absolute -inset-1 hidden rounded-md ring-2 ring-brand peer-focus-visible:block" />
      {bookmarks.map((b) => (
        <BookmarkFlag key={b.id} bookmark={b} left={`${percent(b.t)}%`} onJump={onJump} />
      ))}
      {hover !== null && duration > 0 && (
        <span aria-hidden="true" className="pointer-events-none absolute -top-9 z-10 -translate-x-1/2 rounded bg-ink px-1.5 py-0.5 font-mono text-xs text-white tabular-nums" style={{ left: `${Math.min(1, Math.max(0, hover)) * 100}%` }}>
          {clock(hover * duration)}
        </span>
      )}
    </div>
  );
}

export function BookmarkFlag({ bookmark, left, onJump }) {
  const label = `Bookmark at ${spokenTime(bookmark.t)}${bookmark.note ? `: ${bookmark.note}` : ''}`;
  return (
    <span data-flag className="pointer-events-none absolute -top-3 bottom-0 w-px bg-brand/50" style={{ left }}>
      <button type="button" aria-label={label} title={label} onClick={() => onJump(bookmark.t)} className="pointer-events-auto absolute -top-1 left-1/2 grid size-5 -translate-x-1/2 place-items-center rounded">
        <Bookmark size={12} aria-hidden="true" className="fill-brand text-brand" />
      </button>
    </span>
  );
}
