import { useCallback, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AudioDock } from './components/AudioDock.jsx';
import { GateScreen } from './components/GateScreen.jsx';
import { LectureHeader } from './components/LectureHeader.jsx';
import { Sidebar } from './components/Sidebar.jsx';
import { StudyPanel } from './components/StudyPanel.jsx';
import { TopBar } from './components/TopBar.jsx';
import { Transcript } from './components/Transcript.jsx';
import { cx } from './components/ui.jsx';
import { notices, useStore } from './engine/store.js';
import { useLibrary, usePlayer, useRecorder } from './hooks/mode.js';
import { useGate } from './hooks/useGate.js';
import { useMediaQuery } from './hooks/useMediaQuery.js';
import { findMatches } from './lib/text.js';
import { clock } from './lib/time.js';

export default function App() {
  const gate = useGate();
  return gate.screen ? <GateScreen {...gate} /> : <Workspace />;
}

const LEAD = 1.5; // seconds to start before a line when jumping to it, like the full app

/** Shown when there are no lectures yet. */
const BLANK = {
  id: null, title: '', course: '', date: '', duration: 0, segments: [], highlights: {}, bookmarks: [], done: [],
  study: { overview: '', points: [], definitions: [], actions: [], exam: [] },
};

// One letter matches nearly everything, but one Chinese, Japanese or Korean character can be a whole word
const canSearch = (query) => query.trim().length >= 2 || /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(query);
const found = new WeakMap(); // paragraph → its matches for the last search, so unchanged paragraphs don't redraw
function matchesIn(segment, query) {
  let last = found.get(segment);
  if (last?.query !== query) found.set(segment, last = { query, ranges: findMatches(segment.text, query) });
  return last.ranges;
}

