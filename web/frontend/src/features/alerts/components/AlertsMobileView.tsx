import { formatDistanceToNow } from 'date-fns';
import { ko } from 'date-fns/locale';
import { useState, type KeyboardEvent } from 'react';
import { Button, EmptyState, FilterChips, IconButton, ListViewToggle, PageHeader, ResourceTable, SELECTED_CELL, StatusLight, Toggle } from '../../../components/common';
import { tabId, tabPanelId } from '../../../components/common/tabIds';
import { CELL_SECONDARY } from '../../../components/common/tableColumns';
import { Truncate } from '../../../components/common/Tooltip';
import { useListView } from '../../../hooks/useListView';
import type { ListView } from '../../../components/common/ListViewToggle';
import { ChannelIcon } from '../../../components/icons/ChannelIcons';
import { getChannelName, getChannelStyle } from '../utils/channelMeta';
import { ChannelHealthMeta, ChannelTestResult, type ChannelTestOutcome } from './ChannelHealthMeta';
import type { NotificationChannel, NotificationChannelHealth, AlertRule, NotificationHistory, NotificationStats } from '../../../services/api';
import { matchesAlertTarget, type AlertTarget } from '../alertTarget';
import { alertTargetName, categoryChipOptions, categoryLabel, compactTrigger, historyStatus, ruleCategory, SEVERITY_ORDER, SYSTEM_RULE_CAPTION, tabCountDetail, useTargetNames, type CategoryKey, type TargetNames } from '../ruleDisplay';
import { RuleTargetName } from './RuleTargetName';
import { ChannelAvatars } from './ChannelAvatars';
import { LoadErrorBanner } from '../../../components/common';
import { SeverityBadge } from './SeverityBadge';
import { LoadingState } from './LoadingState';
import { NoChannelsNotice, TargetFilterLine, TargetRulesEmpty } from './AlertRulesTab';
import { FailureReason, HistoryEmpty, HistorySummary } from './NotificationHistoryTab';
import { BellOff, CircleAlert, CircleCheck, Clock, Funnel, ListChecks, type LucideIcon, Pencil, Plus, Send, Trash2, X } from 'lucide-react';
import { AdminOnly } from '../../../contexts/AuthContext';
import { ViewerLock } from '../../../components/common/ViewerLock';

type MobileTab = 'channels' | 'rules' | 'history';

interface AlertsMobileViewProps {
  channels: NotificationChannel[];
  channelHealth: Record<string, NotificationChannelHealth>;
  rules: AlertRule[];
  alertTarget?: AlertTarget | null;
  history: NotificationHistory[];
  stats: NotificationStats | null;
  isLoading: boolean;
  rulesLoading: boolean;
  historyLoading: boolean;
  activeTab: MobileTab;
  setActiveTab: (tab: MobileTab) => void;
  onAddChannel: () => void;
  onAddRule: () => void;
  onEditChannel: (channel: NotificationChannel) => void;
  onDeleteChannel: (id: string) => void;
  onToggleChannel: (id: string) => void;
  onTestChannel: (id: string) => void;
  onToggleRule: (id: string) => void;
  onEditRule: (rule: AlertRule) => void;
  onDeleteRule: (id: string) => void;
  onClearTarget: () => void;
  togglingIds: Set<string>;
  testingIds: Set<string>;
  testResults: Record<string, ChannelTestOutcome>;
  errors: { channels: string | null; rules: string | null; history: string | null; stats: string | null };
  onRetry: { channels: () => void; rules: () => void; history: () => void; stats: () => void };
}

// 발송 상태 아이콘. 대기는 문제가 아니라 확인 필요(노랑)가 아니라 흐린 글자색이다(alerts#10, 데스크톱 historyStatus의 idle과 같다).
const historyStatusConfig: Record<string, { icon: LucideIcon; color: string }> = {
  sent: { icon: CircleCheck, color: 'text-ok-text' },
  failed: { icon: CircleAlert, color: 'text-crit-text' },
  pending: { icon: Clock, color: 'text-text-muted' },
};

