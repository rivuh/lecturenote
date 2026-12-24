import { useSyncExternalStore } from 'react';

/** A value outside React that components can follow with useStore(store). */
export function createStore(value) {
  const listeners = new Set();
  return {
    get: () => value,
    set(next) {
      value = typeof next === 'function' ? next(value) : next;
      for (const listener of listeners) listener();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

export const useStore = (store) => useSyncExternalStore(store.subscribe, store.get);

export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

/** Messages for the person, shown above the audio bar: { text, ms, n }. */
export const notices = createStore({ text: '', ms: 0, n: 0 });
export const notify = (text, ms = 6000) => notices.set((last) => ({ text, ms, n: last.n + 1 }));
