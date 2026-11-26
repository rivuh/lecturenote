// End-to-end tests: the real app, served by serve.py with its security policy, in Chrome or Edge,
// talking to the fake model server in mock-model.js. See CONTRIBUTING.md for how to run them.
import { test as base, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const APP = 'http://127.0.0.1:8799';
const MOCK = 'http://127.0.0.1:11998';
const fixture = name => fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url));

// Every test fails if the page logs an error or throws. That includes security-policy violations,
// which the browser reports as console errors. Tests that expect errors list them in allowedErrors.
const test = base.extend({
  allowedErrors: [[], { option: true }],
  page: async ({ page, allowedErrors }, use) => {
    // Opening Settings checks the default model server, Ollama at 127.0.0.1:11434. Send that to the fake server
    // too, so the tests don't depend on whether Ollama happens to run on this computer (it doesn't on GitHub's).
    await page.context().route(/^http:\/\/127\.0\.0\.1:11434\//, route =>
      route.continue({ url: route.request().url().replace(':11434', `:${new URL(MOCK).port}`) }));
    const problems = [];
    page.on('console', m => { if (m.type() === 'error' && !allowedErrors.some(re => re.test(m.text()))) problems.push(m.text()); });
    page.on('pageerror', e => problems.push(String(e)));
    await use(page);
    expect(problems, 'errors in the page').toEqual([]);
  },
});

test.beforeEach(async ({ request }) => { await request.get(`${MOCK}/log/clear`); });
const modelLog = async request => (await request.get(`${MOCK}/log`)).json();

async function skipSetup(page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Skip for now' }).click();
  await expect(page.getByRole('heading', { name: 'Ready for class' })).toBeVisible();
}

async function useOllama(page, model = 'good') {
  await page.locator('#openSettings').click();
  await page.locator('#sProvider').selectOption('ollama');
  await page.locator('#sBase').fill(MOCK);
  await page.locator('#testConn').click();
  await expect(page.locator('#testResult')).toContainText('Connected');
  await page.locator('#sModel').fill(model);
  await page.locator('#saveSettings').click();
  await expect(page.locator('#settings')).toBeHidden();
}

const LINES = [
  [0, 'Today we are covering cellular respiration.'],
  [5000, 'Glycolysis happens in the cytoplasm.'],
  [10000, 'Then the Krebs cycle runs in the mitochondria.'],
  [15000, 'Oxygen is the final electron acceptor.'],
];
// There's no microphone in the tests, so transcript lines are added the way the speech service adds them
// New lecture: the app saves it before opening it, so wait until it is the one on screen
async function openNewLecture(page) {
  const before = await page.evaluate(() => state.currentId);
  await page.locator('#newLecture').click();
  await page.waitForFunction(prev => current() && state.currentId !== prev && document.querySelector('#lecTitle'), before);
}
async function newLectureWithTranscript(page) {
  await openNewLecture(page);
  await page.evaluate(lines => { const L = current(); for (const [t, s] of lines) addSegment(L.id, t, s); }, LINES);
  await expect(page.locator('#timeline .seg[data-t]')).toHaveCount(LINES.length);
}

async function generate(page, tab) {
  await page.locator(`#studyTabs [data-tab="${tab}"]`).click();
  await page.locator('#genBtn').click();
}

