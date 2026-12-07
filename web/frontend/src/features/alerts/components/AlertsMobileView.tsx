import { formatDistanceToNow } from 'date-fns';
import { ko } from 'date-fns/locale';
import { useState } from 'react';
import { Button, FilterChips, IconButton, ListViewToggle, PageHeader, ResourceTable, SELECTED_CELL, Stat, StatusLight, Toggle } from '../../../components/common';
import { useListView } from '../../../hooks/useListView';
import type { ListView } from '../../../components/common/ListViewToggle';
import { ChannelIcon } from '../../../components/icons/ChannelIcons';
import { getChannelName, getChannelStyle } from '../utils/channelMeta';
import { ChannelHealthMeta, ChannelTestResult, type ChannelTestOutcome } from './ChannelHealthMeta';
import type { NotificationChannel, NotificationChannelHealth, AlertRule, NotificationHistory, NotificationStats } from '../../../services/api';
import { matchesAlertTarget, type AlertTarget } from '../alertTarget';
import { alertTargetName, categoryChipOptions, categoryLabel, compactTrigger, historyStatus, ruleCategory, SEVERITY_ORDER, useTargetNames, type CategoryKey, type TargetNames } from '../ruleDisplay';
import { RuleTargetName } from './RuleTargetName';
import { ChannelAvatars } from './ChannelAvatars';
import { LoadErrorBanner } from '../../../components/common';
import { SeverityBadge } from './SeverityBadge';
import { TabCountBadge } from './AlertsDesktopView';
import { NoChannelsNotice } from './AlertRulesTab';
import { HistoryEmpty } from './NotificationHistoryTab';
import { describeDeliveryError } from '../deliveryError';
import { BellOff, CircleAlert, CircleCheck, Clock, Funnel, ListChecks, type LucideIcon, Pencil, Plus, Send, Trash2 } from 'lucide-react';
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

const historyStatusConfig: Record<string, { icon: LucideIcon; color: string }> = {
  sent: { icon: CircleCheck, color: 'text-ok-text' },
  failed: { icon: CircleAlert, color: 'text-crit-text' },
  pending: { icon: Clock, color: 'text-attn-text' },
};

const ago = (at: string) => formatDistanceToNow(new Date(at), { addSuffix: true, locale: ko });

export function AlertsMobileView(props: AlertsMobileViewProps) {
  const { channels, rules, alertTarget, stats, activeTab, setActiveTab, onAddChannel, onAddRule, errors, onRetry, isLoading, rulesLoading } = props;
  const { view, setView } = useListView();

  // 데스크톱 표의 기본 정렬과 같게 심각도 순으로 둔다.
  const targetRules = (alertTarget ? rules.filter((rule) => matchesAlertTarget(rule, alertTarget)) : rules)
    .slice().sort((a, b) => (SEVERITY_ORDER[a.severity] ?? 3) - (SEVERITY_ORDER[b.severity] ?? 3));
  // 유형 칩은 데스크톱 규칙 탭과 같다. 개수는 대상 필터를 따르고 유형 선택은 따르지 않는다.
  // 선택은 탭을 오가도 남도록 여기서 갖는다.
  const [category, setCategory] = useState<Exclude<CategoryKey, 'all'> | null>(null);

  // 조회에 실패한 탭은 0이 아니라 `-`다(H5).
  const tabs: { key: MobileTab; label: string; count?: number | 'failed' }[] = [
    { key: 'rules', label: '알림 규칙', count: errors.rules ? 'failed' : rulesLoading ? undefined : targetRules.length },
    { key: 'history', label: '발송 이력' },
    { key: 'channels', label: '알림 채널', count: errors.channels ? 'failed' : isLoading ? undefined : channels.length },
  ];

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
          {tabs.map(tab => (
            <button
              key={tab.key}
              role="tab"
              aria-selected={activeTab === tab.key}
              aria-controls={`alerts-mobile-panel-${tab.key}`}
              onClick={() => setActiveTab(tab.key)}
              className={`flex min-w-0 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-md px-2 py-2.5 type-label transition-[color,background-color,box-shadow] ${
                activeTab === tab.key
                  ? SELECTED_CELL
                  : 'text-text-muted hover:text-text active:bg-surface-active'
              }`}
            >
              {/* 380px보다 좁으면 앞의 `알림`을 화면에서만 숨긴다(이름은 그대로). 다 보이면 320px에서 세 탭 글자가 겹쳤다. */}
              {tab.label.startsWith('알림 ') ? <span><span className="max-[23.75rem]:sr-only">알림 </span>{tab.label.slice(3)}</span> : tab.label}
              <TabCountBadge count={tab.count} />
            </button>
          ))}
        </div>
        <ListViewToggle view={view} onChange={setView} />
      </div>

      {/* 7일 발송 요약 — 발송 이력 탭의 머리다(데스크톱과 같음). */}
      {activeTab === 'history' && errors.stats && <LoadErrorBanner title="7일 발송 요약을 불러오지 못했습니다" message={errors.stats} onRetry={onRetry.stats} retryLabel="요약 다시 시도" />}
      {stats && activeTab === 'history' && <MobileStats stats={stats} />}

      {activeTab === 'channels' && <MobileChannelsPanel {...props} view={view} />}
      {activeTab === 'rules' && <MobileRulesPanel {...props} view={view} targetRules={targetRules} category={category} setCategory={setCategory} />}
      {activeTab === 'history' && <MobileHistoryPanel {...props} view={view} />}
    </div>
  );
}

