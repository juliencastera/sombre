import type { Frame, Page } from '@playwright/test';
import { rgbToOklch } from '../../src/shared/color/oklab.ts';
import { parseColor } from '../../src/shared/color/parse.ts';
import { expect, fixture, sombreState, test } from './fixtures.ts';

/** Embedded documents follow the page: turned off on a site, Sombre is off in everything the site embeds. */

const FRAMES = 13;

interface Embedded {
  name: string;
  state: string | null;
  /** OKLab lightness of the document's background, or null when it paints none. */
  background: number | null;
}

async function describeFrame(frame: Frame): Promise<Embedded> {
  const { state, color } = await frame.evaluate(() => ({
    state: document.documentElement.getAttribute('data-sombre'),
    color: getComputedStyle(document.body).backgroundColor,
  }));
  const parsed = parseColor(color)!;
  return { name: frame.name() || frame.url(), state, background: parsed.a === 0 ? null : rgbToOklch(parsed).l };
}

const embedded = (page: Page) =>
  Promise.all(
    page
      .frames()
      .filter((frame) => frame !== page.mainFrame())
      .map(describeFrame),
  );

/** Names of the frames that are not in the wanted state; every frame must be there. */
async function wrong(page: Page, state: 'on' | 'off'): Promise<string[]> {
  const frames = await embedded(page);
  if (frames.length < FRAMES) return [`${frames.length} frames only`];
  return frames
    .filter((f) => f.state !== state || (f.background !== null && f.background < 0.4 !== (state === 'on')))
    .map((f) => f.name);
}

test('turning the site off turns every embedded document off, then back on', async ({ context, pressShortcut }) => {
  const page = await context.newPage();
  await page.goto(fixture('embeds'));
  await expect.poll(() => wrong(page, 'on')).toEqual([]);

  await pressShortcut();
  await expect.poll(() => sombreState(page)).toBe('off');
  await expect.poll(() => wrong(page, 'off')).toEqual([]);

  // Still off after a reload, and in a frame the page adds later.
  await page.reload();
  await expect.poll(() => wrong(page, 'off')).toEqual([]);
  await page.evaluate(() => {
    const late = document.createElement('iframe');
    late.name = 'late';
    late.src = 'https://cdn.sombre-assets.dev/frame-content.html';
    document.querySelector('main')!.append(late);
  });
  await expect.poll(async () => (await embedded(page)).find(({ name }) => name === 'late')?.state).toBe('off');
  await expect.poll(() => wrong(page, 'off')).toEqual([]);

  await pressShortcut();
  await expect.poll(() => sombreState(page)).toBe('on');
  await expect.poll(() => wrong(page, 'on')).toEqual([]);
});

test('a page forced dark darkens what it embeds; the embedded site alone stays light', async ({ context, openPopup }) => {
  const page = await context.newPage();
  await page.goto(fixture('embeds'));
  const popup = await openPopup(page);
  await popup.getByRole('combobox').selectOption('light');
  await expect.poll(() => wrong(page, 'off')).toEqual([]);

  await popup.getByRole('radio', { name: 'Dark' }).click();
  await expect.poll(() => wrong(page, 'on')).toEqual([]);

  const alone = await context.newPage();
  await alone.goto('https://cdn.sombre-assets.dev/frame-content.html');
  await expect.poll(() => sombreState(alone)).toBe('off');
});

test('turning a site off leaves it dark where a dark page embeds another site', async ({ context, pressShortcut }) => {
  // The exception is for sombre-bench.dev only: the CDN's own pages keep the default.
  const page = await context.newPage();
  await page.goto(fixture('embeds'));
  await pressShortcut();
  await expect.poll(() => sombreState(page)).toBe('off');
  const other = await context.newPage();
  await other.goto('https://cdn.sombre-assets.dev/iframe.html');
  await expect.poll(() => sombreState(other)).toBe('on');
  await expect.poll(async () => (await embedded(other)).every(({ state }) => state === 'on')).toBe(true);
});

test('a frame rewritten with document.open() follows the page too', async ({ context, pressShortcut }) => {
  const page = await context.newPage();
  await page.goto(fixture('embeds'));
  await expect.poll(() => wrong(page, 'on')).toEqual([]);
  const rewrite = () =>
    page.evaluate(() => {
      // As rich text editors and ad scripts do, long after the frame was themed.
      const doc = document.querySelector<HTMLIFrameElement>('[name=written]')!.contentDocument!;
      doc.open();
      doc.write('<style>p{background:#ffffff}</style><body style="background:#fff;color:#222"><p>Rewritten</p></body>');
      doc.close();
    });
  const paragraph = () =>
    page
      .frame({ name: 'written' })!
      .evaluate(() => getComputedStyle(document.querySelector('p')!).backgroundColor)
      .then((color) => rgbToOklch(parseColor(color)!).l);

  await rewrite();
  await expect.poll(() => wrong(page, 'on')).toEqual([]);
  await expect.poll(paragraph).toBeLessThan(0.4);

  await pressShortcut();
  await expect.poll(() => wrong(page, 'off')).toEqual([]);
  await rewrite();
  await expect.poll(() => wrong(page, 'off')).toEqual([]);
  expect(await paragraph()).toBeGreaterThan(0.9);
});
