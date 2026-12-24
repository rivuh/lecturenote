// Things that go wrong in real classrooms: crashes, lost Wi-Fi, impatient clicking, sleeping laptops, old or damaged data.
import { chromium } from '@playwright/test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readStudyNotes } from '../src/lib/studyNotes.js';
import { APP, blocks, button, expect, NEW, panel, RESPIRATION, say, seed, SETTINGS, stored, test, timer, title } from './real.js';

const jump = (page, n) => page.locator('[data-segment]').nth(n).getByRole('button', { name: /^Jump to/ }).click();

test('Wi-Fi dropping mid-lecture: says so, keeps the sound, and picks up as soon as it is back', async ({ page, context }) => {
  await page.goto(NEW);
  await button(page, 'New Recording').click();
  await say(page, 'Before the drop.');
  await context.setOffline(true);
  await page.evaluate(() => { window.mumble('half a'); window.srFail('network'); });
  await expect(page.getByRole('alert')).toContainText('You’re offline');
  for (let i = 0; i < 2; i++) { await page.waitForFunction(() => window.sr); await page.evaluate(() => window.srFail('network')); }
  await expect(blocks(page)).toHaveCount(2); // the half-heard words were kept
  await context.setOffline(false);
  await page.waitForFunction(() => window.sr, null, { timeout: 1000 }); // at once, not after the 4 s wait
  await say(page, 'After the drop.');
  await expect(page.getByRole('alert')).toHaveCount(0);
  await button(page, 'Finish').click();
  await expect.poll(async () => (await stored(page)).lectures[0].segments.map((s) => s.text)).toEqual(['Before the drop.', 'half a', 'After the drop.']);
  expect((await stored(page)).lectures[0].audio).toHaveLength(1); // one unbroken piece
});

test('the browser crashing mid-recording loses at most the last few seconds', async ({ browserName }, info) => {
  test.setTimeout(45_000);
  const profile = await mkdtemp(join(tmpdir(), 'lecture-notes-test-'));
  const options = { channel: info.project.use.channel, args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] };
  const setUp = (context) => context.addInitScript((s) => {
    if (window.location.protocol === 'about:') return;
    localStorage.setItem('lecture-notes-settings', JSON.stringify(s));
    window.SpeechRecognition = class { start() { window.sr = this; setTimeout(() => this.onstart?.()); } stop() { setTimeout(() => this.onend?.()); } };
    window.webkitSpeechRecognition = window.SpeechRecognition;
    window.say = (text) => window.sr.onresult({ resultIndex: 0, results: [Object.assign([{ transcript: text }], { isFinal: true })] });
  }, SETTINGS);
  try {
    let context = await chromium.launchPersistentContext(profile, options);
    await setUp(context);
    let page = await context.newPage();
    await page.goto(NEW);
    await button(page, 'New Recording').click();
    await say(page, 'Said early on.');
    await page.waitForTimeout(11_500);
    await say(page, 'Said just before the crash.');
    await page.waitForTimeout(300);
    const cdp = await context.browser()?.newBrowserCDPSession() ?? await context.newCDPSession(page);
    await cdp.send('Browser.crash').catch(() => {});
    await context.close().catch(() => {});

    context = await chromium.launchPersistentContext(profile, options);
    await setUp(context);
    page = await context.newPage();
    await page.goto(NEW);
    // Edge reopens the crashed tab by itself, so the lecture may already be open there
    const switchHere = button(page, 'Use this tab instead');
    await expect(blocks(page).first().or(switchHere)).toBeVisible();
    if (await switchHere.isVisible()) await switchHere.click();
    await expect(blocks(page)).toHaveText([/Said early on\./, /Said just before the crash\./]);
    const { lectures: [l], audio } = await stored(page);
    expect(audio).toBeGreaterThanOrEqual(2);
    expect(l.durationMs).toBeGreaterThan(9000);
    await button(page, 'Play').click();
    await expect.poll(() => timer(page)).toBeGreaterThanOrEqual(1);
    // and recording carries on in the same lecture
    await button(page, 'Record').click();
    await say(page, 'Back again.');
    await button(page, 'Finish').click();
    await expect(blocks(page)).toHaveCount(3);
    await context.close();
  } finally { await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); }
});

