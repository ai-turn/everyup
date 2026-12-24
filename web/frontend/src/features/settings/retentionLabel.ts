const UNIT_DAYS = { m: 1 / 1440, h: 1 / 24, d: 1, y: 365 } as const;
const UNIT_LABEL = { m: '분', h: '시간', d: '일', y: '년' } as const;

/** `7d`·`12h`·`30m`·`1y`·`45`를 수와 단위로 읽는다. 서버(config.GetRetentionDuration)와 같다: 단위가 없으면 일, 읽지 못하면 7. */
function parse(v: string | number): [count: number, unit: keyof typeof UNIT_DAYS] {
  if (typeof v === 'number') return [v, 'd'];
  const text = v.trim().toLowerCase();
  const unit = text.slice(-1);
  return [parseInt(text, 10) || 7, unit in UNIT_DAYS ? (unit as keyof typeof UNIT_DAYS) : 'd'];
}

/** 보존 기간의 날 수(1일보다 짧으면 소수). 값은 `7d`·`1y` 같은 문자열(업타임·로그)이거나 날 수(감사 로그)다. */
export function retentionDays(v: string | number): number {
  const [count, unit] = parse(v);
  return count * UNIT_DAYS[unit];
}

// 보존 기간 옵션 라벨. 업타임의 `1y`와 감사 로그의 365일이 이웃한 줄이라 같은 표기(`1년`)를 쓴다.
export function retentionLabel(v: string | number): string {
  const [count, unit] = parse(v);
  return count === 365 && unit === 'd' ? '1년' : `${count}${UNIT_LABEL[unit]}`;
}

/** 초 단위 값의 라벨(수집 주기, 확인 주기, 제한 시간): `30초`, `5분`, `1분 30초`. */
export function intervalLabel(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return m === 0 ? `${s}초` : s === 0 ? `${m}분` : `${m}분 ${s}초`;
}
