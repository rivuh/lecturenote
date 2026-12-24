import { Fragment } from 'react';
import { parseTime, TIMES } from '../lib/studyNotes.js';

/** Bold, italics, code and [12:31] times. Everything else, including any HTML, is shown as plain text. */
export function Inline({ text, onJump }) {
  const pieces = text.split(/(\*\*[^*]+\*\*|`[^`]+`|\[\d{1,2}(?::[0-5]\d){1,2}\]|(?<![*\w])\*[^*\s][^*]*\*(?!\*)|(?<![_\w])_[^_\s][^_]*_(?!\w))/g);
  return pieces.map((piece, i) => {
    if (/^\*\*[^*]+\*\*$/.test(piece)) return <strong key={i} className="font-semibold"><Inline text={piece.slice(2, -2)} onJump={onJump} /></strong>;
    if (/^`[^`]+`$/.test(piece)) return <code key={i} className="rounded bg-zinc-100 px-1 font-mono text-[0.9em]">{piece.slice(1, -1)}</code>;
    if (/^(\*[^*]+\*|_[^_]+_)$/.test(piece)) return <em key={i}>{piece.slice(1, -1)}</em>;
    if (piece.match(TIMES)?.[0] === piece) {
      const time = piece.slice(1, -1);
      return <button key={i} type="button" aria-label={`Jump to ${time}`} onClick={() => onJump(parseTime(time))} className="rounded font-mono text-xs text-brand-deep tabular-nums transition-colors duration-150 hover:underline">{time}</button>;
    }
    return <Fragment key={i}>{piece}</Fragment>;
  });
}

/** The parts of Markdown study notes use: headings, lists, tables, code and paragraphs. */
export function Markdown({ text, onJump }) {
  const inline = (t) => <Inline text={t} onJump={onJump} />;
  return (
    <div className="space-y-3 text-sm leading-relaxed break-words">
      {parseBlocks(text).map((block, i) => {
        if (block.type === 'heading') {
          const Tag = block.level <= 2 ? 'h3' : 'h4';
          return <Tag key={i} className={block.level <= 2 ? 'pt-2 font-heading text-sm font-bold tracking-[-0.01em]' : 'pt-1 font-semibold'}>{inline(block.text)}</Tag>;
        }
        if (block.type === 'list') {
          return (
            <ul key={i} className="space-y-1.5">
              {block.items.map((item, j) => (
                <li key={j} className="flex gap-2" style={{ paddingLeft: `${item.depth * 0.9}rem` }}>
                  <span aria-hidden="true" className="shrink-0 text-muted tabular-nums">{item.marker}</span>
                  <span className="min-w-0">{inline(item.text)}</span>
                </li>
              ))}
            </ul>
          );
        }
        if (block.type === 'quote') return <blockquote key={i} className="border-l-2 border-line pl-3 text-muted">{inline(block.text)}</blockquote>;
        if (block.type === 'option') return <p key={i} className="-mt-1.5 pl-6">{inline(block.text)}</p>;
        if (block.type === 'code') return <pre key={i} className="overflow-x-auto rounded-md bg-zinc-100 p-2 font-mono text-xs">{block.text}</pre>;
        if (block.type === 'table') {
          const [head, ...rows] = block.rows;
          return (
            <div key={i} className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead><tr>{head.map((c, j) => <th key={j} className="border border-line bg-zinc-50 px-2 py-1 font-semibold">{inline(c)}</th>)}</tr></thead>
                <tbody>{rows.map((row, r) => <tr key={r}>{row.map((c, j) => <td key={j} className="border border-line px-2 py-1 align-top">{inline(c)}</td>)}</tr>)}</tbody>
              </table>
            </div>
          );
        }
        return <p key={i}>{inline(block.text)}</p>;
      })}
    </div>
  );
}

const isRow = (l) => /^\s*\|.*\|\s*$/.test(l ?? '');
const isRule = (l) => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(l ?? '');
const cells = (l) => l.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());

function parseBlocks(text) {
  const lines = text.split('\n');
  const blocks = [];
  let open = null; // the paragraph or list being added to
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trimEnd();
    let m;
    if ((m = line.match(/^\s*```(.+?)```\s*$/))) {
      blocks.push({ type: 'code', text: m[1].trim() });
      open = null;
    } else if (line.trim().startsWith('```')) {
      const code = [];
      for (i++; i < lines.length && !lines[i].trim().startsWith('```'); i++) code.push(lines[i]);
      blocks.push({ type: 'code', text: code.join('\n') });
      open = null;
    } else if (isRow(line) && isRule(lines[i + 1])) {
      const rows = [cells(line)];
      for (i += 2; isRow(lines[i]); i++) rows.push(cells(lines[i]));
      i--;
      blocks.push({ type: 'table', rows });
      open = null;
    } else if (!line.trim() || /^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) {
      open = null;
    } else if ((m = line.match(/^\s*(#{1,6})\s+(.*)$/))) {
      blocks.push({ type: 'heading', level: m[1].length, text: m[2] });
      open = null;
    } else if ((m = line.match(/^(\s*)([-*+]|\d+[.)])\s+(.*)$/))) {
      if (open?.type !== 'list') blocks.push((open = { type: 'list', items: [] }));
      open.items.push({ depth: Math.floor(m[1].replace(/\t/g, '  ').length / 2), marker: /\d/.test(m[2]) ? m[2] : '•', text: m[3] });
    } else if ((m = line.match(/^\s*>\s?(.*)$/))) {
      if (open?.type === 'quote') open.text += ` ${m[1]}`; else blocks.push((open = { type: 'quote', text: m[1] }));
    } else if (/^\s*[A-Ha-h][.)]\s+\S/.test(line)) { // answer options like "B) Cytoplasm"
      blocks.push({ type: 'option', text: line.trim() });
      open = null;
    } else if (open?.type === 'list') {
      open.items.at(-1).text += ` ${line.trim()}`;
    } else if (open) {
      open.text += ` ${line.trim()}`;
    } else blocks.push((open = { type: 'paragraph', text: line.trim() }));
  }
  return blocks;
}
