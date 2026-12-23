import type { Page } from '@playwright/test';
import { rgbToOklch } from '../../src/shared/color/oklab.ts';
import { parseColor } from '../../src/shared/color/parse.ts';
import { expect, fixture, sombreState, test } from './fixtures.ts';

/**
 * Pages animated from script. Every rule Sombre adds slows each later style
 * recalculation, so the number of rules must not follow the number of frames;
 * a timing would depend on the machine.
 */

const open = async (page: Page, name: string) => {
  await page.goto(`${fixture('animated')}?case=${name}`);
  await expect.poll(() => sombreState(page)).toBe('on');
  await expect.poll(() => page.evaluate(() => document.documentElement.hasAttribute('data-sombre-ready'))).toBe(true);
};

/** Wait until the page has drawn `count` more frames. */
const frames = (page: Page, count: number) =>
  page.evaluate(
    (n) =>
      new Promise<void>((resolve) => {
        const next = () => (n-- > 0 ? requestAnimationFrame(next) : resolve());
        next();
      }),
    count,
  );

const ruleCount = (page: Page) =>
  page.evaluate(() => {
    const count = (rules: CSSRuleList): number =>
      [...rules].reduce((n, rule) => n + 1 + ('cssRules' in rule ? count((rule as CSSGroupingRule).cssRules) : 0), 0);
    return document.adoptedStyleSheets.reduce((n, sheet) => n + count(sheet.cssRules), 0);
  });

const lightness = (color: string) => rgbToOklch(parseColor(color)!).l;

test('a canvas is ignored: no rule, no attribute, its own colors', async ({ context }) => {
  const page = await context.newPage();
  await open(page, 'canvas-style');
  const before = await ruleCount(page);
  await frames(page, 90);
  expect(await ruleCount(page)).toBe(before);

  const canvas = await page.evaluate(() => {
    const el = document.querySelector('canvas')!;
    const style = document.createElement('style');
    style.textContent = '.stage canvas { background-color: #ffffff; }';
    document.head.append(style);
    const { backgroundColor, filter } = getComputedStyle(el);
    return {
      sombre: el.getAttributeNames().filter((name) => name.startsWith('data-sombre')),
      // The inline style and what is computed agree: nothing overrides it.
      own: backgroundColor === el.style.backgroundColor && filter === getComputedStyle(el).filter,
    };
  });
  expect(canvas).toEqual({ sombre: [], own: true });
});

test('a white canvas on a dark page stays white, from a stylesheet or a shared inline style', async ({ context }) => {
  const page = await context.newPage();
  await open(page, 'webgl');
  const colors = await page.evaluate(async () => {
    const style = document.createElement('style');
    style.textContent = '.stage canvas.sheet { background-color: #ffffff; }';
    document.head.append(style);
    document
      .querySelector('.stage')!
      .insertAdjacentHTML(
        'beforeend',
        '<canvas class="sheet"></canvas><canvas class="inline" style="background-color: #ffffff"></canvas>' +
          '<p class="text" style="background-color: #ffffff">Text</p>',
      );
    await new Promise((resolve) => setTimeout(resolve, 100));
    return ['.sheet', '.inline', '.text'].map((s) => getComputedStyle(document.querySelector(s)!).backgroundColor);
  });
  expect(colors.slice(0, 2)).toEqual(['rgb(255, 255, 255)', 'rgb(255, 255, 255)']);
  expect(lightness(colors[2]!)).toBeLessThan(0.4);
});

for (const [name, limit] of [
  ['canvas-replace', 5],
  ['css-variable', 10],
  // 20 and 40 animated elements: their few first values, then one group of rules each.
  ['inline-color', 20 * 11],
  ['svg-paint', 40 * 7],
] as const) {
  test(`rules do not pile up: ${name}`, async ({ context }) => {
    const page = await context.newPage();
    await open(page, name);
    await frames(page, 30);
    const before = await ruleCount(page);
    await frames(page, 90);
    const after = await ruleCount(page);
    expect(after - before).toBeLessThanOrEqual(5);
    expect(after).toBeLessThan(limit + 60);
  });
}

