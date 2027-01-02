import { useEffect, useState, type ReactNode } from 'react';
import type { AlertRule, ResponseHistory, TimelineIncident } from '../../../services/api';
import { UptimeFetchNotice } from './UptimeFetchNotice';
import { ResponseTimeCard, type ResponseFailure } from './ResponseTimeCard';
import type { MomentTarget } from '../../../components/charts';
import { responseSlots } from '../responseSlots';
import { formatDuration } from '../../../utils/incidentFormat';
import { stepOf, windowOf, type GlobalTimeRange } from '../../../components/common/timeRange';

interface BucketedResponseTimeChartProps {
  /** Memoize it: a new function reloads the chart. 대상이 바뀌면 key로 새로 만든다. */
  load: (range: GlobalTimeRange) => Promise<ResponseHistory>;
  range: GlobalTimeRange;
  thresholds: AlertRule[];
  refreshKey?: number;
  controls?: ReactNode;
  incidents?: TimelineIncident[];
  failures?: ResponseFailure[];
  headingLevel?: 'h2' | 'h3';
  /** 고정한 시각에서 갈 곳 */
  target?: MomentTarget;
}

// Docker 서비스 업타임 탭과 모니터 상세가 함께 쓰는 버킷 응답 시간 카드.
export function BucketedResponseTimeChart({ load, range, thresholds, refreshKey, controls, incidents, failures, headingLevel, target }: BucketedResponseTimeChartProps) {
  // 받은 값과 그 값의 창을 함께 둔다. 갱신하거나 기간을 바꾸는 동안에는 앞의 차트를 그대로 보인다.
  const [held, setHeld] = useState<{ history: ResponseHistory; window: [number, number] }>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    const run = async () => {
      try {
        const data = await load(range);
        if (!active) return;
        setHeld({ history: data, window: windowOf(range) });
        setError(false);
      } catch {
        if (active) setError(true);
      } finally {
        if (active) setLoading(false);
      }
    };
    void run();
    return () => { active = false; };
  }, [load, range, refreshKey, attempt]);

  const window = held?.window ?? windowOf(range);
  const bucketMs = held?.history.stepSeconds ? held.history.stepSeconds * 1000 : Math.max(stepOf(window, 90), 60_000);
  const slots = responseSlots(held?.history.points ?? [], window[0], window[1], bucketMs);

  return (
      <ResponseTimeCard
        target={target}
        slots={slots}
        p95={held?.history.p95Ms ?? null}
        caption={`${formatDuration(bucketMs / 1000)} 평균`}
        window={window}
        bucketMs={bucketMs}
        incidents={incidents}
        failures={failures}
        thresholds={thresholds}
        loading={loading}
        controls={controls}
        headingLevel={headingLevel}
        unavailable={error && !held}
        notice={error && <UptimeFetchNotice source="체크 기록" kept={Boolean(held)} onRetry={() => setAttempt((value) => value + 1)} />}
      />
  );
}
