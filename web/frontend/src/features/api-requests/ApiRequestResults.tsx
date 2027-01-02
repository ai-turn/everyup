import type { ReactNode, RefObject } from 'react';
import { Button, EmptyState, HEAD_CELL, HEAD_CELL_END, LoadErrorBanner, NoValue, Pagination, Tooltip, Truncate } from '../../components/common';
import type { ApiRequest } from '../../services/api';
import { statusClass } from './useRequestQuery';
import { formatDateTime, withUnit } from '../../utils/incidentFormat';
import { tableRowLinkHandlers } from '../../utils/tableRowLink';
import { staleClass, type useHeldQuery } from '../../hooks/useHeldQuery';
import { Globe } from 'lucide-react';
import { Skeleton } from '../../components/skeleton';
import { OwnerName } from '../servers/components/OwnerName';
import type { ServerTarget } from '../servers/serverTargets';

/** 요청의 메서드와 경로. 트레이스가 있으면 경로가 트레이스 패널을 여는 버튼이다. 트레이스 링크(버튼 높이)가 없는 행도 같은 높이 — 행마다 높이가 달라 목록이 들쭉날쭉했다. */
export function RequestPath({ request: req, onSelect }: { request: ApiRequest; onSelect: (traceId: string) => void }) {
  const traceId = req.traceId;
  return (
    <div className={`flex min-h-8 min-w-0 items-baseline gap-2 max-sm:min-h-11 [&_button]:-my-1.5 max-sm:[&_button]:-my-3 ${traceId ? 'pt-1.5 max-sm:pt-3' : 'pt-2 max-sm:pt-3.5'}`}>
      <span className="shrink-0 font-mono text-text-muted">{req.method.toUpperCase()}</span>
      {/* 긴 경로는 말줄임하고, 잘렸을 때만 버튼 자기 포커스·hover로 전체 경로를 읽는다(Tooltip overflow). */}
      {/* 경로 뒤 `오류` 글자는 없앴다: 오류 유형은 4xx도 세는데 이 글자는 5xx에만 붙어 엇갈렸다. 상태 코드 색이 4xx·5xx를 가른다(2026-12-19).
          버튼의 -ml-3은 이 감싸개가 갖는다:
          버튼에 있으면 감싸개가 버튼보다 12px 좁아지고 max-w-full(감싸개의 100%)이 경로를 그만큼 잘라 `/v1/ord…`가 되었다(2026-12-13). */}
      {traceId ? <div className="-ml-3 min-w-0"><Tooltip content={req.path} overflow><Button type="button" variant="text" size="sm" data-row-link onClick={() => onSelect(traceId)}
        aria-label={`${req.path} 트레이스 상세 열기, ${req.method.toUpperCase()} ${req.statusCode}`}
        aria-haspopup="dialog"
        className="group min-w-0 max-w-full">
        <span data-overflow className="truncate font-mono underline-offset-2 group-hover:underline group-focus-visible:underline">{req.path}</span>
      </Button></Tooltip></div>
        : <span className="min-w-0 break-all font-mono text-text">{req.path}</span>}
    </div>
  );
}

/** 응답 시간. 없는 요청(access log만 있는 서비스)은 까닭을 말한다. */
export function RequestDuration({ request }: { request: ApiRequest }) {
  return request.durationMs > 0 ? withUnit(request.durationMs.toLocaleString(), 'ms') : <NoValue reason="측정하지 않음" />;
}

function ApiRequestRow({ request: req, targets, onSelect }: { request: ApiRequest; targets?: ServerTarget[]; onSelect: (traceId: string) => void }) {
  const traceId = req.traceId;
  const time = formatDateTime(req.createdAt);
  // 칸은 위쪽 맞춤이다. 숫자는 첫 칸의 첫 줄(버튼 높이 32px)과 같은 높이의 줄 가운데에 서서 오류 문장이 붙은 행에서도 첫 줄이 한 높이다.
  const numberCell = 'hidden whitespace-nowrap px-4 py-1.5 text-right tabular-nums @xl:table-cell';
  const firstLine = 'flex min-h-8 items-center justify-end';
  // 트레이스가 있는 행만 행 어디를 눌러도 트레이스를 연다(§4.5 data-row-link). 없는 행은 hover 채움도 두지 않는다.
  return <tr {...(traceId ? tableRowLinkHandlers : {})} className={`border-t border-border align-top ${traceId ? 'table-row-link transition-colors hover:bg-surface-hover' : ''}`}>
    <td className="min-w-0 px-4 py-1.5">
      <RequestPath request={req} onSelect={onSelect} />
      {/* 실패 원인(span status message). 두 줄까지 보이고, 잘리면 포커스·hover·탭으로 전체 문장을 읽는다. */}
      {req.error && <div className="pb-1.5"><Truncate as="p" lines={2} text={req.error} className="font-mono text-text" /></div>}
      <div className="pb-1.5 flex flex-wrap gap-x-3 gap-y-1 type-caption-stack tabular-nums text-text-muted @3xl:hidden">
        <span className={`@xl:hidden ${statusClass(req.statusCode)}`}>{req.statusCode}</span>
        <span className="@xl:hidden">응답 시간 <RequestDuration request={req} /></span>
        <span>{time}</span>
        {targets && <OwnerName targets={targets} row={req} />}
      </div>
    </td>
    {targets && <td className="hidden min-w-0 px-4 py-1.5 text-text-muted @3xl:table-cell"><span className="flex min-h-8 items-center"><OwnerName targets={targets} row={req} /></span></td>}
    <td className={`${numberCell} ${statusClass(req.statusCode)}`}><span className={firstLine}>{req.statusCode}</span></td>
    <td className={`${numberCell} text-text`}><span className={firstLine}><RequestDuration request={req} /></span></td>
    <td className="hidden whitespace-nowrap px-4 py-1.5 text-right tabular-nums text-text-muted @3xl:table-cell"><span className={firstLine}>{time}</span></td>
  </tr>;
}

