import type { MomentTarget } from '../../components/charts';
import type { ChartIncident } from '../../components/charts/incidentSpans';
import { useTimeRange } from '../../hooks/useTimeRange';
import { ButtonLink, DetailMeta, EmptyState, StatusLight, TabRangePicker } from '../../components/common';
import { useInfraMetrics } from '../../hooks/useInfra';
import type { InfrastructureResource } from '../../services/api';
import { formatDateTime } from '../../utils/incidentFormat';
import { alertRulesPath } from '../alerts/alertTarget';
import { causeSeries, type PanelStatus } from '../servers/serverStatus';
import { InfraCauseLink } from '../infrastructure/components/InfraCauseLink';
import { InfraTrends } from '../infrastructure/components/InfraTrends';
import { Bell, Gauge } from 'lucide-react';

// 값이 없는 까닭은 셋이다(DESIGN.md §2.8): 불러오는 중(자리 표시 + role=status), 실패(다시 시도), 받은 것이 없음(안내).

/**
 * Docker Collector가 수집한 호스트 메트릭. 일반 서버의 인프라 탭과 같은 상태 줄(상태 · 마지막 수신 | 알림 규칙)과 2×2 추세다
 * (DESIGN.md §4.7). 수치 타일만 두면 같은 이름의 탭이 서버 종류에 따라 다른 화면이었다. 키·이동·연결 중지는 서버 머리말의 Docker 조작이다.
 */
export function DockerHostInfra({ resource, status, refreshKey, incidents, moment }: { moment: MomentTarget; resource: InfrastructureResource; status: PanelStatus; refreshKey: number; incidents?: ChartIncident[] }) {
  // 기간은 주소(range)에 둔다(일반 서버의 인프라 탭과 같다).
  const { range } = useTimeRange();
  const { data, loading, error, retry } = useInfraMetrics(resource.id, range, refreshKey);
  const causeChart = causeSeries(resource, status);
  return (
    <div className="page-stack">
      <h2 className="sr-only">인프라</h2>
      <DetailMeta status={<>
        <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          <StatusLight tone={status.tone} label={status.label} />
          {causeChart ? <InfraCauseLink chart={causeChart}>{status.detail}</InfraCauseLink> : status.detail && <span>{status.detail}</span>}
          {!status.stale && resource.lastSeenAt && <span className="tabular-nums">마지막 수신 {formatDateTime(resource.lastSeenAt)}</span>}
        </span>
        <div className="ml-auto flex flex-wrap items-center justify-end gap-lead max-sm:w-full">
          <div className="min-w-0 empty:hidden max-sm:mr-auto"><TabRangePicker long /></div>
          <ButtonLink collapseLabel variant="secondary" to={alertRulesPath({ kind: 'infrastructure', resourceId: resource.id })}><Bell />알림 규칙</ButtonLink>
        </div>
      </>} />
      <InfraTrends target={moment} incidents={incidents} hostId={resource.id} charts={data?.charts} loading={loading} range={range} error={error} onRetry={retry} showHeading={false}
        empty={<EmptyState icon={Gauge} headingLevel="h2" title="아직 수집된 인프라 데이터가 없습니다" description="Docker Collector가 데이터를 보내면 CPU, 메모리, 디스크, 네트워크가 여기에 표시됩니다." />} />
    </div>
  );
}
