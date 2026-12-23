import { browser } from 'wxt/browser';
import { formatColor, parseColor } from '../shared/color/parse.ts';
import type { Fix } from '../shared/fixes.ts';
import type { ContrastLevel, NativeMarker, Tone } from '../shared/settings.ts';
import { ContrastPass } from './contrast.ts';
import { MASK_PROPERTY, type GenerateOptions } from './generate.ts';
import { askParent, serveFrames, type Scheme } from './frames.ts';
import { DarkIcons, ICON_CACHE_PREFIX } from './icons.ts';
import { MirrorStore } from './mirrors.ts';
import { applyMarker, findNativeMarkers, pageLooksDark } from './native.ts';
import { resolveColorInBrowser } from './resolve-color.ts';
import { Scope, type ScopeContext } from './scope.ts';
import { contrastLevel, setContrastLevel, setPreserveDark, setTone, transformColor } from './transform.ts';

/** `off` disables the base layer; anything else (or absent) keeps it. See public/base-*.css. */
const STATE_ATTR = 'data-sombre';
/** Set once the precise theme is in place: lifts the base layer's "nothing light" guard. */
const READY_ATTR = 'data-sombre-ready';
/** Custom property set by the base layer; tells whether it is injected and active on this page. */
const BASE_MARKER = '--sombre-base';
/** Set on embedded documents: their canvas stays transparent (see public/base-*.css and frames.ts). */
const FRAME_ATTR = 'data-sombre-frame';

/** Events dispatched by the MAIN-world hooks (src/entrypoints/main-world.content.ts). */
export const EVENTS = { sheet: 'sombre:sheet', shadow: 'sombre:shadow', adopted: 'sombre:adopted' } as const;

const LINK_TIMEOUT_MS = 2000;
const REMOTE_TIMEOUT_MS = 2500;
const DOM_READY_TIMEOUT_MS = 1000;
const VIEW_TRANSITION_MAX_ELEMENTS = 1500;

const canvas = () => formatColor(transformColor({ r: 255, g: 255, b: 255, a: 1 }, 'bg'));
const canvasText = () => formatColor(transformColor({ r: 0, g: 0, b: 0, a: 1 }, 'fg'));
const border = () => formatColor(transformColor({ r: 221, g: 221, b: 221, a: 1 }, 'border'));
/**
 * Defaults for pages that style nothing; zero specificity so any mirrored page rule wins.
 * The root only gets the canvas color when nothing else paints the canvas (`canvasBg`):
 * a page that colors `<body>` alone has that color propagated to the canvas, and a
 * root background would make `<body>` paint its own box over the page's negative
 * z-index layers (photos behind their card's text).
 * A frame keeps a transparent canvas and its parent's scheme on its root (`frameScheme`);
 * its content still gets dark form controls.
 */
const baseRules = (frameScheme: Scheme | null, canvasBg: boolean, native: boolean) =>
  `${MASK_PROPERTY}:where(:root){${canvasBg ? `background-color:${canvas()};` : ''}color:${canvasText()}}` +
  // SVG shapes without a fill are black: inherited from the root, any fill of the page wins. In a mask, black hides.
  (native ? '' : `:where(:root){fill:${canvasText()}}:where(mask,[data-sombre-art]):where(:not([fill])){fill:#000}`) +
  (frameScheme
    ? `:root[${FRAME_ATTR}]{color-scheme:${frameScheme}!important}body{color-scheme:dark!important}`
    : ':root{color-scheme:dark!important}');

/**
 * Pictures a site marks as "invert in dark mode": MediaWiki (Wikipedia and other wikis) puts
 * `skin-invert` on its formulas, drawn as black glyphs on transparent SVG, and on diagrams.
 * Its own night theme inverts them; with Sombre's theme they would stay black on dark. Zero
 * specificity, and left to the site when its own dark theme is in use.
 */
const MARKED_INVERT = ':where(.skin-invert,.mw-invert,.skin-invert-image img){filter:invert(1) hue-rotate(180deg)}';

