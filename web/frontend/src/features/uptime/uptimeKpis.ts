import type { AlertRule, ServiceHistoryPoint, ServiceUptimeDay } from '../../services/api';
import type { UptimeOverviewStat } from './components/UptimeOverview';

/** 인증서 알림 규칙이 없을 때 주의 색을 칠하는 기준(기본 규칙 "인증서 만료 14일 이내"와 같다). */
const CERT_WARN_DAYS = 14;

/** 만료까지 남은 날(내림). 서버 알림의 CertDaysLeft와 같은 계산이라 화면과 알림의 숫자가 같다. */
export const certDaysLeft = (expiresAt: string, now = Date.now()) => Math.floor((new Date(expiresAt).getTime() - now) / 86_400_000);

/** 켜진 인증서 알림 규칙 가운데 가장 넉넉한 기준(일). 규칙이 없으면 undefined라 기본 14일을 쓴다. */
export const certWarnDaysOf = (rules: AlertRule[]) => rules.length > 0 ? Math.max(...rules.map(rule => rule.threshold)) : undefined;

/**
 * 대상 상세의 업타임 수치 묶음(DESIGN.md §4.7 대상 상세). 업타임 모니터와 Docker 서비스가 같은 칸을 쓴다:
 * 90일 업타임(대표 수치, 아래 줄에 보조로 24시간), 30일 업타임, HTTPS면 인증서 만료까지 남은 날(인증서 알림 기준 이하면 주의, 지나면 오류 색).
 * 2026-12-19 오너 결정: 대표 업타임은 90일이다. 그전에는 24시간·30일이 큰 수치였고 90일은 띠 머리글의 12px 캡션이라 세 기간이 한 줄에서 비교되지 않았다.
 * 평균 응답은 응답 시간 차트의 `선택 기간 평균` 하나만 둔다 — 여기 24시간 값을 또 두면 기간이 다른 같은 모양의 숫자가 둘이 된다.
 */
export function uptimeKpis({ uptime24h, uptime30d, uptime90d, certExpiresAt, certWarnDays = CERT_WARN_DAYS }: {
  /** 'failed' = 조회 실패. `-`(아직 체크 없음)와 구분해 `확인 불가`로 쓴다. */
  uptime24h?: number | null; uptime30d?: number | null | 'failed'; uptime90d?: number | null | 'failed'; certExpiresAt?: string;
  /** 켜진 인증서 알림 규칙의 기준(일). 없으면 14일. */
  certWarnDays?: number;
}): UptimeOverviewStat[] {
  const percent = (value?: number | null | 'failed') => value === 'failed' ? { value: '확인 불가' } : value == null ? { value: '-' } : { value: value.toFixed(2), unit: '%' };
  const certDays = certExpiresAt ? certDaysLeft(certExpiresAt) : null;
  return [
    { label: '90일 업타임', ...percent(uptime90d), detail: uptime24h == null ? undefined : `24시간 ${uptime24h.toFixed(2)}%` },
    { label: '30일 업타임', ...percent(uptime30d) },
    ...(certDays === null ? [] : [{ label: '인증서 만료', ...(certDays < 0 ? { value: '만료됨' } : certDays === 0 ? { value: '오늘 만료' } : { value: String(certDays), unit: '일 남음' }),
      tone: certDays < 0 ? 'error' as const : certDays <= certWarnDays ? 'warn' as const : undefined }]),
  ];
}

/**
 * Docker 서비스의 업타임 수치. 24시간은 체크 이력 버킷을, 30일·90일은 날마다의 정상 체크 수를 체크 수로 가중한다.
 * 체크가 하나도 없으면 0%가 아니라 null(모름)이다.
 */
export function dockerUptimeFigures(points: ServiceHistoryPoint[], days: ServiceUptimeDay[]): { uptime24h: number | null; uptime30d: number | null; uptime90d: number | null } {
  const totalChecks = points.reduce((sum, point) => sum + point.total, 0);
  const uptime24h = totalChecks > 0 ? points.reduce((sum, point) => sum + point.total * point.uptimePct, 0) / totalChecks : null;
  const share = (list: ServiceUptimeDay[]) => {
    const checks = list.reduce((sum, day) => sum + day.totalChecks, 0);
    return checks > 0 ? list.reduce((sum, day) => sum + day.healthyChecks, 0) / checks * 100 : null;
  };
  // 30일은 가장 최근 날(오늘)부터 거꾸로 30일이다. 날짜는 'YYYY-MM-DD'라 글자 비교가 곧 날짜 비교다.
  const latest = days.reduce((max, day) => day.date > max ? day.date : max, '');
  const monthStart = latest && new Date(Date.parse(latest) - 29 * 86_400_000).toISOString().slice(0, 10);
  return { uptime24h, uptime30d: share(days.filter((day) => day.date >= monthStart)), uptime90d: share(days) };
}
