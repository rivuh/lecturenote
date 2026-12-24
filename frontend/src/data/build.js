// Turns plain lists of lines into timed transcripts, so the sample timestamps
// match how long the words would really take to say.

const WORDS_PER_SECOND = 1.85; // about 110 words a minute, with time for the board

export const prof = (text, extra) => ({ speaker: 'Professor', text, ...extra });
export const student = (text, extra) => ({ speaker: 'Student', text, ...extra });

const wordCount = (text) => text.split(/\s+/).length;

/** Gives each line an id, a start and an end. `pause` on a line is silence before it, in seconds. */
export function timeLines(lines, { id, start = 0, pace = WORDS_PER_SECOND } = {}) {
  let clock = start;
  return lines.map(({ pause = 1, ...line }, i) => {
    const t = i === 0 ? start : Math.ceil(clock + pause);
    const end = t + wordCount(line.text) / pace;
    clock = end;
    return { ...line, id: `${id}-${i}`, t, end };
  });
}

/** Builds a sample lecture. Study items point at a line's `key`, which becomes a time here. */
export function buildLecture({ id, lines, study, highlight = [], bookmarks = [], ...rest }) {
  const segments = timeLines(lines, { id });
  const byKey = new Map(segments.filter((s) => s.key).map((s) => [s.key, s]));
  const find = (key) => {
    const seg = byKey.get(key);
    if (!seg) throw new Error(`Sample lecture ${id}: no line has the key "${key}"`);
    return seg;
  };
  const place = (items = []) => items.map(({ at, ...item }, i) => ({ ...item, id: `${id}-${at}-${i}`, t: find(at).t }));

  const highlights = {};
  for (const { at, text } of highlight) {
    const seg = find(at);
    const from = seg.text.indexOf(text);
    if (from < 0) throw new Error(`Sample lecture ${id}: "${text}" isn't in the line "${at}"`);
    (highlights[seg.id] ||= []).push([from, from + text.length]);
  }

  return {
    ...rest,
    id,
    segments,
    duration: Math.ceil(segments.at(-1).end) + 2,
    highlights,
    bookmarks: place(bookmarks),
    study: {
      overview: study.overview,
      points: place(study.points),
      definitions: place(study.definitions),
      actions: place(study.actions),
      exam: place(study.exam),
    },
    done: [],
    linesUsed: {}, // how much of each course's live script this lecture has heard
  };
}
