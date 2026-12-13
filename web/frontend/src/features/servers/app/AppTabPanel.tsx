import { useEffect, useMemo, useState } from 'react';
import { Button, EmptyState, type CollectionStatus, type GlobalTimeRange } from '../../../components/common';
import type { ObservedService } from '../../../services/api';
import { ApiExclusionsSettings } from '../../api-requests/ApiExclusionsSettings';
import { useRequestWindow } from '../../api-requests/useRequestQuery';
import { SIGNAL_TARGET, connectAction, connectObject } from '../../connections/connectCopy';
import { DirectServiceLogsTab } from '../../logs/components/ServiceLogsTab';
import { DirectServiceMetricsTab } from '../../metrics/ServiceMetricsTab';
import { DirectServiceRequestsTab } from '../../api-requests/ServiceRequestsTab';
import { DirectServiceTracesTab } from '../../traces/components/ServiceTracesTab';
import { useMetricHealth } from '../../metrics/useMetricHealth';
import { api, type UptimeMonitor } from '../../../services/api';
import { monitorIncidents } from '../../api-requests/requestInsights';
import { receiptCollection } from '../../telemetry/signals';
import { ConnectPrompt } from '../components/ConnectPrompt';
import type { AppTabItem } from './appTabs';
import { Clock, Plus } from 'lucide-react';
import { AdminOnly, useIsAdmin } from '../../../contexts/AuthContext';

interface PanelProps {
  app: ObservedService; range: GlobalTimeRange; token: number; traceId?: string; onRotateKey: () => void; onChanged: () => Promise<void>;
  /** 같은 서버의 업타임 모니터. API 요청 탭이 진행 중 장애를 차트 띠로 잇는다. */
  monitors?: UptimeMonitor[];
}

/** 열린 탭의 본문. 앱이 그 데이터 유형을 받지 않으면 연결 안내(이 앱에 더하기)이고, 받으면 데이터 화면이다. */
export function AppTabBody({ tab, connected, onConnect, ...panel }: PanelProps & { tab: AppTabItem; connected: boolean; onConnect: () => void }) {
  if (!connected) {
    const target = SIGNAL_TARGET[tab.signal];
    return (
      <ConnectPrompt target={target} title={`이 앱의 ${connectObject(target)} 연결하세요`} description={`${tab.connect} 연결을 누르면 이 앱의 API Key에 권한을 더하고 설정 예시를 받습니다.`}>
        <AdminOnly><Button onClick={onConnect}><Plus />{connectAction(target)}</Button></AdminOnly>
      </ConnectPrompt>
    );
  }
  return <AppTabPanel tab={tab.key} {...panel} />;
}

/** 데이터 화면은 Docker 서비스 상세와 같은 컴포넌트다(소스만 앱이다). 탭마다 필요한 조회만 한다. */
export function AppTabPanel({ tab, app, range, token, traceId, onRotateKey, onChanged, monitors }: PanelProps & { tab: AppTabItem['key'] }) {
  if (tab === 'logs') return <AppLogs app={app} range={range} token={token} traceId={traceId} onRotateKey={onRotateKey} />;
  if (tab === 'traces') return <AppTraces app={app} range={range} token={token} />;
  if (tab === 'requests') return <AppRequests app={app} range={range} token={token} traceId={traceId} onChanged={onChanged} monitors={monitors ?? []} />;
  return <AppMetrics app={app} range={range} token={token} onRotateKey={onRotateKey} />;
}

function AppTraces({ app, range, token }: { app: ObservedService; range: GlobalTimeRange; token: number }) {
  const window = useRequestWindow(range, token);
  return <DirectServiceTracesTab observedServiceId={app.id} refreshKey={token} range={range} window={window} />;
}

/**
 * 한 번도 받지 못한 신호의 탭. 메트릭 탭과 같은 안내다: 앱을 다시 시작하면 들어오고, 설정이 없으면 API Key를 재발급해 새 설정을 받는다.
 * 재발급은 관리자만 할 수 있으므로 읽기 전용 계정에게는 버튼 없이 안내만 보인다.
 */
