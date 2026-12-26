import type { CollectionStatus } from '../../components/common';
import type { ObservedService, SignalReceipt, TelemetrySignal } from '../../services/api';
import { DATA_ORDER, SIGNAL_TARGET, connectName } from '../connections/connectCopy';

/** 화면에 쓰는 데이터 유형 이름 (DESIGN.md §9: signal → 데이터 유형). 연결 버튼과 같은 이름이다: traces는 `API 요청`. */
export const signalLabel = (signal: string) => signal in SIGNAL_TARGET ? connectName(SIGNAL_TARGET[signal as keyof typeof SIGNAL_TARGET]) : signal;
/** 앱 하나가 보낼 수 있는 데이터(화면 순서, DATA_ORDER). */
export const APP_SIGNALS: readonly TelemetrySignal[] = ['traces', 'logs', 'metrics'];
/** 여러 데이터 유형의 이름. 저장된 순서와 상관없이 화면 순서(DATA_ORDER)다. */
export const signalList = (signals: string[]) => {
  const rank = (signal: string) => DATA_ORDER.indexOf(SIGNAL_TARGET[signal as keyof typeof SIGNAL_TARGET]);
  return [...signals].sort((a, b) => rank(a) - rank(b)).map(signalLabel).join(', ');
};

/**
 * 서버 탭의 앱 제거 액션. 다른 데이터 유형도 받는 앱이라면 이 탭의 연결만 끊는다 —
 * 앱 삭제는 로그·API·메트릭과 알림 규칙을 모두 지우므로, 한 탭에서 실수로 전부 잃지 않게 한다.
 */
export function serviceRemoval(service: ObservedService, signal: TelemetrySignal) {
  const label = signalLabel(signal);
  const others = service.signals.filter((s) => s !== signal);
  if (others.length > 0) {
    return {
      kind: 'detach' as const,
      button: `${label} 연결 해제`,
      title: `${service.name}의 ${label} 연결을 해제할까요?`,
      message: `이 앱의 ${label} 수집이 바로 중단되고 ${label} 탭에서 제외됩니다. ${signalList(others)} 수집은 계속됩니다. 저장된 ${label} 데이터는 보존 기간이 지나면 삭제됩니다.`,
      signals: others,
      done: `${label} 연결을 해제했습니다`,
    };
  }
  return {
    kind: 'delete' as const,
    // 확인 창의 제목은 대상을, 버튼은 동사 + 대상을 말한다(DESIGN §4.1 버튼 라벨).
    button: '앱 삭제',
    title: `${service.name} 앱을 삭제할까요?`,
    message: `이 앱의 ${label} 데이터, 연결 정보, 알림 규칙이 모두 삭제됩니다. 되돌릴 수 없습니다.`,
    signals: [] as TelemetrySignal[],
    done: `${service.name} 앱을 삭제했습니다`,
  };
}

// 앱 SDK가 언제 보내는지는 데이터 유형마다 다르다. 로그·트레이스는 일이 생겨야 나가고, 메트릭은 주기적으로 나간다.
/** 앱의 데이터가 아직 오지 않았을 때 그 줄 옆에 보이는 말. 언어를 알면 로그는 `AppSetup.logHint`로 바꾼다. */
export const APP_WAIT_HINT: Record<string, string> = {
  traces: '앱에 요청을 보내면 들어옵니다.',
  logs: '앱의 로거로 남긴 로그를 수집합니다. console.log나 print로 출력한 내용은 수집하지 않습니다.',
  metrics: '앱을 시작하고 1분 안에 들어옵니다.',
};

// Anything older than a collection interval plus slack is stale, not proof of
// a working pipeline — a receipt from last week must not read like success.
const DELAYED_AFTER_MS = 10 * 60 * 1000;

export function receiptState(last?: string): CollectionStatus {
  if (!last) return 'waiting';
  return Date.now() - new Date(last).getTime() > DELAYED_AFTER_MS ? 'delayed' : 'collecting';
}

/** 한 데이터 유형의 마지막 수신 시각. 서비스의 lastSeenAt은 다른 유형(로그 등)으로도 갱신되므로 쓰지 않는다. */
export function lastReceipt(receipts: SignalReceipt[], signal: string) {
  return receipts.filter(item => item.signal === signal).map(item => item.lastReceivedAt).sort().pop();
}
