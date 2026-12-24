import { useEffect } from 'react';
import { load, saveAll } from '../engine/library.js';
import { stopForTakeover } from '../engine/recorder.js';
import { isFirstRun } from '../engine/settings.js';
import { createStore, useStore } from '../engine/store.js';
import { startTab, tab } from '../engine/tab.js';
import { isDemo } from './mode.js';

const failure = createStore('');
let started = false;

/** What has to happen before the workspace can show: { screen, message }, with screen null when it's ready. */
export function useGate() {
  const { state, message } = useStore(tab);
  const problem = useStore(failure);
  useEffect(() => {
    if (isDemo || started) return;
    started = true;
    startTab({
      onActive: () => load().catch((e) => failure.set(e?.message || 'unknown problem')),
      onTakenOver: stopForTakeover,
      lastSave: () => saveAll(true),
    });
  }, []);
  if (isDemo) return { screen: null };
  if (problem) return { screen: 'failed', message: problem };
  if (state !== 'active') return { screen: state, message };
  return { screen: isFirstRun() ? 'setup' : null };
}
