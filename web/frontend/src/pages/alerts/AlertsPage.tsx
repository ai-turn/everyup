import { useState, useEffect, useMemo, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useLiveSearchParams } from '../../hooks/useLiveSearchParams';
import { toast } from 'react-hot-toast';
import { getErrorMessage } from '../../utils/errors';
import { api, type NotificationChannel, type AlertRule } from '../../services/api';
import { AlertsDesktopView } from '../../features/alerts/components/AlertsDesktopView';
import { AlertsMobileView } from '../../features/alerts/components/AlertsMobileView';
import { useAutoRefresh } from '../../hooks/useAutoRefresh';
import { useSpinAction } from '../../hooks/useSpinAction';
import { useAlertsData } from '../../features/alerts/useAlertsData';
import type { HistoryRefreshProps } from '../../features/alerts/components/NotificationHistoryTab';
import { useIsAdmin } from '../../contexts/AuthContext';
import { useIsMobile } from '../../hooks/useMediaQuery';
import { ConfirmDialog, RefreshStatus } from '../../components/common';
import { alertTargetInitial, parseAlertTarget } from '../../features/alerts/alertTarget';
import { FormSidePanel } from '../../components/common/FormSidePanel';
import type { ChannelTestOutcome } from '../../features/alerts/components/ChannelHealthMeta';
import { FormActions } from '../../features/alerts/components/FormLayout';
import { AlertRuleForm, type AlertRuleFormInitial } from '../../features/alerts/components/AlertRuleForm';
import { DeleteRuleDialog, type RuleAddRequest } from '../../features/alerts/components/AlertRulesTab';

type TabType = 'channels' | 'rules' | 'history';

/** 규칙과 이력 목록의 조건(useRuleFilters, NotificationHistoryTab). */
const LIST_CONDITIONS = ['q', 'status', 'type', 'severity', 'sort', 'dir', 'channel', 'period', 'page'];

/**
 * 채널 삭제의 결과. 서버는 규칙과 채널의 연결을 함께 지우고(ON DELETE CASCADE), 채널이 하나도 남지 않은 규칙은 켜진 채널 전체로 보낸다
 * (alerter/manager.go). 그래서 이 채널만 쓰던 규칙은 삭제 뒤 모든 채널로 알린다: 확인 창이 그 수를 말한다(alerts#18).
 * 규칙 목록을 못 읽었으면(null) 수 없이 같은 결과만 말한다.
 */
function channelDeleteConsequence(channelId: string | null, rules: AlertRule[] | null): string {
  const irreversible = '되돌릴 수 없습니다.';
  if (!channelId) return irreversible;
  if (!rules) return `이 채널을 사용하는 규칙에서 제외되고, 이 채널만 사용하던 규칙은 켜진 채널 전체로 알림을 보냅니다. ${irreversible}`;
  const linked = rules.filter(rule => rule.channelIds?.includes(channelId));
  if (linked.length === 0) return `이 채널을 선택한 규칙이 없습니다. ${irreversible}`;
  const only = linked.filter(rule => rule.channelIds.length === 1).length;
  const fanOut = only > 0 ? ` 이 채널만 사용하던 규칙 ${only}개는 켜진 채널 전체로 알림을 보냅니다.` : '';
  return `규칙 ${linked.length}개에서 제외됩니다.${fanOut} ${irreversible}`;
}

function parseTabParam(value: string | null): TabType {
  // 메뉴에 들어온 이유(무엇을 감시하고 무엇이 발동했는가)가 첫 화면에 오도록 규칙이 기본이다(A-18).
  return value === 'rules' || value === 'history' || value === 'channels'
    ? value
    : 'rules';
}