function MobileStats({ stats }: { stats: NotificationStats }) {
  return (
    <div className="grid grid-cols-3 gap-2">
      {/* 수치 타일은 데스크톱과 같은 Stat(라벨 → 값 4px, DESIGN.md §3.7 카드 안쪽)이다. */}
      <div className="bg-surface border border-border rounded-xl p-4">
        <Stat label="발송" value={stats.totalSent} />
      </div>
      <div className="bg-surface border border-border rounded-xl p-4">
        <Stat label="실패" value={<span className={stats.totalFailed > 0 ? 'text-crit-text' : undefined}>{stats.totalFailed}</span>} />
      </div>
      <div className="bg-surface border border-border rounded-xl p-4">
        <Stat label="성공률" value={`${stats.successRate.toFixed(0)}%`} />
      </div>
    </div>
  );
}

const skeletons = (count: number, height: string) => Array.from({ length: count }, (_, i) => (
  <div key={i + 1} className={`${height} rounded-xl bg-surface-hover`} />
));

type PanelProps = AlertsMobileViewProps & { view: ListView };

// ─── Channels ─────────────────────────────────────────────────────

function MobileChannelsPanel({ channels, channelHealth, isLoading, errors, onRetry, view, togglingIds, testingIds, testResults, onAddChannel, onEditChannel, onDeleteChannel, onToggleChannel, onTestChannel }: PanelProps) {
  const testButton = (channel: NotificationChannel, className?: string) => (
    <Button variant="secondary" size="sm" onClick={() => onTestChannel(channel.id)} aria-disabled={!channel.isEnabled || undefined} title={channel.isEnabled ? undefined : '채널을 켜야 테스트할 수 있습니다'} loading={testingIds.has(channel.id)} className={className}>
      <Send />
      테스트
    </Button>
  );
  const editDelete = (channel: NotificationChannel) => <>
    <IconButton icon={Pencil} tone="quiet" label="채널 편집" onClick={() => onEditChannel(channel)} />
    <IconButton icon={Trash2} label="채널 삭제" tone="danger" onClick={() => onDeleteChannel(channel.id)} />
  </>;
  // 읽기 전용 계정: 테스트·편집·삭제는 숨기고(서버가 거절한다), 켜짐·꺼짐을 보이는 스위치는 꺼진 채 이유를 말한다(DESIGN §4.11).
  const toggle = (channel: NotificationChannel) => <ViewerLock><Toggle checked={channel.isEnabled} onChange={() => onToggleChannel(channel.id)} disabled={togglingIds.has(channel.id)} ariaLabel={channel.name} /></ViewerLock>;
  const health = (channel: NotificationChannel) => <>
    <ChannelHealthMeta health={channelHealth[channel.id]} compact />
    {testResults[channel.id] && <ChannelTestResult result={testResults[channel.id]} />}
  </>;

  let body;
  if (isLoading) body = skeletons(2, 'h-20');
  else if (channels.length === 0) body = errors.channels ? null : (
    <div className="py-8 text-center">
      <BellOff size={24} className="text-text-faint" />
      <div className="mt-2 space-y-label">
        <p className="type-body text-text-muted">
          구성된 알림 채널이 없습니다
        </p>
        <AdminOnly><Button variant="ghost" onClick={onAddChannel}>채널 추가</Button></AdminOnly>
      </div>
    </div>
  );
  else if (view === 'grid') body = <ResourceTable rows={channels} rowKey={row => row.id} ariaLabel="알림 채널 그리드" columns={[
    { key: 'name', label: '채널', render: channel => <><p className="truncate font-medium">{channel.name}</p><p className="mt-1 type-caption text-text-muted">{channel.type}</p><div className="mt-3 space-y-label">{health(channel)}</div><AdminOnly><div className="mt-3 flex flex-wrap gap-2">{testButton(channel)}{editDelete(channel)}</div></AdminOnly></> },
    { key: 'enabled', label: '상태', className: 'w-16', render: toggle },
  ]} />;
  else body = channels.map(channel => {
    const meta = getChannelStyle(channel.type);
    return (
      <div
        key={channel.id}
        className="bg-surface border border-border rounded-xl p-4"
      >
        <div className="flex items-center gap-3 mb-3">
          <div className={`w-10 h-10 rounded-lg flex items-center justify-center ${meta.bg} ${!channel.isEnabled ? 'opacity-50' : ''}`}>
            <ChannelIcon type={channel.type} size={20} className={meta.text} />
          </div>
          <div className={`flex-1 min-w-0 ${!channel.isEnabled ? 'opacity-50' : ''}`}>
            <div className="flex items-center gap-2">
              <p className="type-body text-text truncate">{channel.name}</p>
              {!channel.isEnabled && (
                <span className="px-1.5 py-0.5 type-caption bg-border text-text rounded-full shrink-0">
                  비활성
                </span>
              )}
            </div>
            <p className={`type-body ${meta.text}`}>{channel.type}</p>
          </div>
          {toggle(channel)}
        </div>
        <div className="mb-3 space-y-label">
          {health(channel)}
        </div>
        <AdminOnly><div className="flex gap-2">
          {testButton(channel, 'flex-1')}
          {editDelete(channel)}
        </div></AdminOnly>
      </div>
    );
  });

  return (
    <div id="alerts-mobile-panel-channels" role="tabpanel" className="space-y-tile">
      {errors.channels && <LoadErrorBanner title="알림 채널을 불러오지 못했습니다" message={errors.channels} onRetry={onRetry.channels} />}
      {body}
    </div>
  );
}

