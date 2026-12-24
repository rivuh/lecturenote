import { test as base, expect } from '@playwright/test';

// Every test fails on a page error, a console error or a blocked resource.
// Time is faked, so a minute of lecture takes a moment: tick(page, seconds).
const test = base.extend({
  page: async ({ page }, use) => {
    const problems = [];
    page.on('pageerror', (e) => problems.push(String(e)));
    page.on('console', (m) => { if (m.type() === 'error') problems.push(m.text()); });
    await page.clock.install({ time: new Date('2026-12-24T10:00:00') });
    await page.goto('/?demo');
    await expect(page.getByRole('textbox', { name: 'Lecture title' })).toHaveValue(/Dijkstra/);
    await use(page);
    expect(problems).toEqual([]);
  },
});

const tick = (page, seconds) => page.clock.runFor(seconds * 1000);
const timer = (page) => page.locator('[data-timer]');
const seconds = async (page) => (await timer(page).innerText()).trim().split(':').reduce((sum, n) => sum * 60 + Number(n), 0);
const blocks = (page) => page.locator('[data-segment]');
const active = (page) => page.locator('[data-segment][aria-current=true]');
const panel = (page) => page.getByRole('complementary', { name: 'Study panel' });
const button = (page, name) => page.getByRole('button', { name, exact: true });
const slider = (page) => page.getByRole('slider', { name: 'Position in the lecture' });

test('recording streams lines, runs the timer and fills the study panel', async ({ page }) => {
  await button(page, 'New Recording').click();
  await expect(page.getByText('Listening. The first words')).toBeVisible();
  await tick(page, 3);
  await expect(page.getByText('Alright, we’re recording', { exact: false })).toBeVisible();
  const before = await page.locator('[data-live-waveform] path').first().getAttribute('d');
  await tick(page, 40);
  expect(await page.locator('[data-live-waveform] path').first().getAttribute('d')).not.toBe(before);
  expect(await blocks(page).count()).toBeGreaterThan(5);
  expect(await seconds(page)).toBeGreaterThanOrEqual(42);
  await expect(panel(page).getByText('Dijkstra can fail with a single negative edge')).toBeVisible();
  await page.getByRole('tab', { name: 'Key Definitions' }).click();
  await expect(panel(page).getByText('Bellman–Ford', { exact: true })).toBeVisible();
});

test('pausing stops the clock, and finishing keeps what was said', async ({ page }) => {
  await button(page, 'New Recording').click();
  await tick(page, 9);
  await button(page, 'Pause').click();
  const paused = await seconds(page);
  await tick(page, 20);
  expect(await seconds(page)).toBe(paused);
  await button(page, 'Resume').click();
  await tick(page, 6);
  await button(page, 'Finish').click();
  await expect(button(page, 'New Recording')).toBeVisible();
  const text = await blocks(page).allInnerTexts();
  expect(text.length).toBeGreaterThanOrEqual(3);
  expect(text.at(-1)).toContain('…');

  // Recording more carries on from the end, without repeating a line
  await button(page, 'Record').click();
  await tick(page, 30);
  const all = (await blocks(page).locator('[data-text]').allInnerTexts());
  expect(new Set(all).size).toBe(all.length);
  expect(await seconds(page)).toBeGreaterThan(paused + 30);
});

test('a recording carries on while you read another lecture', async ({ page }) => {
  await button(page, 'New Recording').click();
  await tick(page, 8);
  await page.getByRole('button', { name: /Shortest Paths/ }).first().click();
  const count = await blocks(page).count();
  await tick(page, 20);
  expect(await blocks(page).count()).toBe(count);
  await button(page, 'Go to recording').click();
  expect(await seconds(page)).toBeGreaterThanOrEqual(27);
  expect(await blocks(page).count()).toBeGreaterThan(3);
});

test('clicking a timestamp moves the scrubber there and highlights the paragraph', async ({ page }) => {
  const stamp = blocks(page).nth(10).getByRole('button', { name: /^Jump to/ });
  const time = await stamp.innerText();
  await stamp.click();
  await expect(timer(page)).toHaveText(time);
  await expect(active(page)).toHaveCount(1);
  await expect(active(page)).toContainText(time);
  expect(Math.floor(Number(await slider(page).inputValue()))).toBe(await seconds(page));

  // The same from the study panel, for a paragraph that's off screen
  await panel(page).getByRole('button', { name: /^Jump to/ }).nth(4).click();
  await expect(active(page)).toContainText('binary heap');
  await expect(active(page)).toBeInViewport();
});

