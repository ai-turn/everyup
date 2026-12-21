import { useState } from 'react';
import { Button, COPY_ACTION_SUBTLE, CopyButton, SecretBox, SecretCopyButton, SegmentedControl } from '../../../components/common';
import { connectView } from '../../connections/connectCopy';
import { useConnectionAddress } from '../../services/useConnectionAddress';
import { ConnectionAddressField } from '../../services/components/ConnectionAddressField';
import { TelemetryReceiptStatus } from '../../services/components/TelemetryReceiptStatus';
import { copyOrWarn as copy } from '../../../hooks/useClipboardCopy';
import type { InfrastructureResourceSetup } from '../../../services/api';
import { Check, TriangleAlert } from 'lucide-react';

type RunMode = 'docker' | 'binary';
const RUN_MODES = [{ label: 'Docker', value: 'docker' }, { label: '바이너리', value: 'binary' }] as const;
const COLLECTOR_IMAGE = 'otel/opentelemetry-collector-contrib:0.164.0';

// `hostmetrics`는 2026-04에 `host_metrics`로 바뀐 receiver의 옛 이름이다. 새 버전도 옛 이름을
// 받지만 그 전 버전은 새 이름을 모른다 — 설치된 Collector 버전을 가리지 않도록 옛 이름을 쓴다.
// Docker에서는 호스트의 /를 /hostfs로 읽어야 컨테이너가 아니라 호스트를 잰다.
function collectorConfig(setup: InfrastructureResourceSetup, endpoint: string, mode: RunMode) {
  return [
    'receivers:',
    '  hostmetrics:',
    ...(mode === 'docker' ? ['    root_path: /hostfs'] : []),
    '    collection_interval: 30s',
    '    scrapers:',
    '      cpu:',
    '        metrics:',
    '          system.cpu.utilization:',
    '            enabled: true',
    '      load:',
    '      memory:',
    '      paging:',
    '      filesystem:',
    '      network:',
    'processors:',
    '  batch:',
    'exporters:',
    '  otlphttp/everyup:',
    `    endpoint: ${endpoint}`,
    '    headers:',
    `      Authorization: "Bearer ${setup.apiKey}"`,
    'service:',
    '  pipelines:',
    '    metrics:',
    '      receivers: [hostmetrics]',
    '      processors: [batch]',
    '      exporters: [otlphttp/everyup]',
  ].join('\n');
}

// --network host: /proc/net은 읽는 프로세스의 네트워크를 보여 주므로, 호스트 네트워크에 있어야 호스트 트래픽이 잡힌다.
const RUN_COMMAND: Record<RunMode, string> = {
  docker: [
    'docker run -d --name everyup-collector --restart unless-stopped \\',
    '  --network host \\',
    '  -v /:/hostfs:ro \\',
    '  -v "$PWD/otelcol-contrib.yaml:/etc/otelcol-contrib/config.yaml:ro" \\',
    `  ${COLLECTOR_IMAGE}`,
  ].join('\n'),
  binary: 'otelcol-contrib --config otelcol-contrib.yaml',
};

export function InfrastructureCollectorSetupResult({
  setup,
  title,
  onDone,
  doneLabel,
  onKeyCopied,
}: {
  setup: InfrastructureResourceSetup;
  title: string;
  onDone: () => void;
  /** 끝 버튼 이름. 기본은 인프라 보기이고, 키만 다시 받는 창은 닫기다. */
  doneLabel?: string;
  /** API Key나 키가 든 설정을 복사했다(버튼 또는 직접 선택). 닫기 확인(`useUncopiedKeyGuard`)이 쓴다. */
  onKeyCopied: () => void;
}) {
  const address = useConnectionAddress();
  const [mode, setMode] = useState<RunMode>('docker');
  const config = address.valid ? collectorConfig(setup, address.endpoint, mode) : 'Collector가 닿는 EveryUp 서버 주소를 입력하세요.';
  const copyKey = (value: string) => copy(value).then(ok => { if (ok) onKeyCopied(); return ok; });
  return (
    <>
    <div className="modal-body space-y-item p-6">
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-ok-bg text-ok-text"><Check /></span>
        <div>
          <h3 className="type-card-title text-text">{title}</h3>
        </div>
      </div>
      {/* 한 번만 보이는 값(DESIGN.md §6): 경고와 키를 주소보다 먼저 두고, 복사는 바닥의 주 버튼이다. */}
      <div className="space-y-label">
        <p className="type-label text-text">API Key</p>
        <p className="flex items-start gap-1.5 type-label text-text"><TriangleAlert className="text-attn-text" />지금 복사하세요. 이 창을 닫으면 API Key를 다시 볼 수 없습니다.</p>
        <SecretBox value={setup.apiKey} label="API Key" toastMessage="API Key를 복사했습니다" onCopied={onKeyCopied} copyable={false} />
      </div>
      <ConnectionAddressField address={address} />
      <div className="space-y-label">
        <p className="type-label text-text">실행 방법</p>
        <SegmentedControl options={RUN_MODES} value={mode} onChange={setMode} ariaLabel="OpenTelemetry Collector 실행 방법" />
        <p className="type-body text-text-muted">
          {mode === 'docker'
            ? 'Linux 호스트 기준입니다. 호스트의 /를 읽기 전용으로 마운트해 컨테이너가 아닌 호스트를 측정합니다.'
            : <>서버에 otelcol-contrib을 설치한 뒤 실행합니다. <a href="https://github.com/open-telemetry/opentelemetry-collector-releases/releases" target="_blank" rel="noreferrer" className="text-text link-underline">otelcol-contrib 릴리스(GitHub)</a></>}
        </p>
      </div>
      <div className="space-y-label">
        <div className="flex items-center justify-between gap-2">
          <p className="type-label text-text">otelcol-contrib.yaml</p>
          <CopyButton disabled={!address.valid} onCopy={() => copyKey(config)} title="OpenTelemetry Collector 설정 복사" className={COPY_ACTION_SUBTLE}>복사</CopyButton>
        </div>
        <pre data-scroll-x onCopy={onKeyCopied} className="overflow-auto overscroll-x-contain whitespace-pre rounded-md bg-surface-hover p-4 font-mono text-xs text-text">{config}</pre>
      </div>
      <div className="space-y-label">
        <div className="flex items-center justify-between gap-2">
          <p className="type-label text-text">실행 명령</p>
          <CopyButton onCopy={() => copy(RUN_COMMAND[mode])} title="실행 명령 복사" className={COPY_ACTION_SUBTLE}>복사</CopyButton>
        </div>
        {/* 명령은 줄을 바꿔 다 보인다(320px에서 가로 스크롤 없이, DESIGN.md §3.9). 설정 파일은 들여쓰기가 뜻이라 가로로 둔다. */}
        <pre className="whitespace-pre-wrap break-all rounded-md bg-surface-hover p-4 font-mono text-xs text-text">{RUN_COMMAND[mode]}</pre>
      </div>
      <TelemetryReceiptStatus
        path={`/infrastructure-resources/${setup.id}/setup-status`}
        expected={['infrastructure']}
        note="OpenTelemetry Collector를 실행하면 30초 안에 첫 메트릭이 들어옵니다. 5초마다 수신 기록을 확인합니다."
      />
    </div>
    <div className="flex justify-end gap-2 border-t border-border px-6 py-4">
      <Button variant="secondary" onClick={onDone}>{doneLabel ?? connectView('infrastructure')}</Button>
      <SecretCopyButton value={setup.apiKey} label="API Key 복사" onCopied={onKeyCopied} />
    </div>
    </>
  );
}
