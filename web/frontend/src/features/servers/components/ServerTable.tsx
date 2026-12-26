import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { CELL_SECONDARY, ContainerName, NoValue, ResourceTable, Tooltip, Truncate, type ResourceColumn } from '../../../components/common';
import { StatusShape } from '../../../components/common/StatusShape';
import { STATUS_TEXT } from '../../../components/common/statusTone';
import type { ServiceHistoryPoint } from '../../../services/api';
import { WARNING_PCT, overUsage, usageFill } from '../../infrastructure/usage';
import { UptimeStrip } from '../../uptime/components/UptimeStrip';
import { worstBuckets } from '../../uptime/uptimeBuckets';
import { formatUptimePair, STRIP_PERIOD } from '../../uptime/monitorKind';
import { serverPath, type ServerCapability } from '../serverPaths';
import { connectionLine, dockerLogsOnly, emptyReason } from '../serverText';
import { alertsLabel, untilLabel } from '../../maintenance/maintenanceText';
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
  if (row.unavailable.includes(metric)) return UNAVAILABLE;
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
 * 머리글, 수치, 막대가 같은 왼쪽 끝에서 시작하고 세모는 수치 뒤에 붙는다. 수치를 오른쪽으로 맞추면 막대와 5px 어긋나 보였다.
 */
function Usage({ value }: { value: number }) {
  const over = overUsage(value);
  // 열 88px = 패딩 32 + 수치 56. 막대는 수치 아래 같은 폭이다(이름 칸이 늘 두 줄이라 행이 늘지 않는다). 막대가 수치 옆(열 136px)이던
  // 2026-12-24까지는 1096px 틀에 디스크 열이 들어가지 않아, 1440에서 디스크가 숨고 1920에서는 이 화면만 틀을 넓혔다.
  return (
    <span className="block w-14">
      <span className={`flex items-center gap-0.5 whitespace-nowrap tabular-nums ${over ? 'text-attn-text' : 'text-text'}`}>
        {percent(value, 1)}
        {over && <><StatusShape tone="warn" size={8} /><span className="sr-only">, 기준 {WARNING_PCT}% 이상</span></>}
      </span>
      <span aria-hidden="true" className="relative mt-label block h-1 rounded-full bg-border-strong forced-colors:outline">
        <span className={`absolute inset-y-0 left-0 rounded-full ${usageFill(value)}`} style={{ width: `${Math.min(100, value)}%` }} />
      </span>
    </span>
  );
}

/** 불러오지 못한 칸: 빈 칸(연결하지 않음)·`-`(아직 없음)와 갈리는 표시. */
const UNAVAILABLE = (
  <Tooltip content="확인 불가" focusable>
    <span className="inline-flex align-middle text-text-muted"><RefreshCwOff aria-hidden="true" /><span className="sr-only">확인 불가</span></span>
  </Tooltip>
);