test('impatient clicking never leaves a microphone on, a stuck button or an extra lecture', async ({ page }) => {
  await page.addInitScript(() => {
    if (!navigator.mediaDevices) return;
    const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    window.mics = [];
    navigator.mediaDevices.getUserMedia = async (c) => { const m = await real(c); window.mics.push(m); return m; };
  });
  await page.goto(NEW);
  await expect(button(page, 'New Recording')).toBeVisible();
  await page.evaluate(() => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === 'New Recording'); b.click(); b.click(); b.click(); });
  await expect(button(page, 'Pause')).toBeVisible();
  expect((await stored(page)).lectures).toHaveLength(1);
  for (let i = 0; i < 8; i++) { await button(page, 'Pause').click(); await button(page, 'Resume').click(); }
  await say(page, 'Still listening.');
  await expect(blocks(page)).toHaveCount(1);
  for (let i = 0; i < 4; i++) { await button(page, 'Finish').click(); await button(page, 'Record').click(); await expect(button(page, 'Pause')).toBeVisible(); }
  await button(page, 'Finish').click();
  await expect(button(page, 'Record')).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.mics.flatMap((m) => m.getTracks()).filter((t) => t.readyState === 'live').length), { timeout: 8000 }).toBe(0);
  const { lectures } = await stored(page);
  expect(lectures).toHaveLength(1);
  await button(page, 'Play').click();
  await expect(button(page, 'Play')).toBeVisible({ timeout: 10_000 }); // very short pieces still play to the end
});

test('taking over mid-recording: the next tab carries on in the same lecture with all the sound', async ({ page, context }) => {
  await page.goto(NEW);
  await button(page, 'New Recording').click();
  await say(page, 'In the first tab.');
  await page.waitForTimeout(2500);
  const second = await context.newPage();
  await second.goto(NEW);
  await button(second, 'Use this tab instead').click();
  await expect(second.getByText('In the first tab.')).toBeVisible();
  await button(second, 'Record').click();
  await say(second, 'In the second tab.');
  await second.waitForTimeout(1500);
  await button(second, 'Finish').click();
  await second.waitForTimeout(500);
  const { lectures: [l], audio } = await stored(second);
  expect(l.segments.map((s) => s.text)).toEqual(['In the first tab.', 'In the second tab.']);
  expect(l.audio).toHaveLength(2);
  expect(audio).toBeGreaterThanOrEqual(2);
  expect(l.audio[1].t).toBeGreaterThanOrEqual(l.audio[0].t + l.audio[0].dur - 300);
  await jump(second, 1);
  await button(second, 'Play').click();
  await expect(button(second, 'Pause playback')).toBeVisible();
});

test('a laptop that slept for an hour keeps recording in order', async ({ page }) => {
  await page.addInitScript(() => { const real = Date.now; window.skew = 0; Date.now = () => real() + window.skew; });
  await page.goto(NEW);
  await button(page, 'New Recording').click();
  await say(page, 'Before sleep.');
  await page.waitForTimeout(1200);
  await page.evaluate(() => { window.skew = 3600_000; window.sr.end(); });
  await page.waitForTimeout(1500);
  await say(page, 'After sleep.');
  await button(page, 'Finish').click();
  await page.waitForTimeout(500);
  const { lectures: [l] } = await stored(page);
  expect(l.segments.map((s) => s.text)).toEqual(['Before sleep.', 'After sleep.']);
  expect(l.segments[1].t).toBeGreaterThan(l.segments[0].t);
  await jump(page, 1);
  await button(page, 'Play').click();
  await expect(page.getByText(/could not|undefined|NaN/i)).toHaveCount(0);
});

