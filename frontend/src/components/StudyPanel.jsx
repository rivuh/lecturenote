import { memo, useRef, useState } from 'react';
import { Bookmark, Check, CircleHelp, PanelRightClose, StickyNote, X } from 'lucide-react';
import { openFullApp } from '../engine/fullApp.js';
import { isDemo } from '../hooks/mode.js';
import { Inline, Markdown } from './Markdown.jsx';
import { cx, IconButton, TimeLink } from './ui.jsx';

const TABS = [
  { id: 'summary', label: 'AI Summary' },
  { id: 'definitions', label: 'Key Definitions' },
  { id: 'tasks', label: 'Tasks & Exam' },
];

export const StudyPanel = memo(function StudyPanel({ lecture, live, recording, focusBookmark, onJump, onToggleDone, onEditBookmark, onRemoveBookmark, onToggleHighlight, onClose }) {
  const [tab, setTab] = useState('summary');
  const tabRefs = useRef({});
  const index = TABS.findIndex((t) => t.id === tab);

  const moveTab = (e) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const next = TABS[(index + step + TABS.length) % TABS.length].id;
    setTab(next);
    tabRefs.current[next].focus();
  };

  return (
    <aside aria-label="Study panel" className="flex h-full w-full flex-col border-l border-line bg-surface">
      <div className="flex h-14 shrink-0 items-stretch border-b border-line pr-1 pl-2">
        <div role="tablist" aria-label="Study notes" onKeyDown={moveTab} className="relative grid flex-1 grid-cols-3">
          {TABS.map(({ id, label }) => (
            <button
              key={id}
              ref={(el) => { tabRefs.current[id] = el; }}
              type="button"
              role="tab"
              id={`tab-${id}`}
              aria-selected={tab === id}
              aria-controls="study-content"
              tabIndex={tab === id ? 0 : -1}
              onClick={() => setTab(id)}
              className={cx('text-xs font-medium whitespace-nowrap -outline-offset-2 transition-colors duration-150', tab === id ? 'text-ink' : 'text-muted hover:text-ink')}
            >
              {label}
            </button>
          ))}
          <span aria-hidden="true" className="absolute -bottom-px left-0 h-0.5 w-1/3 bg-brand transition-transform duration-200" style={{ transform: `translateX(${index * 100}%)` }} />
        </div>
        <IconButton icon={PanelRightClose} label="Close study panel" className="self-center xl:hidden" onClick={onClose} />
      </div>

      <div id="study-content" role="tabpanel" aria-labelledby={`tab-${tab}`} tabIndex={0} className="min-h-0 flex-1 overflow-y-auto px-4 py-4 -outline-offset-2">
        {tab === 'summary' && <Summary study={lecture.study} live={live} onJump={onJump} />}
        {tab === 'definitions' && <Definitions items={lecture.study.definitions} unsorted={Boolean(lecture.study.summaryText)} live={live} onJump={onJump} />}
        {tab === 'tasks' && <Tasks lecture={lecture} live={live} onJump={onJump} onToggleDone={onToggleDone} />}
        {!isDemo && !recording && lecture.segments.length > 0 && (
          <button type="button" onClick={openFullApp} className="mt-5 rounded text-sm font-medium text-brand-deep underline decoration-brand/30 underline-offset-4 transition-colors duration-150 hover:decoration-brand">
            {lecture.study.made ? 'Change these notes in the full app' : 'Make study notes in the full app'}
          </button>
        )}
      </div>

      <SavedMoments lecture={lecture} focusBookmark={focusBookmark} onJump={onJump} onEditBookmark={onEditBookmark} onRemoveBookmark={onRemoveBookmark} onToggleHighlight={onToggleHighlight} />
    </aside>
  );
});

const Heading = ({ children }) => <h3 className="mb-2 font-heading text-sm font-bold tracking-[-0.01em]">{children}</h3>;
const Empty = ({ children }) => <p className="text-sm leading-relaxed text-muted">{children}</p>;

// In real lectures, study notes are made once the lecture is over. The samples fill in as they're "recorded".
const WHEN = 'You can make study notes once the lecture is over.';

