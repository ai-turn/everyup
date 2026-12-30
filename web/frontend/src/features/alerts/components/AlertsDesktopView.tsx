import { Link } from 'react-router-dom';
import { useLiveSearchParams } from '../../../hooks/useLiveSearchParams';
import { channelTabIssue, ruleTabIssue } from '../alertTabIssues';
import { useEffect, useState, type ReactNode } from 'react';
import { toast } from 'react-hot-toast';
import { formatAgo } from '../../../utils/incidentFormat';
import { Button, IconButton, ListSkeleton, ListViewToggle, PageHeader, EmptyState, Tabs, Toggle, FOLD_ABOVE, HIDE_BELOW } from '../../../components/common';
import { tabId, tabPanelId } from '../../../components/common/tabIds';
import { CELL_SECONDARY } from '../../../components/common/tableColumns';
import { useListView } from '../../../hooks/useListView';
import { channelAlertsPath } from '../alertPaths';
import { ChannelHealthMeta, ChannelsLoadError, ChannelTestResult, type ChannelTestOutcome } from './ChannelHealthMeta';
import { ChannelIcon } from '../../../components/icons/ChannelIcons';
import { AlertRulesTab, type RuleAddRequest } from './AlertRulesTab';
import { ChannelForm } from './ChannelForm';
import { FormSidePanel } from '../../../components/common/FormSidePanel';
import { FormActions } from './FormLayout';
import { NotificationHistoryTab, type HistoryRefreshProps } from './NotificationHistoryTab';
import { HEAD_CELL, HEAD_CELL_END } from '../../../components/common/tableColumns';
import type { AlertRule, NotificationChannel } from '../../../services/api';
import { firstLoading, type AlertsData, type ChannelHealth } from '../useAlertsData';
import { getChannelStyle, getChannelSubtitle } from '../utils/channelMeta';
import type { AlertTarget } from '../alertTarget';
import { tabCountDetail } from '../ruleDisplay';
import { BellOff, Pencil, Plus, Send, Trash2 } from 'lucide-react';
import { AdminOnly, useIsAdmin } from '../../../contexts/AuthContext';
import { ViewerLock } from '../../../components/common/ViewerLock';

type TabType = 'channels' | 'rules' | 'history';

interface AlertsDesktopViewProps {
  data: AlertsData;
  onToggleRule: (rule: AlertRule) => void;
  activeTab: TabType;
  setActiveTab: (tab: TabType) => void;
  /** 머리말의 갱신 상태. */
  refresh: ReactNode;
  history: HistoryRefreshProps;
  togglingIds: Set<string>;
  testingIds: Set<string>;
  testResults: Record<string, ChannelTestOutcome>;
  ruleAddRequest: RuleAddRequest | null;
  onRuleAddRequestHandled: () => void;
  alertTarget: AlertTarget | null;
  onClearTarget: () => void;
  onDeleteChannel: (id: string) => void;
  onToggleChannel: (id: string) => void;
  onTestChannel: (id: string) => void;
  onAddRule: () => void;
}

