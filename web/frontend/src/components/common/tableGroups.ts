// 행 묶음(날짜 머리 행) 도우미. ResourceTable의 groupLabel과 발송 이력 표가 같이 쓴다.
import { format, isSameDay } from 'date-fns';

/** 날짜 묶음의 이름(`오늘 · 12월 19일`, `어제 · 12월 18일`, `12월 17일`, 올해가 아니면 `2025년 12월 30일`). 발송 이력과 감사 로그가 같이 쓴다. */
export function dateGroupLabel(d: Date, now = new Date()): string {
  const day = format(d, d.getFullYear() === now.getFullYear() ? 'M월 d일' : 'yyyy년 M월 d일');
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (isSameDay(d, now)) return `오늘 · ${day}`;
  if (isSameDay(d, yesterday)) return `어제 · ${day}`;
  return day;
}

/** 이웃한 행을 이름이 같은 것끼리 묶는다. 순서는 그대로다(정렬은 부르는 쪽이 한다). */
export function groupRows<T>(rows: T[], label: (row: T) => string): { label: string; rows: T[] }[] {
  const groups: { label: string; rows: T[] }[] = [];
  for (const row of rows) {
    const name = label(row);
    const last = groups[groups.length - 1];
    if (last?.label === name) last.rows.push(row); else groups.push({ label: name, rows: [row] });
  }
  return groups;
}
