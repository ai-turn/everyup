import { useState, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import { ContainerName, ListMore, Tooltip } from '../../../components/common';
import { chartCardClass } from '../../../components/charts/chartTheme';
import { Skeleton } from '../../../components/skeleton';
import { useBreakpoint } from '../../../hooks/useMediaQuery';
import type { ServerTarget } from '../serverTargets';

interface Column { key: string; label: ReactNode; /** 화면 낭독기가 값 앞에 읽는 이름. */ name: string; /** 값 칸의 폭. */ width: string }

/**
 * 차트 옆의 대상별 수치: 차트와 같은 데이터를 앱과 컨테이너마다 센 것이고, 누르면 그 대상으로 좁힌다. 대상별 로그와 대상별 요청이 쓴다.
 * 순서는 부르는 쪽이 정한다. 대상이 많으면 `limit`줄까지 보이고(`더 보기`도 한 줄이다) 나머지는 그 자리에서 펼친다. 상자 안에 스크롤을 두지 않는다.
 */
export function TargetCounts({ title, columns, rows, limit, foldOnPhone = false, onPick }: {
  title: string;
  columns: Column[];
  /** 값을 아직 받지 못했으면 `values`가 없다. */
  rows: { target: ServerTarget; values?: ReactNode[] }[];
  limit: number;
  /** 휴대폰에서 제목 한 줄로 접어 둔다. */
  foldOnPhone?: boolean;
  onPick: (id: string) => void;
}) {
  const wide = useBreakpoint('sm');
  const [open, setOpen] = useState(false);
  const [all, setAll] = useState(false);
  const fits = rows.length <= limit;
  const shown = all || fits ? rows : rows.slice(0, limit - 1);
  const loading = rows.some((row) => !row.values);
  const expanded = wide || !foldOnPhone || open;
  return (
    <section className={`min-w-0 self-start sm:min-h-full sm:pt-5 sm:pb-3 ${foldOnPhone ? 'max-sm:py-2' : 'max-sm:py-4'} ${chartCardClass}`} aria-label={title}>
      <div className="flex items-center gap-3 px-5 type-caption text-text-faint">
        <h2 className="mr-auto type-card-title whitespace-nowrap text-text">
          {wide || !foldOnPhone ? title : (
            <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="-my-1 inline-flex min-h-11 cursor-pointer items-center gap-1.5 text-left">
              {title}<ChevronDown className={`text-text-muted transition-transform ${open ? 'rotate-180' : ''}`} />
            </button>
          )}
        </h2>
        {expanded && columns.map(({ key, label, width }) => <span key={key} className={`flex shrink-0 justify-end ${width}`}>{label}</span>)}
      </div>
      {expanded && (
        <ul className="mt-1 px-3">
          {loading ? shown.map(({ target }) => <li key={target.id} className="flex h-9 items-center px-2"><Skeleton className="h-4 w-full rounded" /></li>)
            : shown.map(({ target, values }) => (
              <li key={target.id}>
                <Tooltip content={target.name} overflow>
                  <button type="button" onClick={() => onPick(target.id)} className="flex min-h-9 w-full cursor-pointer items-center gap-3 rounded-md px-2 text-left type-body text-text transition-colors hover:bg-surface-hover active:bg-surface-active max-sm:min-h-11">
                    <span data-overflow className="mr-auto min-w-0 truncate">{target.kind === 'container' ? <ContainerName name={target.name} /> : target.name}</span>
                    {columns.map(({ key, name, width }, index) => (
                      <span key={key} className={`shrink-0 whitespace-nowrap text-right tabular-nums ${width}`}><span className="sr-only">{name} </span>{values![index]}</span>
                    ))}
                  </button>
                </Tooltip>
              </li>
            ))}
        </ul>
      )}
      {expanded && !loading && !fits && <div className="px-1"><ListMore expanded={all} label={all ? '접기' : `${rows.length - shown.length}개 더 보기`} onToggle={() => setAll(!all)} /></div>}
    </section>
  );
}
