// The current app's saved settings. This interface only reads them, except for the last course used.
const KEY = 'lecture-notes-settings';
const DEFAULTS = { engine: 'browser', lang: 'en-US', whisperModel: 'whisper-base', saveAudio: true, lastCourse: '' };

function stored() {
  try {
    const value = JSON.parse(localStorage.getItem(KEY) || 'null');
    return value && typeof value === 'object' ? value : null;
  } catch { return null; }
}

/** Nothing saved yet: the person hasn't chosen how lectures are transcribed. */
export const isFirstRun = () => stored() === null;

/** Read each time it's needed, so a change made in Settings always counts. */
export function settings() {
  const s = { ...DEFAULTS, ...stored() };
  if (!['browser', 'whisper'].includes(s.engine)) s.engine = DEFAULTS.engine;
  if (!['whisper-tiny', 'whisper-base', 'whisper-small'].includes(s.whisperModel)) s.whisperModel = DEFAULTS.whisperModel;
  return s;
}

export function rememberCourse(course) {
  const s = stored();
  if (!s) return;
  try { localStorage.setItem(KEY, JSON.stringify({ ...s, lastCourse: course })); } catch { /* storage is full or off */ }
}
