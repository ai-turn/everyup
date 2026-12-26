import { useState, type KeyboardEvent } from 'react';
import type { UptimeMonitorMetric } from '../../../services/api';
import { Tooltip } from '../../../components/common';
import { formatFullDateTime, formatIncidentTime, withUnit } from '../../../utils/incidentFormat';
import { SLOT_CLASS } from '../historyDays';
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
  const outcome = check.status === 'success' && !signal ? [check.statusCode ? `HTTP ${check.statusCode}` : '', withUnit(Math.round(check.responseTime).toLocaleString(), 'ms')]
    : check.status === 'failure' ? [checkFailureText(check)] : [check.statusCode ? `HTTP ${check.statusCode}` : '', check.errorMessage ?? ''];
  const status = check.status === 'success' ? '정상' : '실패';
  // 화면 줄은 짧은 시각으로, 낭독은 전체 시각으로 한 번만 말한다(시각·결과를 두 번 읽던 것).
  const result = [paused ? '정지 전 기록' : '', time, !check.statusCode && check.status === 'success' ? status : '', ...outcome].filter(Boolean);
  // 막대의 색이 실패를 말한다. 까닭이 없을 때만 `실패`라고 쓴다.
  if (check.status === 'failure' && !outcome.some(Boolean)) result.push(status);
  const said = [paused ? '정지 전 기록' : '', status, ...outcome].filter(Boolean);
  const summary = `${stale ? '이전에 불러온 기록입니다. ' : ''}최근 체크 ${checks.length}회. ${formatFullDateTime(checkedAt)}, ${said.join(', ')}`;
  const detail = check.status === 'failure' ? withRawError(summary, check.errorDetail) : summary;
  const move = (event: KeyboardEvent) => {
    const next = { ArrowLeft: index - 1, ArrowRight: index + 1, Home: 0, End: checks.length - 1 }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    setSelected(Math.max(0, Math.min(checks.length - 1, next)));
  };
  // 체크 하나를 고르는 막대라 slider다. 옮길 때마다 화면 낭독기가 aria-valuetext(그 체크의 결과)를 읽는다.
  return (
    <Tooltip content={detail}>
    <div className="relative min-w-0" role="slider" tabIndex={0} aria-label={`최근 체크 ${checks.length}회. 방향키로 체크를 옮깁니다`}
      aria-valuemin={1} aria-valuemax={checks.length} aria-valuenow={index + 1} aria-valuetext={summary}
      onKeyDown={move} onMouseLeave={() => setSelected(null)} onBlur={() => setSelected(null)}>
      {/* G안 체크 막대: 업타임 띠와 같은 높이 문법(SLOT_CLASS) — 실패는 높은 빨강, 성공은 낮은 초록. 고른 칸은 윤곽선이다.
          막대는 칸 폭을 나눠 가진다(최대 12px). 6px 고정이면 넓은 화면에서 열의 2/3가 비었다. */}
      <div className="flex h-4 w-full items-end gap-px" aria-hidden="true">
        {checks.map((item, slot) => (
          <span key={item.id} onMouseEnter={() => setSelected(slot)}
            className={`max-w-3 flex-1 rounded-xs ${SLOT_CLASS[item.status === 'success' ? 'ok' : 'fail']} ${slot === index ? 'outline-1 outline-offset-1 outline-text-muted' : ''}`} />
        ))}
      </div>
      <p className="mt-1 flex gap-x-3 type-caption-stack tabular-nums whitespace-nowrap text-text-muted" aria-hidden="true">
        {result.map((part, at) => <span key={part} className={at === result.length - 1 ? 'min-w-0 truncate' : 'shrink-0'}>{part}</span>)}
      </p>
    </div>
    </Tooltip>
  );
}
