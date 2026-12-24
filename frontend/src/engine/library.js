// The saved lectures. Records are replaced, never changed in place, and written shortly after each change.
import { db } from './db.js';
import { cleanLecture } from './lecture.js';
import { createStore, notify, uid } from './store.js';
import { isActive } from './tab.js';

const CURRENT_KEY = 'lecture-notes-current';
export const lectures = createStore([]);
export const byId = (id) => lectures.get().find((l) => l.id === id);

const waiting = new Map(); // id -> timer
const deleted = new Set(); // never written again

async function save(id, force = false) {
  clearTimeout(waiting.get(id));
  waiting.delete(id);
  const lecture = byId(id);
  if (!lecture || deleted.has(id) || (!isActive() && !force)) return;
  try { await db.put(lecture); } catch (e) { notify(`Could not save: ${e.message}`); }
}

// The lecture made for a recording that is still waiting for the microphone. If the page is reloaded
// meanwhile, the next load removes it. Kept per tab.
const UNSTARTED_KEY = 'lecture-notes-unstarted';
const unstarted = (id) => { try { if (id) sessionStorage.setItem(UNSTARTED_KEY, id); else sessionStorage.removeItem(UNSTARTED_KEY); } catch { /* private window */ } };
export const recordingStarted = (id) => { if (byId(id)) unstarted(null); };

export const saveAll = (force = false) => Promise.all([...waiting.keys()].map((id) => save(id, force)));

/** Applies change(lecture) → the fields that changed, and saves after `delay` ms. */
export function update(id, change, delay = 700) {
  if (!isActive() || deleted.has(id) || !byId(id)) return;
  lectures.set((all) => all.map((l) => (l.id === id ? { ...l, ...change(l), updatedAt: Date.now() } : l)));
  clearTimeout(waiting.get(id));
  waiting.set(id, setTimeout(() => save(id), delay));
}

export async function load() {
  lectures.set((await db.all()).map(cleanLecture));
  let left = null;
  try { left = byId(sessionStorage.getItem(UNSTARTED_KEY)); } catch { /* private window */ }
  unstarted(null);
  if (left && left.updatedAt === left.createdAt) await discardEmpty(left.id);
  navigator.storage?.persist?.().catch(() => {});
}

export async function create(fields) {
  const now = Date.now();
  const lecture = cleanLecture({ id: uid(), createdAt: now, updatedAt: now, ...fields });
  unstarted(lecture.id);
  lectures.set((all) => [...all, lecture]);
  try { await db.put(lecture); } catch (e) { notify(`Could not save: ${e.message}`); }
  return lecture;
}

/**
 * Only for a recording that never started: removes the empty lecture made for it. Resolves to true if it did.
 * Never in a tab that has been taken over: the other one may have recorded into this lecture since.
 */
export async function discardEmpty(id) {
  const l = byId(id);
  if (!isActive() || !l || l.segments.length || l.notes.length || l.audio.length) return false;
  deleted.add(id);
  clearTimeout(waiting.get(id));
  waiting.delete(id);
  lectures.set((all) => all.filter((x) => x.id !== id));
  await db.remove(id).catch(() => {});
  return true;
}

/**
 * The sound of a recording that was refused the microphone's words as it began. Without words, notes or
 * more than a moment of sound there's nothing to keep, so the empty lecture can be discarded.
 */
export async function dropFalseStart(id) {
  const l = byId(id);
  if (!isActive() || !l || l.segments.length || l.notes.length || l.durationMs > 5000) return;
  update(id, () => ({ audio: [], durationMs: 0, levels: '' }));
  await db.removeAudio(`${id}|`).catch(() => {});
}

export function lastOpened() {
  let id = null;
  try { id = localStorage.getItem(CURRENT_KEY); } catch { /* private window */ }
  return byId(id)?.id ?? [...lectures.get()].sort((a, b) => b.updatedAt - a.updatedAt)[0]?.id ?? null;
}
export function rememberOpened(id) { if (isActive()) try { localStorage.setItem(CURRENT_KEY, id || ''); } catch { /* private window */ } }

document.addEventListener('visibilitychange', () => { if (document.hidden) saveAll(); });
window.addEventListener('pagehide', () => saveAll());
