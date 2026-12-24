import { useEffect, useRef } from 'react';
import { Bookmark, Circle, Pause, Play, Square } from 'lucide-react';
import { clock } from '../lib/time.js';
import { LiveWaveform } from './LiveWaveform.jsx';
import { Timeline } from './Timeline.jsx';
import { cx, LiveDot } from './ui.jsx';

const SPEEDS = [1, 1.25, 1.5, 2];
const button = 'inline-flex h-9 shrink-0 items-center justify-center gap-2 rounded-lg px-3 text-sm font-medium transition-colors duration-150 disabled:opacity-40';
const outlined = `${button} border border-line bg-surface hover:bg-zinc-50`;

/** The floating audio bar. It shows the live waveform while recording and the scrubbable timeline otherwise. */
export function AudioDock({ session, sessionTitle, viewingSession, elapsed, now, lecture, segments, levelAt, status, warn, finishing, duration, player, onRecord, onPause, onFinish, onBookmark, onSeek, onJump, onGoToSession }) {
  const recording = session?.status === 'recording';
  const position = player.position ?? (viewingSession ? elapsed : 0);

  // The bar grows when it has something to say. What floats above it follows, through --dock.
  const bar = useRef(null);
  useEffect(() => {
    const el = bar.current;
    const observer = new ResizeObserver(() => el.parentElement.style.setProperty('--dock', `${el.offsetHeight}px`));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <section ref={bar} aria-label="Audio" className="@container absolute inset-x-3 bottom-3 z-20 mx-auto max-w-3xl rounded-xl border border-line bg-white/80 px-4 pt-2 pb-3 shadow-sm backdrop-blur-md select-none sm:inset-x-6 sm:bottom-5 short:bottom-2 short:flex-wrap short:items-center short:gap-x-4 short:py-1.5 short:sm:flex">
      <div className="flex min-w-0 items-center gap-3 short:flex-1">
        <span className="mt-3 inline-flex w-[4.75rem] items-center gap-1.5 font-mono text-[13px] tabular-nums" data-timer>
          {recording && <LiveDot />}
          {clock(recording ? elapsed : position)}
        </span>
        {recording ? (
          <LiveWaveform now={now} levelAt={levelAt} focus={viewingSession ? player.position : null} bookmarks={viewingSession ? lecture.bookmarks : []} onJump={onJump} />
        ) : (
          <Timeline segments={segments} levels={lecture.levels} duration={duration} position={position} bookmarks={lecture.bookmarks} highlights={lecture.highlights} onSeek={onSeek} onJump={onJump} />
        )}
        {!recording && <span className="mt-3 hidden font-mono text-[13px] text-muted tabular-nums @md:inline">{clock(duration)}</span>}
      </div>

      {(status || finishing) && (
        <p role={warn ? 'alert' : undefined} className={cx('mt-2 text-xs leading-relaxed short:order-last short:mt-1 short:w-full short:leading-tight', warn ? 'font-medium text-red-700' : 'text-muted')}>
          {status || 'Whisper is transcribing the end of the recording. Keep this tab open until it’s done.'}
        </p>
      )}

      <div className="mt-2.5 flex flex-wrap items-center gap-2 short:sm:mt-0 short:sm:flex-nowrap">
        {recording ? (
          <button type="button" onClick={onPause} className={outlined}><Pause size={16} aria-hidden="true" />Pause</button>
        ) : (
          <button type="button" onClick={onRecord} className={`${button} bg-brand font-semibold text-white hover:bg-brand-deep`}>
            <Circle size={12} aria-hidden="true" className="fill-current" />{session ? 'Resume' : 'Record'}
          </button>
        )}
        {session && (
          <button type="button" onClick={onFinish} aria-label="Finish" className={outlined}>
            <Square size={12} aria-hidden="true" className="fill-current" /><span className={cx(!recording && 'hidden @md:inline')}>Finish</span>
          </button>
        )}

        {!recording && (
          <>
            <button type="button" onClick={player.toggle} disabled={!duration || Boolean(player.unavailable)} aria-label={player.playing ? 'Pause playback' : 'Play'} title={player.unavailable || (player.playing ? 'Pause playback (Space)' : 'Play (Space)')} className={cx(outlined, 'w-9 px-0')}>
              {player.playing ? <Pause size={16} aria-hidden="true" className="fill-current" /> : <Play size={16} aria-hidden="true" className="translate-x-px fill-current" />}
            </button>
            <SpeedPicker speed={player.speed} onSpeed={player.setSpeed} />
          </>
        )}
        {session && !viewingSession && (
          <button type="button" onClick={onGoToSession} title="Go to the recording" className={cx('min-w-0 flex-1 basis-0 truncate rounded text-left text-sm text-muted underline decoration-zinc-300 underline-offset-4 transition-colors duration-150 hover:text-ink', !recording && 'hidden @xl:block')}>
            {sessionTitle}
          </button>
        )}

        <button type="button" onClick={onBookmark} disabled={!recording && !lecture.id} aria-label="Bookmark Moment" title="Bookmark this moment (B)" className={cx(outlined, 'ml-auto')}>
          <Bookmark size={16} strokeWidth={1.75} aria-hidden="true" /><span className="hidden @xl:inline short:hidden!">Bookmark Moment</span>
        </button>
      </div>
    </section>
  );
}

function SpeedPicker({ speed, onSpeed }) {
  const next = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length];
  return (
    <>
      <div role="group" aria-label="Playback speed" className="hidden rounded-lg border border-line bg-surface p-0.5 @lg:flex short:hidden!">
        {SPEEDS.map((s) => (
          <button key={s} type="button" aria-pressed={s === speed} onClick={() => onSpeed(s)} className={cx('h-[30px] rounded-md px-2 font-mono text-xs transition-colors duration-150', s === speed ? 'bg-brand-tint font-medium text-brand-deep' : 'text-muted hover:text-ink')}>
            {s}x
          </button>
        ))}
      </div>
      <button type="button" onClick={() => onSpeed(next)} aria-label={`Playback speed ${speed}x. Change to ${next}x`} className={cx(outlined, 'w-12 px-0 font-mono text-xs @lg:hidden short:inline-flex!')}>{speed}x</button>
    </>
  );
}
