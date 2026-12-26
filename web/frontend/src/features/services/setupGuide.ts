import type { AgentCapabilityState, AgentCapabilityStatus, AgentCollectionCapability, AgentProfileKind, ConnectedAgent } from '../../services/api';
import type { CollectorSetupStatus } from '../../services/api/agents';
import { DATA_ORDER } from '../connections/connectCopy';
import { lastReceipt, receiptState } from '../telemetry/signals';

export type SetupState = 'ready' | 'waiting' | 'issue' | 'optional';

/** 켠 기능을 화면 순서(DATA_ORDER)로. 저장된 순서는 켠 차례라 화면마다 달랐다. 수집 범위 `전체`는 capabilities가 빈 배열이다. 빈 배열을 "할 일 없음"으로 읽으면 진행 표시가 곧바로 완료가 됐다. */
export function enabledCapabilities(agent: Pick<ConnectedAgent, 'profile'>): AgentCollectionCapability[] {
  const enabled = agent.profile?.capabilities ?? [];
  return DATA_ORDER.filter((capability) => enabled.length === 0 || enabled.includes(capability));
}

/** 앱이 보내는 OTLP를 Docker Collector가 받는 수집 범위인지(백엔드 AgentProfile.ReceivesTelemetry와 같다). */
export function receivesTelemetry(agent: Pick<ConnectedAgent, 'profile'>): boolean {
  const enabled = enabledCapabilities(agent);
  return enabled.includes('api') || enabled.includes('metrics');
}

export function capabilityState(status?: AgentCapabilityStatus): SetupState {
  if (!status) return 'waiting';
  return status.state === 'available' ? 'ready' : 'issue';
}

function combineCapabilityState(states: (AgentCapabilityState | undefined)[]): SetupState {
  if (states.every((state) => state === 'available')) return 'ready';
  if (states.some((state) => state === 'degraded' || state === 'unavailable')) return 'issue';
  return 'waiting';
}

/**
 * 설정 가이드의 필수 단계 판정. 가이드(`MonitoringSetupPanel`)와 설치 진행 표시(`SetupProgress`의 `기능 확인`)가 같은 판정을 쓴다:
 * 둘이 따로 셈해서 진행 표시는 완료인데 바로 아래 가이드는 `필수 1/4`였다.
 */
export function setupGuide(agent: ConnectedAgent, status: CollectorSetupStatus | null | undefined, statusFailed = false) {
  const report = agent.capabilities;
  const enabled = enabledCapabilities(agent);
  const connected = Boolean(status?.connected) && !statusFailed;
  const received = (signal: string) => Boolean(status?.signals.some((item) => item.signal === signal));
  const containerCollection = enabled.includes('uptime') || enabled.includes('logs');
  const infrastructure = enabled.includes('infrastructure');
  const api = enabled.includes('api');
  const metrics = enabled.includes('metrics');
  const basicCapabilityState: SetupState = containerCollection || infrastructure
    ? combineCapabilityState([
      ...(containerCollection ? [report?.containerMonitoring.state] : []),
      ...(infrastructure ? [report?.hostMetrics.state] : []),
    ])
    : 'optional';
  const basicDataReady = (!enabled.includes('uptime') || received('uptime')) && (!enabled.includes('logs') || received('logs')) && (!infrastructure || received('infrastructure'));
  // 기능 보고(capabilities)가 아직 없어도 그 데이터가 들어오고 있으면 쓸 수 있는 것이다. 보고만 기다리면 아래 수신 확인은 모두
  // `수집 중`인데 단계는 `확인 중`으로 같은 상자 안에서 엇갈렸다(2026-12-18 데스크톱 점검). 보고가 문제를 말하면 그것이 먼저다.
  const basicKnown: SetupState = basicCapabilityState === 'waiting' && connected && basicDataReady && !report ? 'ready' : basicCapabilityState;
  const basicState: SetupState = basicKnown === 'ready' && (!connected || !basicDataReady) ? 'waiting' : basicKnown;
  const traceCapabilityState = !api ? 'optional' : !report?.automaticTracing && connected && received('traces') ? 'ready' : capabilityState(report?.automaticTracing);
  const tracingState: SetupState = traceCapabilityState === 'ready' && (!connected || !received('traces')) ? 'waiting' : traceCapabilityState;
  const requiredTotal = 1 + Number(containerCollection || infrastructure) + Number(api) + Number(metrics);
  const requiredReady = Number(connected && Boolean(status?.configApplied)) + Number(basicState === 'ready') + Number(tracingState === 'ready') + Number(metrics && connected && received('metrics'));
  const expectedSignals = enabled.map((capability) => capability === 'api' ? 'traces' : capability);
  const receiving = expectedSignals.filter((signal) => receiptState(lastReceipt(status?.signals ?? [], signal)) === 'collecting').length;
  return {
    enabled, connected, containerCollection, infrastructure, api, metrics,
    /** 기능은 쓸 수 있는데 데이터가 아직 오지 않았다(`수신 대기`). 기능 보고 자체가 없으면 `확인 중`이다. */
    basicAwaitingData: basicKnown === 'ready' && basicState === 'waiting',
    basicState, tracingState, requiredReady, requiredTotal,
    requiredComplete: requiredReady === requiredTotal,
    expectedSignals, receiving,
    /**
     * 설정이 끝나고 기대한 데이터가 모두 들어온다. 가이드는 단계 카드·수신 목록을 접고, 서버 개요는 끝난 가이드를 개요 아래로 내린다
     * (소유자 결정 4). 서버 상세가 이 값을 직접 계산한다: 가이드가 효과로 부모에게 알리면 한 번 그린 뒤 자리가 바뀌었다.
     */
    settled: requiredReady === requiredTotal && !statusFailed && receiving === expectedSignals.length,
  };
}

/** 수집 범위가 사용자 지정인데 기능을 하나도 켜지 않았다. 제출 버튼을 끄지 않고 제출할 때 오류로 말한다(꺼진 버튼은 까닭을 말하지 못한다). */
export const noCapabilitySelected = (profileKind: AgentProfileKind, customCapabilities: AgentCollectionCapability[]) =>
  profileKind === 'custom' && customCapabilities.length === 0;

/** 그 오류를 보일 때 포커스를 첫 기능 스위치로 옮긴다. 오류는 스위치들 바로 위에 있고 스위치의 scroll-mt가 그 자리를 남긴다: 오류가 화면 밖이면 눌러도 아무 일이 없는 것처럼 보였다. */
export const focusFirstCapability = (form: HTMLFormElement) =>
  form.querySelector<HTMLElement>('[data-capability-toggles] [role="switch"]')?.focus();
