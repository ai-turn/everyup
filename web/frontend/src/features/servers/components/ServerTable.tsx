import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { NoValue, ResourceTable, Tooltip, Truncate } from '../../../components/common';
import { StatusShape } from '../../../components/common/StatusShape';
import { STATUS_TEXT } from '../../../components/common/statusTone';
import type { ServiceHistoryPoint } from '../../../services/api';
import { WARNING_PCT, overUsage, usageFill } from '../../infrastructure/usage';
import { UptimeStrip } from '../../uptime/components/UptimeStrip';
import { worstBuckets } from '../../uptime/uptimeBuckets';
import { serverPath, type ServerCapability } from '../serverPaths';
import { connectionText, dockerLogsOnly, emptyReason, missingText } from '../serverText';
import { STATE_LABEL, type ServerMetric, type ServerRow } from '../serverStatus';
import { RefreshCwOff } from 'lucide-react';

const percent = (value: number, digits: number) => `${value.toFixed(digits)}%`;

/** 수치를 내는 기능. 이 기능에 연결된 대상이 없으면 그 칸은 비우고, 이름 아래에 한 번만 `… 미연결`이라고 적는다. */
const METRIC_SOURCE: Record<ServerMetric, ServerCapability> = {
  cpu: 'infrastructure', memory: 'infrastructure', disk: 'infrastructure', uptime: 'uptime', errorLogs: 'logs',
};

/**
 * 값이 없는 까닭은 셋이다(DESIGN.md §2.8). 연결한 대상이 없으면 빈 칸, 연결했지만 값이 아직 없으면 `-`, 조회에 실패했으면 `확인 불가` 표시다.
 * 마우스에는 툴팁, 화면 낭독기에는 숨긴 글자가 까닭을 말한다. 실패·빈 칸만 Tab 지점이 되어 키보드와 터치로도 까닭을 연다(§4.5).
 * 값이 있는 칸에는 Tab 지점을 두지 않는다.
 */
function Value({ row, metric, render }: { row: ServerRow; metric: ServerMetric; render: (value: number) => ReactNode }) {
  const value = row[metric];
  if (value !== undefined) return render(value);
  if (row.unavailable.includes(metric)) {
    return (
      <Tooltip content="확인 불가" focusable>
        <span className="inline-flex align-middle text-text-muted"><RefreshCwOff aria-hidden="true" /><span className="sr-only">확인 불가</span></span>
      </Tooltip>
    );
  }
  if (row.capabilities[METRIC_SOURCE[metric]] === null) return <span className="sr-only">미연결</span>;
  return <NoValue reason={emptyReason(row, metric)} className="text-text-faint" />;
}

/** 기준을 넘은 수치는 색만으로 구분하지 않는다: 확인 필요 세모를 붙이고, 화면 낭독기에는 기준을 읽힌다(§5.4 값과 기준을 함께). */
function OverWarning({ value }: { value: number }) {
  return overUsage(value)
    ? <span className="ml-1 inline-flex align-[-1px]"><StatusShape tone="warn" size={8} /><span className="sr-only">, 기준 {WARNING_PCT}% 이상</span></span>
    : null;
}

/**
 * 수치 + 얇은 막대(G안, Beszel). 막대 색은 사용률 기준(usage.ts) 하나를 따른다.
 * 수치는 오른쪽 정렬이고 세모 자리(8px)는 늘 비워 둔다: 세모가 있는 행과 없는 행의 소수점이 한 세로줄에 선다.
 */