test('old, damaged and strange records open, and are not made worse', async ({ page }) => {
  const long = `${'word '.repeat(3000)}end.`;
  await seed(page,
    { id: 'bare' },
    { id: 'nulls', title: null, course: 7, date: 'yesterday', segments: null, notes: 'x', audio: {}, durationMs: 'long', highlights: [null, { t: 'a' }], done: 4 },
    { id: 'odd', title: 'Odd', course: '<b>x</b>', date: '2026-12-01', updatedAt: Date.now(), durationMs: 9000, notes: [{ t: 1e12, text: 'far away', kind: 'zzz' }],
      segments: [{ t: 5000, text: 'second 🧬 مرحبا' }, { t: 1000, text: 'first <script>window.bad = 1</script>' }, { t: 5000, text: 'second 🧬 مرحبا' }, { t: 7000, text: long }],
      highlights: [{ t: 5000, from: 0, to: 6, text: 'second' }, { t: 9999, from: 0, to: 3, text: 'gone' }] });
  await page.goto(NEW);
  await expect(title(page)).toHaveValue('Odd');
  await expect(blocks(page).first()).toContainText('first <script>');
  await expect(blocks(page)).toHaveCount(4);
  await expect(page.locator('[data-segment] mark')).toHaveCount(1);
  expect(await page.evaluate(() => window.bad)).toBeUndefined();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.getByRole('textbox', { name: 'Search this transcript' }).fill('مرحبا');
  await expect(page.getByText('1 of 2')).toBeVisible();
  await page.getByRole('navigation').getByRole('button', { name: /^Untitled/ }).first().click();
  await expect(title(page)).toHaveValue('Untitled');
  await title(page).fill('Named');
  await expect.poll(async () => (await stored(page)).lectures.some((l) => l.title === 'Named')).toBe(true);
  expect((await stored(page)).lectures.find((l) => l.id === 'odd').segments).toHaveLength(4);
});

test('when the disk is full, it says so instead of failing quietly', async ({ page }) => {
  await seed(page, RESPIRATION);
  await page.goto(NEW);
  await expect(title(page)).toHaveValue('Cellular respiration');
  await page.evaluate(() => { IDBObjectStore.prototype.put = () => { throw new DOMException('The disk is full', 'QuotaExceededError'); }; });
  await title(page).fill('Renamed');
  await expect(page.getByText('Could not save: The disk is full')).toBeVisible();
});

test('a missing piece of sound is skipped', async ({ page }) => {
  await page.goto(NEW);
  await button(page, 'New Recording').click();
  await say(page, 'Hello.');
  await page.waitForTimeout(2000);
  await button(page, 'Finish').click();
  await page.waitForTimeout(500);
  await page.goto(`${APP}/theme.js`);
  const { lectures: [l] } = await stored(page);
  const [a] = l.audio;
  await seed(page, { ...l, durationMs: a.dur + 60000, audio: [{ ...a, id: 'lost', t: 0, dur: 60000 }, { ...a, t: 60000 }] });
  await page.goto(NEW);
  await button(page, 'Play').click();
  await expect.poll(() => timer(page)).toBeGreaterThanOrEqual(60);
});

test('while recording, another lecture can be read, bookmarked into and renamed without mixing them up', async ({ page }) => {
  await seed(page, RESPIRATION);
  await page.goto(NEW);
  await button(page, 'New Recording').click();
  await say(page, 'New lecture line.');
  await page.getByRole('navigation').getByRole('button', { name: /^Cellular respiration/ }).first().click();
  await expect(title(page)).toHaveValue('Cellular respiration');
  await page.keyboard.press('b');
  await say(page, 'Said while reading.');
  await title(page).fill('Old one renamed');
  await button(page, 'Pause').click();
  await button(page, 'Finish').click();
  await expect(title(page)).toHaveValue('Old one renamed');
  await expect.poll(async () => {
    const { lectures } = await stored(page);
    const old = lectures.find((l) => l.id === 'resp1');
    const made = lectures.find((l) => l.id !== 'resp1');
    return [old.title, old.segments.length, old.notes.length, made.segments.length, made.notes.length, made.title.startsWith('CS 301')];
  }).toEqual(['Old one renamed', 3, 2, 2, 1, true]);
});

