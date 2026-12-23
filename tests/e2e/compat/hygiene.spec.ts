import type { Page } from '@playwright/test';
import { expect, expectDark, expectVisible, look, settle, shoot, siteUrl, serve, test, themed, turnOff } from './harness.ts';

/** What Sombre must not do to a page: change its content, break its own theme, darken its prints. */

const htmlAttribute = (page: Page, name: string) => page.evaluate((n) => document.documentElement.getAttribute(n), name);

test('text typed in an editor is saved without any trace of Sombre', async ({ open }) => {
  const page = await open({
    id: 'editor',
    html: '<div id="t" contenteditable style="background:#ffe100;padding:20px"><p style="color:#b8a200">Draft <b>text</b></p></div>',
  });
  expect(await page.locator('#t').innerHTML()).not.toContain('sombre');
});

test('a page watching its own elements is not notified in a loop', async ({ open }) => {
  const page = await open({
    id: 'observer',
    html: '<div style="background:#ffe100;padding:20px"><p id="t" style="color:#b8a200">Text</p></div>',
    head: '<style id="s"></style>',
  });
  // Editors and frameworks re-render on such mutations; an unrelated new rule must not cause any.
  const mutations = await page.evaluate(async () => {
    let count = 0;
    new MutationObserver((records) => (count += records.length)).observe(document.body, { attributes: true, subtree: true });
    const sheet = document.querySelector<HTMLStyleElement>('#s')!.sheet!;
    for (let i = 0; i < 10; i++) {
      sheet.insertRule(`.unrelated-${i}{color:red}`);
      await new Promise((resolve) => setTimeout(resolve, 60));
    }
    await new Promise((resolve) => setTimeout(resolve, 400));
    return count;
  });
  expect(mutations).toBe(0);
});

test('a printed page is light', async ({ open, background }) => {
  void background;
  const page = await open({ id: 'print', html: '<div id="t" style="background:#fff;color:#222;padding:20px">Invoice</div>' });
  await page.emulateMedia({ media: 'print' });
  await settle(page);
  expect(look(await shoot(page)).surface).toBeGreaterThan(0.9);
});

test('a class of the page that only looks like a dark theme is left in place', async ({ open }) => {
  const page = await open({
    id: 'dark-header',
    html: '<header id="t">Menu</header>',
    bodyAttrs: 'class="has-dark-header"',
    css: 'header{padding:20px}body.has-dark-header header{background:#123;color:#fff}',
  });
  expect(await page.evaluate(() => document.body.className)).toBe('has-dark-header');
});

test("the page's own theme attribute survives when its dark theme does not work", async ({ open }) => {
  const page = await open({
    id: 'theme-attr',
    htmlAttrs: 'data-theme="light"',
    html: '<div id="t" class="c">Text</div>',
    css: '[data-theme="light"]{--accent:#c00}[data-theme="dark"] .logo{opacity:.9}.c{padding:20px;color:var(--accent)}',
  });
  expect(await htmlAttribute(page, 'data-theme')).toBe('light');
});

test("turning Sombre off gives back the page's own light theme", async ({ open, background }) => {
  const page = await open({
    id: 'theme-back',
    htmlAttrs: 'data-theme="light"',
    html: '<div id="t" class="c">Text</div>',
    bare: true,
    css: '[data-theme="light"]{--bg:#fff;--fg:#222}[data-theme="dark"]{--bg:#111;--fg:#eee}body{background:var(--bg);color:var(--fg)}.c{padding:20px}',
  });
  await expectDark(page);
  expect(await htmlAttribute(page, 'data-theme')).toBe('dark');
  await turnOff(page, background);
  expect(await htmlAttribute(page, 'data-theme')).toBe('light');
});

test("the page's saved theme choice is not overwritten", async ({ open }) => {
  test.fail(true, 'S-21');
  const page = await open({
    id: 'theme-store',
    html: '<div id="t">Text</div>',
    css: 'html.dark body{background:#111;color:#eee}',
    head: `<script>new MutationObserver(() => localStorage.setItem('theme', document.documentElement.className)).observe(document.documentElement, { attributeFilter: ['class'] })</script>`,
  });
  expect(await page.evaluate(() => localStorage.getItem('theme'))).toBeNull();
});

test('a dark hero over light sections is not taken for a dark theme', async ({ open }) => {
  const page = await open({
    id: 'hero',
    html: '<div style="height:900px;background:#111;color:#fff">Hero</div><div id="t" style="background:#fff;padding:20px">Section</div>',
  });
  await page.locator('#t').scrollIntoViewIfNeeded();
  await expectDark(page);
  await expectVisible(page);
});

