import { useRef, type DragEvent, type KeyboardEvent } from 'react';
import { GripVertical, X } from 'lucide-react';
import { IconButton, Input } from '../../components/common';
import type { UptimeMonitor } from '../../services/api';
import { moveRow, type EditorRow } from './editorRows';

/** 모니터의 EveryUp 안 주소. 편집기에서만 보이고 공개 페이지에는 나가지 않는다. */
function targetOf(monitor: UptimeMonitor): string {
  if (monitor.type === 'push') return `하트비트, 유예 ${Math.round((monitor.gracePeriod ?? 0) / 60)}분`;
  return monitor.port ? `${monitor.url}:${monitor.port}` : monitor.url;
}

/**
 * 공개 모니터 목록(목업 §3.2): 왼쪽은 EveryUp 안의 이름과 주소, 오른쪽은 공개 페이지에 보일 이름. 손잡이를 끌거나,
 * 손잡이에 포커스를 두고 위·아래 방향키로 순서를 바꾼다. 구역 제목 줄은 선택이고 ✕로 지운다.
 */
export function MonitorRowsEditor({ rows, monitors, onChange }: { rows: EditorRow[]; monitors: Map<string, UptimeMonitor>; onChange: (rows: EditorRow[]) => void }) {
  const dragFrom = useRef<number | null>(null);
  const update = (index: number, patch: Partial<EditorRow>) => onChange(rows.map((row, i) => (i === index ? { ...row, ...patch } as EditorRow : row)));

  const onDrop = (event: DragEvent, to: number) => {
    event.preventDefault();
    if (dragFrom.current !== null) onChange(moveRow(rows, dragFrom.current, to));
    dragFrom.current = null;
  };
  const onGripKey = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const to = event.key === 'ArrowUp' ? index - 1 : event.key === 'ArrowDown' ? index + 1 : null;
    if (to === null || to < 0 || to >= rows.length) return;
    event.preventDefault();
    onChange(moveRow(rows, index, to));
    // The row re-renders at its new place; keep the focus on its grip.
    requestAnimationFrame(() => (document.querySelector(`[data-grip="${rows[index].key}"]`) as HTMLElement | null)?.focus());
  };

  return (
    <ul className="rounded-lg border border-border-strong">
      {rows.map((row, index) => {
        const monitor = row.kind === 'monitor' ? monitors.get(row.serviceId) : undefined;
        const grip = (
          <button
            type="button"
            data-grip={row.key}
            aria-label={`${row.kind === 'section' ? `구역 ${row.name}` : monitor?.name ?? ''} 순서 바꾸기. 위아래 방향키로 옮깁니다`}
            onKeyDown={(event) => onGripKey(event, index)}
            className="flex size-8 cursor-grab items-center justify-center rounded-md text-text-faint hover:bg-surface-hover hover:text-text active:cursor-grabbing"
          >
            <GripVertical />
          </button>
        );
        return (
          <li
            key={row.key}
            draggable
            onDragStart={() => { dragFrom.current = index; }}
            onDragOver={(event) => event.preventDefault()}
            onDrop={(event) => onDrop(event, index)}
            className="grid grid-cols-[1rem_minmax(0,1fr)_minmax(0,1fr)_2rem] items-center gap-label border-t border-border px-2.5 py-2 first:border-t-0"
          >
            {row.kind === 'section' ? (
              <>
                <IconButton icon={X} label={`구역 ${row.name || '제목'} 지우기`} size="sm" tone="quiet" className="-ml-2" onClick={() => onChange(rows.filter((_, i) => i !== index))} />
                <span className="type-label-sm text-text-muted">구역 제목</span>
                <Input aria-label="구역 제목" value={row.name} placeholder="예: API" className="h-8!" onChange={(event) => update(index, { name: event.target.value })} />
              </>
            ) : (
              <>
                <input
                  type="checkbox"
                  checked={row.checked}
                  aria-label={`${monitor?.name ?? ''} 공개`}
                  onChange={(event) => update(index, event.target.checked && !row.name.trim() ? { checked: true, name: monitor?.name ?? '' } : { checked: event.target.checked })}
                  className="size-4 cursor-pointer accent-accent"
                />
                <span className={`min-w-0 ${row.checked ? '' : 'opacity-60'}`}>
                  <span className="block truncate type-label text-text">{monitor?.name}</span>
                  <span className="block truncate font-mono text-xs text-text-faint">{monitor ? targetOf(monitor) : ''}</span>
                </span>
                <Input aria-label={`${monitor?.name ?? ''} 표시 이름`} value={row.name} placeholder="표시 이름" disabled={!row.checked} invalid={row.checked && !row.name.trim()} className="h-8!" onChange={(event) => update(index, { name: event.target.value })} />
              </>
            )}
            {grip}
          </li>
        );
      })}
    </ul>
  );
}