test('a lecture recorded here can be continued in the full app, and the other way round', async ({ page }) => {
  await page.goto(NEW);
  await button(page, 'New Recording').click();
  await say(page, 'From the new look.');
  await page.waitForTimeout(1200);
  await button(page, 'Finish').click();
  await page.getByRole('button', { name: /^Open the full app/ }).click();
  await expect(page).toHaveURL(`${APP}/`);
  await page.waitForFunction(() => current()?.segments.length === 1);
  await page.evaluate(() => startRecording());
  await say(page, 'From the full app.');
  await page.waitForTimeout(1200);
  await page.evaluate(() => stopRecording());
  await page.waitForTimeout(800);
  await page.evaluate(() => flushAllSaves());
  await page.goto(NEW);
  await expect(blocks(page)).toHaveText([/From the new look\./, /From the full app\./]);
  const { lectures: [l] } = await stored(page);
  expect(l.audio).toHaveLength(2);
  await jump(page, 1);
  await button(page, 'Play').click();
  await expect(button(page, 'Pause playback')).toBeVisible();
});

test.describe('with Whisper', () => {
  test.use({ settings: { ...SETTINGS, engine: 'whisper' } });
  const worker = (context, body) => context.route('**/whisper-worker.js', (route) => route.fulfill({ contentType: 'text/javascript', body }));
  const reply = (delay) => `onmessage = ({ data }) => setTimeout(() => postMessage(data.type === 'load' ? { type: 'done', id: data.id } : { type: 'done', id: data.id, text: '', chunks: [{ text: 'Heard.', timestamp: [0, data.audio.length / 16000] }] }), data.type === 'load' ? 50 : ${delay});`;

  test('a slow computer falls behind but loses nothing', async ({ page, context }) => {
    await worker(context, reply(2500));
    await page.goto(NEW);
    await button(page, 'New Recording').click();
    for (let i = 0; i < 3; i++) { await page.waitForTimeout(1300); await button(page, 'Pause').click(); await page.waitForTimeout(500); await button(page, 'Resume').click(); }
    await page.waitForTimeout(1300);
    await button(page, 'Finish').click();
    await expect(page.getByText('Whisper is transcribing the end')).toBeVisible();
    await expect(blocks(page)).toHaveCount(4, { timeout: 12_000 });
    const { lectures: [l] } = await stored(page);
    const times = l.segments.map((s) => s.t);
    expect(times).toEqual([...times].sort((a, b) => a - b));
  });

  test('a model that cannot load is explained, and the sound is kept', async ({ page, context }) => {
    await worker(context, "onmessage = ({ data }) => postMessage({ type: 'error', id: data.id, message: 'no network' });");
    await page.goto(NEW);
    await button(page, 'New Recording').click();
    await expect(page.getByRole('alert')).toContainText('Transcribe again from the audio');
    await page.waitForTimeout(1500);
    await button(page, 'Finish').click();
    await expect(page.getByText('The sound was saved, but no words were transcribed.')).toBeVisible({ timeout: 8000 });
    await expect.poll(async () => (await stored(page)).audio).toBeGreaterThan(0);
  });

  test('taking over while Whisper is behind says what is missing', async ({ page, context }) => {
    await worker(context, reply(6000));
    await page.goto(NEW);
    await button(page, 'New Recording').click();
    await page.waitForTimeout(2000);
    const second = await context.newPage();
    await second.goto(NEW);
    await button(second, 'Use this tab instead').click();
    await expect(page.getByText('except the last few seconds Whisper was still transcribing')).toBeVisible();
    await expect.poll(async () => (await stored(second)).lectures[0].audio.length).toBe(1);
    await expect(panel(second)).toBeVisible();
  });
});

const lecture = (page, name) => page.getByRole('navigation').getByRole('button', { name }).first();
/** A lecture with real sound from the fake microphone. */
async function recordFor(page, ms, line = 'Hello.') {
  await page.goto(NEW);
  await button(page, 'New Recording').click();
  await say(page, line);
  await page.waitForTimeout(ms);
  await button(page, 'Finish').click();
  await page.waitForTimeout(400);
}
const sound = (page) => page.evaluate(() => { const el = window.players.at(-1); return { paused: el.paused, at: el.currentTime }; });
const watchPlayer = (page) => page.addInitScript(() => {
  window.players = [];
  const Real = window.Audio;
  window.Audio = function Audio(...a) { const el = new Real(...a); window.players.push(el); return el; };
});
/** Holds back the answer to the browser's microphone question until window.allow() is called. */
const holdQuestion = (page) => page.evaluate(() => {
  const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
  navigator.mediaDevices.getUserMedia = (c) => new Promise((resolve) => { window.allow = () => resolve(real(c)); });
});

