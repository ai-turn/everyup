/** 보존 기간의 날 수. 값은 `7d`·`1y` 같은 문자열(메트릭·로그)이거나 날 수(감사 로그)다. */
export function retentionDays(v: string | number): number {
  if (typeof v === 'number') return v;
  return v === '1y' ? 365 : parseInt(v, 10);
}

// 보존 기간 옵션 라벨. 메트릭의 `1y`와 감사 로그의 365일이 이웃한 줄이라 같은 표기(`1년`)를 쓴다.
export function retentionLabel(v: string | number): string {
  const days = retentionDays(v);
  return days === 365 ? '1년' : `${days}일`;
}

// 수집 주기(초) 옵션 라벨 — 60초 이상은 분 단위로 표시.
export function intervalLabel(seconds: number): string {
  if (seconds < 60) return `${seconds}초`;
  return `${seconds / 60}분`;
}