function Usage({ value }: { value: number }) {
  const over = overUsage(value);
  return (
    <span className="flex items-center gap-lead">
      <span className={`flex w-16 shrink-0 items-center justify-end gap-1 whitespace-nowrap tabular-nums ${over ? 'text-attn-text' : 'text-text'}`}>
        {percent(value, 1)}
        <span className="flex w-2 shrink-0">{over && <><StatusShape tone="warn" size={8} /><span className="sr-only">, 기준 {WARNING_PCT}% 이상</span></>}</span>
      </span>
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
        {/* 숫자는 옆 열의 CPU·메모리와 같은 본문 글자다(작고 흐리면 기준선이 어긋나고 덜 중요해 보였다). */}
        <Tooltip content={count > 1 ? `모니터 ${count}개 가운데 가장 낮은 업타임` : undefined}>
          <span className="whitespace-nowrap tabular-nums">{percent(value, 2)}</span>
        </Tooltip>
      </span>
    )} />;
  };
  // 값이 없는 칸은 셋이다(§2.8): 로그를 연결하지 않았으면 빈칸(이름 아래 `로그 미연결`), 받은 로그가 아직 없으면 `-`,
  // 로그를 Docker Collector만 모으면(이 열은 직접 연결한 앱만 센다) `집계 제외`다. 예전에는 셋째도 `-`라 둘째와 갈리지 않았다.
  // 2026-12-18까지는 `로그 탭` 링크였다: 숫자 열에 링크 글자가 섞여 0건과 비교됐다. 로그는 행(서버 상세)의 로그 탭에서 본다.
  const errorLogs = (row: ServerRow) => dockerLogsOnly(row)
    ? <Tooltip content="Docker Collector 로그는 이 열에 세지 않습니다" focusable><span className="whitespace-nowrap type-caption text-text-muted">집계 제외<span className="sr-only">, Docker Collector 로그는 이 열에 세지 않습니다</span></span></Tooltip>
    : <Value row={row} metric="errorLogs" render={(value) => value.toLocaleString()} />;
  // 접은 수치: 그 열이 숨은 폭에서만 이름 아래 줄에 보인다. 줄바꿈하지 않는 한 덩어리라 320px 이름 칸(약 260px)보다 짧아야 한다.
  // 1열(@lg 미만)에서는 기준을 넘은 값만 남긴다: 행은 `이름·상태 / 원인 / 업타임과 기준 초과 값` 세 줄이고 나머지는 상세가 말한다(§4.5 1열 모드).
  const folded = (label: string, value: number | undefined, hiddenFrom: string) => value !== undefined && (
    <span className={`whitespace-nowrap ${hiddenFrom} ${overUsage(value) ? '' : '@max-lg:hidden'}`}>{label} <span className={`tabular-nums ${overUsage(value) ? 'text-attn-text' : 'text-text-muted'}`}>{percent(value, 1)}<OverWarning value={value} /></span></span>
  );
  const cause = (row: ServerRow) => row.cause && row.cause.text !== connectionText(row) ? row.cause.text : undefined;
  // 휴대폰에서 사용률 원인(`CPU 76.1%(기준 70%)`)은 바로 아래 접은 수치 줄이 같은 값을 주의 색과 세모로 다시 쓴다. 그때는 원인 줄을 두지 않는다.
  const foldedCause = (row: ServerRow, why: string) =>
    row.issues.some((issue) => issue.kind === 'infrastructure' && issue.threshold !== undefined && issue.text === why);

  // 열은 뷰포트가 아니라 목록 폭에 맞춘다(DESIGN.md §4.5). 좁아지면 수치를 이름 아래 줄로 모은다.
  // 숨는 차례는 디스크 → CPU·메모리 → 업타임 → 상태·오류 로그다. 업타임은 서버 목록에서 늘 보인다(§0): 열이 숨으면 띠와 함께 이름 아래로 접힌다.
  // 수집 열은 없앴다: `@6xl`(1152px)에서만 보였는데 본문 최대 폭 때문에 그 폭이 오지 않았다. 연결한 기능은 이름 아래 연결 줄과 상세 머리말이 말한다.
  // 휴대폰(@lg 미만)은 한 칸이고 세 줄이다: 이름 줄 오른쪽에 상태 단어, 그 아래 원인 한 줄, 업타임과 기준을 넘은 수치.
  // 연결 줄·기준 안의 수치·오류 로그는 상세로 보낸다(2026-12-18: 행마다 4~5줄이 쌓여 390px 첫 화면에 서버 두 대 반만 들어왔다).
  // 상태 칸을 옆에 두었을 때는 이름 칸이 좁아 수치가 한 줄에 하나씩 쌓여 행 하나가 화면 높이의 절반을 넘었다.
  // 행의 칸은 위에 맞춘다(align-top): 원인이 두 줄인 행에서 이름·상태·수치의 첫 줄이 한 높이에 선다.
  return <ResourceTable rows={rows} rowKey={(row) => row.server.id} ariaLabel="서버 목록" columns={[
      { key: 'server', label: '서버', className: 'align-top', render: (row) => {
        const matched = matches.get(row.server.id) ?? [];
        const missing = missingText(row);
        return <div className="flex min-w-0 gap-lead">
          {/* 모양은 이름 첫 줄의 가운데에 선다(20px 줄). */}
          <span className="flex h-5 shrink-0 items-center"><StatusShape tone={row.state} /></span>
          <div className="min-w-0 flex-1">
            <div className="flex items-baseline gap-3">
              {/* 이름은 행의 주인공이라 자르지 않고 줄을 바꾼다(§4.5). 터치로는 잘린 이름을 되찾을 길이 없었다. */}
              <Link data-row-link to={serverPath(row.server.id)} className="block min-w-0 flex-1 wrap-anywhere type-label text-text">{row.server.name}</Link>
              <span className={`shrink-0 type-label @lg:hidden ${STATUS_TEXT[row.state]}`}>{STATE_LABEL[row.state]}</span>
            </div>
            {/* 연결 줄이 숨는 폭이라 연결 줄과 같은 말(`연결한 대상 없음`)이어도 원인으로 쓴다: 대기의 까닭이 이 줄뿐이다. */}
            {row.cause && !foldedCause(row, row.cause.text) && <div className="@lg:hidden"><Tooltip content={row.cause.text} overflow><p className="mt-intra line-clamp-1 wrap-anywhere type-caption-stack text-text-muted">{row.cause.text}</p></Tooltip></div>}
            {matched.length > 0 && <Truncate as="p" text={matched.join(', ')} className="mt-intra type-caption-stack text-text" />}
            {/* 연결 줄과 접은 수치는 다른 정보라 두 묶음이다: 연결(방식, 미연결 기능)은 이름 아래 4px, 수치는 그 아래 8px.
                한 묶음에 4px로 쌓으면 원인·연결·수치가 한 덩어리로 읽혔다. 모든 열이 보이는 폭(@5xl)에서는 수치 묶음이 없다. */}
            <div className="mt-intra flex flex-col type-caption-stack text-text-faint @max-lg:hidden">
              <span className="min-w-0 wrap-anywhere">{connectionText(row)}</span>
              {missing && <span className="wrap-anywhere">{missing}</span>}
            </div>
            {/* div다: 업타임 띠(div)가 들어가므로 p면 중첩이 잘못된다. */}
            {/* 1열에서 보일 값(업타임, 기준을 넘은 수치)이 없으면 묶음째 숨긴다: 숨은 칸만 남은 묶음이 8px 위 여백을 남겼다. */}
            <div className={`mt-label flex flex-wrap items-center gap-x-3 gap-y-1 type-caption-stack text-text-faint empty:hidden @5xl:hidden ${row.uptime === undefined && ![row.cpu, row.memory, row.disk].some((value) => value !== undefined && overUsage(value)) ? '@max-lg:hidden' : ''}`}>
              {/* 띠는 칸 36개와 1px 간격이라 72px보다 좁아지지 않는다. */}
              {row.uptime !== undefined && <span className="flex items-center gap-2 @4xl:hidden">
                {strip(row, 'w-26.75 shrink-0')}
                <span className="whitespace-nowrap tabular-nums text-text-muted">업타임 {percent(row.uptime, 2)}</span>
              </span>}
              {folded('CPU', row.cpu, '@2xl:hidden')}
              {folded('메모리', row.memory, '@2xl:hidden')}
              {folded('디스크', row.disk, '@5xl:hidden')}
            </div>
          </div>
        </div>;
      } },
      // 상태 단어 아래 글이 원인이다(장애·확인 필요·대기의 까닭). 이 표에서 가장 중요한 정보라 두 줄까지 보이고, 더 길면 툴팁이 전체를 보인다.
      // 읽는 문장이라 흐린 글자(faint)가 아니라 muted다. @lg 미만에서는 이름 칸으로 접힌다(위). 원인이 연결 줄과 같은 말이면(`Docker Collector 설치 대기`) 한 번만 쓴다.
      { key: 'status', label: '상태', className: 'align-top w-36 @5xl:w-48', hideBelow: '@lg', render: (row) => {
        const why = cause(row);
        return <>
          <span className={`type-label ${STATUS_TEXT[row.state]}`}>{STATE_LABEL[row.state]}</span>
          {why && <Tooltip content={why} overflow><p className="mt-intra line-clamp-2 wrap-anywhere type-caption-stack text-text-muted">{why}</p></Tooltip>}
        </>;
      } },
      { key: 'cpu', label: 'CPU', className: 'align-top w-32', hideBelow: '@2xl', render: usage('cpu') },
      { key: 'memory', label: '메모리', className: 'align-top w-32', hideBelow: '@2xl', render: usage('memory') },
      { key: 'disk', label: '디스크', className: 'align-top w-32', hideBelow: '@5xl', render: usage('disk') },
      { key: 'uptime', className: 'align-top w-52', hideBelow: '@4xl', render: uptime, label: (
        <Tooltip content="모니터가 여럿이면 24시간 업타임이 가장 낮은 모니터의 값입니다. 띠의 칸은 그 시간에 가장 나빴던 모니터의 결과입니다." focusable>
          <span className="cursor-help underline decoration-dotted underline-offset-4">업타임 · 24시간</span>
        </Tooltip>
      ) },
      { key: 'errorLogs', label: '오류 로그', className: 'align-top w-20', hideBelow: '@lg', align: 'right', render: errorLogs },
    ]} />;
}
