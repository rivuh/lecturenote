import { useRef, useState } from 'react';
import { CalendarDays, ChevronDown, Clock } from 'lucide-react';
import { clock, longDate } from '../lib/time.js';
import { cx } from './ui.jsx';

export function LectureHeader({ lecture, courses, duration, onRename, onCourse, follow, onFollow }) {
  // The header reserves room for a scrollbar like the transcript below it, so their edges line up
  return (
    <header className="shrink-0 overflow-hidden border-b border-line px-4 pt-5 pb-3 [scrollbar-gutter:stable_both-edges] sm:px-8 short:py-1">
      <div className="mx-auto max-w-3xl short:flex short:items-center short:gap-4">
        <textarea
          key={lecture.id}
          rows={1}
          value={lecture.title}
          placeholder="Untitled lecture"
          aria-label="Lecture title"
          onChange={(e) => onRename(lecture.id, e.target.value.replace(/\n/g, ' '))}
          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); e.currentTarget.blur(); } }}
          className="-mx-2 block field-sizing-content max-h-24 w-[calc(100%+1rem)] resize-none rounded-md px-2 py-0.5 font-heading text-2xl leading-tight font-bold tracking-tight text-balance outline-none transition-colors duration-150 placeholder:text-muted hover:bg-zinc-100 focus:bg-surface focus:ring-1 focus:ring-brand short:mx-0 short:h-8 short:w-auto short:min-w-0 short:flex-1 short:overflow-hidden short:text-lg short:whitespace-nowrap"
        />
        <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-muted short:mt-0 short:shrink-0 short:flex-nowrap">
          <CoursePicker key={lecture.id} course={lecture.course} courses={courses} onChange={(course) => onCourse(lecture.id, course)} />
          <span className="inline-flex items-center gap-1.5 short:hidden"><CalendarDays size={14} strokeWidth={1.75} aria-hidden="true" />{longDate(lecture.date)}</span>
          <span className="inline-flex items-center gap-1.5 short:hidden"><Clock size={14} strokeWidth={1.75} aria-hidden="true" /><span className="font-mono text-[13px] tabular-nums">{clock(duration)}</span></span>
          <button type="button" role="switch" aria-checked={follow} onClick={() => onFollow(!follow)} className="ml-auto inline-flex items-center gap-2 rounded transition-colors duration-150 hover:text-ink">
            Auto-scroll
            <span aria-hidden="true" className={cx('relative h-4 w-7 rounded-full transition-colors duration-150', follow ? 'bg-brand' : 'bg-zinc-300')}>
              <span className={cx('absolute top-0.5 left-0.5 size-3 rounded-full bg-white transition-transform duration-150', follow && 'translate-x-3')} />
            </span>
          </button>
        </div>
      </div>
    </header>
  );
}

const NEW = ' new'; // course names are trimmed, so none can be this
const tag = 'max-w-56 short:max-w-32 rounded-md border border-line bg-surface py-0.5 pl-2 text-xs font-medium text-ink transition-colors duration-150';

/** The course tag. Pick one of your courses, or "New course…" to type a name. */
function CoursePicker({ course, courses, onChange }) {
  const [naming, setNaming] = useState(false);
  // The arrow keys choose every course they pass, so the one it had stays in the list until you leave,
  // and comes back if you give up on naming a new one
  const before = useRef(course);
  const [kept, setKept] = useState('');
  const opening = () => { before.current = course; setKept(course); };
  if (naming) {
    const done = (e) => {
      const name = e.currentTarget.value.trim() || before.current;
      if (name !== course) onChange(name);
      setKept('');
      setNaming(false);
    };
    return (
      <input
        autoFocus
        aria-label="New course name"
        placeholder="Course name"
        maxLength={200}
        onBlur={done}
        onKeyDown={(e) => {
          if (e.key === 'Escape') { e.stopPropagation(); e.currentTarget.value = ''; }
          if (e.key === 'Escape' || e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); }
        }}
        className={`${tag} pr-2 outline-none focus:ring-1 focus:ring-brand`}
      />
    );
  }
  const names = kept && !courses.includes(kept) ? [...courses, kept].sort((a, b) => a.localeCompare(b)) : courses;
  return (
    <label className="relative inline-flex min-w-0 items-center">
      <span className="sr-only">Course</span>
      <select value={course} onFocus={opening} onPointerDown={opening} onKeyDown={(e) => { if (['Enter', ' ', 'F4'].includes(e.key) || e.altKey) opening(); }} onBlur={() => setKept('')} onChange={(e) => (e.target.value === NEW ? setNaming(true) : onChange(e.target.value))} className={`${tag} appearance-none truncate pr-6 hover:border-zinc-300`}>
        {names.filter(Boolean).map((c) => <option key={c} value={c}>{c}</option>)}
        <option value="">No course</option>
        <option value={NEW}>New course…</option>
      </select>
      <ChevronDown size={12} aria-hidden="true" className="pointer-events-none absolute right-2" />
    </label>
  );
}
