import { tabIssue } from '../tabIssue';
import type { TabItem } from '../../../components/common';
import type { ObservedService, TelemetrySignal } from '../../../services/api';
import type { AppTab } from '../serverPaths';
import { appPanelStatus, withoutErrorRate, worst, type ServerRow } from '../serverStatus';

export interface AppTabItem { key: AppTab; label: string; signal: TelemetrySignal; capability: 'logs' | 'api' | 'metrics'; connect: string }

// 탭 순서와 이름은 Docker 서비스 상세와 같다(업타임·인프라는 앱에 없다). capability는 서버 탭과 상태 판정의 이름이다.
// 증상(API 요청 → 그 요청의 트레이스)이 먼저, 원인을 찾는 로그와 런타임 메트릭이 뒤다(DESIGN.md §4.7, 2026-12-20).
export const APP_TABS: readonly AppTabItem[] = [
  { key: 'requests', label: 'API 요청', signal: 'traces', capability: 'api', connect: '앱이 OpenTelemetry로 트레이스를 보내면 요청 상태와 오류를 확인할 수 있습니다.' },
  { key: 'traces', label: '트레이스', signal: 'traces', capability: 'api', connect: 'API 요청을 연결하면 요청이 거친 구간을 이 탭에서 볼 수 있습니다. 트레이스는 따로 연결하지 않아도 됩니다.' },
  { key: 'logs', label: '로그', signal: 'logs', capability: 'logs', connect: '앱의 OpenTelemetry 로그를 연결하면 이 탭에서 검색하고 추이를 볼 수 있습니다.' },
  { key: 'metrics', label: '메트릭', signal: 'metrics', capability: 'metrics', connect: '앱이 OpenTelemetry로 보내는 메트릭을 차트로 볼 수 있습니다.' },
];
export const DEFAULT_APP_TAB: Record<'logs' | 'api' | 'metrics', AppTab> = { logs: 'logs', api: 'requests', metrics: 'metrics' };
export const isAppTab = (value: string | null): value is AppTab => APP_TABS.some((tab) => tab.key === value);

/** 앱의 상태(받는 데이터 유형 중 가장 나쁜 것, 서버 탭의 점과 같은 판정)와 탭 줄, 아직 받지 않는 데이터 유형. */
export function appSummary(row: ServerRow, app: ObservedService, stale: boolean) {
  const connected = (signal: TelemetrySignal) => app.signals.includes(signal);
  // API 오류율을 뺀 판정. 트레이스 탭(같은 기능이지만 오류율은 API 요청 탭의 일)과 머리말(오류율은 `▲ 확인 필요`로 따로 말한다)이 쓴다.
  const collected = withoutErrorRate(row);
  const worstStatus = (from: Parameters<typeof appPanelStatus>[0]) => {
    const statuses = APP_TABS.filter((item, index) => connected(item.signal) && APP_TABS.findIndex((other) => other.capability === item.capability) === index)
      .map((item) => appPanelStatus(from, item.capability, app, stale));
    const worstTone = worst(statuses.map((status) => status.tone));
    return statuses.find((candidate) => candidate.tone === worstTone) ?? statuses[0];
  };
  const tabs: TabItem<AppTab>[] = APP_TABS.map((item) => {
    if (!connected(item.signal)) return { key: item.key, label: item.label, muted: true, caption: '연결 전' };
    const itemStatus = appPanelStatus(item.key === 'traces' ? collected : row, item.capability, app, stale);
    return { key: item.key, label: item.label, ...tabIssue(itemStatus.tone, itemStatus.label) };
  });
  // 받지 않는 데이터 유형마다 그 유형의 첫 탭(traces는 API 요청 탭). 같은 유형의 탭은 하나로 센다.
  const missing = APP_TABS.filter((item, index) => !connected(item.signal) && APP_TABS.findIndex((other) => other.signal === item.signal) === index);
  return { status: worstStatus(row), headerStatus: worstStatus(collected), tabs, missing };
}
