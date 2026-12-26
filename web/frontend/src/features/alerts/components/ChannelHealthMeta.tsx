import { Link } from 'react-router-dom';
import { channelAlertsPath } from '../alertPaths';
import { Tooltip } from '../../../components/common/Tooltip';
import { formatAgo } from '../../../utils/incidentFormat';
import { StatusLight } from '../../../components/common';
import type { NotificationChannelHealth } from '../../../services/api';
import { CircleCheck, Clock, ListChecks } from 'lucide-react';

/** 저장된 채널의 `테스트` 결과. 테스트는 이력에 남지 않으므로 이 화면에 있는 동안 채널 행에 남긴다(A-12). */
export interface ChannelTestOutcome { ok: boolean; at: string; message?: string }

export function ChannelTestResult({ result }: { result?: ChannelTestOutcome }) {
  if (!result) return null;
  const when = formatAgo(result.at);
  return (
    <span className="inline-flex min-w-0 flex-wrap items-center gap-x-1.5">
      <StatusLight tone={result.ok ? 'healthy' : 'error'} label={result.ok ? `테스트 성공 · ${when}` : `테스트 실패 · ${when}`} />
      {!result.ok && result.message && <span className="break-words type-caption text-text-muted">{result.message}</span>}
    </span>
  );
}

interface Props {
  channelId: string;
  health?: NotificationChannelHealth;
  compact?: boolean;
}

export function ChannelHealthMeta({ channelId, health, compact = false }: Props) {

  const sent = health?.successCount ?? 0;
  const failed = health?.failedCount ?? 0;
  const total = sent + failed;
  const ruleCount = health?.ruleCount ?? 0;
  const lastSentAt = health?.lastSentAt ? new Date(health.lastSentAt) : null;

  const successRate = total > 0 ? Math.round((sent / total) * 100) : null;
  const rateColor =
    successRate === null
      ? 'text-text-faint'
      : successRate >= 95
      ? 'text-ok-text'
      : successRate >= 80
      ? 'text-attn-text'
      : 'text-crit-text';

  const gap = compact ? 'gap-3' : 'gap-4';
  const text = 'type-control';

  return (
    <div className={`flex items-center flex-wrap ${gap} ${text} text-text-muted`}>
      <Tooltip content="최근 발송" focusable><span className="inline-flex items-center gap-1.5">
        <Clock />
        {lastSentAt
          ? formatAgo(lastSentAt)
          : '발송 이력 없음'}
      </span></Tooltip>

      {total > 0 ? (
        <Tooltip content="7일 성공률" focusable><span className={`inline-flex items-center gap-1.5 ${rateColor}`}>
          <CircleCheck />
          {successRate}% <span className="font-normal text-text-faint">({sent}/{total})</span>
        </span></Tooltip>
      ) : (
        <Tooltip content="최근 7일 발송 없음" focusable><span className="inline-flex items-center gap-1.5">
          <CircleCheck className="text-text-faint" />
          활동 없음
        </span></Tooltip>
      )}

      {failed > 0 && <Link className="link-underline text-crit-text" to={channelAlertsPath('history', channelId, 'failed')}>실패 {failed}</Link>}

      <span className="inline-flex items-center gap-1.5">
        <ListChecks />
        {ruleCount > 0
          ? <Link className="link-underline" to={channelAlertsPath('rules', channelId)} aria-label={`이 채널로 알림을 보내는 규칙 ${ruleCount}개`}>규칙 {ruleCount}개</Link>
          : '규칙 0개'}
      </span>
    </div>
  );
}
