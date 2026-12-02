import { useState, type KeyboardEvent } from 'react';
import type { UptimeMonitorMetric } from '../../../services/api';
import { Tooltip } from '../../../components/common';
import { formatFullDateTime, formatIncidentTime } from '../../../utils/incidentFormat';
import { checkFailureText, withRawError } from '../uptimeState';

/** `signal`: 하트비트. 응답 시간이 없으므로 성공한 신호에는 작업이 남긴 메시지를 보인다. */
export function RecentUptimeChecks({ metrics, paused = false, stale = false, signal = false }: { metrics: UptimeMonitorMetric[]; paused?: boolean; stale?: boolean; signal?: boolean }) {
  const [selected, setSelected] = useState<number | null>(null);
  const checks = [...metrics].sort((a, b) => Date.parse(a.checkedAt) - Date.parse(b.checkedAt)).slice(-10);
  if (checks.length === 0) return null;
  const index = Math.min(selected ?? checks.length - 1, checks.length - 1);
  const check = checks[index];
  const checkedAt = new Date(check.checkedAt);
  const time = formatIncidentTime(check.checkedAt);
  const outcome = check.status === 'success' && !signal ? [check.statusCode ? `HTTP ${check.statusCode}` : '', `${Math.round(check.responseTime).toLocaleString()}ms`]
    : check.status === 'failure' ? [checkFailureText(check)] : [check.statusCode ? `HTTP ${check.statusCode}` : '', check.errorMessage ?? ''];
  const result = [paused ? '정지 전 기록' : '', time, check.status === 'failure' ? '실패' : check.statusCode ? '' : '정상', ...outcome].filter(Boolean);
  const summary = `${stale ? '이전에 불러온 기록입니다. ' : ''}최근 체크 ${checks.length}회. ${formatFullDateTime(checkedAt)} ${check.status === 'success' ? '정상' : '실패'}, ${result.join(', ')}`;
  const detail = check.status === 'failure' ? withRawError(summary, check.errorDetail) : summary;
  const move = (event: KeyboardEvent) => {
    const next = { ArrowLeft: index - 1, ArrowRight: index + 1, Home: 0, End: checks.length - 1 }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    setSelected(Math.max(0, Math.min(checks.length - 1, next)));
  };
  return (
    <Tooltip content={detail}>
    <div className="min-w-0" role="group" tabIndex={0} aria-label={`최근 체크 ${checks.length}회. 방향키로 체크를 옮깁니다`} onKeyDown={move} onMouseLeave={() => setSelected(null)} onBlur={() => setSelected(null)}>
      {/* G안 체크 막대: 가는 칸, 성공 uptime-ok · 실패 uptime-fail. 고른 칸은 옅어진다. */}
      <div className="flex h-3.5 gap-px">
        {checks.map((item, slot) => (
          <span key={item.id} onMouseEnter={() => setSelected(slot)}
            className={`w-1.5 shrink-0 rounded-xs ${item.status === 'success' ? 'bg-uptime-ok' : 'bg-uptime-fail'} ${slot === index ? 'opacity-60' : ''}`} />
        ))}
      </div>
      <p className="mt-1 flex flex-wrap gap-x-3 type-caption text-text-muted" aria-live="polite">
        {result.map((part) => <span key={part} className="max-w-full truncate">{part}</span>)}
      </p>
    </div>
    </Tooltip>
  );
}
