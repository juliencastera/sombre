import { formatColor, parseColor } from '../shared/color/parse.ts';
import { rgbToOklch } from '../shared/color/oklab.ts';
import type { Rgba } from '../shared/color/types.ts';
import { fixTextColor } from './contrast-math.ts';
import { contrastTarget, ROLES, type Role } from './transform.ts';
import { absolutizeUrls, channelTwins, mirrorValue, rewriteValue, roleVariable, type RewriteOptions } from './value.ts';

export interface GenerateOptions extends RewriteOptions {
  /** Generated CSS for an `@import`ed sheet the page cannot read (cross-origin), or null if not loaded yet. */
  resolveImport?: (url: string) => string | null;
  /** Custom property standing for the dark version of a background image (see DarkIcons), or null to leave it. */
  icon?: (url: string) => string | null;
  /** Run `read` with every Sombre style off, to see the page's own computed values. */
  unthemed?: <T>(read: () => T) => T;
  /** A rule inverts its elements itself (`filter: invert(1)`, see DarkIcons.invertedBy). */
  inverts?: (selector: string) => void;
  /**
   * The sheet belongs to an SVG (a logo or an illustration exported with its `<style>`):
   * `ink` maps its paints with the `art` role, `keep` leaves them as drawn (see artMode).
   */
  art?: 'ink' | 'keep';
}

/** Paint properties of SVG artwork, whose colors are drawings rather than text. */
export const ART_PROPERTIES = new Set(['fill', 'stroke', 'stop-color', 'flood-color']);

/**
 * How to treat an SVG's own stylesheet. Artwork that paints white next to a vivid
 * color carries its own backdrop (white birds on lpo.fr's blue badge: white shapes
 * would not show on the white page otherwise), so its dark details sit on that
 * backdrop and every color stays as drawn. Otherwise its greys and black are ink
 * on the page, lifted like text.
 */
export function artMode(rules: CSSRuleList): 'ink' | 'keep' {
  let white = false;
  let vivid = false;
  for (const rule of rules) {
    if (!(rule instanceof CSSStyleRule)) continue;
    for (const property of ART_PROPERTIES) {
      const color = parseColor(rule.style.getPropertyValue(property));
      if (!color || color.a < 1) continue;
      const { l, c } = rgbToOklch(color);
      white ||= l > 0.97 && c < 0.02;
      vivid ||= c >= 0.06;
    }
  }
  return white && vivid ? 'keep' : 'ink';
}