// ─── Rules ────────────────────────────────────────────────────────

function MobileRulesPanel({ channels, isLoading, alertTarget, rulesLoading, errors, onRetry, view, togglingIds, onAddRule, onAddChannel, onToggleRule, onEditRule, onDeleteRule, onClearTarget, targetRules, category, setCategory }: PanelProps & {
  targetRules: AlertRule[];
  category: Exclude<CategoryKey, 'all'> | null;
  setCategory: (category: Exclude<CategoryKey, 'all'> | null) => void;
}) {
  const names = useTargetNames();
  const visibleRules = category ? targetRules.filter((rule) => ruleCategory(rule) === category) : targetRules;
  const targetDescription = alertTarget ? alertTargetName(alertTarget, names) : undefined;
  const toggle = (rule: AlertRule) => <ViewerLock><Toggle checked={rule.isEnabled} onChange={() => onToggleRule(rule.id)} disabled={togglingIds.has(rule.id)} ariaLabel={rule.name} /></ViewerLock>;
  const actions = (rule: AlertRule) => <AdminOnly>
    <IconButton icon={Pencil} tone="quiet" label="규칙 수정" onClick={() => onEditRule(rule)} />
    <IconButton icon={Trash2} label={rule.isSystem ? '시스템 규칙은 삭제할 수 없습니다' : '규칙 삭제'} tone="danger" aria-disabled={rule.isSystem || undefined} onClick={() => { if (!rule.isSystem) onDeleteRule(rule.id); }} />
  </AdminOnly>;

  let body;
  if (rulesLoading) body = skeletons(2, 'h-16');
  else if (targetRules.length > 0 && visibleRules.length === 0) body = (
    <div className="py-8 text-center">
      <div className="space-y-label">
        <p className="type-body text-text-muted">조건에 맞는 규칙이 없습니다</p>
        <Button variant="ghost" onClick={() => setCategory(null)}>필터 해제</Button>
      </div>
    </div>
  );
  else if (visibleRules.length === 0) body = errors.rules ? null : (
    <div className="py-8 text-center">
      <ListChecks size={24} className="text-text-faint" />
      <div className="mt-2 space-y-label">
        <p className="type-body text-text-muted">
          등록된 알림 규칙이 없습니다
        </p>
        <AdminOnly><Button variant="ghost" onClick={onAddRule}>규칙 추가</Button></AdminOnly>
      </div>
    </div>
  );
  else if (view === 'grid') body = <ResourceTable rows={visibleRules} rowKey={row => row.id} ariaLabel="알림 규칙 그리드" columns={[
    { key: 'name', label: '규칙', render: rule => <><p className="truncate font-medium">{rule.name}</p><p className="mt-1 break-words type-caption text-text-muted"><RuleMeta rule={rule} names={names} /></p><p className="mt-2 break-words type-body text-text">{compactTrigger(rule)}</p><div className="mt-2 flex flex-wrap items-center gap-2"><SeverityBadge severity={rule.severity} /><ChannelAvatars rule={rule} channels={channels} failed={!!errors.channels} /></div><div className="mt-2 flex gap-1">{actions(rule)}</div></> },
    { key: 'enabled', label: '상태', className: 'w-16', render: toggle },
  ]} />;
  else body = visibleRules.map(rule => (
    <article
      key={rule.id}
      aria-label={rule.name}
      className="bg-surface border border-border rounded-xl p-4"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className={`type-body truncate ${rule.isEnabled ? 'text-text' : 'text-text-muted'}`}>{rule.name}</p>
          <p className="mt-intra break-words type-caption text-text-muted"><RuleMeta rule={rule} names={names} /></p>
        </div>
        <SeverityBadge severity={rule.severity} />
      </div>
      <p className="mt-2 break-words type-body text-text">{compactTrigger(rule)}</p>
      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2">
        <ChannelAvatars rule={rule} channels={channels} failed={!!errors.channels} />
        <span className="type-caption tabular-nums text-text-muted">최근 발동 {rule.lastTriggeredAt ? ago(rule.lastTriggeredAt) : '없음'}</span>
      </div>
      <div className="mt-3 flex items-center justify-between gap-2">
        {toggle(rule)}
        <div className="flex gap-1">{actions(rule)}</div>
      </div>
    </article>
  ));

  return (
    <div id="alerts-mobile-panel-rules" role="tabpanel" className="page-stack">
      {targetDescription && <div className="flex items-center gap-2 rounded-xl border border-border bg-surface px-3 py-2 type-control text-text" role="status"><Funnel className="text-text" /><span className="min-w-0 flex-1 truncate">대상: {targetDescription}</span><Button variant="ghost" size="sm" onClick={onClearTarget}>대상 해제</Button></div>}
      {errors.rules && <LoadErrorBanner title="알림 규칙을 불러오지 못했습니다" message={errors.rules} onRetry={onRetry.rules} />}
      {errors.channels && <LoadErrorBanner title="알림 채널을 불러오지 못했습니다" message={errors.channels} onRetry={onRetry.channels} retryLabel="채널 다시 시도" />}
      {!isLoading && !errors.channels && channels.length === 0 && <NoChannelsNotice onAddChannel={onAddChannel} />}
      {!rulesLoading && targetRules.length > 0 && <FilterChips ariaLabel="유형 필터" value={category} onChange={setCategory} options={categoryChipOptions(targetRules)} />}
      {body}
    </div>
  );
}

