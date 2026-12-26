import { Link } from 'react-router-dom';
import { CARD_LINK, LoadErrorBanner, Stat, type MetricCell } from '../../../components/common';
import { Sparkline, TREND_HEIGHT, type SparkTrend } from '../../../components/charts/Sparkline';

export interface MetricCard extends MetricCell {
  /** 그 지표의 탭. 카드 전체를 누를 수 있다. */
  to: string;
  /** 없으면 불러오는 중이거나 그릴 값이 없다. 선 자리는 비워 둔다. */
  trend?: SparkTrend;
  /** 선의 뜻을 글로 쓴 것(`최고 79.4%`). 선은 장식이라 화면 낭독기는 이것을 읽는다. */
  peak?: string;
  /** 선을 그리지 않는 까닭(요청이 너무 많음). */
  noTrend?: string;
}

/*
 * 카드 폭(32rem 안팎)이 배치를 정한다: 넓으면 수치가 왼쪽·선이 오른쪽, 좁으면 선이 아래. 카드 자신을 @container로 두면 레이아웃이 격리되어
 * subgrid가 꺼지고 같은 줄의 값 높이가 어긋난다. 그래서 줄의 폭을 재고, 카드 수로 카드 폭을 안다.
 */
const COLUMNS: Record<number, string> = {
  1: '', 2: '@xs:grid-cols-2', 3: '@xs:grid-cols-2 @4xl:grid-cols-3', 4: '@xs:grid-cols-2 @4xl:grid-cols-4', 5: '@xs:grid-cols-2 @4xl:grid-cols-5',
};
const WIDE = {
  alone: { card: '@lg:row-span-3 @lg:grid-cols-[14rem_minmax(0,1fr)] @lg:gap-x-group', plot: '@lg:col-start-2 @lg:row-start-1 @lg:row-span-3 @lg:mt-0 @lg:self-end' },
  pair: { card: '@4xl:row-span-3 @4xl:grid-cols-[14rem_minmax(0,1fr)] @4xl:gap-x-group', plot: '@4xl:col-start-2 @4xl:row-start-1 @4xl:row-span-3 @4xl:mt-0 @4xl:self-end' },
  // 두 칸 줄에서 홀수로 남아 한 줄을 다 쓰는 마지막 카드.
  leftover: { card: '@xs:@max-4xl:col-span-2 @lg:@max-4xl:row-span-3 @lg:@max-4xl:grid-cols-[14rem_minmax(0,1fr)] @lg:@max-4xl:gap-x-group', plot: '@lg:@max-4xl:col-start-2 @lg:@max-4xl:row-start-1 @lg:@max-4xl:row-span-3 @lg:@max-4xl:mt-0 @lg:@max-4xl:self-end' },
  no: { card: '', plot: '' },
};
const wideOf = (count: number, index: number) =>
  count === 1 ? WIDE.alone : count === 2 ? WIDE.pair : count % 2 === 1 && index === count - 1 ? WIDE.leftover : WIDE.no;

/**
 * 서버 개요의 지표 카드 줄(DESIGN.md §4.7): 라벨 → 값 → 보조 글 → 최근 6시간 추세선. 카드마다 그 카드의 값이 어떻게 움직였는지 보이는 선 하나뿐이고
 * 축·눈금·툴팁·최대값은 없다. 네 줄을 subgrid로 나눠 써서 라벨이 두 줄인 카드가 있어도 값과 선의 높이가 같다.
 */
export function MetricCards({ cards, error }: { cards: MetricCard[]; error?: { onRetry: () => void; retrying: boolean } }) {
  return (
    <section aria-label="주요 지표" className="@container flex flex-col gap-label">
      <div className={`grid grid-cols-1 gap-tile ${COLUMNS[cards.length]}`}>
        {cards.map(({ key, to, label, value, status, trend, peak, noTrend, ...cell }, index) => {
          const wide = wideOf(cards.length, index);
          return (
            <div key={key} data-layout-card className={`card-interactive relative row-span-4 grid min-w-0 grid-rows-subgrid gap-y-0 surface-card p-4 sm:p-5 ${wide.card}`}>
              <Stat rows {...cell} status={status} label={<Link to={to} className={CARD_LINK}>{label}</Link>}
                value={status?.tone === 'warn' ? <span className="text-attn-text">{value}</span> : value} />
              <div className={`pointer-events-none mt-title min-w-0 ${wide.plot}`}>
                {trend ? <Sparkline trend={trend} /> : <div className={`${TREND_HEIGHT} content-center type-caption text-text-faint`}>{noTrend}</div>}
                {peak && <span className="sr-only">최근 6시간 {peak}</span>}
              </div>
            </div>
          );
        })}
      </div>
      {error
        ? <LoadErrorBanner inline title="최근 6시간 추세를 불러오지 못했습니다" {...error} />
        : <p className="text-right type-caption text-text-faint">선은 최근 6시간의 추세입니다</p>}
    </section>
  );
}
