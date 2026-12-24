// For tests of the workspace with real saved lectures: the page as serve.py serves it at /new/, the browser's real
// database, its fake microphone (a beep every second) and a stand-in for the speech service.
import { test as base, expect } from '@playwright/test';

export const APP = 'http://127.0.0.1:8798';
export const NEW = `${APP}/new/`;
export const SETTINGS = { provider: 'ollama', profiles: {}, lang: 'en-US', engine: 'browser', whisperModel: 'whisper-tiny', saveAudio: true, lastCourse: 'CS 301' };

export const test = base.extend({
  launchOptions: async ({ launchOptions }, use) => use({ ...launchOptions, args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'] }),
  settings: [SETTINGS, { option: true }],
  context: async ({ context, settings }, use) => {
    const problems = [];
    context.on('weberror', (e) => problems.push(String(e.error())));
    // The seeding page isn't the app's, so the browser looks for an icon there
    context.on('console', (m) => { if (m.type() === 'error' && !m.location().url.endsWith('/favicon.ico')) problems.push(m.text()); });
    await context.addInitScript((saved) => {
      if (window.location.protocol === 'about:') return;
      if (saved && !localStorage.getItem('lecture-notes-settings')) localStorage.setItem('lecture-notes-settings', JSON.stringify(saved));
      // say(text) finishes a line, mumble(text) is half-heard, srFail(error) reports a problem and ends
      class FakeSpeech {
        start() {
          if (window.sr) throw new Error('already started');
          window.sr = this;
          window.srStarts = (window.srStarts ?? 0) + 1;
          setTimeout(() => { this.onstart?.(); this.onaudiostart?.(); });
        }
        stop() { setTimeout(() => this.end()); }
        end() { if (window.sr === this) window.sr = null; this.onend?.(); }
        result(transcript, isFinal) { this.onresult({ resultIndex: 0, results: [Object.assign([{ transcript }], { isFinal })] }); }
      }
      window.SpeechRecognition = FakeSpeech;
      window.webkitSpeechRecognition = FakeSpeech;
      window.say = (text) => window.sr.result(text, true);
      window.mumble = (text) => window.sr.result(text, false);
      window.srFail = (error) => { const { sr } = window; sr.onerror({ error }); sr.end(); };
    }, settings);
    await use(context);
    expect(problems).toEqual([]);
  },
});

export const button = (page, name) => page.getByRole('button', { name, exact: true });
export const blocks = (page) => page.locator('[data-segment]');
export const title = (page) => page.getByRole('textbox', { name: 'Lecture title' });
export const panel = (page) => page.getByRole('complementary', { name: 'Study panel' });
export const timer = async (page) => (await page.locator('[data-timer]').innerText()).trim().split(':').reduce((sum, n) => sum * 60 + Number(n), 0);
export const say = async (page, text) => { await page.waitForFunction(() => window.sr); await page.evaluate((t) => window.say(t), text); };

/** Reads or writes the database directly, as { lectures, audio: number of saved pieces }. */
export const stored = (page) => page.evaluate(() => new Promise((resolve, reject) => {
  const open = indexedDB.open('lecture-notes', 2);
  open.onerror = () => reject(open.error);
  open.onsuccess = () => {
    const tx = open.result.transaction(['lectures', 'audio']);
    const lectures = tx.objectStore('lectures').getAll();
    const audio = tx.objectStore('audio').count();
    tx.oncomplete = () => { open.result.close(); resolve({ lectures: lectures.result, audio: audio.result }); };
  };
}));
export async function seed(page, ...lectures) {
  await page.goto(`${APP}/theme.js`); // same address as the app, without starting it
  await page.evaluate((all) => new Promise((resolve, reject) => {
    const open = indexedDB.open('lecture-notes', 2);
    open.onupgradeneeded = () => { open.result.createObjectStore('lectures', { keyPath: 'id' }); open.result.createObjectStore('audio'); };
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction('lectures', 'readwrite');
      for (const l of all) tx.objectStore('lectures').put(l);
      tx.oncomplete = () => { open.result.close(); resolve(); };
    };
  }), lectures);
}

const STUDY = `## Summary
Cells make **ATP** in stages. See [0:05] for the first one.

## Key points
### Glycolysis
- Happens in the \`cytoplasm\`
<img src=x onerror=alert(1)>

## Key terms
- **ATP**: the cell's energy currency
- **NADH:** an electron carrier

## Practice questions
1. Where does glycolysis happen? In the cytoplasm.

## To do
- Read chapter 9
- Problem set 4, due Friday
`;
export const RESPIRATION = {
  id: 'resp1', createdAt: 1766500000000, updatedAt: 1766500000000, date: '2026-12-20', course: 'BIO 102', title: 'Cellular respiration', durationMs: 20000,
  segments: [
    { t: 0, text: 'Today we are covering cellular respiration.' },
    { t: 5400, text: 'Glycolysis happens in the cytoplasm. It makes two ATP.' },
    { t: 10000, text: 'Then the Krebs cycle runs in the mitochondria.' },
  ],
  notes: [{ id: 'n1', t: 6000, text: 'on the exam', kind: 'important' }, { id: 'n2', t: 11000, text: '', kind: 'confused' }],
  studyNotes: STUDY, studyModel: 'good', studyAt: 1, audio: [], extras: { flashcards: { text: 'Q: a\nA: b', model: 'm', at: 1 } },
  slides: { name: 's.pdf', pages: ['one'] }, chat: [{ role: 'user', text: 'hi', at: 1 }],
};

export { expect };