/** Whether the page paints `<body>` (as mirrored), which then colors the canvas. */
function bodyPainted(): boolean {
  if (!document.body) return false;
  const { backgroundColor, backgroundImage } = getComputedStyle(document.body);
  return (parseColor(backgroundColor)?.a ?? 0) > 0 || backgroundImage !== 'none';
}
/** Shadow-root counterpart of the base layer's pre-ready guard (the base layer cannot pierce shadow roots). */
const guardRules = () =>
  `*{background-color:${canvas()}!important;color:${canvasText()}!important;border-color:${border()}!important}`;

/** A trailing pseudo-element (an icon drawn by `::before`), which `:is()` cannot hold. */
const PSEUDO_ELEMENT = /::?(before|after)\s*$/i;

/** CSS for one invert / force-dark / set-color fix (`ignore` works through the mirrors' scope limit). */
function fixRule(fix: Fix): string {
  const pseudo = PSEUDO_ELEMENT.exec(fix.selector);
  const s = `:is(${pseudo ? fix.selector.slice(0, pseudo.index) : fix.selector})${pseudo ? `::${pseudo[1]!.toLowerCase()}` : ''}`;
  switch (fix.action) {
    case 'invert':
      return `${s}{filter:invert(1) hue-rotate(180deg)!important}`;
    case 'force-dark':
      // A pseudo-element has no descendants to darken.
      return `${s}${pseudo ? '' : `,${s} *`}{background-color:${canvas()}!important;color:${canvasText()}!important;border-color:${border()}!important}`;
    case 'set-color':
      return `${s}{${fix.property}:${fix.value}!important}`;
    default:
      return '';
  }
}

/** The node an event was dispatched on, inside shadow trees too. */
const origin = (event: Event) => event.composedPath()[0] as Node | undefined;

/** The shadow root of `el`, closed ones included (extensions may read them; asked only where one is likely). */
function shadowOf(el: Element, likely = el.localName.includes('-')): ShadowRoot | null {
  if (el.shadowRoot || !likely || !(el instanceof HTMLElement)) return el.shadowRoot;
  const { dom } = browser as unknown as { dom?: { openOrClosedShadowRoot(el: HTMLElement): ShadowRoot | null } };
  return dom?.openOrClosedShadowRoot(el) ?? null;
}

const timeout = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function domReady(): Promise<void> {
  if (document.readyState !== 'loading') return Promise.resolve();
  return Promise.race([
    new Promise<void>((resolve) => document.addEventListener('DOMContentLoaded', () => resolve(), { once: true })),
    timeout(DOM_READY_TIMEOUT_MS),
  ]);
}

function pendingLinks(): Promise<unknown> {
  const links = [...document.querySelectorAll<HTMLLinkElement>('link[rel~="stylesheet" i]')].filter(
    (link) => !link.sheet && !link.disabled,
  );
  const loads = links.map(
    (link) =>
      new Promise<void>((resolve) => {
        link.addEventListener('load', () => resolve(), { once: true });
        link.addEventListener('error', () => resolve(), { once: true });
      }),
  );
  return Promise.race([Promise.all(loads), timeout(LINK_TIMEOUT_MS)]);
}

export interface EnableOptions {
  /** Cross-fade with a View Transition (user-initiated toggles only). */
  animate: boolean;
  /** The user forced dark on this site: do not defer to its native theme. */
  ignoreNative: boolean;
}

/**
 * Generates and maintains dark mirrors of every page stylesheet, in the
 * document and in open shadow roots. Toggling flips one attribute and the
 * mirrors' `disabled` flags in the same frame: a single style recalc, no
 * regeneration.
 */
export class Engine {
  /** The page ships its own dark theme: the engine only fixes its light leftovers (preserve mode). */
  native = false;

  readonly #store: MirrorStore;
  readonly #icons: DarkIcons;
  readonly #guard = new CSSStyleSheet({ media: 'screen' });
  readonly #context: ScopeContext;
  readonly #documentScope: Scope;
  readonly #shadowScopes = new WeakMap<ShadowRoot, Scope>();
  readonly #allScopes = new Set<WeakRef<Scope>>();
  readonly #pending = new Set<Scope>();
  readonly #osDark: () => boolean;
  readonly #onNative: (marker: NativeMarker | null) => void;
  readonly #contrast: ContrastPass;
  /** Marker Sombre applied to switch the site's own dark theme on. */
  #marker: NativeMarker | null = null;
  #on = false;
  #starting: Promise<void> | null = null;
  #started = false;
  #ready = false;
  #flushQueued = false;
  #rendered = false;
  /** Rules for invert / force-dark / set-color fixes, appended to the document's base sheet. */
  #fixRules = '';
  #fixesKey = '';
  /** Elements with a fix: the contrast pass leaves them to the fix. */
  #fixed: string | null = null;
  #renderedOn = false;
  /** In a frame, the scheme its element uses in the parent page; dark until the parent answers. */
  #frameScheme: Scheme | null = null;
  readonly #tellFrames: () => void;
  /** The page paints `<body>`: the root gets no canvas color (see baseRules). */
  #bodyPainted = false;
  #canvasCheckQueued = false;