const ago = (at: string) => formatDistanceToNow(new Date(at), { addSuffix: true, locale: ko });

const TAB_PREFIX = 'alerts-mobile';

export function AlertsMobileView(props: AlertsMobileViewProps) {
  const { channels, rules, alertTarget, stats, activeTab, setActiveTab, onAddChannel, onAddRule, errors, onRetry, isLoading, rulesLoading } = props;
  const { view, setView } = useListView();

  // 데스크톱 표의 기본 정렬과 같게 심각도 순으로 둔다.
  const targetRules = (alertTarget ? rules.filter((rule) => matchesAlertTarget(rule, alertTarget)) : rules)
    .slice().sort((a, b) => (SEVERITY_ORDER[a.severity] ?? 3) - (SEVERITY_ORDER[b.severity] ?? 3));
  // 유형 칩은 데스크톱 규칙 탭과 같다. 개수는 대상 필터를 따르고 유형 선택은 따르지 않는다.
  // 선택은 탭을 오가도 남도록 여기서 갖는다.
  const [category, setCategory] = useState<Exclude<CategoryKey, 'all'> | null>(null);

  // 개수는 화면에 그리지 않고 탭 이름에만 담는다(데스크톱과 같다, DESIGN.md §4.6). 조회 실패는 0이 아니라 확인 불가다(H5).
  const tabs: { key: MobileTab; label: string; srDetail?: string }[] = [
    { key: 'rules', label: '알림 규칙', srDetail: tabCountDetail(rulesLoading ? undefined : targetRules.length, !!errors.rules) },
    { key: 'history', label: '발송 이력' },
    { key: 'channels', label: '알림 채널', srDetail: tabCountDetail(isLoading ? undefined : channels.length, !!errors.channels) },
  ];

  // 탭 키보드(DESIGN.md §4.6): 선택된 탭 하나만 Tab 순서에 있고 ←/→로 옮긴다(끝에서 반대쪽으로 돈다), Home·End는 처음과 끝(alerts#24).
  const onTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const last = tabs.length - 1;
    const next = event.key === 'Home' ? 0
      : event.key === 'End' ? last
      : event.key === 'ArrowRight' ? (index === last ? 0 : index + 1)
      : event.key === 'ArrowLeft' ? (index === 0 ? last : index - 1)
      : -1;
    if (next < 0) return;
    event.preventDefault();
    setActiveTab(tabs[next].key);
    event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus();
  };

  return (
    <div className="page-stack">
      {/* Header */}
      <PageHeader menu title="알림">
        {activeTab !== 'history' && (
          <AdminOnly><Button onClick={activeTab === 'rules' ? onAddRule : onAddChannel}>
            <Plus />
            {activeTab === 'rules' ? '규칙 추가' : '채널 추가'}
          </Button></AdminOnly>
        )}
      </PageHeader>

      {/* Tab Bar — 탭 줄이 목록 제목 줄이다. 보기 전환은 데스크톱처럼 오른쪽 끝에 둔다. */}
      <div className="flex items-center gap-2">
        {/* 세그먼트 모양 탭(DESIGN.md §4.6): 트랙은 채움 없는 테두리, 선택 칸은 SegmentedControl과 같은 SELECTED_CELL이다. */}
        <div role="tablist" aria-label="알림" className="flex min-w-0 flex-1 gap-0.5 rounded-lg border border-border p-px">
          {tabs.map((tab, index) => {
            const selected = activeTab === tab.key;
            return (
              <button
                key={tab.key}
                id={tabId(TAB_PREFIX, tab.key)}
                type="button"
                role="tab"
                tabIndex={selected ? 0 : -1}
                aria-selected={selected}
                aria-controls={selected ? tabPanelId(TAB_PREFIX, tab.key) : undefined}
                onClick={() => setActiveTab(tab.key)}
                onKeyDown={event => onTabKeyDown(event, index)}
                className={`flex min-w-0 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-md px-2 py-2.5 type-label transition-[color,background-color,box-shadow] ${
                  selected
                    ? SELECTED_CELL
                    : 'text-text-muted hover:text-text active:bg-surface-active'
                }`}
              >
                {/* 380px보다 좁으면 앞의 `알림`을 화면에서만 숨긴다(이름은 그대로). 다 보이면 320px에서 세 탭 글자가 겹쳤다. */}
                {tab.label.startsWith('알림 ') ? <span><span className="max-[23.75rem]:sr-only">알림 </span>{tab.label.slice(3)}</span> : tab.label}
                {tab.srDetail && <span className="sr-only">{tab.srDetail}</span>}
              </button>
            );
          })}
        </div>
        <ListViewToggle view={view} onChange={setView} />
      </div>

      <div role="tabpanel" id={tabPanelId(TAB_PREFIX, activeTab)} aria-labelledby={tabId(TAB_PREFIX, activeTab)} className="page-stack">
        {/* 7일 발송 요약 — 발송 이력 탭의 머리다(데스크톱과 같은 띠). */}
        {activeTab === 'history' && errors.stats && <LoadErrorBanner title="7일 발송 요약을 불러오지 못했습니다" message={errors.stats} onRetry={onRetry.stats} retryLabel="요약 다시 시도" />}
        {activeTab === 'history' && !errors.stats && <HistorySummary stats={stats} />}

        {activeTab === 'channels' && <MobileChannelsPanel {...props} view={view} />}
        {activeTab === 'rules' && <MobileRulesPanel {...props} view={view} targetRules={targetRules} category={category} setCategory={setCategory} />}
        {activeTab === 'history' && <MobileHistoryPanel {...props} view={view} />}
      </div>
    </div>
  );
}

