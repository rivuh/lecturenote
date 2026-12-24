import { clock, spokenTime } from '../lib/time.js';

export const cx = (...parts) => parts.filter(Boolean).join(' ');

export function IconButton({ icon: Icon, label, className, size = 18, ...props }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={cx('grid size-8 shrink-0 place-items-center rounded-md text-muted transition-colors duration-150 hover:bg-zinc-100 hover:text-ink disabled:pointer-events-none disabled:opacity-40', className)}
      {...props}
    >
      <Icon size={size} strokeWidth={1.75} aria-hidden="true" />
    </button>
  );
}

/** A clickable time. Jumps the transcript and the timeline to that moment. */
export function TimeLink({ t, onJump, className }) {
  return (
    <button
      type="button"
      onClick={() => onJump(t)}
      aria-label={`Jump to ${spokenTime(t)}`}
      className={cx('rounded font-mono text-xs tabular-nums text-muted transition-colors duration-150 hover:text-brand', className)}
    >
      {clock(t)}
    </button>
  );
}

export function LiveDot({ paused = false, className }) {
  return <span aria-hidden="true" className={cx('inline-block size-2 shrink-0 rounded-full', paused ? 'bg-zinc-400' : 'animate-live bg-live', className)} />;
}
