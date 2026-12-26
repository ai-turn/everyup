import { describe, expect, it } from 'vitest';
import type { UptimeMonitor } from '../../services/api';
import { advancedSummary, draftOf, EMPTY_DRAFT, inputOf, parseHeaders, validate, type MonitorDraft } from './monitorDraft';

const draft = (changes: Partial<MonitorDraft> = {}): MonitorDraft => ({ ...EMPTY_DRAFT, name: 'Probe', target: 'https://probe.example.com/health', ...changes });
const monitor = (changes: Partial<UptimeMonitor> = {}): UptimeMonitor => ({
  id: 'm1', name: 'Public API', serverId: 'server-1', type: 'http', isActive: true, url: 'https://api.example.com/health',
  method: 'GET', expectedStatus: 200, timeout: 5000, interval: 30, status: 'healthy', ...changes,
});

describe('validate', () => {
  it('accepts the defaults with a name and an http(s) URL', () => {
    expect(validate(draft())).toEqual({});
  });

  it('asks for a name, ignoring outer whitespace', () => {
    expect(validate(draft({ name: '   ' }))).toEqual({ name: '이름을 입력하세요' });
  });

  it('accepts only http and https URLs for HTTP monitors', () => {
    for (const target of ['not-a-url', 'ftp://files.example.com', 'https://', 'https://a b']) {
      expect(validate(draft({ target })).target, target).toBe('http:// 또는 https://로 시작하는 주소를 입력하세요');
    }
    expect(validate(draft({ target: ' HTTP://probe.example.com ' })).target).toBeUndefined();
  });

  it('keeps the interval an integer of at least 5 seconds and the timeout at least 0.1 seconds', () => {
    expect(validate(draft({ interval: '4', timeout: '0' }))).toEqual({ interval: '5초 이상의 정수를 입력하세요', timeout: '0.1초 이상으로 입력하세요' });
    expect(validate(draft({ interval: '', timeout: '' }))).toMatchObject({ interval: expect.any(String), timeout: expect.any(String) });
    expect(validate(draft({ interval: '5.5' })).interval).toBeDefined();
    expect(validate(draft({ interval: '5', timeout: '0.1' }))).toEqual({});
  });

  it('checks a TCP host and its port range instead of a URL', () => {
    const tcp = (changes: Partial<MonitorDraft>) => validate(draft({ type: 'tcp', target: 'db.example.com', port: '5432', ...changes }));
    expect(tcp({})).toEqual({});
    expect(tcp({ target: ' ' })).toEqual({ target: '호스트를 입력하세요' });
    // 포트는 고르거나 적어야 추가할 수 있다.
    expect(validate(draft({ type: 'tcp', target: '10.0.0.5' }))).toEqual({ port: '확인할 서비스를 고르거나 포트를 입력하세요' });
    expect(tcp({ port: '0' })).toEqual({ port: '1~65535 사이의 포트를 입력하세요' });
    expect(tcp({ port: '65536' })).toEqual({ port: '1~65535 사이의 포트를 입력하세요' });
    expect(tcp({ port: '65535' })).toEqual({});
  });

  it('asks a ping monitor for a host only', () => {
    expect(validate(draft({ type: 'icmp', target: 'router.example.com', port: '' }))).toEqual({});
  });

  it('checks the expected status and header lines of an HTTP monitor', () => {
    expect(validate(draft({ expectedStatus: '99' })).expectedStatus).toBe('100~599 사이의 상태 코드를 입력하세요');
    expect(validate(draft({ headers: 'Authorization Bearer x' })).headers).toBe('한 줄에 하나씩 "이름: 값" 형식으로 입력하세요');
  });

  it('keeps a heartbeat between 30 seconds and 31 days and skips the address checks', () => {
    const push = (changes: Partial<MonitorDraft>) => validate(draft({ type: 'push', target: '', interval: '', ...changes }));
    expect(push({ every: '1', everyUnit: 'day' })).toEqual({});
    expect(push({ every: '29', everyUnit: 'sec' }).every).toBe('30초에서 31일 사이로 입력하세요');
    expect(push({ every: '32', everyUnit: 'day' }).every).toBe('30초에서 31일 사이로 입력하세요');
    expect(push({ grace: '32', graceUnit: 'day' }).grace).toBe('0에서 31일 사이로 입력하세요');
  });
});

describe('parseHeaders', () => {
  it('reads one `name: value` per line and refuses a malformed line', () => {
    expect(parseHeaders('X-Key: a:b\n\n  Accept : json ')).toEqual({ 'X-Key': 'a:b', Accept: 'json' });
    expect(parseHeaders('')).toEqual({});
    expect(parseHeaders(': value')).toBeNull();
    expect(parseHeaders('Bad Name: x')).toBeNull();
  });
});

describe('inputOf', () => {
  it('sends the timeout in milliseconds, like the interval field shows seconds', () => {
    expect(inputOf(draft({ name: ' HTTP Probe ', interval: '60', timeout: '2.5' }))).toMatchObject({
      name: 'HTTP Probe', type: 'http', url: 'https://probe.example.com/health', interval: 60, timeout: 2500,
    });
  });

  it('sends a TCP host and port, and a ping monitor only its host', () => {
    expect(inputOf(draft({ type: 'tcp', target: ' db.example.com ', port: '5432' }))).toMatchObject({ type: 'tcp', host: 'db.example.com', port: 5432 });
    const ping = inputOf(draft({ type: 'icmp', target: 'router.example.com' }));
    expect(ping).toMatchObject({ type: 'icmp', host: 'router.example.com' });
    expect(ping).not.toHaveProperty('port');
    expect(ping).not.toHaveProperty('url');
  });

  it('sends a heartbeat period and grace in seconds without an address or timeout', () => {
    expect(inputOf(draft({ type: 'push', every: '2', everyUnit: 'hour', grace: '30', graceUnit: 'min' }))).toEqual({ name: 'Probe', type: 'push', interval: 7200, gracePeriod: 1800 });
  });

  it('drops the body for methods without one and the case flag without a keyword', () => {
    expect(inputOf(draft({ method: 'GET', body: '{}', keywordCaseSensitive: true }))).toMatchObject({ body: '', keyword: '', keywordCaseSensitive: false });
    expect(inputOf(draft({ method: 'POST', body: '{}', keyword: ' ok ', keywordCaseSensitive: true }))).toMatchObject({ body: '{}', keyword: 'ok', keywordCaseSensitive: true });
  });
});

describe('draftOf', () => {
  it('sends a masked credential header back as is, so the server keeps the stored value', () => {
    const edit = draftOf(monitor({ headers: { Authorization: '***' }, keyword: 'ok', keywordMode: 'contains' }));
    expect(advancedSummary(edit)).toBe('키워드 있어야 함, 헤더 1개');
    expect(inputOf(edit)).toMatchObject({ headers: { Authorization: '***' }, keyword: 'ok' });
  });

  it('round-trips an HTTP monitor and shows the timeout in seconds', () => {
    const edit = draftOf(monitor({ timeout: 2500, expectedStatus: 204 }));
    expect(edit).toMatchObject({ timeout: '2.5', expectedStatus: '204', interval: '30' });
    expect(inputOf(edit)).toMatchObject({ url: 'https://api.example.com/health', timeout: 2500, expectedStatus: 204 });
  });

  it('splits a heartbeat period into the largest whole unit', () => {
    expect(draftOf(monitor({ type: 'push', url: '', interval: 5400, gracePeriod: 86_400 }))).toMatchObject({ every: '90', everyUnit: 'min', grace: '1', graceUnit: 'day' });
  });
});