test('playback moves at the chosen speed and follows the paragraph', async ({ page }) => {
  await page.keyboard.press('Space');
  await tick(page, 10);
  const normal = await seconds(page);
  expect(normal).toBeGreaterThanOrEqual(9);
  expect(normal).toBeLessThanOrEqual(11);
  await button(page, '2x').click();
  await tick(page, 100);
  const fast = await seconds(page);
  expect(fast - normal).toBeGreaterThanOrEqual(195);
  expect(fast - normal).toBeLessThanOrEqual(205);
  await expect(active(page)).toBeInViewport();
  await button(page, 'Pause playback').click();
  await expect(button(page, 'Play')).toBeVisible();
  const paused = await seconds(page);
  await tick(page, 5);
  expect(await seconds(page)).toBe(paused);
});

test('playback stops at the end and starts again from the beginning', async ({ page }) => {
  await slider(page).focus();
  await page.keyboard.press('End');
  await page.keyboard.press('ArrowLeft');
  await button(page, 'Play').click();
  await tick(page, 8);
  await expect(button(page, 'Play')).toBeVisible();
  await button(page, 'Play').click();
  await tick(page, 2);
  expect(await seconds(page)).toBeLessThanOrEqual(3);
});

test('bookmarks appear on the timeline and in the study panel', async ({ page }) => {
  const flags = page.locator('[data-flag]');
  await expect(flags).toHaveCount(1);
  await blocks(page).nth(4).getByRole('button', { name: /^Jump to/ }).click();
  const time = await timer(page).innerText();
  await button(page, 'Bookmark Moment').click();
  await expect(flags).toHaveCount(2);
  await expect(panel(page).getByRole('textbox', { name: 'Bookmark note' }).first()).toBeFocused();
  await page.keyboard.type('Ask about bb trees');
  await expect(flags).toHaveCount(2); // typing "b" in the note doesn't add bookmarks
  await expect(page.getByRole('button', { name: /^Bookmark at .*Ask about bb trees/ })).toBeVisible();

  await slider(page).focus();
  await page.keyboard.press('Home');
  await page.getByRole('button', { name: /^Bookmark at .*Ask about bb trees/ }).click();
  await expect(timer(page)).toHaveText(time);
  await panel(page).getByRole('button', { name: 'Remove bookmark' }).first().click();
  await expect(flags).toHaveCount(1);
});

test('a bookmark made while recording lands at the live time', async ({ page }) => {
  await button(page, 'New Recording').click();
  await tick(page, 12);
  await page.keyboard.press('b');
  const now = await seconds(page);
  await expect(page.locator('[data-live-waveform] [data-flag]')).toHaveCount(1);
  const stamp = await panel(page).getByRole('region', { name: 'Saved moments' }).getByRole('button', { name: /^Jump to/ }).innerText();
  expect(Math.abs(Number(stamp.split(':')[2]) - now)).toBeLessThanOrEqual(1);
});

test('search highlights every match and steps through them', async ({ page }) => {
  await page.keyboard.press('/');
  await page.keyboard.type('NEGATIVE');
  const matches = page.locator('[data-match]');
  await expect(matches.first()).toHaveText(/^negative$/i); // matches follow the typing a moment later
  const total = await matches.count();
  expect(total).toBeGreaterThan(5);
  await expect(page.getByText(`1 of ${total}`)).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(page.getByText(`2 of ${total}`)).toBeVisible();
  await page.keyboard.press('Shift+Enter');
  await page.keyboard.press('Shift+Enter');
  await expect(page.getByText(`${total} of ${total}`)).toBeVisible();
  await expect(matches.last()).toBeInViewport();
  await page.keyboard.press('Control+A');
  await page.keyboard.type("dijkstra's (");
  await expect(page.getByText('No matches')).toBeVisible();
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Backspace');
  await expect(matches.first()).toHaveText('Dijkstra’s'); // straight apostrophe finds the curly one
  await page.keyboard.press('Escape');
  await expect(matches).toHaveCount(0);
});

