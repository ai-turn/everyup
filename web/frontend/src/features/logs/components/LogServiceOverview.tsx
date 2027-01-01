import type { ReactNode } from 'react';
import { useKeptState } from '../../../hooks/useKeptState';
import { formatAgo } from '../../../utils/incidentFormat';
import { Tooltip } from '../../../components/common/Tooltip';
import { Link } from 'react-router-dom';
import { CollectionStatusBadge, ContainerName, LoadErrorBanner, NoValue, ResourceCardHeader, ListMore, ResourceTable, Section, StatusLight, Truncate, type CollectionStatus } from '../../../components/common';
import { LEVEL_MARK, LevelBlock, fillBuckets, formatTimeIn } from '../../../components/charts';
import { COLLECTION_STATUS_TONE } from '../../../components/common/collectionStatus';
import { isPast, rangeLength, rangeName, stepOf, type GlobalTimeRange } from '../../../components/common/timeRange';
import { CELL_SECONDARY } from '../../../components/common/tableColumns';
import { LEVEL_BASE, LEVEL_TEXT } from '../logLevelStyle';
import type { LogHistogramBucket, LogServiceSummary } from '../../../services/api';
import type { LogPatternRow, LogServiceRow } from '../logServiceRows';

// 전체 로그(최근 24시간)와 서버 로그 탭(고른 시간)이 같은 서비스별 요약·반복 패턴을 그린다.

/** 기간과 그 시각. 이름은 `range`에서, 막대는 `span`에서 나온다. */
interface Period { range: GlobalTimeRange; span: [number, number] }
/** 막대 하나의 길이. 서버(handlers/logs.go Summary)와 같은 규칙이다: 24시간이면 1시간. */
const barOf = (span: [number, number]) => stepOf(span, 25);
/** `24시간`, `오늘`. 지난 시간이면 없다. */
const lengthOf = (range: GlobalTimeRange) => isPast(range) ? undefined : range === 'today' ? '오늘' : rangeLength(range);
const SPARKLINE_MIN_SCALE = 10;

const ago = (iso: string) => formatAgo(iso);

/**
 * 시간대별 오류·경고 막대. Grafana Logs Drilldown의 서비스 카드처럼 목록에서 추세만 읽힌다.
 * 오류는 채운 막대, 경고는 테두리만 있는 막대다(LEVEL_MARK): 빨강과 노랑의 색 차이만으로는 둘이 갈리지 않았다(WCAG 1.4.1).
 * 이 모양의 뜻은 위 건수 라벨(LevelCount)의 견본과 표 머리가 말한다.
 * 시간대별 툴팁은 두지 않는다. 마우스로만 열려 키보드·터치로 읽을 길이 없었다. 숫자는 그림 이름(aria-label)과 위 건수가 말한다.
 */
function LogSparkline({ buckets, range, span }: { buckets: LogHistogramBucket[] } & Period) {
  // 서버는 로그가 있던 시간대만 준다 — 없는 시간대는 0건이다.
  const slots = fillBuckets(
    buckets.map(bucket => ({ ...bucket, t: Date.parse(bucket.time) })),
    span,
    barOf(span),
    t => ({ t, time: '', error: 0, warn: 0, info: 0, debug: 0, trace: 0 }),
  );
  const peakSlot = slots.reduce<typeof slots[number] | null>((best, slot) => (slot.error + slot.warn > (best ? best.error + best.warn : 0) ? slot : best), null);
  const peak = peakSlot ? peakSlot.error + peakSlot.warn : 0;
  const totals = slots.reduce((sum, slot) => ({ error: sum.error + slot.error, warn: sum.warn + slot.warn }), { error: 0, warn: 0 });
  // 척도는 카드마다지만 바닥을 둔다 — 하루 경고 3건이 꽉 찬 막대로 그려지면 급증처럼 읽혔다.
  const scale = Math.max(peak, SPARKLINE_MIN_SCALE);
  // 1건짜리 시간대가 최댓값 옆에서 0처럼 사라지지 않게 최소 높이를 둔다.
  const bar = (count: number) => ({ height: `${(count / scale) * 100}%`, minHeight: 2 });

  return (
    // 빈 막대는 건수·마지막 줄이 이미 말하는 것 이상을 전하지 않는다 — 수신이 없던 창에서
    // "오류 없음"으로 읽히지 않게 보조기술에는 숨긴다.
    <div
      {...(peakSlot ? { role: 'img', 'aria-label': `${rangeName(range)} 오류 ${totals.error.toLocaleString()}건, 경고 ${totals.warn.toLocaleString()}건. 가장 많은 시간대 ${formatTimeIn(peakSlot.t, span)}, ${peak.toLocaleString()}건` } : { 'aria-hidden': true })}
      className="flex h-8 items-end gap-px border-b border-border"
    >
      {slots.map(slot => (
        <div key={slot.t} className="flex h-full flex-1 flex-col-reverse gap-px">
          {slot.error > 0 && <LevelBlock mark={LEVEL_MARK.error} className="w-full" style={bar(slot.error)} />}
          {slot.warn > 0 && <LevelBlock mark={LEVEL_MARK.warn} className="w-full" style={bar(slot.warn)} />}
        </div>
      ))}
    </div>
  );
}

