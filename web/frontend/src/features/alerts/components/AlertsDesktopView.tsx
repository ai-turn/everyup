import { useState } from 'react';
import { Button, IconButton, ListViewToggle, PageHeader, EmptyState, Stat, Toggle, FOLD_ABOVE, HIDE_BELOW } from '../../../components/common';
import { useListView } from '../../../hooks/useListView';
import { ChannelHealthMeta, ChannelTestResult, type ChannelTestOutcome } from './ChannelHealthMeta';
import { ChannelIcon } from '../../../components/icons/ChannelIcons';
import { AlertRulesTab, type RuleAddRequest } from './AlertRulesTab';
import { ChannelForm } from './ChannelForm';
import { FormSidePanel } from '../../../components/common/FormSidePanel';
import { FormActions } from './FormLayout';
import { NotificationHistoryTab } from './NotificationHistoryTab';
import { LoadErrorBanner } from '../../../components/common';
import { Tooltip } from '../../../components/common/Tooltip';
import { formatDistanceToNow } from 'date-fns';
import { ko } from 'date-fns/locale';
import type {
  NotificationChannel,
  NotificationChannelHealth,
  AlertRule,
  NotificationHistory,
  NotificationStats,
} from '../../../services/api';
import { getChannelStyle, getChannelSubtitle } from '../utils/channelMeta';
import { summarize } from '../ruleDisplay';
import type { AlertTarget } from '../alertTarget';
import { BellOff, Pencil, Plus, Send, Trash2 } from 'lucide-react';
import { AdminOnly, useIsAdmin } from '../../../contexts/AuthContext';
import { ViewerLock } from '../../../components/common/ViewerLock';

type TabType = 'channels' | 'rules' | 'history';

interface AlertsDesktopViewProps {
  channels: NotificationChannel[];
  channelHealth: Record<string, NotificationChannelHealth>;
  rules: AlertRule[];
  history: NotificationHistory[];
  stats: NotificationStats | null;
  isLoading: boolean;
  rulesLoading: boolean;
  channelsError: string | null;
  rulesError: string | null;
  statsError: string | null;
  onRetryStats: () => void;
  onRetryChannels: () => void;
  onReloadRules: () => void;
  onToggleRule: (id: string) => void;
  activeTab: TabType;
  setActiveTab: (tab: TabType) => void;
  togglingIds: Set<string>;
  testingIds: Set<string>;
  testResults: Record<string, ChannelTestOutcome>;
  ruleAddRequest: RuleAddRequest | null;
  onRuleAddRequestHandled: () => void;
  alertTarget: AlertTarget | null;
  onClearTarget: () => void;
  onChannelsChanged: () => void;
  onDeleteChannel: (id: string) => void;
  onToggleChannel: (id: string) => void;
  onTestChannel: (id: string) => void;
  onAddRule: () => void;
}

