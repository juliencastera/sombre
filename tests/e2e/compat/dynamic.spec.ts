import type { Page } from '@playwright/test';
import { difference, expect, expectDark, expectVisible, settle, shoot, test, turnOff, type Site } from './harness.ts';

/** Pages that change after they loaded: what a script does to styles and elements must be followed. */

const CARD = 'display:inline-block;padding:16px;width:220px;background:#fff;color:#222';
const sheet = (css: string) => `<style id="s">${css}</style>`;

interface Change {
  name: string;
  site: Omit<Site, 'id'>;
  /** Script run in the page, once themed. */
  act: string;
  bug?: string;
}

const CHANGES: Change[] = [
  {
    name: 'an element with an inline style is added',
    site: { html: '' },
    act: `document.body.innerHTML = '<div id="t" style="${CARD}">New</div>'`,
  },
  {
    name: 'an inline style is changed',
    site: { html: `<div id="t" style="${CARD}">Text</div>` },
    act: `t.style.background = '#fafafa'; t.style.color = 'rgb(20, 20, 20)'`,
  },
  {
    name: 'a <style> is added',
    site: { html: '<div id="t" class="c">Text</div>' },
    act: `document.head.insertAdjacentHTML('beforeend', '<style>.c{${CARD}}</style>')`,
  },
  {
    name: 'the text of a <style> is replaced',
    site: { html: '<div id="t" class="c">Text</div>', head: sheet('.c{color:red}') },
    act: `s.textContent = '.c{${CARD}}'`,
  },
  {
    name: 'a <link> is added',
    site: { html: '<div id="t" class="c">Text</div>', files: { '/a.css': `.c{${CARD}}` } },
    act: `document.head.insertAdjacentHTML('beforeend', '<link rel=stylesheet href=/a.css>')`,
  },
  {
    name: 'a <style> importing another sheet is added',
    site: { html: '<div id="t" class="c">Text</div>', files: { '/a.css': `.c{${CARD}}` } },
    act: `document.head.insertAdjacentHTML('beforeend', '<style>@import "/a.css";</style>')`,
  },
  {
    name: 'insertRule adds a rule',
    site: { html: '<div id="t" class="c">Text</div>', head: sheet('') },
    act: `s.sheet.insertRule('.c{${CARD}}')`,
  },
  {
    name: 'a constructed sheet is adopted',
    site: { html: '<div id="t" class="c">Text</div>' },
    act: `const a = new CSSStyleSheet(); a.replaceSync('.c{${CARD}}'); document.adoptedStyleSheets = [a]`,
  },
  {
    name: 'a constructed sheet is pushed into adoptedStyleSheets',
    site: { html: '<div id="t" class="c">Text</div>' },
    act: `const a = new CSSStyleSheet(); a.replaceSync('.c{${CARD}}'); document.adoptedStyleSheets.push(a)`,
  },
  {
    name: 'a rule is edited through rule.style',
    site: { html: '<div id="t" class="c">Text</div>', head: sheet(`.c{${CARD};background:#222;color:#fff}`) },
    act: `s.sheet.cssRules[0].style.background = '#fff'; s.sheet.cssRules[0].style.color = '#222'`,
  },
  {
    name: 'theme variables are edited through rule.style',
    site: {
      html: '<div id="t" class="c">Text</div>',
      head: sheet(`:root{--bg:#111;--fg:#eee}.c{${CARD};background:var(--bg);color:var(--fg)}`),
    },
    act: `s.sheet.cssRules[0].style.setProperty('--bg', '#fff'); s.sheet.cssRules[0].style.setProperty('--fg', '#222')`,
  },
  {
    name: 'theme variables are set on the root element',
    site: { html: '<div id="t" class="c">Text</div>', head: sheet(`.c{${CARD};background:var(--bg);color:var(--fg)}`) },
    act: `document.documentElement.style.setProperty('--bg', '#fff'); document.documentElement.style.setProperty('--fg', '#222')`,
  },
  {
    name: 'a stylesheet is disabled from script',
    site: {
      html: '<div id="t" class="c">Text</div>',
      head: sheet('.c{background:#00c!important;color:#00c!important}'),
      css: `.c{${CARD}}`,
    },
    act: `s.sheet.disabled = true`,
  },
  {
    name: 'a stylesheet is enabled from script',
    site: { html: '<div id="t" class="c">Text</div>', head: `${sheet(`.c{${CARD}}`)}<script>s.sheet.disabled = true</script>` },
    act: `s.sheet.disabled = false`,
  },
  {
    name: 'the media of a <style> is changed',
    site: { html: '<div id="t" class="c">Text</div>', head: `<style id="s" media="print">.c{${CARD}}</style>` },
    act: `s.media = 'all'`,
  },
  {
    name: 'a class swaps dark colors for light ones',
    site: {
      html: '<div id="t" class="d">Text</div>',
      css: `.d{${CARD};background:#ffe100;color:#8a7a00}.e{${CARD};background:#fff;color:#777}`,
    },
    act: `t.className = 'e'`,
  },
  {
    name: 'an open shadow root is attached',
    site: { html: '<div id="t"></div>' },
    act: `t.attachShadow({ mode: 'open' }).innerHTML = '<style>div{${CARD}}</style><div>Shadow</div>'`,
  },
  {
    name: 'a closed shadow root is attached',
    site: { html: '<div id="t" style="width:252px"></div>' },
    act: `t.attachShadow({ mode: 'closed' }).innerHTML = '<style>div{${CARD}}</style><div>Shadow</div>'`,
  },
  {
    name: 'shadow roots are nested',
    site: { html: '<div id="t"></div>' },
    act: `const a = t.attachShadow({ mode: 'open' }); a.innerHTML = '<p></p>'; a.firstChild.attachShadow({ mode: 'open' }).innerHTML = '<div style="${CARD}">Deep</div>'`,
  },
  {
    name: 'a declarative shadow root is parsed',
    site: { html: `<div id="t"><template shadowrootmode="open"><style>div{${CARD}}</style><div>Declared</div></template></div>` },
    act: '',
  },
  {
    name: 'a shadow root adopts a shared sheet and styles slots',
    site: { html: '<div id="t"><b>Slotted</b></div>' },
    act: `const a = new CSSStyleSheet(); a.replaceSync(':host{display:inline-block;${CARD}}::slotted(b){color:#222}'); const r = t.attachShadow({ mode: 'open' }); r.adoptedStyleSheets = [a]; r.innerHTML = '<slot></slot>'`,
  },
  {
    name: 'the <html> element is replaced',
    site: { html: `<div id="t" style="${CARD}">Text</div>` },
    act: `const h = document.documentElement.cloneNode(true); for (const { name } of [...h.attributes]) if (name.startsWith('data-sombre')) h.removeAttribute(name); document.documentElement.replaceWith(h)`,
  },
  {
    name: 'the page removes unknown attributes from <html>',
    site: { html: `<div id="t" style="${CARD};background:#c62828;color:#fff">Text</div>` },
    act: `for (const { name } of [...document.documentElement.attributes]) if (name !== 'lang') document.documentElement.removeAttribute(name)`,
  },
  {
    name: 'the page is rewritten with document.write',
    site: { html: '' },
    act: `document.open(); document.write('<!doctype html><body style="background:#fff"><div id="t" style="${CARD}">Written</div>'); document.close()`,
  },
];

test.describe('After a script change', () => {
  CHANGES.forEach(({ name, site, act, bug }, i) => {
    test(name, async ({ open, openPlain, background }) => {
      test.fail(Boolean(bug), bug);
      const full = { ...site, id: `dyn-${i}` };
      const [page, plain] = await Promise.all([open(full), openPlain(full)]);
      const run = (target: Page) => target.addScriptTag({ content: `{${act}}` });
      await Promise.all([run(page), run(plain)]);
      await settle(page);
      if (name.includes('removes unknown')) {
        // The base layer must not flatten the page: the red card stays red.
        await expect.poll(async () => (await shoot(page)).data[0]!, { timeout: 3000 }).toBeGreaterThan(90);
      } else await expectDark(page);
      await expectVisible(page);

      await turnOff(page, background);
      await settle(page);
      await expect.poll(async () => difference(await shoot(page), await shoot(plain)), { timeout: 3000 }).toBeLessThan(0.01);
    });
  });
});
