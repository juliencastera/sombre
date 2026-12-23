import { rgbToOklch } from '../shared/color/oklab.ts';
import { formatColor, parseColor } from '../shared/color/parse.ts';
import { ART_PROPERTIES, declarations, type GenerateOptions } from './generate.ts';
import { resolveColorInBrowser } from './resolve-color.ts';
import { transformColor, type Role } from './transform.ts';

interface Hint {
  tag: string;
  attribute: string;
  property: string;
  role: Role;
}

/** Color attributes that act as presentational hints: any CSS rule overrides them. */
const PRESENTATIONAL: Hint[] = [
  { tag: '', attribute: 'bgcolor', property: 'background-color', role: 'bg' },
  { tag: 'font', attribute: 'color', property: 'color', role: 'fg' },
  { tag: 'body', attribute: 'text', property: 'color', role: 'fg' },
  // SVG artwork: a fill can be a shape's background or its ink, so invert by lightness.
  { tag: '', attribute: 'fill', property: 'fill', role: 'invert' },
  { tag: '', attribute: 'stroke', property: 'stroke', role: 'invert' },
  { tag: '', attribute: 'stop-color', property: 'stop-color', role: 'invert' },
];

export const STYLE_ATTRIBUTES = ['style', ...new Set(PRESENTATIONAL.map(({ attribute }) => attribute))];
export const ATTRIBUTE_SELECTOR = `[style],${PRESENTATIONAL.map(({ tag, attribute }) => `${tag}[${attribute}]`).join(',')}`;

/** Cheap pre-filter: skip inline styles that cannot contain a color. */
const COLOR_HINT = /color|background|border|fill|stroke|shadow|outline|--/i;

/** Set on an `<svg>` drawn on its own colored backdrop: its paints stay as drawn (see markArtwork). */
const ART_ATTR = 'data-sombre-art';
/** Excludes the inside of such artwork from the rules below. */
const OUTSIDE_ART = `:not([${ART_ATTR}] *)`;

/**
 * Logos drawn on their own colored backdrop (lpo.fr's blue badge with white and
 * black birds) read on any page: their first opaque shape is a vivid color and
 * white is painted over it. Their colors stay as drawn. An illustration or a
 * chart whose first shape is a white background is still darkened.
 */
function markArtwork(svg: SVGSVGElement): void {
  let backdrop = false;
  for (const shape of svg.querySelectorAll('[fill],[style]')) {
    const color = parseColor((shape as SVGElement).style.fill || shape.getAttribute('fill') || '');
    if (!color || color.a < 1) continue;
    const { l, c } = rgbToOklch(color);
    if (!backdrop) {
      if (c < 0.06) return;
      backdrop = true;
    } else if (l > 0.97 && c < 0.02) {
      svg.setAttribute(ART_ATTR, '');
      return;
    }
  }
}

/**
 * A canvas is a picture the page paints itself, often on every frame: its own colors
 * (a white backdrop under a chart's black labels) go with what is drawn on it.
 * Zero specificity, so the rules below keep theirs.
 */
const NOT_CANVAS = ':not(:where(canvas))';

/**
 * Set, followed by its number, on an element whose colors keep changing (see AttributeStyles).
 * One name per element: browsers look rules up by attribute name, not by value.
 */
const LIVE_ATTR = 'data-sombre-live-';
/** Color changes an element may go through before it counts as animated. */
const LIVE_AFTER = 4;
/** Distinct declarations remembered before the ones no element carries any more are dropped. */
const MAX_SEEN = 500;

/** Rules of an animated element, rewritten in place: one for its `style`, one for its color attributes. */
interface Live {
  attribute: string;
  style: CSSStyleRule;
  hints: CSSStyleRule;
  /** Their current declarations. */
  body: [style: string, hints: string];
}

/** HTML accepts colors without the leading `#` in legacy attributes. */
function parseLegacyColor(value: string) {
  return parseColor(value) ?? (/^[0-9a-f]{3,6}$/i.test(value) ? parseColor(`#${value}`) : resolveColorInBrowser(value));
}

/** The attribute's value where it is a presentational hint of `el`. */
const hintValue = (el: Element, { tag, attribute }: Hint) => (tag && el.localName !== tag ? null : el.getAttribute(attribute));