function Summary({ study, live, onJump }) {
  if (study.summaryText) return <Markdown text={study.summaryText} onJump={onJump} />;
  if (!study.overview && !study.points.length) {
    if (study.made) return <Empty>These study notes have no summary. The other tabs have the rest.</Empty>;
    if (!isDemo) return <Empty>{live ? WHEN : 'No study notes yet.'}</Empty>;
    return <Empty>{live ? 'Main points will appear here as they come up.' : 'No summary yet. It fills in while you record.'}</Empty>;
  }
  return (
    <>
      {study.overview && <p className="mb-5 text-sm leading-relaxed">{study.overview}</p>}
      <Heading>Main points</Heading>
      <ul className="space-y-3">
        {study.points.map((point) => (
          <li key={point.id} className="text-sm leading-relaxed">
            {point.text}
            <TimeLink t={point.t} onJump={onJump} className="mt-0.5 block" />
          </li>
        ))}
      </ul>
    </>
  );
}

const UNSORTED = 'Nothing was sorted into this tab. AI Summary has the full notes.';

function Definitions({ items, unsorted, live, onJump }) {
  if (!items.length) return <Empty>{unsorted ? UNSORTED : !isDemo && live ? WHEN : live ? 'New terms will appear here when they’re defined.' : 'No definitions in this lecture yet.'}</Empty>;
  return (
    <dl className="divide-y divide-line wrap-anywhere">
      {items.map((item) => (
        <div key={item.id} className="py-3 first:pt-0">
          <dt className="flex items-baseline justify-between gap-3">
            <span className="min-w-0 font-heading text-sm font-bold tracking-[-0.01em]">{item.term}</span>
            {item.t !== undefined && <TimeLink t={item.t} onJump={onJump} />}
          </dt>
          <dd className="mt-1 text-sm leading-relaxed text-zinc-700"><Inline text={item.meaning} onJump={onJump} /></dd>
        </div>
      ))}
    </dl>
  );
}

