import type { ReactNode } from 'react';
import { ContainerName } from '../../../components/common/ContainerName';
import { Tooltip } from '../../../components/common/Tooltip';
import { formatDateTime } from '../../../utils/incidentFormat';
import { LEVEL_BASE, LEVEL_TEXT, MESSAGE_TEXT } from '../logLevelStyle';

/**
 * 로그 목록의 행 틀: 행 사이 선, 높이 40px(한 줄), 가로 안쪽 16px(`row-inset`, 표의 칸과 같다). hover 채움과 구분선이 같은 x에서 끝난다.
 * 서버 개요의 최근 오류 로그, 컨테이너 개요의 최근 로그, 로그 탭이 같은 틀이다(DESIGN.md §4.5 로그 행).
 */
export const LOG_LIST = '@container border-t border-border';
export const LOG_ROW = 'row-inset block border-b border-border py-2.5 transition-[background-color]';

/**
 * 행을 펼친 내용(값·표·원본 JSON)의 들여쓰기: 메시지 열 시작에 맞춘다. 시각 칸(64·128px) + 간격 12 + 레벨 48 + 간격 12.
 * 아래 LogLine의 칸 폭과 한 쌍이라 여기 둔다 — 행 왼쪽 끝에서 시작하면 시각 칸 아래로 밀려 들어간 것처럼 보였다.
 */
export const LOG_DETAIL_INDENT = '@lg:pl-34';
export const LOG_DETAIL_INDENT_DATED = '@lg:pl-50';

/**
 * 로그 한 줄: 시각(mono 12, 오늘만 있으면 64px, 날짜가 붙으면 128px) · 레벨(mono 12/500) · 출처(앱·컨테이너 이름, 있을 때만) · 메시지(mono 13).
 * 출처는 요청 칸이 있는 목록(서버의 로그 탭)에서 160px, 없으면 224px이다.
 * 메시지는 말줄임 한 줄이고, `wrap`이면(로그 탭) 줄을 바꿔 다 보인다. 놓인 자리가 좁으면(@container 32rem 미만) 메시지가 다음 줄 전체 폭이다.
 * request는 메시지 오른쪽의 요청 칸이다(로그 탭만). 폭이 고정이라 행마다 경로·상태 코드·트레이스가 같은 x에 서고, 비어도 자리를 지킨다.
 * 자리가 48rem보다 좁으면 메시지 아래로 내려간다. children은 줄 끝 조작(펼침)이다.
 */
export function LogLine({ time, dated, level, source, container = false, message, repeat = 1, wrap = false, previewLines = 1, request, children }: {
  time: string;
  /** 목록에 날짜가 붙는 시각이 있다(`hasDatedTimes`). 목록 안에서는 칸 폭이 하나라 레벨·메시지 열이 맞는다. */
  dated: boolean;
  level: string;
  source?: string;
  /** 출처가 컨테이너다: 프로젝트를 흐리게 그리고 좁으면 거기부터 줄인다. */
  container?: boolean;
  message: string;
  repeat?: number;
  wrap?: boolean;
  previewLines?: 1 | 2;
  /** 넘기지 않으면 칸이 없다. 이 행에만 없으면 null이다. */
  request?: ReactNode;
  children?: ReactNode;
}) {
  const messageText = MESSAGE_TEXT[level] ?? MESSAGE_TEXT.info;
  return (
    <div className={`flex flex-wrap items-start gap-x-3 gap-y-1 ${request === undefined ? '@lg:flex-nowrap' : '@3xl:flex-nowrap'}`}>
      <time dateTime={time} className={`icon-lead shrink-0 font-mono type-caption tabular-nums text-text-faint ${dated ? '@lg:w-32' : 'w-16'}`}>{formatDateTime(time)}</time>
      <span className={`${LEVEL_BASE} icon-lead ${LEVEL_TEXT[level] ?? LEVEL_TEXT.info}`}>{level}</span>
      {source && <span className={`min-w-0 shrink-0 truncate type-body text-text-muted @lg:w-32 ${request === undefined ? '@3xl:w-56' : '@3xl:w-40'}`}>{container ? <ContainerName name={source} /> : source}</span>}
      {/* pre-wrap은 스택 트레이스의 줄을 지킨다. */}
      {wrap ? <p className={`min-w-0 flex-1 font-mono text-sm ${messageText} @max-lg:order-last @max-lg:basis-full whitespace-pre-wrap wrap-break-word`}>{message}</p>
        // 잘린 메시지는 힌트로 전체를 보인다(잘렸을 때만 생긴다).
        : <Tooltip content={message} overflow><p className={`min-w-0 flex-1 font-mono text-sm ${messageText} @max-lg:order-last @max-lg:basis-full ${previewLines === 2 ? "line-clamp-2 wrap-anywhere" : "@max-lg:line-clamp-2 @max-lg:wrap-anywhere @lg:truncate"}`}>{message}</p></Tooltip>}
      {repeat > 1 && <span className="icon-lead shrink-0 type-caption tabular-nums text-text-muted"><span aria-hidden="true">×{repeat}</span><span className="sr-only">{repeat}회 반복</span></span>}
      {request !== undefined && <div className={`order-last min-w-0 basis-full empty:hidden @3xl:order-none @3xl:shrink-0 @3xl:basis-56 @3xl:pl-0 @3xl:empty:block ${dated ? LOG_DETAIL_INDENT_DATED : LOG_DETAIL_INDENT}`}>{request}</div>}
      {children}
    </div>
  );
}