function Workspace() {
  const library = useLibrary();
  const { lectures, addBookmark, toggleHighlight } = library;
  const recorder = useRecorder(library);
  const { session, elapsed } = recorder;

  const [currentId, setCurrentId] = useState(() => library.firstOpen());
  const lecture = lectures.find((l) => l.id === currentId) ?? BLANK;
  const viewingSession = Boolean(session) && session.lectureId === currentId;
  const courses = useMemo(() => [...new Set(lectures.map((l) => l.course))].sort((a, b) => !a - !b || a.localeCompare(b)), [lectures]);
  const recording = session?.status === 'recording';
  const live = viewingSession && recording;
  const interim = viewingSession ? recorder.interim : null;
  const duration = viewingSession ? elapsed : lecture.duration;

  const player = usePlayer(lecture, duration, viewingSession);
  const { position, seek, stop } = player;

  const [follow, setFollow] = useState(true);
  const [reveal, setReveal] = useState(null);
  const [focusBookmark, setFocusBookmark] = useState(null);
  const [message, say] = useMessage();
  const [matchIndex, setMatchIndex] = useState(0);
  const [matchJump, setMatchJump] = useState(0);

  // Lines already said plus the one in progress, for the waveforms. The live one always shows the recording,
  // even while another lecture is open.
  const recorded = session && lectures.find((l) => l.id === session.lectureId);
  const heard = useMemo(() => {
    if (!recorded) return [];
    const line = recorder.interim;
    return line ? [...recorded.segments, { ...line, end: Math.max(elapsed, line.t) }] : recorded.segments;
  }, [recorded, recorder.interim, elapsed]);
  const activeId = position === null ? null : lecture.segments.findLast((s) => s.t <= position)?.id ?? null;

  const { opened, createLecture, discard } = library;
  const select = useCallback((id) => {
    setCurrentId(id);
    opened(id);
    stop();
    seek(null);
    setFollow(true);
    setFocusBookmark(null);
    // Jumps belong to the lecture they were made in
    setReveal(null);
    setMatchIndex(0);
    setMatchJump(0);
  }, [opened, seek, stop]);

  const jump = useCallback((t) => {
    if (live) setFollow(false);
    seek(t, LEAD);
    setReveal((r) => ({ t, n: (r?.n ?? 0) + 1 }));
  }, [live, seek]);

  // Moving along the timeline keeps the transcript in step. During playback, following does that already.
  const scrub = (t) => {
    seek(t);
    if (follow && !live && !player.playing) setReveal((r) => ({ t, n: (r?.n ?? 0) + 1, instant: true }));
  };

  const changeFollow = useCallback((on) => {
    setFollow(on);
    if (on && live) seek(null);
  }, [live, seek]);

  /* Recording */
  const { start } = recorder;
  const creating = useRef(false);
  const fresh = useRef(null); // { id, previous } of the lecture the last new recording made
  // It couldn't start (the reason has been shown), so don't leave an empty lecture behind
  const onScreen = useRef(null);
  onScreen.current = currentId;
  const undoNew = useCallback(async () => {
    const { id, previous } = fresh.current;
    // Unless another lecture was opened while the browser asked about the microphone
    if (await discard(id) && onScreen.current === id) select(previous);
  }, [discard, select]);
  const newRecording = useCallback(async () => {
    if (creating.current) return; // a second press while the first waits for the microphone
    creating.current = true;
    try {
      const created = await createLecture(lecture.course);
      fresh.current = { id: created.id, previous: currentId };
      select(created.id);
      if (await start(created.id, created)) say('Recording started');
      else await undoNew();
    } finally { creating.current = false; }
  }, [createLecture, currentId, lecture.course, say, select, start, undoNew]);
  // The speech service can also refuse the microphone just after recording started
  const { blocked } = recorder;
  useEffect(() => { if (blocked && blocked === fresh.current?.id) undoNew(); }, [blocked, undoNew]);
  const record = async () => {
    if (!session && !lecture.id) { newRecording(); return; }
    stop();
    seek(null);
    setFollow(true);
    if (session) { recorder.resume(); say('Recording resumed'); } else if (await start(lecture.id, lecture)) {
      if (onScreen.current === lecture.id) seek(null); // it may have been played while the browser asked about the microphone
      say('Recording started');
    }
  };
  const pauseRecording = () => { recorder.pause(); say('Recording paused'); };
  const finishRecording = () => {
    recorder.finish();
    if (viewingSession) { stop(); seek(null); }
    say('Recording finished');
  };

  /* Bookmarks and highlights */
  const bookmark = () => {
    if (!recording && !lecture.id) return;
    // While recording, the moment is always now, in the lecture being recorded, whatever is on screen
    const t = recording ? recorder.now() : position ?? (viewingSession ? elapsed : 0);
    const id = crypto.randomUUID();
    addBookmark(recording ? session.lectureId : currentId, { id, t, note: '' });
    // The note box only takes the keyboard when nothing is being recorded, so B works again for the next moment
    if (recording) say(viewingSession ? `Bookmarked ${clock(t)}` : `Bookmarked ${clock(t)} in the recording`);
    else { setFocusBookmark(id); say(`Bookmarked ${clock(t)}`); }
  };
  const toggleParts = useCallback((parts) => toggleHighlight(currentId, parts), [currentId, toggleHighlight]);

  /* Search */
  const [query, setQuery] = useState('');
  const searchRef = useRef(null);
  // Marking matches in a long transcript takes a moment, so it follows the typing instead of holding it up
  const searched = useDeferredValue(query);
  const [matches, matchCount] = useMemo(() => {
    if (!canSearch(searched)) return [null, 0];
    const map = new Map();
    let count = 0;
    for (const s of lecture.segments) {
      const ranges = matchesIn(s, searched);
      if (ranges.length) map.set(s.id, { ranges, first: count });
      count += ranges.length;
    }
    return [map, count];
  }, [lecture.segments, searched]);
  const goToMatch = (index) => {
    setMatchIndex(index);
    setMatchJump((n) => n + 1);
    if (live || player.playing) setFollow(false);
  };
  const firstMatch = useRef(null);
  firstMatch.current = () => { if (matchCount) goToMatch(0); else setMatchIndex(0); };
  useEffect(() => firstMatch.current(), [searched]);
  const stepMatch = (step) => { if (matchCount) goToMatch((matchIndex + step + matchCount) % matchCount); };

  /* Panels: beside the transcript when there's room, on top of it when there isn't */
  const sidebarDocked = useMediaQuery('(min-width: 768px)');
  const panelDocked = useMediaQuery('(min-width: 1200px)');
  const [sidebarOpen, setSidebarOpen] = useState(sidebarDocked);
  const [panelOpen, setPanelOpen] = useState(panelDocked);
  useEffect(() => setSidebarOpen(sidebarDocked), [sidebarDocked]);
  useEffect(() => setPanelOpen(panelDocked), [panelDocked]);
  const covering = (sidebarOpen && !sidebarDocked) || (panelOpen && !panelDocked);
  const closeCovering = useCallback(() => {
    if (!sidebarDocked) setSidebarOpen(false);
    if (!panelDocked) setPanelOpen(false);
  }, [sidebarDocked, panelDocked]);

  const closeSidebar = useCallback(() => setSidebarOpen(false), []);
  const closePanel = useCallback(() => setPanelOpen(false), []);
  const selectFromSidebar = useCallback((id) => {
    // Choosing the lecture that's already open doesn't restart it, but does return to a live recording
    if (id !== currentId || live) select(id);
    closeCovering();
  }, [currentId, live, select, closeCovering]);
  const newFromSidebar = useCallback(() => { newRecording(); closeCovering(); }, [newRecording, closeCovering]);
  const { segments } = lecture;
  const jumpFromPanel = useCallback((t) => {
    // Study notes give whole seconds ("12:31"), and the line they mean usually starts partway through that second
    const line = Number.isInteger(t) ? segments.findLast((s) => s.t < t + 1) : null;
    jump(line && line.t > t ? line.t : t);
    closeCovering();
  }, [segments, jump, closeCovering]);

  /* Keyboard: Space plays, B bookmarks, / searches, Escape closes a covering panel */
  const shortcuts = useRef(null);
  shortcuts.current = (e) => {
    if (e.key === 'Escape') { closeCovering(); return; }
    if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || covering) return;
    if (e.target.closest('input:not([type=range]):not([type=checkbox]), textarea, select')) return;
    if (e.key === ' ' && !e.target.closest('button, input:not([type=range])') && !recording && duration && !player.unavailable) { e.preventDefault(); player.toggle(); }
    if (e.key.toLowerCase() === 'b') { e.preventDefault(); bookmark(); }
    if (e.key === '/') { e.preventDefault(); searchRef.current?.focus(); searchRef.current?.select(); }
  };
  useEffect(() => {
    const onKey = (e) => shortcuts.current(e);
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className="flex h-dvh overflow-hidden">
      <SidePane side="left" label="Lectures" open={sidebarOpen} docked={sidebarDocked}>
        <Sidebar courses={courses} lectures={lectures} currentId={currentId} session={session} onSelect={selectFromSidebar} onNewRecording={newFromSidebar} onClose={closeSidebar} />
      </SidePane>

      <main className="relative flex min-w-0 flex-1 flex-col" inert={covering}>
        <TopBar
          query={query} onQuery={setQuery} tooShort={!canSearch(query)} matchCount={matchCount} matchIndex={matchIndex} onStep={stepMatch} searchRef={searchRef}
          sidebarOpen={sidebarOpen && sidebarDocked} onOpenSidebar={() => setSidebarOpen(true)} panelOpen={panelOpen} onTogglePanel={() => setPanelOpen(!panelOpen)}
        />
        {lecture.id && <LectureHeader lecture={lecture} courses={courses} duration={duration} onRename={library.rename} onCourse={library.setCourse} follow={follow} onFollow={changeFollow} />}
        {/* Floats at the bottom, but comes first for the keyboard: a long transcript has thousands of stops */}
        <AudioDock
          session={session} sessionTitle={recorded?.title || 'Untitled lecture'} viewingSession={viewingSession}
          elapsed={elapsed} now={recorder.now} lecture={lecture} segments={viewingSession ? heard : lecture.segments} levelAt={recorder.levelAt} status={recorder.status} warn={recorder.warn} finishing={recorder.finishing.length > 0} duration={duration} player={player}
          onRecord={record} onPause={pauseRecording} onFinish={finishRecording} onBookmark={bookmark} onSeek={scrub} onJump={jump} onGoToSession={() => select(session.lectureId)}
        />
        <Transcript
          key={currentId}
          first={!lecture.id} hasAudio={Boolean(lecture.hasAudio)} recorded={lecture.duration > 0} finishing={recorder.finishing.includes(lecture.id)}
          segments={lecture.segments} interim={interim} live={live} paused={viewingSession && !recording} playing={player.playing} activeId={activeId}
          highlights={lecture.highlights} matches={matches} currentMatch={matchIndex} matchJump={matchJump}
          reveal={reveal} follow={follow} onFollow={changeFollow} onJump={jump} onToggleHighlight={toggleParts}
        />
        <div role="status" className={cx('pointer-events-none absolute bottom-[calc(var(--dock,116px)+5.5rem)] short:bottom-[calc(var(--dock,116px)+3.25rem)] left-1/2 z-20 w-max max-w-[min(32rem,calc(100%-2rem))] -translate-x-1/2 rounded-2xl bg-ink px-3 py-1.5 text-center text-sm text-white transition-opacity duration-200', message ? 'opacity-100' : 'opacity-0')}>{message}</div>
        {/* Hides the sliver of transcript that would show below the floating bar */}
        <div className="absolute inset-x-0 bottom-0 z-10 mr-3 h-6 bg-canvas sm:h-8 short:h-3" />
      </main>

      <SidePane side="right" label="Study panel" open={panelOpen} docked={panelDocked}>
        <StudyPanel
          lecture={lecture} live={live} recording={Boolean(session)} focusBookmark={panelOpen ? focusBookmark : null} onJump={jumpFromPanel} onToggleDone={library.toggleDone}
          onEditBookmark={library.editBookmark} onRemoveBookmark={library.removeBookmark} onToggleHighlight={toggleParts} onClose={closePanel}
        />
      </SidePane>

      <div onClick={closeCovering} className={cx('fixed inset-0 z-30 bg-ink/30 transition-opacity duration-200', covering ? 'opacity-100' : 'pointer-events-none opacity-0')} />
    </div>
  );
}

