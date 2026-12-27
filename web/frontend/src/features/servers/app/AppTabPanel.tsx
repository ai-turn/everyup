import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Button, type GlobalTimeRange } from '../../../components/common';
import type { DirectSetupStatus, ObservedService, TelemetrySignal } from '../../../services/api';
import { ApiExclusionsSettings } from '../../api-requests/ApiExclusionsSettings';
import { useRequestWindow } from '../../api-requests/useRequestQuery';
import { SIGNAL_TARGET, connectAction, connectObject } from '../../connections/connectCopy';
import { DirectServiceLogsTab } from '../../logs/components/ServiceLogsTab';
import { DirectServiceMetricsTab } from '../../metrics/ServiceMetricsTab';
import { DirectServiceRequestsTab } from '../../api-requests/ServiceRequestsTab';
import { DirectServiceTracesTab } from '../../traces/components/ServiceTracesTab';
import { api, type UptimeMonitor } from '../../../services/api';
import { monitorIncidents } from '../../api-requests/requestInsights';
import { REJECTION_COPY } from '../../services/rejectionCopy';
import { AppReceipts } from '../../telemetry/components/AppReceipts';
import { AUTO_SETUP, SERVICE_QUESTIONS, collectorSignals, languageSetup } from '../../telemetry/appSetups';
import { SERVER_LOG_RECEIPTS } from '../../telemetry/serverLogs';
import { lastReceipt } from '../../telemetry/signals';
import { ConnectPrompt } from '../components/ConnectPrompt';
import type { AppTabItem } from './appTabs';
import { Plus, TriangleAlert } from 'lucide-react';
import { AdminOnly, useIsAdmin } from '../../../contexts/AuthContext';

interface PanelProps {
  app: ObservedService; range: GlobalTimeRange; token: number; traceId?: string; onRotateKey: () => void; onChanged: () => Promise<void>;
  /** 같은 서버의 업타임 모니터. API 요청 탭이 진행 중 장애를 차트 띠로 잇는다. */
  monitors?: UptimeMonitor[];
}

/** 앱이 데이터마다 무엇을 받았고 무엇을 거절했는지. 탭을 열 때와 새로고침 때 한 번 조회한다. 실패하면 모르는 것으로 둔다. */
function useAppSetupStatus(appId: string, token: number) {
  const [status, setStatus] = useState<DirectSetupStatus>();
  useEffect(() => {
    let current = true;
    api.getObservedServiceSetupStatus(appId).then((next) => { if (current) setStatus(next); }, () => { if (current) setStatus(undefined); });
    return () => { current = false; };
  }, [appId, token]);
  return status;
}

/** 열린 탭의 본문. 앱이 그 데이터 유형을 받지 않으면 연결 안내(이 앱에 더하기)이고, 받으면 데이터 화면이다. */
export function AppTabBody({ tab, connected, onConnect, ...panel }: PanelProps & { tab: AppTabItem; connected: boolean; onConnect: () => void }) {
  if (!connected) return <NotConnected app={panel.app} token={panel.token} tab={tab} onConnect={onConnect} />;
  return <AppTabPanel tab={tab.key} {...panel} />;
}

function NotConnected({ app, token, tab: { signal, connect }, onConnect }: { app: ObservedService; token: number; tab: AppTabItem; onConnect: () => void }) {
  const target = SIGNAL_TARGET[signal];
  // 앱은 이미 보내고 있는데 받지 않는 경우다. 연결만 하면 되므로 그 사실을 말한다.
  const refused = useAppSetupStatus(app.id, token)?.rejections.some((item) => item.signal === signal);
  return (
    <ConnectPrompt target={target} title={`이 앱의 ${connectObject(target)} 연결하세요`}
      description={refused ? `앱이 ${connectObject(target)} 보내고 있지만 받지 않도록 설정되어 있습니다.` : `${connect} 이 앱의 기존 API Key에 수집 권한을 추가합니다.`}>
      <AdminOnly><Button onClick={onConnect}><Plus />{connectAction(target)}</Button></AdminOnly>
    </ConnectPrompt>
  );
}

const TAB_SIGNAL: Record<AppTabItem['key'], TelemetrySignal> = { requests: 'traces', traces: 'traces', logs: 'logs', metrics: 'metrics' };

