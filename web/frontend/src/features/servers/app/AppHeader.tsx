import { Button, ButtonLink, NoValue, OverflowMenu, StatusLight, Truncate, type GlobalTimeRange, type OverflowMenuItem } from '../../../components/common';
import type { ObservedService } from '../../../services/api';
import { formatDateTime } from '../../../utils/incidentFormat';
import { alertRulesPath } from '../../alerts/alertTarget';
import { SIGNAL_TARGET, connectAction } from '../../connections/connectCopy';
import { LogIngestLevels } from '../../logs/components/LogIngestLevels';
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
 * 앱 페이지의 머리말(DESIGN.md §4.7 대상 상세). 상태 줄, 연결 줄(받지 않는 유형을 더하거나 설정을 다시 받는다), 연결 정보,
 * 알림 규칙과 더보기(옮기기, 연결 해제·삭제).
 */
export function AppHeader({ row, app, summary, connection, removalItem, back, range, onRangeChange, refresh, onStartSetup, onStartMove }: {
  row: ServerRow;
  app: ObservedService;
  summary: Pick<ReturnType<typeof appSummary>, 'status' | 'missing'>;
  connection: ReturnType<typeof useDirectServicePanel>['connection'];
  removalItem: OverflowMenuItem;
  back: HeaderProps['back'];
  range: GlobalTimeRange;
  onRangeChange: (range: GlobalTimeRange) => void;
  refresh: HeaderProps['refresh'];
  onStartSetup: (item: AppTabItem) => void;
  onStartMove: () => void;
}) {
  const { status, missing } = summary;
  return (
    <TargetHeader
      title={app.name}
      crumbs={[{ label: row.server.name, to: serverPath(row.server.id) }]}
      back={back}
      status={<>
        <StatusLight tone={status.tone} label={status.label} />
        {status.detail && <span>{status.detail}</span>}
        {!status.stale && app.lastSeenAt && <span className="tabular-nums">마지막 수신 {formatDateTime(app.lastSeenAt)}</span>}
      </>}
      connection={{ kind: 'otel', detail: <>{signalList(app.signals)} 수신</>, action: connectionAction(missing, onStartSetup) }}
      fieldsLabel="연결 정보"
      fields={[
        { label: 'API Key', value: <>
          {/* 키 값은 잘라도 되는 보조 값이다(접두어만 보이는 마스킹 값). 없으면 `-`와 까닭(§2.8). */}
          {connection.apiKeyMasked ? <Truncate text={connection.apiKeyMasked} className="font-mono" /> : <NoValue reason="저장된 키 없음" />}
          <span className="ml-auto"><ViewerLock><Button variant="ghost" onClick={connection.onRotateKey}><KeyRound />API Key 재발급</Button></ViewerLock></span>
        </> },
        { label: '수집 데이터', value: signalList(app.signals) },
        ...(app.signals.includes('logs') ? [{ label: '수집 레벨', value: <LogIngestLevels observedServiceId={app.id} /> }] : []),
      ]}
      actions={<>
        <ButtonLink collapseLabel variant="secondary" to={alertRulesPath({ kind: 'direct', serviceId: app.id })}>
          <Bell />알림 규칙
        </ButtonLink>
        {/* 연결 중지는 상태 줄에 두면 상태 글자처럼 읽혔다. 옮기기와 함께 더보기 메뉴에 두고, 파괴적 항목(연결 해제·삭제)은 끝이다. */}
        <OverflowMenu items={[
          { label: '다른 서버로 옮기기', icon: ArrowRight, onSelect: onStartMove },
          ...(connection.isActive ? [{ label: '연결 중지', icon: Ban, onSelect: connection.onRevoke }] : []),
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
 * (둘 이상이면 고르는 메뉴). 예전 `데이터 추가`는 탭만 옮겨서 한 번 더 눌러야 했다.
 * 다 받으면 조작이 없다: 예전 `설정 다시 받기`는 바로 아래 연결 정보의 `API Key 재발급`과 같은 동작이라 이름만 다른 버튼이 둘이었다.
 */
function connectionAction(missing: AppTabItem[], onStartSetup: (item: AppTabItem) => void): TargetConnection['action'] {
  if (missing.length === 1) return { label: '연결 추가', onClick: () => onStartSetup(missing[0]) };
  if (missing.length > 1) return { label: '연결 추가', menu: missing.map((item) => ({ label: connectAction(SIGNAL_TARGET[item.signal]), onSelect: () => onStartSetup(item) })) };
  return undefined;
}