test('reloading mid-recording and carrying on keeps the lines in the order they were said', async ({ page }) => {
  page.on('dialog', (d) => d.accept());
  await page.goto(NEW);
  await button(page, 'New Recording').click();
  await page.waitForTimeout(7000);
  await say(page, 'Said before the reload.');
  await page.keyboard.press('b');
  await page.reload();
  await expect(blocks(page)).toHaveCount(1);
  const before = (await stored(page)).lectures[0];
  expect(before.durationMs).toBeGreaterThanOrEqual(before.segments[0].t);
  expect(before.notes).toHaveLength(1);
  await button(page, 'Record').click();
  await say(page, 'Said after it.');
  await button(page, 'Finish').click();
  await expect(blocks(page)).toHaveText([/before the reload/, /after it/]);
});

test('a lecture saved with its length behind its last line is continued after that line', async ({ page }) => {
  await seed(page, { ...RESPIRATION, durationMs: 5000 });
  await page.goto(NEW);
  await button(page, 'Record').click();
  await say(page, 'Newest.');
  await button(page, 'Finish').click();
  await expect(blocks(page).last()).toContainText('Newest.');
});

test('after a short sleep, what was said next can still be played', async ({ page }) => {
  await watchPlayer(page);
  await page.addInitScript(() => { const real = Date.now; window.skew = 0; Date.now = () => real() + window.skew; });
  await page.goto(NEW);
  await button(page, 'New Recording').click();
  await say(page, 'Before sleep.');
  await page.waitForTimeout(2500);
  await page.evaluate(() => { window.skew = 120_000; });
  await page.waitForTimeout(1500);
  await say(page, 'After sleep.');
  await page.waitForTimeout(2500);
  await button(page, 'Finish').click();
  await page.waitForTimeout(500);
  expect((await stored(page)).lectures[0].audio).toHaveLength(2);
  await jump(page, 1);
  await button(page, 'Play').click();
  await expect.poll(async () => (await sound(page)).at).toBeGreaterThan(0.3);
  await expect.poll(() => timer(page)).toBeGreaterThan(121);
  await expect(button(page, 'Play')).toBeVisible({ timeout: 8000 }); // plays to the end and stops
});

test('a time without any sound says so instead of hanging', async ({ page }) => {
  await recordFor(page, 2000);
  await page.goto(`${APP}/theme.js`);
  const { lectures: [l] } = await stored(page);
  // As after a sleep in an older recording: one piece that claims to be far longer than its sound
  await seed(page, { ...l, durationMs: 127_000, segments: [{ t: 0, text: 'First.' }, { t: 60_000, text: 'Later.' }], audio: [{ ...l.audio[0], t: 0, dur: 127_000 }] });
  await page.goto(NEW);
  await jump(page, 1);
  await button(page, 'Play').click();
  await expect(page.getByText('No audio was saved for this part of the lecture.')).toBeVisible();
  await expect(button(page, 'Play')).toBeVisible();
  // The full app's player is shared with these recordings
  await page.goto(`${APP}/`);
  await page.waitForFunction(() => current()?.segments.length === 2);
  await page.evaluate(() => playAt(current(), 60_000));
  await expect(page.getByText('No audio was saved for this part of the lecture.')).toBeVisible();
  expect(await page.evaluate(() => player.el.paused)).toBe(true);
});

test('an old lecture started during the microphone question stops when recording begins', async ({ page }) => {
  await watchPlayer(page);
  await recordFor(page, 4000);
  await holdQuestion(page);
  await button(page, 'Record').click();
  await button(page, 'Play').click();
  await expect.poll(async () => (await sound(page)).paused).toBe(false);
  await page.evaluate(() => window.allow());
  await expect(button(page, 'Pause')).toBeVisible();
  expect((await sound(page)).paused).toBe(true);
  // and the time shown is the recording's, not where the old sound was
  await page.waitForTimeout(1200);
  await button(page, 'Pause').click();
  expect(await timer(page)).toBeGreaterThanOrEqual(5);
});

