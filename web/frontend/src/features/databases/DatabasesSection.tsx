import { Link } from 'react-router-dom';
import { CELL_SECONDARY, NoValue, ResourceTable, Section, StatusLight } from '../../components/common';
import type { DatabaseStatus } from '../../services/api';
import { databasePath, serverPath } from '../servers/serverPaths';
import type { ServerRow } from '../servers/serverStatus';
import { byDatabaseState, databaseState, formatCount, formatRate, formatResponse, kindText } from './databaseValues';

const value = (now: number | undefined, format: (value: number) => string, unit?: string) => now === undefined
  ? <NoValue reason="지금 값 없음" className="text-text-faint" /> : <>{format(now)}{unit && <span className="ml-1 text-text-faint">{unit}</span>}</>;

/** 서버 개요의 DB 목록. 줄을 누르면 DB 탭이 그 DB로 열린다. */
export function DatabasesSection({ row }: { row: ServerRow }) {
  const rows = [...row.targets.databases].sort(byDatabaseState);
  const connections = ({ now }: DatabaseStatus) => value(now?.connections, (count) => now?.maxConnections === undefined ? formatCount(count) : `${formatCount(count)} / ${formatCount(now.maxConnections)}`);
  return (
    <Section title="DB" meta={`${rows.length}개`} actions={<Link to={serverPath(row.server.id, 'databases')} className="inline-flex min-h-11 items-center type-caption text-text-muted link-underline sm:min-h-0">DB 보기</Link>}>
      <ResourceTable ariaLabel="DB 요약" rows={rows} rowKey={(db) => db.id} columns={[
        { key: 'name', label: '이름', render: (db) => <>
          <Link data-row-link to={databasePath(row.server.id, db.id)} className="block wrap-anywhere type-label text-text">{db.name}</Link>
          <span className={`block text-text-muted ${CELL_SECONDARY}`}>{kindText(db)}</span>
        </> },
        { key: 'state', label: '상태', className: 'w-40 @2xl:w-64', render: (db) => { const { state, detail } = databaseState(db); return <StatusLight tone={state} label={detail} />; } },
        { key: 'queries', label: '초당 쿼리', align: 'right', className: 'w-32', hideBelow: '@3xl', render: ({ now }) => value(now?.queriesPerSecond, formatRate) },
        { key: 'response', label: '평균 응답 시간', align: 'right', className: 'w-36', hideBelow: '@2xl', render: ({ now }) => value(now?.responseMs, formatResponse, 'ms') },
        { key: 'connections', label: '접속 수', align: 'right', className: 'w-32', hideBelow: '@4xl', render: connections },
      ]} />
    </Section>
  );
}