function AwaitingData({ noun, arrival, onRotateKey }: { noun: string; arrival: string; onRotateKey: () => void }) {
  const admin = useIsAdmin();
  return (
    <EmptyState icon={Clock} title={`${noun} 수신 대기`}
      description={`${arrival} 연결 설정이 없다면 API Key를 재발급해 새 설정을 받으세요.`}
      action={admin ? { label: 'API Key 재발급', onClick: onRotateKey } : undefined} />
  );
}

function AppLogs({ app, range, token, traceId, onRotateKey }: { app: ObservedService; range: GlobalTimeRange; token: number; traceId?: string; onRotateKey: () => void }) {
  // 앱이 아무것도 받은 적이 없으면(lastSeenAt 없음) 빈 목록의 `이 기간에 받은 로그가 없습니다` 대신 무엇을 하면 들어오는지 말한다.
  // 목록은 그대로 불러온다: 판정이 틀려도 받은 로그를 가리지 않고, 실패는 실패로 보인다.
  const awaiting = app.isActive && !app.lastSeenAt
    ? <AwaitingData noun="로그" arrival="앱을 다시 시작한 뒤 로그를 남기면 바로 들어옵니다." onRotateKey={onRotateKey} /> : undefined;
  return <DirectServiceLogsTab observedServiceId={app.id} refreshKey={token} range={range} traceId={traceId} emptyState={awaiting} />;
}

function AppRequests({ app, range, token, traceId, onChanged, monitors }: { app: ObservedService; range: GlobalTimeRange; token: number; traceId?: string; onChanged: () => Promise<void>; monitors: UptimeMonitor[] }) {
  const window = useRequestWindow(range, token);
  const incidents = useMemo(() => monitorIncidents(app.serverId, monitors), [app.serverId, monitors]);
  // 트레이스 수신 기준. lastSeenAt은 로그 수신으로도 갱신되어 트레이스를 받은 적 없는 앱도 수신 중으로 보인다.
  const [collection, setCollection] = useState<CollectionStatus | undefined>();
  // 저장한 제외 경로. 서버 데이터를 다시 불러오기 전에도 개수가 맞게 이 값을 먼저 쓴다.
  const [savedPaths, setSavedPaths] = useState<string[] | null>(null);
  useEffect(() => {
    let current = true;
    api.getObservedServiceSetupStatus(app.id)
      .then((receipts) => { if (current) setCollection(receiptCollection(receipts, 'traces')); }, () => { if (current) setCollection(undefined); });
    return () => { current = false; };
  }, [app.id, token]);
  return (
    // 요청 → 제외 경로 설정 24px(group)
    <div className="page-stack">
      <DirectServiceRequestsTab observedServiceId={app.id} refreshKey={token} range={range} window={window} traceId={traceId} awaitingData={collection === 'waiting'} incidents={incidents} />
      <ApiExclusionsSettings key={app.id} serviceId={app.id} paths={savedPaths ?? app.apiExcludePaths ?? []}
        onSaved={(paths) => { setSavedPaths(paths); void onChanged(); }} />
    </div>
  );
}

function AppMetrics({ app, range, token, onRotateKey }: { app: ObservedService; range: GlobalTimeRange; token: number; onRotateKey: () => void }) {
  const metricHealth = useMetricHealth({ kind: 'direct', observedServiceId: app.id }, token);
  return (
    <DirectServiceMetricsTab observedServiceId={app.id} state={metricHealth} refreshKey={token} range={range} active={app.isActive} noun="앱"
      empty={app.isActive ? <AwaitingData noun="메트릭" arrival="앱을 다시 시작하면 1분 안에 첫 메트릭이 들어옵니다(내보내기 주기 기본 60초)." onRotateKey={onRotateKey} /> : undefined} />
  );
}