test('reloading during the microphone question leaves no empty lecture behind', async ({ page }) => {
  await seed(page, RESPIRATION);
  await page.goto(NEW);
  await holdQuestion(page);
  await button(page, 'New Recording').click();
  await expect(title(page)).toHaveValue(/^CS 301 Lecture/);
  await page.reload();
  await expect(title(page)).toHaveValue('Cellular respiration');
  expect((await stored(page)).lectures).toHaveLength(1);
});

test('jumping to the end while playing stops there, and media keys play from the time shown', async ({ page }) => {
  await watchPlayer(page);
  await page.addInitScript(() => { window.keys = {}; navigator.mediaSession.setActionHandler = (name, run) => { window.keys[name] = run; }; });
  await recordFor(page, 7000);
  const slider = page.getByRole('slider', { name: 'Position in the lecture' });
  await button(page, 'Play').click();
  await slider.focus();
  await page.keyboard.press('End');
  await expect(button(page, 'Play')).toBeVisible();
  await page.waitForTimeout(500);
  expect(await timer(page)).toBeGreaterThanOrEqual(7);
  await page.keyboard.press('ArrowLeft');
  const from = await timer(page);
  await page.evaluate(() => window.keys.play());
  await expect(button(page, 'Pause playback')).toBeVisible();
  await expect.poll(async () => (await sound(page)).at).toBeGreaterThan(from - 0.5);
  await page.evaluate(() => window.keys.pause());
  await expect(button(page, 'Play')).toBeVisible();
});

test('a change made in the full app just before leaving it is kept', async ({ page }) => {
  await seed(page, RESPIRATION);
  await page.goto(`${APP}/`);
  await page.waitForFunction(() => current()?.id === 'resp1');
  await page.locator('#lecTitle').fill('Renamed at the last moment');
  await page.goto(NEW);
  await expect(title(page)).toHaveValue('Renamed at the last moment');
});

