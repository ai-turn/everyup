import { useMemo } from 'react';
import { Button, ButtonLink, NoValue, OverflowMenu, StatusLight, Truncate, type GlobalTimeRange, type OverflowMenuItem } from '../../../components/common';
import type { ObservedService } from '../../../services/api';
import { formatDateTime } from '../../../utils/incidentFormat';
import { alertRulesPath } from '../../alerts/alertTarget';
import { SIGNAL_TARGET, connectAction } from '../../connections/connectCopy';
import { LogIngestLevels } from '../../logs/components/LogIngestLevels';
import { ATTENTION_STATUS, directSummary } from '../../api-requests/recentRequestStatus';
import { RecentRequestLine } from '../../api-requests/RecentRequests';
import { TargetHeader, type TargetConnection } from '../../targets/TargetHeader';
import { signalList } from '../../telemetry/signals';
import type { useDirectServicePanel } from '../../telemetry/useDirectServicePanel';
import { serverPath } from '../serverPaths';
import type { ServerRow } from '../serverStatus';
import type { AppTabItem, appSummary } from './appTabs';
import { ArrowRight, Ban, Bell, KeyRound } from 'lucide-react';
import { ViewerLock } from '../../../components/common/ViewerLock';

type HeaderProps = Parameters<typeof TargetHeader>[0];

/**
 * 앱 페이지의 머리말(DESIGN.md §4.7 대상 상세). 상태 줄, 연결 줄(받지 않는 유형을 더한다), 연결 정보,
 * 알림 규칙과 더보기(옮기기, 연결 중지, 연결 해제·삭제).
 */
export function AppHeader({ row, app, summary, connection, removalItem, back, range, onRangeChange, refresh, requestsShown, onStartSetup, onStartMove }: {
  row: ServerRow;
  app: ObservedService;
  summary: Pick<ReturnType<typeof appSummary>, 'headerStatus' | 'missing'>;
  connection: ReturnType<typeof useDirectServicePanel>['connection'];
  removalItem: OverflowMenuItem;
  back: HeaderProps['back'];
  /** 연결 전 탭이면 없다(볼 데이터가 없어 기간 선택을 두지 않는다). */
  range?: GlobalTimeRange;
  onRangeChange: (range: GlobalTimeRange) => void;
  refresh: HeaderProps['refresh'];
  /** API 요청 탭이 열려 있다. 그 탭의 첫 세 칸이 최근 10분의 수치와 판정을 보이므로 머리말에서는 뺀다. */
  requestsShown: boolean;
  onStartSetup: (item: AppTabItem) => void;
  onStartMove: () => void;
}) {
  const { headerStatus: status, missing } = summary;
  const fetchSummary = useMemo(() => directSummary(app.id), [app.id]);
  return (
    <TargetHeader
      title={app.name}
      crumbs={[{ label: row.server.name, to: serverPath(row.server.id) }]}
      back={back}
      // 상태 줄의 첫 항목은 앱의 건강(최근 10분 요청, 기준을 넘으면 `▲ 확인 필요`)이다. 수집 상태는 문제가 있을 때만 모양과 함께 남고,
      // 수신 중이면 `마지막 수신`만 둔다(DESIGN.md §4.7 대상 상세의 틀).
      status={<>
        {/* 확인 필요는 탭의 ▲와 같은 판정(row)이다. 수치는 서버 데이터를 다시 불러올 때마다 함께 불러와 둘이 어긋나지 않게 한다. */}
        {!status.stale && row.apiErrorApps.includes(app.id) && <StatusLight {...ATTENTION_STATUS} />}
        {app.signals.includes('traces') && !status.stale && !requestsShown && <RecentRequestLine fetchSummary={fetchSummary} refreshKey={refresh.updatedAt?.getTime()} />}
        {!status.receiving && <StatusLight tone={status.tone} label={status.label} />}
        {status.detail && <span>{status.detail}</span>}
        {!status.stale && app.lastSeenAt && <span className="tabular-nums">마지막 수신 {formatDateTime(app.lastSeenAt)}</span>}
      </>}
      connection={{ kind: 'otel', detail: <>{signalList(app.signals)} 수신</>, action: connectionAction(missing, onStartSetup) }}
      fieldsLabel="연결 정보"
      fields={[
        { label: 'API Key', value: <>
          {/* 키 값은 잘라도 되는 보조 값이다(접두어만 보이는 값). 없으면 `-`와 까닭이다(§2.8, 인프라 연결 정보와 같은 말). */}
          {connection.apiKeyMasked ? <Truncate text={connection.apiKeyMasked} className="font-mono" /> : <NoValue reason="저장된 API Key 없음" />}
          <span className="shrink-0"><ViewerLock><Button variant="ghost" onClick={connection.onRotateKey}><KeyRound />API Key 재발급</Button></ViewerLock></span>
        </> },
        ...(app.signals.includes('logs') ? [{ label: '로그 수집 레벨', value: <LogIngestLevels observedServiceId={app.id} /> }] : []),
      ]}
      actions={<>
        <ButtonLink collapseLabel variant="secondary" to={alertRulesPath({ kind: 'direct', serviceId: app.id })}>
          <Bell />알림 규칙
        </ButtonLink>
        {/* 연결 중지는 드물게 쓰는 조작이라 더보기에 둔다. 상태 줄에 두면 390px에서 상태 옆 100px 버튼이 수집 상태보다 먼저 눈에 띄었다. */}
        <OverflowMenu items={[
          { label: '다른 서버로 옮기기', icon: ArrowRight, onSelect: onStartMove },
          ...(connection.isActive ? [{ label: '연결 중지', icon: Ban, danger: true, onSelect: connection.onRevoke }] : []),
          removalItem,
        ]} />
      </>}
      range={range}
      onRangeChange={onRangeChange}
      refresh={refresh}
    />
  );
}

/**
 * 연결 줄의 조작. 직접 연결은 앱과 데이터 유형 단위다. 받지 않는 유형이 있으면 그 유형의 탭으로 옮기면서 연결 대화 상자를 연다
 * (둘 이상이면 고르는 메뉴). 다 받으면 조작이 없다: 키 재발급은 연결 정보의 API Key 옆 `API Key 재발급` 하나다(같은 동작을
 * `설정 다시 받기`라는 다른 이름으로 한 번 더 두었었다, DESIGN.md §2.7). 예전 `데이터 추가`는 탭만 옮겨서 한 번 더 눌러야 했다.
 */
function connectionAction(missing: AppTabItem[], onStartSetup: (item: AppTabItem) => void): TargetConnection['action'] {
  if (missing.length === 1) return { label: '데이터 연결', onClick: () => onStartSetup(missing[0]) };
  if (missing.length > 1) return { label: '데이터 연결', menu: missing.map((item) => ({ label: connectAction(SIGNAL_TARGET[item.signal]), onSelect: () => onStartSetup(item) })) };
  return undefined;
}
