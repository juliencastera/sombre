/** Global default (spec §7). `auto` follows the OS color scheme. */
export type Mode = 'auto' | 'dark' | 'light';

/**
 * Optional dark hours, which replace the global default while enabled: dark from
 * `from` to `to`, in minutes after local midnight; spans midnight when `from` > `to`.
 */
export interface Schedule {
  enabled: boolean;
  from: number;
  to: number;
}

/** Per-site exception. Absent = follow the global default. */
export type SiteState = 'dark' | 'never';

/** Global contrast floor (spec §3), replacing brightness/contrast/sepia sliders. */
export type ContrastLevel = 'soft' | 'standard' | 'high';

/** Tone of the dark surfaces: neutral, true black (OLED screens), a lighter grey, or warm sepia. */
export type Tone = 'neutral' | 'black' | 'gray' | 'sepia';
export const TONES: readonly Tone[] = ['neutral', 'black', 'gray', 'sepia'];

/** Minimum APCA |Lc| for body-size text at each level; large text gets 15 less. */
export const CONTRAST_TARGETS: Record<ContrastLevel, number> = { soft: 60, standard: 75, high: 90 };

export interface Settings {
  mode: Mode;
  /** Keyed by site key (hostname without `www.`); applies to subdomains too. */
  sites: Record<string, SiteState>;
  contrast: ContrastLevel;
  tone: Tone;
  /** Dim pictures, which glare on a dark page. */
  dimImages: boolean;
  /** Apply the shared, signed fix list on top of the user's own fixes. */
  sharedFixes: boolean;
  schedule: Schedule;
}

export const SETTINGS_KEY = 'sombre:settings';
/** Site keys detected as shipping their own dark theme. */
export const NATIVE_KEY = 'sombre:native';

/** A class or attribute that switches a site's own dark theme on (`html.dark`, `html[dark]`…). */
export interface NativeMarker {
  target: 'html' | 'body';
  kind: 'class' | 'attr';
  name: string;
  value: string;
}

export interface NativeVerdict {
  /** Detection time (epoch ms). */
  at: number;
  /** Present when Sombre switched the theme on itself; re-applied at document start. */
  marker?: NativeMarker;
}

export const DEFAULT_SETTINGS: Settings = {
  mode: 'auto',
  sites: {},
  contrast: 'standard',
  tone: 'neutral',
  dimImages: false,
  sharedFixes: true,
  schedule: { enabled: false, from: 20 * 60, to: 7 * 60 },
};

export type Reason =
  'site-dark' | 'site-never' | 'mode-dark' | 'mode-light' | 'auto-dark' | 'auto-light' | 'schedule-dark' | 'schedule-light';

export interface Effective {
  on: boolean;
  reason: Reason;
}

export function siteKey(hostname: string): string {
  return hostname
    .toLowerCase()
    .replace(/^www\./, '')
    .replace(/\.$/, '');
}

/** The most specific site key in `keys` covering `hostname` (exact host or a parent domain). */
export function findSiteKey(keys: Iterable<string>, hostname: string): string | undefined {
  const host = siteKey(hostname);
  let best: string | undefined;
  for (const key of keys) {
    if ((host === key || host.endsWith(`.${key}`)) && (!best || key.length > best.length)) best = key;
  }
  return best;
}

const DAY = 24 * 60;
const minutes = (date: Date) => date.getHours() * 60 + date.getMinutes();

/** Whether the schedule is dark at `date` (local time). */
export function inSchedule({ from, to }: Schedule, date = new Date()): boolean {
  const m = minutes(date);
  return from <= to ? m >= from && m < to : m >= from || m < to;
}

/** Milliseconds from `date` until the schedule next switches. */
export function nextSwitch({ from, to }: Schedule, date = new Date()): number {
  const elapsed = (date.getSeconds() * 1000 + date.getMilliseconds()) / 60_000;
  const wait = (target: number) => (((target - minutes(date) + DAY - 1) % DAY) + 1 - elapsed) * 60_000;
  return Math.min(wait(from), wait(to));
}

