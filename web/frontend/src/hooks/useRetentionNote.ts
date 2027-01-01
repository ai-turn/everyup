import { useEffect, useState } from 'react';
import type { SpanLabel } from '../components/charts/chartLabels';
import { retentionDays, retentionLabel } from '../features/settings/retentionLabel';
import { api, type AppSettings } from '../services/api';

type Retention = AppSettings['retention'];
const KEPT = {
  logs: { text: '로그는', value: (r: Retention) => r.logs },
  requests: { text: 'API 요청은', value: (r: Retention) => r.apiRequestsDays },
  traces: { text: '트레이스는', value: (r: Retention) => r.spansDays },
  metrics: { text: '메트릭은', value: (r: Retention) => r.otelMetricsDays },
  infra: { text: '서버 자원 기록은', value: (r: Retention) => r.systemMetrics },
  checks: { text: '체크 기록은', value: (r: Retention) => r.metrics },
  // 쿼리와 막힌 쿼리. 구역 제목 옆에서 읽힌다. API 요청과 같은 설정을 따른다(checker/recorder.go).
  databases: { text: '이 기록은', value: (r: Retention) => r.apiRequestsDays },
} as const;

const DAY = 86_400_000;

/**
 * 기간의 앞부분이 보관 기간보다 오래돼 비어 있을 때 그 자리에 붙이는 이유(`로그는 3일 동안 보관합니다`). 없으면 null이다.
 * `first`는 가장 이른 기록의 시각이다. 하루 안쪽의 창은 보관 기간에 걸리지 않으므로 설정을 읽지 않는다.
 */
export function useRetentionNote(kind: keyof typeof KEPT, [from, to]: readonly [number, number], first?: number): SpanLabel | null {
  const [now] = useState(Date.now);
  const [retention, setRetention] = useState<Retention>();
  const old = from < now - DAY;
  useEffect(() => {
    if (!old) return;
    let alive = true;
    // 못 읽으면 이유를 말하지 않을 뿐이다.
    api.getSettings().then((settings) => { if (alive) setRetention(settings.retention); }, () => {});
    return () => { alive = false; };
  }, [old]);
  if (!old || !retention) return null;
  const { text, value } = KEPT[kind];
  const end = first ?? to;
  if (from >= now - retentionDays(value(retention)) * DAY || end - from < (to - from) / 20) return null;
  return { id: 'retention', x1: from, x2: end, text: `${text} ${retentionLabel(value(retention))} 동안 보관합니다`, tone: 'muted', band: true };
}
