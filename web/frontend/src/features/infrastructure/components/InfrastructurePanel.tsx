import { useEffect, useRef, useState } from 'react';
import { toast } from 'react-hot-toast';
import { useSearchParams } from 'react-router-dom';
import { ButtonLink, ConfirmDialog, EmptyState, OverflowMenu, TimeRangePicker, parseTimeRange, type GlobalTimeRange, type OverflowMenuItem } from '../../../components/common';
import { useHeldToken } from '../../../hooks/useHeldToken';
import { useInfraMetrics } from '../../../hooks/useInfra';
import { api, type InfrastructureResource, type InfrastructureResourceSetup } from '../../../services/api';
import { getErrorMessage } from '../../../utils/errors';
import { useIsAdmin } from '../../../contexts/AuthContext';
import { alertRulesPath, matchesAlertTarget, type AlertTarget } from '../../alerts/alertTarget';
import { InfrastructureCollectorKeyDialog } from './InfrastructureCollectorKeyDialog';
import { infrastructureState, type PanelStatus } from '../../servers/serverStatus';
import { DirectConnectionMeta } from '../../telemetry/components/DirectConnectionMeta';
import { InfraTrends } from './InfraTrends';
import { infraTrendId, peakSeries } from '../usage';
import { Ban, Bell, Clock, Trash2 } from 'lucide-react';

type ConfirmAction = 'rotate' | 'revoke' | 'delete' | null;

// 확인 창은 무엇이 바로 멈추고, 무엇이 남고, 어떻게 되돌리는지를 말한다. 같은 재발급을 한 이름(`API Key 재발급`)으로 부른다(DESIGN.md §2.7).
const CONFIRM_COPY = {
  rotate: { title: 'API Key를 재발급할까요?', message: '지금 키는 바로 폐기됩니다. OpenTelemetry Collector 설정에 새 키를 넣기 전까지 메트릭이 들어오지 않습니다.', label: 'API Key 재발급', variant: 'primary' as const },
  revoke: { title: 'OpenTelemetry Collector 연결을 중지할까요?', message: '지금부터 메트릭을 받지 않습니다. 저장된 이력은 남습니다. 다시 받으려면 API Key를 재발급해 Collector 설정에 넣으세요.', label: '연결 중지', variant: 'danger' as const },
};
// 실패 토스트는 무엇을 하지 못했는지 먼저 말하고 원인을 붙인다.
const FAILED: Record<NonNullable<ConfirmAction>, string> = {
  rotate: 'API Key를 재발급하지 못했습니다.', revoke: '연결을 중지하지 못했습니다.', delete: '인프라를 삭제하지 못했습니다.',
};