type PanelProps = AlertsMobileViewProps & { view: ListView };

// ─── Channels ─────────────────────────────────────────────────────

function MobileChannelsPanel({ channels, channelHealth, isLoading, errors, onRetry, view, togglingIds, testingIds, testResults, onAddChannel, onEditChannel, onDeleteChannel, onToggleChannel, onTestChannel }: PanelProps) {
  const testButton = (channel: NotificationChannel, className?: string) => (
    <Button variant="secondary" size="sm" onClick={() => onTestChannel(channel.id)} aria-label={`${channel.name} 테스트`} aria-disabled={!channel.isEnabled || undefined} title={channel.isEnabled ? undefined : '채널을 켜야 테스트할 수 있습니다'} loading={testingIds.has(channel.id)} className={className}>
      <Send />
      테스트
    </Button>
  );
  const editDelete = (channel: NotificationChannel) => <>
    <IconButton icon={Pencil} tone="quiet" size="sm" label={`${channel.name} 수정`} onClick={() => onEditChannel(channel)} />
    <IconButton icon={Trash2} size="sm" label={`${channel.name} 삭제`} tone="danger" onClick={() => onDeleteChannel(channel.id)} />
  </>;
  // 읽기 전용 계정: 테스트·수정·삭제는 숨기고(서버가 거절한다), 켜짐·꺼짐을 보이는 스위치는 꺼진 채 이유를 말한다(DESIGN §4.11).
  const toggle = (channel: NotificationChannel) => <ViewerLock><Toggle checked={channel.isEnabled} onChange={() => onToggleChannel(channel.id)} disabled={togglingIds.has(channel.id)} title={channel.isEnabled ? '끄기' : '켜기'} ariaLabel={channel.name} /></ViewerLock>;
  const health = (channel: NotificationChannel) => <>
    <ChannelHealthMeta health={channelHealth[channel.id]} compact />
    {testResults[channel.id] && <ChannelTestResult result={testResults[channel.id]} />}
  </>;
  // 꺼진 채널은 흐린 이름과 토글, `꺼짐` 표시가 말한다. 아이콘·이름에 opacity를 걸지 않는다(alerts#8).
  const nameTone = (channel: NotificationChannel) => channel.isEnabled ? 'text-text' : 'text-text-muted';

  let body;
  if (isLoading) body = <LoadingState label="알림 채널" />;
  else if (channels.length === 0) body = errors.channels ? null : (
    <EmptyState icon={BellOff} title="알림 채널이 없습니다" description="Slack, 이메일, Webhook 등으로 알림을 받을 채널을 추가하세요." headingLevel="h2">
      <AdminOnly><Button variant="secondary" onClick={onAddChannel}><Plus />채널 추가</Button></AdminOnly>
    </EmptyState>
  );
  else if (view === 'grid') body = <ResourceTable rows={channels} rowKey={row => row.id} ariaLabel="알림 채널 그리드" columns={[
    { key: 'name', label: '채널', render: channel => <><Truncate as="p" text={channel.name} className={`type-label ${nameTone(channel)}`} /><p className={`${CELL_SECONDARY} text-text-muted`}>{getChannelName(channel.type)}</p><div className="mt-3 space-y-label">{health(channel)}</div><AdminOnly><div className="mt-3 flex flex-wrap gap-2">{testButton(channel)}{editDelete(channel)}</div></AdminOnly></> },
    { key: 'enabled', label: '켜짐', className: 'w-16', render: toggle },
  ]} />;
  else body = <div className="space-y-tile">{channels.map(channel => {
    const meta = getChannelStyle(channel.type);
    return (
      <article
        key={channel.id}
        aria-label={channel.name}
        className="bg-surface border border-border rounded-xl p-4"
      >
        <div className="flex items-center gap-3">
          <div className={`w-10 h-10 shrink-0 rounded-lg flex items-center justify-center ${meta.bg}`}>
            <ChannelIcon type={channel.type} size={20} className={meta.text} />
          </div>
          <div className="flex-1 min-w-0">
            <p className={`wrap-anywhere type-label ${nameTone(channel)}`}>{channel.name}</p>
            <p className={`${CELL_SECONDARY} flex flex-wrap items-center gap-x-3 text-text-muted`}>
              <span>{getChannelName(channel.type)}</span>
              {!channel.isEnabled && <StatusLight tone="idle" label="꺼짐" />}
            </p>
          </div>
          {toggle(channel)}
        </div>
        <div className="mt-3 space-y-label">
          {health(channel)}
        </div>
        <AdminOnly><div className="mt-3 flex items-center gap-2">
          {testButton(channel, 'flex-1')}
          {editDelete(channel)}
        </div></AdminOnly>
      </article>
    );
  })}</div>;

  return (
    <>
      {errors.channels && <LoadErrorBanner title="알림 채널을 불러오지 못했습니다" message={errors.channels} onRetry={onRetry.channels} />}
      {body}
    </>
  );
}

