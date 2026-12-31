import type { LogEntry } from '../../services/api';

/** 펼친 로그의 값 하나. 요청에서 온 것과 로그 속성에서 온 것을 같은 모양으로 다룬다. */
export interface LogField {
  /** 같은 묶음의 로그끼리 견주는 이름. 정해진 값은 FIELD_LABEL의 키, 나머지는 속성 이름이다. */
  key: string;
  value: string;
  /** 이 값으로 로그를 거를 속성. 요청에서만 온 값에는 없다. */
  filter?: { key: string; value: string };
}

/** 정해진 값의 이름과 순서. 여기 없는 속성은 원래 이름으로 그 뒤에 온다. */
export const FIELD_LABEL: Record<string, string> = {
  request: '요청', endpoint: 'Endpoint', path: '경로', status: '상태 코드', server: '서버 주소', errorType: '오류 유형', errorMessage: '오류 메시지',
};
const FIXED = Object.keys(FIELD_LABEL);

const METHOD = ['http.request.method', 'http.method'];
const ROUTE = ['http.route', 'url.path'];
const STATUS = ['http.response.status_code', 'http.status_code'];
const ERROR_TYPE = ['error.type', 'exception.type'];
export const STACK = 'exception.stacktrace';

/** 앱의 모든 로그에서 같은 값. 원본 JSON에서만 보인다. */
const APP_WIDE = /^(service|deployment|telemetry|everyup)\.|^log\.source$/;

/** 비어 있지 않은 단일 값만. 배열과 객체는 원본 JSON에 남는다. */
function attributesOf(log: LogEntry): Map<string, string> {
  const attributes = log.metadata?.attributes;
  if (!attributes || typeof attributes !== 'object') return new Map();
  return new Map(Object.entries(attributes)
    .filter(([, value]) => ['string', 'number', 'boolean'].includes(typeof value) && String(value).trim() !== '')
    .map(([key, value]) => [key, String(value)]));
}

export interface LogRequest { method?: string; endpoint?: string; path?: string; status?: string }

/** 로그가 남은 API 요청. 트레이스로 연결된 요청이 먼저이고, 없으면 로그 속성이다. */
export function logRequest(log: LogEntry, attributes = attributesOf(log)): LogRequest | undefined {
  const linked = log.linkedRequest;
  if (linked) return { method: linked.method, endpoint: linked.pathTemplate || linked.path, path: linked.path, status: String(linked.statusCode) };
  const pick = (keys: string[]) => attributes.get(keys.find(key => attributes.has(key)) ?? '');
  const endpoint = pick(ROUTE), status = pick(STATUS);
  return endpoint || status ? { method: pick(METHOD), endpoint, path: attributes.get('url.path'), status } : undefined;
}

const withMethod = (method: string | undefined, path: string) => method ? `${method.toUpperCase()} ${path}` : path;
const endpointText = ({ method, endpoint }: LogRequest) => endpoint && withMethod(method, endpoint);

/** 펼친 자리에 보일 값. 정해진 값이 먼저이고 나머지 속성이 받은 순서로 온다. */
export function logFields(log: LogEntry): LogField[] {
  const attributes = attributesOf(log);
  const fields: LogField[] = [];
  /** 값을 보이고, 같은 값을 담은 속성은 다시 보이지 않게 뺀다. 값이 다른 속성은 남아 원래 이름으로 보인다. */
  const show = (key: string, value: string | undefined, sources: string[], raw = value) => {
    const same = sources.filter(source => raw !== undefined && attributes.get(source) === raw);
    same.forEach(source => attributes.delete(source));
    if (value !== undefined) fields.push({ key, value, filter: same.length ? { key: same[0], value: raw! } : undefined });
  };

  const request = logRequest(log, attributes);
  if (request) {
    show('endpoint', endpointText(request), ROUTE, request.endpoint);
    if (request.path !== request.endpoint) show('path', request.path, ['url.path']);
    // Endpoint 앞에 붙은 메서드다. 따로 보이지 않는다.
    for (const key of METHOD) if (request.endpoint && attributes.get(key)?.toUpperCase() === request.method?.toUpperCase()) attributes.delete(key);
    show('status', request.status, STATUS);
  }

  const address = attributes.get('server.address'), port = attributes.get('server.port');
  if (address) {
    show('server', port && !address.endsWith(`:${port}`) ? `${address}:${port}` : address, ['server.address'], address);
    attributes.delete('server.port');
  }
  show('errorType', attributes.get('error.type') ?? attributes.get('exception.type'), ERROR_TYPE);
  const detail = attributes.get('exception.message');
  if (detail && log.message.includes(detail.trim())) attributes.delete('exception.message');
  else show('errorMessage', detail, ['exception.message']);
  // 컨테이너의 출력은 메시지가 스택 트레이스까지 담기도 한다.
  const stack = attributes.get(STACK);
  if (stack && log.message.includes(stack.trim())) attributes.delete(STACK);

  for (const [key, value] of attributes) if (!APP_WIDE.test(key)) fields.push({ key, value, filter: { key, value } });
  return fields;
}

