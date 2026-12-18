import { Stat, StatusLight } from '../../../components/common';
import { Sparkline } from '../../../components/charts';
import { Skeleton } from '../../../components/skeleton';
import type { GaugeData } from '../../../types/infra';
import { overUsage, usageFill } from '../usage';


interface InfraGaugesProps {
  /** useInfraMetrics().gauges */
  gauges?: GaugeData[];
  loading: boolean;
}

export function InfraGauges({ gauges, loading }: InfraGaugesProps) {
  if (loading) {
    return (
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-4">
        {[1, 2, 3, 4].map((i) => (
          <Skeleton key={i} className="h-32 w-full rounded-xl" />
        ))}
      </div>
    );
  }

  return (
    <div className="grid grid-cols-2 xl:grid-cols-4 gap-4">
      {(gauges || []).map((gauge) => (
        <VitalGaugeCard key={gauge.label} gauge={gauge} />
      ))}
    </div>
  );
}

function VitalGaugeCard({ gauge }: { gauge: GaugeData }) {

  const pct = clampPercent(gauge.percentage);
  // 사용률(%)만 기준을 따진다. 네트워크는 1 Gbps를 100으로 둔 처리량이라 사용률 기준이 없다.
  const over = !gauge.displayUnit && overUsage(pct);
  // 목록·차트와 같은 소수 한 자리 — 67.4%를 여기서만 67로 보여 주면 다른 값처럼 읽힌다.
  const displayValue = gauge.displayValue ?? pct.toFixed(1);
  const displayUnit = gauge.displayUnit ?? '%';

  return (
    <article className="rounded-xl border border-border bg-surface p-4">
      {/* 글자는 공용 Stat(라벨 → 값 4px, 값 24/500, `%` 18/500, `MB/s` 12/400)이다. 기준을 넘으면 라벨 옆에 `▲ 확인 필요`(서버 개요 띠와 같다). */}
      <Stat label={over ? <span className="flex flex-wrap items-center gap-x-2 gap-y-intra">{gauge.label}<StatusLight tone="warn" label="확인 필요" /></span> : gauge.label}
        value={displayValue} unit={displayUnit} />

      {/* Rates (CPU·Network) read best as a trend; capacities (Memory·Disk) as fill. */}
      <div className="my-3 flex h-8 items-center">
        {gauge.spark && gauge.spark.length > 1 ? (
          <Sparkline values={gauge.spark} />
        ) : (
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-hover forced-colors:outline forced-colors:outline-1">
            <div className={`h-full rounded-full ${usageFill(pct)}`} style={{ width: `${pct}%` }} />
          </div>
        )}
      </div>

      {/* 보조 글은 자르지 않는다(네트워크는 수신·송신 두 줄). */}
      <p className="whitespace-pre-line wrap-anywhere type-caption-stack tabular-nums text-text-faint">{gauge.subtitle}</p>
    </article>
  );
}

function clampPercent(value: number) {
  return Math.max(0, Math.min(100, value));
}