/** A background image that is a single `url()`, with its URL, or an `image-set()` starting with one. */
const SINGLE_URL = /^(?:(?:-webkit-)?image-set\(\s*)?url\(\s*(['"]?)(.*?)\1\s*\)(?:[^,]*|\s[^)]*\))$/s;
const IMAGE_SET = /^(?:-webkit-)?image-set\(/;

/** The absolute URL of a background image, or null when it is not a single `url()`. */
function imageUrl(value: string, baseUrl: string | null | undefined): string | null {
  const url = SINGLE_URL.exec(value.trim())?.[2];
  if (!url) return null;
  if (url.startsWith('data:')) return url;
  try {
    return new URL(url, baseUrl ?? document.baseURI).href;
  } catch {
    return null;
  }
}

/** An image drawn through a mask: a shape (`url()`) or a variable, not a gradient that fades a surface's edges. */
const MASK_SHAPE = /^var\(|url\(/;
/**
 * Set on elements drawn through a mask, whose background color is their ink. The color often comes
 * from another rule than the mask, so dark colors carry both versions and pick one by this property.
 */
const MASK_FLAG = '--sombre-mask';
/** Registered so that it does not reach the element's children. */
export const MASK_PROPERTY = `@property ${MASK_FLAG}{syntax:"*";inherits:false}`;

/** The background color `surface`, or `ink` on a masked element. */
const surfaceOrInk = (surface: string, ink: string, important: string) =>
  `background-color:if(style(${MASK_FLAG}:1):${ink};else:${surface})${important};`;

const ROLE_BY_PROPERTY: Record<string, Role> = {
  color: 'fg',
  'caret-color': 'fg',
  'text-decoration-color': 'fg',
  'text-emphasis-color': 'fg',
  '-webkit-text-fill-color': 'fg',
  '-webkit-text-stroke-color': 'fg',
  // Focus rings are usually an accent color and must stay visible.
  'outline-color': 'fg',
  fill: 'fg',
  stroke: 'fg',
  'stop-color': 'fg',
  'flood-color': 'fg',
  'background-color': 'bg',
  'background-image': 'bg',
  'border-top-color': 'border',
  'border-right-color': 'border',
  'border-bottom-color': 'border',
  'border-left-color': 'border',
  'border-block-start-color': 'border',
  'border-block-end-color': 'border',
  'border-inline-start-color': 'border',
  'border-inline-end-color': 'border',
  'column-rule-color': 'border',
  'box-shadow': 'shadow',
  'text-shadow': 'shadow',
};

/**
 * Shorthands whose longhands read back empty when the shorthand uses `var()`
 * ("pending substitution"): the only way to see their colors is the shorthand.
 */
const VAR_SHORTHANDS: [string, Role][] = [
  ['background', 'bg'],
  ['border', 'border'],
  ['border-color', 'border'],
  ['border-top', 'border'],
  ['border-right', 'border'],
  ['border-bottom', 'border'],
  ['border-left', 'border'],
  ['border-block', 'border'],
  ['border-inline', 'border'],
  ['border-block-start', 'border'],
  ['border-block-end', 'border'],
  ['border-inline-start', 'border'],
  ['border-inline-end', 'border'],
  ['outline', 'fg'],
  ['text-decoration', 'fg'],
  ['column-rule', 'border'],
];

/**
 * Focus rings are a few pixels wide. A wider outline painted in the surface's
 * own color is a mat around the element (Instagram masks the corners of its
 * chat bubbles with a 10px outline in the row's background color).
 */
function outlineRole(style: CSSStyleDeclaration): Role {
  const width = /(?:^|\s)([\d.]+)(px|r?em)(?=\s|$)/.exec(
    style.getPropertyValue('outline-width') || style.getPropertyValue('outline'),
  );
  return width && parseFloat(width[1]!) * (width[2] === 'px' ? 1 : 16) >= 6 ? 'bg' : 'fg';
}

/** Whether the generator turns `property` into a dark declaration. */
export const isColorProperty = (property: string) => property in ROLE_BY_PROPERTY;

/**
 * Chevrons, check marks and arrows drawn with borders: a rotated corner is ink; the borders of a
 * box without a size are a triangle, light when it extends a light bubble.
 */
function borderRole(style: CSSStyleDeclaration): Role {
  if (/rotate/.test(style.getPropertyValue('transform')) || /\d/.test(style.getPropertyValue('rotate'))) return 'fg';
  return /^0(?:px)?$/.test(style.width) && /^0(?:px)?$/.test(style.height) ? 'invert' : 'border';
}

/** Blend modes that keep the darker of an element and its backdrop. */
const DARKENING_BLEND = /^(?:multiply|darken|color-burn)$/;
/** A selector whose last compound is a picture element, without a pseudo-element. */
const MEDIA_SUBJECT = /(?:^|[\s>+~])(?:img|picture|video|canvas|svg)(?![\w-])[^\s>+~]*$/i;

/** Whether every selector of a list styles a picture (`.card img`, `picture.photo`). */
export function selectsMedia(selectorText: string, subject = MEDIA_SUBJECT): boolean {
  return selectorText.split(',').every((selector) => subject.test(selector.trim()) && !selector.includes('::'));
}

/** The same for a canvas, which the page draws itself: Sombre ignores it. */
const CANVAS_SUBJECT = /(?:^|[\s>+~])canvas(?![\w-])[^\s>+~]*$/i;

/**
 * Transformed color declarations of a style block. `forceImportant` is used for
 * inline styles, which only `!important` stylesheet rules can override.
 * `media`: the block styles pictures. Product photos are often blended with
 * `multiply` or `darken` so their white background melts into a light card; once
 * the card is dark, the blend keeps the card's color almost everywhere and the
 * photo vanishes. It is shown as is instead, on its own white background.
 */
export function declarations(
  style: CSSStyleDeclaration,
  options: GenerateOptions,
  forceImportant = false,
  media = false,
): string {
  let out = '';
  let pendingShorthand = false;
  let text: { rewritten: string; important: string } | null = null;
  let background: Rgba | null = null;
  // A masked element's background color is the ink of an icon, not a surface.
  const mask = style.getPropertyValue('mask-image') || style.getPropertyValue('mask');
  const masked = MASK_SHAPE.test(mask);
  if (masked) out += `${MASK_FLAG}:1${forceImportant ? '!important' : ''};`;
  // The background of `background-clip: text` is what the letters are painted with.
  const letters = /\btext\b/.test(style.getPropertyValue('background-clip'));
  const borders = borderRole(style);
  for (let i = 0; i < style.length; i++) {
    const property = style[i]!;
    const value = style.getPropertyValue(property);
    const important = forceImportant || style.getPropertyPriority(property) ? '!important' : '';

    if (property.startsWith('--')) {
      for (const role of ROLES) {
        const rewritten = rewriteValue(value, role, options);
        if (rewritten !== null) out += `${roleVariable(role, property)}:${rewritten}${important};`;
      }
      out += channelTwins(property, value, ROLES, important);
      continue;
    }

    if (property === 'color-scheme') {
      // Form controls and system colors of a part the page keeps light (`normal` is how a frame stays see-through).
      if (value.includes('light')) out += `color-scheme:dark${important};`;
      continue;
    }

    if ((property === 'content' || property === 'list-style-image') && value.includes('url(')) {
      const url = options.icon && imageUrl(value, options.baseUrl);
      const variable = url && options.icon!(url);
      if (variable) out += `${property}:var(${variable},url(${JSON.stringify(url)}))${important};`;
      else if (url && !forceImportant) out += `${property}:url(${JSON.stringify(url)})${important};`;
      continue;
    }

    if (property === 'mix-blend-mode') {
      if (media && DARKENING_BLEND.test(value.trim())) out += `mix-blend-mode:normal${important};`;
      continue;
    }

    const art = options.art && ART_PROPERTIES.has(property);
    if (art && options.art === 'keep') continue;
    const role =
      (masked && property === 'background-color') || (letters && property.startsWith('background-'))
        ? 'fg'
        : art
          ? 'art'
          : property === 'outline-color'
            ? outlineRole(style)
            : ROLE_BY_PROPERTY[property] === 'border' && property.startsWith('border-')
              ? borders
              : ROLE_BY_PROPERTY[property];
    if (!role) continue;
    if (!value) {
      pendingShorthand = true;
      continue;
    }
    // Inline styles only get the declarations that change: theirs already win, ours add !important.
    if (property === 'background-image' && !value.includes('gradient') && !value.includes('var(')) {
      const url = options.icon && imageUrl(value, options.baseUrl);
      const variable = url && options.icon!(url);
      const kept = IMAGE_SET.test(value) ? mirrorValue(value, role, options) : `url(${JSON.stringify(url)})`;
      if (variable) out += `background-image:var(${variable},${kept})${important};`;
      else if (!forceImportant) out += `background-image:${mirrorValue(value, role, options)}${important};`;
      continue;
    }
    const rewritten = forceImportant ? rewriteValue(value, role, options) : mirrorValue(value, role, options);
    if (rewritten === null) continue;
    if (property === 'color') {
      // Emitted last, once the rule's own background is known (rule-level contrast pass).
      text = { rewritten, important };
      continue;
    }
    if (property === 'background-color' && role === 'bg') {
      background = parseColor(rewritten);
      const source = parseColor(value) ?? options.resolveColor?.(value) ?? null;
      if (value.includes('var(') || (source && source.a > 0.5 && rgbToOklch(source).l < 0.5)) {
        out += `background-color:${rewritten}${important};${surfaceOrInk(rewritten, mirrorValue(value, 'fg', options), important)}`;
        continue;
      }
    }
    out += `${property}:${rewritten}${important};`;
  }

  if (text) {
    let color = text.rewritten;
    const parsed = parseColor(color);
    if (parsed && parsed.a === 1 && background?.a === 1) {
      const fixed = fixTextColor(parsed, background, contrastTarget());
      if (fixed) color = formatColor({ ...fixed, a: 1 });
    }
    out += `color:${color}${text.important};`;
  }

  if (pendingShorthand) {
    for (const [shorthand, role] of VAR_SHORTHANDS) {
      const value = style.getPropertyValue(shorthand);
      if (!value.includes('var(')) continue;
      const rewritten = rewriteValue(value, shorthand === 'outline' ? outlineRole(style) : role, options);
      const important = forceImportant || style.getPropertyPriority(shorthand) ? '!important' : '';
      if (rewritten !== null) out += `${shorthand}:${rewritten}${important};`;
    }
  }
  return out;
}

/**
 * `background: linear-gradient(…, var(--x))` followed by a longhand (`background-repeat`)
 * leaves every other longhand unreadable in the CSSOM, and the shorthand too (Wikipedia's
 * sidebar fades). The page's computed result is mirrored instead, from the first element
 * the rule matches now.
 */
const pageBackgrounds = new Map<string, [image: string, color: string]>();

function computedBackground(style: CSSStyleDeclaration, selectorText: string, options: GenerateOptions): string {
  if (
    style.getPropertyValue('background') ||
    ![...style].includes('background-image') ||
    style.getPropertyValue('background-image')
  ) {
    return '';
  }
  for (const selector of selectorText.split(',')) {
    const pseudo = /::?(before|after)\s*$/i.exec(selector);
    let el: Element | null = null;
    try {
      el = document.querySelector(pseudo ? selector.slice(0, pseudo.index) : selector);
    } catch {
      // A selector querySelector rejects (:hover…).
    }
    if (!el) continue;
    // Read once, without our own styles: a second pass would darken the dark version.
    const key = `${selectorText}{${style.cssText}}`;
    let own = pageBackgrounds.get(key);
    if (!own) {
      const read = (): [string, string] => {
        const computed = getComputedStyle(el, pseudo && `::${pseudo[1]}`);
        return [computed.backgroundImage, computed.backgroundColor];
      };
      own = options.unthemed ? options.unthemed(read) : read();
      pageBackgrounds.set(key, own);
    }
    return `background-image:${mirrorValue(own[0], 'bg', options)};background-color:${mirrorValue(own[1], 'bg', options)};`;
  }
  return '';
}

function wrap(prelude: string, body: string): string {
  return body ? `${prelude}{${body}}` : '';
}

function importRule(rule: CSSImportRule, options: GenerateOptions): string {
  let body: string | null;
  try {
    body = rule.styleSheet ? generateRules(rule.styleSheet.cssRules, { ...options, baseUrl: rule.styleSheet.href }) : '';
  } catch {
    // Cross-origin import: its rules are only readable after the background fetched it.
    body = options.resolveImport?.(rule.styleSheet?.href ?? rule.href) ?? '';
  }
  if (rule.media.mediaText) body = wrap(`@media ${rule.media.mediaText}`, body);
  if (rule.supportsText) body = wrap(`@supports ${rule.supportsText}`, body);
  if (rule.layerName !== null) body = wrap(`@layer ${rule.layerName}`, body);
  return body;
}

/**
 * Animations override every normal declaration, so their light colors show through the mirrors
 * (skeleton loaders). A later `@keyframes` replaces the whole animation: the rest of it is copied.
 */
function keyframesRule(rule: CSSKeyframesRule, options: GenerateOptions): string {
  let colored = false;
  let out = '';
  for (const frame of rule.cssRules as unknown as Iterable<CSSKeyframeRule>) {
    const dark = declarations(frame.style, options);
    colored ||= dark !== '';
    const own = options.baseUrl ? absolutizeUrls(frame.style.cssText, options.baseUrl) : frame.style.cssText;
    out += `${frame.keyText}{${own}${dark}}`;
  }
  return colored ? `@keyframes ${CSS.escape(rule.name)}{${out}}` : '';
}

/** Prelude of a grouping at-rule without a dedicated CSSOM accessor (@container, @scope…). */
function prelude(rule: CSSRule): string {
  const text = rule.cssText;
  return text.slice(0, text.indexOf('{')).trim();
}

/**
 * Mirror a rule list, keeping only color declarations, transformed. The
 * structure (media, supports, layers, nesting, imports) is reproduced so every
 * mirrored rule applies exactly where the original does; selectors are kept as
 * is, so specificity is identical and our later sheet wins ties.
 */
export function generateRules(rules: CSSRuleList, options: GenerateOptions): string {
  let out = '';
  for (let i = 0; i < rules.length; i++) out += generateRule(rules[i]!, options);
  return out;
}

/** Mirror of one rule (see generateRules). */
export function generateRule(rule: CSSRule, options: GenerateOptions): string {
  if (rule instanceof CSSStyleRule) {
    const nested = rule.cssRules?.length ? generateRules(rule.cssRules, options) : '';
    if (selectsMedia(rule.selectorText, CANVAS_SUBJECT)) return wrap(rule.selectorText, nested);
    const invert = /invert\(\s*([\d.]*)(%?)/.exec(rule.style.getPropertyValue('filter'));
    if (invert && (invert[1] ? +invert[1] / (invert[2] ? 100 : 1) : 1) >= 0.5) options.inverts?.(rule.selectorText);
    const blend = rule.style.getPropertyValue('mix-blend-mode');
    const media = blend !== '' && selectsMedia(rule.selectorText);
    const out = wrap(
      rule.selectorText,
      declarations(rule.style, options, false, media) + computedBackground(rule.style, rule.selectorText, options) + nested,
    );
    // The same blend on the pictures' container (a product gallery) hides them just as well.
    if (media || !DARKENING_BLEND.test(blend.trim()) || rule.selectorText.includes('::')) return out;
    const important = rule.style.getPropertyPriority('mix-blend-mode') ? '!important' : '';
    return `${out}:is(${rule.selectorText}):has(img,picture,video,canvas){mix-blend-mode:normal${important}}`;
  }
  if (rule instanceof CSSMediaRule) return wrap(`@media ${rule.media.mediaText}`, generateRules(rule.cssRules, options));
  if (rule instanceof CSSSupportsRule) return wrap(`@supports ${rule.conditionText}`, generateRules(rule.cssRules, options));
  if (rule instanceof CSSLayerBlockRule) return wrap(`@layer ${rule.name}`, generateRules(rule.cssRules, options));
  if (rule instanceof CSSKeyframesRule) return keyframesRule(rule, options);
  if (rule instanceof CSSImportRule) return importRule(rule, options);
  if ('style' in rule && !('selectorText' in rule) && rule.constructor.name === 'CSSNestedDeclarations') {
    return declarations((rule as CSSRule & { style: CSSStyleDeclaration }).style, options);
  }
  if (rule instanceof CSSGroupingRule && /^@(?:container|scope|starting-style)\b/.test(rule.cssText)) {
    return wrap(prelude(rule), generateRules(rule.cssRules, options));
  }
  return '';
}
