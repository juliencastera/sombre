import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, resolveEmbedded, type Settings } from '../../src/shared/settings.ts';

const settings = (patch: Partial<Settings> = {}): Settings => ({ ...DEFAULT_SETTINGS, ...patch });

describe('resolveEmbedded', () => {
  it('is off wherever the page is off, even for a site forced dark', () => {
    const s = settings({ mode: 'dark', sites: { 'blog.com': 'never', 'video.com': 'dark' } });
    expect(resolveEmbedded(s, 'video.com', 'blog.com', true)).toEqual({ on: false, reason: 'site-never' });
    expect(resolveEmbedded(s, 'maps.com', 'blog.com', true).on).toBe(false);
    expect(resolveEmbedded(s, 'maps.com', 'news.com', true).on).toBe(true);
  });

  it('is on in a page forced dark, without overriding the native theme of the embedded site', () => {
    const s = settings({ mode: 'light', sites: { 'blog.com': 'dark' } });
    const { on, reason } = resolveEmbedded(s, 'video.com', 'blog.com', false);
    expect(on).toBe(true);
    expect(reason).not.toBe('site-dark');
    expect(resolveEmbedded(s, 'blog.com', 'news.com', false).on).toBe(false);
  });

  it('keeps a never-site as it is inside a dark page', () => {
    const s = settings({ mode: 'dark', sites: { 'video.com': 'never' } });
    expect(resolveEmbedded(s, 'video.com', 'blog.com', true)).toEqual({ on: false, reason: 'site-never' });
  });
});