/** The dark declaration replacing a hint; empty when its value is not a color. */
function hintBody({ property, role }: Hint, value: string | null): string {
  const color = value === null ? null : parseLegacyColor(value.trim());
  return color ? `${property}:${formatColor(transformColor(color, role))};` : '';
}

/** Everything in `el`'s attributes that AttributeStyles turns into rules, to tell whether it changed. */
const colorText = (el: Element) =>
  splitDeclarations(el.getAttribute('style') ?? '')
    .filter((raw) => COLOR_HINT.test(raw))
    .concat(PRESENTATIONAL.map((hint) => hintValue(el, hint) ?? ''))
    .join(';');

/** Split a style attribute into declarations, keeping each one's exact source text. */
function splitDeclarations(text: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let quote = '';
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quote) {
      if (ch === quote) quote = '';
    } else if (ch === '"' || ch === "'") quote = ch;
    else if (ch === '(') depth++;
    else if (ch === ')') depth--;
    else if (ch === ';' && depth === 0) {
      out.push(text.slice(start, i));
      start = i + 1;
    }
  }
  out.push(text.slice(start));
  return out;
}

/**
 * Dark rules for inline styles and color attributes of one scope, generated
 * incrementally as elements appear or change. Rules select the exact source
 * text of each declaration, so identical declarations share one rule and
 * attributes that change every frame (transforms) never reach the generator.
 *
 * Colors animated from script (GSAP, D3, Lottie) would add a rule per element and
 * per frame, each slowing every later style recalculation. An element whose
 * colors keep changing gets its own pair of rules instead, updated in place in a
 * separate small sheet; and once many values piled up, those no longer on the page are dropped.
 */
export class AttributeStyles {
  readonly sheet: CSSStyleSheet;
  /** Rules of the animated elements; adopted after `sheet`. */
  readonly liveSheet: CSSStyleSheet;
  readonly #root: ParentNode;
  readonly #seen = new Set<string>();
  #maxSeen = MAX_SEEN;
  #sweepQueued = false;
  /** The colors each changed element has now, as written, and how many times they changed. */
  readonly #changes = new WeakMap<Element, { colors: string; count: number }>();
  /** Animated elements. */
  readonly #live = new Map<Element, Live>();
  #nextId = 0;
  readonly #artwork = new WeakSet<SVGSVGElement>();
  readonly #scratch = document.createElement('div');
  readonly #options: GenerateOptions;
  readonly #wrap: (rule: string) => string;

  constructor(
    root: ParentNode,
    sheet: CSSStyleSheet,
    liveSheet: CSSStyleSheet,
    options: GenerateOptions,
    wrap: (rule: string) => string,
  ) {
    this.#root = root;
    this.sheet = sheet;
    this.liveSheet = liveSheet;
    this.#options = options;
    this.#wrap = wrap;
  }

  /** Drop every generated rule (colors changed) before rescanning. */
  reset(): void {
    this.#seen.clear();
    this.sheet.replaceSync('');
    this.liveSheet.replaceSync('');
    const live = [...this.#live];
    this.#live.clear();
    for (const [el, { attribute }] of live) {
      el.removeAttribute(attribute);
      if (el.getRootNode() === this.#root) this.#makeLive(el);
    }
  }

  /** An attribute of `el` changed. */
  update(el: Element): void {
    const live = this.#live.get(el);
    if (live) {
      this.#refresh(el, live);
      return;
    }
    const colors = colorText(el);
    const last = this.#changes.get(el);
    if (last?.colors === colors) return;
    const count = (last?.count ?? 0) + 1;
    this.#changes.set(el, { colors, count });
    this.process(el);
    if (count >= LIVE_AFTER && !(el instanceof HTMLCanvasElement)) this.#makeLive(el);
    this.#checkSize();
  }

  #makeLive(el: Element): void {
    const attribute = LIVE_ATTR + this.#nextId++;
    // Same precedence as the rules of `sheet`: attribute hints lose to any page rule.
    const css = `[${attribute}]{}:where([${attribute}]){}`;
    const wrapped = this.#wrap(css);
    const index = this.liveSheet.insertRule(wrapped === css ? `@media all{${css}}` : wrapped, this.liveSheet.cssRules.length);
    const [style, hints] = (this.liveSheet.cssRules[index] as CSSGroupingRule).cssRules as unknown as CSSStyleRule[];
    const live: Live = { attribute, style: style!, hints: hints!, body: ['', ''] };
    this.#live.set(el, live);
    el.setAttribute(attribute, '');
    this.#refresh(el, live);
  }

  #refresh(el: Element, live: Live): void {
    const art = el instanceof SVGElement && el.closest(`[${ART_ATTR}] *`) !== null;
    let style = '';
    for (const raw of splitDeclarations(el.getAttribute('style') ?? '')) {
      if (COLOR_HINT.test(raw)) style += this.#styleBody(raw, art);
    }
    let hints = '';
    for (const hint of art ? [] : PRESENTATIONAL) hints += hintBody(hint, hintValue(el, hint));
    // Writing a rule costs a style recalculation: only when it changes.
    if (style !== live.body[0]) live.style.style.cssText = style;
    if (hints !== live.body[1]) live.hints.style.cssText = hints;
    live.body = [style, hints];
  }