function RuleMeta({ rule, names }: { rule: AlertRule; names: TargetNames }) {
  return <>{rule.isSystem ? '시스템 규칙' : categoryLabel(ruleCategory(rule))} · <RuleTargetName rule={rule} names={names} /></>;
}

// ─── History ──────────────────────────────────────────────────────

function MobileHistoryPanel({ history, historyLoading, errors, onRetry, view, channels, isLoading, onAddChannel }: PanelProps) {
  let body;
  if (historyLoading) body = skeletons(3, 'h-16');
  // 모바일 이력은 기간 없이 최근 30건이라 "아직"이 맞다.
  else if (history.length === 0) body = errors.history ? null : (
    <HistoryEmpty title="아직 보낸 알림이 없습니다" noChannels={!isLoading && !errors.channels && channels.length === 0} onAddChannel={onAddChannel} />
  );
  else if (view === 'grid') body = <ResourceTable rows={history} rowKey={row => row.id} ariaLabel="발송 이력 그리드" columns={[
    { key: 'message', label: '메시지', render: item => <><p className="break-words type-body">{item.message}</p><p className="mt-2 type-caption text-text-muted">{item.channelName} · {getChannelName(item.channelType)}</p>{item.errorMessage && <p className="mt-1 break-words type-caption text-crit-text">{describeDeliveryError(item.errorMessage)}</p>}<p className="mt-1 type-caption text-text-muted">{ago(item.createdAt)}</p></> },
    { key: 'status', label: '상태', className: 'w-24', render: item => <StatusLight {...historyStatus(item.status)} /> },
  ]} />;
  else body = history.map(item => <MobileHistoryCard key={item.id} item={item} />);

  return (
    <div id="alerts-mobile-panel-history" role="tabpanel" className="space-y-label">
      {errors.history && <LoadErrorBanner title="발송 이력을 불러오지 못했습니다" message={errors.history} onRetry={onRetry.history} />}
      {body}
    </div>
  );
}

function MobileHistoryCard({ item }: { item: NotificationHistory }) {
  const statusConf = historyStatusConfig[item.status] ?? historyStatusConfig.pending;
  return (
    <div className="bg-surface border border-border rounded-xl p-4">
      <div className="flex items-start gap-3">
        <statusConf.icon className={`icon-lead ${statusConf.color}`} />
        <span className="sr-only">{historyStatus(item.status).label}</span>
        <div className="flex-1 min-w-0">
          <p className="type-label text-text truncate">
            {item.hostName || item.serviceName || item.channelName}
          </p>
          <p className="type-body text-text-muted truncate mt-intra">
            {item.message}
          </p>
          {/* 실패 사유는 모바일에서도 보인다(A-10). */}
          {item.errorMessage && <p className="mt-1 break-words type-caption text-crit-text">{describeDeliveryError(item.errorMessage)}</p>}
          <div className="flex items-center gap-2 mt-1">
            <span className="type-control tabular-nums text-text-faint">
              {ago(item.createdAt)}
            </span>
            <span className="type-control capitalize text-text-faint">
              {getChannelName(item.channelType)}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
