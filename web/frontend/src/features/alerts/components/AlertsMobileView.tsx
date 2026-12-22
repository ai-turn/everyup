import { Select } from '../../../components/common';
import { useListSearch } from '../../../hooks/useListSearch';
import { StatusShape } from '../../../components/common/StatusShape';
import type { TabItem } from '../../../components/common/Tabs';
import { channelTabIssue, ruleTabIssue } from '../alertTabIssues';
import { useState, type KeyboardEvent } from 'react';
import { Button, EmptyState, FilterChips, ListViewToggle, OverflowMenu, PageHeader, ResourceTable, SELECTED_CELL, StatusLight, Toggle } from '../../../components/common';
import { tabId, tabPanelId } from '../../../components/common/tabIds';
import { CELL_SECONDARY } from '../../../components/common/tableColumns';
import { Truncate } from '../../../components/common/Tooltip';
import { useListView } from '../../../hooks/useListView';
import type { ListView } from '../../../components/common/ListViewToggle';
import { ChannelIcon } from '../../../components/icons/ChannelIcons';
import { getChannelName, getChannelStyle } from '../utils/channelMeta';
import { ChannelHealthMeta, ChannelTestResult, type ChannelTestOutcome } from './ChannelHealthMeta';
import type { NotificationChannel, NotificationChannelHealth, AlertRule, NotificationStats } from '../../../services/api';
import { matchesAlertTarget, type AlertTarget } from '../alertTarget';
import { alertTargetName, RULE_CATEGORIES, ruleStatus, ruleStatusOptions, type RuleStatus, categoryLabel, compactTrigger, compareRuleStatus, ruleCategory, tabCountDetail, useTargetNames, type CategoryKey, type TargetNames } from '../ruleDisplay';
import { RuleTargetLink } from './RuleTargetName';
import { RuleFiring } from './AlertRulesList';
import { SystemRuleLock } from './AlertRulesList';
import { ChannelAvatars } from './ChannelAvatars';
import { LoadErrorBanner } from '../../../components/common';
import { SeverityBadge } from './SeverityBadge';
import { LoadingState } from './LoadingState';
import { NoChannelsNotice, TargetFilterLine, TargetRulesEmpty } from './AlertRulesTab';
import { HistorySummary, NotificationHistoryTab } from './NotificationHistoryTab';
import { BellOff, Funnel, ListChecks, Pencil, Plus, Send, Trash2, X } from 'lucide-react';
import { AdminOnly } from '../../../contexts/AuthContext';
import { ViewerLock } from '../../../components/common/ViewerLock';

type MobileTab = 'channels' | 'rules' | 'history';

interface AlertsMobileViewProps {
  channels: NotificationChannel[];
  channelHealth: Record<string, NotificationChannelHealth>;
  rules: AlertRule[];
  alertTarget?: AlertTarget | null;
  stats: NotificationStats | null;
  isLoading: boolean;
  rulesLoading: boolean;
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
  errors: { channels: string | null; rules: string | null; stats: string | null };
  onRetry: { channels: () => void; rules: () => void; stats: () => void };
}

const TAB_PREFIX = 'alerts-mobile';

