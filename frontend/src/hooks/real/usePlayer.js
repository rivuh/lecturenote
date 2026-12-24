import { useCallback, useEffect, useRef, useState } from 'react';
import { audioLength } from '../../engine/lecture.js';
import { byId } from '../../engine/library.js';
import { closePlayer, playback, playFrom, playingAt, setSpeed as setPlayerSpeed, stopPlaying } from '../../engine/player.js';
import { recording } from '../../engine/recorder.js';
import { notify, useStore } from '../../engine/store.js';

/**
 * Plays the lecture's saved audio. `position` (seconds) is null until the person plays or jumps somewhere.
 * seek(t, lead) starts the sound `lead` seconds early while showing t: a line's time is when its first
 * words were recognised, which is a moment after they were said.
 */
export function usePlayer(lecture, duration, inSession) {
  const { playing, ended } = useStore(playback);
  const [position, setPosition] = useState(null);
  const [speed, setSpeedState] = useState(1);
  const latest = useRef(null);
  latest.current = { id: lecture.id, duration, playing, position };
  const early = useRef(null); // { to, lead } from the last jump, until it has been played past
  const ranOff = useRef(false); // a drag to the end stopped the sound; dragging back starts it again
  const hold = useRef(null); // while playing the lead, the time to show

  const audioEnd = () => { const l = byId(latest.current.id); return l ? audioLength(l) / 1000 : 0; };

  useEffect(() => {
    if (!playing) return undefined;
    const id = setInterval(() => {
      const at = playingAt();
      if (at === null || (hold.current !== null && at / 1000 < hold.current)) return;
      if (hold.current !== null) { hold.current = null; early.current = null; }
      setPosition(at / 1000);
    }, 100);
    return () => clearInterval(id);
  }, [playing]);
  useEffect(() => { if (ended) setPosition(Math.min(latest.current.duration, audioEnd())); }, [ended]);
  useEffect(() => closePlayer, []);

  const play = (seconds) => {
    const l = byId(latest.current.id);
    if (!l) return;
    const end = audioEnd();
    // At the very end, Play starts over. Before that, there may just be no sound for this part.
    if (seconds > end + 0.5 && seconds < latest.current.duration - 0.5) {
      stopPlaying();
      notify('No audio was saved for this part of the lecture.');
      return;
    }
    const from = early.current?.to === seconds ? Math.max(0, seconds - early.current.lead) : seconds;
    if (from < seconds && from >= end - 0.5) { // the sound stops before this line, and playing from here would start over
      stopPlaying();
      notify('No audio was saved for this part of the lecture.');
      return;
    }
    hold.current = from < seconds ? seconds : null;
    playFrom(l, from * 1000);
  };
  const toggle = useCallback(() => { ranOff.current = false; if (latest.current.playing) stopPlaying(); else play(latest.current.position ?? 0); }, []);
  const seek = useCallback((t, lead = 0) => {
    const to = t === null ? null : Math.max(0, Math.min(latest.current.duration, t));
    early.current = lead ? { to, lead } : null;
    hold.current = null;
    setPosition(to);
    if (to === null) ranOff.current = false;
    if (to === null || !(latest.current.playing || ranOff.current)) return;
    // At the end there is nothing left to play. Only the Play button starts over from there.
    if (!lead && (to >= latest.current.duration - 0.5 || Math.abs(to - audioEnd()) <= 0.5)) { ranOff.current = true; stopPlaying(); }
    else { ranOff.current = false; play(to); }
  }, []);
  useEffect(() => {
    const done = () => { ranOff.current = false; };
    const events = ['pointerup', 'pointercancel', 'keyup'];
    events.forEach((name) => window.addEventListener(name, done));
    return () => events.forEach((name) => window.removeEventListener(name, done));
  }, []);
  // Media keys and headphone buttons do the same as the Play button, so they start from the time shown
  useEffect(() => {
    const keys = navigator.mediaSession;
    if (!keys) return undefined;
    const ready = () => recording.get().session?.status !== 'recording';
    keys.setActionHandler('play', () => { if (ready() && !latest.current.playing) toggle(); });
    keys.setActionHandler('pause', () => { if (latest.current.playing) toggle(); });
    return () => { keys.setActionHandler('play', null); keys.setActionHandler('pause', null); };
  }, [toggle]);
  const setSpeed = useCallback((s) => { setSpeedState(s); setPlayerSpeed(s); }, []);

  let unavailable = '';
  if (inSession) unavailable = 'Finish the recording to listen back';
  else if (!lecture.hasAudio) unavailable = 'No audio was saved for this lecture';
  return { position, playing, speed, setSpeed, toggle, seek, stop: closePlayer, unavailable };
}
