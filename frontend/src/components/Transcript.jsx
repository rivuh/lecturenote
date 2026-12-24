import { memo, useCallback, useEffect, useRef } from 'react';
import { ArrowDown, Mic } from 'lucide-react';
import { SelectionToolbar } from './SelectionToolbar.jsx';
import { TranscriptBlock } from './TranscriptBlock.jsx';

const SCROLL_UP = new Set(['ArrowUp', 'PageUp', 'Home']);
const SCROLL_DOWN = new Set(['ArrowDown', 'PageDown', 'End']);
const ABOVE_DOCK = 74; // the gap under the audio bar and what floats above it

const smooth = () => (window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth');

/**
 * `reveal` is { t, n, instant }: whenever n changes, the paragraph at time t is scrolled into view.
 * `matches` is a map from paragraph id to { ranges, first }.
 */
export const Transcript = memo(function Transcript({
  first = false, hasAudio, recorded, finishing, segments, interim, live, paused, playing, activeId, highlights, matches, currentMatch, matchJump, reveal, follow, onFollow, onJump, onToggleHighlight,
}) {
  const scroller = useRef(null);
  const content = useRef(null);
  const lastTop = useRef(0);
  const turnedOffByScroll = useRef(false);
  const touchY = useRef(0);

  const show = useCallback((el, instant) => {
    const box = scroller.current;
    if (!el) return;
    const top = el.getBoundingClientRect().top - box.getBoundingClientRect().top;
    const dock = parseFloat(getComputedStyle(box).getPropertyValue('--dock')) || 116;
    const room = box.clientHeight - dock - Math.min(ABOVE_DOCK, box.clientHeight * 0.15);
    if (top >= 16 && top + Math.min(el.offsetHeight, room) <= room) return;
    box.scrollTo({ top: box.scrollTop + top - Math.max(16, room * 0.25), behavior: instant ? 'auto' : smooth() });
  }, []);
  const block = (id) => scroller.current.querySelector(`[data-segment="${CSS.escape(id)}"]`);

  // Recording: stay at the newest words as the transcript grows
  useEffect(() => {
    if (!live || !follow) return undefined;
    const box = scroller.current;
    const toEnd = () => box.scrollTo({ top: box.scrollHeight, behavior: smooth() });
    const observer = new ResizeObserver(toEnd);
    observer.observe(content.current);
    return () => observer.disconnect();
  }, [live, follow]);

  // Playback: keep the paragraph being played in view
  useEffect(() => {
    if (playing && follow && activeId) show(block(activeId));
  }, [playing, follow, activeId, show]);

  useEffect(() => {
    if (!reveal) return;
    const target = segments.findLast((s) => s.t <= reveal.t) ?? segments[0];
    if (target) show(block(target.id), reveal.instant);
    // Only a new jump should scroll, not a change to the transcript
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reveal]);

  useEffect(() => {
    if (matchJump) show(scroller.current.querySelector(`[data-match="${currentMatch}"]`));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [matchJump]);

  const userScrolled = (down) => {
    if (!live && !playing) return;
    const { scrollHeight, clientHeight, scrollTop } = scroller.current;
    // Scrolling down when already at (or gliding to) the newest words isn't scrolling away
    if (live && follow && down && scrollHeight - clientHeight - scrollTop < 100) return;
    turnedOffByScroll.current = true;
    if (follow) onFollow(false);
  };
  const onKeyDown = (e) => {
    // Space plays and pauses, except while recording, when it scrolls the page down (or presses a focused button)
    if (SCROLL_UP.has(e.key)) userScrolled(false);
    if (SCROLL_DOWN.has(e.key) || (e.key === ' ' && live && e.target === e.currentTarget)) userScrolled(!e.shiftKey);
  };
  const onScroll = (e) => {
    const { scrollTop, scrollHeight, clientHeight } = e.currentTarget;
    const goingDown = scrollTop > lastTop.current;
    lastTop.current = scrollTop;
    // Scrolling back down to the newest words turns auto-scroll on again
    if (live && !follow && turnedOffByScroll.current && goingDown && scrollHeight - clientHeight - scrollTop < 8) onFollow(true);
  };

  return (
    <div className="relative min-h-0 flex-1">
      <div
        ref={scroller}
        tabIndex={0}
        role="region"
        aria-label="Transcript"
        onScroll={onScroll}
        onWheel={(e) => { if (e.deltaY) userScrolled(e.deltaY > 0); }}
        onTouchStart={(e) => { touchY.current = e.touches[0].clientY; }}
        onTouchMove={(e) => userScrolled(e.touches[0].clientY < touchY.current)}
        onKeyDown={onKeyDown}
        onPointerDown={(e) => { if (e.target === e.currentTarget && e.nativeEvent.offsetX > e.currentTarget.clientWidth) userScrolled(false); }}
        className="h-full overflow-y-auto px-4 pt-4 short:pt-1 [scrollbar-gutter:stable_both-edges] -outline-offset-2 sm:px-8"
      >
        <div ref={content} className="mx-auto max-w-3xl" style={{ paddingBottom: 'calc(var(--dock, 116px) + 4.625rem)' }}>
          {segments.map((segment) => {
            const found = matches?.get(segment.id);
            return (
              <TranscriptBlock
                key={segment.id}
                segment={segment}
                active={segment.id === activeId}
                highlights={highlights[segment.id]}
                matches={found?.ranges}
                firstMatch={found?.first}
                currentMatch={found && currentMatch >= found.first && currentMatch < found.first + found.ranges.length ? currentMatch : -1}
                onJump={onJump}
                onToggle={onToggleHighlight}
              />
            );
          })}
          {interim && <TranscriptBlock segment={interim} interim onJump={onJump} />}
          {!segments.length && !interim && <EmptyTranscript first={first} hasAudio={hasAudio} recorded={recorded} finishing={finishing} live={live} paused={paused} />}
        </div>
      </div>
      {!follow && (live || playing) && (
        <button type="button" onClick={() => onFollow(true)} className="absolute bottom-[calc(var(--dock,116px)+2.5rem)] short:bottom-[calc(var(--dock,116px)+1rem)] left-1/2 z-10 inline-flex -translate-x-1/2 items-center gap-1.5 rounded-full border border-line bg-surface px-3 py-1.5 text-sm font-medium transition-colors duration-150 hover:bg-zinc-50">
          <ArrowDown size={14} aria-hidden="true" />
          {live ? 'Back to live' : 'Back to what’s playing'}
        </button>
      )}
      <SelectionToolbar rootRef={scroller} onToggle={onToggleHighlight} />
    </div>
  );
});

function EmptyTranscript({ first, hasAudio, recorded, finishing, live, paused }) {
  let text = first ? 'No lectures yet. Press Record to start your first one.' : 'Nothing recorded yet. Press Record to start this lecture.';
  if (recorded) text = 'No words were transcribed in this recording.';
  if (hasAudio) text = 'The sound was saved, but no words were transcribed. In the full app, open this lecture and choose ⋯ → “Transcribe again from the audio”.';
  if (finishing) text = 'Whisper is still transcribing. The words will show up here.';
  if (live) text = 'Listening. The first words will show up here in a moment.';
  if (paused) text = 'Paused before anything was said. Press Resume to carry on.';
  return (
    <div className="flex flex-col items-center gap-3 py-20 text-center text-muted">
      <Mic size={24} strokeWidth={1.5} aria-hidden="true" />
      <p className="max-w-xs text-sm leading-relaxed">{text}</p>
    </div>
  );
}
