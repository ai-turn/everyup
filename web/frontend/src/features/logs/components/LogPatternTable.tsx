import { Link, type To } from 'react-router-dom';
import { ContainerName, ResourceTable, Tooltip } from '../../../components/common';
import { isPast, type GlobalTimeRange } from '../../../components/common/timeRange';
import { formatAgo } from '../../../utils/incidentFormat';
import { LEVEL_BASE, LEVEL_TEXT } from '../logLevelStyle';
import type { LogPattern } from '../../../services/api';

export interface PatternItem {
  pattern: LogPattern;
  /** 누구의 로그인가. 대상 하나만 보는 화면에는 없다. */
  owner?: { name: string; container?: boolean; serverName?: string };
  /** 이 패턴의 로그만 거른 목록. */
  to: To;
}

/** 자주 발생한 오류·경고: 숫자·ID만 다른 메시지를 하나로 센 표. 전체 로그와 로그 탭이 같이 쓴다. */
export function LogPatternTable({ items, range, span, linkState }: { items: PatternItem[]; range: GlobalTimeRange; span: [number, number]; linkState?: unknown }) {
  return (
    <ResourceTable rows={items} rowKey={({ pattern }) => `${pattern.serviceId ?? ''}|${pattern.agentId ?? ''}|${pattern.serviceName}|${pattern.fingerprint}`}
      ariaLabel="자주 발생한 오류·경고" columns={[
        { key: 'pattern', label: '패턴', render: (item) => <PatternCell {...item} range={range} span={span} linkState={linkState} /> },
        { key: 'count', label: '횟수', align: 'right', className: 'w-18 align-top', render: ({ pattern }) => <span className="tabular-nums">{pattern.count.toLocaleString()}회</span> },
      ]} />
  );
}

function PatternCell({ pattern, owner, to, range, span, linkState }: PatternItem & { range: GlobalTimeRange; span: [number, number]; linkState?: unknown }) {
  // `신규`는 지금 새로 생긴 오류라는 뜻이라 하루 안쪽의 최근에만 쓴다. 긴 기간에서는 보관한 기록이 모두 그 안에 들어 전부 신규가 된다.
  const isNew = !isPast(range) && span[1] - span[0] <= 86_400_000 && Date.parse(pattern.firstSeen) >= span[0];
  return <>
    <Link to={to} state={linkState} data-row-link className="flex items-start gap-2">
      <span className={`${LEVEL_BASE} icon-lead ${LEVEL_TEXT[pattern.level] ?? LEVEL_TEXT.info}`}>{pattern.level}</span>
      <Tooltip content={pattern.message} overflow><span className="line-clamp-2 wrap-anywhere font-mono">{pattern.message}</span></Tooltip>
    </Link>
    <p className="mt-intra flex flex-wrap gap-x-3 type-caption text-text-muted">
      {owner && <span>{owner.container ? <ContainerName name={owner.name} wrap /> : owner.name}</span>}
      {owner?.serverName && owner.serverName !== owner.name && <span>서버 {owner.serverName}</span>}
      <span className="whitespace-nowrap">마지막 발생 {formatAgo(pattern.lastSeen)}</span>
      <span className="whitespace-nowrap">{isNew && '신규 · '}첫 발생 {formatAgo(pattern.firstSeen)}</span>
    </p>
  </>;
}
