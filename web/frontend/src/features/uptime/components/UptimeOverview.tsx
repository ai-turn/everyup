import { useMemo, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { CARD_LINK, LoadErrorBanner, Stat } from '../../../components/common';
import { StatusShape } from '../../../components/common/StatusShape';
import { formatDate } from '../../../utils/incidentFormat';
import { DAY_KIND_LABEL, dayKind, historySlots, historySummary, HISTORY_DAYS, SLOT_CLASS, type UptimeOverviewDay } from '../historyDays';
import { uptimeFigure } from '../monitorKind';
import { Skeleton } from '../../../components/skeleton';

export interface UptimeOverviewStat {
  label: string;
  value: string;
  /** 값 뒤의 단위(`%`, `일 남음`). 값이 `-`·`확인 불가`면 넘기지 않는다. */
  unit?: string;
  /** 색은 기준을 넘은 값에만 싣는다(인증서 만료 임박 등). */
  tone?: 'warn' | 'error';
  /** 값 아래의 보조 줄(대표 90일 업타임 아래의 `24시간 99.55%`). */
  detail?: string;
  /** 주면 라벨이 그 주소로 가는 링크이고 카드 전체가 눌린다(90일 띠는 빼고). `compact`에서만 쓴다. */
  to?: string;
}

interface UptimeOverviewProps {
  stats: UptimeOverviewStat[];
  days: UptimeOverviewDay[];
  /** 90일 전체 업타임. 큰 수치 줄(stats)이 없는 자리(띠만 있는 곳)에서 띠 머리글에 붙인다. 수치 줄이 있으면 그 첫 값이 90일이다(uptimeKpis). */
  historyUptime?: number;
  loading?: boolean;
  error?: string;
  /** 주면 이력을 불러오지 못했을 때 `다시 시도`를 붙인다. */
  onRetry?: () => void;
  /** 다시 시도가 진행 중이다(버튼이 돈다). */
  retrying?: boolean;
  className?: string;
  /** 주면 띠의 날짜를 눌러(Enter) 고를 수 있다. 같은 날을 다시 누르면 해제. */
  selectedDate?: string | null;
  onSelectDate?: (date: string | null) => void;
  /** 카드 아래 같은 구역에 붙는 내용(모니터 상세의 장애 이력 표). 표는 카드로 감싸지 않는다. */
  children?: ReactNode;
  /** 화면 낭독기용 제목의 단계. 상세 패널처럼 h2 아래에 놓이면 h3를 넘긴다. */
  headingLevel?: 'h2' | 'h3';
  /** 제목 `업타임`을 화면에 보인다. 제목 있는 구역 뒤에 놓일 때 쓴다: 제목 없는 수치가 바로 위 구역의 마지막 줄처럼 읽혔다(DESIGN.md §3.7). */
  showTitle?: boolean;
  /**
   * 서버 개요의 카드 하나: 구역 제목이 없고 이것이 구역의 이름이다. 넓으면 수치가 왼쪽·띠가 오른쪽, 좁으면 띠가 아래다(카드 폭 기준).
   * 띠 머리글은 없고 날 수(`일부 실패 3일`)가 띠 아래 가운데에 선다. 날을 고르면 그 자리에 그날의 내용이 나온다.
   */
  compact?: string;
  /** 띠가 그리는 비율의 이름. 컨테이너는 `응답률`이다(DESIGN.md §2.7). */
  name?: string;
}

const STAT_TONE = { error: { text: 'text-crit-text', label: '장애' }, warn: { text: 'text-attn-text', label: '확인 필요' } } as const;

/** 큰 수치 한 줄. 업타임 현황의 머리로, 바로 아래 90일 띠와 한 묶음이다(DESIGN.md §4.7). 글자는 공용 `Stat`이다. */
function UptimeStats({ stats, className = 'grid grid-cols-2 sm:flex' }: { stats: UptimeOverviewStat[]; className?: string }) {
  return (
    <dl className={`gap-y-heading ${className}`}>
      {stats.map((stat, index) => (
        // 기준을 넘은 값은 글자색만으로 말하지 않는다: 라벨 옆에 상태 모양을 둔다(서버 개요 KPI와 같다).
        <Stat key={stat.label} list className={`pr-7 ${index > 0 ? 'sm:pl-7' : ''}`}
          label={<span className="flex items-center gap-pair">{stat.to ? <Link to={stat.to} className={CARD_LINK}>{stat.label}</Link> : stat.label}{stat.tone && <StatusShape tone={stat.tone} size={8} label={STAT_TONE[stat.tone].label} />}</span>}
          value={stat.tone ? <span className={STAT_TONE[stat.tone].text}>{stat.value}</span> : stat.value} unit={stat.unit} detail={stat.detail} />
      ))}
    </dl>
  );
}


function dayText({ date, day }: { date: string; day: UptimeOverviewDay | null }, name: string) {
  const reading = day === null ? DAY_KIND_LABEL.none
    : day.uptime === undefined && day.maintenance ? day.maintenance.join('. ')
      : `${name} ${uptimeFigure(day.uptime ?? 0)}%${day.maintenance ? `. ${day.maintenance.join('. ')}` : ''}`;
  return `${formatDate(date)} ${reading}${day?.detail ? ` (${day.detail})` : ''}`;
}

export function UptimeOverview({ stats, days, historyUptime, loading = false, error, onRetry, retrying = false, className = '', selectedDate = null, onSelectDate, children, headingLevel: Heading = 'h2', showTitle = false, compact, name = '업타임' }: UptimeOverviewProps) {
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);
  const slots = useMemo(() => historySlots(days), [days]);
  const hovered = hoveredIndex === null ? null : slots[hoveredIndex];

  // 띠 전체가 Tab 한 번이고 방향키로 날을 옮긴다(90개의 Tab 지점은 페이지를 묻는다). 값을 고르는 막대라 slider다:
  // 화면 낭독기는 옮길 때마다 aria-valuetext(그날의 날짜와 업타임)를 읽는다.
  const select = (index: number) => onSelectDate?.(slots[index].date === selectedDate ? null : slots[index].date);
  const last = HISTORY_DAYS - 1;
  const current = hoveredIndex ?? last;
  const moveFocus = (event: KeyboardEvent) => {
    if (onSelectDate && (event.key === 'Enter' || event.key === ' ')) {
      event.preventDefault();
      select(current);
      return;
    }
    const next = { ArrowLeft: current - 1, ArrowRight: current + 1, Home: 0, End: last }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    setHoveredIndex(Math.max(0, Math.min(last, next)));
  };

  const kinds = slots.map(({ day }) => dayKind(day));
  const { partialDays, downDays, maintenanceDays, recordedDays } = historySummary(slots);
  const ready = !loading && !error;
  const counts = [partialDays > 0 ? `${DAY_KIND_LABEL.partial} ${partialDays}일` : null, downDays > 0 ? `${DAY_KIND_LABEL.fail} ${downDays}일` : null].filter(Boolean).join(', ');

  // 맨 위의 '지금 상태' 덩어리일 때는 제목 없이 큰 수치가 먼저 읽힌다. 제목 있는 구역 뒤에서는 showTitle로 제목을 보인다.
  return (
    // 아래에 붙는 내용(장애 이력)은 이 구역의 일부라 형제 구역 사이(section)보다 가까운 group 간격이다.
    <section aria-label={compact} className={`flex flex-col gap-group ${className}`}>
      <div className={compact ? 'flex-1' : ''}>
        {compact ? null : showTitle
          ? <Heading className="mb-title type-section-title text-text">업타임</Heading>
          : <Heading className="sr-only">업타임 현황</Heading>}
        {/* 수치와 90일 띠는 업타임 묶음 카드 하나다(DESIGN.md §3.1). 수치가 없는 자리는 놓인 구역의 틀을 쓴다. */}
        <div data-layout-card={compact ? '' : undefined} className={`${stats.length > 0 ? 'surface-card p-4 sm:p-5' : ''} ${compact ? '@container card-interactive relative h-full' : ''}`}>
        <div className={compact ? 'flex flex-col gap-heading @2xl:flex-row @2xl:items-end @2xl:gap-group' : ''}>
        {stats.length > 0 && <UptimeStats stats={stats} className={compact ? 'flex @2xl:w-56 @2xl:shrink-0' : undefined} />}
        <div className={compact && error ? 'relative min-w-0 flex-1' : compact ? 'min-w-0 flex-1' : ''}>

        {/* 머리글: 기간과 업타임은 왼쪽, 개수는 한 묶음으로 오른쪽(가운데 항목이 떠 있지 않게). */}
        {!compact && <div className={`${stats.length > 0 ? 'mt-group' : ''} mb-label flex flex-wrap gap-x-3 gap-y-1 type-caption text-text-muted`}>
          <span>지난 90일{historyUptime !== undefined && ready && <> · <span className="font-medium tabular-nums text-text">{uptimeFigure(historyUptime)}%</span></>}</span>
          {ready && <span className="flex flex-wrap gap-x-3 gap-y-1 tabular-nums sm:ml-auto">
            <span>기록 {recordedDays}/90일</span>
            <span>
              {DAY_KIND_LABEL.partial} {partialDays}일, {DAY_KIND_LABEL.fail} {downDays}일
              {maintenanceDays > 0 && <>, <span aria-hidden="true" className="mr-1 inline-block h-2.5 w-2.5 rounded-xs bg-maintenance align-[-1px]" />점검 {maintenanceDays}일</>}
            </span>
          </span>}
        </div>}
        {/* 실패와 불러오는 중도 화면 낭독기에 알린다. 띠 자리에 빈 막대만 그리면 아무 일도 없는 것처럼 들렸다. */}
        {error ? (
          <LoadErrorBanner inline role="status" title="90일 이력을 불러오지 못했습니다" message={error} onRetry={onRetry} retrying={retrying} />
        ) : loading ? (
          <Skeleton className="h-7 rounded" label="90일 이력을 불러오는 중…" />
        ) : (
          <div
            // 카드 전체를 덮는 링크 위에 둔다: 날마다 hover와 방향키로 읽는다.
            className={`flex h-7 items-end gap-px sm:gap-0.5 ${compact ? 'relative' : ''}`}
            role="slider"
            tabIndex={0}
            aria-label={onSelectDate ? `최근 90일 일별 ${name}. 방향키로 날짜를 옮기고 Enter로 그날 이력만 봅니다` : `최근 90일 일별 ${name}. 방향키로 날짜를 옮깁니다`}
            aria-valuemin={0}
            aria-valuemax={last}
            aria-valuenow={current}
            aria-valuetext={`${dayText(slots[current], name)}${slots[current].date === selectedDate ? ', 선택됨' : ''}`}
            onKeyDown={moveFocus}
            onFocus={() => setHoveredIndex((index) => index ?? last)}
            onBlur={() => setHoveredIndex(null)}
            onMouseLeave={() => setHoveredIndex(null)}
          >
            {/* 칸은 띠 높이 전체가 눌리는 곳이고, 그 안의 막대가 높이 문법(SLOT_CLASS)으로 결과를 말한다. */}
            {slots.map(({ date }, index) => (
              <div
                key={date}
                aria-hidden="true"
                onClick={onSelectDate ? () => select(index) : undefined}
                onMouseEnter={() => setHoveredIndex(index)}
                className={`flex h-full min-w-0 flex-1 items-end rounded-xs ${onSelectDate ? 'cursor-pointer' : 'cursor-default'} ${
                  date === selectedDate ? 'outline-2 outline-offset-0 outline-text' : index === hoveredIndex ? 'outline-1 outline-offset-1 outline-text-muted' : ''}`}
              >
                <span className={`w-full rounded-xs ${SLOT_CLASS[kinds[index]]}`} />
              </div>
            ))}
          </div>
        )}

        {/* 축 글자는 띠가 있을 때만 둔다(실패 문단 아래에 `90일 전 · 오늘`만 떠 있었다). 고른 날의 내용은 두 축 글자 사이에 둔다:
            따로 한 줄을 예약하면 hover하지 않는 동안 띠 아래에 20px 빈 줄이 남아 다음 구역과의 간격이 넓어 보였다.
            화면 낭독기는 띠의 aria-valuetext로 같은 것을 듣는다. */}
        {/* compact의 날 수는 다른 곳에 없으므로 화면 낭독기도 읽는다. 불러오는 중에도 줄을 잡아 두어 아래가 밀리지 않는다. */}
        {(ready || (compact && loading && !error)) && (
          <div className={`mt-2 flex items-baseline gap-3 type-caption text-text-faint ${ready ? '' : 'invisible'}`}>
            <span aria-hidden="true" className="shrink-0">90일 전</span>
            <span data-day-caption aria-hidden={hovered || !compact ? true : undefined} className={`min-w-0 flex-1 truncate text-center tabular-nums ${hovered ? 'text-text' : ''}`}>{hovered ? dayText(hovered, name) : compact && counts}</span>
            <span aria-hidden="true" className="shrink-0">오늘</span>
          </div>
        )}
        </div>
        </div>
        </div>
      </div>
      {children}
    </section>
  );
}
