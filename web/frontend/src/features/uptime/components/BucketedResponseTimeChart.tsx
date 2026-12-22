import { useEffect, useState, type ReactNode } from 'react';
import type { AlertRule, ResponseHistory, TimelineIncident } from '../../../services/api';
import { UptimeFetchNotice } from './UptimeFetchNotice';
import { ResponseTimeCard, type ResponseFailure } from './ResponseTimeCard';
import { responseSlots } from '../responseSlots';

interface BucketedResponseTimeChartProps {
  /** Memoize it: a new function reloads the chart. */
  load: () => Promise<ResponseHistory>;
  windowMs: number;
  bucketMs: number;
  caption: string;
  thresholds: AlertRule[];
  refreshKey?: number;
  controls?: ReactNode;
  incidents?: TimelineIncident[];
  failures?: ResponseFailure[];
  headingLevel?: 'h2' | 'h3';
}

// Docker 서비스 업타임 탭과 모니터 상세가 함께 쓰는 버킷 응답 시간 카드.
export function BucketedResponseTimeChart({ load, windowMs, bucketMs, caption, thresholds, refreshKey, controls, incidents, failures, headingLevel }: BucketedResponseTimeChartProps) {
  const [history, setHistory] = useState<ResponseHistory>({ points: [] });
  const [loadedAt, setLoadedAt] = useState(0);
  // First load only — a refresh keeps the previous chart instead of flashing the skeleton.
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  // 기간·대상이 바뀌면 처음부터 불러온다. key로 새로 만들면 카드 안의 기간 선택이 포커스를 잃었다.
  const [source, setSource] = useState(() => load);
  if (source !== load) {
    setSource(() => load);
    setHistory({ points: [] });
    setLoadedAt(0);
    setLoading(true);
    setError(false);
  }

  useEffect(() => {
    let active = true;
    const run = async () => {
      try {
        const data = await load();
        if (!active) return;
        setHistory(data);
        setError(false);
        setLoadedAt(Date.now());
      } catch {
        if (active) setError(true);
      } finally {
        if (active) setLoading(false);
      }
    };
    void run();
    return () => { active = false; };
  }, [load, refreshKey, attempt]);

  const windowStart = loadedAt - windowMs;
  const slots = responseSlots(history.points, windowStart, loadedAt, bucketMs);

  return (
      <ResponseTimeCard
        slots={slots}
        p95={history.p95Ms ?? null}
        caption={caption}
        window={[windowStart, loadedAt]}
        bucketMs={bucketMs}
        incidents={incidents}
        failures={failures}
        thresholds={thresholds}
        loading={loading}
        controls={controls}
        headingLevel={headingLevel}
        unavailable={error && loadedAt === 0}
        notice={error && <UptimeFetchNotice source="체크 이력" kept={loadedAt > 0} onRetry={() => setAttempt((value) => value + 1)} />}
      />
  );
}
