import { Fragment, useLayoutEffect, useRef, type FocusEvent, type ReactNode } from 'react';
import { tableRowLinkHandlers } from '../../utils/tableRowLink';
import { Skeleton } from '../skeleton/SkeletonBase';
import { groupRows } from './tableGroups';
import { ariaSort, type SortDir } from './ariaSort';
import { SortButton } from './SortButton';
import { GROUP_HEADER_CELL, HIDE_BELOW, STACKED_HEAD, isStacked, useVisibleColumnCount, type HideBelow } from './tableColumns';

/** 표를 불러오는 동안의 자리. 머리 줄과 행 높이가 실제 표와 같아 다 불러온 뒤 아래 내용이 밀리지 않고, 화면 낭독기에는 불러오는 중이라고 알린다. */
export function ResourceTableSkeleton({ label, rows = 3 }: { label: string; rows?: number }) {
  return (
    <div role="status" aria-busy="true" className="@container table-bleed">
      <span className="sr-only">{label} 불러오는 중…</span>
      <div aria-hidden="true" className="border-b border-border">
        {/* 좁은 폭에서는 1열 표처럼 머리 줄이 위 패딩 10px만 남는다(STACKED_HEAD). */}
        <div className="h-9 @max-lg:h-2.5" />
        {Array.from({ length: rows }, (_, index) => (
          <div key={index} className="flex h-16 items-center border-t border-border px-4"><Skeleton className="h-3 w-2/5" /></div>
        ))}
      </div>
    </div>
  );
}

// 묶은 표의 hover: 행 링크가 있는 행과 그 펼침 행이 같이 채워진다(묶지 않은 표에서 tbody 하나가 하던 일).
const GROUPED_HOVER = '[&:has([data-row-link]):hover]:bg-surface-hover [&:has([data-row-link]):has(+tr[data-details]:hover)]:bg-surface-hover';
const GROUPED_DETAILS_HOVER = '[tr:has([data-row-link]):hover+&]:bg-surface-hover [tr:has([data-row-link])+&:hover]:bg-surface-hover';

export interface ResourceColumn<T> {
  key: string;
  label: ReactNode;
  /**
   * 열 역할은 폭으로 정한다. 고정 열(토글·작업·아이콘·심각도·숫자)은 `w-*`를 준다.
   * 폭이 없는 열은 글자 열이다: 남는 폭을 나눠 갖는다. 글자 열은 어느 폭에서나 하나 이상 남고, 고정 폭은 그 열이 숨지 않는 폭에만 준다(`@sm:w-36`).
   * 넘치는 글자: 이름·이메일·문장처럼 행의 주인공은 줄을 바꾼다(`wrap-anywhere`). 한 줄로 둘 보조 값(IP, 만든 사람)은
   * `<Truncate text>`로 자른다 — 잘렸을 때만 힌트가 생기고 키보드·탭으로도 열린다(DESIGN.md §7). 행 링크 안의 글자는
   * 링크를 `<Tooltip content overflow>`로 감싸고 링크에 `truncate`를 준다. 주 값 아래의 보조 줄은 `CELL_SECONDARY`다.
   * 표가 셀마다 툴팁을 대신 달지 않는 까닭: `render`가 무엇을 그리는지 표는 모른다.
   */
  className?: string;
  /** 우선순위. 목록이 이 폭보다 좁으면 숨는다. 없으면 항상 보인다(이름·상태·작업). */
  hideBelow?: HideBelow;
  align?: 'right';
  /** 열 이름을 눌러 정렬한다. `dir`은 지금 이 열로 정렬한 방향, 아니면 null이다. 처음 누르면 큰 값부터다. */
  sort?: { dir: SortDir | null; onToggle: () => void };
  render: (row: T) => ReactNode;
}

