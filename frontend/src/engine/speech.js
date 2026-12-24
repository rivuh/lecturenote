// The browser's own speech service (Chrome and Edge). It ends by itself every so often and on
// network trouble, so sessions are restarted for as long as the recording runs.

const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
export const speechSupported = () => Boolean(Recognition);

async function micBlocked() {
  try { return (await navigator.permissions.query({ name: 'microphone' })).state === 'denied'; } catch { return false; }
}

/**
 * `on` has: elapsedMs(), line(t, text), interim(null | { t, text }), status(text, warn), blocked().
 * Each session keeps its own half-heard words, so one that's ending can never save or wipe
 * the words of the one that replaced it.
 */
export function createSpeech(lang, on) {
  let session = null;
  let last = null; // the session stop() ended, which may still be handing over its last words
  let running = false;
  let failures = 0;
  let heardAny = false;
  let restartTimer = null;
  const backoff = () => Math.min(30000, 1000 * 2 ** Math.max(0, failures - 1)); // 1 s, 2 s, 4 s … up to 30 s

  function restartIn(ms) {
    clearTimeout(restartTimer);
    restartTimer = setTimeout(() => { restartTimer = null; if (running && !session) begin(); }, ms);
  }

  function begin() {
    const sr = new Recognition();
    const mine = { sr, closed: false };
    let since = null;
    let text = '';
    const isCurrent = () => session === mine;

    mine.flush = () => {
      if (!text) return;
      on.line(since ?? on.elapsedMs(), text);
      text = '';
      since = null;
      if (isCurrent()) on.interim(null);
    };
    sr.continuous = true;
    sr.interimResults = true;
    sr.lang = lang || 'en-US';
    sr.onstart = () => { if (isCurrent() && !failures) on.status('Listening…'); }; // after a problem, wait for real results
    sr.onaudiostart = () => { if (isCurrent()) heardAny = true; };
    sr.onresult = (e) => {
      if (mine.closed) return; // the safety net already saved this session's last words
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const said = e.results[i][0].transcript;
        if (e.results[i].isFinal) {
          if (said.trim()) on.line(since ?? on.elapsedMs(), said.trim());
          since = null;
        } else interim += said;
      }
      text = interim.trim();
      if (text && since === null) since = on.elapsedMs();
      if (isCurrent()) {
        heardAny = true;
        failures = 0;
        on.interim(text ? { t: since, text } : null);
        on.status('Listening…');
      }
    };
    sr.onerror = async (e) => {
      if (!isCurrent() || e.error === 'no-speech' || e.error === 'aborted') return;
      failures++;
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
        // Never worked in this recording, or the mic is blocked: stop and say so.
        // Worked before (Chrome sometimes refuses while the tab is in the background): keep retrying.
        if (!heardAny || await micBlocked()) { if (running) on.blocked(); return; }
        on.status(document.hidden ? 'The browser paused transcription while this tab is in the background. Retrying…' : 'The browser refused to restart transcription. Retrying…', true);
      } else if (e.error === 'audio-capture') {
        on.status('No microphone found. Check that it is plugged in and not muted. Retrying…', true);
      } else if (e.error === 'network') {
        on.status(navigator.onLine ? 'Can’t reach the speech service. Retrying…' : 'You’re offline, so transcription is paused. It picks up again when you’re back online.', true);
      } else {
        on.status(`Speech service problem (${e.error}). Retrying…`, true);
      }
    };
    sr.onend = () => {
      mine.flush(); // keep anything half-heard
      if (!isCurrent()) return; // a session we ended on purpose
      session = null;
      if (running) restartIn(failures ? backoff() : 250);
    };

    session = mine;
    on.interim(null);
    try { sr.start(); }
    catch (err) {
      session = null;
      failures++;
      on.status(`Could not start transcription (${err.message}). Retrying…`, true);
      restartIn(backoff());
    }
  }

  return {
    start() { running = true; failures = 0; clearTimeout(restartTimer); begin(); },
    stop() {
      running = false;
      clearTimeout(restartTimer);
      const ending = session;
      session = null;
      on.interim(null);
      if (!ending) return;
      last = ending;
      try { ending.sr.stop(); } catch { /* already ended */ }
      setTimeout(() => { ending.flush(); ending.closed = true; }, 3000); // in case the browser never says it ended
    },
    /** Saves half-heard words right away, because the page is about to close. */
    flush() {
      session?.flush();
      if (last && !last.closed) { last.flush(); last.closed = true; }
    },
    /** Back online or back in view: don't wait for the next retry. */
    retryNow() { if (running && !session) { clearTimeout(restartTimer); begin(); } },
  };
}
