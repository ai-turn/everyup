import { useState } from 'react';
import { CopyButton, ListMore, ResourceTable, Section, Tooltip } from '../../components/common';
import { StatusShape } from '../../components/common/StatusShape';
import type { DatabaseBlock, DatabaseKind, DatabaseSession } from '../../services/api';
import { useRetentionNote } from '../../hooks/useRetentionNote';
import { copyOrWarn } from '../../hooks/useClipboardCopy';
import { formatTableTime, hasDatedTimes } from '../../utils/incidentFormat';
import { blockedNow, killCommand, type BlockedGroup } from './databaseBlocks';
import { elapsedText } from './databaseValues';
import { SqlText } from './SqlText';

const WAITING_SHOWN = 5;
const who = ({ user, client }: DatabaseSession) => [user, client].filter(Boolean).join(' · ') || '알 수 없는 사용자';

function SessionRow({ session, seconds, blocking = false, note }: { session: DatabaseSession; seconds?: number; blocking?: boolean; note?: React.ReactNode }) {
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-4 gap-y-intra border-t border-border py-3 @3xl:grid-cols-[6.5rem_minmax(0,1fr)_12rem_6rem]">
      <span className={`type-label ${blocking ? 'text-attn-text' : 'text-text-muted'}`}>{blocking ? '막고 있음' : '대기 중'}</span>
      <div className="min-w-0 space-y-intra @max-3xl:order-last @max-3xl:col-span-2">
        {session.query ? <Tooltip content={session.query} overflow><span className="block min-w-0"><SqlText text={session.query} /></span></Tooltip> : <span className="type-caption text-text-muted">쿼리를 알 수 없음</span>}
        {note && <div className="flex flex-wrap items-center gap-x-3 type-caption text-text-muted">{note}</div>}
        <span className="block type-caption text-text @3xl:hidden">{who(session)}</span>
      </div>
      <span className="hidden min-w-0 wrap-anywhere type-caption text-text @3xl:block">{who(session)}</span>
      <span className="text-right type-caption tabular-nums text-text">{seconds !== undefined && elapsedText(seconds)}</span>
    </li>
  );
}

function BlockedGroupRows({ kind, group: { block, waiting } }: { kind: DatabaseKind; group: BlockedGroup }) {
  const [expanded, setExpanded] = useState(false);
  const { blocker } = block;
  const command = killCommand(kind, blocker.id);
  const unseen = block.waiterCount - block.waiters.length;
  const rest = waiting.length - WAITING_SHOWN;
  return (
    <>
      <ul>
        <SessionRow blocking session={blocker} seconds={blocker.transactionSeconds} note={<>
          <span>{blocker.idle && '커밋하지 않은 트랜잭션 · '}세션 {blocker.id}</span>
          {command && <CopyButton onCopy={() => copyOrWarn(command)} title="세션 종료 명령 복사" hint={command}
            className="inline-flex min-h-11 cursor-pointer items-center gap-1 text-text link-underline sm:min-h-0 [&_svg]:size-3.5">세션 종료 명령 복사</CopyButton>}
        </>} />
        {(expanded ? waiting : waiting.slice(0, WAITING_SHOWN)).map((session) => (
          <SessionRow key={session.id} session={session} seconds={session.seconds} note={session.behind > 0 && <span>이 쿼리도 {session.behind}개를 막고 있음</span>} />
        ))}
      </ul>
      {rest > 0 && <ListMore expanded={expanded} onToggle={() => setExpanded((value) => !value)} label={expanded ? '접기' : `대기 중인 쿼리 ${rest}개 더 보기`} />}
      {unseen > 0 && (expanded || rest <= 0) && <p className="border-t border-border py-3 type-caption text-text-muted">이 밖에 {unseen}개가 더 기다리고 있습니다.</p>}
    </>
  );
}

/** 지금 막힌 쿼리. 지난 시간을 보고 있어도 둔다. 막은 쪽이 먼저다: 끝내야 할 세션이 첫 줄에 있다. 막힌 것이 없으면 카드도 없다. */
export function BlockedQueriesCard({ kind, blocks }: { kind: DatabaseKind; blocks: DatabaseBlock[] }) {
  const { groups, count, seconds, tables } = blockedNow(blocks);
  if (groups.length === 0) return null;
  return (
    <section data-layout-card aria-label="지금 막힌 쿼리" className="@container surface-card px-4 pt-4 pb-1 sm:px-5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pb-3">
        <h2 className="flex items-center gap-2 type-section-title text-text"><StatusShape tone="warn" size={10} />지금 막힌 쿼리 {count}개</h2>
        <span className="type-caption tabular-nums text-text-muted">{elapsedText(seconds)}째{tables.length > 0 && ` · ${tables.slice(0, 3).join(', ')} 테이블`}</span>
      </div>
      {groups.map((group) => <BlockedGroupRows key={group.block.id} kind={kind} group={group} />)}
    </section>
  );
}

/** 기간 안에 있었던 것의 짧은 기록. `current`(카드에 나온 것)는 다시 적지 않는다. */
export function BlockedHistory({ blocks, current, window }: { blocks: DatabaseBlock[]; current: DatabaseBlock[]; window: [number, number] }) {
  const retention = useRetentionNote('databases', window);
  const [expanded, setExpanded] = useState(false);
  const ended = blocks.filter(({ id }) => !current.some((block) => block.active && block.id === id));
  if (ended.length === 0) return null;
  const dated = hasDatedTimes(ended.map((block) => block.startedAt));
  const rest = ended.length - WAITING_SHOWN;
  return (
    <Section title="막힌 쿼리 기록" meta={[`${ended.length}건`, retention?.text].filter(Boolean).join(' · ')}>
      <ResourceTable ariaLabel="막힌 쿼리 기록" rows={expanded ? ended : ended.slice(0, WAITING_SHOWN)} rowKey={(block) => block.id} columns={[
        { key: 'at', label: '시작', className: 'w-24 @2xl:w-40', render: (block) => <span className="type-caption tabular-nums text-text">{formatTableTime(block.startedAt, dated)}</span> },
        { key: 'blocker', label: '막은 쿼리', render: ({ blocker, table }) => <div className="min-w-0 space-y-intra">
          {blocker.query ? <Tooltip content={blocker.query} overflow><span className="block min-w-0"><SqlText text={blocker.query} /></span></Tooltip> : <span className="type-caption text-text-muted">쿼리를 알 수 없음</span>}
          <span className="block type-caption text-text-muted">{[who(blocker), table && `${table} 테이블`].filter(Boolean).join(' · ')}</span>
        </div> },
        { key: 'count', label: '대기한 쿼리', align: 'right', className: 'w-28', hideBelow: '@2xl', render: (block) => <span className="type-caption text-text">{block.waiterCount}개</span> },
        { key: 'seconds', label: '지속 시간', align: 'right', className: 'w-24 @2xl:w-28', render: (block) => <span className="type-caption text-text">{elapsedText(block.seconds)}</span> },
      ]} />
      {rest > 0 && <ListMore expanded={expanded} onToggle={() => setExpanded((value) => !value)} label={expanded ? '접기' : `${rest}건 더 보기`} />}
    </Section>
  );
}