export function AlertsDesktopView({
  data,
  onToggleRule,
  activeTab,
  setActiveTab,
  refresh,
  history,
  togglingIds,
  testingIds,
  testResults,
  ruleAddRequest,
  onRuleAddRequestHandled,
  alertTarget,
  onClearTarget,
  onDeleteChannel,
  onToggleChannel,
  onTestChannel,
  onAddRule,
}: AlertsDesktopViewProps) {
  const { view, setView } = useListView();
  const [nothingSent, setNothingSent] = useState(false);
  const { rules, channels, health, reloadChannels } = data;
  const channelForm = useChannelFormPanel(reloadChannels, firstLoading(channels) ? null : channels.data ?? [], channels.error !== null);

  // 공용 Tabs(DESIGN.md §4.6): ←/→·Home·End, 선택된 탭 하나만 Tab 순서에 있다. 예전에는 role=tab만 있고 키보드 모델이 없었다(alerts#24).
  const tabs = [
    { key: 'rules' as const, label: '알림 규칙', ...ruleTabIssue(rules.data ?? []), srDetail: tabCountDetail(rules.data?.length, !rules.data && !!rules.error) },
    { key: 'history' as const, label: '발송 이력' },
    { key: 'channels' as const, label: '알림 채널', ...channelTabIssue(channels.data ?? [], health.data, !!health.error), srDetail: tabCountDetail(channels.data?.length, !channels.data && !!channels.error) },
  ];

  return (
    <>
      <PageHeader menu
        title="알림"
        meta={refresh}
      >
        {activeTab !== 'history' && (
          <AdminOnly><Button onClick={activeTab === 'rules' ? onAddRule : () => channelForm.open()}>
            <Plus />
            {activeTab === 'rules' ? '규칙 추가' : '채널 추가'}
          </Button></AdminOnly>
        )}
      </PageHeader>

      {/* 보기 전환은 바꾸는 대상(탭 내용) 바로 위, 탭 줄의 오른쪽 끝이다. 탭 줄 가운데에 세로로 맞춘다(alerts#72). */}
      <div className="flex items-center gap-4">
        <div className="min-w-0 flex-1">
          <Tabs items={tabs} active={activeTab} onChange={setActiveTab} ariaLabel="알림" idPrefix="alerts" />
        </div>
        {/* 바꿀 목록이 없으면(규칙·채널 0개, 7일 발송 0건) 보기 전환을 두지 않는다. 이력은 이력 탭이 검색 줄을 숨길 때 알려 준다. */}
        {!(activeTab === 'channels' && !channels.data?.length && !firstLoading(channels)) && !(activeTab === 'rules' && !rules.data?.length && !firstLoading(rules))
          && !(activeTab === 'history' && nothingSent) && <ListViewToggle view={view} onChange={setView} />}
      </div>

      {/* Tab Content. 채널 폼은 규칙·이력 탭의 `채널 추가`도 연다. */}
      {channelForm.panel}
      <div role="tabpanel" id={tabPanelId('alerts', activeTab)} aria-labelledby={tabId('alerts', activeTab)} className="page-stack">
        {activeTab === 'history' ? (
          <NotificationHistoryTab {...history} channels={channels.data ?? []} rules={rules.data ?? []} onNothingSentChange={setNothingSent}
            noChannels={channels.data?.length === 0} onAddChannel={() => channelForm.open()} />
        ) : activeTab === 'channels' ? (
          <>
            <ChannelsLoadError data={data} />
            <ChannelsTable
              channels={channels.data}
              channelHealth={health.data}
              // 발송 현황까지 온 뒤에 그린다. 먼저 그리면 모든 채널이 `발송 없음`이었다가 바뀐다.
              isLoading={firstLoading(channels) || firstLoading(health)}
              togglingIds={togglingIds}
              testingIds={testingIds}
              testResults={testResults}
              onEdit={channelForm.open}
              onDelete={onDeleteChannel}
              onToggle={onToggleChannel}
              onTest={onTestChannel}
            />
          </>
        ) : (
          <AlertRulesTab data={data} onAddChannel={() => channelForm.open()} onToggleRule={onToggleRule} togglingIds={togglingIds}
            addRequest={ruleAddRequest} onAddRequestHandled={onRuleAddRequestHandled} target={alertTarget} onClearTarget={onClearTarget} />
        )}
      </div>
    </>
  );
}

