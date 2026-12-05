import { Fragment, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { tableRowLinkHandlers } from '../../utils/tableRowLink';
import { HIDE_BELOW, type HideBelow } from './tableColumns';

export interface ResourceColumn<T> {
  key: string;
  label: ReactNode;
  /**
   * 열 역할은 폭으로 정한다. 고정 열(토글·작업·아이콘·심각도·숫자)은 `w-*`를 준다.
   * 폭이 없는 열은 글자 열이다: 남는 폭을 나눠 갖는다. 글자 열은 어느 폭에서나 하나 이상 남고, 고정 폭은 그 열이 숨지 않는 폭에만 준다(`@sm:w-36`).
   * 넘치는 글자: 이름·이메일·문장처럼 행의 주인공은 줄을 바꾼다(`wrap-anywhere`). 한 줄로 둘 보조 값(IP, 만든 사람)은
   * `truncate`를 `<Tooltip content overflow>`로 감싼다 — 잘렸을 때만 힌트가 생기고 키보드·탭으로도 열린다(DESIGN.md §7).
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
  // table-bleed: 셀 패딩만큼 바깥으로 펼쳐 글자를 본문 정렬선에 맞춘다(§4.5).
  // 가로 스크롤 감싸개는 두지 않는다(§3.9): table-fixed + 우선순위로 어느 폭에서나 목록 폭 안에 맞는다.
  const cls = (column: ResourceColumn<T>) => `${column.hideBelow ? HIDE_BELOW[column.hideBelow] : ''} ${column.className ?? ''}`;
  // 펼침 행은 보이는 열만큼만 걸친다. 숨은 열까지 걸치면 table-fixed가 폭 없는 숨은 열에 남는 폭을 나눠 준다.
  const tableRef = useRef<HTMLTableElement>(null);
  const [span, setSpan] = useState(columns.length);
  useLayoutEffect(() => {
    const table = tableRef.current;
    if (!renderDetails || !table) return;
    const count = () => setSpan([...table.tHead!.rows[0].cells].filter((th) => getComputedStyle(th).display !== 'none').length);
    count();
    const observer = new ResizeObserver(count);
    observer.observe(table.parentElement!);
    return () => observer.disconnect();
  }, [renderDetails, columns.length]);
  return <div className="@container table-bleed">
    <table ref={tableRef} aria-label={ariaLabel} className="w-full table-fixed border-b border-border text-sm">
      <thead className="type-label-sm text-text-faint"><tr>{columns.map((column) =>
        <th key={column.key} scope="col" className={`px-4 pt-2.5 pb-2 font-medium ${column.align ? 'text-right' : 'text-left'} ${cls(column)}`}>{column.label}</th>,
      )}</tr></thead>
      <tbody>{rows.map((row) => {
        const details = renderDetails?.(row);
        return <Fragment key={rowKey(row)}><tr {...tableRowLinkHandlers} className="table-row-link border-t border-border align-middle transition-colors hover:bg-surface-hover">{columns.map((column) =>
          <td key={column.key} className={`min-w-0 px-4 py-2 ${column.align ? 'text-right tabular-nums' : 'text-left'} ${cls(column)}`}>{column.render(row)}</td>,
        )}</tr>{details && <tr><td colSpan={span} className="p-4">{details}</td></tr>}</Fragment>;
      })}</tbody>
    </table>
  </div>;
}
