// The same database as the current app (IndexedDB "lecture-notes", version 2), so both open the same lectures.
// "audio" holds recorded sound in small pieces keyed "lectureId|segmentId|00001".
import { notify } from './store.js';

let opening;
const open = () => (opening ??= new Promise((resolve, reject) => {
  const request = indexedDB.open('lecture-notes', 2);
  request.onupgradeneeded = () => {
    const db = request.result;
    if (!db.objectStoreNames.contains('lectures')) db.createObjectStore('lectures', { keyPath: 'id' });
    if (!db.objectStoreNames.contains('audio')) db.createObjectStore('audio');
  };
  request.onsuccess = () => { request.result.onversionchange = () => request.result.close(); resolve(request.result); };
  request.onerror = () => reject(request.error);
  request.onblocked = () => notify('Close other Lecture Notes tabs so the app can update its storage.', 8000);
}));

async function run(store, mode, action) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, mode);
    const request = action(tx.objectStore(store));
    if (mode === 'readwrite') tx.commit?.(); // finishes even if the page is closing
    tx.oncomplete = () => resolve(request?.result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('save was interrupted'));
  });
}

const startingWith = (prefix) => IDBKeyRange.bound(prefix, `${prefix}\uffff`);

export const db = {
  all: () => run('lectures', 'readonly', (s) => s.getAll()),
  put: (lecture) => run('lectures', 'readwrite', (s) => s.put(lecture)),
  remove: (id) => run('lectures', 'readwrite', (s) => s.delete(id)),
  putAudio: (key, blob) => run('audio', 'readwrite', (s) => s.put(blob, key)),
  getAudio: (prefix) => run('audio', 'readonly', (s) => s.getAll(startingWith(prefix))), // pieces in key order
  removeAudio: (prefix) => run('audio', 'readwrite', (s) => s.delete(startingWith(prefix))),
};
