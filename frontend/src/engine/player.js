// Plays a lecture's saved audio, which is stored in self-contained pieces of about five minutes.
import { db } from './db.js';
import { audioLength } from './lecture.js';
import { createStore, notify } from './store.js';

const el = new Audio();
el.preload = 'auto';
let url = null;
let loaded = null; // { key, t } of the piece in the player
let starting = false; // playFrom is between pausing the old sound and playing the new
let request = 0; // goes up with every play or stop, so an older one that is still loading gives up

/** { playing, ended }: `ended` goes up each time a lecture plays to its end. */
export const playback = createStore({ playing: false, ended: 0 });
const setPlaying = (playing) => { if (playback.get().playing !== playing) playback.set((p) => ({ ...p, playing })); };

// Media keys and headphones can pause and resume it too
el.onpause = () => { if (!starting && !el.ended) setPlaying(false); };
el.onplay = () => setPlaying(true);

/** Where playback is, in ms, or null while a piece is still loading. */
export const playingAt = () => (loaded && !starting ? loaded.t + el.currentTime * 1000 : null);
export function setSpeed(speed) { el.defaultPlaybackRate = speed; el.playbackRate = speed; }
export function stopPlaying() { request++; starting = false; el.pause(); setPlaying(false); }
/** Stops and empties the player, so a media key can't start the old sound under another lecture or a recording. */
export function closePlayer() {
  stopPlaying();
  loaded = null;
  el.onerror = null;
  el.removeAttribute('src');
  el.load();
}

// Recorded files don't store their length, so the browser can't jump around in them until it has looked at the end once
function findLength(isCurrent) {
  if (Number.isFinite(el.duration)) return Promise.resolve();
  return new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      el.removeEventListener('durationchange', check);
      if (isCurrent()) el.currentTime = 0;
      resolve();
    };
    const check = () => { if (Number.isFinite(el.duration)) finish(); };
    el.addEventListener('durationchange', check);
    el.currentTime = 1e101;
    setTimeout(finish, 4000);
  });
}

/** Puts a piece in the player. False if its audio is missing. */
async function loadPiece(lectureId, piece, isCurrent) {
  const key = `${lectureId}|${piece.id}|`;
  if (loaded?.key === key) return true;
  const parts = await db.getAudio(key);
  if (!isCurrent()) return false;
  if (!parts.length) return false;
  loaded = null;
  if (url) URL.revokeObjectURL(url);
  url = URL.createObjectURL(new Blob(parts, { type: piece.mime }));
  await new Promise((resolve, reject) => {
    el.onloadedmetadata = resolve;
    el.onerror = () => reject(new Error('this audio could not be played in this browser'));
    el.src = url;
  });
  el.onerror = null;
  await findLength(isCurrent);
  if (!isCurrent()) return false;
  loaded = { key, t: piece.t };
  return true;
}

// The sound can be shorter than the piece's stored length: the computer slept, or the browser crashed.
// Starting at or after its real end would hang there.
const soundEndsBefore = (seconds) => seconds > 0 && Number.isFinite(el.duration) && seconds >= el.duration - 0.2;

/** Plays from `ms`. At the very end it starts over, unless it's carrying on to piece number `next` by itself. */
export async function playFrom(lecture, ms, next = null) {
  const pieces = lecture.audio;
  if (!pieces.length) return;
  const mine = ++request;
  const isCurrent = () => mine === request;
  starting = true;
  el.pause();
  setPlaying(true);
  let i = next ?? pieces.findIndex((p) => ms < p.t + p.dur);
  let at = ms;
  if (next === null && (i < 0 || ms >= audioLength(lecture) - 500)) { i = 0; at = pieces[0].t; }
  let past = null; // how far (ms) `at` is past the end of the sound, if it is
  const ending = () => playback.set((p) => ({ playing: false, ended: p.ended + 1 }));
  try {
    for (; i < pieces.length; i++) {
      const found = await loadPiece(lecture.id, pieces[i], isCurrent);
      if (!isCurrent()) return;
      if (!found) continue; // skip a piece whose audio is missing
      if (!soundEndsBefore((at - pieces[i].t) / 1000)) break;
      past = at - pieces[i].t - el.duration * 1000;
    }
    if (i >= pieces.length) {
      if (past !== null && (next !== null || past < 2000)) { ending(); return; }
      notify(past === null ? 'The audio for this part is missing.' : 'No audio was saved for this part of the lecture.');
      setPlaying(false);
      return;
    }
    const piece = pieces[i];
    const { key } = loaded;
    el.currentTime = Math.max(0, (at - piece.t) / 1000);
    el.onended = () => {
      // By what's in the player, not isCurrent(): a media key may have resumed it after a pause
      if (starting || !playback.get().playing || loaded?.key !== key) return;
      if (pieces[i + 1]) playFrom(lecture, Math.max(pieces[i + 1].t, piece.t + piece.dur), i + 1);
      else ending();
    };
    await el.play();
  } catch (e) {
    if (!isCurrent()) return;
    setPlaying(false);
    if (e.name !== 'AbortError') notify(`Could not play the audio: ${e.message}`);
  } finally {
    if (isCurrent()) starting = false;
  }
}
