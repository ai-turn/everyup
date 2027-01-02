import { afterEach, describe, expect, it, vi } from 'vitest';
import { markPressed, markZoomed, plotHint } from './zoomHint';

describe('the hint in the value box', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('says what a press gives and drops what was already done', () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => store.set(key, value) });
    const hints = () => [plotHint('logs'), plotHint('pin'), plotHint()];
    expect(hints()).toEqual(['누르면 로그로 갈 수 있고, 끌면 확대됩니다', '누르면 시각이 고정되고, 끌면 확대됩니다', '끌면 확대됩니다']);
    expect(plotHint('logs', false)).toBe('누르면 로그로 갈 수 있습니다');
    markZoomed();
    expect(hints()).toEqual(['누르면 로그로 갈 수 있습니다', '누르면 시각이 고정됩니다', undefined]);
    markPressed();
    expect(hints()).toEqual([undefined, undefined, undefined]);
  });
});