export function resolveEffective(settings: Settings, hostname: string, osDark: boolean, now = new Date()): Effective {
  const key = findSiteKey(Object.keys(settings.sites), hostname);
  const state = key ? settings.sites[key] : undefined;
  if (state === 'dark') return { on: true, reason: 'site-dark' };
  if (state === 'never') return { on: false, reason: 'site-never' };
  if (settings.schedule.enabled) {
    return inSchedule(settings.schedule, now) ? { on: true, reason: 'schedule-dark' } : { on: false, reason: 'schedule-light' };
  }
  if (settings.mode === 'dark') return { on: true, reason: 'mode-dark' };
  if (settings.mode === 'light') return { on: false, reason: 'mode-light' };
  return osDark ? { on: true, reason: 'auto-dark' } : { on: false, reason: 'auto-light' };
}

/**
 * State of a document of `hostname` embedded in a page of `pageHost`: it follows the page,
 * so that turning Sombre off on a site turns it off in everything the site embeds. In a
 * dark page, an embedded site the user never wants darkened still stays as it is.
 */
export function resolveEmbedded(
  settings: Settings,
  hostname: string,
  pageHost: string,
  osDark: boolean,
  now = new Date(),
): Effective {
  const page = resolveEffective(settings, pageHost, osDark, now);
  if (!page.on) return page;
  const own = resolveEffective(settings, hostname, osDark, now);
  // `site-dark` also means "do not defer to the site's native theme": that exception is each site's own.
  return own.on || own.reason === 'site-never' ? own : { on: true, reason: 'mode-dark' };
}

/** Whether the global default (ignoring site exceptions) is dark. */
export function defaultIsOn(settings: Settings, osDark: boolean): boolean {
  if (settings.schedule.enabled) return inSchedule(settings.schedule);
  return settings.mode === 'dark' || (settings.mode === 'auto' && osDark);
}

/**
 * New settings after the user flips the current site. Flipping back to what the
 * default would give removes the exception instead of stacking one.
 */
export function toggleSite(settings: Settings, hostname: string, osDark: boolean): Settings {
  const key = siteKey(hostname);
  const sites = { ...settings.sites };
  const target = !resolveEffective(settings, hostname, osDark).on;
  // Only this host's own exception is removed; a parent domain's exception keeps covering its other subdomains.
  delete sites[key];
  const next = { ...settings, sites };
  if (resolveEffective(next, hostname, osDark).on !== target) sites[key] = target ? 'dark' : 'never';
  return next;
}

/** Match patterns covering a site key and its subdomains, any scheme and port. */
export function sitePatterns(key: string): string[] {
  if (!/^[a-z0-9.-]+$/.test(key)) return [];
  return [`*://${key}/*`, `*://*.${key}/*`];
}

export function normalizeSettings(value: unknown): Settings {
  const raw = (value ?? {}) as Partial<Settings>;
  const mode = raw.mode === 'dark' || raw.mode === 'light' || raw.mode === 'auto' ? raw.mode : DEFAULT_SETTINGS.mode;
  const sites: Record<string, SiteState> = {};
  for (const [key, state] of Object.entries(raw.sites ?? {})) {
    if (state === 'dark' || state === 'never') sites[key] = state;
  }
  const contrast = raw.contrast && raw.contrast in CONTRAST_TARGETS ? raw.contrast : DEFAULT_SETTINGS.contrast;
  const sharedFixes = typeof raw.sharedFixes === 'boolean' ? raw.sharedFixes : DEFAULT_SETTINGS.sharedFixes;
  const minute = (value: unknown, fallback: number) =>
    Number.isInteger(value) && (value as number) >= 0 && (value as number) < DAY ? (value as number) : fallback;
  const schedule = {
    enabled: raw.schedule?.enabled === true,
    from: minute(raw.schedule?.from, DEFAULT_SETTINGS.schedule.from),
    to: minute(raw.schedule?.to, DEFAULT_SETTINGS.schedule.to),
  };
  const tone = TONES.includes(raw.tone!) ? raw.tone! : DEFAULT_SETTINGS.tone;
  const dimImages = raw.dimImages === true;
  return { mode, sites, contrast, tone, dimImages, sharedFixes, schedule };
}

export function normalizeNative(value: unknown): Record<string, NativeVerdict> {
  const out: Record<string, NativeVerdict> = {};
  for (const [key, verdict] of Object.entries((value ?? {}) as Record<string, unknown>)) {
    // M1 stored a bare timestamp.
    if (typeof verdict === 'number') out[key] = { at: verdict };
    else if (verdict && typeof verdict === 'object' && typeof (verdict as NativeVerdict).at === 'number') {
      out[key] = verdict as NativeVerdict;
    }
  }
  return out;
}
