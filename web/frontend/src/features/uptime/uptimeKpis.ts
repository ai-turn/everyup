import type { UptimeOverviewStat } from './components/UptimeOverview';

/** 인증서 알림 규칙이 없을 때 주의 색을 칠하는 기준(기본 규칙 "인증서 만료 14일 이내"와 같다). */
const CERT_WARN_DAYS = 14;

/** 만료까지 남은 날(내림). 서버 알림의 CertDaysLeft와 같은 계산이라 화면과 알림의 숫자가 같다. */
export const certDaysLeft = (expiresAt: string, now = Date.now()) => Math.floor((new Date(expiresAt).getTime() - now) / 86_400_000);

/**
 * 대상 상세의 업타임 수치 묶음(DESIGN.md §4.7 대상 상세). 업타임 모니터와 Docker 서비스가 같은 칸을 쓴다:
 * 24시간·30일 업타임, HTTPS면 인증서 만료까지 남은 날(인증서 알림 기준 이하면 주의, 지나면 오류 색). 90일 업타임은 바로 아래 띠 머리글에 둔다.
 * 평균 응답은 응답 시간 차트의 `선택 기간 평균` 하나만 둔다 — 여기 24시간 값을 또 두면 기간이 다른 같은 모양의 숫자가 둘이 된다.
 */
export function uptimeKpis({ uptime24h, uptime30d, certExpiresAt, certWarnDays = CERT_WARN_DAYS }: {
  uptime24h?: number | null; uptime30d?: number | null; certExpiresAt?: string;
  /** 켜진 인증서 알림 규칙의 기준(일). 없으면 14일. */
  certWarnDays?: number;
}): UptimeOverviewStat[] {
  const percent = (value?: number | null) => value == null ? '-' : `${value.toFixed(2)}%`;
  const certDays = certExpiresAt ? certDaysLeft(certExpiresAt) : null;
  return [
    { label: '24시간 업타임', value: percent(uptime24h) },
    { label: '30일 업타임', value: percent(uptime30d) },
    ...(certDays === null ? [] : [{ label: '인증서 만료', value: certDays < 0 ? '만료됨' : certDays === 0 ? '오늘 만료' : `${certDays}일 남음`,
      tone: certDays < 0 ? 'error' as const : certDays <= certWarnDays ? 'warn' as const : undefined }]),
  ];
}
