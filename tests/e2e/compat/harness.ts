import { test as base, expect, type BrowserContext, type Page, type Worker } from '@playwright/test';
import { PNG } from 'pngjs';
import { launchContext } from '../../../bench/browser.ts';
import { PATHS } from '../../../bench/config.ts';
import { startFixtureServers } from '../../../bench/server.ts';
import { rgbToOklch } from '../../../src/shared/color/oklab.ts';

/**
 * Compatibility tests judge what is painted, not computed styles: each case is a small page served
 * on its own hostname (so its cache, verdicts and exceptions never leak into another case), opened
 * with Sombre and in a browser without any extension.
 */
export interface Site {
  /** Used in the hostname: letters, digits and dashes. */
  id: string;
  /** Body HTML. The element under test is `#t` unless the test says otherwise. */
  html: string;
  css?: string;
  /** Extra markup at the end of `<head>`. */
  head?: string;
  /** Attributes of the `<html>` and `<body>` tags. */
  htmlAttrs?: string;
  bodyAttrs?: string;
  /** Leave out the default white page stylesheet. */
  bare?: boolean;
  /** Other files of the site, by path (`/theme.css`). */
  files?: Record<string, string>;
  /** Page embedded from another site, served at `embedUrl(site)`. */
  embed?: string;
}

const PAGE_CSS = 'body{margin:20px;background:#fff;color:#222;font:16px/1.4 Arial,sans-serif}';

export const siteUrl = ({ id }: Pick<Site, 'id'>) => `https://${id}.sombre-bench.dev/`;
export const embedUrl = ({ id }: Pick<Site, 'id'>) => `https://${id}.sombre-assets.dev/`;

export function siteDocument(site: Site): string {
  return `<!doctype html><html lang="en" ${site.htmlAttrs ?? ''}><head><meta charset="utf-8"><title>${site.id}</title>${
    site.bare ? '' : `<style>${PAGE_CSS}</style>`
  }${site.css ? `<style>${site.css}</style>` : ''}${site.head ?? ''}</head><body ${site.bodyAttrs ?? ''}>${site.html}</body></html>`;
}

const TYPES: Record<string, string> = { css: 'text/css', js: 'text/javascript', svg: 'image/svg+xml', html: 'text/html' };

export async function serve(context: BrowserContext, site: Site): Promise<void> {
  await context.route(`${siteUrl(site)}**`, (route) => {
    const { pathname } = new URL(route.request().url());
    if (pathname === '/') return route.fulfill({ contentType: 'text/html; charset=utf-8', body: siteDocument(site) });
    const body = site.files?.[pathname];
    if (body === undefined) return route.fulfill({ status: 404, body: '' });
    return route.fulfill({ contentType: TYPES[pathname.split('.').pop()!] ?? 'text/plain', body });
  });
  if (site.embed !== undefined) {
    await context.route(`${embedUrl(site)}**`, (route) =>
      route.fulfill({ contentType: 'text/html; charset=utf-8', body: site.embed! }),
    );
  }
}

/** Resolves once Sombre's precise theme is in place and its contrast pass had time to run. */
export async function themed(page: Page): Promise<void> {
  await expect
    .poll(() => page.evaluate(() => document.documentElement.matches('[data-sombre="on"][data-sombre-ready]')))
    .toBe(true);
  await settle(page);
}

export const settle = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestIdleCallback(() => setTimeout(resolve, 60), { timeout: 350 })),
      ),
  );

export interface Look {
  /** OKLab lightness of the most common color: the surface. */
  surface: number;
  /** Largest lightness distance between the surface and any color covering a few pixels: the ink. */
  ink: number;
  /** Largest OKLCH chroma of a color covering a few pixels. */
  chroma: number;
  /** Share of pixels lighter than 0.8. */
  bright: number;
}

/**
 * Picture of an element, a little inside its box: neither its border nor the page around it
 * may pass for the text the test looks for.
 */
export async function shoot(page: Page, selector = '#t'): Promise<PNG> {
  const box = await page.locator(selector).first().boundingBox();
  if (!box) throw new Error(`${selector} is not rendered`);
  const inset = Math.min(4, Math.min(box.width, box.height) / 8);
  const x = Math.ceil(box.x + inset);
  const y = Math.ceil(box.y + inset);
  const clip = {
    x,
    y,
    width: Math.max(1, Math.floor(box.x + box.width - inset) - x),
    height: Math.max(1, Math.floor(box.y + box.height - inset) - y),
  };
  return PNG.sync.read(await page.screenshot({ clip }));
}

const MIN_PIXELS = 4;