  constructor(osDark: () => boolean, onNative: (marker: NativeMarker | null) => void) {
    this.#osDark = osDark;
    this.#onNative = onNative;
    if (window !== window.top) {
      // Before first paint: the base layer must not give this frame an opaque canvas.
      document.documentElement.setAttribute(FRAME_ATTR, '');
      this.#frameScheme = 'dark';
    }
    this.#tellFrames = serveFrames(osDark);
    const options: GenerateOptions = {
      resolveColor: resolveColorInBrowser,
      icon: (url) => this.#icons.use(url),
      unthemed: (read) => this.#unthemed(read),
      inverts: (selector) => this.#icons.invertedBy(selector),
    };
    this.#store = new MirrorStore(options, () => this.#scheduleAll());
    this.#icons = new DarkIcons(this.#store.create());
    this.#guard.replaceSync(guardRules());
    this.#contrast = new ContrastPass(
      (el) => this.#scopeOf(el.getRootNode()),
      () => this.#on && this.#ready,
      (el) => this.#fixed !== null && el.closest(this.#fixed) !== null,
    );
    this.#context = {
      store: this.#store,
      options,
      guard: this.#guard,
      icons: this.#icons.sheet,
      schedule: (scope) => this.#schedule(scope),
      discoverShadowRoots: (node) => this.#discoverShadowRoots(node),
      watchText: (node) => this.#contrast.watch(node),
      baseRules: () =>
        baseRules(this.#frameScheme, !this.#frameScheme && !this.#bodyPainted, this.native) +
        this.#fixRules +
        this.#dimRule +
        // After dimming, which would otherwise undo it (both have zero specificity).
        (this.native ? '' : MARKED_INVERT),
    };
    this.#documentScope = this.#register(new Scope(document, this.#context));
    this.#listen();
    this.#watchRoot();
    if (this.#frameScheme) {
      askParent((scheme) => {
        if (scheme === this.#frameScheme) return;
        this.#frameScheme = scheme;
        this.#documentScope.refreshBase();
        this.#tellFrames();
      });
    }
  }

  #tone: Tone = 'neutral';
  #dimRule = '';

