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

export function incidentSpans(incidents: readonly ChartIncident[], [from, to]: [number, number]): IncidentSpan[] {
  return incidents.flatMap((incident) => {
    const start = Date.parse(incident.startedAt);
    const end = incident.endedAt ? Date.parse(incident.endedAt) : to;
    const x1 = Math.max(from, start);
    const x2 = Math.min(to, end);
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