export function AlertsDesktopView({
  channels,
  channelHealth,
  rules,
  stats,
  isLoading,
  rulesLoading,
  channelsError,
  rulesError,
  statsError,
  onRetryStats,
  onRetryChannels,
  onReloadRules,
  onToggleRule,
  activeTab,
  setActiveTab,
  togglingIds,
  testingIds,
  testResults,
  ruleAddRequest,
  onRuleAddRequestHandled,
  alertTarget,
  onClearTarget,
  onChannelsChanged,
  onDeleteChannel,
  onToggleChannel,
  onTestChannel,
  onAddRule,
}: AlertsDesktopViewProps) {
  const { view, setView } = useListView();
  const channelForm = useChannelFormPanel(onChannelsChanged);

  // 'failed' only for the history-tab mount triggered by the failed-logs link;
  // any normal tab click clears it (the key remounts the tab either way).
  const [historyStatus, setHistoryStatus] = useState<'failed' | undefined>(undefined);
  const selectTab = (tab: TabType) => {
    setHistoryStatus(undefined);
    setActiveTab(tab);
  };
  const viewFailedLogs = () => {
    setHistoryStatus('failed');
    setActiveTab('history');
  };

  const { totalSent, totalFailed, successRate, rateBarColor } = summarize(stats);
  const totalNotifications = totalSent + totalFailed;

  // 조회에 실패한 탭은 0이 아니라 `-`다(H5). 읽는 중에는 숫자를 비운다.
  const tabs: { key: TabType; label: string; count?: TabCount }[] = [
    { key: 'rules',    label: '알림 규칙', count: rulesError ? 'failed' : rulesLoading ? undefined : rules.length },
    { key: 'history',  label: '발송 이력', count: statsError ? 'failed' : totalNotifications || undefined },
    { key: 'channels', label: '알림 채널', count: channelsError ? 'failed' : isLoading ? undefined : channels.length },
  ];

  return (
    <>
      <PageHeader menu
        title="알림"
      >
        {activeTab !== 'history' && (
          <AdminOnly><Button onClick={activeTab === 'rules' ? onAddRule : () => channelForm.open()}>
            <Plus />
            {activeTab === 'rules' ? '규칙 추가' : '채널 추가'}
          </Button></AdminOnly>
        )}
      </PageHeader>

      {/* Tabs */}
      <div className="flex items-end mb-6">
        <div role="tablist" aria-label="알림" className="flex gap-0">
          {tabs.map(tab => (
            <button
              key={tab.key}
              role="tab"
              aria-selected={activeTab === tab.key}
              onClick={() => selectTab(tab.key)}
              className={`relative px-4 py-2.5 type-label transition-colors border-b-2 ${
                activeTab === tab.key
                  ? 'text-text border-accent'
                  : 'text-text-muted border-transparent hover:text-text'
              }`}
            >
              <span className="inline-flex items-center gap-1.5">
                {tab.label}
                <TabCountBadge count={tab.count} />
              </span>
            </button>
          ))}
        </div>
        {/* 보기 전환은 바꾸는 대상(탭 내용) 바로 위에 둔다 — 헤더 아래 혼자 한 줄을 차지하지 않게 */}
        <div className="ml-auto pb-2"><ListViewToggle view={view} onChange={setView} /></div>
      </div>

      {/* 7일 발송 요약은 발송 이력의 머리다 — 탭 위에 있으면 규칙·채널 탭에서도 표보다 먼저, 더 크게 섰다. */}
      {/* 발송 요약: 수치 타일(Stat) 셋. 타일 안쪽 16px, 라벨 → 값 4px(DESIGN.md §3.7 수치 타일). */}
      {activeTab === 'history' && statsError && <LoadErrorBanner title="7일 발송 요약을 불러오지 못했습니다" message={statsError} onRetry={onRetryStats} retryLabel="요약 다시 시도" />}
      {activeTab === 'history' && !statsError && <div className="mb-6 grid grid-cols-3 divide-x divide-border rounded-xl border border-border bg-surface py-4">
        <div className="px-4">
          <Stat label="발송 (7일)" value={stats ? totalSent : '-'} />
        </div>
        <div className="px-4">
          <Stat label="실패 (7일)" value={<>
            <span className={totalFailed > 0 ? 'text-crit-text' : undefined}>{stats ? totalFailed : '-'}</span>
            {totalFailed > 0 && (
              <Button variant="ghost" size="sm" onClick={viewFailedLogs}>
                실패 로그 보기
              </Button>
            )}
          </>} />
        </div>
        <div className="px-4">
          <Stat label="성공률" value={<>
            {successRate != null ? `${successRate}%` : '-'}
            {successRate != null && (
              <Tooltip content={RATE_BAR_HINT} focusable>
                <span role="img" aria-label={`성공률 막대 · ${RATE_BAR_HINT}`} className="h-1 w-12 self-center overflow-hidden rounded-full bg-surface-hover">
                  <span className={`block h-full ${rateBarColor}`} style={{ width: `${successRate}%` }} />
                </span>
              </Tooltip>
            )}
          </>} />
        </div>
      </div>}

      {/* Tab Content. 채널 폼은 규칙·이력 탭의 `채널 추가`도 연다. */}
      {channelForm.panel}
      {activeTab === 'history' ? (
        <NotificationHistoryTab key={historyStatus ?? 'default'} channels={channels} rules={rules} initialStatus={historyStatus}
          noChannels={!isLoading && !channelsError && channels.length === 0} onAddChannel={() => channelForm.open()} />
      ) : activeTab === 'channels' ? (
        <>
          <div className="space-y-heading">
          {channelsError && <LoadErrorBanner title="알림 채널을 불러오지 못했습니다" message={channelsError} onRetry={onRetryChannels} />}
          <ChannelsTable
            channels={channels}
            failed={!!channelsError}
            channelHealth={channelHealth}
            isLoading={isLoading}
            togglingIds={togglingIds}
            testingIds={testingIds}
            testResults={testResults}
            onAdd={() => channelForm.open()}
            onEdit={channelForm.open}
            onDelete={onDeleteChannel}
            onToggle={onToggleChannel}
            onTest={onTestChannel}
          />
          </div>
        </>
      ) : (
        <AlertRulesTab rules={rules} channels={channels} rulesLoading={rulesLoading} rulesError={rulesError} onReloadRules={onReloadRules}
          channelsLoading={isLoading} channelsError={channelsError} onRetryChannels={onRetryChannels} onAddChannel={() => channelForm.open()} onToggleRule={onToggleRule} togglingIds={togglingIds} addRequest={ruleAddRequest} onAddRequestHandled={onRuleAddRequestHandled} target={alertTarget} onClearTarget={onClearTarget} />
      )}
    </>
  );
}

