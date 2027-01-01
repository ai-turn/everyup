import type { DatabaseQuery } from '../../services/api';

const AGGREGATE = /\b(?:count|sum|avg|min|max)\s*\(|\bgroup\s+by\b|\bdistinct\b/i;
const CONDITION_END = /\b(?:group\s+by|order\s+by|limit|offset|fetch|having|union|for\s+update|for\s+share)\b/i;
const COLUMN = /(?:["`[]?\w+["`\]]?\s*\.\s*)?["`[]?([a-z_]\w*)["`\]]?\s*(?:=|<>|!=|<=?|>=?|\bin\b|\blike\b|\bilike\b|\bbetween\b|\bis\b)/gi;

/** WHERE 조건의 열이 하나로 정해지면 그 이름. 조인이나 하위 쿼리가 있으면 어느 표의 조건인지 모른다. */
function conditionColumn(text: string): string | undefined {
  if (/\bjoin\b/i.test(text) || (text.match(/\bselect\b/gi)?.length ?? 0) > 1) return undefined;
  const condition = text.split(/\bwhere\b/i)[1]?.split(CONDITION_END)[0] ?? '';
  const columns = new Set([...condition.matchAll(COLUMN)].map(([, name]) => name));
  return columns.size === 1 && !/[\w"]\s*\(/.test(condition) ? [...columns][0] : undefined;
}

/**
 * 인덱스를 확인해 볼 쿼리에만 붙이는 안내. 틀린 안내는 없는 것보다 나쁘므로 좁게 잡는다: 조건이 있는 조회이고, 평균 100ms 이상이고,
 * 읽은 양이 반환한 행보다 분명히 많고(행은 1,000개 이상이면서 100배 이상, 바이트는 8MB 이상이면서 100행 이하), 많이 읽는 것이 당연한 집계가 아니다.
 */
export function indexHint({ text, avgMs, rowsExaminedPerCall: examined, rowsReturnedPerCall: returned, bytesReadPerCall: bytes }: Pick<DatabaseQuery, 'text' | 'avgMs' | 'rowsExaminedPerCall' | 'rowsReturnedPerCall' | 'bytesReadPerCall'>): string | null {
  // MongoDB의 쿼리는 {"find": "orders", "filter": {…}} 모양이다.
  const find = /^\{"find":/.test(text) && /"filter":\{"/.test(text);
  const lookup = find || (/^\s*select\b/i.test(text) && /\bwhere\b/i.test(text) && !AGGREGATE.test(text));
  if (!lookup || avgMs < 100 || returned === undefined) return null;
  const wasteful = (bytes !== undefined && bytes >= 8 * 1024 ** 2 && returned <= 100) || (examined !== undefined && examined >= 1000 && examined >= 100 * returned);
  return wasteful ? `읽은 양에 비해 반환한 ${find ? '문서가' : '행이'} 적습니다. ${find ? 'filter의 필드' : conditionColumn(text) ?? 'WHERE 조건의 열'}에 인덱스가 있는지 확인하세요.` : null;
}

const KEYWORDS = /('(?:[^']|'')*'|"[^"]*"|`[^`]*`)|\b(SELECT|FROM|WHERE|AND|OR|NOT|IN|IS|NULL|LIKE|BETWEEN|ORDER\s+BY|GROUP\s+BY|HAVING|LIMIT|OFFSET|UPDATE|SET|INSERT\s+INTO|VALUES|DELETE|FOR\s+UPDATE|RETURNING|AS|DESC|ASC|(?:LEFT\s+|RIGHT\s+|INNER\s+|CROSS\s+)?(?:OUTER\s+)?JOIN|ON|UNION(?:\s+ALL)?|WITH|DISTINCT|CASE|WHEN|THEN|ELSE|END)\b/gi;
/** 키워드와 나머지로 나눈다. 따옴표 안의 낱말은 키워드가 아니다. */
export function sqlParts(text: string): { text: string; keyword: boolean }[] {
  const parts: { text: string; keyword: boolean }[] = [];
  let at = 0;
  for (const match of text.matchAll(KEYWORDS)) {
    if (!match[2]) continue;
    if (match.index > at) parts.push({ text: text.slice(at, match.index), keyword: false });
    parts.push({ text: match[0], keyword: true });
    at = match.index + match[0].length;
  }
  if (at < text.length) parts.push({ text: text.slice(at), keyword: false });
  return parts;
}

const CLAUSE = /^(?:FROM|WHERE|AND|OR|ORDER|GROUP|HAVING|LIMIT|SET|VALUES|RETURNING|LEFT|RIGHT|INNER|CROSS|JOIN|UNION|FOR)\b/i;
/** 절마다 줄을 나누고 첫 낱말의 끝을 `SELECT`에 맞춘다. 괄호 안(하위 쿼리, 함수)과 BETWEEN의 AND는 나누지 않는다. */
export function formatSql(text: string): string {
  if (text.startsWith('{')) try { return JSON.stringify(JSON.parse(text), null, 2); } catch { return text; } // 길어서 잘린 것
  let depth = 0;
  let between = false;
  let out = '';
  for (const part of sqlParts(text.replace(/\s+/g, ' ').trim())) {
    if (!part.keyword) {
      depth += (part.text.match(/\(/g)?.length ?? 0) - (part.text.match(/\)/g)?.length ?? 0);
      out += part.text;
      continue;
    }
    if (/^between$/i.test(part.text)) between = true;
    const joins = between && /^and$/i.test(part.text);
    if (joins) between = false;
    if (out && depth === 0 && !joins && CLAUSE.test(part.text)) out = `${out.trimEnd()}\n${' '.repeat(Math.max(0, 6 - part.text.split(' ')[0].length))}`;
    out += part.text;
  }
  return out;
}

/** 이보다 짧게 걸친 구간은 몇 번 실행됐는지 아직 말할 수 없다(값은 30초마다 온다). */
const SHORTEST = 120_000;
/**
 * 쿼리 하나의 구간별 값. 실행되지 않은 구간은 0이다. 서버는 구간 전체로 나눈 초당 횟수를 주므로, 창의 시작과 끝에 걸친 구간은 걸친 만큼으로 다시 나눈다:
 * 그대로 그리면 마지막 점이 늘 떨어져 방금 줄어든 것처럼 보인다.
 */
export function queryTrend(trend: DatabaseQuery['trend'], [from, to]: readonly [number, number], step: number): { t: number; rate: number; avg: number; ms: number }[] {
  const bySlot = new Map(trend.map((point) => [Math.floor(Date.parse(point.at) / step) * step, point]));
  const rows = [];
  for (let t = Math.floor(from / step) * step; t < to; t += step) {
    const covered = Math.min(t + step, to) - Math.max(t, from);
    if (covered < Math.min(SHORTEST, step)) continue;
    const point = bySlot.get(t);
    rows.push({ t, rate: point ? point.calls / (covered / 1000) : 0, avg: point?.avgMs ?? 0, ms: point ? point.totalMs / (covered / 1000) : 0 });
  }
  return rows;
}
