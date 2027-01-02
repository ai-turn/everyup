import { memo } from 'react';
import { Section, Stat } from '../../components/common';
import { MomentPlot, SharedTimeCursor, Sparkline, TREND_HEIGHT, tierStyle, type MomentTarget } from '../../components/charts';
import { TREND_INSET } from '../../components/charts/timeCursor';
import { splitGaps } from '../../components/charts/chartTheme';
import { isPast, rangeName } from '../../components/common/timeRange';
import type { DatabaseStatus } from '../../services/api';
import { formatDateTime, formatDuration, withUnit } from '../../utils/incidentFormat';
import { lastPoint, recentPair, summaryOf, thin, type DatabaseHistory, type ValueKey } from './databaseTrends';
import { byteParts, bytesText, elapsedText, formatCount } from './databaseValues';

interface Figure { value: string; unit: string }
const fixed = (digits: number, unit: string) => (value: number): Figure => ({ value: value.toFixed(digits), unit });
const bytes = (suffix = '') => (value: number): Figure => { const parts = byteParts(value); return { value: parts.value, unit: parts.unit + suffix }; };
/** 키는 수백만 개라 만 단위로 쓴다. */
const keyCount = (value: number): Figure => value < 10_000 ? { value: formatCount(value), unit: '개' }
  : { value: (value / 10_000).toLocaleString('en-US', { maximumFractionDigits: value < 1_000_000 ? 1 : 0 }), unit: '만 개' };
const seconds = (value: number): Figure => value < 60 ? { value: value.toFixed(1), unit: '초' } : { value: elapsedText(value), unit: '' };
const text = ({ value, unit }: Figure) => withUnit(value, unit);

interface Card {
  key: ValueKey; label: string; figure: (value: number) => Figure;
  /** avg: 재는 값(지난 시간은 평균과 최대). last: 쌓이는 값. sum: 세는 값(기간의 합). */
  kind: 'avg' | 'last' | 'sum';
  /** 지금 값 아래의 한 줄. */
  detail?: string | false;
  top?: number;
}

function growthText({ sizeGrowth }: DatabaseStatus): string | undefined {
  if (!sizeGrowth) return undefined;
  const age = (Date.now() - Date.parse(sizeGrowth.since)) / 1000;
  const length = age > 6.9 * 86_400 ? '7일' : formatDuration(Math.round(age));
  // 쓰고 지우는 DB의 크기는 늘 조금씩 흔들린다. 0.1 단위로 쓰면 0인 변화는 없는 것으로 본다.
  return Math.abs(sizeGrowth.bytes) < 100 * 1024 ** 2 / 2 ? `${length} 동안 변화 거의 없음` : `${length} 동안 ${bytesText(Math.abs(sizeGrowth.bytes))} ${sizeGrowth.bytes > 0 ? '증가' : '감소'}`;
}

/** 그 밖의 지표: 그 DB가 주는 값만. 디스크 읽기가 있으면 캐시 적중률은 그 아래 한 줄이고, 없으면(Redis) 자기 카드다. */
export const DatabaseStateCards = memo(function DatabaseStateCards({ db, history, target }: { db: DatabaseStatus; history: DatabaseHistory; /** 고정한 시각에서 갈 곳 */ target?: MomentTarget }) {
  const { now } = db;
  const { points, range, window, step } = history;
  const past = isPast(range);
  const has = (key: ValueKey) => now?.[key] !== undefined || points.some((point) => point[key] !== undefined);
  const hitBefore = recentPair(history, 'cacheHitPercent').baseline;
  const limit = now?.memoryLimitBytes ?? lastPoint(points, 'memoryLimitBytes')?.memoryLimitBytes;
  const cards = ([
    { key: 'diskReadBytesPerSecond', label: '디스크 읽기', figure: bytes('/s'), kind: 'avg', detail: now?.cacheHitPercent !== undefined && `캐시 적중률 ${now.cacheHitPercent.toFixed(1)}%` },
    { key: 'memoryBytes', label: '메모리', figure: bytes(), kind: 'avg', top: limit, detail: limit === undefined ? undefined : limit > 0 ? `한도 ${bytesText(limit)}` : '한도 없음' },
    ...(has('diskReadBytesPerSecond') ? [] : [{ key: 'cacheHitPercent', label: '캐시 적중률', figure: fixed(1, '%'), kind: 'avg', top: 100, detail: hitBefore !== undefined && `지난주 같은 시간 ${hitBefore.toFixed(1)}%` }]),
    { key: 'sizeBytes', label: '크기', figure: bytes(), kind: 'last', detail: growthText(db) },
    { key: 'keys', label: '키', figure: keyCount, kind: 'last', detail: now?.expiredKeysPerSecond !== undefined && `만료 초당 ${formatCount(now.expiredKeysPerSecond)}개` },
    { key: 'evictedKeys', label: '메모리 부족으로 삭제된 키', figure: (value: number) => ({ value: formatCount(value), unit: '개' }), kind: 'sum' },
    { key: 'deadlocks', label: '데드락', figure: (value: number) => ({ value: formatCount(value), unit: '건' }), kind: 'sum' },
    { key: 'replicationLagSeconds', label: '복제 지연', figure: seconds, kind: 'avg', detail: now?.replicas ? `복제 서버 ${now.replicas}대` : undefined },
  ] as Card[]).filter(({ key }) => has(key));
  if (cards.length === 0) return null;
  return (
    <Section title="그 밖의 지표">
      <SharedTimeCursor inherit><div className={`grid grid-cols-1 gap-tile ${cards.length === 3 ? 'md:grid-cols-3' : cards.length < 3 ? 'sm:grid-cols-2' : 'sm:grid-cols-2 xl:grid-cols-4'}`}>
        {cards.map(({ key, label, figure, kind, detail, top }) => {
          const summary = summaryOf(points, key);
          const last = lastPoint(points, key);
          const value = kind === 'sum' ? summary?.sum : !past ? now?.[key] : kind === 'last' ? last?.[key] : summary?.avg;
          const shown = value === undefined ? undefined : figure(value);
          const note = kind === 'sum' ? rangeName(range) : value === undefined ? last && `마지막 값 ${text(figure(last[key]!))} · ${formatDateTime(last.t)}`
            : !past ? detail : kind === 'avg' ? summary && `최대 ${text(figure(summary.max))}` : undefined;
          const series = splitGaps(thin(points, key, step).map((point) => ({ t: point.t, v: point[key] })), step).rows;
          return (
            <div key={key} data-layout-card className="flex min-w-0 flex-col justify-between gap-title surface-card p-4 sm:p-5">
              <Stat label={past && kind === 'avg' ? `${label} · 평균` : label} value={shown?.value ?? '-'} unit={shown?.unit || undefined} detail={note || '\u00a0'} />
              {series.length > 0 ? <MomentPlot below title={label} window={window} inset={TREND_INSET} rows={series} minStep={step} target={target} format={(at) => text(figure(at))}
                series={[{ key: 'v', label, color: tierStyle('lead').color }]}><Sparkline trend={{ points: series, window, yMax: Math.max(top ?? 0, (summary?.max ?? 0) * 1.15) || 1 }} /></MomentPlot> : <div className={TREND_HEIGHT} />}
            </div>
          );
        })}
      </div></SharedTimeCursor>
    </Section>
  );
});