  /** Once too many piled up, drop the rules of values and animated elements that left the page, in idle time. */
  #checkSize(): void {
    if (this.#sweepQueued || this.#seen.size + this.#live.size <= this.#maxSeen) return;
    this.#sweepQueued = true;
    requestIdleCallback(
      () => {
        this.#sweepQueued = false;
        this.reset();
        this.scan(this.#root);
        // A page that really uses that many colors is not swept over and over.
        this.#maxSeen = Math.max(MAX_SEEN, (this.#seen.size + this.#live.size) * 2);
      },
      { timeout: 1000 },
    );
  }

  /** Process `root` (if an element) and every element below it carrying a color attribute. */
  scan(root: ParentNode): void {
    this.#checkSize();
    if (root instanceof Element && root.matches(ATTRIBUTE_SELECTOR)) this.process(root);
    for (const el of root.querySelectorAll(ATTRIBUTE_SELECTOR)) this.process(el);
  }

  process(el: Element): void {
    if (el instanceof HTMLCanvasElement) return;
    if (this.#live.has(el)) return;
    // A copy of an animated element (cloneNode) must not follow the original's colors.
    for (const name of el.getAttributeNames()) if (name.startsWith(LIVE_ATTR)) el.removeAttribute(name);
    // Classified once, before any of its rules exists.
    const svg = el instanceof SVGElement ? el.closest('svg') : null;
    if (svg && !this.#artwork.has(svg)) {
      this.#artwork.add(svg);
      markArtwork(svg);
    }
    const style = el.getAttribute('style');
    if (style && COLOR_HINT.test(style)) this.#processStyle(style);
    for (const hint of PRESENTATIONAL) {
      const { tag, attribute } = hint;
      const value = hintValue(el, hint);
      if (value === null) continue;
      const key = `${tag}[${attribute}=${value}`;
      if (this.#seen.has(key)) continue;
      this.#seen.add(key);
      const body = hintBody(hint, value);
      // :where(): like the hint it replaces, any page CSS rule still wins.
      if (body) this.#add(`:where(${tag}[${attribute}=${JSON.stringify(value)} i]${OUTSIDE_ART}){${body}}`);
    }
  }

  #processStyle(text: string): void {
    let first = true;
    for (const raw of splitDeclarations(text)) {
      const selector = first ? `[style^=${JSON.stringify(raw)}]` : `[style*=${JSON.stringify(`;${raw}`)}]`;
      first = false;
      if (!raw.trim() || !COLOR_HINT.test(raw) || this.#seen.has(selector)) continue;
      this.#seen.add(selector);
      const body = this.#styleBody(raw, false);
      // Inline paints are SVG artwork too (logos exported with `style="fill:…"`).
      const paint = ART_PROPERTIES.has(this.#scratch.style[0]!);
      if (body) this.#add(`${selector}${NOT_CANVAS}${paint ? OUTSIDE_ART : ''}{${body}}`);
    }
  }

  /** Dark counterpart of one inline declaration; none for the paints of artwork kept as drawn (`art`). */
  #styleBody(raw: string, art: boolean): string {
    this.#scratch.style.cssText = raw;
    if (art && ART_PROPERTIES.has(this.#scratch.style[0]!)) return '';
    return declarations(this.#scratch.style, { ...this.#options, art: 'ink' }, true);
  }

  #add(rule: string): void {
    try {
      this.sheet.insertRule(this.#wrap(rule), this.sheet.cssRules.length);
    } catch {
      // Selector the parser rejects (exotic characters): nothing to mirror.
    }
  }
}
