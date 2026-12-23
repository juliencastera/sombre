import { inEditor } from './attributes.ts';
import { perceivedLightness } from '../shared/color/oklab.ts';
import { compositeOver } from '../shared/color/srgb.ts';
import type { Rgb } from '../shared/color/types.ts';
import { formatColor } from '../shared/color/parse.ts';
import { fixTextColor, requiredLc } from './contrast-math.ts';
import { canvasColor } from './native.ts';
import { resolveColorInBrowser } from './resolve-color.ts';
import { contrastTarget } from './transform.ts';
import { rewriteValue } from './value.ts';

/** Attribute carrying a contrast fix (a color without its `#`, or a gradient's number); styled by one rule each. */
export const FIX_ATTRIBUTE = 'data-sombre-fix';

/**
 * A page animated from script changes styles or moves text on every frame: after a
 * few runs in a row, they are spaced so that the pass takes a small share of the time.
 */
const FREE_RUNS = 5;
const MIN_REST_MS = 200;
const REST_FACTOR = 20;

/** Where an element's fix rules live (its document or shadow root). */
export interface FixHost {
  /** Key of the fix applying `declaration`, for FIX_ATTRIBUTE. */
  addFix(declaration: string): string;
  /** Suspend every fix, without starting the transitions of the elements that carry one. */
  suspendFixes(on: boolean): void;
}

/** Time left to a color transition before its text is measured. */
const TRANSITION_MS = 300;

/** A color or background on its way to another one: measuring now would judge an intermediate color. */
const inTransition = (el: Element, style: CSSStyleDeclaration) =>
  /[1-9]/.test(style.transitionDuration) &&
  el.getAnimations().some((a) => a instanceof CSSTransition && /color/.test(a.transitionProperty) && a.playState === 'running');

function parent(el: Element): Element | null {
  if (el.parentElement) return el.parentElement;
  const root = el.getRootNode();
  return root instanceof ShadowRoot ? root.host : null;
}

/**
 * DOM-level contrast pass (spec §3, pass 2): text that the stylesheet mirrors
 * leave under the level's APCA floor — because its background comes from
 * another rule, an inline style, an ancestor — gets a per-color fix rule.
 * Only text near the viewport is examined, during idle time.
 */
export class ContrastPass {
  readonly #io: IntersectionObserver;
  readonly #visible = new Set<Element>();
  readonly #watched = new WeakSet<Element>();
  readonly #hostOf: (el: Element) => FixHost | undefined;
  readonly #active: () => boolean;
  readonly #ignored: (el: Element) => boolean;
  /** Elements to examine at the next run; null: every visible one (styles changed). */
  #fresh: Set<Element> | null = new Set();
  #queued = false;
  /** When the last run ended, and how long to leave the page alone after it. */
  #lastRun = 0;
  #rest = 0;
  /** Runs since the page was last quiet for a second. */
  #runs = 0;