export function AlertsPage() {

  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useLiveSearchParams();
  const isMobile = useIsMobile();
  const isAdmin = useIsAdmin();
  const alertTarget = useMemo(() => parseAlertTarget(searchParams), [searchParams]);

  const activeTab = parseTabParam(searchParams.get('tab'));
  const data = useAlertsData();
  const { rules, channels, health, reloadChannels } = data;
  // 모바일은 규칙 표(AlertRulesTab)를 쓰지 않으므로 생성 폼 패널을 여기서 띄운다.
  const [mobileRuleFormOpen, setMobileRuleFormOpen] = useState(false);
  const [mobileRuleSubmitting, setMobileRuleSubmitting] = useState(false);
  const [togglingIds, setTogglingIds] = useState<Set<string>>(new Set());
  const [testingIds, setTestingIds] = useState<Set<string>>(new Set());
  const [testResults, setTestResults] = useState<Record<string, ChannelTestOutcome>>({});
  const [ruleAddRequest, setRuleAddRequest] = useState<RuleAddRequest | null>(null);
  const [mobileRuleInitial, setMobileRuleInitial] = useState<AlertRuleFormInitial | undefined>(undefined);
  // 모바일 규칙 카드의 수정·삭제(A-06). 수정은 목록 행에 없는 channelIds까지 받으려고 규칙을 다시 읽는다.
  const [mobileEditRule, setMobileEditRule] = useState<AlertRule | null>(null);
  const [pendingDeleteRuleId, setPendingDeleteRuleId] = useState<string | null>(null);
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  // --- 갱신 ---
  // 보고 있는 탭의 자료만 다시 받는다. 이력은 조건이 이력 탭에 있어 신호만 보낸다.
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [historyToken, setHistoryToken] = useState(0);
  const [historyState, setHistoryState] = useState<Parameters<HistoryRefreshProps['onRefreshState']>[0]>({ updatedAt: null, failed: false });
  const reloadTab = (tab: TabType) => {
    if (tab === 'channels') reloadChannels();
    else if (tab === 'history') setHistoryToken((token) => token + 1);
    else {
      void rules.reload();
      // 규칙의 채널 칸이 비어 있는 까닭이면 함께 다시 받는다.
      if (channels.error) reloadChannels();
    }
  };
  const refresh = () => reloadTab(activeTab);
  useAutoRefresh(refresh, 30_000, autoRefresh);
  const { spinning, trigger: handleRefresh } = useSpinAction(refresh);
  // 다른 탭을 보는 동안에는 갱신하지 않았으므로 탭을 열면 바로 한 번 다시 받는다. 이력 탭은 열릴 때 스스로 불러온다.
  const shownTab = useRef(activeTab);
  useEffect(() => {
    if (shownTab.current === activeTab) return;
    shownTab.current = activeTab;
    if (activeTab !== 'history') reloadTab(activeTab);
  });
  const older = (a: Date | null, b: Date | null) => a && b ? (a < b ? a : b) : null;
  const refreshState = activeTab === 'rules' ? { updatedAt: rules.updatedAt, failed: rules.error !== null }
    : activeTab === 'channels' ? { updatedAt: older(channels.updatedAt, health.updatedAt), failed: (channels.error ?? health.error) !== null }
    : historyState;
  const refreshStatus = (refreshState.updatedAt || refreshState.failed) && (
    <RefreshStatus {...refreshState} onRefresh={handleRefresh} refreshing={spinning} autoRefresh={autoRefresh} onAutoRefreshChange={setAutoRefresh} />
  );

  // `new=metric&metricName=…`(메트릭 단독 보기의 `알림 추가`)는 미리 채운 규칙 폼을 연다.
  // 연 뒤에는 URL에서 지워 새로고침해도 다시 열리지 않게 한다. 대상(target…)은 목록 필터로 남긴다.
  useEffect(() => {
    if (searchParams.get('new') !== 'metric') return;
    // 읽기 전용 계정은 폼을 열지 않고 규칙 목록만 본다.
    if (isAdmin) {
      const initial: AlertRuleFormInitial = { ruleCategory: 'metric', metricName: searchParams.get('metricName') ?? '' };
      if (isMobile) { setMobileRuleInitial({ ...alertTargetInitial(alertTarget), ...initial }); setMobileRuleFormOpen(true); }
      else setRuleAddRequest({ initial });
    }
    setSearchParams((next) => {
      next.delete('new');
      next.delete('metricName');
      next.set('tab', 'rules');
      return next;
    }, { replace: true });
  }, [searchParams, setSearchParams, isMobile, isAdmin, alertTarget]);

  const clearTarget = () => setSearchParams((next) => {
    for (const key of ['target', 'serviceId', 'agentId', 'serviceKey', 'resourceId']) next.delete(key);
    return next;
  });

  // 탭마다 조건이 다르고 이름(status, type, q)이 겹친다. 떠나는 탭의 조건은 간직했다가 그 탭을 다시 열 때 돌려준다.
  const tabConditions = useRef<Partial<Record<TabType, [string, string][]>>>({});
  const handleSetActiveTab = (tab: TabType) => setSearchParams((next) => {
    const from = parseTabParam(next.get('tab'));
    if (from !== tab) {
      tabConditions.current[from] = [...next].filter(([key]) => LIST_CONDITIONS.includes(key));
      LIST_CONDITIONS.forEach((key) => next.delete(key));
      tabConditions.current[tab]?.forEach(([key, value]) => next.set(key, value));
    }
    next.set('tab', tab);
    return next;
  });

  // --- Handlers ---
  const handleToggleChannel = async (id: string) => {
    setTogglingIds(prev => new Set(prev).add(id));
    try {
      const { isEnabled } = await api.toggleNotificationChannel(id);
      channels.change(rows => rows.map(channel => channel.id === id ? { ...channel, isEnabled } : channel));
      toast.success(`${channels.data?.find(channel => channel.id === id)?.name ?? ''} 채널을 ${isEnabled ? '켰습니다' : '껐습니다'}`.trim());
    } catch (error) {
      toast.error(getErrorMessage(error));
    } finally {
      setTogglingIds(prev => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    }
  };

  const handleDeleteChannel = (id: string) => {
    setPendingDeleteId(id);
  };

  const confirmDeleteChannel = async () => {
    if (!pendingDeleteId) return;
    setIsDeleting(true);
    try {
      await api.deleteNotificationChannel(pendingDeleteId);
      toast.success('채널을 삭제했습니다');
      setPendingDeleteId(null);
      reloadChannels();
    } catch (error) {
      toast.error(getErrorMessage(error));
    } finally {
      setIsDeleting(false);
    }
  };

  const pendingDeleteChannel = pendingDeleteId
    ? channels.data?.find(c => c.id === pendingDeleteId) ?? null
    : null;

  const handleTestChannel = async (id: string) => {
    setTestingIds(prev => new Set(prev).add(id));
    try {
      await api.testNotificationChannel(id);
      setTestResults(prev => ({ ...prev, [id]: { ok: true, at: new Date().toISOString() } }));
      toast.success('테스트 알림을 보냈습니다');
    } catch (error) {
      const message = getErrorMessage(error);
      setTestResults(prev => ({ ...prev, [id]: { ok: false, at: new Date().toISOString(), message } }));
      toast.error(message);
    } finally {
      setTestingIds(prev => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    }
  };

  const handleToggleRule = async ({ id, name }: AlertRule) => {
    setTogglingIds(prev => new Set(prev).add(id));
    try {
      const { isEnabled } = await api.toggleAlertRule(id);
      rules.change(rows => rows.map(rule => rule.id === id ? { ...rule, isEnabled } : rule));
      toast.success(`${name} 규칙을 ${isEnabled ? '켰습니다' : '껐습니다'}`);
    } catch (error) {
      toast.error(getErrorMessage(error));
    } finally {
      setTogglingIds(prev => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    }
  };

  const handleAddChannel = () => {
    navigate('/alerts/channels/new');
  };

  const handleEditChannel = (channel: NotificationChannel) => {
    navigate(`/alerts/channels/${channel.id}/edit`);
  };

  const handleAddRule = () => {
    setRuleAddRequest({});
  };

  const openMobileRuleEdit = async (rule: AlertRule) => {
    try {
      setMobileEditRule(await api.getAlertRuleById(rule.id));
      setMobileRuleFormOpen(true);
    } catch (error) {
      toast.error(getErrorMessage(error));
    }
  };

  const closeMobileRuleForm = () => {
    setMobileRuleFormOpen(false);
    setMobileEditRule(null);
  };

  const confirmDeleteRule = async () => {
    if (!pendingDeleteRuleId) return;
    setIsDeleting(true);
    try {
      await api.deleteAlertRule(pendingDeleteRuleId);
      toast.success('규칙을 삭제했습니다');
      setPendingDeleteRuleId(null);
      void rules.reload();
    } catch (error) {
      toast.error(getErrorMessage(error));
    } finally {
      setIsDeleting(false);
    }
  };
  // --- Render ---
  const history = { refreshToken: historyToken, onRefreshState: setHistoryState };
  const deleteDialog = (
    <ConfirmDialog
      isOpen={pendingDeleteChannel !== null}
      onClose={() => setPendingDeleteId(null)}
      onConfirm={confirmDeleteChannel}
      title={`${pendingDeleteChannel?.name ?? ''} 채널을 삭제할까요?`}
      message={channelDeleteConsequence(pendingDeleteId, rules.data ?? null)}
      confirmLabel="채널 삭제"
      variant="danger"
      isProcessing={isDeleting}
    />
  );

  if (isMobile) {
    return (
      <>
        <AlertsMobileView
          data={data}
          alertTarget={alertTarget}
          activeTab={activeTab}
          setActiveTab={handleSetActiveTab}
          refresh={refreshStatus}
          history={history}
          onAddChannel={handleAddChannel}
          onAddRule={() => { setMobileEditRule(null); setMobileRuleInitial(alertTargetInitial(alertTarget)); setMobileRuleFormOpen(true); }}
          onEditRule={(rule) => void openMobileRuleEdit(rule)}
          onDeleteRule={setPendingDeleteRuleId}
          onClearTarget={clearTarget}
          onEditChannel={handleEditChannel}
          onDeleteChannel={handleDeleteChannel}
          onToggleChannel={handleToggleChannel}
          onTestChannel={handleTestChannel}
          onToggleRule={handleToggleRule}
          togglingIds={togglingIds}
          testingIds={testingIds}
          testResults={testResults}
        />
        <FormSidePanel
          open={mobileRuleFormOpen}
          title={mobileEditRule ? '알림 규칙 수정' : '알림 규칙 추가'}
          onClose={closeMobileRuleForm}
          footer={<FormActions noun="규칙" formId="alert-rule-form" isEdit={!!mobileEditRule} isSubmitting={mobileRuleSubmitting} onCancel={closeMobileRuleForm} />}
        >
          <AlertRuleForm
            rule={mobileEditRule ?? undefined}
            channels={channels.data ?? []}
            initial={mobileRuleInitial}
            onSuccess={() => { closeMobileRuleForm(); void rules.reload(); }}
            onCancel={closeMobileRuleForm}
            onSubmittingChange={setMobileRuleSubmitting}
          />
        </FormSidePanel>
        <DeleteRuleDialog
          rule={pendingDeleteRuleId === null ? null : rules.data?.find(rule => rule.id === pendingDeleteRuleId) ?? { name: pendingDeleteRuleId }}
          onClose={() => setPendingDeleteRuleId(null)}
          onConfirm={confirmDeleteRule}
          isProcessing={isDeleting}
        />
        {deleteDialog}
      </>
    );
  }

  return (
    <>
      <AlertsDesktopView
        data={data}
        onToggleRule={handleToggleRule}
        activeTab={activeTab}
        setActiveTab={handleSetActiveTab}
        refresh={refreshStatus}
        history={history}
        togglingIds={togglingIds}
        testingIds={testingIds}
        testResults={testResults}
        ruleAddRequest={ruleAddRequest}
        onRuleAddRequestHandled={() => setRuleAddRequest(null)}
        alertTarget={alertTarget}
        onClearTarget={clearTarget}
        onDeleteChannel={handleDeleteChannel}
        onToggleChannel={handleToggleChannel}
        onTestChannel={handleTestChannel}
        onAddRule={handleAddRule}
      />
      {deleteDialog}
    </>
  );
}
