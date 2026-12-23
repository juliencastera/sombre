import { AttributeStyles, STYLE_ATTRIBUTES } from './attributes.ts';
import { FIX_ATTRIBUTE, type FixHost } from './contrast.ts';
import type { GenerateOptions } from './generate.ts';
import type { MirrorStore } from './mirrors.ts';

export interface ScopeContext {
  store: MirrorStore;
  options: GenerateOptions;
  /** Shared sheet forcing shadow content dark until the engine is ready. */
  guard: CSSStyleSheet;
  /** Dark versions of icons, as custom properties on :root (inherited by shadow trees too). */
  icons: CSSStyleSheet;
  schedule(scope: Scope): void;
  /** Register open shadow roots found in `node`'s subtree (and `node` itself). */
  discoverShadowRoots(node: Node): void;
  /** Start contrast monitoring of the text under `node`. */
  watchText(node: Node): void;
  /** Base rules for the document scope (they depend on the contrast level). */
  baseRules(): string;
}

const SOURCE_SELECTOR = 'style,link';

function isStyleSource(node: Node): boolean {
  if (!(node instanceof Element)) return false;
  return node.matches(SOURCE_SELECTOR) || (node.firstElementChild !== null && node.querySelector(SOURCE_SELECTOR) !== null);
}

function sameSheets(a: readonly CSSStyleSheet[], b: readonly CSSStyleSheet[]): boolean {
  return a.length === b.length && a.every((sheet, i) => sheet === b[i]);
}

/**
 * A style scope: the document or one open shadow root. Stylesheets do not cross
 * shadow boundaries, so each scope adopts its own mirrors, after the page's.
 */
export class Scope implements FixHost {
  readonly root: Document | ShadowRoot;
  readonly #context: ScopeContext;
  readonly #attributes: AttributeStyles;
  /** Document-only defaults for pages that style nothing. */
  readonly #base: CSSStyleSheet | null;
  /** Two groups: the transitions held while fixes are suspended, then one rule per contrast fix (see ContrastPass). */
  readonly #fixes: CSSStyleSheet;
  readonly #fixKeys = new Map<string, string>();
  #started = false;

  constructor(root: Document | ShadowRoot, context: ScopeContext) {
    this.root = root;
    this.#context = context;
    this.#base = root instanceof Document ? context.store.create(context.baseRules()) : null;
    this.#attributes = new AttributeStyles(root, context.store.create(), context.store.create(), context.options, (rule) =>
      root instanceof Document ? context.store.wrap(rule) : rule,
    );
    this.#fixes = context.store.create(`@media not all{[${FIX_ATTRIBUTE}]{transition:none!important}}@media all{}`);
  }

  addFix(declaration: string): string {
    let key = this.#fixKeys.get(declaration);
    if (key) return key;
    key = /^color:#(\w+)$/.exec(declaration)?.[1] ?? `g${this.#fixKeys.size}`;
    this.#fixKeys.set(declaration, key);
    const group = this.#fixes.cssRules[1] as CSSMediaRule;
    group.insertRule(`[${FIX_ATTRIBUTE}="${key}"]{${declaration}!important}`, group.cssRules.length);
    return key;
  }

  suspendFixes(on: boolean): void {
    const [hold, fixes] = this.#fixes.cssRules as unknown as [CSSMediaRule, CSSMediaRule];
    if (on) hold.media.mediaText = 'all';
    fixes.media.mediaText = on ? 'not all' : 'all';
    if (on) return;
    // Computed with the fixes back, before transitions may run again.
    const host = this.root instanceof Document ? this.root.documentElement : this.root.host;
    void getComputedStyle(host).color;
    hold.media.mediaText = 'not all';
  }

  /** Sombre is on or off on this page. */
  setActive(on: boolean): void {
    this.#attributes.setActive(on);
  }

  /** Colors changed (contrast level): regenerate everything this scope owns. */
  reset(): void {
    this.#base?.replaceSync(this.#context.baseRules());
    this.#attributes.reset();
    if (this.#started) this.#attributes.scan(this.root);
  }

  /** The base rules changed alone (a frame learned its parent's scheme). */
  refreshBase(): void {
    this.#base?.replaceSync(this.#context.baseRules());
  }

  /** Adopt the pre-ready guard right away, before the page fills this shadow root. */
  adoptGuard(): void {
    const sheets = this.root.adoptedStyleSheets;
    if (!sheets.includes(this.#context.guard)) this.root.adoptedStyleSheets = [...sheets, this.#context.guard];
  }

  start(): void {
    if (this.#started) return;
    this.#started = true;
    this.#attributes.scan(this.root);
    this.#context.discoverShadowRoots(this.root);
    this.#context.watchText(this.root);
    new MutationObserver((records) => this.#onMutations(records)).observe(this.root, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: [...STYLE_ATTRIBUTES, 'rel', 'href', 'media', 'disabled'],
    });
    this.rebuild();
  }

  rebuild(): void {
    if (!this.#started) return;
    const { store, guard } = this.#context;
    const page = this.root.adoptedStyleSheets.filter((sheet) => !store.isOurs(sheet) && sheet !== guard);
    const ours: CSSStyleSheet[] = [];
    if (this.#base) ours.push(this.#base, this.#context.icons);
    ours.push(this.#attributes.sheet, this.#attributes.liveSheet);
    for (const source of [...this.root.styleSheets, ...page]) {
      const mirror = store.mirrorOf(source);
      if (mirror) ours.push(mirror);
    }
    for (const link of this.root.querySelectorAll<HTMLLinkElement>('link[rel~="stylesheet" i]')) {
      const early = link.sheet ? null : store.earlyMirrorOf(link);
      if (early) ours.push(early);
    }
    ours.push(this.#fixes);
    const hasGuard = this.root.adoptedStyleSheets.includes(guard);
    // Ours last: mirrors win every specificity tie against the page.
    const next = [...page, ...(hasGuard ? [guard] : []), ...ours];
    if (!sameSheets(this.root.adoptedStyleSheets, next)) this.root.adoptedStyleSheets = next;
  }

  #onMutations(records: MutationRecord[]): void {
    let dirty = false;
    for (const record of records) {
      if (record.type === 'attributes') {
        const target = record.target as Element;
        if (STYLE_ATTRIBUTES.includes(record.attributeName!)) this.#attributes.update(target);
        else if (target.localName === 'link' || target.localName === 'style') dirty = true;
      } else if (record.type === 'characterData') {
        if (record.target.parentNode?.nodeName === 'STYLE') dirty = true;
      } else {
        if (record.target.nodeName === 'STYLE') dirty = true;
        for (const node of record.addedNodes) {
          if (node instanceof Text) this.#context.watchText(node);
          if (!(node instanceof Element)) continue;
          this.#attributes.scan(node);
          this.#context.discoverShadowRoots(node);
          this.#context.watchText(node);
          if (isStyleSource(node)) {
            dirty = true;
            if (node instanceof HTMLLinkElement) this.#context.store.prefetch(node);
            else for (const link of node.querySelectorAll('link')) this.#context.store.prefetch(link);
          }
        }
        for (const node of record.removedNodes) if (isStyleSource(node)) dirty = true;
      }
    }
    if (dirty) this.#context.schedule(this);
  }
}
