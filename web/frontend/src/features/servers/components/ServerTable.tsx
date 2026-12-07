import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ResourceTable, Tooltip } from '../../../components/common';
import { StatusShape } from '../../../components/common/StatusShape';
import type { ServiceHistoryPoint } from '../../../services/api';
import { overUsage, usageFill } from '../../infrastructure/usage';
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

/** 기준을 넘은 수치는 색만으로 구분하지 않는다: 확인 필요 세모를 붙이고, 화면 낭독기에는 그 이름을 읽힌다. */
function OverWarning({ value }: { value: number }) {
  return overUsage(value) ? <span className="ml-1 inline-flex align-[-1px]"><StatusShape tone="warn" size={8} label="확인 필요" /></span> : null;
}

/** 수치 + 얇은 막대(G안, Beszel). 막대 색은 사용률 기준(usage.ts) 하나를 따른다. */
function Usage({ value }: { value: number }) {
  return (
    <span className="flex items-center gap-lead">
      <span className={`w-16 shrink-0 whitespace-nowrap tabular-nums ${overUsage(value) ? 'text-attn-text' : 'text-text'}`}>{percent(value, 1)}<OverWarning value={value} /></span>
      <span aria-hidden="true" className="relative h-1 min-w-0 max-w-21 flex-1 rounded-full bg-border-strong forced-colors:outline forced-colors:outline-1">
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
  // 숫자와 띠 모두 가장 낮은(나빴던) 모니터 기준이다. 서버 상태가 가장 나쁜 대상을 따르는 것과 같다.
  const strip = (row: ServerRow, className: string) => {
    const series = row.targets.monitors.map((monitor) => buckets[monitor.id]).filter(Boolean);
    return series.length > 0 ? <UptimeStrip buckets={worstBuckets(series)} className={className} /> : null;
  };
  const uptime = (row: ServerRow) => {
    const count = row.targets.monitors.length;
    return <Value row={row} metric="uptime" render={(value) => (
      <span className="flex items-center gap-lead">
        {strip(row, 'w-26.75')}
        <Tooltip content={count > 1 ? `모니터 ${count}개 가운데 가장 낮은 업타임` : undefined}>
          <span className="whitespace-nowrap tabular-nums type-caption text-text-muted">{percent(value, 2)}</span>
        </Tooltip>
      </span>
    )} />;
  };
  const errorLogs = (row: ServerRow) => <Value row={row} metric="errorLogs" render={(value) => value.toLocaleString()} />;
  // 접은 수치: 그 열이 숨은 폭에서만 이름 아래 줄에 보인다. 줄바꿈하지 않는 한 덩어리라 320px 이름 칸(약 260px)보다 짧아야 한다.
  const folded = (label: string, value: number | undefined, hiddenFrom: string) => value !== undefined && (
    <span className={`whitespace-nowrap ${hiddenFrom}`}>{label} <span className={`tabular-nums ${overUsage(value) ? 'text-attn-text' : 'text-text-muted'}`}>{percent(value, 1)}<OverWarning value={value} /></span></span>
  );
  const cause = (row: ServerRow) => row.cause && row.cause.text !== connectionText(row) ? row.cause.text : undefined;
  // 휴대폰에서 사용률 원인(`CPU 76.1%`)은 바로 아래 접은 수치 줄이 같은 글을 주의 색으로 다시 쓴다. 그때는 원인 줄을 두지 않는다.
  const foldedCause = (row: ServerRow, why: string) =>
    ([['CPU', row.cpu], ['메모리', row.memory], ['디스크', row.disk]] as const).some(([label, value]) => value !== undefined && `${label} ${percent(value, 1)}` === why);

  // 열은 뷰포트가 아니라 목록 폭에 맞춘다(DESIGN.md §4.5). 좁아지면 수치를 이름 아래 줄로 모은다.
  // 숨는 차례는 수집 → 디스크 → CPU·메모리 → 업타임 → 상태·오류 로그다. 업타임은 서버 목록에서 늘 보인다(§0): 열이 숨으면 띠와 함께 이름 아래로 접힌다.
  // 휴대폰(@lg 미만)은 한 칸이다: 이름 줄 오른쪽에 상태 단어, 그 아래 원인, 연결 줄, 수치가 이어 흐른다.
  // 상태 칸을 옆에 두었을 때는 이름 칸이 좁아 수치가 한 줄에 하나씩 쌓여 행 하나가 화면 높이의 절반을 넘었다.
  // 행의 칸은 위에 맞춘다(align-top): 원인이 두 줄인 행에서 이름·상태·수치의 첫 줄이 한 높이에 선다.
  return <ResourceTable rows={rows} rowKey={(row) => row.server.id} ariaLabel="서버 목록" columns={[
      { key: 'server', label: '서버', className: 'align-top', render: (row) => {
        const matched = matches.get(row.server.id) ?? [];
        const missing = missingText(row);
        const why = cause(row);
        return <div className="flex min-w-0 gap-lead">
          {/* 모양은 이름 첫 줄의 가운데에 선다(20px 줄). */}
          <span className="flex h-5 shrink-0 items-center"><StatusShape tone={row.state} /></span>
          <div className="min-w-0 flex-1">
            <div className="flex items-baseline gap-3">
              <div className="min-w-0 flex-1">
                <Tooltip content={row.server.name} overflow><Link data-row-link to={serverPath(row.server.id)} className="block truncate type-label text-text">{row.server.name}</Link></Tooltip>
              </div>
              <span className={`shrink-0 type-label @lg:hidden ${STATE_TEXT[row.state]}`}>{STATE_LABEL[row.state]}</span>
            </div>
            {why && !foldedCause(row, why) && <div className="@lg:hidden"><Tooltip content={why} overflow><p className="mt-intra line-clamp-2 wrap-anywhere type-caption-stack text-text-muted">{why}</p></Tooltip></div>}
            {matched.length > 0 && <Tooltip content={matched.join(', ')} overflow><p className="truncate type-caption text-text">{matched.join(', ')}</p></Tooltip>}
            {/* div다: 업타임 띠(div)가 들어가므로 p면 중첩이 잘못된다. */}
            <div className="mt-intra flex flex-wrap items-center gap-x-3 gap-y-1 type-caption-stack text-text-faint">
              <span className="min-w-0 basis-full wrap-anywhere">{connectionText(row)}</span>
              {missing && <span className="basis-full wrap-anywhere">{missing}</span>}
              {/* 띠는 칸 36개와 1px 간격이라 72px보다 좁아지지 않는다. */}
              {row.uptime !== undefined && <span className="flex items-center gap-2 @4xl:hidden">
                {strip(row, 'w-26.75 shrink-0')}
                <span className="whitespace-nowrap tabular-nums text-text-muted">업타임 {percent(row.uptime, 2)}</span>
              </span>}
              {folded('CPU', row.cpu, '@3xl:hidden')}
              {folded('메모리', row.memory, '@3xl:hidden')}
              {folded('디스크', row.disk, '@5xl:hidden')}
              {row.errorLogs !== undefined && <span className="whitespace-nowrap @lg:hidden">오류 로그 <span className="tabular-nums text-text-muted">{row.errorLogs.toLocaleString()}</span></span>}
            </div>
          </div>
        </div>;
      } },
      // 상태 단어 아래 흐린 글이 원인이다(장애·확인 필요·대기의 까닭). 이 표에서 가장 중요한 정보라 두 줄까지 보이고, 더 길면 툴팁이 전체를 보인다.
      // @lg 미만에서는 이름 칸으로 접힌다(위). 원인이 연결 줄과 같은 말이면(`Docker Collector 설치 대기`) 한 번만 쓴다.
      { key: 'status', label: '상태', className: 'align-top w-36 @6xl:w-48', hideBelow: '@lg', render: (row) => {
        const why = cause(row);
        return <>
          <span className={`type-label ${STATE_TEXT[row.state]}`}>{STATE_LABEL[row.state]}</span>
          {why && <Tooltip content={why} overflow><p className="mt-intra line-clamp-2 wrap-anywhere type-caption-stack text-text-faint">{why}</p></Tooltip>}
        </>;
      } },
      { key: 'cpu', label: 'CPU', className: 'align-top w-32', hideBelow: '@3xl', render: usage('cpu') },
      { key: 'memory', label: '메모리', className: 'align-top w-32', hideBelow: '@3xl', render: usage('memory') },
      { key: 'disk', label: '디스크', className: 'align-top w-32', hideBelow: '@5xl', render: usage('disk') },
      { key: 'uptime', className: 'align-top w-52', hideBelow: '@4xl', render: uptime, label: (
        <Tooltip content="서버의 업타임 모니터 가운데 가장 낮은 24시간 업타임입니다. 띠의 칸마다 그 시간대에 가장 나빴던 모니터의 결과를 보입니다." focusable>
          <span className="cursor-help underline decoration-dotted underline-offset-4">업타임 · 24시간</span>
        </Tooltip>
      ) },
      { key: 'errorLogs', label: '오류 로그', className: 'align-top w-20', hideBelow: '@lg', align: 'right', render: errorLogs },
      { key: 'collected', label: '수집', className: 'align-top', hideBelow: '@6xl', render: (row) => <Tooltip content={collectedText(row)} overflow><span className="block truncate type-caption text-text-faint">{collectedText(row)}</span></Tooltip> },
    ]} />;
}