// 채널 추가·수정 슬라이드 패널(규칙 탭과 같은 틀). 여는 함수와 패널 요소를 함께 돌려준다.
// 발송 이력의 `채널 수정`은 `?edit=<채널 id>`로 이 패널을 연다(channels는 불러오는 동안 null). 연 뒤에는 주소에서 지워
// 새로고침해도 다시 열리지 않게 한다.
function useChannelFormPanel(onSaved: () => void, channels: NotificationChannel[] | null, channelsFailed: boolean) {
  const [isOpen, setIsOpen] = useState(false);
  const [target, setTarget] = useState<NotificationChannel | undefined>(undefined);
  const [submitting, setSubmitting] = useState(false);

  // 주소의 채널은 처음 찾은 값을 닫을 때까지 쓴다: 자동 갱신으로 목록이 바뀌면 폼이 입력하던 값을 지웠다.
  const [params, setParams] = useLiveSearchParams();
  const editId = params.get('edit');
  // 읽기 전용 계정은 폼을 열지 않고 채널 목록만 본다.
  const isAdmin = useIsAdmin();
  const [pinned, setPinned] = useState<NotificationChannel | undefined>(undefined);
  const found = isAdmin && editId ? channels?.find(channel => channel.id === editId) : undefined;
  const urlChannel = pinned && pinned.id === editId ? pinned : found;
  if (urlChannel !== pinned) setPinned(urlChannel);
  const clearEdit = () => setParams(prev => { const next = new URLSearchParams(prev); next.delete('edit'); return next; }, { replace: true });
  useEffect(() => {
    if (!editId || !channels || urlChannel) return;
    if (isAdmin && !channelsFailed) toast.error('채널을 찾을 수 없습니다. 이미 삭제되었을 수 있습니다.');
    setParams(prev => { const next = new URLSearchParams(prev); next.delete('edit'); return next; }, { replace: true });
  }, [editId, channels, urlChannel, channelsFailed, isAdmin, setParams]);

  const open = (channel?: NotificationChannel) => {
    setTarget(channel);
    setIsOpen(true);
  };
  const close = () => {
    setIsOpen(false);
    setTarget(undefined);
    if (editId) clearEdit();
  };
  const shown = isOpen ? target : urlChannel;

  const panel = (
    <FormSidePanel
      open={isOpen || Boolean(urlChannel)}
      title={shown ? '채널 수정' : '채널 추가'}
      onClose={close}
      footer={
        <FormActions formId="channel-form" noun="채널" isEdit={!!shown} isSubmitting={submitting} onCancel={close} />
      }
    >
      <ChannelForm
        key={shown?.id ?? 'new'}
        channel={shown}
        onSuccess={onSaved}
        onCancel={close}
        onSubmittingChange={setSubmitting}
      />
    </FormSidePanel>
  );

  return { open, panel };
}

// ─── Channels grid ─────────────────────────────────────────────────

interface ChannelsGridProps {
  /** 조회에 실패해 없으면 빈 상태도 보이지 않는다 — 위의 배너가 말한다. */
  channels: NotificationChannel[] | undefined;
  channelHealth: ChannelHealth | undefined;
  isLoading: boolean;
  togglingIds: Set<string>;
  testingIds: Set<string>;
  testResults: Record<string, ChannelTestOutcome>;
  onEdit: (channel: NotificationChannel) => void;
  onDelete: (id: string) => void;
  onToggle: (id: string) => void;
  onTest: (id: string) => void;
}

/** 채널 이름 요소의 id. 이름이 같은 `테스트` 버튼이 어느 채널의 것인지 aria-describedby로 잇는다(alerts#49). */
const channelNameId = (id: string) => `alert-channel-name-${id}`;

/** 저장된 채널의 테스트·수정·삭제. 표와 카드가 같은 크기(sm)·같은 이름을 쓴다. */
function ChannelActions({ channel, testing, onTest, onEdit, onDelete }: { channel: NotificationChannel; testing: boolean; onTest: () => void; onEdit: () => void; onDelete: () => void }) {
  return (
    <>
      <Button variant="secondary" size="sm" onClick={onTest} aria-describedby={channelNameId(channel.id)} aria-disabled={!channel.isEnabled || undefined} title={channel.isEnabled ? undefined : '채널을 켜야 테스트할 수 있습니다'} loading={testing} className="whitespace-nowrap">
        <Send />
        테스트
      </Button>
      <IconButton icon={Pencil} label={`${channel.name} 수정`} tone="quiet" size="sm" onClick={onEdit} />
      <IconButton icon={Trash2} label={`${channel.name} 삭제`} size="sm" tone="danger" onClick={onDelete} />
    </>
  );
}

