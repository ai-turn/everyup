import type { UptimeOverviewStat } from './components/UptimeOverview';

const CERT_WARN_DAYS = 14;

/**
 * 대상 상세의 업타임 수치 묶음(DESIGN.md §4.7 대상 상세). 업타임 모니터와 Docker 서비스가 같은 칸을 쓴다:
 * 24시간·30일 업타임, HTTPS면 인증서 만료(14일 이하는 주의, 지나면 오류 색). 90일 업타임은 바로 아래 띠 머리글에 둔다.
 * 평균 응답은 응답 시간 차트의 `선택 기간 평균` 하나만 둔다 — 여기 24시간 값을 또 두면 기간이 다른 같은 모양의 숫자가 둘이 된다.
 */
export function uptimeKpis({ uptime24h, uptime30d, certExpiresAt }: {
  uptime24h?: number | null; uptime30d?: number | null; certExpiresAt?: string;
}): UptimeOverviewStat[] {
  const percent = (value?: number | null) => value == null ? '-' : `${value.toFixed(2)}%`;
  const certDays = certExpiresAt ? Math.ceil((new Date(certExpiresAt).getTime() - Date.now()) / 86_400_000) : null;
  return [
    { label: '24시간 업타임', value: percent(uptime24h) },
    { label: '30일 업타임', value: percent(uptime30d) },
    ...(certDays === null ? [] : [{ label: '인증서 만료', value: certDays < 0 ? '만료됨' : `D-${certDays}`,
      tone: certDays < 0 ? 'error' as const : certDays <= CERT_WARN_DAYS ? 'warn' as const : undefined }]),
  ];
}
