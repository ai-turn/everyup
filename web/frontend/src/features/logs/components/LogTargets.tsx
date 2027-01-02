import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { ContainerName, ListMore, NoValue, Tooltip } from '../../../components/common';
import { chartCardClass } from '../../../components/charts/chartTheme';
import { Skeleton } from '../../../components/skeleton';
import { useBreakpoint } from '../../../hooks/useMediaQuery';
import type { LogLevel, LogTargetCount } from '../../../services/api';
import { ownerOf, type ServerTarget } from '../../servers/serverTargets';
import { LevelLabel } from './LevelLabel';

const LEVELS = ['error', 'warn'] as const;
/** 옆의 차트와 키가 같은 줄 수. 나머지는 그 자리에서 펼친다(상자 안에 스크롤을 두지 않는다). */
const PREVIEW = 4;

/**
 * 대상별 로그: 로그 발생량과 같은 로그를 앱과 컨테이너마다 센 error·warn 건수. 많은 순이고, 누르면 그 대상으로 좁힌다.
 * 휴대폰에서는 차트처럼 제목 한 줄로 접어 둔다. 펼쳐 두면 첫 로그가 화면 밖으로 밀린다.
 */
export function LogTargets({ targets, counts, level, filtered, onPick }: {
  targets: ServerTarget[];
  /** 아직 받지 못했으면 없다. */
  counts?: LogTargetCount[];
  /** 레벨 필터. 걸러진 레벨의 건수는 0이 아니라 모르는 값이다. */
  level: LogLevel | '';
  filtered: boolean;
  onPick: (id: string) => void;
}) {
  const wide = useBreakpoint('sm');
  const [open, setOpen] = useState(false);
  const [all, setAll] = useState(false);
  const countOf = new Map(counts?.map((count) => [ownerOf(targets, count)?.id, count]));
  const rows = targets.map((target) => ({ target, count: countOf.get(target.id) }))
    .sort((a, b) => (b.count?.error ?? -1) - (a.count?.error ?? -1) || (b.count?.warn ?? -1) - (a.count?.warn ?? -1) || a.target.name.localeCompare(b.target.name));
  // 하나만 남기고 접지 않는다. `1개 더 보기`가 그 한 줄만큼 자리를 쓴다.
  const shown = all || rows.length <= PREVIEW + 1 ? rows : rows.slice(0, PREVIEW);
  const expanded = wide || open;
  const title = '대상별 로그';
  return (
    <section className={`min-w-0 self-start max-sm:py-2 sm:min-h-full sm:py-4 ${chartCardClass}`} aria-label={title}>
      <div className="flex items-center gap-3 px-5 type-caption text-text-faint">
        <h2 className="mr-auto type-card-title text-text">
          {wide ? title : (
            <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="-my-1 inline-flex min-h-11 cursor-pointer items-center gap-1.5 text-left">
              {title}<ChevronDown className={`text-text-muted transition-transform ${open ? 'rotate-180' : ''}`} />
            </button>
          )}
        </h2>
        {expanded && LEVELS.map((name) => <span key={name} className="flex w-16 justify-end"><LevelLabel level={name} /></span>)}
      </div>
      {expanded && (
        <ul className="mt-1 px-3">
          {!counts ? Array.from({ length: Math.min(PREVIEW, targets.length) }, (_, i) => <li key={i} className="flex h-9 items-center px-2"><Skeleton className="h-4 w-full rounded" /></li>)
            : shown.map(({ target, count }) => (
              <li key={target.id}>
                <Tooltip content={target.name} overflow>
                  <button type="button" onClick={() => onPick(target.id)} className="flex min-h-9 w-full cursor-pointer items-center gap-3 rounded-md px-2 text-left type-body text-text transition-colors hover:bg-surface-hover active:bg-surface-active max-sm:min-h-11">
                    <span data-overflow className="mr-auto min-w-0 truncate">{target.kind === 'container' ? <ContainerName name={target.name} /> : target.name}</span>
                    {LEVELS.map((name) => (
                      <span key={name} className="w-16 shrink-0 text-right tabular-nums">
                        <span className="sr-only">{name} </span>
                        {count && (!level || level === name) ? count[name].toLocaleString()
                          : <NoValue focusable={false} className="text-text-muted" reason={level && level !== name ? '레벨 필터에서 제외됨' : filtered ? '조건에 맞는 로그 없음' : '이 기간에 받은 로그 없음'} />}
                      </span>
                    ))}
                  </button>
                </Tooltip>
              </li>
            ))}
        </ul>
      )}
      {expanded && counts && rows.length > PREVIEW + 1 && <div className="px-1"><ListMore expanded={all} label={all ? '접기' : `${rows.length - PREVIEW}개 더 보기`} onToggle={() => setAll(!all)} /></div>}
    </section>
  );
}
