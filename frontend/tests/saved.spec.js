// The workspace with real saved lectures: the page as serve.py serves it at /new/, the browser's real
// database, its fake microphone (a beep every second) and a stand-in for the speech service.
import { test as base, expect } from '@playwright/test';

const APP = 'http://127.0.0.1:8798';
const NEW = `${APP}/new/`;
const SETTINGS = { provider: 'ollama', profiles: {}, lang: 'en-US', engine: 'browser', whisperModel: 'whisper-tiny', saveAudio: true, lastCourse: 'CS 301' };

const test = base.extend({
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

const button = (page, name) => page.getByRole('button', { name, exact: true });
const blocks = (page) => page.locator('[data-segment]');
const title = (page) => page.getByRole('textbox', { name: 'Lecture title' });
const panel = (page) => page.getByRole('complementary', { name: 'Study panel' });
const timer = async (page) => (await page.locator('[data-timer]').innerText()).trim().split(':').reduce((sum, n) => sum * 60 + Number(n), 0);
const say = async (page, text) => { await page.waitForFunction(() => window.sr); await page.evaluate((t) => window.say(t), text); };

/** Reads or writes the database directly, as { lectures, audio: number of saved pieces }. */
const stored = (page) => page.evaluate(() => new Promise((resolve, reject) => {
  const open = indexedDB.open('lecture-notes', 2);
  open.onerror = () => reject(open.error);
  open.onsuccess = () => {
    const tx = open.result.transaction(['lectures', 'audio']);
    const lectures = tx.objectStore('lectures').getAll();
    const audio = tx.objectStore('audio').count();
    tx.oncomplete = () => { open.result.close(); resolve({ lectures: lectures.result, audio: audio.result }); };
  };
}));
async function seed(page, ...lectures) {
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
const RESPIRATION = {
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

test('only the built workspace is served, not its source', async ({ request }) => {
  expect((await request.get(`${APP}/new`)).url()).toBe(NEW);
  expect((await request.get(`${APP}/new?demo`)).url()).toBe(`${NEW}?demo`); // or the samples would open your lectures
  for (const path of ['frontend/package.json', 'frontend/dist/index.html', 'new/../serve.py', 'new/package.json', 'new/src/App.jsx']) {
    expect((await request.get(`${APP}/${path}`)).status(), path).toBe(404);
  }
});

test.describe('before setup', () => {
  test.use({ settings: null });
  test('sends a new person to set up the app first', async ({ page }) => {
    await page.goto(NEW);
    await expect(page.getByRole('heading', { name: 'Set up Lecture Notes first' })).toBeVisible();
    await page.getByRole('link', { name: 'Open setup' }).click();
    await expect(page).toHaveURL(`${APP}/`);
    await expect(button(page, 'Skip for now')).toBeVisible();
  });
});

test('records speech and sound, keeps both after a reload, and plays the sound back', async ({ page }) => {
  await page.goto(NEW);
  await expect(page.getByText('No lectures yet. Press Record to start your first one.')).toBeVisible();
  await expect(button(page, 'Bookmark Moment')).toBeDisabled();
  await button(page, 'Record').click();
  await expect(title(page)).toHaveValue(/^CS 301 Lecture, /);
  await expect(page.getByText('Listening…')).toBeVisible();
  await say(page, 'Welcome back everyone.');
  await expect(blocks(page)).toHaveText([/Welcome back everyone\./]);
  await page.waitForTimeout(2500); // the fake microphone beeps once a second
  await page.evaluate(() => window.mumble('today is about'));
  await expect(page.getByText('today is about')).toBeVisible();
  await expect(blocks(page)).toHaveCount(1);
  await button(page, 'Finish').click();
  await expect(blocks(page)).toHaveCount(2); // half-heard words are kept
  await expect(button(page, 'Play')).toBeEnabled();
  await expect.poll(async () => (await stored(page)).audio).toBeGreaterThan(0);

  await page.reload();
  await expect(blocks(page)).toHaveText([/Welcome back everyone\./, /today is about/]);
  const { lectures: [l] } = await stored(page);
  expect(l.course).toBe('CS 301');
  expect(l.durationMs).toBeGreaterThan(2400);
  expect(l.audio).toHaveLength(1);
  expect(l.audio[0].dur).toBeGreaterThan(2400);
  expect(l.levels).toMatch(/[1-9]/); // the beeps were measured

  await button(page, 'Play').click();
  await expect(button(page, 'Pause playback')).toBeVisible();
  await expect.poll(() => timer(page)).toBeGreaterThanOrEqual(1);
  await expect(button(page, 'Play')).toBeVisible({ timeout: 8000 }); // stops by itself at the end
});

test('pausing stops the clock, and recording again adds to the same lecture', async ({ page }) => {
  await page.goto(NEW);
  await button(page, 'New Recording').click();
  await say(page, 'First half.');
  await page.waitForTimeout(1200);
  await button(page, 'Pause').click();
  await expect(button(page, 'Resume')).toBeVisible();
  await page.waitForFunction(() => !window.sr);
  const paused = await timer(page);
  await page.waitForTimeout(1500);
  expect(await timer(page)).toBe(paused);
  await expect(button(page, 'Play')).toBeDisabled();
  await button(page, 'Resume').click();
  await say(page, 'Second half.');
  await button(page, 'Finish').click();
  await button(page, 'Record').click();
  await say(page, 'One more thing.');
  await button(page, 'Finish').click();
  await expect(blocks(page)).toHaveCount(3);
  await expect.poll(async () => (await stored(page)).lectures[0]?.segments.length).toBe(3);
  const { lectures } = await stored(page);
  expect(lectures).toHaveLength(1);
  const times = lectures[0].segments.map((s) => s.t);
  expect(times).toEqual([...times].sort((a, b) => a - b));
  expect(lectures[0].audio).toHaveLength(2);
});

test('the speech service restarts by itself, and says so when it has trouble', async ({ page }) => {
  await page.goto(NEW);
  await button(page, 'New Recording').click();
  await say(page, 'Before.');
  await page.evaluate(() => { window.mumble('cut off'); window.sr.end(); });
  await expect(blocks(page)).toHaveCount(2);
  await page.waitForFunction(() => window.srStarts === 2 && window.sr);
  await page.evaluate(() => window.srFail('network'));
  await expect(page.getByRole('alert')).toContainText('Can’t reach the speech service');
  await page.waitForFunction(() => window.srStarts === 3 && window.sr);
  await say(page, 'After.');
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(blocks(page)).toHaveCount(3);
  await button(page, 'Finish').click();
});

test('highlights, bookmarks, titles, courses and finished tasks survive the full app saving the lecture', async ({ page }) => {
  await seed(page, RESPIRATION);
  await page.goto(NEW);
  await expect(title(page)).toHaveValue('Cellular respiration');
  await page.getByText('It makes two ATP.').click();
  await expect(panel(page).getByText('It makes two ATP.')).toBeVisible();
  await page.locator('[data-segment]').nth(2).getByRole('button', { name: /^Jump to/ }).click();
  await button(page, 'Bookmark Moment').click();
  await page.keyboard.type('ask about this');
  await title(page).fill('Respiration');
  await page.getByRole('combobox', { name: 'Course' }).selectOption('New course…');
  await page.getByRole('textbox', { name: 'New course name' }).fill('BIO 201');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('combobox', { name: 'Course' })).toHaveValue('BIO 201');
  await panel(page).getByRole('tab', { name: 'Tasks & Exam' }).click();
  await panel(page).getByRole('checkbox', { name: 'Read chapter 9' }).check();

  await button(page, 'Open the full app Settings, study notes, import and backups').click();
  await expect(page).toHaveURL(`${APP}/`);
  await expect(page.locator('#lecTitle')).toHaveValue('Respiration');
  await page.evaluate(() => { current().title = 'Changed in the full app'; scheduleSave(current()); return flushAllSaves(); });

  await page.goto(NEW);
  await expect(title(page)).toHaveValue('Changed in the full app');
  await expect(page.locator('[data-segment] mark')).toHaveText('It makes two ATP.');
  await panel(page).getByRole('tab', { name: 'Tasks & Exam' }).click();
  await expect(panel(page).getByRole('checkbox', { name: 'Read chapter 9' })).toBeChecked();
  const { lectures: [l] } = await stored(page);
  expect(l.course).toBe('BIO 201');
  expect(l.notes.map((n) => [n.t, n.text, n.kind])).toEqual([[6000, 'on the exam', 'important'], [11000, '', 'confused'], [10000, 'ask about this', 'important']]);
  // and nothing the full app keeps was lost by the workspace saving it
  for (const field of ['segments', 'studyNotes', 'studyModel', 'extras', 'slides', 'chat', 'date', 'durationMs']) expect(l[field]).toEqual(RESPIRATION[field]);
});

test('saved study notes fill the tabs, and their times jump', async ({ page }) => {
  await seed(page, RESPIRATION);
  await page.goto(NEW);
  const study = panel(page).getByRole('tabpanel');
  await expect(study.locator('strong')).toHaveText('ATP');
  await expect(study.getByRole('heading', { name: 'Glycolysis' })).toBeVisible();
  await expect(study).toContainText('<img src=x onerror=alert(1)>'); // shown as text, never run
  await expect(study.locator('img')).toHaveCount(0);
  await study.getByRole('button', { name: 'Jump to 0:05' }).click();
  await expect(page.locator('[data-segment][aria-current=true]')).toContainText('Glycolysis happens');
  await panel(page).getByRole('tab', { name: 'Key Definitions' }).click();
  await expect(study.locator('dt')).toHaveText(['ATP', 'NADH']);
  await expect(study.locator('dd')).toHaveText(['the cell\'s energy currency', 'an electron carrier']);
  await panel(page).getByRole('tab', { name: 'Tasks & Exam' }).click();
  await expect(study.getByRole('checkbox')).toHaveCount(2);
  await expect(study).toContainText('Where does glycolysis happen?');
  await expect(panel(page).getByRole('button', { name: 'Remove question' })).toHaveCount(1);
  await expect(button(page, 'Play')).toBeDisabled(); // no audio was saved for this one
});

test('only one tab works at a time, whichever interface it is, and taking over mid-recording loses nothing', async ({ page, context }) => {
  await seed(page, RESPIRATION);
  await page.goto(NEW);
  await expect(title(page)).toHaveValue('Cellular respiration');
  const old = await context.newPage();
  await old.goto(APP);
  await expect(old.getByText('open in another tab')).toBeVisible();
  await old.close();

  await button(page, 'Record').click();
  await say(page, 'A finished line.');
  await page.evaluate(() => window.mumble('a half heard one'));
  const second = await context.newPage();
  await second.goto(NEW);
  await expect(second.getByRole('heading', { name: 'Lecture Notes is open in another tab' })).toBeVisible();
  await button(second, 'Use this tab instead').click();
  await expect(second.getByText('a half heard one')).toBeVisible();
  await expect(second.getByText('A finished line.')).toBeVisible();
  await expect(page.getByText('Everything from this tab was saved.')).toBeVisible();
  await second.close();
  await button(page, 'Use this tab instead').click(); // like the full app, a stopped tab waits to be asked
  await expect(title(page)).toHaveValue('Cellular respiration');
  await expect(blocks(page)).toHaveCount(5);
});

test('a tab that was taken over never deletes what the other one recorded', async ({ page, context }) => {
  await page.addInitScript(() => {
    if (navigator.mediaDevices) navigator.mediaDevices.getUserMedia = () => new Promise((_, reject) => { window.refuse = () => reject(new DOMException('no', 'NotAllowedError')); });
  });
  await page.goto(NEW);
  await button(page, 'New Recording').click();
  await page.waitForFunction(() => window.refuse); // the permission question is open
  const second = await context.newPage();
  await second.goto(NEW);
  await button(second, 'Use this tab instead').click();
  await button(second, 'Record').click();
  await say(second, 'The whole class.');
  await button(second, 'Finish').click();
  await expect(blocks(second)).toHaveCount(1);
  await page.evaluate(() => window.refuse());
  await page.waitForTimeout(500);
  const { lectures } = await stored(second);
  expect(lectures.map((l) => l.segments.map((x) => x.text))).toEqual([['The whole class.']]);
});

for (const saveAudio of [true, false]) test(`when only the speech service is refused, no empty lecture is left behind (saving audio: ${saveAudio})`, async ({ page }) => {
  await seed(page, RESPIRATION);
  await page.evaluate((save) => { const s = JSON.parse(localStorage.getItem('lecture-notes-settings')); localStorage.setItem('lecture-notes-settings', JSON.stringify({ ...s, saveAudio: save })); }, saveAudio);
  await page.goto(NEW);
  await button(page, 'New Recording').click();
  await expect(title(page)).toHaveValue(/^CS 301 Lecture/);
  await page.waitForFunction(() => window.sr);
  await page.evaluate(() => { window.sr.onaudiostart = null; });
  await page.evaluate(() => { navigator.permissions.query = async () => ({ state: 'denied' }); window.srFail('not-allowed'); });
  await expect(page.getByText('Microphone access is blocked.')).toBeVisible();
  await expect(title(page)).toHaveValue('Cellular respiration');
  await expect.poll(async () => { const { lectures, audio } = await stored(page); return [lectures.length, audio]; }).toEqual([1, 0]);
});

test('going to the full app right after Finish keeps the last half-heard words and the sound', async ({ page }) => {
  await page.goto(NEW);
  await button(page, 'New Recording').click();
  await say(page, 'First line.');
  await page.waitForTimeout(1000);
  await page.evaluate(() => { window.mumble('and one last thing'); window.sr.stop = () => {}; }); // slow to answer
  await button(page, 'Finish').click();
  await page.getByRole('button', { name: /^Open the full app/ }).click();
  await expect(page).toHaveURL(`${APP}/`);
  const { lectures: [l], audio } = await stored(page);
  expect(l.segments.map((x) => x.text)).toEqual(['First line.', 'and one last thing']);
  expect(audio).toBeGreaterThan(0);
});

test('highlights move along when an earlier word is corrected', async ({ page }) => {
  const text = 'The mitochondria is important. It makes two ATP.';
  const highlighted = 'It makes two ATP.';
  await seed(page, { ...RESPIRATION, segments: [{ t: 0, text }], highlights: [{ t: 0, from: 29, to: 46, text: highlighted }] });
  await page.goto(NEW);
  await expect(page.locator('[data-segment] mark')).toHaveText(highlighted);
  await page.getByText(highlighted).first().click(); // turning it off removes the saved one too
  await expect(page.locator('[data-segment] mark')).toHaveCount(0);
  await expect.poll(async () => (await stored(page)).lectures[0].highlights).toEqual([]);
});

test('playback ends at a very short last piece of sound instead of starting over', async ({ page }) => {
  await page.goto(NEW);
  await button(page, 'New Recording').click();
  await say(page, 'Hello.');
  await page.waitForTimeout(1500);
  await button(page, 'Finish').click();
  await page.waitForTimeout(500);
  await page.goto(`${APP}/theme.js`);
  const { lectures: [l] } = await stored(page);
  const [first] = l.audio;
  await seed(page, { ...l, durationMs: first.dur + 300, audio: [first, { ...first, t: first.dur, dur: 300 }] });
  await page.goto(NEW);
  await button(page, 'Play').click();
  await expect(button(page, 'Pause playback')).toBeVisible();
  await expect(button(page, 'Play')).toBeVisible({ timeout: 8000 });
});

test('untidy study notes are shown whole', async ({ page }) => {
  await seed(page, { ...RESPIRATION, studyNotes: '## Summary\n**Force = m*a** is the second law.\n\n**Important: read chapter 4 before Monday\n\n`unclosed code here\n\n```V = I*R```\n\nafter _this_ one\n## To do\n- Read\n---\n' });
  await page.goto(NEW);
  const study = panel(page).getByRole('tabpanel');
  for (const text of ['**Force = m*a** is the second law.', '**Important: read chapter 4 before Monday', '`unclosed code here', 'V = I*R', 'after this one']) await expect(study).toContainText(text);
  await panel(page).getByRole('tab', { name: 'Tasks & Exam' }).click();
  await expect(study.getByRole('checkbox', { name: 'Read', exact: true })).toBeVisible();
});

test('sound without words, and words without sound, are explained', async ({ page }) => {
  await page.goto(NEW);
  await button(page, 'New Recording').click();
  await expect(page.getByText('Listening. The first words')).toBeVisible();
  await page.waitForTimeout(1500);
  await button(page, 'Finish').click();
  await expect(page.getByText('The sound was saved, but no words were transcribed.')).toBeVisible();
  // Lines that go on long after the sound stops
  await page.goto(`${APP}/theme.js`);
  const { lectures: [l] } = await stored(page);
  await seed(page, { ...l, durationMs: 60000, segments: [{ t: 0, text: 'Heard and saved.' }, { t: 30000, text: 'Only heard.' }] });
  await page.goto(NEW);
  await page.locator('[data-segment]').nth(1).getByRole('button', { name: /^Jump to/ }).click();
  await button(page, 'Play').click();
  await expect(page.getByText('No audio was saved for this part')).toBeVisible();
  expect(await timer(page)).toBe(30);
});

test('recording carries on with another microphone when one disconnects', async ({ page }) => {
  await page.addInitScript(() => {
    if (!navigator.mediaDevices) return;
    const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async (c) => { window.mic = await real(c); return window.mic; };
  });
  await page.goto(NEW);
  await button(page, 'New Recording').click();
  await say(page, 'Hello.');
  await page.waitForTimeout(1000);
  await page.evaluate(() => { const [track] = window.mic.getAudioTracks(); track.stop(); track.dispatchEvent(new Event('ended')); });
  await expect(page.getByText('Recording continues with the microphone')).toBeVisible();
  await page.waitForTimeout(1000);
  await button(page, 'Finish').click();
  await expect.poll(async () => (await stored(page)).lectures[0].audio.length).toBe(2);
});

test.describe('with Whisper', () => {
test.use({ settings: { ...SETTINGS, engine: 'whisper' } });
// The model is a big download, so its worker is replaced. The microphone and audio tap are real.
test.beforeEach(({ context }) => context.route('**/whisper-worker.js', (route) => route.fulfill({
  contentType: 'text/javascript',
  body: `let n = 0; onmessage = ({ data }) => setTimeout(() => postMessage(data.type === 'load'
    ? { type: 'done', id: data.id, device: 'wasm' }
    : { type: 'done', id: data.id, text: '', chunks: [{ text: ' Piece ' + ++n + ' in ' + data.language + ', ' + (data.audio.length > 16000 ? 'long' : 'short'), timestamp: [0, data.audio.length / 16000] }] }), 700);`,
})));

test('a microphone that is gone for good stays on screen as a warning', async ({ page }) => {
  await page.addInitScript(() => {
    if (!navigator.mediaDevices) return;
    const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async (c) => {
      if (window.mic) throw new DOMException('none', 'NotFoundError');
      window.mic = await real(c);
      return window.mic;
    };
  });
  await page.goto(NEW);
  await button(page, 'New Recording').click();
  await page.waitForTimeout(2000);
  await page.evaluate(() => { const [track] = window.mic.getAudioTracks(); track.stop(); track.dispatchEvent(new Event('ended')); });
  await expect(page.getByRole('alert')).toContainText('nothing is being transcribed or saved');
  await expect(blocks(page)).toHaveCount(1); // what was heard before is still transcribed
  await expect(page.getByRole('alert')).toContainText('nothing is being transcribed or saved');
  await button(page, 'Pause').click();
  await button(page, 'Resume').click();
  await expect(page.getByRole('alert')).toContainText('nothing is being transcribed or saved');
  await button(page, 'Finish').click();
});

test('a blocked microphone is explained and leaves no empty lecture behind', async ({ page }) => {
  await page.addInitScript(() => {
    if (navigator.mediaDevices) navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('no', 'NotAllowedError'); };
  });
  await seed(page, RESPIRATION);
  await page.goto(NEW);
  await button(page, 'New Recording').click();
  await expect(page.getByText('Microphone access is blocked.')).toBeVisible();
  await expect(title(page)).toHaveValue('Cellular respiration');
  expect((await stored(page)).lectures).toHaveLength(1);
});

test('live Whisper transcribes at a pause, and finishes the last piece after the recording ends', async ({ page }) => {
  await page.goto(NEW);
  await button(page, 'New Recording').click();
  await expect(page.getByText('Listening, privately on this computer…')).toBeVisible();
  await page.waitForTimeout(2500);
  await button(page, 'Pause').click();
  await expect(blocks(page)).toHaveText([/Piece 1 in en, long/]);
  await button(page, 'Resume').click();
  await page.waitForTimeout(2500);
  await button(page, 'Finish').click();
  await expect(page.getByText('Whisper is transcribing the end')).toBeVisible();
  await expect(blocks(page)).toHaveCount(2);
  await expect(page.getByText('Whisper is transcribing the end')).toHaveCount(0);
  await expect.poll(async () => (await stored(page)).lectures[0].segments.length).toBe(2);
});
});
