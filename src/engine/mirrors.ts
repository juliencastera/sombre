import { artMode, generateRule, generateRules, type GenerateOptions } from './generate.ts';
import { RemoteSheets } from './remote.ts';

interface Entry {
  sheet: CSSStyleSheet;
  css: string;
  /** Rule count at generation: a cheap change signal when no mutation event arrived. */
  count: number;
  dirty: boolean;
  /** Constructed-sheet epoch at generation (see `markConstructedDirty`). */
  epoch: number;
  /** Store generation at generation (see `invalidateAll`). */
  generation: number;
  media: string;
  /** Mirror of each rule, kept once the sheet has changed (CSS-in-JS adds rules one by one). */
  parts: Parts | null;
}

/** Rules whose mirror also depends on something else: an import's loading, the page's elements (computedBackground). */
const VOLATILE_RULE = /^@import|background[^;]*var\(/;

interface Parts {
  /** By source text. */
  known: Map<string, string>;
  /** By rule object, for rules nothing can be added to: serializing thousands of rules on every change is slow. */
  simple: Map<CSSRule, string>;
}

/** Rules whose content scripts edit in place (theme variables), so their text is read again. */
const EDITED_RULE = /:root|\bhtml\b|\bbody\b/;

const isSimple = (rule: CSSRule) => rule instanceof CSSStyleRule && !rule.cssRules.length && !EDITED_RULE.test(rule.selectorText);

/** Like generateRules, for a sheet that changes again and again: only rules not in `known` are generated. */
function regenerate(rules: CSSRuleList, options: GenerateOptions, previous: Parts | null): { css: string; parts: Parts } {
  const parts: Parts = { known: new Map(), simple: new Map() };
  let css = '';
  for (const rule of rules) {
    const same = previous?.simple.get(rule);
    if (same !== undefined) {
      css += same;
      parts.simple.set(rule, same);
      continue;
    }
    const source = rule.cssText;
    const part = previous?.known.get(source) ?? generateRule(rule, options);
    css += part;
    if (VOLATILE_RULE.test(source)) continue;
    if (isSimple(rule)) parts.simple.set(rule, part);
    else parts.known.set(source, part);
  }
  return { css, parts };
}

/**
 * Owns every stylesheet Sombre creates. Each page stylesheet gets its own
 * mirror, so a change (a CSS-in-JS insertRule) regenerates only that mirror,
 * and a source shared by many shadow roots (Lit) shares one mirror too.
 */
export class MirrorStore {
  readonly #entries = new WeakMap<CSSStyleSheet, Entry>();
  readonly #ours = new WeakSet<CSSStyleSheet>();
  readonly #all = new Set<WeakRef<CSSStyleSheet>>();
  /** Mirrors generated from fetched text for <link>s the browser has not applied yet. */
  readonly #early = new Map<string, CSSStyleSheet>();
  readonly #options: GenerateOptions;
  readonly #remote: RemoteSheets;
  #disabled = true;
  /** Selector list of elements Sombre must leave untouched (`ignore` fixes), or null. */
  #scopeLimit: string | null = null;
  #epoch = 0;
  #generation = 0;

  constructor(options: GenerateOptions, onRemoteLoaded: () => void) {
    this.#remote = new RemoteSheets(options, () => {
      // Cross-origin mirrors were generated empty while their text was in flight.
      this.#epoch++;
      onRemoteLoaded();
    });
    this.#options = { ...options, resolveImport: (url) => this.#remote.get(url) };
  }

  /**
   * Leave elements matching `limit` (and their content) untouched: every
   * generated rule is wrapped in `@scope to (limit)`, whose lower boundary
   * excludes them. Regenerates everything.
   */
  setScopeLimit(limit: string | null): void {
    if (limit === this.#scopeLimit) return;
    this.#scopeLimit = limit;
    this.invalidateAll();
  }

  wrap(css: string): string {
    // An explicit root: without one, Chrome finds no scoping root for adopted sheets.
    return css && this.#scopeLimit ? `@scope (:root) to (${this.#scopeLimit}){${css}}` : css;
  }

  /** A new Sombre-owned sheet, enabled or disabled like all the others. */
  create(css = ''): CSSStyleSheet {
    // Prints keep the page's own colors.
    const sheet = new CSSStyleSheet({ media: 'screen' });
    if (css) sheet.replaceSync(css);
    sheet.disabled = this.#disabled;
    this.#ours.add(sheet);
    this.#all.add(new WeakRef(sheet));
    return sheet;
  }

  seedRemote(sheets: Record<string, string>): void {
    this.#remote.seed(sheets);
  }

  remoteSnapshot(): Record<string, string> {
    return this.#remote.snapshot();
  }

  isOurs(sheet: CSSStyleSheet): boolean {
    return this.#ours.has(sheet);
  }

  /** Enable or disable every Sombre sheet at once (same task: one style recalc). */
  setDisabled(disabled: boolean): void {
    this.#disabled = disabled;
    for (const ref of this.#all) {
      const sheet = ref.deref();
      if (sheet) sheet.disabled = disabled;
      else this.#all.delete(ref);
    }
  }

  markDirty(source: CSSStyleSheet | null | undefined): void {
    const entry = source && this.#entries.get(source);
    if (entry) entry.dirty = true;
  }

  /** A constructed sheet changed but its owner is unknown: regenerate constructed and remote mirrors. */
  markConstructedDirty(): void {
    this.#epoch++;
  }

  /** Every mirror must be regenerated (the contrast level changed). */
  invalidateAll(): void {
    this.#generation++;
    this.#remote.reset();
    this.#early.clear();
  }

  /**
   * Start fetching a stylesheet as soon as its <link> appears, in parallel with
   * the browser, so its mirror can be in place before the sheet applies.
   */
  prefetch(link: HTMLLinkElement): void {
    if (/\bstylesheet\b/i.test(link.rel) && link.href && !link.sheet) this.#remote.get(link.href);
  }

  /**
   * Mirror of a <link> still loading, generated from its fetched text: adopted
   * ahead of time, it is already there in the frame where the page sheet first
   * applies, so late stylesheets (consent walls, lazy chunks) never flash.
   */
  earlyMirrorOf(link: HTMLLinkElement): CSSStyleSheet | null {
    if (!link.href || link.disabled || link.sheet) return null;
    const css = this.#remote.get(link.href);
    if (!css) return null;
    const media = link.media && link.media !== 'all' ? link.media : '';
    const key = `${media}|${link.href}`;
    let sheet = this.#early.get(key);
    if (!sheet) {
      sheet = this.create(this.wrap(media ? `@media ${media}{${css}}` : css));
      this.#early.set(key, sheet);
    }
    return sheet;
  }

  settled(): Promise<void> {
    return this.#remote.settled();
  }

  /** Replace a mirror's content; rules added at the end are inserted without parsing the others again. */
  #write(sheet: CSSStyleSheet, previous: string, css: string): void {
    if (!previous || !css.startsWith(previous)) {
      sheet.replaceSync(css);
      return;
    }
    const added = new CSSStyleSheet();
    added.replaceSync(css.slice(previous.length));
    for (const rule of added.cssRules) sheet.insertRule(rule.cssText, sheet.cssRules.length);
  }

  /** The up-to-date mirror of `source`, or null when it has no color rules. */
  mirrorOf(source: CSSStyleSheet): CSSStyleSheet | null {
    if (source.disabled) return null;
    const entry = this.#entries.get(source);
    let rules: CSSRuleList | null = null;
    try {
      rules = source.cssRules;
    } catch {
      // Cross-origin: generated from text fetched by the background.
    }
    const constructed = !source.ownerNode && !source.href;
    const count = rules?.length ?? -1;
    const media = source.media?.mediaText ?? '';
    const fresh =
      entry &&
      !entry.dirty &&
      entry.count === count &&
      entry.media === media &&
      entry.generation === this.#generation &&
      (!(constructed || !rules) || entry.epoch === this.#epoch);
    if (fresh) return entry.css ? entry.sheet : null;

    let css = '';
    let parts: Entry['parts'] = null;
    if (rules) {
      const svg = source.ownerNode instanceof SVGStyleElement;
      const options = { ...this.#options, baseUrl: source.href, art: svg ? artMode(rules) : undefined };
      // An SVG's rules depend on each other (artMode): always generated together.
      if (entry && !svg && entry.generation === this.#generation) ({ css, parts } = regenerate(rules, options, entry.parts));
      else css = generateRules(rules, options);
    } else if (source.href) css = this.#remote.get(source.href) ?? '';
    if (media && css) css = `@media ${media}{${css}}`;
    // Fixes target the document; a :root scope would match nothing inside shadow trees.
    if (!(source.ownerNode?.getRootNode() instanceof ShadowRoot)) css = this.wrap(css);

    const sheet = entry?.sheet ?? this.create();
    if (entry?.css !== css) this.#write(sheet, entry?.css ?? '', css);
    this.#entries.set(source, {
      sheet,
      css,
      count,
      dirty: false,
      epoch: this.#epoch,
      generation: this.#generation,
      media,
      parts,
    });
    return css ? sheet : null;
  }
}
