import { ReferenceArea } from 'recharts';
import { formatClock, formatDuration } from '../../utils/incidentFormat';
import type { SpanLabel } from './chartLabels';

export interface ChartIncident {
  id: string;
  name: string;
  startedAt: string;
  endedAt?: string | null;
  to?: string;
  label?: string;
  tone?: 'crit' | 'attn';
}

interface IncidentSpan extends SpanLabel { x2: number }

/**
 * `shift`: 시각을 이만큼 옮겨 그린다. 막대는 구간의 시작 시각을 가운데로 그리므로 막대 차트는 구간의 절반만큼 앞당겨야(`-bucketMs / 2`)
 * 띠가 그 장애가 든 막대를 덮는다. 그대로 두면 마지막 장애가 막대 밖 오른쪽에 따로 섰다.
 */
export function incidentSpans(incidents: readonly ChartIncident[], [from, to]: [number, number], shift = 0): IncidentSpan[] {
  return incidents.flatMap((incident) => {
    const start = Date.parse(incident.startedAt);
    const end = incident.endedAt ? Date.parse(incident.endedAt) : to;
    const x1 = Math.max(from, start + shift);
    const x2 = Math.min(to, end + shift);
    if (!(x1 < x2)) return [];
    return [{
      id: incident.id, x1, x2, tone: incident.tone ?? 'crit', band: true, to: incident.to,
      text: `${incident.label ?? '업타임 장애'} · ${formatDuration(Math.round((end - start) / 1000))}`,
      hint: `${incident.name} · ${formatClock(incident.startedAt)} 시작`,
    }];
  });
}

export function incidentBands(spans: IncidentSpan[], focused?: string | null) {
  return spans.map(({ id, x1, x2, tone }) => (
    <ReferenceArea key={id} className="response-outage" x1={x1} x2={x2} ifOverflow="hidden"
      fill={focused === id ? 'var(--crit)' : tone === 'attn' ? 'var(--attn-bg)' : 'var(--incident-band)'}
      fillOpacity={focused === id ? 0.2 : 1} strokeOpacity={0} />
  ));
}
