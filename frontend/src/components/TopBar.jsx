import { ChevronDown, ChevronUp, PanelLeft, PanelRight, Search, X } from 'lucide-react';
import { IconButton } from './ui.jsx';

export function TopBar({ query, onQuery, tooShort, matchCount, matchIndex, onStep, searchRef, sidebarOpen, onOpenSidebar, panelOpen, onTogglePanel }) {
  const searching = query.trim() !== '';
  return (
    <div className="flex h-14 shrink-0 items-center gap-2 border-b border-line px-3">
      {!sidebarOpen && <IconButton icon={PanelLeft} label="Show sidebar" onClick={onOpenSidebar} />}
      <div role="search" className="flex h-9 min-w-0 max-w-xl flex-1 items-center gap-2 rounded-lg border border-line bg-surface pr-1 pl-3 transition-colors duration-150 focus-within:border-brand">
        <Search size={16} strokeWidth={1.75} aria-hidden="true" className="shrink-0 text-muted" />
        <input
          ref={searchRef}
          type="text"
          value={query}
          onChange={(e) => onQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') { e.preventDefault(); onStep(e.shiftKey ? -1 : 1); }
            if (e.key === 'Escape') { e.stopPropagation(); if (query) onQuery(''); else e.currentTarget.blur(); }
          }}
          placeholder="Search this transcript"
          aria-label="Search this transcript"
          className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted"
        />
        {searching ? (
          <>
            <span role="status" className="shrink-0 text-xs tabular-nums text-muted">
              {matchCount ? `${matchIndex + 1} of ${matchCount}` : !tooShort && 'No matches'}
            </span>
            <span className="flex shrink-0">
              <IconButton icon={ChevronUp} label="Previous match" size={16} className="size-7" disabled={!matchCount} onClick={() => onStep(-1)} />
              <IconButton icon={ChevronDown} label="Next match" size={16} className="size-7" disabled={!matchCount} onClick={() => onStep(1)} />
              <IconButton icon={X} label="Clear search" size={16} className="size-7" onClick={() => { onQuery(''); searchRef.current?.focus(); }} />
            </span>
          </>
        ) : (
          <kbd className="mr-1 hidden rounded border border-line px-1.5 font-mono text-xs text-muted sm:block">/</kbd>
        )}
      </div>
      <IconButton icon={PanelRight} label={panelOpen ? 'Hide study panel' : 'Show study panel'} aria-pressed={panelOpen} className="ml-auto" onClick={onTogglePanel} />
    </div>
  );
}