  /** Dim pictures, which glare on a dark page; zero specificity so a page's own filters win. */
  setDimImages(on: boolean): void {
    const rule = on ? ':where(img,svg image){filter:brightness(.8)}' : '';
    if (rule === this.#dimRule) return;
    this.#dimRule = rule;
    this.#documentScope.refreshBase();
  }

  /** Apply a contrast level and a tone; regenerates every mirror when they change after start. */
  setColors(level: ContrastLevel, tone: Tone): void {
    if (level === contrastLevel() && tone === this.#tone) return;
    setContrastLevel(level);
    setTone((this.#tone = tone));
    this.#regenerate();
  }

  /** Colors changed (contrast level, tone, native mode): rebuild every Sombre sheet. */
  #regenerate(): void {
    this.#guard.replaceSync(guardRules());
    this.#store.invalidateAll();
    this.#forEachScope((scope) => scope.reset());
    this.#scheduleAll();
  }

  /** Native dark theme: keep its dark parts as designed, only fix light leftovers. */
  #setNative(native: boolean): void {
    if (native === this.native) return;
    this.native = native;
    setPreserveDark(native);
    if (this.#started) this.#regenerate();
  }

  /**
   * Mirrors of fetched stylesheets from previous visits, by URL: used at once
   * (no network wait before the theme is complete), revalidated in background.
   */
  seedCache(sheets: Record<string, string>): void {
    this.#icons.seed(sheets);
    this.#store.seedRemote(Object.fromEntries(Object.entries(sheets).filter(([key]) => !key.startsWith(ICON_CACHE_PREFIX))));
  }

  /** Mirrors of the stylesheets fetched on this page, by URL, and icon analyses, for the per-site cache. */
  async cachedSheets(): Promise<Record<string, string>> {
    await Promise.race([Promise.all([this.#store.settled(), this.#icons.settled()]), timeout(REMOTE_TIMEOUT_MS)]);
    return { ...this.#store.remoteSnapshot(), ...this.#icons.snapshot() };
  }

  /** Apply site fixes (spec §8). Selectors must already be valid for this document. */
  setFixes(fixes: Fix[]): void {
    const key = JSON.stringify(fixes);
    if (key === this.#fixesKey) return;
    this.#fixesKey = key;
    const ignore = fixes.filter((fix) => fix.action === 'ignore').map((fix) => fix.selector);
    this.#fixed = fixes.length ? fixes.map((fix) => fix.selector).join(',') : null;
    this.#fixRules = fixes.map(fixRule).join('');
    this.#store.setScopeLimit(ignore.length ? ignore.join(',') : null);
    // Also before start: the document base sheet carries the fix rules.
    this.#regenerate();
  }

  /** Re-apply a marker remembered from a previous visit, before first paint. */
  applyRememberedMarker(marker: NativeMarker): void {
    this.#marker = marker;
    if (!applyMarker(marker, true)) {
      document.addEventListener('DOMContentLoaded', () => applyMarker(marker, true), { once: true });
    }
  }

  async setEnabled(on: boolean, options: EnableOptions): Promise<void> {
    const changed = on !== this.#on || !this.#rendered;
    this.#on = on;
    if (on) {
      this.#starting ??= this.#start(options.ignoreNative);
      await this.#starting;
    }
    if (changed || on !== this.#renderedOn) this.#render(options.animate && this.#ready);
  }

  #render(animate: boolean): void {
    const active = this.#on;
    const apply = () => {
      const root = document.documentElement;
      root.setAttribute(STATE_ATTR, active ? 'on' : 'off');
      if (this.#ready) root.setAttribute(READY_ATTR, '');
      this.#store.setDisabled(!active);
      this.#forEachScope((scope) => scope.setActive(active));
      this.#guard.disabled = !active || this.#ready;
      if (this.#marker) applyMarker(this.#marker, this.#on);
      // With the guard lifted, `<body>` shows the page's own (mirrored) background.
      if (active && this.#ready) this.#checkCanvas();
      // This page's scheme may have changed: frames inside must follow it.
      this.#tellFrames();
    };
    this.#rendered = true;
    this.#renderedOn = this.#on;
    const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
    // Capturing a View Transition snapshot costs about a frame per few thousand elements:
    // large pages switch instantly instead of late.
    const small = document.getElementsByTagName('*').length <= VIEW_TRANSITION_MAX_ELEMENTS;
    // Frames switch with the page's own cross-fade; one out of sight would not run its transition until shown.
    if (
      animate &&
      !this.#frameScheme &&
      small &&
      !reducedMotion &&
      document.visibilityState === 'visible' &&
      'startViewTransition' in document
    ) {
      document.startViewTransition(apply);
    } else {
      apply();
    }
    if (active && this.#ready) this.#contrast.schedule();
  }

  async #start(ignoreNative: boolean): Promise<void> {
    await domReady();
    await pendingLinks();

    if (!ignoreNative && (this.#looksNative() || this.#activateNativeTheme())) {
      this.#setNative(true);
      this.#onNative(this.#marker);
    } else if (this.#marker) {
      // A remembered marker no longer yields a dark page, or the user forced the engine.
      applyMarker(this.#marker, false);
      this.#marker = null;
    }
    await this.#startEngine();
    if (!ignoreNative) this.#recheckNativeAfterLoad();
  }

  async #startEngine(): Promise<void> {
    this.#started = true;
    this.#forEachScope((scope) => scope.start());
    await Promise.race([this.#store.settled(), timeout(REMOTE_TIMEOUT_MS)]);
    this.#flush();
    this.#ready = true;
  }

  /** Try the site's own dark theme switches (`.dark`, `[data-theme="dark"]`…); keep the first that works. */
  #activateNativeTheme(): boolean {
    for (const marker of findNativeMarkers()) {
      if (!applyMarker(marker, true)) continue;
      if (this.#looksNative()) {
        this.#marker = marker;
        return true;
      }
      applyMarker(marker, false);
    }
    return false;
  }

  // ── Scopes ────────────────────────────────────────────────────────────────

  #register(scope: Scope): Scope {
    this.#allScopes.add(new WeakRef(scope));
    return scope;
  }

  #forEachScope(fn: (scope: Scope) => void): void {
    for (const ref of this.#allScopes) {
      const scope = ref.deref();
      if (scope) fn(scope);
      else this.#allScopes.delete(ref);
    }
  }

  #scopeOf(root: Node): Scope | undefined {
    return root instanceof ShadowRoot ? this.#shadowScopes.get(root) : this.#documentScope;
  }

  #addShadowRoot(root: ShadowRoot): void {
    // Sombre's own UI (element picker) is styled on its own.
    if (this.#shadowScopes.has(root) || root.host.hasAttribute('data-sombre-ui')) return;
    const scope = this.#register(new Scope(root, this.#context));
    this.#shadowScopes.set(root, scope);
    if (!this.#ready && this.#baseActive()) scope.adoptGuard();
    if (this.#started) scope.start();
    if (this.#rendered) scope.setActive(this.#on);
  }

  #discoverShadowRoots(node: Node): void {
    const own = node instanceof Element && shadowOf(node);
    if (own) this.#addShadowRoot(own);
    if (!(node instanceof Element || node instanceof Document || node instanceof ShadowRoot)) return;
    const walker = document.createTreeWalker(node, NodeFilter.SHOW_ELEMENT);
    for (let el = walker.nextNode() as Element | null; el; el = walker.nextNode() as Element | null) {
      const root = shadowOf(el);
      if (root) this.#addShadowRoot(root);
    }
  }

  /** Whether the base layer is injected and active (it sets a marker custom property). */
  #baseActive(): boolean {
    return getComputedStyle(document.documentElement).getPropertyValue(BASE_MARKER).trim() !== '';
  }

  // ── Rebuild scheduling ────────────────────────────────────────────────────

  #schedule(scope: Scope): void {
    if (!this.#started) return;
    this.#pending.add(scope);
    if (this.#flushQueued) return;
    this.#flushQueued = true;
    // Microtask: mutations from one task are mirrored before the next paint.
    queueMicrotask(() => this.#flush());
  }

  #scheduleAll(): void {
    this.#forEachScope((scope) => this.#schedule(scope));
  }

  #flush(): void {
    this.#flushQueued = false;
    const scopes = [...this.#pending];
    this.#pending.clear();
    for (const scope of scopes) scope.rebuild();
    if (this.#ready) this.#contrast.schedule();
    if (this.#ready && this.#on && !this.#canvasCheckQueued) {
      // Before the next frame: styles are computed then anyway.
      this.#canvasCheckQueued = true;
      requestAnimationFrame(() => {
        this.#canvasCheckQueued = false;
        if (this.#on) this.#checkCanvas();
      });
    }
  }

  /** Give the root the canvas color only while the page leaves `<body>` unpainted (see baseRules). */
  #checkCanvas(): void {
    if (this.#frameScheme) return;
    const painted = bodyPainted();
    if (painted === this.#bodyPainted) return;
    this.#bodyPainted = painted;
    this.#documentScope.refreshBase();
  }

  /** Signals from the MAIN-world hooks, which see what the page does to the CSSOM. */
  #listen(): void {
    document.addEventListener(EVENTS.sheet, this.#onSheet, true);
    document.addEventListener(EVENTS.shadow, this.#onShadow, true);
    document.addEventListener(EVENTS.adopted, this.#onAdopted, true);
    // Stylesheets finish loading after their <link> is inserted.
    document.addEventListener('load', this.#onLinkLoad, true);
    document.addEventListener('error', this.#onLinkLoad, true);
  }

  /**
   * `document.open()` (ads, rich text editors) replaces the root element and drops every
   * listener: without its attributes, the new root would show the base layer for good,
   * dark even once Sombre is off. The same goes for a page that strips the attributes it does
   * not know (hydration); one that keeps doing so wins in the end.
   */
  #watchRoot(): void {
    let root = document.documentElement;
    let restores = 0;
    const attributes = { attributeFilter: [STATE_ATTR, READY_ATTR, FRAME_ATTR] };
    const observer = new MutationObserver(() => {
      const current = document.documentElement;
      if (!current) return;
      const replaced = current !== root;
      const complete =
        (!this.#rendered || current.hasAttribute(STATE_ATTR)) &&
        (!this.#rendered || !this.#ready || current.hasAttribute(READY_ATTR)) &&
        (!this.#frameScheme || current.hasAttribute(FRAME_ATTR));
      if (!replaced && (complete || restores++ > 20)) return;
      if (replaced) {
        root = current;
        observer.observe(root, attributes);
        this.#listen();
      }
      if (this.#frameScheme) root.setAttribute(FRAME_ATTR, '');
      if (this.#rendered) this.#render(false);
      this.#schedule(this.#documentScope);
    });
    observer.observe(document, { childList: true });
    observer.observe(root, attributes);
  }

  readonly #onSheet = (event: Event) => {
    const target = origin(event);
    if (target instanceof HTMLStyleElement || target instanceof SVGStyleElement || target instanceof HTMLLinkElement) {
      this.#store.markDirty(target.sheet);
      const scope = this.#scopeOf(target.getRootNode());
      if (scope) this.#schedule(scope);
    } else {
      const changed = document.adoptedStyleSheets[(event as CustomEvent<number>).detail];
      if (changed) this.#store.markDirty(changed);
      else this.#store.markConstructedDirty();
      this.#scheduleAll();
    }
  };

  readonly #onShadow = (event: Event) => {
    const host = origin(event);
    const root = host instanceof Element && shadowOf(host, true);
    if (root) this.#addShadowRoot(root);
  };

  readonly #onAdopted = (event: Event) => {
    // The page reassigned adoptedStyleSheets: put our mirrors back last.
    const target = origin(event);
    const root = target instanceof Element && shadowOf(target, true);
    const scope = root ? this.#shadowScopes.get(root) : this.#documentScope;
    if (scope) this.#schedule(scope);
  };

  readonly #onLinkLoad = (event: Event) => {
    const target = event.target as Node | null;
    if (!(target instanceof HTMLLinkElement || target instanceof HTMLStyleElement)) return;
    // Its `@import`s have loaded too: a mirror made before them lacks their rules.
    this.#store.markDirty(target.sheet);
    const scope = this.#scopeOf(target.getRootNode());
    if (scope) this.#schedule(scope);
  };

  // ── Native dark themes ────────────────────────────────────────────────────

  #looksNative(canvasOnly = false): boolean {
    return this.#unthemed(() => pageLooksDark(this.#osDark(), canvasOnly));
  }

  /** Read the page's own styles, with every Sombre one disabled. Synchronous: nothing paints meanwhile. */
  #unthemed<T>(read: () => T): T {
    const root = document.documentElement;
    const previous = root.getAttribute(STATE_ATTR);
    const guardDisabled = this.#guard.disabled;
    root.setAttribute(STATE_ATTR, 'off');
    this.#store.setDisabled(true);
    this.#guard.disabled = true;
    try {
      return read();
    } finally {
      if (previous === null) root.removeAttribute(STATE_ATTR);
      else root.setAttribute(STATE_ATTR, previous);
      this.#store.setDisabled(!(this.#on && this.#ready));
      this.#guard.disabled = guardDisabled;
    }
  }

  /**
   * After `load`: some sites apply their dark theme from script, and some reset
   * the class or attribute Sombre used to switch theirs on.
   */
  #recheckNativeAfterLoad(): void {
    const check = () => {
      if (!this.#on) return;
      // While native, only the page canvas counts: a light overlay (consent wall) is not the site dropping its theme.
      const dark = this.#looksNative(this.native);
      if (!this.native && dark) {
        this.#setNative(true);
        this.#onNative(null);
      } else if (this.native && !dark) {
        if (this.#marker) applyMarker(this.#marker, false);
        this.#marker = null;
        this.#setNative(false);
      }
    };
    if (document.readyState === 'complete') check();
    else addEventListener('load', check, { once: true });
  }
}
