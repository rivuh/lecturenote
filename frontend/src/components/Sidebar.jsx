import { memo, useEffect, useState } from 'react';
import { ChevronRight, Folder, FolderOpen, PanelLeftClose, Plus } from 'lucide-react';
import { roughDuration, shortDate } from '../lib/time.js';
import { openFullApp } from '../engine/fullApp.js';
import { isDemo } from '../hooks/mode.js';
import { cx, IconButton, LiveDot } from './ui.jsx';

const RECENT_COUNT = 3;
const newestFirst = (a, b) => b.date.localeCompare(a.date) || (b.createdAt ?? 0) - (a.createdAt ?? 0);

export const Sidebar = memo(function Sidebar({ courses, lectures, currentId, session, onSelect, onNewRecording, onClose }) {
  const recent = [...lectures].sort(newestFirst).slice(0, RECENT_COUNT);
  const currentCourse = lectures.find((l) => l.id === currentId)?.course;
  const itemProps = (lecture) => ({
    lecture,
    active: lecture.id === currentId,
    status: session?.lectureId === lecture.id ? session.status : null,
    onSelect,
  });

  return (
    <nav aria-label="Lectures" className="flex h-full w-full flex-col border-r border-line bg-surface">
      <div className="flex h-14 shrink-0 items-center justify-between pr-2 pl-4">
        <span className="font-heading text-[15px] font-bold tracking-[-0.01em]">Lecture Notes</span>
        <IconButton icon={PanelLeftClose} label="Hide sidebar" onClick={onClose} />
      </div>

      <div className="px-3 pb-3">
        {session ? (
          <button type="button" onClick={() => onSelect(session.lectureId)} className="flex h-9 w-full items-center justify-center gap-2 rounded-lg border border-line text-sm font-medium transition-colors duration-150 hover:bg-zinc-50">
            <LiveDot paused={session.status === 'paused'} />
            {session.status === 'paused' ? 'Go to paused recording' : 'Go to recording'}
          </button>
        ) : (
          <button type="button" onClick={onNewRecording} className="flex h-9 w-full items-center justify-center gap-1.5 rounded-lg bg-brand text-sm font-semibold text-white transition-colors duration-150 hover:bg-brand-deep">
            <Plus size={16} strokeWidth={2.25} aria-hidden="true" />
            New Recording
          </button>
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-4">
        {!lectures.length && <p className="px-2 py-2 text-sm leading-relaxed text-muted">Your lectures will be listed here, sorted by course.</p>}
        {lectures.length > 0 && <h2 className="px-2 pt-2 pb-1 text-xs font-medium text-muted">Recent</h2>}
        <ul>
          {recent.map((lecture) => <li key={lecture.id}><LectureItem {...itemProps(lecture)} /></li>)}
        </ul>
        {lectures.length > 0 && <h2 className="px-2 pt-5 pb-1 text-xs font-medium text-muted">Courses</h2>}
        <ul className="space-y-0.5">
          {courses.map((course) => (
            <CourseFolder key={course} course={course} startOpen={course === currentCourse} lectures={lectures.filter((l) => l.course === course).sort(newestFirst)} itemProps={itemProps} />
          ))}
        </ul>
      </div>

      {isDemo ? (
        <p className="border-t border-line px-4 py-3 text-xs leading-relaxed text-muted">
          Preview with sample lectures. Recording is simulated, and changes are lost when you reload.
        </p>
      ) : (
        <div className="border-t border-line p-2">
          <button type="button" disabled={Boolean(session)} onClick={openFullApp} className="w-full rounded-md px-2 py-1.5 text-left transition-colors duration-150 hover:bg-zinc-100 disabled:opacity-60 disabled:hover:bg-transparent">
            <span className="block text-sm">Open the full app</span>
            <span className="block text-xs leading-relaxed text-muted">{session ? 'Finish the recording first' : 'Settings, study notes, import and backups'}</span>
          </button>
        </div>
      )}
    </nav>
  );
});

function LectureItem({ lecture, active, status, onSelect }) {
  return (
    <button
      type="button"
      onClick={() => onSelect(lecture.id)}
      aria-current={active ? 'page' : undefined}
      className={cx('block w-full rounded-md px-2 py-1.5 text-left transition-colors duration-150', active ? 'bg-brand-tint' : 'hover:bg-zinc-100')}
    >
      <span className={cx('block truncate text-sm', active ? 'font-medium text-brand-deep' : 'text-ink')}>{lecture.title || 'Untitled lecture'}</span>
      <span className="flex items-center gap-1.5 text-xs text-muted">
        {status ? (
          <><LiveDot paused={status === 'paused'} />{status === 'paused' ? 'Paused' : 'Recording'}</>
        ) : (
          <><span>{shortDate(lecture.date)}</span><span className="ml-auto">{roughDuration(lecture.duration)}</span></>
        )}
      </span>
    </button>
  );
}

function CourseFolder({ course, startOpen, lectures, itemProps }) {
  const [open, setOpen] = useState(startOpen);
  useEffect(() => { if (startOpen) setOpen(true); }, [startOpen]); // the open lecture is always in an open folder at first
  const FolderIcon = open ? FolderOpen : Folder;
  return (
    <li>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm transition-colors duration-150 hover:bg-zinc-100"
      >
        <FolderIcon size={16} strokeWidth={1.75} aria-hidden="true" className="shrink-0 text-muted" />
        <span className="min-w-0 flex-1 truncate">{course || 'No course'}</span>
        <ChevronRight size={14} aria-hidden="true" className={cx('shrink-0 text-muted transition-transform duration-150', open && 'rotate-90')} />
      </button>
      <div className={cx('grid transition-[grid-template-rows] duration-200', open ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]')} inert={!open}>
        <ul className="ml-4 overflow-hidden border-l border-line pl-1.5">
          {lectures.map((lecture) => <li key={lecture.id}><LectureItem {...itemProps(lecture)} /></li>)}
        </ul>
      </div>
    </li>
  );
}