export function ApiRequestResults({ result, page, filtered, emptyState, toolbar, headingRef, fillScreen, targets, onClear, onPageChange, onSelect }: {
  result: ReturnType<typeof useHeldQuery<{ rows: ApiRequest[]; total: number; page: number; pageSize: number }>>;
  /** 고른 쪽. 받은 목록의 쪽(`result.data.page`)은 응답이 온 뒤에 바뀐다. */
  page: number; filtered: boolean;
  /** 트레이스를 한 번도 받지 않은 앱의 안내. 한산한 앱의 "이 기간에 없음"과 구분한다. */
  emptyState?: ReactNode;
  /** 이 목록을 거르는 검색·필터 — 제목 아래, 표 위에 놓인다. */
  toolbar?: ReactNode;
  /** 오류 유형·Endpoint의 `모두 보기`가 내려오는 제목. */
  headingRef?: RefObject<HTMLHeadingElement | null>;
  /** 링크가 이 목록에서 시작한다. 요청이 적어도 제목이 화면 위쪽까지 올라오도록 높이를 잡는다. */
  fillScreen?: boolean;
  onClear: () => void; onPageChange: (page: number) => void; onSelect: (request: ApiRequest, traceId: string) => void;
  /** 서버 전체의 목록일 때 그 서버의 대상. 줄마다 대상 이름을 보인다. */
  targets?: ServerTarget[];
}) {
  const { data: held, stale, error, retry, retrying } = result;
  const { rows: requests, total, page: shownPage, pageSize } = held ?? { rows: [], total: 0, page: 1, pageSize: 1 };
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const failure = error !== null && <LoadErrorBanner inline title={held ? '최신 API 요청을 불러오지 못했습니다' : 'API 요청을 불러오지 못했습니다'} message={held ? '이전에 불러온 정보입니다.' : error} onRetry={retry} retrying={retrying} />;
  // 다시 불러오는 동안 이전 표를 흐리게 남긴다. 표를 뼈대로 바꾸면 행 안의 포커스가 body로 떨어지고 화면이 뛰었다.
  // 이전 조건의 결과가 비었으면 남길 표가 없다. 새 조건도 비었다고 말하지 않게 자리만 둔다.
  const loading = error === null && (!held || stale);
  let content: ReactNode;
  if (loading && requests.length === 0) {
    content = <Skeleton className="h-48 rounded-xl" />;
  } else if (!held) {
    content = failure;
  } else if (requests.length === 0) {
    content = !filtered && emptyState ? emptyState : <EmptyState icon={Globe}
          title={filtered ? '조건에 맞는 요청이 없습니다' : '이 기간에 받은 API 요청이 없습니다'}
          description={filtered ? '필터를 해제하거나 기간을 바꾸세요.' : '기간을 바꾸거나 트레이스 탭에서 다른 span을 받았는지 확인하세요.'}
          action={filtered ? { label: '필터 해제', onClick: onClear } : undefined}
        />;
  } else {
    content = <div aria-busy={stale} className={`@container table-bleed ${staleClass(stale)}`}>
          <table aria-label="API 요청 목록" className="w-full table-fixed border-b border-border type-caption">
            <thead><tr>
              <th scope="col" className={HEAD_CELL}>요청</th>
              {targets && <th scope="col" className={`hidden w-44 @3xl:table-cell @5xl:w-56 ${HEAD_CELL}`}>대상</th>}
              <th scope="col" className={`hidden w-20 @xl:table-cell ${HEAD_CELL_END}`}>상태 코드</th>
              <th scope="col" className={`hidden w-24 @xl:table-cell ${HEAD_CELL_END}`}>응답 시간</th>
              <th scope="col" className={`hidden w-44 @3xl:table-cell ${HEAD_CELL_END}`}>시작</th>
            </tr></thead>
            <tbody>{requests.map(req => <ApiRequestRow key={req.id} request={req} targets={targets} onSelect={(traceId) => onSelect(req, traceId)} />)}</tbody>
          </table>
          {totalPages > 1 && <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
            <p className="type-caption tabular-nums text-text-muted">{total.toLocaleString()}건 중 {((shownPage - 1) * pageSize + 1).toLocaleString()}~{Math.min(shownPage * pageSize, total).toLocaleString()}</p>
            <Pagination page={page} totalPages={totalPages} onChange={onPageChange} previousLabel="이전" nextLabel="다음" />
          </div>}
        </div>;
  }
  // 개수·불러오는 중을 늘 있는 한 줄(role=status)이 말한다. 줄을 새로 끼우면 화면 낭독기가 바뀐 결과를 읽지 않았다.
  // 전체 건수는 위 요청 추이의 합계와 같으므로 조건을 걸었을 때만 화면에 보인다.
  const count = loading || !held ? '' : `${filtered ? '조건에 맞는 요청' : '전체'} ${total.toLocaleString()}건`;
  return <section aria-label="전체 요청" className={`space-y-heading ${fillScreen ? 'min-h-[calc(100dvh-10rem)]' : ''}`}>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 ref={headingRef} tabIndex={-1} className="scroll-mt-5 type-section-title text-text">전체 요청</h2>
      <p role="status" className="type-caption tabular-nums text-text-muted">
        <span className={filtered ? undefined : 'sr-only'}>{count}</span>{loading && <span className="sr-only">API 요청을 불러오는 중…</span>}
      </p>
    </div>
    {toolbar}
    {held && failure}
    {content}
  </section>;
}