// ─── Rules ────────────────────────────────────────────────────────

function MobileRulesPanel({ rules, channels, isLoading, alertTarget, rulesLoading, errors, onRetry, view, togglingIds, onAddRule, onAddChannel, onToggleRule, onEditRule, onDeleteRule, onClearTarget, targetRules, category, setCategory }: PanelProps & {
  targetRules: AlertRule[];
  category: Exclude<CategoryKey, 'all'> | null;
  setCategory: (category: Exclude<CategoryKey, 'all'> | null) => void;
}) {
  const names = useTargetNames();
  const visibleRules = category ? targetRules.filter((rule) => ruleCategory(rule) === category) : targetRules;
  const targetDescription = alertTarget ? alertTargetName(alertTarget, names) : undefined;
  const toggle = (rule: AlertRule) => <ViewerLock><Toggle checked={rule.isEnabled} onChange={() => onToggleRule(rule.id)} disabled={togglingIds.has(rule.id)} title={rule.isEnabled ? '끄기' : '켜기'} ariaLabel={rule.name} /></ViewerLock>;
  const actions = (rule: AlertRule) => <AdminOnly>
    <IconButton icon={Pencil} tone="quiet" size="sm" label={`${rule.name} 수정`} onClick={() => onEditRule(rule)} />
    <IconButton icon={Trash2} size="sm" label={rule.isSystem ? '시스템 규칙은 삭제할 수 없습니다' : `${rule.name} 삭제`} tone="danger" aria-disabled={rule.isSystem || undefined} onClick={() => { if (!rule.isSystem) onDeleteRule(rule.id); }} />
  </AdminOnly>;
  const nameTone = (rule: AlertRule) => rule.isEnabled ? 'text-text' : 'text-text-muted';

  let body;
  if (rulesLoading) body = <LoadingState label="알림 규칙" />;
  else if (targetRules.length > 0 && visibleRules.length === 0) body = (
    <EmptyState icon={Funnel} title="조건에 맞는 규칙이 없습니다" headingLevel="h2" action={{ label: '필터 해제', icon: X, onClick: () => setCategory(null) }} />
  );
  else if (visibleRules.length === 0) body = errors.rules ? null
    // 대상에 걸린 규칙이 없는 것과 규칙이 아예 없는 것은 다르다(alerts#19): 앞의 것은 대상 해제를 준다.
    : alertTarget && rules.length > 0 ? <TargetRulesEmpty onAddRule={onAddRule} onClearTarget={onClearTarget} />
    : (
      <EmptyState icon={ListChecks} title="알림 규칙이 없습니다" description="규칙을 추가하면 조건에 맞을 때 알림 채널로 보냅니다." headingLevel="h2">
        <AdminOnly><Button variant="secondary" onClick={onAddRule}><Plus />규칙 추가</Button></AdminOnly>
      </EmptyState>
    );
  else if (view === 'grid') body = <ResourceTable rows={visibleRules} rowKey={row => row.id} ariaLabel="알림 규칙 그리드" columns={[
    { key: 'name', label: '규칙', render: rule => <><Truncate as="p" text={rule.name} className={`type-label ${nameTone(rule)}`} /><p className={`${CELL_SECONDARY} break-words text-text-muted`}><RuleMeta rule={rule} names={names} /></p><p className="mt-2 break-words type-body text-text">{compactTrigger(rule)}</p><div className="mt-2 flex flex-wrap items-center gap-2"><SeverityBadge severity={rule.severity} /><ChannelAvatars rule={rule} channels={channels} failed={!!errors.channels} /></div><div className="mt-2 flex gap-1">{actions(rule)}</div></> },
    { key: 'enabled', label: '켜짐', className: 'w-16', render: toggle },
  ]} />;
  else body = <div className="space-y-tile">{visibleRules.map(rule => (
    <article
      key={rule.id}
      aria-label={rule.name}
      className="bg-surface border border-border rounded-xl p-4"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          {/* 카드 이름은 본문보다 한 단계 무겁다(type-label). 자르지 않고 줄을 바꾼다. */}
          <p className={`wrap-anywhere type-label ${nameTone(rule)}`}>{rule.name}</p>
          <p className={`${CELL_SECONDARY} break-words text-text-muted`}><RuleMeta rule={rule} names={names} /></p>
        </div>
        <SeverityBadge severity={rule.severity} />
      </div>
      <p className="mt-label break-words type-body text-text">{compactTrigger(rule)}</p>
      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2">
        <ChannelAvatars rule={rule} channels={channels} failed={!!errors.channels} />
        <span className="type-caption tabular-nums text-text-muted">최근 발동 {rule.lastTriggeredAt ? ago(rule.lastTriggeredAt) : '없음'}</span>
      </div>
      <div className="mt-3 flex items-center justify-between gap-2">
        {toggle(rule)}
        <div className="flex gap-1">{actions(rule)}</div>
      </div>
    </article>
  ))}</div>;

  return (
    <>
      {targetDescription && <TargetFilterLine label={targetDescription} onClear={onClearTarget} />}
      {errors.rules && <LoadErrorBanner title="알림 규칙을 불러오지 못했습니다" message={errors.rules} onRetry={onRetry.rules} />}
      {errors.channels && <LoadErrorBanner title="알림 채널을 불러오지 못했습니다" message={errors.channels} onRetry={onRetry.channels} retryLabel="채널 다시 시도" />}
      {!isLoading && !errors.channels && channels.length === 0 && <NoChannelsNotice onAddChannel={onAddChannel} />}
      {!rulesLoading && targetRules.length > 0 && <FilterChips ariaLabel="유형 필터" value={category} onChange={setCategory} options={categoryChipOptions(targetRules)} />}
      {body}
    </>
  );
}