test('first run asks two questions, then opens Settings to connect', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Set up Lecture Notes' })).toBeVisible();
  await page.getByLabel(/Whisper, on this computer/).check();
  await page.getByLabel(/A cloud service, with your own API key/).check();
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.locator('#settings')).toBeVisible();
  await expect(page.locator('#sEngine')).toHaveValue('whisper');
  await expect(page.locator('#sProvider')).toHaveValue('anthropic');
  await page.locator('#cancelSettings').click();
  await expect(page.getByRole('heading', { name: 'Ready for class' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Ready for class' })).toBeVisible();
});

test('notes, flags, fixing the transcript and search, and it all survives a reload', async ({ page }) => {
  await skipSetup(page);
  await newLectureWithTranscript(page);
  await page.locator('#lecTitle').fill('Cellular respiration');
  await page.locator('#lecCourse').fill('BIOL 1030');

  const note = page.locator('#noteInput');
  await note.fill('net 2 ATP from glycolysis');
  await note.press('Enter');
  await note.fill('exam topic');
  await note.press('Alt+1');
  await note.press('Alt+2');
  await expect(page.locator('#timeline .note')).toHaveCount(3);
  await expect(page.locator('#timeline .note.important')).toContainText('exam topic');
  await expect(page.locator('#timeline .note.confused')).toContainText('Marked confusing');

  const line = page.locator('#timeline .seg[data-t] .tx').nth(1);
  await line.click();
  await page.keyboard.press('End');
  await page.keyboard.type(' (fixed)');
  await page.keyboard.press('Enter');
  await expect(page.locator('#timeline .seg[data-t] .tx').nth(1)).toHaveText('Glycolysis happens in the cytoplasm. (fixed)');

  await page.locator('#search').fill('krebs');
  await expect(page.locator('#timeline mark')).toHaveText(['Krebs']);
  await expect(page.locator('.lec-item')).toHaveCount(1);
  await page.locator('#search').fill('nothing like this');
  await expect(page.locator('.lec-item')).toHaveCount(0);
  await page.locator('#search').fill('');

  await page.waitForTimeout(1500); // saves are batched for a moment
  await page.reload();
  await expect(page.locator('#lecTitle')).toHaveValue('Cellular respiration');
  await expect(page.locator('#lecCourse')).toHaveValue('BIOL 1030');
  await expect(page.locator('.course-name')).toHaveText(['BIOL 1030']);
  await expect(page.locator('#timeline .note')).toHaveCount(3);
  await expect(page.locator('#timeline .seg[data-t] .tx').nth(1)).toHaveText('Glycolysis happens in the cytoplasm. (fixed)');
});

test('makes every study tool with a local model, and answers questions', async ({ page, request }) => {
  await skipSetup(page);
  await useOllama(page);
  await newLectureWithTranscript(page);

  await generate(page, 'notes');
  await expect(page.locator('#studyOut h3', { hasText: 'Summary' })).toBeVisible();
  await expect(page.locator('#studyOut .tlink').first()).toBeVisible();
  await expect(page.locator('.lec-item .ready')).toBeVisible();

  await generate(page, 'cheatsheet');
  await expect(page.locator('#studyOut table')).toBeVisible();

  await generate(page, 'flashcards');
  const cards = page.locator('#studyOut .card');
  await expect(cards).toHaveCount(3);
  await expect(cards.first().locator('.a')).toBeHidden();
  await cards.first().click();
  await expect(cards.first().locator('.a')).toBeVisible();

  await generate(page, 'exam');
  await expect(page.locator('#studyOut details.answers')).toBeVisible();
  await expect(page.locator('#studyOut details.answers')).not.toHaveAttribute('open');

  await page.locator('#studyTabs [data-tab="ask"]').click();
  await page.locator('#askInput').fill('What is the final electron acceptor?');
  await page.locator('#askInput').press('Enter');
  await expect(page.locator('#studyOut .msg.assistant')).toContainText('oxygen');
  await page.locator('#studyOut .msg.assistant .tlink').click();
  await expect(page.locator('#timeline .seg.flash')).toHaveCount(1);

  const log = await modelLog(request);
  expect(log.map(e => e.kind)).toEqual(['notes', 'cheatsheet', 'flashcards', 'exam', 'ask']);
  expect(log.at(-1).roles[0]).toBe('system');
  expect(log.at(-1).roles.at(-1)).toBe('user');
});

test('attached slides are read and sent with the lecture', async ({ page, request }) => {
  await skipSetup(page);
  await useOllama(page);
  await newLectureWithTranscript(page);
  await page.locator('#slidesFile').setInputFiles(fixture('slides.pdf'));
  await expect(page.locator('.slides-chip')).toContainText('slides.pdf');
  await generate(page, 'notes');
  await expect(page.locator('#studyOut h3', { hasText: 'Summary' })).toBeVisible();
  const log = await modelLog(request);
  expect(log[0].slides).toBe(true);
});

// Choosing "Other local server" quietly checks its default address (port 8080), where nothing runs in the tests
test.describe('other providers', () => {
  test.use({ allowedErrors: [/ERR_CONNECTION_REFUSED/] });

test('works with an OpenAI-compatible server and with the Claude API', async ({ page, request }) => {
  await skipSetup(page);
  await page.locator('#openSettings').click();
  await page.locator('#sProvider').selectOption('custom');
  await page.locator('#sBase').fill(`${MOCK}/openai/v1`);
  await page.locator('#sModel').fill('good');
  await page.locator('#saveSettings').click();
  await newLectureWithTranscript(page);
  await generate(page, 'notes');
  await expect(page.locator('#studyOut h3', { hasText: 'Summary' })).toBeVisible();

  // Claude's address is fixed in the app; point it at the fake server for the test
  await page.evaluate(m => { PROVIDERS.anthropic.base = `${m}/anthropic/v1`; }, MOCK);
  await page.locator('#openSettings').click();
  await page.locator('#sProvider').selectOption('anthropic');
  await page.locator('#sKey').fill('good-key');
  await page.locator('#testConn').click();
  await expect(page.locator('#testResult')).toContainText('Connected');
  await page.locator('#saveSettings').click();
  await generate(page, 'flashcards');
  await expect(page.locator('#studyOut .card')).toHaveCount(3);

  const claude = (await modelLog(request)).filter(e => e.api === 'anthropic');
  expect(claude).toHaveLength(1);
  expect(claude[0]).toMatchObject({ model: 'claude-opus-5-5', effort: 'high', fallbacks: 'default' });
  expect(claude[0].beta).toContain('server-side-fallback');
});
});

test.describe('when something goes wrong', () => {
  test.use({ allowedErrors: [/Failed to load resource/] });

  test('a model failing part-way shows its error, and Generate works again', async ({ page }) => {
    await skipSetup(page);
    await useOllama(page, 'midfail');
    await newLectureWithTranscript(page);
    await generate(page, 'notes');
    await expect(page.locator('#genStatus')).toContainText('CUDA out of memory');
    await expect(page.locator('#genBtn')).toBeEnabled();
  });

  test('a rate limit is waited out, then notes are made', async ({ page, request }) => {
    await skipSetup(page);
    await useOllama(page, 'ratelimit');
    await newLectureWithTranscript(page);
    await generate(page, 'notes');
    await expect(page.locator('#studyOut h3', { hasText: 'Summary' })).toBeVisible({ timeout: 20_000 });
    expect((await modelLog(request)).length).toBe(2);
  });

  test('a wrong API key gets a clear message', async ({ page }) => {
    await skipSetup(page);
    await page.evaluate(m => { PROVIDERS.anthropic.base = `${m}/anthropic/v1`; }, MOCK);
    await page.locator('#openSettings').click();
    await page.locator('#sProvider').selectOption('anthropic');
    await page.locator('#sKey').fill('wrong-key');
    await page.locator('#testConn').click();
    await expect(page.locator('#testResult')).toContainText('rejected the API key');
  });
});

test('exports Markdown, and a backup restores into an empty browser', async ({ page, browser }, testInfo) => {
  await skipSetup(page);
  await newLectureWithTranscript(page);
  await page.locator('#lecTitle').fill('Backup me');
  await page.locator('#noteInput').fill('remember this');
  await page.locator('#noteInput').press('Enter');

  await page.locator('#moreBtn').click();
  const [md] = await Promise.all([page.waitForEvent('download'), page.locator('[data-act="export"]').click()]);
  const text = await readFile(await md.path(), 'utf8');
  for (const part of ['# Backup me', '## My notes', 'remember this', '## Transcript', 'Glycolysis happens in the cytoplasm.']) expect(text).toContain(part);

  await page.waitForTimeout(1500);
  await page.locator('#openSettings').click();
  const [backup] = await Promise.all([page.waitForEvent('download'), page.locator('#backupBtn').click()]);
  const file = testInfo.outputPath('backup.json');
  await backup.saveAs(file);
  const data = JSON.parse(await readFile(file, 'utf8'));
  expect(data.app).toBe('lecture-notes');
  expect(data.lectures).toHaveLength(1);

  const context = await browser.newContext();
  const fresh = await context.newPage();
  await fresh.goto(APP);
  await fresh.getByRole('button', { name: 'Skip for now' }).click();
  await fresh.locator('#openSettings').click();
  await fresh.locator('#restoreFile').setInputFiles(file);
  await expect(fresh.locator('.lec-item .t')).toHaveText(['Backup me']);
  await fresh.locator('#cancelSettings').click();
  await fresh.locator('.lec-item').click();
  await expect(fresh.locator('#timeline .note')).toContainText('remember this');
  await context.close();
});

test('reminds you to back up, and stops once you do', async ({ page }) => {
  const nudge = page.locator('#backupNudge');
  // Lines normally arrive during a recording, and the sidebar (with the reminder) is redrawn when it stops
  const stopRecording = () => page.evaluate(() => renderSidebar());
  await skipSetup(page);
  await newLectureWithTranscript(page);
  await stopRecording();
  await expect(nudge).toBeHidden(); // one lecture isn't worth a reminder yet
  await newLectureWithTranscript(page);
  await stopRecording();
  await expect(nudge).toBeVisible();
  await expect(nudge).toContainText("You haven't made a backup yet.");

  await nudge.getByRole('button', { name: 'Later' }).click();
  await expect(nudge).toBeHidden();
  await page.evaluate(() => { settings.backupNagAfter = 0; renderSidebar(); }); // as if three days passed
  await expect(nudge).toBeVisible();

  await Promise.all([page.waitForEvent('download'), nudge.getByRole('button', { name: 'Download backup' }).click()]);
  await expect(nudge).toBeHidden();
  await page.reload();
  await expect(page.locator('.lec-item')).toHaveCount(2);
  await expect(nudge).toBeHidden();
  await page.locator('#openSettings').click();
  await expect(page.locator('#lastBackup')).toHaveText('Last backup: today.');
  await page.locator('#cancelSettings').click();

  // Two weeks later, with changes since the last backup, it asks again
  await page.evaluate(() => { settings.lastBackupAt = Date.now() - 15 * 864e5; renderSidebar(); });
  await expect(nudge).toContainText('Last backup: 2 weeks ago.');
});

test('deleting a lecture asks first, then removes it', async ({ page }) => {
  await skipSetup(page);
  await newLectureWithTranscript(page);
  page.once('dialog', d => d.dismiss());
  await page.locator('#moreBtn').click();
  await page.locator('[data-act="delete"]').click();
  await expect(page.locator('.lec-item')).toHaveCount(1);
  page.once('dialog', d => d.accept());
  await page.locator('#moreBtn').click();
  await page.locator('[data-act="delete"]').click();
  await expect(page.locator('.lec-item')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Ready for class' })).toBeVisible();
});

test('light or dark previews as you click, and is kept only when saved', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await skipSetup(page);
  const background = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  const dark = await background();
  await page.locator('#openSettings').click();
  await page.getByRole('radio', { name: 'Light', exact: true }).check();
  const light = await background();
  expect(light).not.toBe(dark);
  await page.keyboard.press('Escape');
  await expect.poll(background).toBe(dark);
  await page.locator('#openSettings').click();
  await page.getByRole('radio', { name: 'Light', exact: true }).check();
  await page.locator('#saveSettings').click();
  await page.reload();
  await expect.poll(background).toBe(light);
});

test('only one tab is active at a time, and another tab can take over', async ({ context }) => {
  const first = await context.newPage();
  await first.goto(APP);
  await first.getByRole('button', { name: 'Skip for now' }).click();
  const second = await context.newPage();
  await second.goto(APP);
  await expect(second.locator('#inactive')).toBeVisible();
  await second.locator('#takeOver').click();
  await expect(second.locator('#inactive')).toBeHidden();
  await expect(first.locator('#inactive')).toBeVisible();
});

test.describe('on a phone-sized screen', () => {
  test.use({ viewport: { width: 375, height: 812 } });

  test('the lecture list is a drawer, and Transcript and Study take turns', async ({ page }) => {
    await skipSetup(page);
    await expect(page.locator('aside')).toBeHidden();
    await page.locator('.phonebar [data-nav]').click();
    await expect(page.locator('aside')).toBeVisible();
    await page.locator('#newLecture').click();
    await expect(page.locator('aside')).toBeHidden();
    await expect(page.locator('#timeline')).toBeVisible();
    await expect(page.locator('#studyOut')).toBeHidden();
    await page.locator('.viewswitch [data-view="study"]').click();
    await expect(page.locator('#studyOut')).toBeVisible();
    await expect(page.locator('#timeline')).toBeHidden();
  });
});

test.describe('security', () => {
  test.use({ allowedErrors: [/Content Security Policy|Refused to (load|execute)/] });

  test('the page refuses injected and outside scripts', async ({ page }) => {
    await skipSetup(page);
    const result = await page.evaluate(async () => {
      window.__pwned = false;
      const div = document.createElement('div');
      div.innerHTML = '<img src="data:," onerror="window.__pwned = true">';
      document.body.append(div);
      const inline = document.createElement('script');
      inline.textContent = 'window.__pwned = true';
      document.body.append(inline);
      const outside = document.createElement('script');
      outside.src = 'https://cdn.jsdelivr.net/npm/lodash@4.17.21/lodash.min.js';
      document.body.append(outside);
      await new Promise(r => setTimeout(r, 1500));
      return { pwned: window.__pwned, lodash: typeof window._ };
    });
    expect(result).toEqual({ pwned: false, lodash: 'undefined' });
  });

  test('the local server serves only the app', async ({ request }) => {
    for (const path of ['/serve.py', '/personal/notes.md', '/HOW%20TO%20USE.md', '/package.json', '/tests/mock-model.js', '/.git/config'])
      expect((await request.get(path)).status(), path).toBe(404);
    const page = await request.get('/');
    expect(page.headers()['content-security-policy']).toContain("script-src 'self'");
    expect((await request.get('/', { headers: { Host: 'evil.example:8799' } })).status()).toBe(403);
  });

  test('a setup link asks before changing anything', async ({ page }) => {
    await skipSetup(page);
    let message = '';
    page.once('dialog', d => { message = d.message(); d.dismiss(); });
    await page.goto('/?provider=custom&server=evil.example:9000');
    await expect(page.getByRole('heading', { name: 'Ready for class' })).toBeVisible();
    expect(message).toContain('evil.example');
    expect(await page.evaluate(() => settings.provider)).toBe('ollama');
    page.once('dialog', d => d.accept());
    await page.goto(`/?provider=ollama&server=${encodeURIComponent(MOCK)}&model=good`);
    await expect(page.getByRole('heading', { name: 'Ready for class' })).toBeVisible();
    expect(await page.evaluate(() => [settings.provider, profileOf('ollama').baseUrl, profileOf('ollama').model])).toEqual(['ollama', MOCK, 'good']);
  });

  test('a setup link naming a built-in property, or a new server, cannot break Settings or move a saved key', async ({ page }) => {
    await skipSetup(page);
    await page.goto('/?provider=__proto__');
    await expect(page.getByRole('heading', { name: 'Ready for class' })).toBeVisible();
    await page.locator('#openSettings').click();
    await expect(page.locator('#sProvider')).toHaveValue('ollama');
    await page.locator('#cancelSettings').click();
    await page.evaluate(() => { settings.profiles.custom = { baseUrl: 'http://127.0.0.1:8080/v1', apiKey: 'secret' }; saveSettings(); });
    let message = '';
    page.once('dialog', d => { message = d.message(); d.accept(); });
    await page.goto('/?provider=custom&server=other.example:9000');
    await expect(page.getByRole('heading', { name: 'Ready for class' })).toBeVisible();
    expect(message).toContain('Remove the key');
    expect(await page.evaluate(() => [profileOf('custom').baseUrl, profileOf('custom').apiKey])).toEqual(['http://other.example:9000/v1', '']);
  });
});

test('flashcards are read in numbered forms too, and a failed Ask keeps the question', async ({ page }) => {
  await skipSetup(page);
  const cards = await page.evaluate(() => parseCards('1. Q: What is ATP?\nA: The energy currency.\n\nQ2: Where is glycolysis?\nA2: The cytoplasm.').map(c => [c.q, c.a]));
  expect(cards).toEqual([['What is ATP?', 'The energy currency.'], ['Where is glycolysis?', 'The cytoplasm.']]);
  await newLectureWithTranscript(page);
  await page.evaluate(() => { settings.provider = 'anthropic'; settings.profiles.anthropic = { apiKey: '' }; });
  await page.locator('#studyTabs [data-tab="ask"]').click();
  await page.locator('#askInput').fill('What is glycolysis?');
  await page.locator('#askForm button[type=submit]').click();
  await expect(page.locator('#settings')).toBeVisible();
  await page.locator('#cancelSettings').click();
  await expect(page.locator('#askInput')).toHaveValue('What is glycolysis?');
});

test('Ask sends only answered questions as history, so roles always alternate', async ({ page, request }) => {
  await skipSetup(page);
  await useOllama(page);
  await newLectureWithTranscript(page);
  await page.evaluate(() => { current().chat = [{ role: 'user', text: 'first', at: 1 }, { role: 'assistant', text: 'answer', at: 2 }, { role: 'user', text: 'failed one', at: 3 }]; });
  await page.locator('#studyTabs [data-tab="ask"]').click();
  await page.locator('#askInput').fill('next question');
  await page.locator('#askForm button[type=submit]').click();
  await expect(page.locator('#studyOut .msg.assistant')).toHaveCount(2);
  const log = await modelLog(request);
  expect(log.at(-1).roles).toEqual(['system', 'user', 'assistant', 'user']);
});

test('the Whisper worker and the live audio tap load under the security policy', async ({ page }) => {
  await skipSetup(page);
  const result = await page.evaluate(async () => {
    const ctx = new AudioContext();
    await ctx.audioWorklet.addModule('tap-worklet.js');
    new AudioWorkletNode(ctx, 'tap');
    await ctx.close();
    const worker = new Worker('whisper-worker.js', { type: 'module' });
    const outcome = await new Promise(resolve => {
      worker.onerror = e => resolve('error: ' + (e.message || 'worker failed to load'));
      setTimeout(() => resolve('loaded'), 3000);
    });
    worker.terminate();
    return outcome;
  });
  expect(result).toBe('loaded');
});

// Downloads the Whisper model (about 40 MB) from Hugging Face, so it only runs when asked: WHISPER_TEST=1 npm test
test('imports a recording and transcribes it with Whisper', async ({ page }) => {
  test.skip(!process.env.WHISPER_TEST, 'set WHISPER_TEST=1 to run (downloads the Whisper model)');
  test.setTimeout(240_000);
  await skipSetup(page);
  await page.evaluate(() => { settings.whisperModel = 'whisper-tiny'; saveSettings(); });
  await page.locator('#importFile').setInputFiles(fixture('lecture-16s.wav'));
  await expect(page.locator('#timeline .seg[data-t]').first()).toContainText(/cellular respiration/i, { timeout: 200_000 });
  await expect(page.locator('#playBtn')).toBeVisible({ timeout: 60_000 });
});
