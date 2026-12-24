// Things that go wrong in real classrooms: crashes, lost Wi-Fi, impatient clicking, sleeping laptops, old or damaged data.
import { chromium } from '@playwright/test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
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