function RuleMeta({ rule, names }: { rule: AlertRule; names: TargetNames }) {
  if (rule.isSystem) return <>{SYSTEM_RULE_CAPTION}</>;
  return <>{categoryLabel(ruleCategory(rule))} · <RuleTargetName rule={rule} names={names} /></>;
}

// ─── History ──────────────────────────────────────────────────────

function MobileHistoryPanel({ history, historyLoading, errors, onRetry, view, channels, isLoading, onAddChannel }: PanelProps) {
  let body;
  if (historyLoading) body = <LoadingState label="발송 이력" />;
  // 모바일 이력은 기간 없이 최근 30건이라 "아직"이 맞다.
  else if (history.length === 0) body = errors.history ? null : (
    <HistoryEmpty title="아직 보낸 알림이 없습니다" noChannels={!isLoading && !errors.channels && channels.length === 0} onAddChannel={onAddChannel} />
  );
  else if (view === 'grid') body = <ResourceTable rows={history} rowKey={row => row.id} ariaLabel="발송 이력 그리드" columns={[
    { key: 'message', label: '메시지', render: item => <div className="space-y-intra"><p className="wrap-anywhere type-body">{item.message}</p><p className="flex flex-wrap gap-x-3 type-caption-stack text-text-muted"><span>{item.channelName}</span><span>{getChannelName(item.channelType)}</span></p><FailureReason item={item} /><p className="type-caption-stack tabular-nums text-text-muted">{ago(item.createdAt)}</p></div> },
    { key: 'status', label: '상태', className: 'w-24', render: item => <StatusLight {...historyStatus(item.status)} /> },
  ]} />;
  else body = <div className="space-y-tile">{history.map(item => <MobileHistoryCard key={item.id} item={item} />)}</div>;

  return (
    <>
      {errors.history && <LoadErrorBanner title="발송 이력을 불러오지 못했습니다" message={errors.history} onRetry={onRetry.history} />}
      {body}
    </>
  );
}

function MobileHistoryCard({ item }: { item: NotificationHistory }) {
  const statusConf = historyStatusConfig[item.status] ?? historyStatusConfig.pending;
  return (
    <article aria-label={item.message} className="bg-surface border border-border rounded-xl p-4">
      <div className="flex items-start gap-3">
        <statusConf.icon className={`icon-lead ${statusConf.color}`} />
        <span className="sr-only">{historyStatus(item.status).label}</span>
        <div className="flex-1 min-w-0 space-y-intra">
          <Truncate as="p" text={item.hostName || item.serviceName || item.channelName} className="type-label text-text" />
          <p className="wrap-anywhere type-body text-text-muted">
            {item.message}
          </p>
          {/* 실패 사유와 채널 수정 링크는 모바일에서도 보인다(A-10, alerts#21). */}
          <FailureReason item={item} />
          {/* 시각·채널은 위의 사유보다 작은 보조 줄이다(alerts#69). */}
          <p className="flex flex-wrap gap-x-3 type-caption-stack text-text-muted">
            <span className="tabular-nums">{ago(item.createdAt)}</span>
            <span>{getChannelName(item.channelType)}</span>
          </p>
        </div>
      </div>
    </article>
  );
}
