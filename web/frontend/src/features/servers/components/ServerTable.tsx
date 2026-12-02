import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ResourceTable, Tooltip } from '../../../components/common';
import { StatusShape } from '../../../components/common/StatusShape';
import type { ServiceHistoryPoint } from '../../../services/api';
import { CRITICAL_PCT, WARNING_PCT } from '../../infrastructure/usage';
import { UptimeStrip } from '../../uptime/components/UptimeStrip';
import { worstBuckets } from '../../uptime/uptimeBuckets';
import { serverPath, type ServerCapability } from '../serverPaths';
import { collectedText, connectionText, emptyReason, missingText } from '../serverText';
import { STATE_LABEL, type ServerMetric, type ServerRow } from '../serverStatus';
import { RefreshCwOff } from 'lucide-react';

const percent = (value: number, digits: number) => `${value.toFixed(digits)}%`;

/** 수치를 내는 기능. 이 기능에 연결된 대상이 없으면 그 칸은 비우고, 이름 아래에 한 번만 `… 미연결`이라고 적는다. */
const METRIC_SOURCE: Record<ServerMetric, ServerCapability> = {
  cpu: 'infrastructure', memory: 'infrastructure', disk: 'infrastructure', uptime: 'uptime', errorLogs: 'logs',
};

const STATE_TEXT = { error: 'text-crit-text', warn: 'text-attn-text', healthy: 'text-text-muted', idle: 'text-text-faint' } as const;

/**
 * 값이 없는 까닭은 셋이다. 연결한 대상이 없으면 빈 칸, 연결했지만 값이 아직 없으면 `-`, 조회에 실패했으면 표시를 둔다.
 * 마우스에는 툴팁, 화면 낭독기에는 숨긴 글자가 까닭을 말한다. 칸마다 Tab 지점을 늘리지 않는다(focusable 없음).
 */
function Value({ row, metric, render }: { row: ServerRow; metric: ServerMetric; render: (value: number) => ReactNode }) {
  const value = row[metric];
  if (value !== undefined) return render(value);
  if (row.unavailable.includes(metric)) {
    return <><Tooltip content="불러오지 못함"><span aria-hidden="true" className="inline-flex align-middle text-text-muted"><RefreshCwOff /></span></Tooltip><span className="sr-only">불러오지 못함</span></>;
  }
  if (row.capabilities[METRIC_SOURCE[metric]] === null) return <span className="sr-only">미연결</span>;
  const reason = emptyReason(row, metric);
  return <><Tooltip content={reason}><span aria-hidden="true" className="text-text-faint">-</span></Tooltip><span className="sr-only">{reason}</span></>;
}

const usageFill = (value: number) => value >= CRITICAL_PCT ? 'bg-crit' : value >= WARNING_PCT ? 'bg-attn' : 'bg-ok';
/** 기준을 넘은 수치는 색만으로 구분하지 않는다. 화면 낭독기에는 글자로 알린다. */
function OverWarning({ value }: { value: number }) {
  return value >= WARNING_PCT ? <span className="sr-only">, 주의 기준 초과</span> : null;
}

/** 수치 + 얇은 막대(G안, Beszel). 막대 색은 70%·85% 기준을 따른다. */
function Usage({ value }: { value: number }) {
  return (
    <span className="flex items-center gap-lead">
      <span className={`w-12 shrink-0 tabular-nums ${value >= WARNING_PCT ? 'text-attn-text' : 'text-text'}`}>{percent(value, 1)}<OverWarning value={value} /></span>
      <span aria-hidden="true" className="relative h-1 min-w-0 max-w-21 flex-1 rounded-full bg-border-strong">
        <span className={`absolute inset-y-0 left-0 rounded-full ${usageFill(value)}`} style={{ width: `${Math.min(100, value)}%` }} />
      </span>
    </span>
  );
}

