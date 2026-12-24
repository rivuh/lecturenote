import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Highlighter } from 'lucide-react';

/** The selected characters in each paragraph, as [{ segId, range }], and where to put the button. */
function selectedParts(root) {
  const selection = window.getSelection();
  if (!selection.rangeCount || selection.isCollapsed) return null;
  const range = selection.getRangeAt(0);
  if (!range.intersectsNode(root)) return null;

  const parts = [];
  for (const el of root.querySelectorAll('[data-text]')) {
    if (!range.intersectsNode(el)) continue;
    const before = document.createRange();
    before.selectNodeContents(el);
    const length = before.toString().length;
    let from = 0;
    let to = length;
    if (el.contains(range.startContainer)) { before.setEnd(range.startContainer, range.startOffset); from = before.toString().length; }
    before.selectNodeContents(el);
    if (el.contains(range.endContainer)) { before.setEnd(range.endContainer, range.endOffset); to = before.toString().length; }
    // Without the spaces at either end, to match how highlights are stored
    const text = el.textContent;
    while (from < to && /\s/.test(text[from])) from++;
    while (to > from && /\s/.test(text[to - 1])) to--;
    if (to > from) parts.push({ segId: el.dataset.text, range: [from, to] });
  }
  // The selection can run past the transcript, so only the part of it you can see counts
  const box = root.getBoundingClientRect();
  const rect = range.getBoundingClientRect();
  const top = Math.max(rect.top, box.top);
  if (!parts.length || top >= Math.min(rect.bottom, box.bottom)) return null;
  return { parts, top, x: (Math.max(rect.left, box.left) + Math.min(rect.right, box.right)) / 2 };
}

/** Appears above selected transcript text and highlights exactly that text. */
export function SelectionToolbar({ rootRef, onToggle }) {
  const [selected, setSelected] = useState(null);

  useEffect(() => {
    const root = rootRef.current;
    let dragging = false;
    let timer;
    const refresh = () => {
      clearTimeout(timer);
      timer = setTimeout(() => { if (!dragging) setSelected(selectedParts(root)); }, 60);
    };
    const down = (e) => { if (e.pointerType === 'mouse') dragging = true; };
    const up = () => { dragging = false; refresh(); };
    // Moves with the text: away while it scrolls, back once it settles
    const moved = () => { setSelected(null); refresh(); };
    document.addEventListener('selectionchange', refresh);
    document.addEventListener('pointerdown', down);
    document.addEventListener('pointerup', up);
    document.addEventListener('pointercancel', up);
    root.addEventListener('scroll', moved, { passive: true });
    window.addEventListener('resize', moved);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('selectionchange', refresh);
      document.removeEventListener('pointerdown', down);
      document.removeEventListener('pointerup', up);
      document.removeEventListener('pointercancel', up);
      root.removeEventListener('scroll', moved);
      window.removeEventListener('resize', moved);
    };
  }, [rootRef]);

  if (!selected) return null;
  const { parts, top, x } = selected;
  return createPortal(
    <button
      type="button"
      // Keeps the text selected while the button is pressed
      onPointerDown={(e) => e.preventDefault()}
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => { onToggle(parts); window.getSelection().removeAllRanges(); setSelected(null); }}
      style={{ left: Math.min(Math.max(x, 70), window.innerWidth - 70), top: top - 8 }}
      className="fixed z-25 flex -translate-x-1/2 -translate-y-full items-center gap-1.5 rounded-lg bg-ink px-3 py-1.5 text-sm font-medium text-white transition-colors duration-150 hover:bg-zinc-700"
    >
      <Highlighter size={14} aria-hidden="true" className="text-key" />
      Highlight
    </button>,
    document.body,
  );
}