test('clicking a sentence highlights it, and clicking again clears it', async ({ page }) => {
  const sentence = blocks(page).nth(1).locator('[data-sentence]').nth(1);
  const bands = page.locator('[data-band]');
  const before = await bands.count();
  await sentence.click();
  await tick(page, 0.3); // a click waits a moment in case it's a double-click
  await expect(sentence.locator('mark')).toHaveText(await sentence.innerText());
  await expect(bands).toHaveCount(before + 1);
  await expect(panel(page).getByText('We have a directed graph G')).toBeVisible();
  await sentence.click();
  await tick(page, 0.3);
  await expect(sentence.locator('mark')).toHaveCount(0);
  await expect(bands).toHaveCount(before);
});

test('double-clicking selects a word and leaves highlights alone', async ({ page }) => {
  await page.getByRole('button', { name: /Electron Transport/ }).first().click();
  const marks = page.locator('[data-text] mark');
  const before = await marks.allInnerTexts();
  expect(before).toContain('complex one pumps protons and complex two does not');
  // The word "difference", in the same sentence as that highlight
  const word = await page.evaluate(() => {
    const el = [...document.querySelectorAll('[data-sentence]')].find((s) => s.textContent.startsWith('That difference matters'));
    el.scrollIntoView({ block: 'center' });
    const range = document.createRange();
    range.setStart(el.firstChild, 5);
    range.setEnd(el.firstChild, 15);
    const { x, y, width, height } = range.getBoundingClientRect();
    return { x: x + width / 2, y: y + height / 2 };
  });
  await page.mouse.dblclick(word.x, word.y);
  await tick(page, 1);
  expect(await page.evaluate(() => getSelection().toString().trim())).toBe('difference');
  expect(await marks.allInnerTexts()).toEqual(before);
  await expect(button(page, 'Highlight')).toBeVisible();
});

test('a selection that ends outside the transcript or has a trailing space can be highlighted and cleared', async ({ page }) => {
  const select = (outside) => page.evaluate((out) => {
    const words = document.createTreeWalker(document.querySelectorAll('[data-text]')[1], NodeFilter.SHOW_TEXT);
    const first = words.nextNode();
    const range = document.createRange();
    range.setStart(first, 0);
    // "Quick " with its trailing space: once "Quick" is highlighted, the space is in the next piece of text
    if (out) range.setEnd(document.querySelector('aside h2').firstChild, 3);
    else if (first.length > 5) range.setEnd(first, 6);
    else range.setEnd(words.nextNode(), 1);
    getSelection().removeAllRanges();
    getSelection().addRange(range);
  }, outside);
  await select(false);
  await tick(page, 1);
  await button(page, 'Highlight').click();
  await expect(blocks(page).nth(1).locator('mark')).toHaveText('Quick');
  await select(false);
  await tick(page, 1);
  await button(page, 'Highlight').click();
  await expect(blocks(page).nth(1).locator('mark')).toHaveCount(0);
  await select(true);
  await tick(page, 1);
  await expect(button(page, 'Highlight')).toBeVisible();
});

test('selecting text highlights exactly that text, across paragraphs', async ({ page }) => {
  await page.evaluate(() => {
    const [a, b] = document.querySelectorAll('[data-text]');
    const range = document.createRange();
    range.setStart(a.querySelector('[data-sentence]').firstChild, 6);
    range.setEnd(b.querySelector('[data-sentence]').firstChild, 11);
    getSelection().removeAllRanges();
    getSelection().addRange(range);
  });
  await tick(page, 1);
  await button(page, 'Highlight').click();
  expect((await blocks(page).nth(0).locator('mark').allInnerTexts()).join('')).toMatch(/^let’s get started\..*all equal\.$/s);
  expect(await blocks(page).nth(1).locator('mark').allInnerTexts()).toEqual(['Quick setup']);
});

