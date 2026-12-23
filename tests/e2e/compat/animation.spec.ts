import type { Page } from '@playwright/test';
import { expect, test } from './harness.ts';

/**
 * Pages that change something on every frame. Two guards against a slow page:
 * the rules Sombre adds must stay bounded however long the animation runs, and the time spent per
 * frame must stay a small part of the 16 ms a frame lasts.
 */

const FRAMES = 120;
/** Rules Sombre may add over the whole run (a few distinct colors are fine). */
const MAX_NEW_RULES = 60;
/** Main-thread script and style time Sombre may add per frame, in ms. */
const MAX_FRAME_COST = 3;

/** 3000 rows and rules: the size of an ordinary application page. */
const BIG = Array.from({ length: 1500 }, (_, i) => `<p class="r${i % 300}">Row ${i}</p>`).join('');
const BIG_CSS = Array.from({ length: 3000 }, (_, i) => `.r${i}{color:#${(0x222 + (i % 9)).toString(16)};border-color:#ddd}`).join(
  '',
);

interface Animation {
  name: string;
  html: string;
  head?: string;
  /** The page itself adds a rule per frame: only the time is judged. */
  addsRules?: boolean;
  /** Time allowed per frame when the page itself does heavy work (default MAX_FRAME_COST). */
  maxCost?: number;
  /** Body of `frame(i)`. */
  frame: string;
  bug?: string;
}

const ANIMATIONS: Animation[] = [
  {
    name: 'canvas (2D)',
    html: '<canvas id="t" width="600" height="400"></canvas>',
    frame: `const c = t.getContext('2d'); c.fillStyle = 'hsl(' + i + ' 80% 60%)'; c.fillRect(0, 0, 600, 400); c.fillStyle = '#fff'; c.fillText(i, 20, 20)`,
  },
  {
    name: 'canvas resized on every frame',
    html: '<canvas id="t"></canvas>',
    frame: `t.width = 300 + (i % 50); t.style.width = t.width + 'px'; t.getContext('2d').fillRect(0, 0, 50, 50)`,
  },
  {
    name: 'canvas (WebGL)',
    html: '<canvas id="t" width="600" height="400"></canvas>',
    frame: `const g = t.getContext('webgl'); g.clearColor((i % 100) / 100, .5, .5, 1); g.clear(g.COLOR_BUFFER_BIT)`,
  },
  {
    name: 'moving element (transform)',
    html: '<div id="t" style="background:#fff;color:#222">Ball</div>',
    frame: `t.style.transform = 'translateX(' + i + 'px)'`,
  },
  {
    name: 'inline background color',
    html: '<div id="t">Pulse</div>',
    frame: `t.style.backgroundColor = 'rgb(' + (i % 256) + ', 200, ' + (255 - (i % 256)) + ')'`,
  },
  {
    name: 'inline shadow',
    html: '<div id="t">Glow</div>',
    frame: `t.style.boxShadow = '0 0 ' + (i / 7) + 'px rgba(0, 0, 0, .3)'`,
  },
  {
    name: 'position kept in a custom property',
    html: '<div id="t">Pointer</div>',
    frame: `document.documentElement.style.setProperty('--x', i + 'px')`,
  },
  {
    name: 'color kept in a custom property',
    html: '<div id="t" style="color:var(--c)">Theme</div>',
    frame: `document.documentElement.style.setProperty('--c', 'hsl(' + i + ' 50% 40%)')`,
  },
  {
    name: 'gradient following the pointer',
    html: '<div id="t">Card</div>',
    frame: `t.style.background = 'radial-gradient(circle at ' + i + 'px 50%, #fff, #eee)'`,
  },
  {
    name: 'SVG fill',
    html: '<svg id="t" width="99" height="99"><circle id="c" r="40" cx="50" cy="50"/></svg>',
    frame: `c.setAttribute('fill', 'rgb(' + (i % 256) + ',90,90)')`,
  },
  { name: 'text counter', html: '<b id="t" style="color:#222">0</b>', frame: `t.textContent = i` },
  {
    name: 'rows added and removed',
    html: '<ul id="t"></ul>',
    frame: `t.insertAdjacentHTML('beforeend', '<li style="color:#333">Row</li>'); if (t.children.length > 20) t.firstChild.remove()`,
  },
  {
    name: 'rule inserted in a large sheet',
    html: BIG,
    head: `<style id="s">${BIG_CSS}</style>`,
    addsRules: true,
    maxCost: 6,
    frame: `s.sheet.insertRule('.n' + i + '{color:#333}', s.sheet.cssRules.length)`,
  },
  {
    name: 'small constructed sheet replaced next to a large one',
    html: BIG,
    head: `<script>const big = new CSSStyleSheet(), small = new CSSStyleSheet(); big.replaceSync(${JSON.stringify(BIG_CSS)}); document.adoptedStyleSheets = [big, small]</script>`,
    frame: `small.replaceSync('.live{left:' + i + 'px}')`,
  },
];

/** Run the animation; returns how many rules were added and the main-thread time per frame. */
async function run(page: Page, frame: string): Promise<{ rules: number; cost: number }> {
  const client = await page.context().newCDPSession(page);
  await client.send('Performance.enable');
  const busy = async () => {
    const { metrics } = await client.send('Performance.getMetrics');
    return metrics
      .filter(({ name }) => /^(?:ScriptDuration|RecalcStyleDuration)$/.test(name))
      .reduce((sum, { value }) => sum + value * 1000, 0);
  };
  const rules = () => page.evaluate(() => document.adoptedStyleSheets.reduce((sum, sheet) => sum + sheet.cssRules.length, 0));
  const [before, start] = [await rules(), await busy()];
  await page.addScriptTag({
    content: `window.done = new Promise((resolve) => { let i = 0; const tick = () => { { ${frame} } if (++i < ${FRAMES}) requestAnimationFrame(tick); else setTimeout(resolve, 100); }; tick(); });`,
  });
  await page.evaluate(() => (window as unknown as { done: Promise<void> }).done);
  return { cost: ((await busy()) - start) / FRAMES, rules: (await rules()) - before };
}

ANIMATIONS.forEach(({ name, html, head, frame, addsRules, maxCost = MAX_FRAME_COST, bug }, i) => {
  test(name, async ({ open, openPlain }) => {
    test.fail(Boolean(bug), bug);
    const site = { id: `anim-${i}`, html, head };
    const page = await open(site);
    const sombre = await run(page, frame);
    const plain = await run(await openPlain(site), frame);
    test.info().annotations.push({
      type: 'cost',
      description: `${(sombre.cost - plain.cost).toFixed(2)} ms per frame, ${sombre.rules - plain.rules} rules`,
    });
    if (!addsRules) expect.soft(sombre.rules - plain.rules, 'rules added').toBeLessThan(MAX_NEW_RULES);
    expect.soft(sombre.cost - plain.cost, 'ms per frame').toBeLessThan(maxCost);
  });
});