type TabCount = number | 'failed';

// 성공률 막대 색의 기준(ruleDisplay.summarize와 같은 값).
const RATE_BAR_HINT = '95% 이상 정상, 80% 이상 확인 필요, 80% 미만 장애 색';

/** 탭 이름 옆 개수. 조회 실패는 `-`로 쓰고 툴팁·낭독으로 이유를 준다. */
export function TabCountBadge({ count }: { count?: TabCount }) {
  if (count == null) return null;
  if (count === 'failed') {
    return (
      <Tooltip content="불러오지 못했습니다">
        <span className="type-caption text-text-faint"><span aria-hidden="true">-</span><span className="sr-only">불러오지 못함</span></span>
      </Tooltip>
    );
  }
  return <span className="type-caption tabular-nums text-text">{count}</span>;
}

// 채널 추가·편집 슬라이드 패널(규칙 탭과 같은 틀). 여는 함수와 패널 요소를 함께 돌려준다.
function useChannelFormPanel(onSaved: () => void) {
  const [isOpen, setIsOpen] = useState(false);
  const [target, setTarget] = useState<NotificationChannel | undefined>(undefined);
  const [submitting, setSubmitting] = useState(false);

  const open = (channel?: NotificationChannel) => {
    setTarget(channel);
    setIsOpen(true);
  };
  const close = () => {
    setIsOpen(false);
    setTarget(undefined);
  };

  const panel = (
    <FormSidePanel
      open={isOpen}
      title={target
        ? '채널 편집'
        : '채널 추가'}
      onClose={close}
      footer={
        <FormActions formId="channel-form" isEdit={!!target} isSubmitting={submitting} onCancel={close} />
      }
    >
      <ChannelForm
        channel={target}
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
  channels: NotificationChannel[];
  channelHealth: Record<string, NotificationChannelHealth>;
  isLoading: boolean;
  /** 조회에 실패했으면 빈 상태를 보이지 않는다 — 위의 배너가 말한다. */
  failed: boolean;
  togglingIds: Set<string>;
  testingIds: Set<string>;
  testResults: Record<string, ChannelTestOutcome>;
  onAdd: () => void;
  onEdit: (channel: NotificationChannel) => void;
  onDelete: (id: string) => void;
  onToggle: (id: string) => void;
  onTest: (id: string) => void;
}

function ChannelsTable({ channels, channelHealth, isLoading, failed, togglingIds, testingIds, testResults, onAdd, onEdit, onDelete, onToggle, onTest }: ChannelsGridProps) {
  const { view } = useListView();
  // 읽기 전용 계정에게는 추가·테스트·수정·삭제가 없다(서버가 거절한다). 스위치는 꺼진 채 켜짐·꺼짐을 보인다(DESIGN §4.11).
  const isAdmin = useIsAdmin();

  if (isLoading) {
    return (
      <div>
        {[1, 2, 3].map(i => (
          <div key={i} className="grid grid-cols-[minmax(220px,1.6fr)_90px_150px_110px_150px_180px] gap-4 px-4 py-3">
            <div className="flex items-center gap-3">
              <div className="h-9 w-9 rounded-lg bg-surface-hover" />
              <div className="space-y-label">
                <div className="h-3 w-32 rounded bg-surface-hover" />
                <div className="h-2.5 w-20 rounded bg-surface-hover" />
              </div>
            </div>
            <div className="h-5 rounded bg-surface-hover" />
            <div className="h-5 rounded bg-surface-hover" />
            <div className="h-5 rounded bg-surface-hover" />
            <div className="h-5 rounded bg-surface-hover" />
            <div className="h-7 rounded bg-surface-hover" />
          </div>
        ))}
      </div>
    );
  }

  if (channels.length === 0) {
    if (failed) return null;
    return (
      <EmptyState
        icon={BellOff}
        title="구성된 알림 채널이 없습니다"
        description="Slack, Discord, Telegram 채널을 추가해 알림을 받아보세요."
        action={isAdmin ? { label: '채널 추가', onClick: onAdd } : undefined}
      />
    );
  }

  if (view === 'card') return <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{channels.map(channel => <article key={channel.id} aria-label={channel.name} className="min-w-0 rounded-xl border border-border bg-surface p-4">
    <div className="flex items-start justify-between gap-3"><div className="min-w-0"><h2 className="truncate type-card-title">{channel.name}</h2><p className="mt-1 type-caption text-text-muted">{getChannelSubtitle(channel.type)}</p></div><ViewerLock><Toggle checked={channel.isEnabled} onChange={() => onToggle(channel.id)} disabled={togglingIds.has(channel.id)} ariaLabel={channel.name} /></ViewerLock></div>
    <div className="mt-4 space-y-label"><ChannelHealthMeta health={channelHealth[channel.id]} compact />
    {testResults[channel.id] && <ChannelTestResult result={testResults[channel.id]} />}</div>
    <AdminOnly><div className="mt-4 flex items-center justify-end gap-2"><Button variant="secondary" size="sm" onClick={() => onTest(channel.id)} aria-disabled={!channel.isEnabled || undefined} title={channel.isEnabled ? undefined : '채널을 켜야 테스트할 수 있습니다'} loading={testingIds.has(channel.id)}><Send />테스트</Button><IconButton icon={Pencil} label="수정" tone="quiet" onClick={() => onEdit(channel)} /><IconButton icon={Trash2} label="삭제" tone="danger" onClick={() => onDelete(channel.id)} /></div></AdminOnly>
  </article>)}</div>;

  return (
    // 열 역할(DESIGN.md §4.5): 채널·최근 발송은 글자 열, 나머지는 고정 열. 좁아지면 7일 발송·연결 규칙(@3xl)이 숨고 채널 아래 줄로 접힌다.
    <div className="@container table-bleed">
      <table aria-label="알림 채널 그리드" className="w-full table-fixed">
        <thead>
          <tr className="border-b border-border">
            <th className="px-4 py-3 text-left type-label-sm text-text-muted">채널</th>
            <th className="w-20 px-4 py-3 text-left type-label-sm text-text-muted">상태</th>
            <th className={`${HIDE_BELOW['@3xl']} w-32 px-4 py-3 text-left type-label-sm text-text-muted`}>7일 발송 / 실패</th>
            <th className={`${HIDE_BELOW['@3xl']} w-24 px-4 py-3 text-left type-label-sm text-text-muted`}>연결 규칙</th>
            <th className="px-4 py-3 text-left type-label-sm text-text-muted">최근 발송</th>
            {isAdmin && <th className="w-48 px-4 py-3 text-right type-label-sm text-text-muted">작업</th>}
          </tr>
        </thead>
        <tbody>
          {channels.map(channel => {
            const style = getChannelStyle(channel.type);
            const health = channelHealth[channel.id];
            const sent = health?.successCount ?? 0;
            const failed = health?.failedCount ?? 0;
            const total = sent + failed;
            const lastSent = health?.lastSentAt ? new Date(health.lastSentAt) : null;

            return (
              <tr
                key={channel.id}
                className={`transition-colors hover:bg-surface-hover ${!channel.isEnabled ? 'opacity-70' : ''}`}
              >
                <td className="px-4 cell">
                  <div className="flex min-w-0 items-center gap-3">
                    <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${style.bg}`}>
                      <ChannelIcon type={channel.type} size={20} className={style.text} />
                    </div>
                    <div className="min-w-0">
                      <p className="truncate type-body text-text">{channel.name}</p>
                      <p className="truncate type-caption text-text-faint">
                        {getChannelSubtitle(channel.type)}
                        <span className={FOLD_ABOVE['@3xl']}>{` · 7일 ${total > 0 ? `${sent}건${failed > 0 ? `, 실패 ${failed}` : ''}` : '이력 없음'} · 규칙 ${health?.ruleCount ?? 0}개`}</span>
                      </p>
                    </div>
                  </div>
                </td>
                <td className="px-4 cell">
                  <ViewerLock><Toggle
                    checked={channel.isEnabled}
                    onChange={() => onToggle(channel.id)}
                    disabled={togglingIds.has(channel.id)}
                    title={channel.isEnabled ? '비활성화' : '활성화'}
                    ariaLabel={channel.name}
                  /></ViewerLock>
                </td>
                <td className={`${HIDE_BELOW['@3xl']} px-4 cell type-control tabular-nums`}>
                  {total > 0 ? (
                    <span className="text-text">
                      {sent}
                      {failed > 0 && (
                        <span className="text-crit-text"> · {`실패 ${failed}`}</span>
                      )}
                    </span>
                  ) : (
                    <span className="text-text-faint">이력 없음</span>
                  )}
                </td>
                <td className={`${HIDE_BELOW['@3xl']} px-4 cell type-control text-text`}>
                  {`규칙 ${health?.ruleCount ?? 0}개`}
                </td>
                <td className="px-4 cell type-control tabular-nums text-text-muted">
                  {lastSent
                    ? <p>{formatDistanceToNow(lastSent, { addSuffix: true, locale: ko })}</p>
                    : !testResults[channel.id] && <span className="text-text-faint">{isAdmin ? '테스트로 확인' : '없음'}</span>}
                  <ChannelTestResult result={testResults[channel.id]} />
                </td>
                {isAdmin && <td className="px-4 cell">
                  <div className="flex items-center justify-end gap-1">
                    <Button variant="secondary" size="sm" onClick={() => onTest(channel.id)} aria-disabled={!channel.isEnabled || undefined} title={channel.isEnabled ? undefined : '채널을 켜야 테스트할 수 있습니다'} loading={testingIds.has(channel.id)} className="whitespace-nowrap">
                      <Send />
                      테스트
                    </Button>
                    <IconButton icon={Pencil} label="수정" tone="quiet" size="sm" onClick={() => onEdit(channel)} />
                    <IconButton icon={Trash2} label="삭제" size="sm" tone="danger" onClick={() => onDelete(channel.id)} />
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
