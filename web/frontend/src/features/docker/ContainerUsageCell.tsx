import { NoValue } from '../../components/common';
import { Sparkline } from '../../components/charts/Sparkline';
import type { AgentServiceFlat, ContainerUsageList } from '../../services/api';
import { unitGap } from '../../utils/incidentFormat';
import { cpuFigure, limitSize, memoryFigure, memoryLimitText, nearLimit, NO_RECENT_USAGE, UPDATE_COLLECTOR } from './containerUsage';
import type { ContainerSort } from './dockerPaths';

/** 모든 컨테이너의 CPU와 메모리. `list`가 null이면 아직 받지 못했다. */
export interface UsageOf { list: ContainerUsageList | null; failed: boolean }

/**
 * 컨테이너 표의 CPU·메모리 칸: 최근 6시간의 작은 선과 지금 값. 선은 줄마다 자기 최댓값에 맞춘다. 표가 좁으면 값만 둔다.
 * `card`는 카드와 휴대폰 줄의 값 하나다(선이 없고, 한도는 `974 MB / 1 GB`처럼 값에 붙는다). 값이 늦게 와도 줄 높이는 그대로다: 한도는 컨테이너 목록이 이미 알고 있다.
 */
export function ContainerUsageCell({ name, service, usage: { list, failed }, card = false }: { name: ContainerSort; service: AgentServiceFlat; usage: UsageOf; card?: boolean }) {
  const line = list?.containers.find((row) => row.serviceName === service.name)?.[name];
  const limit = name === 'memory' ? service.memoryLimit : undefined;
  const now = line?.now ?? null;
  const attention = nearLimit(now, limit);
  const figure = now === null ? null : name === 'cpu' ? cpuFigure(now, list?.cores ?? 0) : memoryFigure(now);
  const value = figure
    ? <span className="whitespace-nowrap"><span className={attention ? 'text-attn-text' : ''}>{figure.value}</span><span className={`${unitGap(figure.unit)} ${card ? '' : 'type-caption text-text-faint'}`}>{figure.unit}</span></span>
    : list ? <NoValue focusable={!card} className="text-text-faint" reason={line || list.cores ? NO_RECENT_USAGE : UPDATE_COLLECTOR} />
      : failed ? <NoValue focusable={!card} className="text-text-faint" reason="CPU와 메모리를 불러오지 못했습니다" /> : <span aria-hidden="true">&nbsp;</span>;
  if (card) return limit ? <span className="whitespace-nowrap">{value} / {limitSize(limit)}</span> : value;
  return (
    <div className="flex items-start justify-end gap-3">
      {line && <span className="-my-1 hidden shrink-0 @4xl:block"><Sparkline small values={line.values} attention={attention} /></span>}
      <div className={name === 'cpu' ? 'min-w-13' : 'min-w-16'}>
        {value}
        {limit && <p className="mt-intra whitespace-nowrap type-caption-stack text-text-muted">{memoryLimitText(limit)}</p>}
      </div>
    </div>
  );
}
