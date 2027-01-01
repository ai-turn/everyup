import type { ChartIncident } from '../../components/charts/incidentSpans';
import type { DatabaseBlock, DatabaseKind, DatabaseSession } from '../../services/api';

/** 세션을 끝내는 명령. 종류마다 다르고, 모르는 종류에는 없다. */
export function killCommand(kind: DatabaseKind, session: string): string | undefined {
  if (kind === 'postgresql') return `SELECT pg_terminate_backend(${session});`;
  return kind === 'mysql' || kind === 'mariadb' || kind === 'sqlserver' ? `KILL ${session};` : undefined;
}

const overlaps = (a: DatabaseBlock, b: DatabaseBlock) => a.startedAt <= b.lastAt && b.startedAt <= a.lastAt;
/** 사슬의 맨 앞. 막은 세션이 같은 때 다른 세션을 기다리고 있으면 원인이 아니다. 서로 기다리면(교착) 모두 원인으로 둔다. */
export function rootBlocks(blocks: DatabaseBlock[]): DatabaseBlock[] {
  const roots = blocks.filter((block) => !blocks.some((other) => other !== block && overlaps(other, block) && other.waiters.some(({ id }) => id === block.blocker.id)));
  return roots.length > 0 ? roots : blocks;
}

/** `behind`: 대기 중이면서 이 세션도 막고 있는 쿼리 수. */
export interface WaitingSession extends DatabaseSession { behind: number }
export interface BlockedGroup { block: DatabaseBlock; waiting: WaitingSession[] }

/** 지금 막힌 것을 원인마다 묶는다. 사슬의 뒤쪽은 원인 아래에 이어진다. */
export function blockedNow(blocks: DatabaseBlock[]): { groups: BlockedGroup[]; count: number; seconds: number; tables: string[] } {
  const active = blocks.filter((block) => block.active);
  const byBlocker = new Map(active.map((block) => [block.blocker.id, block]));
  const seen = new Set<string>();
  const groups = rootBlocks(active).map((block) => {
    const waiting: WaitingSession[] = [];
    const queue = [block];
    seen.add(block.blocker.id);
    for (let next = queue.shift(); next; next = queue.shift()) {
      for (const session of next.waiters) {
        if (seen.has(session.id)) continue;
        seen.add(session.id);
        const behind = byBlocker.get(session.id);
        waiting.push({ ...session, behind: behind?.waiterCount ?? 0 });
        if (behind) queue.push(behind);
      }
    }
    return { block, waiting };
  }).sort((a, b) => b.block.seconds - a.block.seconds);
  // 막은 세션 하나에서 20개까지만 온다. 나머지는 수로만 안다.
  const unseen = active.reduce((sum, block) => sum + Math.max(0, block.waiterCount - block.waiters.length), 0);
  return {
    groups, count: groups.reduce((sum, { waiting }) => sum + waiting.length, 0) + unseen,
    seconds: Math.max(0, ...active.map((block) => block.seconds)), tables: [...new Set(active.flatMap((block) => block.table ?? []))],
  };
}

/** 그래프에 띠로 그릴 수. 잠깐씩 수십 번 막힌 기간에는 오래간 것부터 그린다. 모두는 아래 기록에 있다. */
const MOST_BANDS = 12;
export const blockIncidents = (blocks: DatabaseBlock[]): ChartIncident[] => [...blocks].sort((a, b) => b.seconds - a.seconds).slice(0, MOST_BANDS)
  .map((block) => ({ id: `block-${block.id}`, name: block.table ? `${block.table} 테이블` : '막힌 쿼리', startedAt: block.startedAt, endedAt: block.lastAt, label: '막힌 쿼리', tone: 'attn' }));