export function look(png: PNG): Look {
  const counts = new Map<number, number>();
  for (let i = 0; i < png.data.length; i += 4) {
    const key = (png.data[i]! << 16) | (png.data[i + 1]! << 8) | png.data[i + 2]!;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const colors = [...counts].map(([key, count]) => ({
    count,
    ...rgbToOklch({ r: key >> 16, g: (key >> 8) & 255, b: key & 255 }),
  }));
  const surface = colors.reduce((a, b) => (b.count > a.count ? b : a));
  const visible = colors.filter(({ count }) => count >= MIN_PIXELS);
  const total = png.width * png.height;
  return {
    surface: surface.l,
    ink: Math.max(0, ...visible.map(({ l }) => Math.abs(l - surface.l))),
    chroma: Math.max(0, ...visible.map(({ c }) => c)),
    bright: colors.reduce((sum, { l, count }) => sum + (l > 0.8 ? count : 0), 0) / total,
  };
}

/** Share of pixels that differ visibly between two pictures of the same element. */
export function difference(a: PNG, b: PNG): number {
  if (a.width !== b.width || a.height !== b.height) return 1;
  let changed = 0;
  for (let i = 0; i < a.data.length; i += 4) {
    if ([0, 1, 2].some((channel) => Math.abs(a.data[i + channel]! - b.data[i + channel]!) > 12)) changed++;
  }
  return changed / (a.width * a.height);
}

/** Darkest surface lightness still accepted as dark, and least ink distance still readable. */
export const DARK = 0.45;
export const VISIBLE = 0.35;

const soon = { timeout: 3000 };

/** The element sits on a dark surface. */
export const expectDark = (page: Page, selector = '#t') =>
  expect
    .poll(async () => look(await shoot(page, selector)).surface, { ...soon, message: 'surface lightness' })
    .toBeLessThan(DARK);

/** Its text or drawing stands out from the surface. */
export const expectVisible = (page: Page, selector = '#t') =>
  expect.poll(async () => look(await shoot(page, selector)).ink, { ...soon, message: 'ink distance' }).toBeGreaterThan(VISIBLE);

/** Turn a site off (`never`) or force it on (`dark`), as the popup does. */
export const setSite = (worker: Worker, key: string, state: 'never' | 'dark') =>
  worker.evaluate(
    async ([site, value]) => {
      const settings = (await chrome.storage.local.get('sombre:settings'))['sombre:settings'] ?? {};
      await chrome.storage.local.set({ 'sombre:settings': { ...settings, sites: { ...settings.sites, [site!]: value } } });
    },
    [key, state],
  );

export async function turnOff(page: Page, worker: Worker): Promise<void> {
  await setSite(worker, new URL(page.url()).hostname, 'never');
  await expect.poll(() => page.evaluate(() => document.documentElement.getAttribute('data-sombre'))).toBe('off');
}

interface WorkerFixtures {
  servers: void;
  /** Browser with Sombre, on a dark system. */
  dark: BrowserContext;
  /** The same browser without any extension. */
  plain: BrowserContext;
  background: Worker;
}

interface TestFixtures {
  /** Open a site with Sombre and wait for its theme. */
  open: (site: Site) => Promise<Page>;
  /** Open it without any extension. */
  openPlain: (site: Site) => Promise<Page>;
}

export const test = base.extend<TestFixtures, WorkerFixtures>({
  servers: [
    // eslint-disable-next-line no-empty-pattern -- Playwright fixtures must destructure their dependencies
    async ({}, use) => {
      const stop = await startFixtureServers();
      await use();
      await stop();
    },
    { scope: 'worker', auto: true },
  ],
  dark: [
    // eslint-disable-next-line no-empty-pattern -- as above
    async ({}, use) => {
      const context = await launchContext({ extensionPath: PATHS.sombre, headed: false, scheme: 'dark', reducedMotion: true });
      await use(context);
      await context.close();
    },
    { scope: 'worker' },
  ],
  plain: [
    // eslint-disable-next-line no-empty-pattern -- as above
    async ({}, use) => {
      const context = await launchContext({ headed: false, scheme: 'dark', reducedMotion: true });
      await use(context);
      await context.close();
    },
    { scope: 'worker' },
  ],
  background: [
    async ({ dark }, use) => {
      const worker = dark.serviceWorkers()[0] ?? (await dark.waitForEvent('serviceworker'));
      await worker.evaluate(async () => {
        for (let i = 0; i < 100 && !(await chrome.scripting.getRegisteredContentScripts()).length; i++) {
          await new Promise((resolve) => setTimeout(resolve, 50));
        }
      });
      await use(worker);
    },
    { scope: 'worker' },
  ],
  open: async ({ dark, background }, use) => {
    void background; // Its base layer is registered before any page opens.
    const pages: Page[] = [];
    await use(async (site) => {
      await serve(dark, site);
      const page = await dark.newPage();
      pages.push(page);
      await page.goto(siteUrl(site));
      await themed(page);
      return page;
    });
    for (const page of pages) await page.close();
  },
  openPlain: async ({ plain }, use) => {
    const pages: Page[] = [];
    await use(async (site) => {
      await serve(plain, site);
      const page = await plain.newPage();
      pages.push(page);
      await page.goto(siteUrl(site));
      await settle(page);
      return page;
    });
    for (const page of pages) await page.close();
  },
});

export { expect };