function Tasks({ lecture, live, onJump, onToggleDone }) {
  const { actions, exam, examText, summaryText } = lecture.study;
  if (!actions.length && !exam.length && !examText) {
    return <Empty>{summaryText ? UNSORTED : !isDemo && live ? WHEN : live ? 'Homework, deadlines and exam hints will appear here when they’re mentioned.' : 'No homework or exam hints in this lecture yet.'}</Empty>;
  }
  return (
    <div className="space-y-6">
      {actions.length > 0 && (
        <section>
          <Heading>Action items</Heading>
          <ul className="space-y-3">
            {actions.map((item) => {
              const done = lecture.done.includes(item.id);
              return (
                <li key={item.key ?? item.id} className="flex gap-2.5">
                  <label className="flex min-w-0 flex-1 cursor-pointer gap-2.5 text-sm leading-relaxed">
                    <span className="relative mt-[3px] size-4 shrink-0">
                      <input type="checkbox" checked={done} onChange={() => onToggleDone(lecture.id, item.id)} className="peer size-4 cursor-pointer appearance-none rounded border border-zinc-400 transition-colors duration-150 checked:border-brand checked:bg-brand" />
                      <Check size={12} strokeWidth={3} aria-hidden="true" className="pointer-events-none absolute top-0.5 left-0.5 text-white opacity-0 peer-checked:opacity-100" />
                    </span>
                    <span className={cx('min-w-0 wrap-anywhere transition-colors duration-150', done && 'text-muted line-through')}>
                      <Inline text={item.text} onJump={onJump} />
                      {item.due && <span className="block text-xs font-medium text-brand-deep">{item.due}</span>}
                    </span>
                  </label>
                  {item.t !== undefined && <TimeLink t={item.t} onJump={onJump} className="mt-1 self-start" />}
                </li>
              );
            })}
          </ul>
        </section>
      )}
      {examText && <Markdown text={examText} onJump={onJump} />}
      {exam.length > 0 && (
        <section>
          <Heading>Exam topics</Heading>
          <ul className="space-y-3">
            {exam.map((item) => (
              <li key={item.id} className="flex gap-2.5 text-sm leading-relaxed">
                <span className="min-w-0 flex-1">{item.text}<span className="block text-xs text-muted">{item.why}</span></span>
                <TimeLink t={item.t} onJump={onJump} className="mt-1 self-start" />
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

// Notes typed in the full app are kept here too, with their own icons
const NOTE_KINDS = {
  important: { Icon: Bookmark, name: 'bookmark', className: 'fill-brand text-brand' },
  confused: { Icon: CircleHelp, name: 'question', className: 'text-brand' },
  note: { Icon: StickyNote, name: 'note', className: 'text-muted' },
};
const noteKind = (moment) => NOTE_KINDS[moment.flag] ?? NOTE_KINDS.important;

function NoteIcon({ moment }) {
  const { Icon, className } = noteKind(moment);
  return <Icon size={14} aria-hidden="true" className={cx('mt-0.5 shrink-0', className)} />;
}

function SavedMoments({ lecture, focusBookmark, onJump, onEditBookmark, onRemoveBookmark, onToggleHighlight }) {
  const marks = lecture.segments.flatMap((seg) => (lecture.highlights[seg.id] ?? []).map((range) => ({
    id: `${seg.id}-${range[0]}`, kind: 'highlight', t: seg.t, segId: seg.id, range, text: seg.text.slice(...range),
  })));
  const moments = [...lecture.bookmarks.map((b) => ({ ...b, flag: b.kind, kind: 'bookmark' })), ...marks].sort((a, b) => a.t - b.t);

  return (
    <section aria-label="Saved moments" className="flex max-h-[42%] shrink-0 flex-col border-t border-line">
      <h2 className="flex justify-between px-4 pt-3 pb-2 font-heading text-sm font-bold tracking-[-0.01em]">
        Saved moments
        <span className="font-sans text-xs font-normal text-muted tabular-nums">{moments.length || ''}</span>
      </h2>
      {moments.length ? (
        <ul className="min-h-0 space-y-0.5 overflow-y-auto px-2 pb-3">
          {moments.map((moment) => (
            <li key={moment.id} className="group flex gap-2 rounded-md px-2 py-1.5 transition-colors duration-150 hover:bg-zinc-50">
              {moment.kind === 'bookmark'
                ? <NoteIcon moment={moment} />
                : <span aria-hidden="true" className="mt-1 h-3 w-3.5 shrink-0 rounded-xs bg-key ring-1 ring-yellow-300" />}
              <div className="min-w-0 flex-1">
                <TimeLink t={moment.t} onJump={onJump} className="block" />
                {moment.kind === 'bookmark' ? (
                  <textarea
                    rows={1}
                    value={moment.note}
                    autoFocus={moment.id === focusBookmark}
                    onChange={(e) => onEditBookmark(lecture.id, moment.id, e.target.value)}
                    onKeyDown={(e) => { if ((e.key === 'Enter' && !e.shiftKey) || e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); e.currentTarget.blur(); } }}
                    placeholder="Add a note"
                    aria-label="Bookmark note"
                    className="-mx-1 block field-sizing-content max-h-32 w-full resize-none rounded px-1 text-sm leading-6 outline-none placeholder:text-muted focus:ring-1 focus:ring-brand"
                  />
                ) : <p className="line-clamp-2 text-sm leading-snug">{moment.text}</p>}
              </div>
              <button
                type="button"
                aria-label={`Remove ${moment.kind === 'bookmark' ? noteKind(moment).name : 'highlight'}`}
                title={`Remove ${moment.kind === 'bookmark' ? noteKind(moment).name : 'highlight'}`}
                onClick={() => (moment.kind === 'bookmark' ? onRemoveBookmark(lecture.id, moment.id) : onToggleHighlight([moment]))}
                className="grid size-6 shrink-0 place-items-center rounded text-muted opacity-0 transition duration-150 group-hover:opacity-100 hover:text-ink focus-visible:opacity-100 pointer-coarse:opacity-100"
              >
                <X size={14} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="px-4 pb-4 text-sm leading-relaxed text-muted">Bookmark a moment or click a sentence to highlight it, and it’s kept here.</p>
      )}
    </section>
  );
}
