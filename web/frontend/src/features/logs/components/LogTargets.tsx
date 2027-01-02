import { NoValue } from '../../../components/common';
import type { LogLevel, LogTargetCount } from '../../../services/api';
import { TargetCounts } from '../../servers/components/TargetCounts';
import { ownerOf, type ServerTarget } from '../../servers/serverTargets';
import { LevelLabel } from './LevelLabel';

const LEVELS = ['error', 'warn'] as const;
const COLUMNS = LEVELS.map((level) => ({ key: level, name: level, label: <LevelLabel level={level} />, width: 'w-16' }));

/**
 * 대상별 로그: 로그 발생량과 같은 로그를 앱과 컨테이너마다 센 error·warn 건수. 구간을 고르면 그 구간의 건수다. 많은 순이고, 네 줄이면 옆의 차트와 키가 같다.
 * 휴대폰에서는 차트처럼 접어 둔다. 펼쳐 두면 첫 로그가 화면 밖으로 밀린다.
 */
export function LogTargets({ targets, counts, picked, level, filtered, onPick }: {
  targets: ServerTarget[];
  /** 아직 받지 못했으면 없다. */
  counts?: LogTargetCount[];
  /** 차트에서 고른 구간의 번호. 로그가 없던 구간이면 -1이다. */
  picked?: number;
  /** 레벨 필터. 걸러진 레벨의 건수는 0이 아니라 모르는 값이다. */
  level: LogLevel | '';
  filtered: boolean;
  onPick: (id: string) => void;
}) {
  const countOf = new Map(counts?.map((count) => [ownerOf(targets, count)?.id, count]));
  const rows = targets.map((target) => {
    const all = countOf.get(target.id);
    return { target, count: all && picked !== undefined ? { error: all.errors[picked] ?? 0, warn: all.warns[picked] ?? 0 } : all };
  })
    .sort((a, b) => (b.count?.error ?? -1) - (a.count?.error ?? -1) || (b.count?.warn ?? -1) - (a.count?.warn ?? -1) || a.target.name.localeCompare(b.target.name));
  return (
    <TargetCounts title="대상별 로그" columns={COLUMNS} limit={4} foldOnPhone picked={picked !== undefined} onPick={onPick} rows={rows.map(({ target, count }) => ({
      target,
      values: counts && LEVELS.map((name) => count && (!level || level === name) ? count[name].toLocaleString()
        : <NoValue focusable={false} className="text-text-muted" reason={level && level !== name ? '레벨 필터에서 제외됨' : filtered ? '조건에 맞는 로그 없음' : '이 기간에 받은 로그 없음'} />),
    }))} />
  );
}
