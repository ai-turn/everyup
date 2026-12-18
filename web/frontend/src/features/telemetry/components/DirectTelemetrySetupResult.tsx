import { Button, COPY_ACTION_SUBTLE, CopyButton, SecretBox, SecretCopyButton } from '../../../components/common';
import { useConnectionAddress } from '../../services/useConnectionAddress';
import { ConnectionAddressField } from '../../services/components/ConnectionAddressField';
import { TelemetryReceiptStatus } from '../../services/components/TelemetryReceiptStatus';
import { appReceiptNote } from '../signals';
import { TelemetrySetupGuidance } from './TelemetrySetupGuidance';
import { copyOrWarn as copy } from '../../../hooks/useClipboardCopy';
import type { ObservedService, ObservedServiceSetup, TelemetrySignal } from '../../../services/api';
import { ChevronRight, TriangleAlert } from 'lucide-react';

const SIGNALS: TelemetrySignal[] = ['traces', 'metrics', 'logs'];
export type TelemetryConnectionResult =
  | { kind: 'issued'; service: ObservedServiceSetup }
  | { kind: 'attached'; service: ObservedService; signal: TelemetrySignal };

/**
 * 연결 결과 본문과 바닥. 새 키를 발급했으면 한 번만 보이는 값 창이다(DESIGN.md §6): 경고·키를 주소보다 먼저 두고,
 * 바닥의 주 버튼은 `API Key 복사`, 완료는 그 앞의 보조 버튼이다.
 */
export function DirectTelemetrySetupResult({ connection, title, onDone, doneLabel, onKeyCopied }: {
  connection: TelemetryConnectionResult; title: string; onDone: () => void; doneLabel?: string;
  /** API Key나 키가 든 환경 변수를 복사했다(버튼 또는 직접 선택). 닫기 확인(`useUncopiedKeyGuard`)이 쓴다. */
  onKeyCopied: () => void;
}) {
  const copyKey = (value: string) => copy(value).then(ok => { if (ok) onKeyCopied(); return ok; });
  const address = useConnectionAddress();
  const service = connection.service;
  const setup = connection.kind === 'issued' ? connection.service : null;
  const signals = connection.kind === 'attached' ? [connection.signal] : service.signals;
  const configuration = setup ? [
    `OTEL_SERVICE_NAME=${setup.name}`,
    `OTEL_EXPORTER_OTLP_ENDPOINT=${address.endpoint}`,
    'OTEL_EXPORTER_OTLP_PROTOCOL=http/protobuf',
    `OTEL_EXPORTER_OTLP_HEADERS=Authorization=Bearer ${setup.apiKey}`,
    ...SIGNALS.filter(signal => !setup.signals.includes(signal)).map(signal => `OTEL_${signal.toUpperCase()}_EXPORTER=none`),
  ].join('\n') : '';

  const appConfiguration = setup ? <div className="space-y-label">
    <div className="flex items-center justify-between gap-2">
      <p className="type-label text-text">OpenTelemetry 환경 변수</p>
      <CopyButton onCopy={() => copyKey(configuration)} disabled={!address.valid} title="환경 변수 복사" className={COPY_ACTION_SUBTLE}>복사</CopyButton>
    </div>
    <pre onCopy={onKeyCopied} className="whitespace-pre-wrap break-all rounded-md bg-surface-hover p-4 font-mono text-xs text-text">{address.valid ? configuration : '접근 가능한 서버 주소를 입력하세요.'}</pre>
  </div> : undefined;

  // 본문 순서는 답 먼저다: 제목 → 한 번만 보이는 키 → 수신 확인 → (펼침) 설정 방법. 주소·적용 안내를 앞에 두었을 때는
  // `데이터 수신 확인`이 1440에서도 스크롤 아래에 있었고, 키를 다시 받은 사람은 이미 아는 설정 안내를 지나야 했다(2026-12 디자인 점검).
  return <>
  <div className="modal-body space-y-item p-6">
    <div className="space-y-label">
      <h3 className="type-card-title text-text">{title}</h3>
      {!setup && <p className="type-body text-text-muted">기존 API Key에 권한을 추가했습니다. 실행 중인 OpenTelemetry 설정은 같은 주소와 키를 계속 사용합니다.</p>}
      {connection.kind === 'attached' && <p className="type-body text-text-muted">{`앱 설정에 OTEL_${connection.signal.toUpperCase()}_EXPORTER=none이 있다면 지우세요. 그대로 두면 이 데이터는 전송되지 않습니다.`}</p>}
    </div>
    {setup && <div className="space-y-label">
      {/* 경고는 키 바로 위 8px다. 칸 이름 `API Key`는 경고 문장이 이미 말한다. */}
      <p className="flex items-start gap-1.5 type-label text-text"><TriangleAlert className="text-attn-text" />지금 복사하세요. 이 창을 닫으면 API Key를 다시 볼 수 없습니다.</p>
      <SecretBox value={setup.apiKey} label="API Key" toastMessage="API Key를 복사했습니다" onCopied={onKeyCopied} copyable={false} />
    </div>}
    <TelemetryReceiptStatus path={`/observed-services/${service.id}/setup-status`} expected={signals} note={appReceiptNote(signals, connection.kind === 'attached')} />
    <details className="group">
      <summary className="flex cursor-pointer list-none items-center gap-1.5 type-label text-text [&::-webkit-details-marker]:hidden">
        <ChevronRight className="shrink-0 text-text-muted transition-transform group-open:rotate-90" />앱에 설정하는 방법
      </summary>
      <div className="mt-4 space-y-item">
        {setup && <ConnectionAddressField address={address} />}
        <TelemetrySetupGuidance signals={signals} appConfiguration={appConfiguration} />
      </div>
    </details>
  </div>
  <div className="flex justify-end gap-2 border-t border-border px-6 py-4">
    {setup ? <>
      <Button variant="secondary" onClick={onDone}>{doneLabel ?? '완료'}</Button>
      <SecretCopyButton value={setup.apiKey} label="API Key 복사" onCopied={onKeyCopied} />
    </> : <Button onClick={onDone}>{doneLabel ?? '완료'}</Button>}
  </div>
  </>;
}
