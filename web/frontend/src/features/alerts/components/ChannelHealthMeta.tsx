import { Link } from 'react-router-dom';
import { channelAlertsPath } from '../alertPaths';
import { Tooltip } from '../../../components/common/Tooltip';
import { formatAgo } from '../../../utils/incidentFormat';
import { LoadErrorBanner, StatusLight } from '../../../components/common';
import type { AlertsData, ChannelHealth } from '../useAlertsData';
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

/** 알림 채널 탭의 조회 실패. 채널과 발송 현황은 함께 다시 부르므로 안내도 하나다. */
export function ChannelsLoadError({ data: { channels, health, reloadChannels } }: { data: AlertsData }) {
  const error = channels.error ?? health.error;
  if (!error) return null;
  return <LoadErrorBanner title={`${channels.error ? '알림 채널' : '채널별 발송 현황'}을 불러오지 못했습니다`} message={error}
    onRetry={reloadChannels} retrying={channels.pending || health.pending} />;
}

interface Props {
  channelId: string;
  /** 모든 채널의 발송 현황. 받지 못했으면 undefined다. */
  health: ChannelHealth | undefined;
  compact?: boolean;
}

export function ChannelHealthMeta({ channelId, health: all, compact = false }: Props) {
  // 모르는 것을 `발송 이력 없음`, `규칙 0개`라고 하지 않는다.
  if (!all) return <p className="type-control text-text-muted">발송 현황 확인 불가</p>;
  const health = all[channelId];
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
