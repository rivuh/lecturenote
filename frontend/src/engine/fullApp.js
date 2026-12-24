import { saveAll } from './library.js';
import { settle } from './recorder.js';

/** The current app, which has Settings, study notes, importing and backups. It opens the same lecture. */
export const FULL_APP = '../';
export async function openFullApp() {
  await settle();
  await saveAll();
  window.location.href = FULL_APP;
}
