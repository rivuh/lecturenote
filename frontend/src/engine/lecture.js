import { uid } from './store.js';

const KINDS = ['note', 'important', 'confused'];
const list = (v) => (Array.isArray(v) ? v : []);
const num = (v) => (Number.isFinite(+v) && +v >= 0 ? +v : 0);
const str = (v) => (typeof v === 'string' ? v : '');
const safeId = (v) => str(v).replace(/[^\w-]/g, '').slice(0, 64);

/**
 * Turns a stored record into a well-formed lecture. This must keep every field that
 * cleanLecture() in the current app's app.js keeps, or opening a lecture here would lose it.
 * Times are in milliseconds, as stored.
 */
export function cleanLecture(l) {
  return {
    id: safeId(l?.id) || uid(),
    createdAt: Math.min(num(l.createdAt), Date.now()) || Date.now(),
    updatedAt: Math.min(num(l.updatedAt), Date.now()),
    date: /^\d{4}-\d{2}-\d{2}$/.test(str(l.date)) ? l.date : '',
    course: str(l.course).slice(0, 200),
    title: str(l.title).slice(0, 300) || 'Untitled',
    durationMs: num(l.durationMs),
    segments: list(l.segments).filter((s) => s && typeof s.text === 'string' && s.text.trim()).map((s) => ({ t: num(s.t), text: s.text })),
    notes: list(l.notes).filter((n) => n && typeof n === 'object')
      .map((n) => ({ id: safeId(n.id) || uid(), t: num(n.t), text: str(n.text), kind: KINDS.includes(n.kind) ? n.kind : 'note' })),
    studyNotes: str(l.studyNotes),
    studyModel: str(l.studyModel),
    studyAt: num(l.studyAt),
    audio: list(l.audio).filter((a) => a && typeof a === 'object')
      .map((a) => ({ id: safeId(a.id), t: num(a.t), dur: num(a.dur), mime: str(a.mime).replace(/[^\w/;=,.+ -]/g, '').slice(0, 80) }))
      .filter((a) => a.id),
    extras: Object.fromEntries(['cheatsheet', 'flashcards', 'exam'].filter((k) => typeof l.extras?.[k]?.text === 'string' && l.extras[k].text)
      .map((k) => [k, { text: l.extras[k].text, model: str(l.extras[k].model), at: num(l.extras[k].at) }])),
    slides: Array.isArray(l.slides?.pages)
      ? { name: str(l.slides.name).slice(0, 200) || 'slides.pdf', pages: l.slides.pages.slice(0, 500).map((x) => str(x).slice(0, 20000)) }
      : null,
    chat: list(l.chat).filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.text === 'string')
      .slice(-5000).map((m) => ({ role: m.role, text: m.text, at: num(m.at) })),
    highlights: list(l.highlights).filter((h) => h && typeof h.text === 'string' && h.text)
      .slice(0, 5000).map((h) => ({ t: num(h.t), from: num(h.from), to: num(h.to), text: h.text })),
    levels: str(l.levels).replace(/[^0-9]/g, '').slice(0, 100000),
    done: list(l.done).filter((x) => typeof x === 'string').slice(0, 500).map((x) => x.slice(0, 500)),
  };
}

/** The latest moment anything is saved for. After a crash, durationMs can be a few seconds behind the last line. */
export const lectureEnd = (l) => l.segments.reduce((most, s) => Math.max(most, s.t), Math.max(l.durationMs, audioLength(l)));
export const audioLength = (l) => l.audio.reduce((most, a) => Math.max(most, a.t + a.dur), 0);
