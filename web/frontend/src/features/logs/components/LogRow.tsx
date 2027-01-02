import { useState } from 'react';
import { ChartGantt } from 'lucide-react';
import { Button, ExpandToggle, Tooltip, Truncate } from '../../../components/common';
import type { LogEntry } from '../../../services/api';
import { hasSelectionIn } from '../../../utils/tableRowLink';
import { statusClass } from '../../api-requests/useRequestQuery';
import { compareLogs, rowRequest } from '../logFields';
import { LogDetails } from './LogDetails';
import { LogLine, LOG_DETAIL_INDENT, LOG_DETAIL_INDENT_DATED, LOG_ROW } from './LogLine';

/**
 * 메시지 오른쪽의 요청 칸: Endpoint, 상태 코드, 트레이스 아이콘. 트레이스가 있으면 칸 전체가 트레이스를 여는 버튼이다.
 * `bare`(펼친 행, 요청 없이 트레이스만 있는 로그)는 값 대신 `트레이스`라고 쓴다.
 */
function RowRequest({ request: { endpoint, endpointCount, status, traceId }, bare, onOpenTrace }: {
  request: ReturnType<typeof rowRequest>;
  bare: boolean;
  onOpenTrace: (traceId: string) => void;
}) {
  if (bare && !traceId) return null;
  const path = endpoint ?? '';
  const content = <>
    {bare ? <span className="@3xl:flex-1 @3xl:text-right">트레이스</span>
      : endpointCount > 1 ? <span className="font-normal @3xl:flex-1">Endpoint {endpointCount}개</span>
        : traceId ? <span data-overflow className="min-w-0 truncate font-mono font-normal @3xl:flex-1">{path}</span>
          : <Truncate text={path} className="font-mono @3xl:flex-1" />}
    {!bare && <span className={`w-6 shrink-0 font-mono font-normal tabular-nums ${statusClass(Number(status))} ${status ? '' : '@max-3xl:hidden'}`}>
      {status && <><span className="sr-only">상태 코드 </span>{status}</>}
    </span>}
    <span className="flex size-4 shrink-0 text-text-muted">{traceId && <ChartGantt />}</span>
    {traceId && !bare && <span className="sr-only">트레이스 보기</span>}
  </>;
  if (!traceId) return <div className="flex h-5 items-center gap-2 type-caption text-text">{content}</div>;
  return (
    // 버튼의 안쪽 여백만큼 밖으로 나가, 버튼이 아닌 행과 글자의 x가 같다. 위아래를 당겨 행 높이도 같다.
    <div className="-mx-3 flex">
      <Tooltip content={path} overflow>
        <Button variant="ghost" size="sm" aria-haspopup="dialog" className="-my-1.5 max-w-full gap-2 text-left @3xl:w-full max-sm:-my-3"
          onClick={(e) => { e.stopPropagation(); onOpenTrace(traceId); }}>
          {content}
        </Button>
      </Tooltip>
    </div>
  );
}

export function LogRow({ logs, owner, dated, withRequest, onOpenTrace, onFilterAttribute }: {
  /** 연달아 반복된 로그. 가장 최근 것이 앞이다(repeatLogs). */
  logs: [LogEntry, ...LogEntry[]];
  /** 서버 전체의 목록에서만: 누구의 로그인가. */
  owner?: { name: string; container: boolean };
  dated: boolean;
  /** 이 쪽에 요청이나 트레이스가 있는 로그가 있다: 모든 행이 요청 칸을 둔다. */
  withRequest: boolean;
  onOpenTrace: (traceId: string) => void;
  onFilterAttribute: (key: string, value: string) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [log] = logs;
  const details = compareLogs(logs);
  const canExpand = Boolean(details.raw) || details.hasTable || details.shared.length > 0;
  const request = rowRequest(logs);
  const toggle = () => setExpanded(v => !v);

  // 행 전체를 role=button으로 두면 안의 트레이스 버튼이 중첩 인터랙티브가 된다(axe nested-interactive).
  // 마우스는 행 어디를 눌러도 펼치고, 키보드·스크린리더는 끝의 펼침 버튼을 쓴다. 메시지를 끌어서 고른 것은 누른 것이 아니다.
  // hover 채움은 접힌 행에만: 펼친 행 안의 코드 상자는 자기 면이 있어, 행까지 채우면 라이트에서 그 경계가 사라진다.
  return (
    <div
      className={`${LOG_ROW} ${canExpand ? 'cursor-pointer' : ''} ${canExpand && !expanded ? 'hover:bg-surface-hover active:not-has-[:is(a,button):active]:bg-surface-active' : ''}`}
      onClick={canExpand ? (e) => { if (!hasSelectionIn(e.currentTarget)) toggle(); } : undefined}
    >
      {/* 시각이 앞서 목록이 시간순으로 읽힌다. 개요의 최근 로그와 같은 한 줄 행이다(LogLine). 줄 끝의 펼침 자리는
          펼칠 것이 없는 행도 비워 두어 열이 맞는다. */}
      <LogLine time={log.createdAt} dated={dated} level={log.level} source={owner?.name} container={owner?.container} message={log.message} repeat={logs.length} wrap
        // 펼치면 아래에서 값을 보이므로 여기서는 지운다. 트레이스가 여럿이면 그것도 아래 표에 있다.
        request={!withRequest ? undefined : expanded && details.manyTraces ? null
          : <RowRequest request={request} bare={expanded || (!request.endpointCount && !request.status)} onOpenTrace={onOpenTrace} />}>
        <span className="ml-auto flex shrink-0 items-start justify-end @lg:min-w-8">
          {canExpand && (
            <ExpandToggle expanded={expanded} label="로그 상세 보기" className="-my-1.5 pressable:hover:bg-text/10 max-sm:-my-3"
              onClick={(e) => { e.stopPropagation(); toggle(); }} />
          )}
        </span>
      </LogLine>
      {expanded && (
        // Clicks and keys inside stay here — only the summary line collapses the row.
        <div className={`mt-label cursor-auto ${dated ? LOG_DETAIL_INDENT_DATED : LOG_DETAIL_INDENT}`} onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
          <LogDetails details={details} onOpenTrace={onOpenTrace} onFilterAttribute={onFilterAttribute} />
        </div>
      )}
    </div>
  );
}