export function AlertsMobileView(props: AlertsMobileViewProps) {
  const { channels, rules, alertTarget, stats, activeTab, setActiveTab, onAddChannel, onAddRule, errors, onRetry, isLoading, rulesLoading } = props;
  const { view, setView } = useListView();

  // 데스크톱 표의 기본 정렬과 같게 발동 순(발동 중 → 최근 발동 → 심각도 → 증상 먼저)으로 둔다.
  const targetRules = (alertTarget ? rules.filter((rule) => matchesAlertTarget(rule, alertTarget)) : rules).slice().sort(compareRuleStatus);
  // 유형 칩은 데스크톱 규칙 탭과 같다. 개수는 대상 필터를 따르고 유형 선택은 따르지 않는다.
  // 선택은 탭을 오가도 남도록 여기서 갖는다.
  const [category, setCategory] = useState<Exclude<CategoryKey, 'all'> | null>(null);

  // 개수는 화면에 그리지 않고 탭 이름에만 담는다(데스크톱과 같다, DESIGN.md §4.6). 조회 실패는 0이 아니라 확인 불가다(H5).
  const tabs: TabItem<MobileTab>[] = [
    { key: 'rules', label: '알림 규칙', ...ruleTabIssue(targetRules), srDetail: tabCountDetail(rulesLoading ? undefined : targetRules.length, !!errors.rules) },
    { key: 'history', label: '발송 이력' },
    { key: 'channels', label: '알림 채널', ...channelTabIssue(channels, props.channelHealth), srDetail: tabCountDetail(isLoading ? undefined : channels.length, !!errors.channels) },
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
        {/* 세그먼트 모양 탭(DESIGN.md §4.6): 트랙과 선택 칸(SELECTED_CELL)은 SegmentedControl과 같다. */}
        <div role="tablist" aria-label="알림" className="flex min-w-0 flex-1 gap-0.5 rounded-control bg-sunken p-0.5 shadow-[inset_0_0_0_1px_var(--edge)] outline-1 -outline-offset-1 outline-transparent">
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
                className={`flex min-w-0 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-2 py-2.5 type-label transition-[color,background-color,box-shadow] ${
                  selected
                    ? SELECTED_CELL
                    : 'text-text-muted hover:text-text active:bg-surface-active'
                }`}
              >
                {/* 380px보다 좁으면 앞의 `알림`을 화면에서만 숨긴다(이름은 그대로). 다 보이면 320px에서 세 탭 글자가 겹쳤다. */}
                {tab.label.startsWith('알림 ') ? <span><span className="max-[23.75rem]:sr-only">알림 </span>{tab.label.slice(3)}</span> : tab.label}
                {tab.tone && <StatusShape tone={tab.tone} size={8} />}
                {tab.toneLabel && <span className="sr-only">{tab.toneLabel}</span>}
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
        {/* 요약에는 `실패만 보기`를 두지 않는다: 바로 아래 `실패` 칩이 같은 일을 하는 44px 조작이다(디자인 점검 K). */}
        {activeTab === 'history' && !errors.stats && <HistorySummary stats={stats} />}

        {activeTab === 'channels' && <MobileChannelsPanel {...props} view={view} />}
        {activeTab === 'rules' && <MobileRulesPanel {...props} view={view} targetRules={targetRules} category={category} setCategory={setCategory} />}
        {/* 발송 이력은 데스크톱과 같은 목록이다: 검색·유형·채널·기간(필터 버튼 아래로 접힘), 상태 칩, 쪽 넘김. 예전 모바일은 최근 30건만 보였다. */}
        {activeTab === 'history' && <NotificationHistoryTab channels={channels} rules={rules}
          noChannels={!isLoading && !errors.channels && channels.length === 0} onAddChannel={onAddChannel} />}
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
  // 수정·삭제는 행마다 44px 작업 메뉴 하나에 둔다. 32px 아이콘 셋이 8px 간격으로 붙어 있어 손가락에 작았고
  // 삭제가 수정 바로 옆이었다(디자인 점검 K). 자주 쓰는 `테스트`만 버튼으로 남는다.
  const editDelete = (channel: NotificationChannel) => <OverflowMenu label={`${channel.name} 작업`} items={[
    { label: '수정', icon: Pencil, onSelect: () => onEditChannel(channel) },
    { label: '삭제', icon: Trash2, danger: true, onSelect: () => onDeleteChannel(channel.id) },
  ]} />;
  // 읽기 전용 계정: 테스트·수정·삭제는 숨기고(서버가 거절한다), 켜짐·꺼짐을 보이는 스위치는 꺼진 채 이유를 말한다(DESIGN §4.11).
  const toggle = (channel: NotificationChannel) => <ViewerLock><Toggle checked={channel.isEnabled} onChange={() => onToggleChannel(channel.id)} busy={togglingIds.has(channel.id)} title={channel.isEnabled ? '끄기' : '켜기'} ariaLabel={channel.name} /></ViewerLock>;
  const health = (channel: NotificationChannel) => <>
    <ChannelHealthMeta channelId={channel.id} health={channelHealth[channel.id]} compact />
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
  else if (view === 'grid') body = <ResourceTable rows={channels} rowKey={row => row.id} ariaLabel="알림 채널 표" columns={[
    { key: 'name', label: '채널', render: channel => <><Truncate as="p" text={channel.name} className={`type-label ${nameTone(channel)}`} /><p className={`${CELL_SECONDARY} text-text-muted`}>{getChannelName(channel.type)}</p><div className="mt-3 space-y-label">{health(channel)}</div><AdminOnly><div className="mt-3 flex items-center justify-end gap-2">{testButton(channel)}{editDelete(channel)}</div></AdminOnly></> },
    { key: 'enabled', label: '켜짐', className: 'w-16', render: toggle },
  ]} />;
  else body = <div className="space-y-tile">{channels.map(channel => {
    const meta = getChannelStyle(channel.type);
    return (
      <article
        key={channel.id}
        aria-label={channel.name}
        className="surface-card p-4"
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
        {/* `테스트`는 내용 폭이다. 카드 폭을 채우면 채널 이름보다 먼저 눈에 들어왔다. */}
        <AdminOnly><div className="mt-3 flex items-center justify-end gap-2">
          {testButton(channel)}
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
  const { params, setParam } = useListSearch();
  const channelId = params.get('channel');
  const channel = channels.find((item) => item.id === channelId);
  const [status, setStatus] = useState<RuleStatus | null>(null);
  const scopedRules = targetRules.filter((rule) => (!category || ruleCategory(rule) === category)
    && (!channelId || (rule.isEnabled && rule.channelIds?.includes(channelId))));
  const visibleRules = status ? scopedRules.filter((rule) => ruleStatus(rule) === status) : scopedRules;
  const targetDescription = alertTarget ? alertTargetName(alertTarget, names) : undefined;
  const toggle = (rule: AlertRule) => <ViewerLock><Toggle checked={rule.isEnabled} onChange={() => onToggleRule(rule.id)} busy={togglingIds.has(rule.id)} title={rule.isEnabled ? '끄기' : '켜기'} ariaLabel={rule.name} /></ViewerLock>;
  // 행마다 44px 작업 메뉴 하나(채널과 같다). 시스템 규칙의 삭제는 꺼진 채 이유를 말한다.
  const actions = (rule: AlertRule) => <OverflowMenu label={`${rule.name} 작업`} items={[
    { label: '수정', icon: Pencil, onSelect: () => onEditRule(rule) },
    { label: '삭제', icon: Trash2, danger: true, disabled: rule.isSystem, disabledReason: rule.isSystem ? '시스템 규칙은 삭제할 수 없습니다' : undefined, onSelect: () => onDeleteRule(rule.id) },
  ]} />;
  const nameTone = (rule: AlertRule) => rule.isEnabled ? 'text-text' : 'text-text-muted';

  let body;
  if (rulesLoading) body = <LoadingState label="알림 규칙" />;
  else if (targetRules.length > 0 && visibleRules.length === 0) body = (
    <EmptyState icon={Funnel} title="조건에 맞는 규칙이 없습니다" headingLevel="h2" action={{ label: '필터 해제', icon: X, onClick: () => { setCategory(null); setStatus(null); setParam('channel', null); } }} />
  );
  else if (visibleRules.length === 0) body = errors.rules ? null
    // 대상에 걸린 규칙이 없는 것과 규칙이 아예 없는 것은 다르다(alerts#19): 앞의 것은 대상 해제를 준다.
    : alertTarget && rules.length > 0 ? <TargetRulesEmpty onAddRule={onAddRule} onClearTarget={onClearTarget} />
    : (
      <EmptyState icon={ListChecks} title="알림 규칙이 없습니다" description="규칙을 추가하면 조건에 맞을 때 알림 채널로 보냅니다." headingLevel="h2">
        <AdminOnly><Button variant="secondary" onClick={onAddRule}><Plus />규칙 추가</Button></AdminOnly>
      </EmptyState>
    );
  else if (view === 'grid') body = <ResourceTable rows={visibleRules} rowKey={row => row.id} ariaLabel="알림 규칙 표" columns={[
    { key: 'name', label: '규칙', render: rule => <><Truncate as="p" text={rule.name} className={`type-label ${nameTone(rule)}`} /><p className={`${CELL_SECONDARY} break-words text-text-muted`}><RuleMeta rule={rule} names={names} /></p><p className="mt-2 break-words type-body text-text">{compactTrigger(rule)}</p><div className="mt-2 flex flex-wrap items-center gap-2"><SeverityBadge severity={rule.severity} /><ChannelAvatars rule={rule} channels={channels} failed={!!errors.channels} /><AdminOnly><span className="-my-2.5 ml-auto flex">{actions(rule)}</span></AdminOnly></div></> },
    { key: 'enabled', label: '켜짐', className: 'w-16', render: toggle },
  ]} />;
  else body = <div className="space-y-tile">{visibleRules.map(rule => (
    <article
      key={rule.id}
      aria-label={rule.name}
      className="surface-card p-4"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          {/* 카드 이름은 본문보다 한 단계 무겁다(type-label). 자르지 않고 줄을 바꾼다. */}
          <p className={`wrap-anywhere type-label ${nameTone(rule)}`}>{rule.name}</p>
          <p className={`${CELL_SECONDARY} break-words text-text-muted`}><RuleMeta rule={rule} names={names} /></p>
        </div>
        {/* 켜짐은 규칙의 상태라 이름 옆 제목 줄에 둔다(채널 카드와 같은 자리, DESIGN §4.5). */}
        <div className="flex shrink-0 items-center gap-3"><SeverityBadge severity={rule.severity} />{toggle(rule)}</div>
      </div>
      <p className="mt-label break-words type-body text-text">{compactTrigger(rule)}</p>
      {/* 작업 메뉴는 채널·최근 발동 줄의 끝에 둔다. 따로 한 줄을 차지하면 카드가 159px이라 첫 화면에 두 개만 들어왔다. */}
      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2">
        <ChannelAvatars rule={rule} channels={channels} failed={!!errors.channels} />
        <span className="type-caption"><RuleFiring rule={rule} inline /></span>
        <AdminOnly><span className="-my-2.5 ml-auto flex">{actions(rule)}</span></AdminOnly>
      </div>
    </article>
  ))}</div>;

  return (
    <>
      {targetDescription && <TargetFilterLine label={targetDescription} onClear={onClearTarget} />}
      {channelId && <TargetFilterLine axis="채널" label={channel?.name ?? channelId} onClear={() => setParam('channel', null)} />}
      {errors.rules && <LoadErrorBanner title="알림 규칙을 불러오지 못했습니다" message={errors.rules} onRetry={onRetry.rules} />}
      {errors.channels && <LoadErrorBanner title="알림 채널을 불러오지 못했습니다" message={errors.channels} onRetry={onRetry.channels} retryLabel="채널 다시 시도" />}
      {!isLoading && !errors.channels && channels.length === 0 && <NoChannelsNotice onAddChannel={onAddChannel} />}
      {!rulesLoading && targetRules.length > 0 && <div className="space-y-label">
        <Select aria-label="유형" value={category ?? ''} onChange={(event) => setCategory((event.target.value || null) as Exclude<CategoryKey, 'all'> | null)}>
          <option value="">전체 유형</option>
          {RULE_CATEGORIES.map((type) => <option key={type} value={type}>{categoryLabel(type)}</option>)}
        </Select>
        <FilterChips ariaLabel="상태 필터" value={status} onChange={setStatus} options={ruleStatusOptions(scopedRules)} />
      </div>}
      {body}
    </>
  );
}

function RuleMeta({ rule, names }: { rule: AlertRule; names: TargetNames }) {
  if (rule.isSystem) return <>시스템 <SystemRuleLock /></>;
  return <>{categoryLabel(ruleCategory(rule))} · <RuleTargetLink rule={rule} names={names} /></>;
}
