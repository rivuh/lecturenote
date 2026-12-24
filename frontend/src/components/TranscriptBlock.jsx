import { memo, useEffect, useRef } from 'react';
import { Highlighter } from 'lucide-react';
import { layoutText } from '../lib/text.js';
import { cx, TimeLink } from './ui.jsx';

const NONE = [];
const DOUBLE_CLICK = 220; // ms

/** One paragraph of the transcript. `firstMatch` is the search number of its first match. */
export const TranscriptBlock = memo(function TranscriptBlock({
  segment, active, interim = false, highlights = NONE, matches = NONE, firstMatch = 0, currentMatch = -1, onJump, onToggle,
}) {
  const whole = [0, segment.text.length];

  // A click highlights the sentence, but only once it's clear it isn't the start of a double-click,
  // which selects a word instead
  const pending = useRef(null);
  useEffect(() => () => clearTimeout(pending.current), []);
  const nothingSelected = () => window.getSelection().isCollapsed;
  const clickSentence = (e) => {
    clearTimeout(pending.current);
    const el = e.target.closest('[data-sentence]');
    if (!el || interim || e.detail > 1 || !nothingSelected()) return;
    const range = el.dataset.sentence.split(',').map(Number);
    pending.current = setTimeout(() => { if (nothingSelected()) onToggle([{ segId: segment.id, range }]); }, DOUBLE_CLICK);
  };

  return (
    <article
      data-segment={interim ? undefined : segment.id}
      aria-current={active ? 'true' : undefined}
      className={cx('group relative -mx-3 grid scroll-my-24 grid-cols-1 rounded-lg px-3 py-3 transition-colors duration-200 sm:grid-cols-[5.5rem_minmax(0,1fr)]', active && 'bg-brand-tint')}
    >
      <div className="flex items-baseline gap-3 sm:block sm:pt-0.5">
        <TimeLink t={segment.t} onJump={onJump} className={cx('text-[13px] leading-6', active && 'font-medium text-brand')} />
      </div>
      {/* On a touch screen the button always shows, so the words keep clear of it */}
      <div className="min-w-0 sm:pointer-coarse:pr-8">
        {segment.speaker && <p className={cx('mb-0.5 text-sm leading-6 font-semibold', segment.speaker === 'Student' ? 'text-brand-deep' : 'text-ink')}>{segment.speaker}</p>}
        <p data-text={interim ? undefined : segment.id} onClick={clickSentence} className={cx('text-base leading-relaxed break-words', interim && 'text-muted')}>
          {layoutText(segment.text, highlights, matches).map(({ range, pieces }) => (
            <span
              key={pieces[0].from}
              data-sentence={range?.join()}
              className={cx(range && !interim && 'cursor-pointer decoration-yellow-400 decoration-2 underline-offset-4 hover:underline')}
            >
              {pieces.map((piece) => <Piece key={piece.from} {...piece} matchNumber={piece.match < 0 ? null : firstMatch + piece.match} currentMatch={currentMatch} />)}
            </span>
          ))}
          {interim && <span aria-hidden="true" className="ml-0.5 inline-block h-[1.1em] w-0.5 animate-live bg-live align-text-bottom" />}
        </p>
      </div>
      {!interim && (
        <button
          type="button"
          onClick={() => onToggle([{ segId: segment.id, range: whole }])}
          aria-label="Highlight this paragraph"
          title="Highlight this paragraph"
          className="absolute top-2.5 right-2 grid size-7 place-items-center rounded-md border border-line bg-surface text-muted opacity-0 transition duration-150 group-hover:opacity-100 hover:text-ink focus-visible:opacity-100 pointer-coarse:opacity-100"
        >
          <Highlighter size={14} strokeWidth={1.75} aria-hidden="true" />
        </button>
      )}
    </article>
  );
});

function Piece({ text, highlighted, matchNumber, currentMatch }) {
  let content = text;
  if (matchNumber !== null) {
    content = (
      <mark data-match={matchNumber} className={cx('rounded-xs', matchNumber === currentMatch ? 'bg-brand text-white' : 'bg-blue-200')}>{text}</mark>
    );
  }
  return highlighted ? <mark className="bg-key box-decoration-clone py-0.5">{content}</mark> : content;
}
