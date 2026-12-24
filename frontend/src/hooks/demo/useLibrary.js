import { useCallback, useState } from 'react';
import { sampleLectures } from '../../data/lectures.js';
import { addRange, covers, removeRange } from '../../lib/text.js';
import { today } from '../../lib/time.js';

const emptyStudy = { overview: '', points: [], definitions: [], actions: [], exam: [] };
const firstOpen = () => sampleLectures[0].id;
const ignore = () => {};
const byTime = (a, b) => a.t - b.t;

/** All lectures, and every change that can be made to one. Kept in memory for now. */
export function useLibrary() {
  const [lectures, setLectures] = useState(sampleLectures);

  const update = useCallback((id, change) => {
    setLectures((all) => all.map((l) => (l.id === id ? { ...l, ...change(l) } : l)));
  }, []);

  const createLecture = useCallback((course) => {
    const lecture = {
      id: crypto.randomUUID(), course, title: '', date: today(), duration: 0,
      segments: [], highlights: {}, bookmarks: [], study: emptyStudy, done: [], linesUsed: {},
    };
    setLectures((all) => [lecture, ...all]);
    return lecture;
  }, []);

  /** Adds newly heard lines and their study items. Lines already added are ignored. */
  const addLines = useCallback((id, lines) => {
    update(id, (l) => {
      const have = new Set(l.segments.map((s) => s.id));
      const fresh = lines.filter((line) => !have.has(line.id));
      if (!fresh.length) return {};
      const collect = (key) => fresh.filter((line) => line[key]).map((line) => {
        const item = typeof line[key] === 'string' ? { text: line[key] } : line[key];
        return { ...item, id: `${line.id}-${key}`, t: line.t };
      });
      return {
        segments: [...l.segments, ...fresh],
        study: {
          ...l.study,
          points: [...l.study.points, ...collect('point')],
          definitions: [...l.study.definitions, ...collect('define')],
          actions: [...l.study.actions, ...collect('action')],
          exam: [...l.study.exam, ...collect('exam')],
        },
      };
    });
  }, [update]);

  const finishRecording = useCallback((id, duration, course, linesUsed) => {
    update(id, (l) => ({ duration, linesUsed: { ...l.linesUsed, [course]: linesUsed } }));
  }, [update]);

  const rename = useCallback((id, title) => update(id, () => ({ title })), [update]);
  const setCourse = useCallback((id, course) => update(id, () => ({ course })), [update]);

  /** Highlights the given ranges, or clears them if they were all highlighted already. */
  const toggleHighlight = useCallback((id, parts) => {
    update(id, (l) => {
      const allOn = parts.every(({ segId, range }) => covers(l.highlights[segId] ?? [], range));
      const highlights = { ...l.highlights };
      for (const { segId, range } of parts) {
        const { text } = l.segments.find((s) => s.id === segId);
        highlights[segId] = (allOn ? removeRange : addRange)(text, highlights[segId] ?? [], range);
      }
      return { highlights };
    });
  }, [update]);

  const addBookmark = useCallback((id, bookmark) => {
    update(id, (l) => ({ bookmarks: [...l.bookmarks, bookmark].sort(byTime) }));
  }, [update]);
  const editBookmark = useCallback((id, bookmarkId, note) => {
    update(id, (l) => ({ bookmarks: l.bookmarks.map((b) => (b.id === bookmarkId ? { ...b, note } : b)) }));
  }, [update]);
  const removeBookmark = useCallback((id, bookmarkId) => {
    update(id, (l) => ({ bookmarks: l.bookmarks.filter((b) => b.id !== bookmarkId) }));
  }, [update]);

  const toggleDone = useCallback((id, actionId) => {
    update(id, (l) => ({ done: l.done.includes(actionId) ? l.done.filter((a) => a !== actionId) : [...l.done, actionId] }));
  }, [update]);

  return {
    lectures, createLecture, addLines, finishRecording, rename, setCourse,
    toggleHighlight, addBookmark, editBookmark, removeBookmark, toggleDone,
    firstOpen, opened: ignore, discard: ignore,
  };
}
