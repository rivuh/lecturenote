// Study notes are saved as Markdown with set headings (see STYLE_BRIEF in the current app's app.js).
// This sorts them into the study panel's tabs. Models don't always keep to the format, so whatever
// can't be sorted goes in the summary: nothing they wrote may be hidden.

export const TIMES = /\[(\d{1,2}(?::[0-5]\d){1,2})\]/g;
/** "12:31" or "1:02:03" → seconds */
export const parseTime = (text) => text.split(':').reduce((sum, n) => sum * 60 + Number(n), 0);

const KNOWN = /^(summary|key points|key terms|things you flagged|practice questions|to[ -]?do)$/i;
const NOTHING = /^\W*nothing mentioned\W*$/i;
const plain = (text) => text.replace(/\*\*|`/g, '').trim();
const heading = (text) => plain(text).replace(/^\d+[.)]\s+/, '').replace(/:$/, '').trim();

function readSections(markdown) {
  const sections = [{ title: '', lines: [] }];
  for (const line of markdown.replaceAll('\r', '').split('\n')) {
    const [, marks, text] = line.match(/^\s{0,3}(#{1,4})\s+(.*?)(?:\s+#+)?\s*$/) ?? [];
    if (marks && (marks.length === 2 || KNOWN.test(heading(text)))) sections.push({ title: heading(text), lines: [] });
    else sections.at(-1).lines.push(line);
  }
  return sections;
}

/** The section's bullets as { text, nested }, with lines that carry on a bullet joined to it, and the rest as written. */
function readList(lines) {
  const items = [];
  const rest = [];
  let open = null;
  for (const line of lines) {
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) { open = null; continue; } // a dividing line
    const bullet = line.match(/^(\s*)(?:[-*+]|\d+[.)])\s+(.*)$/);
    if (bullet) {
      open = { text: bullet[2].trim(), nested: bullet[1].length > 1 && items.length > 0 };
      items.push(open);
    } else if (!line.trim()) open = null;
    else if (open && !/^\s*#/.test(line)) open.text += ` ${line.trim()}`;
    else { open = null; rest.push(line); }
  }
  return { items, rest };
}

export function readStudyNotes(markdown) {
  const summary = [];
  const exam = [];
  const definitions = [];
  const actions = [];
  const alsoShow = (title, lines) => {
    const text = lines.join('\n').trim();
    if (text && !NOTHING.test(text)) summary.push(title ? `## ${title}\n${text}` : text);
  };

  for (const { title, lines } of readSections(markdown)) {
    if (/^key terms/i.test(title)) {
      const { items, rest } = readList(lines);
      const terms = [];
      for (const { text, nested } of items) {
        const [, term, meaning] = text.match(/^\*\*(.+?):?\*\*\s*:?\s*(.*)$/) ?? [];
        if (nested && terms.length) terms.at(-1).meaning += ` ${text}`;
        else if (term) terms.push({ term: plain(term), meaning });
        else rest.push(`- ${text}`);
      }
      definitions.push(...terms);
      alsoShow(title, rest);
    } else if (/^to[ -]?do/i.test(title)) {
      const { items, rest } = readList(lines);
      actions.push(...items.map(({ text }) => text.replace(/^\[[ xX]\]\s+/, '')).filter((text) => text && !NOTHING.test(text)));
      alsoShow(title, rest);
    } else if (/^practice questions/i.test(title)) exam.push(`## ${title}\n${lines.join('\n').trim()}`);
    else alsoShow(/^summary$/i.test(title) ? '' : title, lines);
  }
  return {
    summaryText: summary.join('\n\n'),
    examText: exam.join('\n\n'),
    definitions: definitions.map((d, i) => ({ id: `term-${i}`, ...d })),
    // The text is the id, so a tick stays with its task when the notes are made again. Saved ids are at most 500 long.
    actions: actions.map((text, i) => ({ id: plain(text).slice(0, 500), key: `todo-${i}`, text })),
  };
}
