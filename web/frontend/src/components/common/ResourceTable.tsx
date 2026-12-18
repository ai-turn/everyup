import { useRef, type ReactNode } from 'react';
import { tableRowLinkHandlers } from '../../utils/tableRowLink';
import { Skeleton } from '../skeleton/SkeletonBase';
import { HIDE_BELOW, STACKED_HEAD, isStacked, useVisibleColumnCount, type HideBelow } from './tableColumns';

/** 표를 불러오는 동안의 자리. 머리 줄과 행 높이가 실제 표와 같아 다 불러온 뒤 아래 내용이 밀리지 않고, 화면 낭독기에는 불러오는 중이라고 알린다. */
export function ResourceTableSkeleton({ label, rows = 3 }: { label: string; rows?: number }) {
  return (
    <div role="status" aria-busy="true" className="@container table-bleed">
      <span className="sr-only">{label} 불러오는 중…</span>
      <div aria-hidden="true" className="border-b border-border">
        {/* 좁은 폭에서는 1열 표처럼 머리 줄이 위 패딩 10px만 남는다(STACKED_HEAD). */}
        <div className="h-9 @max-lg:h-2.5" />
        {Array.from({ length: rows }, (_, index) => (
          <div key={index} className="flex h-14 items-center border-t border-border"><Skeleton className="h-3 w-2/5" /></div>
        ))}
      </div>
    </div>
  );
}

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
  render: (row: T) => ReactNode;
}

export function ResourceTable<T>({ rows, columns, rowKey, ariaLabel, renderDetails }: {
  rows: T[];
  columns: ResourceColumn<T>[];
  rowKey: (row: T) => string | number;
  ariaLabel: string;
  renderDetails?: (row: T) => ReactNode;
}) {
  // G안 목록: 카드 셸·헤더 배경 없이 흐린 12px 열 이름, 행마다 위 헤어라인, 맨 아래 선 하나(DESIGN.md §3.1). 행은 hover 채움으로 드러난다.
  // 장애 행을 채우지 않는다 — 상태는 행 앞의 모양과 상태 단어가 말한다.
  // table-bleed: 양 끝 칸의 바깥 패딩을 거둬 글자와 행 구분선을 본문 정렬선 안에 둔다. hover 채움만 16px 바깥으로 나간다(§4.5).
  // 가로 스크롤 감싸개는 두지 않는다(§3.9): table-fixed + 우선순위로 어느 폭에서나 목록 폭 안에 맞는다.
  const cls = (column: ResourceColumn<T>) => `${column.hideBelow ? HIDE_BELOW[column.hideBelow] : ''} ${column.className ?? ''}`;
  // 칸은 위쪽 맞춤이라, 칸에 바로 놓인 아이콘 버튼(더보기·펼치기, 28~44px)은 첫 줄(20px) 높이만큼만 자리를 차지하게 위아래를 당긴다.
  // 첫 줄의 가운데에 서고 행을 키우지 않는다(DESIGN.md §4.5 목록 행 높이). 2026-12-07까지는 가운데 맞춤이라 버튼이 행을 57px로 키웠다.
  const CONTROL = '[&>button]:align-top [&>button.h-11]:-my-3 sm:[&>button.h-11]:-my-2.5 [&>button.h-8]:-my-1.5 max-sm:[&>button.h-8]:-my-3 [&>button.h-7]:-my-1';
  // 펼침 행은 보이는 열만큼만 걸친다.
  const tableRef = useRef<HTMLTableElement>(null);
  const span = useVisibleColumnCount(tableRef, columns.length, Boolean(renderDetails));
  // 1열 모드면 좁은 폭에서 머리 줄을 낭독기에만 남긴다(DESIGN.md §4.5).
  const stacked = isStacked(columns);
  // 행마다 tbody 하나: 펼친 상세 줄이 제 행과 함께 hover로 채워진다. 채움은 행 링크(`data-row-link`)가 있는 행에만 준다 —
  // 이동하지 않는 행이 누를 수 있어 보였다. 칸은 위쪽 맞춤이다: 줄을 바꾼 칸 옆의 값이 가운데로 내려앉아 첫 줄끼리 어긋났다.
  return <div className="@container table-bleed">
    <table ref={tableRef} aria-label={ariaLabel} className="w-full table-fixed border-b border-border text-sm">
      <thead className={`type-label-sm text-text-faint ${stacked ? STACKED_HEAD : ''}`}><tr>{columns.map((column) =>
        <th key={column.key} scope="col" className={`px-4 pt-2.5 pb-2 font-medium ${column.align ? 'text-right' : 'text-left'} ${cls(column)}`}><span>{column.label}</span></th>,
      )}</tr></thead>
      {rows.map((row) => {
        const details = renderDetails?.(row);
        return <tbody key={rowKey(row)} className="[&:has([data-row-link]):hover>tr]:bg-surface-hover">
          <tr {...tableRowLinkHandlers} className="table-row-link border-t border-border align-top transition-colors">{columns.map((column) =>
            <td key={column.key} className={`min-w-0 px-4 py-2 ${CONTROL} ${column.align ? 'text-right tabular-nums' : 'text-left'} ${cls(column)}`}>{column.render(row)}</td>,
          )}</tr>
          {details && <tr className="transition-colors"><td colSpan={span} className="p-4">{details}</td></tr>}
        </tbody>;
      })}
    </table>
  </div>;
}
