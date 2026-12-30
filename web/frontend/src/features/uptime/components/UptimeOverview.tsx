import { Fragment, useMemo, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from 'react';
import { Link } from 'react-router-dom';
import { CARD_LINK, LoadErrorBanner, Stat } from '../../../components/common';
import { formatDate } from '../../../utils/incidentFormat';
import { DAY_KIND_LABEL, dayKind, historySlots, historySummary, HISTORY_DAYS, SLOT_CLASS, type UptimeOverviewDay } from '../historyDays';
import { uptimeFigure } from '../monitorKind';
import { Skeleton } from '../../../components/skeleton';

export interface UptimeOverviewStat {
  label: string;
  value: string;
  /** 값 뒤의 단위(`%`). 값이 `-`·`확인 불가`면 넘기지 않는다. */
  unit?: string;
  /** 값 아래의 보조 줄(대표 90일 업타임 아래의 `24시간 99.55%`). */
  detail?: string;
  /** 주면 라벨이 그 주소로 가는 링크이고 카드 전체가 눌린다(90일 띠는 빼고). */
  to?: string;
}

interface UptimeOverviewProps {
  /** 카드(구역)의 이름. 화면에는 수치의 라벨이 제목 구실을 하고, 이 이름은 화면 낭독기가 읽는다. */
  label: string;
  stat: UptimeOverviewStat;
  days: UptimeOverviewDay[];
  loading?: boolean;
  error?: string;
  /** 주면 이력을 불러오지 못했을 때 `다시 시도`를 붙인다. */
  onRetry?: () => void;
  /** 다시 시도가 진행 중이다(버튼이 돈다). */
  retrying?: boolean;
  /** 주면 띠의 날짜를 눌러(Enter) 고를 수 있다. 같은 날을 다시 누르거나 띠 아래의 `선택 해제`로 푼다. */
  selectedDate?: string | null;
  onSelectDate?: (date: string | null) => void;
  /** 고른 날의 이력으로 가는 버튼. 이력은 화면 아래에 있어 고르기만 해서는 바뀐 것이 보이지 않는다. 그날 이력이 없으면 주지 않는다. */
  dayHistory?: { count: number; onShow: () => void };
  /** 띠. 멀리 있는 해제 버튼(이력 표)이 누른 뒤 포커스를 돌려준다. */
  stripRef?: RefObject<HTMLDivElement | null>;
  /** 띠가 그리는 비율의 이름. 컨테이너는 `응답률`이다(DESIGN.md §2.7). */
  name?: string;
}

/** 띠 아래 줄의 글자 버튼. 누르는 자리는 휴대폰에서 아래로 넓힌다. */
const CAPTION_ACTION = "relative shrink-0 cursor-pointer text-text link-underline after:absolute after:-inset-x-1.5 after:-top-1 after:-bottom-6 after:content-[''] sm:after:-bottom-1";

function dayText({ date, day }: { date: string; day: UptimeOverviewDay | null }, name: string) {
  const reading = day === null ? DAY_KIND_LABEL.none
    : day.uptime === undefined && day.maintenance ? day.maintenance.join('. ')
      : `${name} ${uptimeFigure(day.uptime ?? 0)}%${day.maintenance ? `. ${day.maintenance.join('. ')}` : ''}`;
  return `${formatDate(date)} ${reading}${day?.detail ? ` (${day.detail})` : ''}`;
}

/**
 * 업타임 카드 하나(DESIGN.md §4.7): 왼쪽에 90일 수치, 오른쪽에 90일 띠와 그 아래 날 수(`일부 실패 3일`). 좁으면 띠가 아래다(카드 폭 기준).
 * 서버 개요, 모니터, 컨테이너가 같이 쓴다. 수치 칸의 폭(w-56)과 간격(gap-group)은 장애 카드·응답 시간 카드와 같아 둘째 칸이 한 세로선에서 시작한다.
 */
export function UptimeOverview({ label, stat, days, loading = false, error, onRetry, retrying = false, selectedDate = null, onSelectDate, dayHistory, stripRef, name = '업타임' }: UptimeOverviewProps) {
  const ownStrip = useRef<HTMLDivElement>(null);
  const strip = stripRef ?? ownStrip;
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
  const { partialDays, downDays, maintenanceDays, recordedDays, complete } = historySummary(slots);
  const ready = !loading && !error;
  // 90일이 다 차지 않았으면 며칠 치로 계산한 값인지 말한다. 오늘만 비었거나 다 찼으면 라벨의 `90일`과 같은 말이라 쓰지 않는다.
  const counts: ReactNode[] = [
    !complete && (recordedDays > 0 ? `기록 ${recordedDays}일` : '기록 없음'),
    partialDays > 0 && `${DAY_KIND_LABEL.partial} ${partialDays}일`,
    downDays > 0 && `${DAY_KIND_LABEL.fail} ${downDays}일`,
    // 점검 칸의 색은 이름표가 없으면 뜻을 알 수 없다.
    maintenanceDays > 0 && <><span aria-hidden="true" className="mr-1 inline-block size-2.5 rounded-xs bg-maintenance align-[-1px]" />{DAY_KIND_LABEL.maintenance} {maintenanceDays}일</>,
  ].filter(Boolean);
  const picked = selectedDate ? slots.find(({ date }) => date === selectedDate) : undefined;
  const captionDay = hovered ?? picked;

  return (
    <section aria-label={label} data-layout-card className={`@container h-full surface-card p-4 sm:p-5 ${stat.to ? 'card-interactive relative' : ''}`}>
      <div className="flex flex-col gap-heading @2xl:flex-row @2xl:items-end @2xl:gap-group">
        <dl className="@2xl:w-56 @2xl:shrink-0">
          <Stat list label={stat.to ? <Link to={stat.to} className={CARD_LINK}>{stat.label}</Link> : stat.label} value={stat.value} unit={stat.unit} detail={stat.detail ?? (loading ? '불러오는 중' : undefined)} />
        </dl>
        <div className={`min-w-0 flex-1 ${error ? 'relative' : ''}`}>
        {/* 실패와 불러오는 중도 화면 낭독기에 알린다. 띠 자리에 빈 막대만 그리면 아무 일도 없는 것처럼 들렸다. */}
        {error ? (
          <LoadErrorBanner inline role="status" title="90일 이력을 불러오지 못했습니다" message={error} onRetry={onRetry} retrying={retrying} />
        ) : loading ? (
          <Skeleton className="h-7 rounded" label="90일 이력을 불러오는 중…" />
        ) : (
          <div
            ref={strip}
            // 카드 전체를 덮는 링크 위에 둔다: 날마다 hover와 방향키로 읽는다.
            className="relative -mr-px flex h-7 sm:-mr-0.5"
            role="slider"
            tabIndex={0}
            aria-label={onSelectDate ? `최근 90일 일별 ${name}. 방향키로 날짜를 선택하고 Enter로 그날 이력만 표시합니다` : `최근 90일 일별 ${name}. 방향키로 날짜를 선택합니다`}
            aria-valuemin={0}
            aria-valuemax={last}
            aria-valuenow={current}
            aria-valuetext={`${dayText(slots[current], name)}${slots[current].date === selectedDate ? ', 선택됨' : ''}`}
            onKeyDown={moveFocus}
            onFocus={() => setHoveredIndex((index) => index ?? last)}
            onBlur={() => setHoveredIndex(null)}
            onMouseLeave={() => setHoveredIndex(null)}
          >
            {/* 칸은 띠 높이 전체가 눌리는 곳이고, 그 안의 막대가 높이 문법(SLOT_CLASS)으로 결과를 말한다. 막대 사이의 틈은 칸의 오른쪽 안쪽 여백이라
                틈을 눌러도 바로 앞 날이 골라진다. */}
            {slots.map(({ date }, index) => (
              <div
                key={date}
                aria-hidden="true"
                onClick={onSelectDate ? () => select(index) : undefined}
                onMouseEnter={() => setHoveredIndex(index)}
                className={`h-full min-w-0 flex-1 pr-px sm:pr-0.5 ${onSelectDate ? 'cursor-pointer' : 'cursor-default'}`}
              >
                <div className={`flex h-full items-end rounded-xs ${
                  date === selectedDate ? 'outline-2 outline-offset-0 outline-text' : index === hoveredIndex ? 'outline-1 outline-offset-1 outline-text-muted' : ''}`}>
                  <span className={`w-full rounded-xs ${SLOT_CLASS[kinds[index]]}`} />
                </div>
              </div>
            ))}
          </div>
        )}

        {/* 축 글자는 띠가 있을 때만 둔다(실패 문단 아래에 `90일 전 · 오늘`만 떠 있었다). 가운데 자리는 하나다: 평소에는 날 수, 가리킨 날이 있으면 그날,
            고른 날이 있으면 그날과 `이력 N건 보기`, `선택 해제`(좁으면 버튼이 다음 줄이다). 가리킨 날은 화면 낭독기가 띠의 aria-valuetext로 듣는다. 불러오는 중에도 줄을 잡아 두어 아래가 밀리지 않는다. */}
        {!error && (
          <div className={`mt-2 flex items-baseline gap-3 type-caption text-text-faint ${ready ? '' : 'invisible'}`}>
            <span aria-hidden="true" className="shrink-0">90일 전</span>
            <span className="flex min-w-0 flex-1 flex-wrap items-baseline justify-center gap-x-3">
              <span data-day-caption aria-hidden={captionDay ? true : undefined} className={`min-w-0 truncate tabular-nums ${captionDay ? 'text-text' : ''}`}>
                {captionDay ? dayText(captionDay, name) : counts.map((count, index) => <Fragment key={index}>{index > 0 && ' · '}{count}</Fragment>)}
              </span>
              {picked && <span className="inline-flex shrink-0 gap-3">
                {dayHistory && <button type="button" onClick={dayHistory.onShow} className={CAPTION_ACTION}>이력 {dayHistory.count}건 보기</button>}
                <button type="button" aria-label={`${formatDate(picked.date)} 선택 해제`} onClick={() => { onSelectDate?.(null); strip.current?.focus(); }}
                  className={CAPTION_ACTION}>선택 해제</button>
              </span>}
            </span>
            <span aria-hidden="true" className="shrink-0">오늘</span>
          </div>
        )}
        </div>
      </div>
    </section>
  );
}