/**
 * A side pane that slides shut. Docked, it gives its width back. Otherwise it slides over the page
 * like a dialog, taking the keyboard focus with it and giving it back when it closes.
 */
function SidePane({ side, label, open, docked, children }) {
  const pane = useRef(null);
  const opener = useRef(null);
  const covering = open && !docked;
  useLayoutEffect(() => {
    if (!covering) return;
    opener.current = document.activeElement;
    pane.current.querySelector('[role=tab][aria-selected=true], button').focus({ preventScroll: true });
  }, [covering]);
  useEffect(() => {
    if (covering) return;
    opener.current?.focus({ preventScroll: true });
    opener.current = null;
  }, [covering]);

  const left = side === 'left';
  const width = left ? 'w-60' : 'w-80';
  const away = left ? '-translate-x-full' : 'translate-x-full';
  return (
    <div
      ref={pane}
      inert={!open}
      {...(covering && { role: 'dialog', 'aria-modal': true, 'aria-label': label })}
      className={docked
        ? cx('flex shrink-0 overflow-hidden transition-[width] duration-200', left && 'justify-end', open ? width : 'w-0')
        : cx('fixed inset-y-0 z-40 max-w-[88vw] transition-transform duration-200', width, left ? 'left-0' : 'right-0', !open && away)}
    >
      <div className={cx('h-full shrink-0', docked ? width : 'w-full')}>{children}</div>
    </div>
  );
}

/**
 * The message above the audio bar: `const [message, say] = useMessage()`. A confirmation fades after two
 * seconds. Problems reported by the recorder, player or storage stay longer, and a confirmation doesn't replace them.
 */
function useMessage() {
  const notice = useStore(notices);
  const [shown, setShown] = useState({ text: '', until: 0 });
  const say = useCallback((text) => setShown((s) => (s.notice && Date.now() < s.until ? s : { text, until: Date.now() + 2000 })), []);
  useEffect(() => { if (notice.n) setShown({ text: notice.text, until: Date.now() + notice.ms, notice: true }); }, [notice]);
  useEffect(() => {
    if (!shown.text) return undefined;
    const id = setTimeout(() => setShown({ text: '', until: 0 }), Math.max(0, shown.until - Date.now()));
    return () => clearTimeout(id);
  }, [shown]);
  return [shown.text, say];
}
