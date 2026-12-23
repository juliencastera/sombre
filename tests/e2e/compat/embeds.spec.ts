import { embedUrl, expect, expectDark, look, settle, shoot, siteUrl, test, turnOff, type Site } from './harness.ts';

/** Content embedded from elsewhere: dark with the page, and light again with it. */

const INNER = '<!doctype html><body style="margin:0;background:#fff;color:#222;font:20px Arial"><p>Embedded</p></body>';
const FRAME = 'id="t" width="300" height="100" style="border:0"';
const quoted = INNER.replaceAll('"', '&quot;');

interface Embed {
  name: string;
  html: (site: Site) => string;
  /** Script run once the page has loaded. */
  act?: string;
}

const EMBEDS: Embed[] = [
  { name: 'iframe of another site', html: (site) => `<iframe ${FRAME} src="${embedUrl(site)}"></iframe>` },
  { name: 'iframe of the same site', html: () => `<iframe ${FRAME} src="/inner.html"></iframe>` },
  { name: 'sandboxed iframe', html: (site) => `<iframe ${FRAME} sandbox src="${embedUrl(site)}"></iframe>` },
  { name: 'srcdoc iframe', html: () => `<iframe ${FRAME} srcdoc="${quoted}"></iframe>` },
  { name: 'sandboxed srcdoc iframe', html: () => `<iframe ${FRAME} sandbox srcdoc="${quoted}"></iframe>` },
  {
    name: 'blob: iframe',
    html: () => `<iframe ${FRAME}></iframe>`,
    act: `t.src = URL.createObjectURL(new Blob([${JSON.stringify(INNER)}], { type: 'text/html' }))`,
  },
  {
    name: 'data: iframe',

    html: () => `<iframe ${FRAME} src="data:text/html,${encodeURIComponent(INNER)}"></iframe>`,
  },
  {
    name: 'blank iframe filled by script',
    html: () => `<iframe ${FRAME}></iframe>`,
    act: `t.contentDocument.body.style.cssText = 'margin:0;background:#fff;color:#222;font:20px Arial'; t.contentDocument.body.innerHTML = '<p>Embedded</p>'`,
  },
  {
    name: 'blank iframe filled with document.write',
    html: () => `<iframe ${FRAME}></iframe>`,
    act: `const d = t.contentDocument; d.open(); d.write(${JSON.stringify(INNER)}); d.close()`,
  },
  {
    name: 'iframe added later',
    html: () => '<div id="slot"></div>',
    act: `slot.innerHTML = '<iframe id="t" width="300" height="100" style="border:0" src="/inner.html"></iframe>'`,
  },
  {
    name: 'object embedding a page',
    html: () => '<object id="t" type="text/html" data="/inner.html" width="300" height="100"></object>',
  },
];

EMBEDS.forEach(({ name, html, act }, i) => {
  const base: Site = { id: `embed-${i}`, html: '', embed: INNER, files: { '/inner.html': INNER } };
  const site = { ...base, html: html(base) };

  test(`${name}: dark with the page`, async ({ open }) => {
    const page = await open(site);
    if (act) await page.addScriptTag({ content: `{${act}}` });
    await settle(page);
    await expectDark(page);
  });

  test(`${name}: light again once Sombre is off on the page`, async ({ open, background }) => {
    const own = { ...site, id: `${site.id}-off`, html: html({ ...base, id: `${site.id}-off` }) };
    const page = await open(own);
    if (act) await page.addScriptTag({ content: `{${act}}` });
    await settle(page);
    await turnOff(page, background);
    const surface = async () => look(await shoot(page)).surface;
    await expect.poll(surface, { timeout: 3000 }).toBeGreaterThan(0.9);
    // Also on the next visit, when Sombre is off from the start.
    await page.goto(siteUrl(own));
    if (act) await page.addScriptTag({ content: `{${act}}` });
    await settle(page);
    await expect.poll(surface, { timeout: 3000 }).toBeGreaterThan(0.9);
  });
});
