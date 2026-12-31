import { afterEach, expect, test, vi } from 'vitest';
import { request } from './base';
import { ApiError, getErrorMessage } from '../../utils/errors';

// 응답하지 않는 서버: signal이 끊을 때까지 기다린다(브라우저 fetch와 같다).
const hang = (_url: RequestInfo | URL, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
  init?.signal?.addEventListener('abort', () => reject(init.signal!.reason));
});

afterEach(() => { vi.unstubAllGlobals(); });

test('a request with no answer ends as a timeout the screens can explain', async () => {
  vi.stubGlobal('fetch', vi.fn(hang));
  const error = await request('/servers', undefined, { timeoutMs: 20 }).catch((e: unknown) => e);
  expect(error).toBeInstanceOf(ApiError);
  expect((error as ApiError).code).toBe('TIMEOUT');
  expect(getErrorMessage(error)).toBe('EveryUp 서버의 응답이 늦습니다. 잠시 후 다시 시도하세요.');
});

test('a caller that cancels still sees its own abort, not a timeout', async () => {
  vi.stubGlobal('fetch', vi.fn(hang));
  const controller = new AbortController();
  const pending = request('/servers', { signal: controller.signal }, { timeoutMs: 1000 }).catch((e: unknown) => e);
  controller.abort();
  const error = await pending;
  expect(error).not.toBeInstanceOf(ApiError);
  expect((error as DOMException).name).toBe('AbortError');
});

test('caller headers add to the JSON content type instead of replacing it', async () => {
  const fetch = vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) => new Response(JSON.stringify({ success: true, data: 1 })));
  vi.stubGlobal('fetch', fetch);
  await request('/servers', { headers: { 'X-Test': '1' } });
  expect(fetch.mock.calls[0][1]).toMatchObject({ headers: { 'Content-Type': 'application/json', 'X-Test': '1' } });
});

test('the same read asked twice at once is sent once, and again after its answer or a write', async () => {
  const answers: (() => void)[] = [];
  const fetch = vi.fn((_url: RequestInfo | URL, _init?: RequestInit) => new Promise<Response>(resolve => {
    answers.push(() => resolve(new Response(JSON.stringify({ success: true, data: answers.length }))));
  }));
  vi.stubGlobal('fetch', fetch);
  const both = [request('/servers'), request('/servers')];
  expect(fetch).toHaveBeenCalledTimes(1);
  answers[0]();
  expect(await Promise.all(both)).toEqual([1, 1]);

  const before = request('/servers');
  const write = request('/servers/a', { method: 'DELETE' });
  const during = request('/servers');
  expect(fetch).toHaveBeenCalledTimes(4);
  answers[2]();
  await write;
  const after = request('/servers');
  expect(fetch).toHaveBeenCalledTimes(5);
  // 절전에서 깨어난 뒤처럼 시간 제한이 지난 요청에는 합치지 않는다.
  vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 15_000);
  const late = request('/servers');
  expect(fetch).toHaveBeenCalledTimes(6);
  vi.mocked(Date.now).mockRestore();
  answers.forEach(answer => answer());
  await Promise.all([before, during, after, late]);
});