// 창 안에 아무 로그도 없으면 0건은 "이상 없음"이 아니라 "모름"이다.
function collectionOf(summary: LogServiceSummary | undefined, windowStart: number): CollectionStatus {
  const lastReceived = summary?.lastReceivedAt;
  if ((summary?.error ?? 0) + (summary?.warn ?? 0) > 0) return 'collecting';
  if (!lastReceived) return 'waiting';
  // 창 밖의 마지막 수신은 조용한 앱이다(수집 문제가 아니다). 중립 `24시간 수신 없음`(고른 기간의 길이).
  return Date.parse(lastReceived) >= windowStart ? 'collecting' : 'quiet';
}

/**
 * `error`·`warn` 라벨 앞에 스파크라인 막대와 같은 표지 견본을 둔다: 채움·테두리가 무엇인지 여기서 읽힌다.
 * 이름은 로그 행·필터와 같은 mono 소문자다(2026-12-20 소유자 결정): 표 머리만 `오류`·`경고`라 한 화면에 레벨 이름이 둘이었다.
 */
function LevelLabel({ level, className = '' }: { level: 'error' | 'warn'; className?: string }) {
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap font-mono ${className}`}>
      <LevelBlock mark={LEVEL_MARK[level]} className="size-2.5 shrink-0" />
      {level}
    </span>
  );
}

// 카드(링크) 안이라 `-`에 Tab 지점을 두지 않는다. 까닭은 카드의 수집 상태(`24시간 수신 없음`·`수신 대기`)가 이미 말한다.
function LevelCount({ level, value, known, range }: { level: 'error' | 'warn'; value: number; known: boolean; range: GlobalTimeRange }) {
  return (
    // 라벨 → 값 4px(intra, DESIGN §3.7 V1). 붙어 있어 라벨과 값이 한 덩어리로 읽혔다.
    <div className="flex flex-col gap-intra">
      <LevelLabel level={level} className="type-caption text-text-faint" />
      {known
        // 숫자는 중립이다. 상태색은 라벨의 레벨 모양과 추세 막대만 싣는다: 모든 카드의 `9`가 빨강이면 어느 앱이 먼저인지 드러나지 않았다.
        ? <p className="type-stat text-text">{value.toLocaleString()}</p>
        : <NoValue reason={`${rangeName(range)} 받은 로그 없음`} focusable={false} className="type-stat text-text-faint" />}
    </div>
  );
}

/** 카드 맨 아래 한 줄 — 가장 최근 오류(없으면 경고), 그것도 없으면 마지막 수신 시각. */
/** wrap: 좁은 셀(모바일 표의 이름 칸) — 메시지를 둘째 줄 전체 폭으로 내린다. 한 줄이면 `Conne…`만 남았다. */
/** 메시지는 잘렸을 때만 힌트가 붙는다(Truncate). 카드 링크 안에서는 Tab 지점을 따로 만들지 않고 카드 링크가 힌트를 연다. */
function LatestLine({ summary, known, past, wrap = false }: { summary?: LogServiceSummary; known: boolean; past: boolean; wrap?: boolean }) {
  const latest = summary?.latest;
  if (latest) {
    return (
      <>
        <span className={`${LEVEL_BASE} ${LEVEL_TEXT[latest.level] ?? LEVEL_TEXT.info}`}>{latest.level}</span>
        <Truncate text={latest.message} lines={wrap ? 2 : 1} className={`font-mono text-text ${wrap ? 'order-last basis-full' : 'flex-1'}`} />
        <span className="shrink-0 tabular-nums text-text-faint">{ago(latest.createdAt)}</span>
      </>
    );
  }
  const lastReceived = summary?.lastReceivedAt;
  if (!lastReceived) return <span className="text-text-muted">아직 받은 로그가 없습니다</span>;
  // 마지막 수신은 지금의 일이라 지난 시간에는 쓰지 않는다.
  if (past) return <span className="text-text-muted">{known ? '오류·경고 없음' : '받은 로그 없음'}</span>;
  return <span className="tabular-nums text-text-muted">{`${known ? '오류·경고 없음, ' : ''}마지막 수신 ${ago(lastReceived)}`}</span>;
}

type StatusRow = LogServiceRow & { collection: CollectionStatus };

function LogStatus({ row, range }: { row: StatusRow; range: GlobalTimeRange }) {
  // 사용자가 멈춘 앱은 장애가 아니다. 서버 화면(serverStatus `appState`)과 같은 중립 모양과 문구다.
  if (row.stopped) return <StatusLight tone="idle" label="연결 중지됨" />;
  // 수집 상태는 지금의 판정이라 지난 시간에는 없다.
  const length = lengthOf(range);
  if (!length) return null;
  return row.collection === 'quiet' ? <StatusLight tone={COLLECTION_STATUS_TONE.quiet} label={`${length} 수신 없음`} /> : <CollectionStatusBadge status={row.collection} />;
}

/** 컨테이너의 행만 프로젝트를 흐리게 그린다. 앱 이름은 `/`가 있어도 그대로다. */
function RowName({ row, wrap }: { row: LogServiceRow; wrap?: boolean }) {
  return row.container ? <ContainerName name={row.name} wrap={wrap} /> : <>{row.name}</>;
}

function LogCard({ row, range, span, returnTo, reserveSubtitle }: { row: StatusRow; returnTo: string; reserveSubtitle: boolean } & Period) {
  const summary = row.summary;
  const known = row.collection === 'collecting';

  return (
    // 이름은 두 줄까지 줄을 바꾸고, 그래도 잘리면 카드 링크가 포커스·hover로 전체 이름을 연다(data-overflow).
    <Tooltip content={row.name} overflow><Link to={row.to} state={{ returnTo }} data-layout-card className="card-interactive group flex flex-col surface-card p-5">
      <ResourceCardHeader
        title={<h3 data-overflow className="line-clamp-2 wrap-anywhere type-card-title text-text"><RowName row={row} /></h3>}
        subtitle={row.subtitle}
        reserveSubtitle={reserveSubtitle}
        status={<LogStatus row={row} range={range} />}
      />
      <div className="mt-5 grid grid-cols-2 gap-3">
        <LevelCount level="error" value={summary?.error ?? 0} known={known} range={range} />
        <LevelCount level="warn" value={summary?.warn ?? 0} known={known} range={range} />
      </div>
      <div className="mt-3 space-y-intra">
        <LogSparkline buckets={summary?.buckets ?? []} range={range} span={span} />
        {/* 막대만으로는 시간 방향을 알 수 없었다 — 양 끝만 짧게 적는다. */}
        <div aria-hidden="true" className="flex justify-between type-caption text-text-faint"><span>{isPast(range) || range === 'today' ? formatTimeIn(span[0], span) : `${rangeLength(range)} 전`}</span><span>{isPast(range) ? formatTimeIn(span[1], span) : '지금'}</span></div>
      </div>
      <div className="mt-3 flex min-w-0 items-baseline gap-2 type-caption">
        <LatestLine summary={summary} known={known} past={isPast(range)} />
      </div>
    </Link></Tooltip>
  );
}

function PatternCell({ pattern, row, range, span, returnTo }: LogPatternRow & Period & { returnTo: string }) {
  // `신규`는 지금 새로 생긴 오류라는 뜻이라 하루 안쪽의 최근에만 쓴다. 긴 기간에서는 보관한 기록이 모두 그 안에 들어 전부 신규가 된다.
  const isNew = !isPast(range) && span[1] - span[0] <= 86_400_000 && Date.parse(pattern.firstSeen) >= span[0];
  return <>
    <Link to={`${row.to}&pattern=${encodeURIComponent(pattern.fingerprint)}`} state={{ returnTo }} data-row-link className="flex items-start gap-2">
      <span className={`${LEVEL_BASE} icon-lead ${LEVEL_TEXT[pattern.level] ?? LEVEL_TEXT.info}`}>{pattern.level}</span>
      <Tooltip content={pattern.message} overflow><span className="line-clamp-2 wrap-anywhere font-mono">{pattern.message}</span></Tooltip>
    </Link>
    <p className="mt-intra flex flex-wrap gap-x-3 type-caption text-text-muted">
      <span><RowName row={row} wrap /></span>
      {row.serverName && row.serverName !== row.name && <span>서버 {row.serverName}</span>}
      <span className="whitespace-nowrap">마지막 발생 {ago(pattern.lastSeen)}</span>
      <span className="whitespace-nowrap">{isNew && '신규 · '}첫 발생 {ago(pattern.firstSeen)}</span>
    </p>
  </>;
}

const PATTERN_PREVIEW = 5;

export function LogServiceOverview({ rows, patterns, range, span, view, returnTo, title, noun, meta, description, viewToggle, onRetryPatterns }: Period & {
  rows: LogServiceRow[];
  /** null이면 패턴만 불러오지 못한 상태 — 서비스 목록은 그대로 그린다. */
  patterns: LogPatternRow[] | null;
  view: 'card' | 'grid';
  returnTo: string;
  title: string;
  /** 이름 열의 머리. */
  noun: string;
  /** 제목 옆에서 기간 뒤에 붙는 말(`컨테이너 14개`, `오류 196건`). */
  meta: string;
  /** 제목 아래의 한 줄(보관 기간 안내). */
  description?: string;
  /** 보기 전환 — 제목 줄 오른쪽에 둔다. */
  viewToggle?: ReactNode;
  /** 패턴만 불러오지 못했을 때 다시 시도 */
  onRetryPatterns?: () => void;
}) {
  const statusRows = rows.map(row => ({ ...row, collection: collectionOf(row.summary, span[0]) }));
  const reserveSubtitle = statusRows.some(row => Boolean(row.subtitle));
  // 패턴은 상위 몇 개만 먼저 — 20행이 이어지면 페이지 대부분을 차지해 위의 서비스 목록이 묻혔다.
  const [showAllPatterns, setShowAllPatterns] = useKeptState('patterns', false);
  const shownPatterns = patterns && !showAllPatterns ? patterns.slice(0, PATTERN_PREVIEW) : patterns;
  const period = rangeName(range);
  const past = isPast(range);
  const length = lengthOf(range);
  return (
    <div className="flex flex-col gap-section">
      <Section title={title} meta={`${period} · ${meta}`} description={description} actions={viewToggle}>
        {view === 'card' ? <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">{statusRows.map(row => <LogCard key={row.key} row={row} range={range} span={span} returnTo={returnTo} reserveSubtitle={reserveSubtitle} />)}</div> :
          <ResourceTable rows={statusRows} rowKey={row => row.key} ariaLabel={`${title} 표`} columns={[
            // 이름은 행의 주인공이라 자르지 않고 줄을 바꾼다(§4.5 글자 열). 부제(런타임 등)는 한 줄로 두고 잘리면 힌트.
            // 최근 로그 열이 보이는 폭(@4xl)에서는 이름 열을 224px로 두고 남는 폭을 메시지에 준다. 둘 다 auto일 때는 반씩 나눠,
            // 1920에서 이름은 340px 가운데 110px만 쓰고 메시지는 30자에서 잘렸다(2026-12-18 데스크톱 점검).
            { key: 'name', label: noun, className: '@4xl:w-56', render: row => <><Tooltip content={row.name} overflow><Link to={row.to} state={{ returnTo }} data-row-link className="block wrap-anywhere font-medium text-text"><RowName row={row} /></Link></Tooltip>{row.subtitle && <Truncate as="p" text={row.subtitle} className={`${CELL_SECONDARY} text-text-muted`} />}{(row.stopped || (!past && row.collection !== 'collecting')) && <span className="mt-2 block"><LogStatus row={row} range={range} /></span>}<div className="mt-2 flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1 type-caption-stack @4xl:hidden"><LatestLine wrap summary={row.summary} known={row.collection === 'collecting'} past={past} /></div></> },
            // 열 96px: mono `error`(견본 포함 56px)가 80px 열의 48px 칸에서 `erro/r`로 꺾였다.
            // 건수는 카드(LevelCount)처럼 중립이다: 일곱 행이 모두 빨강 `9`·노랑 `12`면 가장 나쁜 앱이 묻혔다. 레벨의 색과 모양은 머리 견본과 추이가 싣는다.
            ...(['error', 'warn'] as const).map(level => ({ key: level, label: <LevelLabel level={level} />, className: 'w-24', align: 'right' as const, render: (row: StatusRow) => row.collection === 'collecting' ? <span className="tabular-nums text-text">{(row.summary?.[level] ?? 0).toLocaleString()}</span> : <NoValue reason={`${period} 받은 로그 없음`} className="text-text-muted" /> })),
            { key: 'trend', label: length ? `${length} 추이` : '추이', className: 'w-40', hideBelow: '@3xl', render: row => <LogSparkline buckets={row.summary?.buckets ?? []} range={range} span={span} /> },
            { key: 'latest', label: '최근 로그', hideBelow: '@4xl', render: row => <div className="flex min-w-0 items-baseline gap-2 type-caption"><LatestLine summary={row.summary} known={row.collection === 'collecting'} past={past} /></div> },
          ]} />}
      </Section>
      {/* 오류가 없으면 섹션째 숨긴다 — 위 카드가 이미 0건이라고 말한다. 실패는 숨기지 않는다 — "패턴 없음"으로 읽힌다. */}
      {(patterns === null || patterns.length > 0) && (
        // 집계 방식(숫자·ID만 다른 메시지는 하나로 센다)은 제목의 툴팁 대신 메타의 기간만 둔다(G안: 설명 문장을 두지 않는다).
        <Section title="자주 발생한 오류·경고" meta={patterns?.length === 50 ? `${period} · 상위 50개` : period}>
          {patterns === null ? (
            <LoadErrorBanner title="자주 발생한 오류·경고를 불러오지 못했습니다" retryLabel="패턴 다시 불러오기" onRetry={onRetryPatterns} />
          ) : (
            <ResourceTable rows={shownPatterns ?? []} rowKey={({ row, pattern }) => `${row.key}|${pattern.fingerprint}`}
              ariaLabel="자주 발생한 오류·경고" columns={[
                { key: 'pattern', label: '패턴', render: item => <PatternCell {...item} range={range} span={span} returnTo={returnTo} /> },
                { key: 'count', label: '횟수', align: 'right', className: 'w-18 align-top', render: ({ pattern }) => <span className="tabular-nums">{pattern.count.toLocaleString()}회</span> },
              ]} />
          )}
          {patterns && patterns.length > PATTERN_PREVIEW && (
            // 목록 끝 조작의 공용 자리(list-more)와 버튼(ListMore). 따로 만든 ghost 버튼은 행의 글자 정렬선에서 벗어났다.
            <div className="list-more">
              <ListMore expanded={showAllPatterns} label={showAllPatterns ? '접기' : `${patterns.length - PATTERN_PREVIEW}개 더 보기`} onToggle={() => setShowAllPatterns(value => !value)} />
            </div>
          )}
        </Section>
      )}
    </div>
  );
}
