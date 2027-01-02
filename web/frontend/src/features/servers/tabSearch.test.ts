import { describe, expect, it } from 'vitest';
import { tabSearch } from './tabSearch';

describe('server tab search', () => {
  it('restores what the tab was showing, under the range picked since', () => {
    expect(tabSearch('api', 'logs', '?app=orders&range=1h&level=error', { api: '?app=orders&q=cancel&errorsOnly=true&range=24h' })).toBe('app=orders&q=cancel&errorsOnly=true&range=1h');
    expect(tabSearch('api', 'overview', '', { api: '?q=cancel&range=24h' })).toBe('q=cancel');
  });

  it('never hands one tab the other tab\'s conditions, even under the same name', () => {
    expect(tabSearch('uptime', 'api', '?app=orders&q=cancel&page=2&status=5xx&range=24h', {})).toBe('range=24h');
  });

  it('shares the app or container between requests, logs and metrics and drops the previous one\'s conditions', () => {
    expect(tabSearch('logs', 'api', '?app=checkout&q=cancel', { logs: '?app=orders&level=error' })).toBe('app=checkout');
    expect(tabSearch('metrics', 'logs', '?container=shop%3Aapi&level=error&range=6h', { metrics: '?app=orders&metric=cpu' })).toBe('container=shop%3Aapi&range=6h');
    expect(tabSearch('metrics', 'api', '?app=checkout', { metrics: '?app=checkout&metric=cpu' })).toBe('app=checkout&metric=cpu');
    expect(tabSearch('api', 'logs', '', { api: '?app=orders&q=cancel' })).toBe('');
  });
});