test('auto-scroll follows the recording until you scroll away', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 560 });
  await button(page, 'New Recording').click();
  await tick(page, 60);
  const region = page.getByRole('region', { name: 'Transcript' });
  const fromEnd = () => region.evaluate((el) => el.scrollHeight - el.clientHeight - el.scrollTop);
  await expect.poll(async () => { await tick(page, 0.2); return fromEnd(); }).toBeLessThan(60);
  await region.hover();
  await page.mouse.wheel(0, -300);
  await expect(page.getByRole('switch', { name: 'Auto-scroll' })).toHaveAttribute('aria-checked', 'false');
  await tick(page, 10);
  expect(await fromEnd()).toBeGreaterThan(100);
  await button(page, 'Back to live').click();
  await expect(page.getByRole('switch', { name: 'Auto-scroll' })).toHaveAttribute('aria-checked', 'true');
  await expect.poll(async () => { await tick(page, 0.2); return fromEnd(); }).toBeLessThan(60);
});

test('title, tabs, checklist and side panels work', async ({ page }) => {
  const title = page.getByRole('textbox', { name: 'Lecture title' });
  await title.fill('Dijkstra, take two');
  await expect(page.getByRole('navigation').getByText('Dijkstra, take two').first()).toBeVisible();
  await page.getByRole('tab', { name: 'AI Summary' }).focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('tab', { name: 'Tasks & Exam' })).toHaveAttribute('aria-selected', 'true');
  const task = page.getByRole('checkbox', { name: /problem set 6/ });
  await task.check();
  await expect(task).toBeChecked();

  const main = page.getByRole('main');
  const narrow = (await main.boundingBox()).width;
  await button(page, 'Hide sidebar').click();
  await button(page, 'Hide study panel').click();
  await expect.poll(async () => { await tick(page, 0.3); return (await main.boundingBox()).width; }).toBe(1440);
  await button(page, 'Show sidebar').click();
  await button(page, 'Show study panel').click();
  await expect.poll(async () => { await tick(page, 0.3); return (await main.boundingBox()).width; }).toBe(narrow);
});

for (const [width, height] of [[375, 740], [820, 1100], [1100, 760]]) {
  test(`fits a ${width}px window`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await tick(page, 1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await button(page, 'Show study panel').click();
    await tick(page, 1);
    await expect(panel(page)).toBeInViewport();
    await panel(page).getByRole('button', { name: /^Jump to/ }).first().click();
    await tick(page, 1);
    await expect(panel(page)).not.toBeInViewport(); // jumping closes it, so you can see where you landed
    await expect(active(page)).toBeInViewport();
    if (width < 768) {
      await button(page, 'Show sidebar').click();
      await tick(page, 1);
      await page.keyboard.press('Escape');
      await tick(page, 1);
      await expect(page.getByRole('navigation')).not.toBeInViewport();
    }
    for (const name of ['Record', 'Play', 'Bookmark Moment']) await expect(button(page, name)).toBeInViewport();
  });
}

test('a bookmark made while reading another lecture goes to the recording', async ({ page }) => {
  await button(page, 'New Recording').click();
  await tick(page, 15);
  await page.getByRole('button', { name: /Electron Transport/ }).first().click();
  const wave = page.locator('[data-live-waveform] path').first();
  const tallest = async () => Math.max(...[...(await wave.getAttribute('d')).matchAll(/v([\d.]+)/g)].map((m) => Number(m[1])));
  expect(await tallest()).toBeGreaterThan(10); // the waveform keeps showing the recording's sound
  await page.keyboard.press('b');
  await expect(page.getByText(/^Bookmarked 00:00:1\d in the recording$/)).toBeVisible();
  await expect(panel(page).getByRole('button', { name: 'Remove bookmark' })).toHaveCount(0);
  await button(page, 'Go to recording').click();
  await expect(panel(page).getByRole('button', { name: 'Remove bookmark' })).toHaveCount(1);
});

test('opening another lecture starts it at the top', async ({ page }) => {
  await blocks(page).nth(20).getByRole('button', { name: /^Jump to/ }).click();
  await page.getByRole('button', { name: /Electron Transport/ }).first().click();
  await tick(page, 1);
  expect(await page.getByRole('region', { name: 'Transcript' }).evaluate((el) => el.scrollTop)).toBe(0);
  await expect(timer(page)).toHaveText('00:00:00');
});

test('choosing the lecture that is already open keeps playing', async ({ page }) => {
  await button(page, 'Play').click();
  await tick(page, 12);
  await page.getByRole('navigation').getByRole('button', { name: /Shortest Paths/ }).first().click();
  await expect(button(page, 'Pause playback')).toBeVisible();
  expect(await seconds(page)).toBeGreaterThan(9);
});