test('text with a color transition gets a stable contrast fix', async ({ open }) => {
  const page = await open({
    id: 'transition',
    html: '<div style="background:#ffe100;padding:20px;width:200px"><a id="t" style="font-size:20px">Link text</a></div>',
    head: '<style id="s">a{color:#b8a200;transition:color .4s}</style>',
  });
  const fix = () => page.locator('#t').getAttribute('data-sombre-fix');
  // Measured once the first transition is over; from then on it must not come and go.
  await expect.poll(fix).not.toBeNull();
  const seen = new Set<string | null>();
  for (let i = 0; i < 6; i++) {
    await page.evaluate((n) => document.querySelector<HTMLStyleElement>('#s')!.sheet!.insertRule(`.x${n}{color:red}`), i);
    await page.waitForTimeout(500);
    seen.add(await fix());
  }
  expect([...seen]).toHaveLength(1);
});

test('a color that starts like another one keeps its own dark version', async ({ open }) => {
  const color = async (id: string, extra: string) => {
    const page = await open({ id, html: `<div id="t" style="background-color:#ff0000">Red</div>${extra}` });
    return page.evaluate(() => getComputedStyle(document.querySelector('#t')!).backgroundColor);
  };
  expect(await color('prefix', '<div style="background-color:#ff0">Yellow</div>')).toBe(await color('no-prefix', ''));
});

test('a root color set inside @layer is kept', async ({ open }) => {
  test.fail(true, 'S-22');
  const text = async (id: string, css: string) => {
    const page = await open({ id, bare: true, html: '<div id="t">Text</div>', css });
    return page.evaluate(() => getComputedStyle(document.querySelector('#t')!).color);
  };
  expect(await text('root-layer', '@layer base{html{color:#c00}}')).toBe(await text('root-plain', 'html{color:#c00}'));
});

test('text that arrives after its element gets the same contrast fix', async ({ open }) => {
  const page = await open({
    id: 'late-text',
    html: '<div style="background:#ffe100;padding:20px"><p id="ref">Text</p><p id="t"></p></div>',
    css: 'p{color:#b8a200}',
  });
  await page.evaluate(() => (document.querySelector('#t')!.textContent = 'Text'));
  await settle(page);
  const color = (selector: string) => page.evaluate((s) => getComputedStyle(document.querySelector(s)!).color, selector);
  expect(await color('#t')).toBe(await color('#ref'));
});

test('a cross-origin stylesheet keeps the layers of its imports', async ({ open }) => {
  // The imported rule is more specific but in a lower layer: the green one wins.
  const page = await open({
    id: 'import-layer',
    html: '<div id="t" class="tag">Text</div>',
    head: '<link rel="stylesheet" href="https://cdn.sombre-assets.dev/import-layer.css">',
  });
  await expect
    .poll(async () => {
      const [r, g] = (await shoot(page)).data;
      return g! - r!;
    })
    .toBeGreaterThan(60);
});

test('an inline !important color gets its priority back when Sombre is off', async ({ open, background }) => {
  const page = await open({ id: 'important-back', html: '<div id="t" style="color: red !important">Text</div>' });
  await turnOff(page, background);
  expect(await page.locator('#t').getAttribute('style')).toBe('color: red !important;');
});

test('a computed gradient is not darkened twice', async ({ open }) => {
  const page = await open({
    id: 'twice',
    html: '<div id="t" class="c">Text</div>',
    head: '<style id="s">.c{--x:#fff;padding:20px;background:linear-gradient(#cfe8ff,var(--x));background-repeat:no-repeat}</style>',
  });
  const image = () => page.evaluate(() => getComputedStyle(document.querySelector('#t')!).backgroundImage);
  const before = await image();
  await page.evaluate(() => document.querySelector<HTMLStyleElement>('#s')!.sheet!.insertRule('.other{color:red}'));
  await settle(page);
  expect(await image()).toBe(before);
});

test('text over a light picture stays readable', async ({ open }) => {
  test.fail(true, 'S-23');
  const page = await open({
    id: 'photo-text',
    html: '<div id="t">Summer sale</div>',
    css: `#t{padding:20px;width:220px;color:#222;font-size:26px;background:url("data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="300" height="99"><rect width="300" height="99" fill="#f3ead8"/></svg>')}")}`,
  });
  await expectVisible(page);
});

test('an XHTML page is darkened like any other', async ({ dark, background }) => {
  void background;
  const site = { id: 'xhtml', html: '' };
  await serve(dark, site);
  await dark.route(siteUrl(site), (route) =>
    route.fulfill({
      contentType: 'application/xhtml+xml',
      body: '<html xmlns="http://www.w3.org/1999/xhtml"><head><title>x</title></head><body style="background:#fff"><p id="t">Text</p></body></html>',
    }),
  );
  const page = await dark.newPage();
  await page.goto(siteUrl(site));
  await themed(page);
  await expectDark(page);
  await page.close();
});
