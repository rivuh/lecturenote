import { useMemo } from 'react';
import { audioLength } from '../../engine/lecture.js';
import * as library from '../../engine/library.js';
import { rememberCourse, settings } from '../../engine/settings.js';
import { uid, useStore } from '../../engine/store.js';
import { readStudyNotes } from '../../lib/studyNotes.js';
import { addRange, covers, removeRange } from '../../lib/text.js';
import { longDate, today } from '../../lib/time.js';

/* Saved lectures use milliseconds and have no speakers or paragraph ids. The interface works in seconds, with both. */

const PACE = 2; // words per second, to guess when a line ends
const views = new WeakMap(); // saved lecture → what's shown
const lines = new WeakMap(); // saved line → what's shown, reused so unchanged paragraphs don't redraw
const notesRead = new Map(); // study notes text → its sections

function lineView(raw, index, next) {
  const guess = raw.t + (raw.text.split(/\s+/).length / PACE) * 1000;
  const end = Math.max(raw.t + 300, next ? Math.min(next.t, guess) : guess) / 1000;
  const old = lines.get(raw);
  if (old?.end === end) return old;
  const view = { id: `line-${index}`, t: raw.t / 1000, end, speaker: null, text: raw.text };
  lines.set(raw, view);
  return view;
}

const indexOfLine = (id) => Number(id.slice('line-'.length));
/** Where a saved highlight is in a line now, or null. Correcting a word before it moves it along. */
function place(line, h) {
  if (line.t !== h.t) return null;
  if (line.text.slice(h.from, h.to) === h.text) return [h.from, h.to];
  let best = -1;
  for (let at = line.text.indexOf(h.text); at >= 0; at = line.text.indexOf(h.text, at + 1)) {
    if (best < 0 || Math.abs(at - h.from) < Math.abs(best - h.from)) best = at;
  }
  return best < 0 ? null : [best, best + h.text.length];
}

function studyView(markdown) {
  if (!markdown.trim()) return null;
  if (!notesRead.has(markdown)) notesRead.set(markdown, readStudyNotes(markdown));
  return notesRead.get(markdown);
}

function view(l) {
  if (views.has(l)) return views.get(l);
  const inOrder = l.segments.map((raw, index) => ({ raw, index })).sort((a, b) => a.raw.t - b.raw.t);
  const segments = inOrder.map(({ raw, index }, i) => lineView(raw, index, inOrder[i + 1]?.raw));
  const highlights = {};
  for (const h of l.highlights) {
    // Only where the words are still the same: a transcript can be corrected or made again
    const index = l.segments.findIndex((line) => place(line, h));
    if (index < 0) continue;
    const id = `line-${index}`;
    highlights[id] = addRange(l.segments[index].text, highlights[id] ?? [], place(l.segments[index], h));
  }
  const study = studyView(l.studyNotes);
  const shown = {
    id: l.id,
    title: l.title,
    course: l.course,
    date: l.date || today(new Date(l.createdAt)),
    createdAt: l.createdAt,
    duration: Math.max(l.durationMs, audioLength(l)) / 1000,
    segments,
    highlights,
    bookmarks: l.notes.map((n) => ({ id: n.id, t: n.t / 1000, note: n.text, kind: n.kind })),
    study: {
      overview: '', points: [], exam: [],
      made: Boolean(study),
      summaryText: study?.summaryText ?? '',
      examText: study?.examText ?? '',
      definitions: study?.definitions ?? [],
      actions: study?.actions ?? [],
    },
    done: l.done,
    levels: l.levels,
    hasAudio: l.audio.length > 0,
  };
  views.set(l, shown);
  return shown;
}

const rename = (id, title) => library.update(id, () => ({ title: title.slice(0, 300) }));
const setCourse = (id, course) => { library.update(id, () => ({ course: course.slice(0, 200) })); rememberCourse(course); };

async function createLecture() {
  const course = settings().lastCourse || '';
  const date = today();
  const sameDay = library.lectures.get().filter((l) => l.date === date && l.course === course).length;
  const title = `${course ? `${course} ` : ''}Lecture, ${longDate(date)}${sameDay ? ` (${sameDay + 1})` : ''}`;
  return view(await library.create({ course, date, title }));
}

function toggleHighlight(id, parts) {
  library.update(id, (l) => {
    const now = view(l).highlights;
    const allOn = parts.every(({ segId, range }) => covers(now[segId] ?? [], range));
    let highlights = l.highlights;
    for (const { segId, range } of parts) {
      const line = l.segments[indexOfLine(segId)];
      if (!line) continue;
      const ranges = (allOn ? removeRange : addRange)(line.text, now[segId] ?? [], range);
      highlights = [
        ...highlights.filter((h) => !place(line, h)),
        ...ranges.map(([from, to]) => ({ t: line.t, from, to, text: line.text.slice(from, to) })),
      ];
    }
    return { highlights };
  });
}

// A bookmark is saved as an Important mark, so the study notes pay attention to it like any other
const addBookmark = (id, b) => library.update(id, (l) => {
  const t = Math.round(b.t * 1000);
  return { notes: [...l.notes, { id: b.id ?? uid(), t, text: b.note, kind: 'important' }], durationMs: Math.max(l.durationMs, t) };
});
const editBookmark = (id, bookmarkId, text) => library.update(id, (l) => ({ notes: l.notes.map((n) => (n.id === bookmarkId ? { ...n, text } : n)) }));
const removeBookmark = (id, bookmarkId) => library.update(id, (l) => ({ notes: l.notes.filter((n) => n.id !== bookmarkId) }));
const toggleDone = (id, item) => library.update(id, (l) => ({ done: l.done.includes(item) ? l.done.filter((x) => x !== item) : [...l.done, item] }));

const actions = {
  createLecture, rename, setCourse, toggleHighlight, addBookmark, editBookmark, removeBookmark, toggleDone,
  discard: library.discardEmpty, firstOpen: library.lastOpened, opened: library.rememberOpened,
};

export function useLibrary() {
  const saved = useStore(library.lectures);
  return useMemo(() => ({ ...actions, lectures: saved.map(view) }), [saved]);
}