/** 서버 인프라 탭의 리소스 상세 본문. 리소스는 서버마다 하나라 제목은 스크린리더에만 두고, 조작은 상태 줄 오른쪽에 둔다. */
export function InfrastructurePanel({ resource, status, serverName, onDeleted, menuItems = [], onChanged, refreshToken = 0 }: {
  /** 서버 상세가 불러온 리소스. 패널은 따로 불러오지 않는다(갱신의 주체는 서버 상세 하나다). */
  resource: InfrastructureResource;
  /** 상태 줄. 탭이 탭의 점과 같은 판정으로 정한다. */
  status: PanelStatus;
  /** 리소스 이름이 이와 같으면 다시 적지 않는다(서버 이름이 이미 h1이다). */
  serverName?: string;
  /** 삭제가 끝난 뒤 */
  onDeleted: () => void;
  /** 알림 규칙과 삭제 사이에 놓을 추가 조작(예: 다른 서버로 옮기기) */
  menuItems?: OverflowMenuItem[];
  /** 연결 중지나 키 재발급으로 리소스가 바뀐 뒤. 서버 상세가 서버 데이터를 다시 불러온다. */
  onChanged?: () => void | Promise<void>;
  /** 화면의 새로고침을 누를 때마다 바뀐다. 바뀌면 사용률 추이를 다시 불러온다. */
  refreshToken?: number;
}) {
  // 기간은 주소(range)에 둔다(설계 6.7).
  const [searchParams, setSearchParams] = useSearchParams();
  const range = parseTimeRange(searchParams.get('range')) ?? '6h';
  const setRange = (value: GlobalTimeRange) => setSearchParams((current) => { const next = new URLSearchParams(current); next.set('range', value); return next; });
  const [confirmAction, setConfirmAction] = useState<ConfirmAction>(null);
  const [processing, setProcessing] = useState(false);
  const [rotatedSetup, setRotatedSetup] = useState<InfrastructureResourceSetup | null>(null);
  // 마운트 때의 refreshToken은 첫 조회와 같으므로 합쳐도 처음에 한 번만 불러온다.
  // 변경 요청이 진행 중일 때의 새로고침 신호는 버린다(변경 전의 응답이 변경 뒤의 화면을 덮지 않게).
  const { data: metrics, loading: metricsLoading, error: metricsError, retry } = useInfraMetrics(resource.id, range, useHeldToken(refreshToken, processing));
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  // 삭제 확인 창은 함께 지워지는 알림 규칙 수를 말한다. 창을 열 때만 센다(못 세면 수 없이 말한다).
  const target: AlertTarget = { kind: 'infrastructure', resourceId: resource.id };
  const [ruleCount, setRuleCount] = useState<number | null>(null);
  useEffect(() => {
    if (confirmAction !== 'delete') return;
    let active = true;
    api.getAlertRules()
      .then((rules) => { if (active) setRuleCount((rules ?? []).filter((rule) => matchesAlertTarget(rule, { kind: 'infrastructure', resourceId: resource.id })).length); })
      .catch(() => { if (active) setRuleCount(null); });
    return () => { active = false; };
  }, [confirmAction, resource.id]);

  const runConfirmedAction = async () => {
    if (!confirmAction) return;
    setProcessing(true);
    try {
      if (confirmAction === 'delete') {
        await api.deleteInfrastructureResource(resource.id);
        toast.success('인프라 리소스를 삭제했습니다');
        // 화면이 바뀔 때까지 조작을 막아 둔다(processing을 풀지 않는다).
        onDeleted();
        return;
      }
      if (confirmAction === 'rotate') {
        const setup = await api.rotateInfrastructureResourceKey(resource.id);
        if (!alive.current) return;
        setRotatedSetup(setup);
      } else {
        await api.revokeInfrastructureResourceKey(resource.id);
        if (!alive.current) return;
        toast.success('OpenTelemetry Collector 연결을 중지했습니다');
      }
      // 다시 불러온 결과가 반영된 뒤에 닫는다. 먼저 닫으면 그동안 옛 상태와 누를 수 있는 버튼이 보였다.
      await onChanged?.();
      if (!alive.current) return;
      setConfirmAction(null);
      setProcessing(false);
    } catch (requestError) {
      toast.error(`${FAILED[confirmAction]} ${getErrorMessage(requestError)}`);
      // 삭제에 성공하면 화면이 바뀔 때까지 풀지 않으므로 finally가 아니라 실패에서만 푼다.
      // react-doctor-disable-next-line no-loading-flag-reset-outside-finally
      if (alive.current) setProcessing(false);
    }
  };

  const name = serverName ?? resource.name;
  const selectedConfirm = confirmAction === 'delete'
    ? {
      title: `${name} 인프라를 삭제할까요?`,
      message: `저장된 호스트 메트릭 이력과 ${ruleCount === null ? '이 인프라만 대상으로 하는 알림 규칙' : `이 인프라만 대상으로 하는 알림 규칙 ${ruleCount}개`}를 함께 삭제합니다. 되돌릴 수 없습니다.`,
      label: '인프라 삭제', variant: 'danger' as const,
    }
    : confirmAction ? CONFIRM_COPY[confirmAction] : null;
  // 이동, 편집, 파괴 순서(DESIGN.md §4.1)
  const actions = <>
    <ButtonLink collapseLabel variant="secondary" to={alertRulesPath(target)}><Bell />알림 규칙</ButtonLink>
    <OverflowMenu items={[
      ...menuItems,
      ...(resource.isActive ? [{ label: '연결 중지', icon: Ban, danger: true, disabled: processing, onSelect: () => setConfirmAction('revoke') }] : []),
      { label: '삭제', icon: Trash2, danger: true, disabled: processing, onSelect: () => setConfirmAction('delete') }]} />
  </>;
  // 휴대폰에서는 기간이 줄 왼쪽, 알림 규칙과 더보기가 오른쪽이다(다른 상세의 기간 줄과 같다).
  const rangePicker = <div className="max-sm:mr-auto"><TimeRangePicker value={range} onChange={setRange} /></div>;
  // 수집 지연·연결 중지가 원인이면 옮겨 갈 차트가 없다. 사용률이 기준을 넘은 때만이다(상태 줄과 같은 판정).
  const causeChart = !status.stale && status.detail && infrastructureState(resource).threshold !== undefined ? peakSeries(resource) : undefined;
  const goToChart = (series: string) => {
    const card = document.getElementById(infraTrendId(series));
    card?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
    card?.focus({ preventScroll: true });
  };
  const isAdmin = useIsAdmin();
  return (
    <div className="page-stack">
      {/* 리소스는 서버마다 하나이고 이름이 서버 이름과 같은 경우가 많다. 제목은 스크린리더에만 두고 조작은 상태 줄 오른쪽이다. */}
      <h2 className="sr-only">인프라</h2>
      {/* 연결 중지는 더보기에 있다. */}
      <DirectConnectionMeta
        // 사용률이 원인이면 원인 글자가 그 차트로 옮겨 가는 링크다. 휴대폰에서 메모리 차트는 CPU 차트 아래(y≈990)라 원인과 차트를 잇기 어려웠다.
        status={causeChart ? { ...status, detail: undefined } : status}
        statusDetail={<>
          {causeChart && <button type="button" onClick={() => goToChart(causeChart)}
            className="relative cursor-pointer text-text link-underline before:absolute before:inset-x-0 before:-inset-y-3.5 before:content-[''] sm:before:-inset-y-1">{status.detail}</button>}
          {resource.name !== serverName && <span className="text-text-faint">{resource.name}</span>}
        </>}
        statusAside={<>{rangePicker}{actions}</>}
        collapsed
        collapseOnMobile
        // 서버 화면 안에서 "서버 정보"는 서버 자체의 정보로 읽힌다.
        collapseLabel="연결 정보"
        apiKeyMasked={resource.apiKeyMasked}
        lastSeenAt={resource.lastSeenAt}
        detail={{ label: '연결 방식', value: 'OpenTelemetry Collector' }}
        onRotateKey={() => setConfirmAction('rotate')}
      />

      {/* 현재 값·위험 표시는 차트 머리에 있다. 같은 지표를 게이지 줄로 한 번 더 그리지 않는다. */}
      <InfraTrends
        hostId={resource.id}
        charts={metrics?.charts}
        loading={metricsLoading}
        range={range}
        error={metricsError}
        onRetry={retry}
        showHeading={false}
        empty={resource.lastSeenAt ? undefined : (
          // 바로 위 상태 줄이 이미 `수신 대기`라고 말한다. 제목은 무엇을 기다리는지 말한다.
          <EmptyState
            icon={Clock}
            title="첫 메트릭을 기다리는 중입니다"
            description="OpenTelemetry Collector를 실행하면 30초 안에 첫 메트릭이 들어옵니다. 설정 파일이 없다면 API Key를 재발급해 새 설정을 받으세요."
            action={isAdmin ? { label: 'API Key 재발급', onClick: () => setConfirmAction('rotate') } : undefined}
          />
        )}
      />

      <ConfirmDialog
        isOpen={Boolean(selectedConfirm)}
        onClose={() => setConfirmAction(null)}
        onConfirm={() => void runConfirmedAction()}
        title={selectedConfirm?.title ?? ''}
        message={selectedConfirm?.message ?? ''}
        confirmLabel={selectedConfirm?.label}
        variant={selectedConfirm?.variant}
        isProcessing={processing}
      />
      {rotatedSetup && <InfrastructureCollectorKeyDialog setup={rotatedSetup} onClose={() => setRotatedSetup(null)} />}
    </div>
  );
}