  constructor(hostOf: (el: Element) => FixHost | undefined, active: () => boolean, ignored: (el: Element) => boolean) {
    this.#hostOf = hostOf;
    this.#active = active;
    this.#ignored = ignored;
    this.#io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            this.#visible.add(entry.target);
            this.#fresh?.add(entry.target);
          } else {
            this.#visible.delete(entry.target);
            this.#fresh?.delete(entry.target);
          }
        }
        if (this.#fresh?.size !== 0) this.#queue();
      },
      { rootMargin: '300px 0px' },
    );
  }

  /** Watch every element directly holding text under `root`, or the one holding the text node `root`. */
  watch(root: Node): void {
    if (root instanceof Text) {
      this.#watchParent(root);
      return;
    }
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) this.#watchParent(node);
  }

  #watchParent(node: Node): void {
    const el = node.parentElement;
    if (!el || this.#watched.has(el) || !node.nodeValue?.trim()) return;
    if (el.localName === 'script' || el.localName === 'style' || el.localName === 'noscript') return;
    this.#watched.add(el);
    this.#io.observe(el);
  }

  /** Styles changed: re-evaluate what is on screen. */
  schedule(): void {
    this.#fresh = null;
    this.#queue();
  }

  #queue(): void {
    if (this.#queued) return;
    this.#queued = true;
    const idle = () =>
      requestIdleCallback(
        () => {
          this.#queued = false;
          const start = performance.now();
          this.#runs = start - this.#lastRun > 1000 ? 1 : this.#runs + 1;
          this.#run();
          this.#lastRun = performance.now();
          this.#rest = Math.max(MIN_REST_MS, (this.#lastRun - start) * REST_FACTOR);
        },
        { timeout: 300 },
      );
    const wait = this.#lastRun + this.#rest - performance.now();
    if (this.#runs >= FREE_RUNS && wait > 0) setTimeout(idle, wait);
    else idle();
  }

  #run(): void {
    if (!this.#active()) return;
    const elements = [...(this.#fresh ?? this.#visible)].filter((el) => el.isConnected && !this.#ignored(el) && !inEditor(el));
    this.#fresh = new Set();
    const canvas = canvasColor(document.documentElement, true);
    const backgrounds = new Map<Element, Rgb | null>();
    let moving = false;

    // Effective background through ancestors; null when an image, gradient or
    // filter makes it unknowable from colors alone.
    const backgroundOf = (el: Element | null): Rgb | null => {
      if (!el) return canvas;
      const cached = backgrounds.get(el);
      if (cached !== undefined) return cached;
      const style = getComputedStyle(el);
      moving ||= inTransition(el, style);
      let result: Rgb | null;
      if (style.backgroundImage !== 'none' || style.filter !== 'none' || style.mixBlendMode !== 'normal') result = null;
      else {
        const color = resolveColorInBrowser(style.backgroundColor);
        const below = color && color.a >= 1 ? null : backgroundOf(parent(el));
        result = color && color.a >= 1 ? color : color && color.a > 0 ? below && compositeOver(color, below) : below;
      }
      backgrounds.set(el, result);
      return result;
    };

    // Measure without previous fixes and put them back in the same task: no frame shows the unfixed color.
    const hosts = new Set<FixHost>();
    for (const el of elements) {
      const host = el.hasAttribute(FIX_ATTRIBUTE) && this.#hostOf(el);
      if (host) hosts.add(host);
    }
    for (const host of hosts) host.suspendFixes(true);
    const target = contrastTarget();
    /** The declaration each element needs, or null. */
    const fixes = new Map<Element, string | null>();
    const later: Element[] = [];
    for (const el of elements) {
      const style = getComputedStyle(el);
      moving = inTransition(el, style);
      const fix = this.#fixFor(style, () => backgroundOf(el), target);
      if (moving) later.push(el);
      else fixes.set(el, fix);
    }
    for (const host of hosts) host.suspendFixes(false);
    // Only what changes is written: editors and frameworks watch their elements' attributes.
    for (const [el, declaration] of fixes) {
      const key = declaration && this.#hostOf(el)?.addFix(declaration);
      if (!key) el.removeAttribute(FIX_ATTRIBUTE);
      else if (el.getAttribute(FIX_ATTRIBUTE) !== key) el.setAttribute(FIX_ATTRIBUTE, key);
    }
    if (later.length) {
      setTimeout(() => {
        for (const el of later) if (this.#visible.has(el)) this.#fresh?.add(el);
        this.#queue();
      }, TRANSITION_MS);
    }
  }

  #fixFor(style: CSSStyleDeclaration, backgroundOf: () => Rgb | null, target: number): string | null {
    if (style.visibility !== 'visible') return null;
    // Letters painted by a gradient that another rule sets (Tailwind's bg-clip-text): it was darkened as a surface.
    if (style.backgroundClip === 'text' && style.backgroundImage.includes('gradient(')) {
      const lit = rewriteValue(style.backgroundImage, 'fg', { resolveColor: resolveColorInBrowser });
      return lit && lit !== style.backgroundImage ? `background-image:${lit}` : null;
    }
    const text = resolveColorInBrowser(style.color);
    const background = backgroundOf();
    if (!text || text.a === 0 || !background) return null;
    const required = requiredLc(target, parseFloat(style.fontSize), Number(style.fontWeight) || 400);
    // Light text on a light background was a deliberate design in light mode too (white on yellow…).
    if (perceivedLightness(background) > 0.6 && perceivedLightness(text) > 0.6) return null;
    const fixed = fixTextColor(compositeOver(text, background), background, required);
    return fixed && `color:${formatColor({ ...fixed, a: 1 })}`;
  }
}
