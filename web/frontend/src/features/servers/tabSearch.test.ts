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

  it('shares the app between requests and logs and drops the previous app\'s conditions', () => {
    expect(tabSearch('logs', 'api', '?app=checkout&q=cancel', { logs: '?app=orders&level=error' })).toBe('app=checkout');
    expect(tabSearch('metrics', 'api', '?app=checkout', {})).toBe('');
  });
});