export function ServerTable({ rows, matches, buckets, bucketsFailed }: {
  rows: ServerRow[];
  /** 서버 이름이 아니라 소속 대상이 검색어와 일치한 경우, 일치한 대상의 이름 */
  matches: ReadonlyMap<string, string[]>;
  /** 모니터별 24시간 버킷(업타임 띠). 없으면 띠 없이 업타임만 보인다. */
  buckets: Record<string, ServiceHistoryPoint[]>;
  /** 버킷을 불러오지 못한 모니터. 띠 자리에 `확인 불가`를 둔다: 말없이 사라지면 연결하지 않은 서버와 같아 보였다. */
  bucketsFailed: ReadonlySet<string>;
}) {
  const usage = (metric: 'cpu' | 'memory' | 'disk') => (row: ServerRow) => <Value row={row} metric={metric} render={(value) => <Usage value={value} />} />;
  // 숫자와 띠 모두 가장 낮은(나빴던) 모니터 기준이다. 서버 상태가 가장 나쁜 대상을 따르는 것과 같다.
  const strip = (row: ServerRow, className: string) => {
    const series = row.targets.monitors.map((monitor) => buckets[monitor.id]).filter(Boolean);
    if (row.targets.monitors.some((monitor) => bucketsFailed.has(monitor.id))) return UNAVAILABLE;
    return series.length > 0 ? <UptimeStrip buckets={worstBuckets(series)} className={className} /> : null;
  };
  // 띠와 숫자는 기간이 달라 열을 가른다: `24시간` 열(띠 + 그 아래 24시간 업타임) | `업타임 · 90일` 열(대표 숫자, DESIGN.md §4.5).
  // 한 머리 아래 두었을 때는 붉은 24시간 띠와 `99.94%`가 다른 기간을 말했고, 24시간 값은 숫자의 툴팁에만 있었다.
  // 띠(14px)는 옆 열 숫자의 첫 줄(20px) 가운데에 선다. 24시간 값은 보이는 보조 줄이고, 이름 칸이 늘 두 줄이라 행이 늘지 않는다.
  const stripCell = (row: ServerRow) => <>
    <div className="flex h-5 items-center">{strip(row, 'w-26.75')}</div>
    {row.uptime24h !== undefined && <p className={`${CELL_SECONDARY} tabular-nums text-text-muted`}>{percent(row.uptime24h, 2)}</p>}
  </>;
  const uptime = (row: ServerRow) => {
    const count = row.targets.monitors.length;
    return <Value row={row} metric="uptime" render={(value) => (
      // 숫자는 옆 열의 CPU·메모리와 같은 본문 글자다(작고 흐리면 기준선이 어긋나고 덜 중요해 보였다). 모니터가 여럿이면 가장 낮은 값이다.
      <Tooltip content={count > 1 ? `모니터 ${count}개 가운데 가장 낮은 90일 업타임` : undefined}>
        <span className="whitespace-nowrap tabular-nums">{formatUptimePair(value).value}</span>
      </Tooltip>
    )} />;
  };
  // 값이 없는 칸은 셋이다(§2.8): 로그를 연결하지 않았으면 빈칸(이름 아래 `로그 미연결`), 받은 로그가 아직 없으면 `-`,
  // 로그를 Docker Collector만 모으면(이 열은 직접 연결한 앱만 센다) `집계 제외`다. 예전에는 셋째도 `-`라 둘째와 갈리지 않았다.
  // 2026-12-18까지는 `로그 탭` 링크였다: 숫자 열에 링크 글자가 섞여 0건과 비교됐다. 로그는 행(서버 상세)의 로그 탭에서 본다.
  const errorLogs = (row: ServerRow) => dockerLogsOnly(row)
    ? <Tooltip content="Docker Collector 로그는 이 열에 세지 않습니다" focusable><span className="whitespace-nowrap text-text-faint">집계 제외<span className="sr-only">, Docker Collector 로그는 이 열에 세지 않습니다</span></span></Tooltip>
    : <Value row={row} metric="errorLogs" render={(value) => value.toLocaleString()} />;
  // 접은 수치: 그 열이 숨은 폭에서만 이름 아래 줄에 보인다. 줄바꿈하지 않는 한 덩어리라 320px 이름 칸(약 260px)보다 짧아야 한다.
  // 1열(@lg 미만)에서는 기준을 넘은 값만 남긴다: 행은 `이름·상태 / 원인 / 업타임과 기준 초과 값` 세 줄이고 나머지는 상세가 말한다(§4.5 1열 모드).
  const folded = (label: string, value: number | undefined, hiddenFrom: string) => value !== undefined && (
    <span className={`whitespace-nowrap ${hiddenFrom} ${overUsage(value) ? '' : '@max-lg:hidden'}`}>{label} <span className={`tabular-nums ${overUsage(value) ? 'text-attn-text' : 'text-text-muted'}`}>{percent(value, 1)}<OverWarning value={value} /></span></span>
  );
  const cause = (row: ServerRow) => row.cause && row.cause.text !== connectionLine(row) ? row.cause.text : undefined;
  // 휴대폰에서 사용률 원인(`CPU 76.1%(기준 70%)`)은 바로 아래 접은 수치 줄이 같은 값을 주의 색과 세모로 다시 쓴다. 그때는 원인 줄을 두지 않는다.
  const foldedCause = (row: ServerRow, why: string) =>
    row.issues.some((issue) => issue.kind === 'infrastructure' && issue.threshold !== undefined && issue.text === why);

  // 서버의 점검은 상태를 바꾸지 않고 원인 아래에 더한다: 장애인데 알림이 오지 않는 까닭이다. 칸이 좁으면 두 조각이 줄을 나눈다.
  const maintenance = ({ server: { maintenance: run } }: ServerRow, className = '') => run && (
    <div className={`mt-label flex gap-1.5 type-caption-stack text-text-muted ${className}`}>
      <span className="flex h-lh shrink-0 items-center"><StatusShape tone="idle" mark="maintenance" size={8} /></span>
      <p className="flex min-w-0 flex-wrap gap-x-2">
        <span className="whitespace-nowrap">점검 중, {untilLabel(run.endsAt)}</span>
        <span className="whitespace-nowrap text-text-faint">{alertsLabel(run.suppressAlerts)}</span>
      </p>
    </div>
  );

  // 열은 뷰포트가 아니라 목록 폭에 맞춘다(DESIGN.md §4.5). 좁아지면 수치를 이름 아래 줄로 모은다.
  // 숨는 차례는 디스크 → CPU·메모리 → 업타임 → 상태·오류 로그다(증상이 마지막). 업타임은 서버 목록에서 늘 보인다(§0): 열이 숨으면 띠와 함께 이름 아래로 접힌다.
  // 수집 열은 없앴다: `@6xl`(1152px)에서만 보였는데 본문 최대 폭 때문에 그 폭이 오지 않았다. 연결한 기능은 이름 아래 연결 줄과 상세 머리말이 말한다.
  // 휴대폰(@lg 미만)은 한 칸이고 세 줄이다: 이름 줄 오른쪽에 상태 단어, 그 아래 원인 한 줄, 업타임과 기준을 넘은 수치.
  // 연결 줄·기준 안의 수치·오류 로그는 상세로 보낸다(2026-12-18: 행마다 4~5줄이 쌓여 390px 첫 화면에 서버 두 대 반만 들어왔다).
  // 상태 칸을 옆에 두었을 때는 이름 칸이 좁아 수치가 한 줄에 하나씩 쌓여 행 하나가 화면 높이의 절반을 넘었다.
  // 보이는 행 가운데 연결한 대상이 하나도 없는 수치는 열째 뺀다: Docker만 거른 목록에서 빈 `24시간`·`업타임` 열이 244px을 차지해
  // 원인이 160px 칸에서 세 줄로 꺾이고 연결 줄이 잘렸다. 업타임 두 열이 빠진 자리는 상태(원인)와 이름이 나눠 쓴다.
  const connected = (metric: ServerMetric) => rows.some((row) => row[metric] !== undefined || row.unavailable.includes(metric) || row.capabilities[METRIC_SOURCE[metric]] !== null);
  const hasUptime = connected('uptime');
  // 행의 칸은 위에 맞춘다(align-top): 원인이 두 줄인 행에서 이름·상태·수치의 첫 줄이 한 높이에 선다.
  return <ResourceTable rows={rows} rowKey={(row) => row.server.id} ariaLabel="서버 목록" columns={[
      { key: 'server', label: '서버', className: 'align-top', render: (row) => {
        const matched = matches.get(row.server.id) ?? [];
        const connection = connectionLine(row);
        const foldedWhy = row.cause?.text ?? (row.state === 'idle' ? connection : undefined);
        // 접은 수치가 업타임뿐이면 업타임 열이 보이는 폭(@2xl)부터 묶음도 숨는다: 빈 묶음의 위 여백 8px이 남아 행 높이가 갈렸다.
        const foldedUntil = row.disk !== undefined && overUsage(row.disk) ? '@5xl:hidden' : row.cpu === undefined && row.memory === undefined ? '@2xl:hidden' : '@4xl:hidden';
        return <div className="flex min-w-0 gap-lead">
          {/* 모양은 이름 첫 줄의 가운데에 선다(20px 줄). */}
          <span className="flex h-5 shrink-0 items-center"><StatusShape tone={row.state} /></span>
          <div className="min-w-0 flex-1">
            <div className="flex items-baseline gap-3">
              {/* 이름은 행의 주인공이라 자르지 않고 줄을 바꾼다(§4.5). 터치로는 잘린 이름을 되찾을 길이 없었다. */}
              <Link data-row-link to={serverPath(row.server.id)} className="block min-w-0 flex-1 wrap-anywhere type-label text-text">{row.server.name}</Link>
              <span className={`shrink-0 type-label @lg:hidden ${STATUS_TEXT[row.state]}`}>{STATE_LABEL[row.state]}</span>
            </div>
            {/* 연결 줄이 숨는 폭이라 원인이 없는 대기는 연결 줄(`연결한 대상 없음`, `Docker Collector 설치 대기`)을 까닭으로 쓴다. */}
            {foldedWhy && !foldedCause(row, foldedWhy) && <div className="@lg:hidden"><Tooltip content={foldedWhy} overflow><p className="mt-intra line-clamp-1 wrap-anywhere type-caption-stack text-text-muted"><ContainerName wrap name={row.cause?.container} text={foldedWhy} /></p></Tooltip></div>}
            {maintenance(row, '@lg:hidden')}
            {matched.length > 0 && <Truncate as="p" text={matched.join(', ')} className="mt-intra type-caption-stack text-text" />}
            {/* 연결 줄과 접은 수치는 다른 정보라 두 묶음이다: 연결(방식, 미연결 기능)은 이름 아래 4px, 수치는 그 아래 8px.
                한 묶음에 4px로 쌓으면 원인·연결·수치가 한 덩어리로 읽혔다. 접은 값이 없는 폭에서는 묶음째 숨긴다: 빈 묶음의 위 여백 8px이 행 높이를 59·67px로 갈랐다. */}
            {/* 연결 방식과 미연결 기능은 한 줄이다: 두 줄로 나누면 행 높이가 59·77px로 섞여 목록의 줄 리듬이 흔들렸다(2026-12-19). 넘치면 자르고 툴팁이 전체를 보인다. */}
            <div className="@max-lg:hidden"><Tooltip content={connection} overflow>
              <p className="mt-intra truncate type-caption-stack text-text-faint">{connection}</p>
            </Tooltip></div>
            {/* div다: 업타임 띠(div)가 들어가므로 p면 중첩이 잘못된다. */}
            {/* 1열에서 보일 값(업타임, 기준을 넘은 수치)이 없으면 묶음째 숨긴다: 숨은 칸만 남은 묶음이 8px 위 여백을 남겼다. */}
            <div className={`mt-label flex flex-wrap items-center gap-x-3 gap-y-1 type-caption-stack text-text-faint empty:hidden ${foldedUntil} ${row.uptime === undefined && ![row.cpu, row.memory, row.disk].some((value) => value !== undefined && overUsage(value)) ? '@max-lg:hidden' : ''}`}>
              {/* 띠는 칸 36개와 1px 간격이라 72px보다 좁아지지 않는다. */}
              {/* 묶음의 기준 폭은 제 내용이라 자리가 없으면 옆 수치가 다음 줄로 내려간다(기준 폭이 0일 때는 `CPU`와 겹쳤다).
                  한 줄을 다 써도 좁은 이름 칸(밀기 패널을 연 1440)에서만 띠가 줄어든다. */}
              {row.uptime !== undefined && <span className="flex max-w-full min-w-0 items-center gap-2 @2xl:hidden">
                <span className="flex w-26.75 min-w-0">{strip(row, 'w-full')}</span>
                {/* 24시간 띠 옆이라 숫자도 24시간이다(§4.8). 24시간 값이 없을 때만 90일 값을 기간과 함께 쓴다. */}
                <span className="shrink-0 whitespace-nowrap tabular-nums text-text-muted">{row.uptime24h !== undefined ? `업타임 ${percent(row.uptime24h, 2)}` : `90일 업타임 ${percent(row.uptime, 2)}`}</span>
              </span>}
              {folded('CPU', row.cpu, '@4xl:hidden')}
              {folded('메모리', row.memory, '@4xl:hidden')}
              {/* 디스크 열만 숨은 폭(밀기 패널을 연 1440 등)에서는 기준을 넘은 디스크만 접어 쓴다: 늘 쓰면 업타임 띠와 한 줄에 들지 않아 행이 한 줄 더 늘었다. */}
              {row.disk !== undefined && overUsage(row.disk) && folded('디스크', row.disk, '@5xl:hidden')}
            </div>
          </div>
        </div>;
      } },
      // 상태 단어 아래 글이 원인이다(장애·확인 필요·대기의 까닭). 이 표에서 가장 중요한 정보라 세 줄까지 보이고, 더 길면 툴팁이 전체를 보인다.
      // 폭은 이름 열과 나눈다: 원인이 두 줄에 드는 212px를 주되, 디스크 열이 생기는 @5xl(1440)부터는 연결 줄이 잘리지 않게 192px로 돌아간다.
      // 읽는 문장이라 흐린 글자(faint)가 아니라 muted다. @lg 미만에서는 이름 칸으로 접힌다(위). 원인이 연결 줄과 같은 말이면(`Docker Collector 설치 대기`) 한 번만 쓴다.
      { key: 'status', label: '상태', className: `align-top w-40 ${hasUptime ? '@4xl:w-47 @min-[62rem]:w-53 @5xl:w-48' : '@2xl:w-64'}`, hideBelow: '@lg', render: (row) => {
        const why = cause(row);
        return <>
          <span className={`type-label ${STATUS_TEXT[row.state]}`}>{STATE_LABEL[row.state]}</span>
          {why && <Tooltip content={why} overflow><p className="mt-intra line-clamp-3 wrap-anywhere type-caption-stack text-text-muted"><ContainerName wrap name={row.cause?.container} text={why} /></p></Tooltip>}
          {maintenance(row)}
        </>;
      } },
      // 증상(업타임·오류 로그)이 원인(CPU·메모리·디스크)보다 앞이고 더 오래 남는다(§4.5 열 역할과 우선순위).
      // 띠 열은 띠 107px + 패딩 32px, 숫자 열은 머리 `업타임 · 90일`이 한 줄에 드는 폭이다.
      ...(hasUptime ? [{ key: 'strip', label: STRIP_PERIOD, className: 'align-top w-35', hideBelow: '@2xl', render: stripCell },
      { key: 'uptime', label: '업타임 · 90일', className: 'align-top w-25', hideBelow: '@2xl', align: 'right', render: uptime }] satisfies ResourceColumn<ServerRow>[] : []),
      { key: 'errorLogs', label: <span className="whitespace-nowrap">오류 로그 · 24시간</span>, className: 'align-top w-31', hideBelow: '@lg', align: 'right', render: errorLogs },
      { key: 'cpu', label: 'CPU', className: 'align-top w-22', hideBelow: '@4xl', render: usage('cpu') },
      { key: 'memory', label: '메모리', className: 'align-top w-22', hideBelow: '@4xl', render: usage('memory') },
      { key: 'disk', label: '디스크', className: 'align-top w-22', hideBelow: '@5xl', render: usage('disk') },
    ]} />;
}
