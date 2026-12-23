import type { Site } from './harness.ts';

/**
 * Every kind of element met on the web, as small pages. For each one, elements.spec.ts checks:
 * - `themed` (default): a dark surface, with its text or drawing standing out;
 * - `surface`: a dark surface only (nothing drawn on it);
 * - `legible`: text that stands out, on a surface that may stay colored (browser defaults);
 * - `kept`: painted exactly as without Sombre (pictures, videos, canvases);
 * and, always, that turning Sombre off gives back the page as it is without the extension.
 */
export interface Case extends Omit<Site, 'id'> {
  name: string;
  look?: 'themed' | 'surface' | 'legible' | 'kept';
  /** Known bug (docs/AUDIT.md): expected to fail until it is fixed, then this line must go. */
  bug?: string;
}

const box = 'display:inline-block;padding:16px;width:220px';
const PATH = 'M10 10h18v18h-18z';
const svg = (inner: string, attrs = '') => `<svg id="t" width="40" height="40" viewBox="0 0 40 40" ${attrs}>${inner}</svg>`;
const dataSvg = (inner: string) =>
  `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40">${inner}</svg>`)}`;
const ICON = dataSvg('<circle cx="20" cy="20" r="12" fill="#111"/>');
const PHOTO = dataSvg('<rect width="40" height="40" fill="#f5e6c8"/><circle cx="20" cy="20" r="12" fill="#2b6"/>');

export const CATALOG: Record<string, Case[]> = {
  'HTML elements': [
    { name: 'paragraph and headings', html: '<div id="t"><h1>Title</h1><h3>Subtitle</h3><p>Some text</p></div>' },
    { name: 'links', html: '<p id="t"><a href="#a">Default link</a> <a href="#b" style="color:#0645ad">Styled link</a></p>' },
    { name: 'ordered and unordered lists', html: '<ul id="t"><li>One</li><li>Two</li></ul>', css: 'li::marker{color:#333}' },
    { name: 'definition list', html: '<dl id="t"><dt>Term</dt><dd>Definition</dd></dl>', css: 'dt{background:#eee;color:#111}' },
    {
      name: 'table with zebra stripes',
      html: '<table id="t"><tr><th>Head</th></tr><tr><td>One</td></tr><tr><td>Two</td></tr></table>',
      css: 'table{border-collapse:collapse;background:#fff}td,th{border:1px solid #ccc;padding:8px}tr:nth-child(even){background:#f5f5f5}th{background:#e9ecef}',
    },
    {
      name: 'legacy table attributes',
      html: '<table id="t" bgcolor="#eeeeee" cellpadding="9"><tr><td bgcolor="fff"><font color="#333333">Old</font></td></tr></table>',
    },
    {
      name: 'blockquote',
      html: '<blockquote id="t">Quote</blockquote>',
      css: 'blockquote{background:#f9f9f9;border-left:4px solid #ccc;padding:12px;color:#555}',
    },
    {
      name: 'code block',
      html: '<pre id="t"><code>const a = <b>1</b>;</code></pre>',
      css: 'pre{background:#f6f8fa;padding:12px;color:#24292e}b{color:#d73a49}',
    },
    {
      name: 'keyboard key',
      html: '<kbd id="t">Ctrl</kbd>',
      css: 'kbd{background:#fafbfc;border:1px solid #d1d5da;box-shadow:inset 0 -1px 0 #d1d5da;padding:6px;color:#444d56}',
    },
    { name: 'default highlight (mark)', html: '<mark id="t">Marked words</mark>', look: 'legible' },
    {
      name: 'details and summary',
      html: '<details id="t" open><summary>More</summary>Content</details>',
      css: 'details{background:#f3f3f3;padding:10px}',
    },
    {
      name: 'fieldset',
      html: '<fieldset id="t"><legend>Legend</legend>Field</fieldset>',
      css: 'fieldset{background:#fafafa;border:1px solid #bbb}',
    },
    { name: 'open dialog', html: '<dialog id="t" open>Dialog text</dialog>' },
    {
      name: 'modal dialog with a white backdrop',
      html: '<dialog id="d">Dialog</dialog><div id="t" style="height:60px">Behind</div><script>d.showModal()</script>',
      css: 'dialog::backdrop{background:rgba(255,255,255,.9)}',
      look: 'surface',
    },
    {
      name: 'popover',
      html: '<div id="t" popover>Popover text</div><script>t.showPopover()</script>',
      css: '[popover]{background:#fff;color:#222;padding:20px}',
    },
    {
      name: 'horizontal rule',
      html: '<div id="t" style="padding:10px"><hr style="border:0;height:4px;background:#333"></div>',
      look: 'surface',
    },
    {
      name: 'abbreviation, small and deleted text',
      html: '<p id="t"><abbr title="a">abbr</abbr> <small>small</small> <del>deleted</del></p>',
    },
    { name: 'MathML', html: '<math id="t" display="block"><mfrac><mi>a</mi><mi>b</mi></mfrac></math>' },
    { name: 'ruby', html: '<ruby id="t" style="font-size:30px">漢<rt>kan</rt></ruby>' },
    {
      name: 'figure',
      html: '<figure id="t"><figcaption>Caption</figcaption></figure>',
      css: 'figure{background:#f8f9fa;padding:10px}figcaption{color:#54595d}',
    },
    { name: 'image alternative text', html: '<img id="t" alt="Missing picture" src="/none.png" width="200" height="50">' },
  ],

  Forms: [
    { name: 'unstyled text input', html: '<input id="t" value="Typed text">' },
    {
      name: 'styled text input',
      html: '<input id="t" value="Typed text">',
      css: 'input{background:#fff;color:#333;border:1px solid #ccc;padding:8px}',
    },
    {
      name: 'placeholder',
      html: '<input id="t" placeholder="Search">',
      css: 'input{background:#fff;border:1px solid #ccc;padding:8px;font-size:20px}::placeholder{color:#777}',
    },
    { name: 'textarea', html: '<textarea id="t">Long text</textarea>', css: 'textarea{background:#fdfdfd;color:#111}' },
    { name: 'unstyled select', html: '<select id="t"><option>Choice</option></select>' },
    {
      name: 'styled select',
      html: '<select id="t"><option>Choice</option></select>',
      css: 'select{appearance:none;background:#fff;color:#222;padding:10px;border:1px solid #aaa}',
    },
    { name: 'unstyled button', html: '<button id="t">Button</button>', look: 'legible' },
    {
      name: 'light button',
      html: '<button id="t">Button</button>',
      css: 'button{background:#f0f0f0;color:#111;border:1px solid #ccc;padding:10px}',
    },
    { name: 'checkbox and radio', html: '<p id="t"><input type="checkbox" checked> <input type="radio"> Label</p>' },
    {
      name: 'custom checkbox drawn by a pseudo-element',
      html: '<span id="t" class="c"></span>',
      css: '.c{display:inline-block;width:40px;height:40px;background:#fff;border:2px solid #666}.c::after{content:"";display:block;width:8px;height:20px;margin:4px 14px;border:solid #111;border-width:0 5px 5px 0;transform:rotate(45deg)}',
    },
    { name: 'date input', html: '<input id="t" type="date" value="2026-01-02">' },
    {
      name: 'file input button',
      html: '<input id="t" type="file">',
      css: '::file-selector-button{background:#eee;color:#222;border:1px solid #bbb}',
    },
    {
      name: 'range, progress and meter',
      html: '<div id="t"><input type="range"><progress value=".5"></progress><meter value=".5"></meter></div>',
    },
    {
      name: 'form controls on a page that asks for a light color scheme on <body>',
      html: '<input id="t" value="Typed text">',
      css: 'body{color-scheme:light}',
    },
    {
      name: 'system colors in a light color-scheme container',
      html: `<div style="color-scheme:light"><div id="t" style="${box};background:Canvas;color:CanvasText">System</div></div>`,
    },
    { name: 'disabled button', html: '<button id="t" disabled>Disabled</button>', look: 'surface' },
    {
      name: 'contenteditable editor',
      html: '<div id="t" contenteditable>Draft</div>',
      css: '[contenteditable]{background:#fff;border:1px solid #ddd;padding:12px;color:#333}',
    },
  ],

  'Surfaces and text': [
    {
      name: 'gradient text split over several classes (Tailwind)',
      html: '<h1 id="t" class="grad clip">Launch</h1>',
      css: 'h1{font-size:60px;margin:0}.grad{--stops:#111827,#374151;background-image:linear-gradient(to right,var(--stops))}.clip{-webkit-background-clip:text;background-clip:text;color:transparent}',
    },
    {
      name: 'triangle drawn with borders',
      html: '<div id="t" style="padding:20px 60px"><i></i></div>',
      css: 'i{display:block;width:0;height:0;border-left:20px solid transparent;border-right:20px solid transparent;border-top:30px solid #222}',
    },

    {
      name: 'card with shadow',
      html: `<div id="t" class="c">Card</div>`,
      css: `.c{${box};background:#fff;box-shadow:0 2px 8px rgba(0,0,0,.2);color:#444}`,
    },
    {
      name: 'gradient surface',
      html: '<div id="t" class="c">Gradient</div>',
      css: `.c{${box};background:linear-gradient(#fff,#eef);color:#333}`,
    },
    {
      name: 'conic and radial gradients',
      html: '<div id="t" class="c">Gradient</div>',
      css: `.c{${box};background:radial-gradient(#fff,#f3f3f3),conic-gradient(#fff,#eee);color:#333}`,
    },
    {
      name: 'gradient text',
      html: '<h1 id="t" class="c">Launch</h1>',
      css: '.c{font-size:60px;margin:0;background:linear-gradient(90deg,#111,#444);-webkit-background-clip:text;background-clip:text;color:transparent}',
    },
    {
      name: 'gradient text with a transparent fill',
      html: '<h1 id="t" class="c">Launch</h1>',
      css: '.c{font-size:60px;margin:0;background-image:linear-gradient(90deg,#1a1a2e,#16213e);-webkit-background-clip:text;-webkit-text-fill-color:transparent}',
    },
    {
      name: 'pseudo-element surface',
      html: '<div id="t" class="c"><b>Text</b></div>',
      css: `.c{${box};position:relative}.c::before{content:"";position:absolute;inset:0;background:#fff;z-index:-1}`,
    },
    {
      name: 'text drawn by a pseudo-element',
      html: '<div id="t" class="c"></div>',
      css: `.c{${box};background:#fff}.c::after{content:"Generated";color:#222}`,
    },
    {
      name: 'first letter and first line',
      html: '<p id="t">Hello world</p>',
      css: 'p::first-letter{color:#000;font-size:40px}p::first-line{color:#222}',
    },
    {
      name: 'multi-column text',
      html: '<div id="t" class="c">One two three four five six</div>',
      css: '.c{columns:2;column-rule:2px solid #ddd;width:200px;background:#fefefe}',
    },
    {
      name: 'sticky translucent header',
      html: '<div id="t" class="c">Header</div>',
      css: `.c{${box};position:sticky;top:0;background:rgba(255,255,255,.8);backdrop-filter:blur(8px);color:#111}`,
    },
    { name: 'dark footer', html: '<div id="t" class="c">Footer</div>', css: `.c{${box};background:#222;color:#ddd}` },
    {
      name: 'text with opacity',
      html: '<div id="t" class="c">Faded</div>',
      css: `.c{${box};background:#fff;color:#000;opacity:.87}`,
    },
    {
      name: 'text with a stroke',
      html: '<div id="t" class="c">Outline</div>',
      css: `.c{font-size:50px;width:220px;color:transparent;-webkit-text-stroke:2px #222}`,
    },
    {
      name: 'underlined tabs',
      html: '<div id="t" class="c">Tab</div>',
      css: `.c{${box};border-bottom:3px solid #1a73e8;background:#fff;color:#1a73e8}`,
    },
    {
      name: 'gradient border image',
      html: '<div id="t" class="c">Framed</div>',
      css: `.c{${box};border:20px solid;border-image:linear-gradient(#fff,#f2f2f2) 1;background:#fff;color:#222}`,
      look: 'surface',
    },
    {
      name: 'light scrollbar colors',
      html: '<div id="t"><p style="height:400px"></p></div>',
      css: '#t{width:18px;height:120px;overflow-y:scroll;scrollbar-color:#ccc #fff}',
      look: 'surface',
    },
    {
      name: 'webkit scrollbar',
      html: '<div id="t"><p style="height:400px"></p></div>',
      css: '#t{width:20px;height:120px;overflow-y:scroll}#t::-webkit-scrollbar{width:20px}#t::-webkit-scrollbar-track{background:#fff}#t::-webkit-scrollbar-thumb{background:#ccc}',
      look: 'surface',
    },
    {
      name: 'black on yellow notice',
      html: '<div id="t" class="c">Notice</div>',
      css: `.c{${box};background:#fff3cd;color:#856404}`,
    },
    {
      name: 'multi-line inline style',
      html: '<div id="t" style="\n  background: #ffffff;\n  color: #222222;\n  padding: 20px;\n">Newsletter</div>',
      css: 'body{background:#e8e8e8}',
    },
    {
      name: 'inline style with !important',
      html: `<div id="t" style="background:#fff !important;color:#222 !important;${box}">Banner</div>`,
    },
    {
      name: 'inline style whose color is a prefix of another one',
      html: '<div style="color:#fff000">a</div><div style="background:#ffffff;padding:4px">b</div><div style="background:#fff">c</div><div id="t" style="background:#fff;color:#000;width:200px;padding:12px">Text</div>',
    },
    {
      name: 'masked icon in one rule',
      html: '<i id="t"></i>',
      css: `i{display:block;width:40px;height:40px;background-color:#222;mask-image:url("${ICON}")}`,
    },
    {
      name: 'masked icon, color set by another rule',
      html: '<i id="t" class="icon ink"></i>',
      css: `.icon{display:block;width:40px;height:40px;mask-image:url("${ICON}")}.ink{background-color:#222}`,
    },
    {
      name: 'masked icon through a custom property',
      html: '<i id="t"></i>',
      css: `i{--icon:url("${ICON}");display:block;width:40px;height:40px;background-color:#222;mask:var(--icon) center/contain no-repeat}`,
    },
    {
      name: 'masked icon in an inline style',
      html: `<i id="t" style='display:block;width:40px;height:40px;background-color:#222;mask-image:url("${ICON}")'></i>`,
    },
    {
      name: 'dark icon as background image',
      html: '<i id="t"></i>',
      css: `i{display:block;width:40px;height:40px;background-image:url("${ICON}")}`,
    },
    {
      name: 'dark icon through image-set()',
      html: '<i id="t"></i>',
      css: `i{display:block;width:40px;height:40px;background-image:image-set(url("${ICON}") 1x)}`,
    },
    {
      name: 'dark icon as generated content',
      html: '<i id="t"></i>',
      css: `i{display:block;width:40px;height:40px}i::before{content:url("${ICON}")}`,
    },
    {
      name: 'dark icon in an inline style',
      html: `<i id="t" style='display:block;width:40px;height:40px;background-image:url("${ICON}")'></i>`,
    },
    { name: 'icon font', html: '<i id="t" class="fa"></i>', css: '.fa::before{content:"★";color:#212529;font-size:40px}' },
  ],

  'Color syntaxes': [
    ['named colors', 'background:white;color:black'],
    ['hsl()', 'background:hsl(0 0% 100%);color:hsl(210deg 10% 20%)'],
    ['hwb()', 'background:hwb(0 100% 0%);color:hwb(0 10% 90%)'],
    ['lab() and lch()', 'background:lab(100% 0 0);color:lch(20% 0 0)'],
    ['oklch()', 'background:oklch(1 0 0);color:oklch(.25 0 0)'],
    ['color(display-p3)', 'background:color(display-p3 1 1 1);color:color(display-p3 .1 .1 .1)'],
    ['color-mix()', 'background:color-mix(in srgb,#fff 90%,#00f);color:color-mix(in oklab,#000,#333)'],
    ['relative color of a literal', 'background:rgb(from #fff r g b / .95);color:#222'],
    ['relative color of a variable', '--c:#fff;background:oklch(from var(--c) l c h / .95);color:#222'],
    ['relative rgb() of a variable', '--c:#fff;background:rgb(from var(--c) r g b);color:#222'],
    ['hsl() with one variable per channel', '--h:210;--s:20%;--l:98%;background:hsl(var(--h) var(--s) var(--l));color:#222'],
    ['hsl() with a variable lightness', '--l:98%;background:hsl(210,20%,var(--l));color:#222'],
    ['rgb() with one variable per channel', '--r:255;--g:255;--b:255;background:rgb(var(--r),var(--g),var(--b));color:#222'],
    ['oklch() with a channel list variable (daisyUI)', '--b1:100% 0 0;--o:1;background:oklch(var(--b1)/var(--o));color:#222'],
    ['hsl() with calc()', 'background:hsl(210 20% calc(90% + 8%));color:#222'],
    ['nested variables with fallbacks', '--a:#fff;background:var(--none,var(--a));color:var(--missing,#222)'],
    ['space-separated channels (Tailwind)', '--bg:255 255 255;background:rgb(var(--bg) / 1);color:#222'],
    ['light-dark()', 'background:light-dark(#fff,#111);color:light-dark(#111,#eee)'],
  ].map(([name, css, bug]) => ({ name: name!, bug, html: '<div id="t">Sample</div>', css: `#t{${box};${css}}` })),

  'Rules and structure': [
    {
      name: '@layer',
      html: '<div id="t" class="c">Text</div>',
      css: `@layer a,b;@layer b{.c{${box};background:#fff;color:#222}}@layer a{.c{background:#0a0;color:#fff}}`,
    },
    {
      name: 'page background set inside @layer',
      html: '<div id="t" class="c">Text</div>',
      bare: true,
      css: '@layer base{html{background:#f4f4f4;color:#222}}.c{padding:20px}',
    },
    {
      name: '@container',
      html: '<div style="container-type:inline-size"><div id="t" class="c">Text</div></div>',
      css: `@container (min-width:10px){.c{${box};background:#fff;color:#222}}`,
    },
    {
      name: '@supports and @media',
      html: '<div id="t" class="c">Text</div>',
      css: `@supports (display:grid){@media (min-width:1px){.c{${box};background:#fff;color:#222}}}`,
    },
    {
      name: '@scope',
      html: '<div class="s"><div id="t" class="c">Text</div></div>',
      css: `@scope (.s){.c{${box};background:#fff;color:#222}}`,
    },
    {
      name: 'nested rules',
      html: '<div class="s"><div id="t" class="c">Text</div></div>',
      css: `.s{color:#222;& .c{${box};background:#fff;@media (min-width:1px){background:#fafafa}}}`,
    },
    {
      name: ':has() and :is()',
      html: '<div id="t" class="c"><b>Text</b></div>',
      css: `.c:has(b){${box};background:#fff}:is(.c,.d) b{color:#222}`,
    },
    {
      name: '!important rules',
      html: '<div id="t" class="c">Text</div>',
      css: `.c{${box};background:#fff!important;color:#222!important}#t{background:#00f}`,
    },
    {
      name: 'finished CSS animation',
      html: '<div id="t" class="c">Text</div>',
      css: `@keyframes in{from{background-color:#eee}to{background-color:#fff;color:#222}}.c{${box};animation:in .01s forwards}`,
    },
    {
      name: 'skeleton loader (animated background)',
      html: '<div id="t" class="c"></div>',
      css: `@keyframes pulse{0%,100%{background-color:#f0f0f0}50%{background-color:#e4e4e4}}.c{${box};height:20px;background:#eee;animation:pulse 1s infinite}`,
      look: 'surface',
    },
    {
      name: 'shimmering gradient',
      html: '<div id="t" class="c"></div>',
      css: `@keyframes move{to{background-position:200px}}.c{${box};height:20px;background:linear-gradient(90deg,#eee,#f8f8f8,#eee);animation:move 1s infinite}`,
      look: 'surface',
    },
    {
      name: 'same-origin @import',
      html: '<div id="t" class="c">Text</div>',
      head: '<style>@import "/a.css" layer(x);</style>',
      files: { '/a.css': `.c{${box};background:#fff;color:#222}` },
    },
    {
      name: 'stylesheet in a data: URL',
      html: '<div id="t" class="c">Text</div>',
      head: `<link rel="stylesheet" href="data:text/css,${encodeURIComponent(`.c{${box};background:#fff;color:#222}`)}">`,
    },
    {
      name: 'stylesheet switched from print to all once loaded',
      html: '<div id="t" class="c">Text</div>',
      head: '<link rel="stylesheet" href="/a.css" media="print" onload="this.media=\'all\'">',
      files: { '/a.css': `.c{${box};background:#fff;color:#222}` },
    },
    {
      name: 'preloaded stylesheet turned into a stylesheet',
      html: '<div id="t" class="c">Text</div>',
      head: '<link rel="preload" as="style" href="/a.css" onload="this.onload=null;this.rel=\'stylesheet\'">',
      files: { '/a.css': `.c{${box};background:#fff;color:#222}` },
    },
  ],

  'Pictures and drawings': [
    {
      name: 'SVG shape cut by a mask (Figma export)',
      html: svg(
        `<mask id="m" fill="white"><path d="M8 8h24v24h-24z"/></mask><g mask="url(#m)"><path d="${PATH}" fill="#111"/></g>`,
      ),
    },
    {
      name: 'SVG shape cut by a mask without a fill',
      html: svg(
        `<mask id="m"><rect width="40" height="40" fill="#fff"/><path d="M10 10h8v18h-8z"/></mask><path d="${PATH}" fill="#111" mask="url(#m)"/>`,
      ),
    },
    { name: 'mid-grey SVG icon', html: svg(`<path d="${PATH}" fill="#757575"/>`) },

    { name: 'photo', html: `<img id="t" src="${PHOTO}">`, look: 'kept' },
    {
      name: 'photo as a background image',
      html: '<div id="t" class="c"></div>',
      css: `.c{width:40px;height:40px;background:url("${PHOTO}")}`,
      look: 'kept',
    },
    {
      name: 'canvas (2D)',
      html: '<canvas id="t" width="80" height="60"></canvas><script>c=t.getContext("2d");c.fillStyle="#fff";c.fillRect(0,0,80,60);c.fillStyle="#c33";c.fillRect(20,20,20,20)</script>',
      look: 'kept',
    },
    {
      name: 'transparent canvas (2D) in a light card',
      html: '<div style="background:#fff"><canvas id="t" width="80" height="60"></canvas></div><script>c=t.getContext("2d");c.fillStyle="#e33";c.fillRect(10,10,40,40)</script>',
      look: 'surface',
    },
    {
      name: 'canvas (WebGL)',
      html: '<canvas id="t" width="80" height="60"></canvas><script>g=t.getContext("webgl",{preserveDrawingBuffer:true});g.clearColor(.9,.9,.6,1);g.clear(g.COLOR_BUFFER_BIT)</script>',
      look: 'kept',
    },
    { name: 'video poster', html: `<video id="t" width="40" height="40" poster="${PHOTO}"></video>`, look: 'kept' },
    { name: 'inline SVG with a dark fill', html: svg(`<path d="${PATH}" fill="#333"/>`) },
    { name: 'inline SVG following the text color', html: svg(`<path d="${PATH}" fill="currentColor"/>`) },
    { name: 'inline SVG without any fill', html: svg(`<path d="${PATH}"/>`) },
    { name: 'inline SVG with a fill on <svg>', html: svg(`<path d="${PATH}"/>`, 'fill="#000"') },
    { name: 'inline SVG styled by the page', html: svg(`<path d="${PATH}"/>`), css: 'svg path{fill:#222}' },
    { name: 'SVG stroke icon', html: svg('<path d="M5 20h30" stroke="#111" stroke-width="6"/>') },
    {
      name: 'SVG symbol and <use>',
      html: `<svg width="0" height="0"><symbol id="s" viewBox="0 0 40 40"><path d="${PATH}" fill="#222"/></symbol></svg>${svg('<use href="#s"/>')}`,
    },
    {
      name: 'SVG gradient',
      html: svg(
        `<linearGradient id="g"><stop stop-color="#111"/><stop offset="1" stop-color="#333"/></linearGradient><path d="${PATH}" fill="url(#g)"/>`,
      ),
    },
    {
      name: 'SVG chart with default text',
      html: '<svg id="t" width="200" height="60"><rect width="200" height="60" fill="#fff"/><text x="10" y="40" font-size="30">Axis</text></svg>',
    },
    {
      name: 'SVG chart with styled text',
      html: '<svg id="t" width="200" height="60"><rect width="200" height="60" fill="#fff"/><text x="10" y="40" font-size="30" fill="#666">Axis</text></svg>',
    },
    {
      name: 'SVG foreignObject',
      html: '<svg id="t" width="200" height="60"><foreignObject width="200" height="60"><div style="background:#fff;color:#222">Label</div></foreignObject></svg>',
    },
    { name: 'emoji', html: '<div id="t" style="font-size:30px;padding:20px">🍓</div>', look: 'surface' },
    {
      name: 'picture in an <object>',
      html: `<object id="t" type="image/svg+xml" data="${PHOTO}" width="40" height="40"></object>`,
      look: 'kept',
    },
    {
      name: 'dimmed page behind a photo card',
      html: `<div id="t" style="background:#fff;padding:20px;width:120px"><img src="${PHOTO}"></div>`,
      look: 'surface',
    },
  ],
};
