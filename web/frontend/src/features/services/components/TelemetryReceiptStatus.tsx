import { Tooltip } from '../../../components/common/Tooltip';
import { formatDistanceToNow } from 'date-fns';
import { ko } from 'date-fns/locale';
import { CollectionStatusBadge, LoadErrorBanner } from '../../../components/common';
import type { SignalReceipt } from '../../../services/api/agents';
import { useSetupStatus } from '../useSetupStatus';
import { DOCKER_CAPABILITY_NAME } from '../../connections/connectCopy';
import { appReceiptNote, lastReceipt, receiptState } from '../../telemetry/signals';
import { formatFullDateTime } from '../../../utils/incidentFormat';

const labels: Record<string, string> = { ...DOCKER_CAPABILITY_NAME, traces: DOCKER_CAPABILITY_NAME.api };

export function ReceiptList({ signals, expected }: { signals: SignalReceipt[]; expected: string[] }) {
  return <ul className="space-y-label" aria-live="polite">
    {expected.map(signal => {
      const last = lastReceipt(signals, signal);
      return <li key={signal} className="flex flex-wrap items-center gap-2 type-body text-text">
        <CollectionStatusBadge status={receiptState(last)} />
        {labels[signal] ?? signal}
        {/* 받은 적이 없으면 배지(`수신 대기`)가 이미 말한다. */}
        {last && <Tooltip content={formatFullDateTime(last)} focusable><span className="text-text-muted">
          마지막 수신 {formatDistanceToNow(new Date(last), { addSuffix: true, locale: ko })}
        </span></Tooltip>}
      </li>;
    })}
  </ul>;
}

/** One shape for every "did the data arrive?" block, wherever it is shown. */
// heading: 이 블록을 담은 제목의 한 단계 아래(설정 가이드 안이면 그 단계 제목과 같은 수준).
export function ReceiptPanel({ signals, expected, error, note, heading: Heading = 'h4' }: { signals: SignalReceipt[]; expected: string[]; error?: string; note?: string; heading?: 'h3' | 'h4' }) {
  return <section aria-label="데이터 수신 확인" className="space-y-label rounded-md bg-surface-hover p-4">
    <Heading className="type-label text-text">데이터 수신 확인</Heading>
    {/* 다시 시도 버튼이 없는 까닭: 5초마다 스스로 다시 확인한다. 그 사실을 말하지 않으면 멈춘 실패로 읽혔다. */}
    {error ? <LoadErrorBanner inline title="수신 상태를 확인하지 못했습니다" message={`${error} 5초마다 다시 확인합니다.`} /> : <ReceiptList signals={signals} expected={expected} />}
    {note && <p className="type-body text-text-muted">{note}</p>}
  </section>;
}

// note: Collector는 스스로 주기 전송하므로 인프라는 note를 따로 준다.
export function TelemetryReceiptStatus({ path, expected, note = appReceiptNote(expected) }: { path: string; expected: string[]; note?: string }) {
  const { data, error } = useSetupStatus<SignalReceipt[]>(path);
  return <ReceiptPanel
    signals={data ?? []}
    expected={expected}
    error={error}
    note={note}
  />;
}