function ChannelsTable({ channels, channelHealth, isLoading, togglingIds, testingIds, testResults, onEdit, onDelete, onToggle, onTest }: ChannelsGridProps) {
  const { view } = useListView();
  // 읽기 전용 계정에게는 추가·테스트·수정·삭제가 없다(서버가 거절한다). 스위치는 꺼진 채 켜짐·꺼짐을 보인다(DESIGN §4.11).
  const isAdmin = useIsAdmin();

  if (isLoading) return <ListSkeleton label="알림 채널" view={view} />;

  if (!channels) return null;
  if (channels.length === 0) {
    return (
      <EmptyState
        icon={BellOff}
        title="알림 채널이 없습니다"
        // 추가 버튼은 머리말의 `채널 추가` 하나다. 빈 상태에도 두면 같은 버튼이 두 번 보였다(2026-12-18 데스크톱 점검).
        description="Slack, 이메일, Webhook 등으로 알림을 받을 채널을 추가하세요."
        headingLevel="h2"
      />
    );
  }

  const actions = (channel: NotificationChannel) => (
    <ChannelActions channel={channel} testing={testingIds.has(channel.id)} onTest={() => onTest(channel.id)} onEdit={() => onEdit(channel)} onDelete={() => onDelete(channel.id)} />
  );
  // 꺼진 채널은 흐린 이름과 토글이 말한다. 행·카드 내용에 opacity를 걸지 않는다(alerts#8, DESIGN §4.1 비활성).
  const nameTone = (channel: NotificationChannel) => channel.isEnabled ? 'text-text' : 'text-text-muted';

  if (view === 'card') return <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{channels.map(channel => <article key={channel.id} data-layout-card aria-label={channel.name} className="min-w-0 surface-card p-5">
    <div className="flex items-start justify-between gap-3"><div className="min-w-0"><h2 id={channelNameId(channel.id)} className={`wrap-anywhere type-card-title ${nameTone(channel)}`}>{channel.name}</h2><p className={`${CELL_SECONDARY} text-text-muted`}>{getChannelSubtitle(channel.type)}</p></div><ViewerLock><Toggle checked={channel.isEnabled} onChange={() => onToggle(channel.id)} busy={togglingIds.has(channel.id)} title={channel.isEnabled ? '끄기' : '켜기'} ariaLabel={channel.name} /></ViewerLock></div>
    <div className="mt-4 space-y-label"><ChannelHealthMeta channelId={channel.id} health={channelHealth} compact />
    {testResults[channel.id] && <ChannelTestResult result={testResults[channel.id]} />}</div>
    <AdminOnly><div className="mt-4 flex items-center justify-end gap-2">{actions(channel)}</div></AdminOnly>
  </article>)}</div>;

  return (
    // 열 역할(DESIGN.md §4.5): 채널은 글자 열, 나머지는 고정 열. 좁아지면 7일 발송·규칙(@3xl)이 숨고 채널 아래 줄로 접힌다.
    // 넓으면 채널을 288px로 묶고 남는 폭은 최근 발송이 받는다: 채널 이름이 짧은데 1920에서 이름과 켜짐 사이가 400px 넘게 벌어졌다.
    // 표 폭을 960px로 묶었을 때는 표 오른쪽 끝이 탭 줄·보기 전환보다 136px 짧았다.
    <div className="@container table-bleed">
      <table aria-label="알림 채널 표" className="w-full table-fixed">
        <thead>
          <tr className="border-b border-border">
            <th scope="col" className={`@3xl:w-72 ${HEAD_CELL}`}>채널</th>
            <th scope="col" className={`w-20 ${HEAD_CELL}`}>켜짐</th>
            <th scope="col" className={`${HIDE_BELOW['@3xl']} w-32 ${HEAD_CELL}`}>7일 발송 / 실패</th>
            <th scope="col" className={`${HIDE_BELOW['@3xl']} w-24 ${HEAD_CELL}`}>규칙</th>
            <th scope="col" className={`w-32 @3xl:w-auto ${HEAD_CELL}`}>최근 발송</th>
            {isAdmin && <th scope="col" className={`w-48 ${HEAD_CELL_END}`}>작업</th>}
          </tr>
        </thead>
        <tbody className="border-b border-border">
          {channels.map(channel => {
            const style = getChannelStyle(channel.type);
            const health = channelHealth?.[channel.id];
            // 발송 현황을 받지 못했으면 발송 없음·규칙 0개가 아니라 모르는 것이다.
            const unknown = !channelHealth && <span className="text-text-muted">확인 불가</span>;
            const sent = health?.successCount ?? 0;
            const failed = health?.failedCount ?? 0;
            const total = sent + failed;
            const failures = failed > 0 && <Link className="link-underline text-crit-text" to={channelAlertsPath('history', channel.id, 'failed')}>실패 {failed.toLocaleString('ko-KR')}</Link>;
            const ruleCount = health?.ruleCount ?? 0;
            const ruleCountLabel = `규칙 ${ruleCount}개`;
            const rulesLink = ruleCount > 0 ? <Link className="link-underline" to={channelAlertsPath('rules', channel.id)}>{ruleCountLabel}</Link> : ruleCountLabel;
            const lastSent = health?.lastSentAt ? new Date(health.lastSentAt) : null;

            return (
              <tr
                key={channel.id}
                className="border-t border-border"
              >
                <td className="px-4 cell">
                  <div className="flex min-w-0 items-center gap-3">
                    <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${style.bg}`}>
                      <ChannelIcon type={channel.type} size={20} className={style.text} />
                    </div>
                    <div className="min-w-0">
                      {/* 채널 이름은 행의 주인공이라 자르지 않고 줄을 바꾼다(alerts#1). */}
                      <p id={channelNameId(channel.id)} className={`wrap-anywhere type-label ${nameTone(channel)}`}>{channel.name}</p>
                      {/* 좁을 때 접힌 값은 말줄임에 묻히지 않게 줄을 바꾸고, 사실마다 간격으로 나눈다(alerts#6, #63). */}
                      <p className={`${CELL_SECONDARY} flex flex-wrap gap-x-3 text-text-muted`}>
                        <span>{getChannelSubtitle(channel.type)}</span>
                        {unknown ? <span className={FOLD_ABOVE['@3xl']}>발송 현황 확인 불가</span> : <>
                          <span className={`${FOLD_ABOVE['@3xl']} tabular-nums`}>{`7일 ${total > 0 ? `${sent.toLocaleString('ko-KR')}건` : '발송 없음'}`}{failures && <> · {failures}</>}</span>
                          <span className={`${FOLD_ABOVE['@3xl']} tabular-nums`}>{rulesLink}</span>
                        </>}
                      </p>
                    </div>
                  </div>
                </td>
                <td className="px-4 cell">
                  <ViewerLock><Toggle
                    checked={channel.isEnabled}
                    onChange={() => onToggle(channel.id)}
                    busy={togglingIds.has(channel.id)}
                    title={channel.isEnabled ? '끄기' : '켜기'}
                    ariaLabel={channel.name}
                  /></ViewerLock>
                </td>
                <td className={`${HIDE_BELOW['@3xl']} px-4 cell type-control tabular-nums`}>
                  {unknown || (total > 0 ? (
                    <span className="text-text">
                      {sent.toLocaleString('ko-KR')}
                      {failures && <> · {failures}</>}
                    </span>
                  ) : (
                    <span className="text-text-muted">발송 없음</span>
                  ))}
                </td>
                <td className={`${HIDE_BELOW['@3xl']} px-4 cell type-control tabular-nums text-text`}>
                  {unknown || rulesLink}
                </td>
                <td className="px-4 cell type-control tabular-nums text-text-muted">
                  {unknown || (lastSent
                    ? <p>{formatAgo(lastSent)}</p>
                    : !testResults[channel.id] && <span className="text-text-muted">없음</span>)}
                  <ChannelTestResult result={testResults[channel.id]} />
                </td>
                {isAdmin && <td className="px-4 cell">
                  <div className="flex items-center justify-end gap-1">
                    {actions(channel)}
                  </div>
                </td>}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