export function ServerTable({ rows, matches, buckets }: {
  rows: ServerRow[];
  /** 서버 이름이 아니라 소속 대상이 검색어와 일치한 경우, 일치한 대상의 이름 */
  matches: ReadonlyMap<string, string[]>;
  /** 모니터별 24시간 버킷(업타임 띠). 없으면 띠 없이 업타임만 보인다. */
  buckets: Record<string, ServiceHistoryPoint[]>;
}) {
  const usage = (metric: 'cpu' | 'memory' | 'disk') => (row: ServerRow) => <Value row={row} metric={metric} render={(value) => <Usage value={value} />} />;
  const uptime = (row: ServerRow) => {
    const series = row.targets.monitors.map((monitor) => buckets[monitor.id]).filter(Boolean);
    const count = row.targets.monitors.length;
    return <Value row={row} metric="uptime" render={(value) => (
      <span className="flex items-center gap-lead">
        {series.length > 0 && <UptimeStrip buckets={worstBuckets(series)} className="w-28" />}
        {/* 숫자와 띠 모두 가장 낮은(나빴던) 모니터 기준이다. 서버 상태가 가장 나쁜 대상을 따르는 것과 같다. */}
        <Tooltip content={count > 1 ? `모니터 ${count}개 가운데 가장 낮은 업타임` : undefined}>
          <span className="whitespace-nowrap tabular-nums type-caption text-text-muted">{percent(value, 2)}</span>
        </Tooltip>
      </span>
    )} />;
  };
  const errorLogs = (row: ServerRow) => <Value row={row} metric="errorLogs" render={(value) => value.toLocaleString()} />;

  // 열은 뷰포트가 아니라 목록 폭에 맞춘다(DESIGN.md §4.5). 좁아지면 수치를 이름 아래 줄로 모은다.
  return <ResourceTable rows={rows} rowKey={(row) => row.server.id} ariaLabel="서버 그리드" columns={[
      { key: 'server', label: '서버', className: '@3xl:w-56', render: (row) => {
        const matched = matches.get(row.server.id) ?? [];
        const missing = missingText(row);
        return <div className="flex min-w-0 items-center gap-lead">
          <StatusShape tone={row.state} />
          <div className="min-w-0">
            <Tooltip content={row.server.name}><Link data-row-link to={serverPath(row.server.id)} className="block truncate type-label text-text">{row.server.name}</Link></Tooltip>
            {matched.length > 0 && <p className="truncate type-caption text-text">{matched.join(', ')}</p>}
            <p className="flex min-h-lh flex-wrap gap-x-3 gap-y-1 type-caption text-text-faint">
              <span className="truncate">{connectionText(row)}</span>
              {missing && <span className="basis-full truncate">{missing}</span>}
              {row.cpu !== undefined && <span className="whitespace-nowrap @3xl:hidden">CPU <span className={`tabular-nums ${row.cpu >= WARNING_PCT ? 'text-attn-text' : 'text-text-muted'}`}>{percent(row.cpu, 1)}<OverWarning value={row.cpu} /></span></span>}
              {row.memory !== undefined && <span className="whitespace-nowrap @3xl:hidden">메모리 <span className={`tabular-nums ${row.memory >= WARNING_PCT ? 'text-attn-text' : 'text-text-muted'}`}>{percent(row.memory, 1)}<OverWarning value={row.memory} /></span></span>}
              {row.uptime !== undefined && <span className="whitespace-nowrap tabular-nums @5xl:hidden">업타임 {percent(row.uptime, 2)}</span>}
            </p>
          </div>
        </div>;
      } },
      // 상태 단어 아래 흐린 글이 원인이다(장애·확인 필요·대기의 까닭). 이 표에서 가장 중요한 정보라 두 줄까지 보이고, 더 길면 툴팁이 전체를 보인다.
      { key: 'status', label: '상태', className: 'w-36 @6xl:w-48', render: (row) => <>
        <span className={`type-label ${STATE_TEXT[row.state]}`}>{STATE_LABEL[row.state]}</span>
        {row.cause && <Tooltip content={row.cause.text}><p className="line-clamp-2 break-words type-caption text-text-faint">{row.cause.text}</p></Tooltip>}
      </> },
      { key: 'cpu', label: 'CPU', className: 'w-32', hideBelow: '@3xl', render: usage('cpu') },
      { key: 'memory', label: '메모리', className: 'w-32', hideBelow: '@3xl', render: usage('memory') },
      { key: 'disk', label: '디스크', className: 'w-32', hideBelow: '@4xl', render: usage('disk') },
      { key: 'uptime', className: 'w-52', hideBelow: '@5xl', render: uptime, label: (
        <Tooltip content="서버의 업타임 모니터 가운데 가장 낮은 24시간 업타임입니다. 띠의 칸마다 그 시간대에 가장 나빴던 모니터의 결과를 보입니다." focusable>
          <span className="cursor-help underline decoration-dotted underline-offset-4">업타임 · 24시간</span>
        </Tooltip>
      ) },
      { key: 'errorLogs', label: '오류 로그', className: 'w-20', align: 'right', render: errorLogs },
      { key: 'collected', label: '수집', hideBelow: '@6xl', render: (row) => <span className="block truncate type-caption text-text-faint">{collectedText(row)}</span> },
    ]} />;
}
