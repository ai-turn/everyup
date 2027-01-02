import type { TrafficOwner } from '../../services/api';
import type { MetricBoardTarget } from '../metrics/metricPresentation';

/** 서버 탭에서 고르는 대상(앱·컨테이너) 하나. 메트릭 탭과 같은 대상이다. */
export type ServerTarget = Pick<MetricBoardTarget, 'id' | 'kind' | 'name' | 'source'>;

/** 서버 전체의 표와 목록에서 한 줄의 대상 이름. 목록에서 막 사라진 컨테이너는 기록에 적힌 이름으로 부른다. */
export function ownerName(targets: ServerTarget[], row: TrafficOwner) {
  const target = ownerOf(targets, row);
  return { name: target?.name ?? row.serviceName ?? '', container: target ? target.kind === 'container' : Boolean(row.agentId) };
}

/** 로그나 요청 한 줄이 어느 대상의 것인가. */
export const ownerOf = (targets: ServerTarget[], { serviceId, agentId, serviceName }: TrafficOwner): ServerTarget | undefined =>
  targets.find(({ source, name }) => serviceId
    ? source.kind === 'direct' && source.observedServiceId === serviceId
    : source.kind === 'agent' && source.agentId === agentId && name === serviceName);
