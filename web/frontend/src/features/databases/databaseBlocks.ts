import type { ChartIncident } from '../../components/charts/incidentSpans';
import type { DatabaseBlock, DatabaseKind, DatabaseWaiter } from '../../services/api';

/** 세션을 끝내는 명령. 종류마다 다르고, 모르는 종류에는 없다. */
export function killCommand(kind: DatabaseKind, session: string): string | undefined {
  if (kind === 'postgresql') return `SELECT pg_terminate_backend(${session});`;
  if (kind === 'oracle') return `ALTER SYSTEM KILL SESSION '${session}' IMMEDIATE;`;
  return kind === 'mysql' || kind === 'mariadb' || kind === 'sqlserver' ? `KILL ${session};` : undefined;
}

/** `behind`: 대기 중이면서 이 세션도 막고 있는 쿼리 수. */
export interface WaitingSession extends DatabaseWaiter { behind: number }
export interface BlockedGroup { block: DatabaseBlock; waiting: WaitingSession[] }

/** 지금 막힌 것을 오래된 것부터. 사슬은 서버가 맨 앞의 세션 하나로 묶어 준다. */
export function blockedNow(blocks: DatabaseBlock[]): { groups: BlockedGroup[]; count: number; seconds: number; tables: string[] } {
  const active = blocks.filter((block) => block.active).sort((a, b) => b.seconds - a.seconds);
  return {
    groups: active.map((block) => ({ block, waiting: block.waiters.map((session) => ({ ...session, behind: block.waiters.filter(({ waitsFor }) => waitsFor === session.id).length })) })),
    count: active.reduce((sum, { waiterCount }) => sum + waiterCount, 0),
    seconds: active[0]?.seconds ?? 0, tables: [...new Set(active.flatMap((block) => block.table ?? []))],
  };
}

/** 그래프에 띠로 그릴 수. 잠깐씩 수십 번 막힌 기간에는 오래간 것부터 그린다. 모두는 아래 기록에 있다. */
const MOST_BANDS = 12;
export const blockIncidents = (blocks: DatabaseBlock[]): ChartIncident[] => [...blocks].sort((a, b) => b.seconds - a.seconds).slice(0, MOST_BANDS)
  .map((block) => ({ id: `block-${block.id}`, name: block.table ? `${block.table} 테이블` : '막힌 쿼리', startedAt: block.startedAt, endedAt: block.lastAt, label: '막힌 쿼리', tone: 'attn' }));
