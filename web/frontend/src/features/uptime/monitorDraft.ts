import type { UptimeKeywordMode, UptimeMonitor, UptimeMonitorInput, UptimeMonitorType } from '../../services/api';
import { splitSeconds, UNIT_SECONDS, type TimeUnit } from './monitorKind';

// 업타임 모니터 추가·수정 대화 상자의 입력값(draft)과 그 검증, 저장 형태 변환. 화면 없이 단위 테스트한다(monitorDraft.test.ts).

export type MonitorDraft = {
  name: string;
  type: UptimeMonitorType;
  target: string;
  port: string;
  /** HTTP만. 이 코드가 아니면 실패다(기본 200). */
  expectedStatus: string;
  interval: string;
  /** 초. API는 ms라 저장할 때 바꾼다 — 주기와 같은 단위로 보여 주려고. */
  timeout: string;
  // 아래는 HTTP의 "고급" 영역이다.
  method: string;
  /** 한 줄에 `이름: 값` 하나. */
  headers: string;
  body: string;
  keyword: string;
  keywordMode: UptimeKeywordMode;
  keywordCaseSensitive: boolean;
  /** 하트비트만. 작업 주기는 하루·한 시간 단위가 흔해 단위를 고른다. */
  every: string;
  everyUnit: TimeUnit;
  grace: string;
  graceUnit: TimeUnit;
};

export const EMPTY_DRAFT: MonitorDraft = {
  name: '', type: 'http', target: '', port: '', expectedStatus: '200', interval: '30', timeout: '5',
  method: 'GET', headers: '', body: '', keyword: '', keywordMode: 'contains', keywordCaseSensitive: false,
  every: '1', everyUnit: 'day', grace: '30', graceUnit: 'min',
};

const MAX_PUSH_WAIT = 31 * 86_400;
const toSeconds = (amount: string, unit: TimeUnit) => Number(amount) * UNIT_SECONDS[unit];

export const BODY_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

const formatHeaders = (headers?: Record<string, string>) => Object.entries(headers ?? {}).map(([name, value]) => `${name}: ${value}`).join('\n');