for (const [width, height] of [[740, 360], [683, 325], [640, 300]]) {
  test(`a ${width}×${height} window still shows the transcript, and matches scroll clear of the audio bar`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    const segments = Array.from({ length: 40 }, (_, i) => ({ t: i * 4000, text: i === 30 ? 'The needle is here.' : `Line ${i} about the cell and its energy.` }));
    await seed(page, { ...RESPIRATION, title: 'A long title about cells '.repeat(8).trim(), segments, durationMs: 160_000 });
    await page.goto(NEW);
    const bar = page.getByRole('region', { name: 'Audio' });
    const room = async () => (await bar.boundingBox()).y - (await page.getByRole('region', { name: 'Transcript' }).boundingBox()).y;
    expect(await room()).toBeGreaterThan(110);
    expect((await page.getByRole('slider', { name: 'Position in the lecture' }).boundingBox()).width).toBeGreaterThan(100);
    expect(await title(page).evaluate((el) => el.scrollHeight <= el.clientHeight + 1)).toBe(true); // one line, not half of the second
    await page.getByRole('textbox', { name: 'Search this transcript' }).fill('needle');
    const match = page.locator('[data-match="0"]');
    await expect(match).toBeVisible();
    await expect.poll(async () => { const box = await match.boundingBox(); return box.y + box.height <= (await bar.boundingBox()).y; }).toBe(true);
    await button(page, 'Record').click();
    await say(page, 'Something new.');
    expect(await room()).toBeGreaterThan(90);
    await expect(button(page, 'Finish')).toBeInViewport({ ratio: 1 });
    await expect(button(page, 'Bookmark Moment')).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
}

test('passing courses with the arrow keys and giving up on a new one keeps the course', async ({ page }) => {
  await seed(page, RESPIRATION, { ...RESPIRATION, id: 'art', course: 'ART 9', title: 'Paint', updatedAt: 1 }, { ...RESPIRATION, id: 'chem', course: 'CHEM 101', title: 'Acids', updatedAt: 2 });
  await page.goto(NEW);
  const picker = page.getByRole('combobox', { name: 'Course' });
  await picker.focus();
  await picker.selectOption('CHEM 101');
  await expect(picker.getByRole('option', { name: 'BIO 102' })).toBeAttached();
  await picker.selectOption('');
  await picker.selectOption({ label: 'New course…' });
  await page.keyboard.press('Escape');
  await expect(picker).toHaveValue('BIO 102');
  await expect.poll(async () => (await stored(page)).lectures.find((l) => l.id === 'resp1').course).toBe('BIO 102');
  // A course that was picked, and not just passed, stays
  await picker.click();
  await page.keyboard.press('Escape');
  await picker.selectOption('ART 9');
  await picker.dispatchEvent('pointerdown'); // opens the list again
  await picker.selectOption({ label: 'New course…' });
  await page.keyboard.press('Escape');
  await expect(picker).toHaveValue('ART 9');
  await expect.poll(async () => (await stored(page)).lectures.find((l) => l.id === 'resp1').course).toBe('ART 9');
});

test('study notes in an unusual form are still sorted, and long links stay inside the panel', async ({ page }) => {
  const link = `https://example.edu/${'assignment-'.repeat(14)}`;
  const notes = `Here you go:\n\`\`\`markdown\n## Summary\nCells make **ATP**.\n\n## Key terms\n- **ATP**: energy, see ${link}\n\n## To do\n- Read ${link}\n\`\`\``;
  await seed(page,
    { ...RESPIRATION, studyNotes: notes },
    { ...RESPIRATION, id: 'todo', title: 'Only tasks', updatedAt: 2, studyNotes: '## Key terms\nNone.\n\n## To do\n- Read' },
    { ...RESPIRATION, id: 'none', title: 'No tasks', updatedAt: 1, studyNotes: '## Summary\nShort.\n\n## To do\n- Nothing mentioned in this lecture.' });
  await page.goto(NEW);
  await expect(panel(page).locator('pre')).toHaveCount(0);
  await expect(panel(page).locator('strong', { hasText: 'ATP' })).toBeVisible();
  const content = page.locator('#study-content');
  for (const name of ['Key Definitions', 'Tasks & Exam']) {
    await page.getByRole('tab', { name }).click();
    await expect(content).toContainText('example.edu');
    await expect(content).not.toContainText('```');
    expect(await content.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  }
  await lecture(page, /^No tasks/).click();
  await expect(content.getByRole('checkbox')).toHaveCount(0);
  await lecture(page, /^Only tasks/).click();
  await page.getByRole('tab', { name: 'AI Summary' }).click();
  await expect(content).toContainText('These study notes have no summary');
  await expect(content).toContainText('Change these notes in the full app');
});

test('searching works for one Chinese character, and on a narrow phone', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await seed(page, { ...RESPIRATION, segments: [{ t: 0, text: '今天我们讲水的性质。水很重要。' }, { t: 5000, text: 'The mitochondria.' }] });
  await page.goto(NEW);
  const search = page.getByRole('textbox', { name: 'Search this transcript' });
  await search.fill('水');
  await expect(page.locator('[data-match]')).toHaveCount(2);
  await search.fill('m');
  await expect(page.getByText('Keep typing')).toBeVisible();
  await search.fill('mitochondria');
  await expect(page.locator('[data-match]')).toHaveCount(1);
  expect(await search.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
});

test('the full app stops after a very short last piece instead of starting over', async ({ page }) => {
  await recordFor(page, 2500);
  await page.goto(`${APP}/theme.js`);
  const { lectures: [l] } = await stored(page);
  const [a] = l.audio;
  await seed(page, { ...l, durationMs: a.dur + 300, audio: [{ ...a, t: 0 }, { ...a, t: a.dur, dur: 300 }] });
  await page.goto(`${APP}/`);
  await page.waitForFunction(() => current()?.audio.length === 2);
  await page.evaluate(() => { window.pieces = []; player.el.addEventListener('play', () => window.pieces.push(player.idx)); return playAt(current(), 500); });
  await page.waitForTimeout(6500);
  expect(await page.evaluate(() => [window.pieces, player.el.paused])).toEqual([[0, 1], true]);
});

test('only a block around the whole of the study notes is removed', () => {
  const read = (...lines) => readStudyNotes(lines.join('\n'));
  // An example of Markdown inside the notes stays an example
  expect(read('## Summary', 'READMEs:', '```markdown', '# My project', '## Summary', '```', 'Then push.').summaryText).toContain('```markdown\n# My project');
  // One-line blocks don't upset the pairs
  const inline = read('## Summary', '```E = mc^2```', 'Then:', '```', 'line1', '```', 'After.', '', '## Key terms', '- **a**: b');
  expect(inline.summaryText).toBe('```E = mc^2```\nThen:\n```\nline1\n```\nAfter.');
  for (const mark of ['```', '````', '~~~']) {
    for (const label of ['markdown', 'md', '']) {
      const wrapped = read('Here they are:', mark + label, '## Summary', 'Loop:', '```', 'for x', '```', '```E = mc^2```', 'After.', '', '## To do', '- Read ch 3', mark, 'Good luck!');
      expect(wrapped.summaryText).toContain('Loop:\n```\nfor x\n```\n```E = mc^2```\nAfter.');
      expect(wrapped.actions.map((x) => x.text).join()).not.toContain(mark);
    }
  }
  // The end was cut off
  expect(read('```markdown', '## Summary', 'Loop:', '```js', 'x', '```', 'After.').summaryText).toBe('Loop:\n```js\nx\n```\nAfter.');
  // A block of code before the sections isn't a wrapper
  expect(read('```', 'x', '```', '## Summary', 'Hi.').summaryText).toContain('```\nx\n```');
});

test('dragging the timeline to the end and back keeps playing', async ({ page }) => {
  await recordFor(page, 7000);
  await button(page, 'Play').click();
  const box = await page.getByRole('slider', { name: 'Position in the lecture' }).boundingBox();
  const y = box.y + box.height / 2;
  await page.mouse.move(box.x + box.width * 0.3, y);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width + 30, y, { steps: 5 });
  await expect(button(page, 'Play')).toBeVisible();
  await page.mouse.move(box.x + box.width * 0.3, y, { steps: 5 });
  await page.mouse.up();
  await expect(button(page, 'Pause playback')).toBeVisible();
  await expect.poll(() => timer(page)).toBeGreaterThanOrEqual(3);
  await expect.poll(() => timer(page)).toBeLessThan(7);
});

test('a line after the end of the saved sound says so, and doesn’t start the lecture over', async ({ page }) => {
  await recordFor(page, 3000);
  await page.goto(`${APP}/theme.js`);
  const { lectures: [l] } = await stored(page);
  const end = l.audio[0].t + l.audio[0].dur;
  await seed(page, { ...l, durationMs: end + 2000, segments: [{ t: 0, text: 'First.' }, { t: end + 2000, text: 'Last.' }] });
  await page.goto(NEW);
  await jump(page, 1);
  await button(page, 'Play').click();
  await expect(page.getByText('No audio was saved for this part of the lecture.')).toBeVisible();
  await expect(button(page, 'Play')).toBeVisible();
});

test('the full app starts a new piece of sound after the computer slept', async ({ page }) => {
  await page.addInitScript(() => { const real = Date.now; window.skew = 0; Date.now = () => real() + window.skew; });
  await seed(page, { ...RESPIRATION, segments: [], durationMs: 0 });
  await page.goto(`${APP}/`);
  await page.waitForFunction(() => current()?.id === 'resp1');
  await page.evaluate(() => startRecording());
  await page.waitForTimeout(2000);
  await page.evaluate(() => { window.skew = 120_000; });
  await page.waitForTimeout(3000);
  await page.evaluate(() => stopRecording());
  await page.waitForTimeout(800);
  expect(await page.evaluate(() => current().audio.length)).toBe(2);
  await page.evaluate(() => playAt(current(), current().audio[1].t + 500));
  await expect.poll(() => page.evaluate(() => [player.idx, !player.el.paused, player.el.currentTime > 0.6])).toEqual([1, true, true]);
});