test('finishing a paused recording stops its playback', async ({ page }) => {
  await button(page, 'New Recording').click();
  await tick(page, 20);
  await button(page, 'Pause').click();
  await button(page, 'Play').click();
  await tick(page, 3);
  await button(page, 'Finish').click();
  await tick(page, 3);
  await expect(button(page, 'Play')).toBeVisible();
  await expect(timer(page)).toHaveText('00:00:00');
});

test('searching a finished lecture leaves auto-scroll on, and Space on the timeline plays', async ({ page }) => {
  await page.keyboard.press('/');
  await page.keyboard.type('heap');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('switch', { name: 'Auto-scroll' })).toHaveAttribute('aria-checked', 'true');
  await slider(page).focus();
  await page.keyboard.press('Space');
  await expect(button(page, 'Pause playback')).toBeVisible();
  await page.getByRole('region', { name: 'Transcript' }).focus();
  await page.keyboard.press('Space');
  await expect(button(page, 'Play')).toBeVisible();
  await expect(page.getByRole('switch', { name: 'Auto-scroll' })).toHaveAttribute('aria-checked', 'true');
});

test('scrolling down at the newest words keeps following', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 560 });
  await button(page, 'New Recording').click();
  await tick(page, 40);
  const region = page.getByRole('region', { name: 'Transcript' });
  await expect.poll(async () => { await tick(page, 0.2); return region.evaluate((el) => el.scrollHeight - el.clientHeight - el.scrollTop); }).toBeLessThan(60);
  await region.hover();
  await page.mouse.wheel(0, 200);
  await tick(page, 1);
  await expect(page.getByRole('switch', { name: 'Auto-scroll' })).toHaveAttribute('aria-checked', 'true');
});

test('the simulated lecture keeps talking, and a new course starts from its own first line', async ({ page }) => {
  await button(page, 'New Recording').click();
  await tick(page, 100);
  const count = await blocks(page).count();
  await tick(page, 60);
  expect(await blocks(page).count()).toBeGreaterThan(count + 5);
  await expect(panel(page).getByText('Running time is O(VE), slower than Dijkstra.')).toHaveCount(1);
  await button(page, 'Finish').click();
  await page.getByRole('combobox', { name: 'Course' }).selectOption('BIO 102 - Cell Biology');
  await button(page, 'Record').click();
  await tick(page, 10);
  await expect(page.getByText('Today is what cells do when the oxygen runs out.')).toBeVisible();
});

test('drawers take the keyboard focus and give it back', async ({ page }) => {
  await page.setViewportSize({ width: 820, height: 900 });
  await tick(page, 1);
  await button(page, 'Show study panel').focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog', { name: 'Study panel' })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'AI Summary' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(button(page, 'Show study panel')).toBeFocused();
});

for (const width of [320, 360, 375]) {
  test(`the audio bar fits a ${width}px phone while recording and paused`, async ({ page }) => {
    await page.setViewportSize({ width, height: 740 });
    await button(page, 'Record').click();
    const fits = async (names) => {
      const bar = await page.getByRole('region', { name: 'Audio' }).boundingBox();
      for (const name of names) {
        const box = await button(page, name).boundingBox();
        expect(box.x + box.width, name).toBeLessThanOrEqual(bar.x + bar.width - 8);
      }
    };
    await tick(page, 5);
    await fits(['Pause', 'Finish', 'Bookmark Moment']);
    await button(page, 'Pause').click();
    await fits(['Resume', 'Finish', 'Play', 'Bookmark Moment']);
  });
}

test('pressing B again while recording makes another bookmark', async ({ page }) => {
  await button(page, 'New Recording').click();
  await tick(page, 5);
  await page.keyboard.press('b');
  await tick(page, 5);
  await page.keyboard.press('b');
  await expect(panel(page).getByRole('textbox', { name: 'Bookmark note' })).toHaveCount(2);
});

test('moving along the timeline brings the transcript with it', async ({ page }) => {
  await slider(page).focus();
  await page.keyboard.press('End');
  await expect(active(page)).toBeInViewport();
});