test('animated colors are dark on every frame', async ({ context }) => {
  const page = await context.newPage();
  await open(page, 'webgl');
  // White to pale tints: any of them left untouched would be light.
  const seen = await page.evaluate(async () => {
    const stage = document.querySelector('.stage')!;
    stage.insertAdjacentHTML('beforeend', '<p>Text</p><svg><rect width="9" height="9"/></svg>');
    const p = stage.querySelector('p')!;
    const rect = stage.querySelector('rect')!;
    const out: string[] = [];
    for (let i = 0; i < 40; i++) {
      p.style.backgroundColor = `rgb(${255 - i}, 255, 255)`;
      rect.setAttribute('fill', `rgb(255, ${255 - i}, 255)`);
      // After the engine's observer, before the paint.
      await new Promise((resolve) => requestAnimationFrame(resolve));
      out.push(getComputedStyle(p).backgroundColor, getComputedStyle(rect).fill);
    }
    // A copy keeps its own colors, not the original's.
    const copy = p.cloneNode(true) as HTMLElement;
    copy.style.backgroundColor = 'rgb(0, 90, 0)';
    stage.append(copy);
    p.style.backgroundColor = 'rgb(90, 0, 0)';
    await new Promise((resolve) => setTimeout(resolve, 50));
    const [r, g] = getComputedStyle(copy).backgroundColor.match(/\d+/g)!.map(Number);
    return { out, copyIsGreen: g! > r! };
  });
  expect(Math.max(...seen.out.map(lightness))).toBeLessThan(0.6);
  expect(seen.copyIsGreen).toBe(true);
});

test('values that left the page are dropped, those on it stay dark', async ({ context }) => {
  const page = await context.newPage();
  await open(page, 'webgl');
  await page.evaluate(async () => {
    const stage = document.querySelector('.stage')!;
    stage.insertAdjacentHTML('beforeend', '<p id="kept" style="background-color: #fffffe">Kept</p>');
    // New elements with new values, as a virtual list or a chart renders them.
    for (let i = 0; i < 1500; i++) {
      const el = document.createElement('i');
      el.style.color = `rgb(${i % 256}, ${i >> 8}, 7)`;
      stage.append(el);
      if (i % 50 === 0) await new Promise((resolve) => requestAnimationFrame(resolve));
      el.remove();
    }
  });
  await expect.poll(() => ruleCount(page)).toBeLessThan(600);
  const kept = await page.evaluate(() => getComputedStyle(document.querySelector('#kept')!).backgroundColor);
  expect(lightness(kept)).toBeLessThan(0.4);
});

test('a rule added to a large sheet is mirrored before the next paint, wherever it goes', async ({ context }) => {
  const page = await context.newPage();
  await open(page, 'insert-rule');
  const colors = await page.evaluate(async () => {
    const { sheet } = document.head.querySelector('style:last-of-type') as HTMLStyleElement;
    const stage = document.querySelector('.stage')!;
    const out: string[] = [];
    for (const [i, at] of [0, 0, sheet!.cssRules.length, 3, 0].entries()) {
      const el = document.createElement('p');
      el.className = `new${i}`;
      stage.append(el);
      sheet!.insertRule(`.new${i}{background-color:#fff}`, Math.min(at, sheet!.cssRules.length));
      await new Promise((resolve) => requestAnimationFrame(resolve));
      out.push(getComputedStyle(el).backgroundColor);
    }
    return out;
  });
  expect(Math.max(...colors.map(lightness))).toBeLessThan(0.4);
});

test('a constructed sheet replaced on every frame stays mirrored', async ({ context }) => {
  const page = await context.newPage();
  await open(page, 'replace-next-to-large');
  const colors = await page.evaluate(async () => {
    const out: string[] = [];
    for (let i = 0; i < 30; i++) {
      await new Promise((resolve) => requestAnimationFrame(resolve));
      out.push(getComputedStyle(document.querySelector('.stage')!).backgroundColor);
    }
    return out;
  });
  expect(Math.max(...colors.map(lightness))).toBeLessThan(0.6);
});

test('a page that strips the attributes of <html> does not bring the base layer back', async ({ context }) => {
  const page = await context.newPage();
  await open(page, 'webgl');
  await page.evaluate(() => {
    for (const name of document.documentElement.getAttributeNames()) document.documentElement.removeAttribute(name);
  });
  const attributes = () => page.evaluate(() => document.documentElement.getAttributeNames().sort());
  await expect.poll(attributes).toEqual(['data-sombre', 'data-sombre-ready']);
});