/** 코드 상자로 보일 값인가: 스택 트레이스이거나 줄이 나뉜 값. */
const isBlock = (field: LogField) => field.key === STACK || /\n/.test(field.value.trim());

/** 값이 다른 속성을 표의 열로 둘 수. 나머지는 원본 JSON이 보인다. */
const COLUMNS = 4;

/**
 * 반복된 로그의 값을 모두 같은 것과 하나라도 다른 것으로 가른다. 로그 한 건은 모두 같은 값이다.
 * 여러 줄인 값은 표에 들어가지 않으므로, 로그마다 다르면 그 값을 가진 첫 로그의 것을 시각과 함께 둔다.
 */
export function compareLogs(logs: LogEntry[]) {
  const rows = logs.map(log => ({ log, fields: new Map(logFields(log).map(field => [field.key, field])) }));
  // Endpoint가 로그마다 다르면 Endpoint와 경로를 메서드와 실제 경로 하나로 합친다. 두 열로 두면 같은 경로가 나란히 나온다.
  if (new Set(rows.map(row => row.fields.get('endpoint')?.value)).size > 1) for (const { log, fields } of rows) {
    const endpoint = fields.get('endpoint'), path = fields.get('path');
    const request = path ? { ...path, value: withMethod(logRequest(log)?.method, path.value) } : endpoint;
    fields.delete('endpoint');
    fields.delete('path');
    if (request) fields.set('request', { ...request, key: 'request' });
  }
  const rank = (key: string) => (FIXED.indexOf(key) + 1) || FIXED.length + 1;
  const keys = [...new Set(rows.flatMap(row => [...row.fields.keys()]))].sort((a, b) => rank(a) - rank(b));
  const shared: LogField[] = [], columns: string[] = [];
  const blocks: { field: LogField; at?: string }[] = [];
  for (const key of keys) {
    const values = rows.flatMap(row => row.fields.get(key) ?? []);
    const same = values.length === rows.length && values.every(field => field.value === values[0].value);
    // 어느 한 로그에서 속성으로 왔으면 그 속성으로 거를 수 있다.
    const field = { ...values[0], filter: values.find(value => value.filter)?.filter };
    if (values.some(isBlock)) blocks.push({ field, at: same ? undefined : rows.find(row => row.fields.has(key))!.log.createdAt });
    else if (same) shared.push(field);
    else columns.push(key);
  }
  const manyTraces = new Set(logs.flatMap(log => log.traceId || [])).size > 1;
  const contents = logs.map(log => JSON.stringify(log.metadata));
  const hasRaw = logs.some(log => log.metadata && Object.keys(log.metadata).length > 0);
  return {
    shared, blocks, rows, manyTraces,
    columns: columns.slice(0, COLUMNS),
    hasTable: columns.length > 0 || manyTraces,
    /** 원본 JSON 하나. 내용이 모두 같으면 한 건, 다르면 시각을 붙인 배열이다. */
    raw: !hasRaw ? undefined
      : contents.every(content => content === contents[0]) ? logs[0].metadata
        : logs.map(log => ({ time: log.createdAt, ...log.metadata })),
  };
}

/** 목록의 행에 보일 요청: Endpoint, 상태 코드, 트레이스. 반복된 로그에서 서로 다른 Endpoint는 수로, 서로 다른 상태 코드는 비운다. */
export function rowRequest(logs: LogEntry[]) {
  const requests = logs.flatMap(log => logRequest(log) ?? []);
  const endpoints = [...new Set(requests.flatMap(request => endpointText(request) ?? []))];
  const statuses = [...new Set(requests.flatMap(request => request.status ?? []))];
  return {
    endpoint: endpoints.length === 1 ? endpoints[0] : undefined,
    endpointCount: endpoints.length,
    status: statuses.length === 1 ? statuses[0] : undefined,
    traceId: logs.find(log => log.traceId)?.traceId,
  };
}