/** 데이터 화면은 Docker 서비스 상세와 같은 컴포넌트다(소스만 앱이다). 탭마다 필요한 조회만 한다. */
export function AppTabPanel({ tab, app, range, token: refreshToken, traceId, onRotateKey, onChanged, monitors = [] }: PanelProps & { tab: AppTabItem['key'] }) {
  // 기다리던 데이터가 오면 다음 갱신을 기다리지 않고 바로 다시 불러온다.
  const [arrivals, setArrivals] = useState(0);
  const token = refreshToken + arrivals;
  const onReceived = useCallback(() => { setArrivals((count) => count + 1); void onChanged(); }, [onChanged]);

  const signal = TAB_SIGNAL[tab];
  const status = useAppSetupStatus(app.id, token);
  // 이 탭의 데이터를 한 번도 받지 못했다. lastSeenAt은 다른 데이터로도 갱신되므로 수신 기록을 모를 때만 쓴다.
  const awaiting = app.isActive && (status ? !lastReceipt(status.signals, signal) : !app.lastSeenAt);
  // 이 탭의 데이터를 앱이 아니라 서버의 Collector가 보내는 앱이다.
  const byCollector = collectorSignals(app.setup).includes(signal);
  const collectorReceipts = app.setup === AUTO_SETUP.key ? { logHint: AUTO_SETUP.logHint, questions: SERVICE_QUESTIONS, collector: AUTO_SETUP.only } : SERVER_LOG_RECEIPTS;
  const receipts = awaiting ? <AppReceipts app={app} {...(byCollector ? collectorReceipts : languageSetup(app.setup) && { questions: ['설치 명령을 실행하거나 환경 변수를 넣고 앱을 재시작했나요?', ...SERVICE_QUESTIONS.slice(1)] })} since={app.createdAt} onReceived={onReceived} onEnabled={() => void onChanged()} /> : undefined;
  const waiting = awaiting ? <AwaitingData lost={byCollector ? '설치 명령을' : languageSetup(app.setup) ? '설치 명령이나 환경 변수를' : '환경 변수를'} onRotateKey={onRotateKey} receipts={receipts} /> : undefined;
  // 받던 데이터를 거절하기 시작했다(설정을 바꿨거나 연결을 중지했다). 아직 받은 적이 없으면 수신 확인이 말한다.
  const refused = awaiting ? undefined : status?.rejections.find((item) => item.signal === signal);

  return <>
    {refused && <div role="status" className="mb-heading flex items-start gap-2 surface-sunken px-4 py-3 type-body text-text">
      <TriangleAlert className="icon-lead text-attn-text" />
      <p className="min-w-0 wrap-anywhere"><span className="type-label">{REJECTION_COPY[refused.reason].title}</span> <span className="text-text-muted">{REJECTION_COPY[refused.reason].action(signal, byCollector)}</span></p>
    </div>}
    {tab === 'logs' ? <DirectServiceLogsTab incidents={monitorIncidents(app.serverId, monitors)} observedServiceId={app.id} refreshKey={token} range={range} traceId={traceId} emptyState={waiting} />
      : tab === 'traces' ? <AppTraces app={app} range={range} token={token} />
      : tab === 'requests' ? <AppRequests app={app} range={range} token={token} traceId={traceId} onChanged={onChanged} monitors={monitors} emptyState={waiting} />
      : <DirectServiceMetricsTab observedServiceId={app.id} refreshKey={token} range={range} active={app.isActive} empty={waiting} />}
  </>;
}

function AppTraces({ app, range, token }: { app: ObservedService; range: GlobalTimeRange; token: number }) {
  const window = useRequestWindow(range, token);
  return <DirectServiceTracesTab observedServiceId={app.id} refreshKey={token} range={range} window={window} />;
}

/**
 * 한 번도 받지 못한 데이터의 탭. 무엇이 왔고 왜 안 오는지는 수신 확인이 말하고, 환경 변수나 설치 명령을 잃었으면 API Key를 재발급해 다시 받는다.
 * 재발급은 관리자만 할 수 있으므로 읽기 전용 계정에게는 요청하라고 말한다.
 */
function AwaitingData({ lost, onRotateKey, receipts }: { lost: string; onRotateKey: () => void; receipts: ReactNode }) {
  const admin = useIsAdmin();
  return (
    <div className="space-y-heading">
      {receipts}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <p className="type-body text-text-muted">{admin ? `${lost} 다시 보려면 API Key를 재발급하세요.` : `${lost} 다시 보려면 관리자에게 API Key 재발급을 요청하세요.`}</p>
        {admin && <Button variant="secondary" size="sm" onClick={onRotateKey}>API Key 재발급</Button>}
      </div>
    </div>
  );
}

function AppRequests({ app, range, token, traceId, onChanged, monitors, emptyState }: { app: ObservedService; range: GlobalTimeRange; token: number; traceId?: string; onChanged: () => Promise<void>; monitors: UptimeMonitor[]; emptyState?: ReactNode }) {
  const window = useRequestWindow(range, token);
  const incidents = useMemo(() => monitorIncidents(app.serverId, monitors), [app.serverId, monitors]);
  // 저장한 제외 경로. 서버 데이터를 다시 불러오기 전에도 개수가 맞게 이 값을 먼저 쓴다.
  const [savedPaths, setSavedPaths] = useState<string[] | null>(null);
  return (
    // 요청 → 제외 경로 설정 24px(group)
    <div className="page-stack">
      <DirectServiceRequestsTab observedServiceId={app.id} refreshKey={token} range={range} window={window} traceId={traceId} emptyState={emptyState} incidents={incidents} />
      <ApiExclusionsSettings key={app.id} serviceId={app.id} paths={savedPaths ?? app.apiExcludePaths ?? []}
        onSaved={(paths) => { setSavedPaths(paths); void onChanged(); }} />
    </div>
  );
}
