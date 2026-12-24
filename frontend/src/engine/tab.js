// Only one tab at a time, shared with the current app: both use the same lock and messages, so
// the new and the old interface can never save over each other's copy of your lectures.
import { createStore } from './store.js';

const LOCK = 'lecture-notes-active-tab';
const TAKEOVER_KEY = 'lecture-notes-takeover';
const channel = 'BroadcastChannel' in window ? new BroadcastChannel('lecture-notes') : null;

/** { state: 'starting' | 'active' | 'waiting', message } */
export const tab = createStore({ state: 'starting', message: '' });

let active = false;
export const isActive = () => active;
let handlers = {};

function holdLock(options, onGranted) {
  return navigator.locks.request(LOCK, options, (lock) => {
    if (!lock) return false;
    active = true;
    onGranted?.();
    return new Promise(() => {}); // kept until this tab closes or another one takes over
  }).catch((err) => { if (err?.name === 'AbortError' && active) takenOver(); return false; });
}

function claim(steal) {
  if (!navigator.locks) { active = true; return Promise.resolve(true); }
  return new Promise((resolve) => {
    holdLock(steal ? { steal: true } : { ifAvailable: true }, () => resolve(true)).then((r) => { if (r === false) resolve(false); });
  });
}

function waitForRelease(ms) {
  return new Promise((resolve) => {
    if (!channel) { setTimeout(resolve, 300); return; }
    const done = () => { channel.removeEventListener('message', onMessage); resolve(); };
    const onMessage = (e) => { if (e.data === 'released') done(); };
    channel.addEventListener('message', onMessage);
    setTimeout(done, ms);
  });
}

async function takenOver() {
  const complete = await handlers.onTakenOver(); // stops recording while this tab may still save
  active = false;
  await handlers.lastSave();
  channel?.postMessage('released');
  tab.set({ state: 'waiting', message: `You opened Lecture Notes in another tab, so this one has stopped. ${complete
    ? 'Everything from this tab was saved.'
    : 'Everything was saved except the last few seconds Whisper was still transcribing. To fill them in, choose ⋯ → “Transcribe again from the audio” in the full app.'}` });
}

/** onActive loads the lectures. onTakenOver stops everything and says whether nothing was lost. */
export async function startTab(given) {
  handlers = given;
  const begin = async () => { await handlers.onActive(); if (active) tab.set({ state: 'active', message: '' }); }; // another tab may take over while it loads
  let takeover = false;
  try { takeover = sessionStorage.getItem(TAKEOVER_KEY) === '1'; sessionStorage.removeItem(TAKEOVER_KEY); } catch { /* private window */ }
  let got = await claim(false);
  if (!got && takeover) {
    const released = waitForRelease(2000); // gives the other tab a moment to save its last changes
    got = await claim(true);
    await released;
  }
  if (got) return begin();
  tab.set({ state: 'waiting', message: 'Keep using the other tab, or switch to this one. This tab takes over by itself if you close the other one.' });
  holdLock({}, begin);
  return undefined;
}

export function takeOver() {
  try { sessionStorage.setItem(TAKEOVER_KEY, '1'); } catch { /* private window */ }
  window.location.reload();
}