export function ResourceTable<T>({ rows, columns, rowKey, ariaLabel, renderDetails, groupLabel }: {
  rows: T[];
  columns: ResourceColumn<T>[];
  rowKey: (row: T) => string | number;
  ariaLabel: string;
  renderDetails?: (row: T) => ReactNode;
  /** 행 묶음의 이름(감사 로그의 `오늘`·`12월 17일`). 이웃한 행끼리 이름이 같으면 한 묶음이고, 묶음마다 머리 행을 둔다. 주지 않으면 묶지 않는다. */
  groupLabel?: (row: T) => string;
}) {
  // G안 목록: 카드 셸·헤더 배경 없이 흐린 12px 열 이름, 행마다 위 헤어라인, 맨 아래 선 하나(DESIGN.md §3.1). 행은 hover 채움으로 드러난다.
  // 장애 행을 채우지 않는다 — 상태는 행 앞의 모양과 상태 단어가 말한다.
  // 머리 줄·행 구분선·hover 채움이 모두 표 폭에서 끝나고, 글자는 칸 패딩(px-4)만큼 안에 선다(§4.5).
  // 가로 스크롤 감싸개는 두지 않는다(§3.9): table-fixed + 우선순위로 어느 폭에서나 목록 폭 안에 맞는다.
  const cls = (column: ResourceColumn<T>) => `${column.hideBelow ? HIDE_BELOW[column.hideBelow] : ''} ${column.className ?? ''}`;
  // 칸은 위쪽 맞춤이라, 칸에 바로 놓인 아이콘 버튼(더보기·펼치기, 28~44px)은 첫 줄(20px) 높이만큼만 자리를 차지하게 위아래를 당긴다.
  // 첫 줄의 가운데에 서고 행을 키우지 않는다(DESIGN.md §4.5 목록 행 높이). 2026-12-07까지는 가운데 맞춤이라 버튼이 행을 57px로 키웠다.
  const CONTROL = '[&>button]:align-top [&>button.h-11]:-my-3 sm:[&>button.h-11]:-my-2.5 [&>button.h-8]:-my-1.5 max-sm:[&>button.h-8]:-my-3 [&>button.h-7]:-my-1';
  // 펼침 행과 묶음 머리 행은 보이는 열만큼만 걸친다.
  const tableRef = useRef<HTMLTableElement>(null);
  const span = useVisibleColumnCount(tableRef, columns.length, Boolean(renderDetails || groupLabel));
  // 포커스가 있던 행을 지우면(API 토큰의 `목록에서 지우기`) 그 자리에 온 다음 행으로 옮긴다. 그냥 두면 문서 처음으로 떨어져 키보드로 다시 내려와야 했다.
  const focused = useRef<{ row: Element; index: number } | null>(null);
  const trackFocus = (event: FocusEvent<HTMLTableElement>) => {
    const row = event.target.closest('tr');
    focused.current = row && { row, index: Array.from(event.currentTarget.rows).indexOf(row) };
  };
  useLayoutEffect(() => {
    if (!focused.current || focused.current.row.isConnected) return;
    const { index } = focused.current;
    focused.current = null;
    const { activeElement } = document;
    if (activeElement && activeElement !== document.body) return;
    const left = tableRef.current?.rows;
    left?.[Math.min(index, left.length - 1)]?.querySelector<HTMLElement>('a[href], button:not(:disabled)')?.focus();
  }, [rows]);
  // 1열 모드면 좁은 폭에서 머리 줄을 낭독기에만 남긴다(DESIGN.md §4.5).
  const stacked = isStacked(columns);
  const cells = (row: T) => columns.map((column) =>
    <td key={column.key} className={`min-w-0 px-4 py-3 ${CONTROL} ${column.align ? 'text-right tabular-nums' : 'text-left'} ${cls(column)}`}>{column.render(row)}</td>,
  );
  // 행마다 tbody 하나: 펼친 상세 줄이 제 행과 함께 hover로 채워진다. 채움은 행 링크(`data-row-link`)가 있는 행에만 준다 —
  // 이동하지 않는 행이 누를 수 있어 보였다. 칸은 위쪽 맞춤이다: 줄을 바꾼 칸 옆의 값이 가운데로 내려앉아 첫 줄끼리 어긋났다.
  return <div className="@container table-bleed">
    <table ref={tableRef} onFocus={trackFocus} onBlur={() => { focused.current = null; }} aria-label={ariaLabel} className="w-full table-fixed border-b border-border text-sm">
      <thead className={`type-label-sm text-text-faint ${stacked ? STACKED_HEAD : ''}`}><tr className="border-b border-border">{columns.map((column) =>
        <th key={column.key} scope="col" aria-sort={column.sort && ariaSort(column.sort.dir)} className={`px-4 pt-2.5 pb-2 font-medium ${column.align ? 'text-right' : 'text-left'} ${cls(column)}`}>
          {column.sort && typeof column.label === 'string'
            ? <SortButton label={column.label} dir={column.sort.dir} first="desc" end={Boolean(column.align)} onClick={column.sort.onToggle} />
            : <span>{column.label}</span>}
        </th>,
      )}</tr></thead>
      {groupLabel ? groupRows(rows, groupLabel).map(({ label, rows: members }) =>
        // 묶음은 tbody 하나이고 머리는 scope="rowgroup"인 th다: 낭독기가 묶음 안의 칸을 읽을 때 날짜를 같이 읽는다.
        // 그래서 hover 채움은 tbody가 아니라 행(과 바로 뒤 펼침 행)에 준다.
        <tbody key={`${label}:${rowKey(members[0])}`}>
          {/* 머리 모양은 발송 이력의 날짜 머리와 같다(DESIGN.md §4.5 날짜로 묶는 표). */}
          <tr><th scope="rowgroup" data-sticky-head colSpan={span} className={GROUP_HEADER_CELL}>{label}</th></tr>
          {members.map((row) => {
            const details = renderDetails?.(row);
            return <Fragment key={rowKey(row)}>
              <tr {...tableRowLinkHandlers} className={`table-row-link border-t border-border align-top transition-colors ${GROUPED_HOVER}`}>{cells(row)}</tr>
              {details && <tr data-details className={`transition-colors ${GROUPED_DETAILS_HOVER}`}><td colSpan={span} className="p-4">{details}</td></tr>}
            </Fragment>;
          })}
        </tbody>,
      ) : rows.map((row) => {
        const details = renderDetails?.(row);
        return <tbody key={rowKey(row)} className="[&:has([data-row-link]):hover>tr]:bg-surface-hover">
          <tr {...tableRowLinkHandlers} className="table-row-link border-t border-border align-top transition-colors">{cells(row)}</tr>
          {details && <tr className="transition-colors"><td colSpan={span} className="p-4">{details}</td></tr>}
        </tbody>;
      })}
    </table>
  </div>;
}
