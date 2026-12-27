import type { DirectSetupStatus, RejectionReason } from '../../services/api';

const COLLECTOR_ENCODING = 'Collector 설정의 EveryUp exporter에서 encoding을 proto로 바꾸세요.';
// 한 번에 보내는 개수를 줄이는 변수. 메트릭에는 없다.
const BATCH_SIZE: Record<string, string> = { traces: 'OTEL_BSP_MAX_EXPORT_BATCH_SIZE', logs: 'OTEL_BLRP_MAX_EXPORT_BATCH_SIZE' };

/**
 * 거절한 이유(제목)와 할 일. 이유의 뜻은 백엔드 `internal/rejection`에 있다.
 * collector는 앱이 아니라 서버의 OpenTelemetry Collector가 보내는 연결(서버 로그, 자동 수집, 인프라)이다. 환경 변수가 없으므로 Collector 설정을 말한다.
 */
export const REJECTION_COPY: Record<RejectionReason, { title: string; action: (signal: string, collector?: boolean) => string }> = {
  json: {
    title: 'JSON 형식으로 보내고 있습니다',
    action: (_, collector) => collector ? COLLECTOR_ENCODING : 'OTEL_EXPORTER_OTLP_PROTOCOL=http/protobuf로 바꾸세요. 코드에서 exporter를 직접 만든 Node.js 앱은 이름이 -http로 끝나는 패키지 대신 -proto로 끝나는 패키지를 사용하세요.',
  },
  unreadable: {
    title: 'OTLP 형식이 아닌 데이터를 보내고 있습니다',
    action: (_, collector) => collector ? COLLECTOR_ENCODING : 'OTEL_EXPORTER_OTLP_PROTOCOL이 http/protobuf인지 확인하세요.',
  },
  too_large: {
    title: '한 번에 보내는 데이터가 4MB를 넘습니다',
    action: (signal, collector) => !collector && signal in BATCH_SIZE
      ? `${BATCH_SIZE[signal]}를 512보다 작게 설정하세요. Collector로 보내면 batch의 send_batch_max_size를 줄이세요.`
      : 'Collector로 보내면 batch의 send_batch_max_size를 줄이세요.',
  },
  signal_off: {
    title: '이 데이터가 오고 있지만 받지 않도록 설정되어 있습니다',
    action: () => '받으려면 연결을 켜세요.',
  },
  metrics_only: {
    title: '인프라 연결은 메트릭만 받습니다',
    action: () => 'Collector 설정의 이 pipeline에서 EveryUp exporter를 제거하세요.',
  },
  reissued_key: {
    title: '재발급하기 전의 API Key로 보내고 있습니다',
    action: () => '설치 명령을 실행했던 서버에서 새 설치 명령을 실행하세요. 그때까지의 데이터는 서버에 보관됩니다.',
  },
  inactive: {
    title: '연결이 중지되어 데이터를 받지 않습니다',
    action: (_, collector) => collector ? '다시 수집하려면 API Key를 재발급하고 새 설치 명령을 실행하세요.' : '다시 수집하려면 API Key를 재발급해 앱에 설정하세요.',
  },
};

export const UNIDENTIFIED_COPY: Record<NonNullable<DirectSetupStatus['unidentified']>[number]['reason'], string> = {
  invalid_key: 'API Key가 맞지 않습니다. 지금 연결하는 앱이나 서버에서 보낸 데이터라면 API Key를 다시 복사해 설정하세요.',
  missing_key: 'API Key가 없습니다. 지금 연결하는 앱에서 보낸 데이터라면 OTEL_EXPORTER_OTLP_HEADERS를 설정했는지 확인하세요.',
};

/** Collector가 보내는 연결에서 키가 없는 데이터에 보일 할 일. */
export const COLLECTOR_MISSING_KEY = 'API Key가 없습니다. 지금 연결하는 서버에서 보낸 데이터라면 Collector 설정의 EveryUp exporter에 API Key가 있는지 확인하세요.';
