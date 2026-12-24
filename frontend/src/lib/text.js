// Highlights are stored per paragraph as sorted, non-overlapping [start, end) character ranges.

/** Sorts ranges, trims spaces off their ends, and joins ranges with only spaces between them. */
function tidy(text, ranges) {
  const out = [];
  const trimmed = ranges.map(([from, to]) => {
    while (from < to && /\s/.test(text[from])) from++;
    while (to > from && /\s/.test(text[to - 1])) to--;
    return [from, to];
  });
  for (const [from, to] of trimmed.filter(([a, b]) => b > a).sort((a, b) => a[0] - b[0])) {
    const last = out.at(-1);
    if (last && !text.slice(last[1], from).trim()) last[1] = Math.max(last[1], to);
    else out.push([from, to]);
  }
  return out;
}

export const covers = (ranges, [from, to]) => ranges.some(([a, b]) => a <= from && b >= to);
export const addRange = (text, ranges, range) => tidy(text, [...ranges, range]);
export const removeRange = (text, ranges, [from, to]) =>
  tidy(text, ranges.flatMap(([a, b]) => [[a, Math.min(b, from)], [Math.max(a, to), b]].filter(([x, y]) => y > x)));

/** [start, end) of each sentence, without the space after it. */
export function sentences(text) {
  const out = [];
  for (const match of text.matchAll(/\S.*?(?:[.?!]+[”’")]*(?=\s|$)|$)/gs)) {
    if (match[0]) out.push([match.index, match.index + match[0].length]);
  }
  return out;
}

/** [start, end) of each place `query` appears, ignoring case and curly or straight apostrophes. */
export function findMatches(text, query) {
  const q = query.trim();
  if (!q) return [];
  const pattern = q
    .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    .replace(/['’]/g, "['’]")
    .replace(/\s+/g, '\\s+');
  return [...text.matchAll(new RegExp(pattern, 'giu'))].map((m) => [m.index, m.index + m[0].length]);
}

/** Cuts text into sentences, each cut into pieces that are uniformly highlighted and matched. */
export function layoutText(text, highlights, matches) {
  const cuts = [...new Set([0, text.length, ...sentences(text).flat(), ...highlights.flat(), ...matches.flat()])].sort((a, b) => a - b);
  const bounds = sentences(text);
  const groups = [];
  for (let i = 0; i < cuts.length - 1; i++) {
    const [from, to] = [cuts[i], cuts[i + 1]];
    const sentence = bounds.findIndex(([a, b]) => from >= a && to <= b);
    const piece = {
      from,
      text: text.slice(from, to),
      highlighted: covers(highlights, [from, to]),
      match: matches.findIndex((m) => covers([m], [from, to])),
    };
    if (groups.length && groups.at(-1).sentence === sentence) groups.at(-1).pieces.push(piece);
    else groups.push({ sentence, range: bounds[sentence], pieces: [piece] });
  }
  return groups;
}
