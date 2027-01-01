import { NoValue } from '../../components/common';
import { Sparkline } from '../../components/charts/Sparkline';
import type { AgentServiceFlat, ContainerUsageList } from '../../services/api';
import { unitGap, withUnit } from '../../utils/incidentFormat';
import { cpuFigure, limitSize, memoryFigure, memoryLimitText, nearLimit, NO_PAST_USAGE, NO_RECENT_USAGE, UPDATE_COLLECTOR } from './containerUsage';
import type { ContainerSort } from './dockerPaths';

/** 모든 컨테이너의 CPU와 메모리. `list`가 null이면 아직 받지 못했다. `past`면 지금 값이 아니라 고른 지난 시간의 평균과 최대다. */
export interface UsageOf { list: ContainerUsageList | null; failed: boolean; past: boolean }

/**
 * 컨테이너 표의 CPU·메모리 칸: 최근 6시간의 작은 선과 지금 값(지난 시간을 보면 그 시간의 선과 평균, 아래에 최대). 선은 줄마다 자기 최댓값에 맞춘다. 표가 좁으면 값만 둔다.
 * `card`는 카드와 휴대폰 줄의 값 하나다(선이 없고, 한도는 `974 MB / 1 GB`처럼 값에 붙는다). 값이 늦게 와도 줄 높이는 그대로다: 한도는 컨테이너 목록이 이미 알고 있다.
 */
export function ContainerUsageCell({ name, service, usage: { list, failed, past }, card = false }: { name: ContainerSort; service: AgentServiceFlat; usage: UsageOf; card?: boolean }) {
  const line = list?.containers.find((row) => row.serviceName === service.name)?.[name];
  const limit = name === 'memory' ? service.memoryLimit : undefined;
  const shown = (past ? line?.avg : line?.now) ?? null;
  const figureOf = (used: number) => name === 'cpu' ? cpuFigure(used, list?.cores ?? 0) : memoryFigure(used);
  const figure = shown === null ? null : figureOf(shown);
  const top = past && line?.max !== undefined ? figureOf(line.max) : null;
  const most = top && <span className={`whitespace-nowrap ${nearLimit(line?.max, limit) ? 'text-attn-text' : ''}`}>최대 {withUnit(top.value, top.unit)}</span>;
  const value = figure
    ? <span className="whitespace-nowrap"><span className={nearLimit(shown, limit) ? 'text-attn-text' : ''}>{figure.value}</span><span className={`${unitGap(figure.unit)} ${card ? '' : 'type-caption text-text-faint'}`}>{figure.unit}</span></span>
    : list ? <NoValue focusable={!card} className="text-text-faint" reason={!line && !list.cores ? UPDATE_COLLECTOR : past ? NO_PAST_USAGE : NO_RECENT_USAGE} />
      : failed ? <NoValue focusable={!card} className="text-text-faint" reason="CPU와 메모리를 불러오지 못했습니다" /> : <span aria-hidden="true">&nbsp;</span>;
  if (card && past) return <span>{value}{most && <> <span className="inline-block type-caption text-text-muted">{most}</span></>}</span>;
  if (card) return limit ? <span className="whitespace-nowrap">{value} / {limitSize(limit)}</span> : value;
  return (
    <div className="flex items-start justify-end gap-3">
      {line && <span className="-my-1 hidden shrink-0 @4xl:block"><Sparkline small values={line.values} attention={nearLimit(past ? line.max : shown, limit)} /></span>}
      <div className={name === 'cpu' ? 'min-w-13' : 'min-w-16'}>
        {value}
        {(most || (limit && !past)) && <p className="mt-intra whitespace-nowrap type-caption-stack text-text-muted">{most ?? memoryLimitText(limit!)}</p>}
      </div>
    </div>
  );
}