/** `이름: 값` 줄을 헤더로. 형식이 틀린 줄이 있으면 null. */
export function parseHeaders(text: string): Record<string, string> | null {
  const headers: Record<string, string> = {};
  for (const line of text.split('\n').map(row => row.trim()).filter(Boolean)) {
    const colon = line.indexOf(':');
    const name = line.slice(0, colon).trim();
    if (colon < 1 || !/^[!#$%&'*+.^_`|~\w-]+$/.test(name)) return null;
    headers[name] = line.slice(colon + 1).trim();
  }
  return headers;
}

/** 접힌 "고급" 옆에 기본값과 다른 설정만 보여 준다. */
export function advancedSummary(draft: MonitorDraft): string {
  const headerCount = Object.keys(parseHeaders(draft.headers) ?? {}).length;
  return [
    draft.keyword.trim() && `키워드 ${draft.keywordMode === 'absent' ? '없어야 함' : '있어야 함'}`,
    draft.method !== 'GET' && draft.method,
    headerCount > 0 && `헤더 ${headerCount}개`,
  ].filter(Boolean).join(', ');
}

export type DraftErrors = Partial<Record<keyof MonitorDraft, string>>;

const isInteger = (value: string, min: number, max = Infinity) => /^\d+$/.test(value.trim()) && Number(value) >= min && Number(value) <= max;

// 브라우저 기본 검증(말풍선) 대신 입력 아래에 오류를 둔다(폼은 noValidate, UI/UX 점검 A5). 조건은 이전 required·min·max·pattern과 같다.
export function validate(draft: MonitorDraft): DraftErrors {
  const errors: DraftErrors = {};
  if (!draft.name.trim()) errors.name = '이름을 입력하세요';
  if (draft.type === 'push') {
    const every = toSeconds(draft.every, draft.everyUnit);
    if (!isInteger(draft.every, 1) || every < 30 || every > MAX_PUSH_WAIT) errors.every = '30초에서 31일 사이로 입력하세요';
    if (!isInteger(draft.grace, 0) || toSeconds(draft.grace, draft.graceUnit) > MAX_PUSH_WAIT) errors.grace = '0에서 31일 사이로 입력하세요';
    return errors;
  }
  if (draft.type === 'http') {
    if (!/^https?:\/\/\S+$/i.test(draft.target.trim())) errors.target = 'http:// 또는 https://로 시작하는 주소를 입력하세요';
    if (!isInteger(draft.expectedStatus, 100, 599)) errors.expectedStatus = '100~599 사이의 상태 코드를 입력하세요';
    if (!parseHeaders(draft.headers)) errors.headers = '한 줄에 하나씩 "이름: 값" 형식으로 입력하세요';
  } else {
    if (!draft.target.trim()) errors.target = '호스트를 입력하세요';
    if (draft.type === 'tcp' && !draft.port.trim()) errors.port = '확인할 서비스를 고르거나 포트를 입력하세요';
    else if (draft.type === 'tcp' && !isInteger(draft.port, 1, 65535)) errors.port = '1~65535 사이의 포트를 입력하세요';
  }
  if (!isInteger(draft.interval, 5)) errors.interval = '5초 이상의 정수를 입력하세요';
  if (!(Number(draft.timeout) >= 0.1)) errors.timeout = '0.1초 이상으로 입력하세요';
  return errors;
}

export const FIELD_ORDER: (keyof MonitorDraft)[] = ['name', 'target', 'port', 'expectedStatus', 'interval', 'timeout', 'headers', 'every', 'grace'];

export function draftOf(monitor: UptimeMonitor): MonitorDraft {
  const every = splitSeconds(monitor.interval);
  const grace = monitor.gracePeriod ? splitSeconds(monitor.gracePeriod) : { amount: 0, unit: 'min' as const };
  return {
    name: monitor.name,
    type: monitor.type,
    target: monitor.url,
    port: String(monitor.port ?? ''),
    expectedStatus: String(monitor.expectedStatus || 200),
    interval: String(monitor.interval),
    timeout: String(monitor.timeout / 1000),
    method: monitor.method || 'GET',
    headers: formatHeaders(monitor.headers),
    body: monitor.body ?? '',
    keyword: monitor.keyword ?? '',
    keywordMode: monitor.keywordMode ?? 'contains',
    keywordCaseSensitive: monitor.keywordCaseSensitive ?? false,
    every: String(every.amount), everyUnit: every.unit,
    grace: String(grace.amount), graceUnit: grace.unit,
  };
}

/** 저장할 값. 하트비트는 주소·타임아웃이 없고 주기·유예를 초로 보낸다. */
export function inputOf(draft: MonitorDraft): UptimeMonitorInput {
  const base = { name: draft.name.trim(), type: draft.type };
  if (draft.type === 'push') return { ...base, interval: toSeconds(draft.every, draft.everyUnit), gracePeriod: toSeconds(draft.grace, draft.graceUnit) };
  const keyword = draft.keyword.trim();
  return {
    ...base,
    ...(draft.type === 'http' ? {
      url: draft.target.trim(),
      expectedStatus: Number(draft.expectedStatus),
      method: draft.method,
      headers: parseHeaders(draft.headers) ?? {},
      body: BODY_METHODS.has(draft.method) ? draft.body : '',
      keyword,
      keywordMode: draft.keywordMode,
      keywordCaseSensitive: Boolean(keyword) && draft.keywordCaseSensitive,
    } : draft.type === 'tcp'
      ? { host: draft.target.trim(), port: Number(draft.port) }
      : { host: draft.target.trim() }),
    interval: Number(draft.interval),
    timeout: Math.round(Number(draft.timeout) * 1000),
  };
}
