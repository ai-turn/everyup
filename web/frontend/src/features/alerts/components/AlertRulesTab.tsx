import { useListSearch } from '../../../hooks/useListSearch';
import { useState, useEffect, useMemo } from 'react';
import { toast } from 'react-hot-toast';
import { getErrorMessage } from '../../../utils/errors';
import { Button, EmptyState, ConfirmDialog, FilterChips, SearchInput, ListToolbar, Select, LoadErrorBanner } from '../../../components/common';
import { Truncate } from '../../../components/common/Tooltip';
import { api, type AlertRule, type NotificationChannel } from '../../../services/api';
import { alertTargetName, categoryLabel, RULE_CATEGORIES, ruleStatus, ruleStatusOptions, type RuleStatus, compareRuleSeverity, compareRuleStatus, ruleCategory, targetLabel, useTargetNames, type CategoryKey, type TargetNames } from '../ruleDisplay';
import type { AlertRuleFormInitial } from './AlertRuleForm';
import { useRuleFormPanel } from './RuleFormPanel';
import { RulesCards, RulesTable, type SortDir, type SortKey } from './AlertRulesList';
import { LoadingState } from './LoadingState';
import { matchesAlertTarget, type AlertTarget } from '../alertTarget';
import { useListView } from '../../../hooks/useListView';
import { BellOff, Funnel, ListChecks, Plus, X } from 'lucide-react';
import { AdminOnly, useIsAdmin } from '../../../contexts/AuthContext';

/** 상단 `추가`나 URL(`new=metric`)이 규칙 폼을 열 때 보내는 요청. 탭이 받아 폼을 연 뒤 onAddRequestHandled로 비운다. */
export interface RuleAddRequest { initial?: AlertRuleFormInitial }

interface AlertRulesTabProps {
  /** 규칙·채널은 AlertsPage 한 곳이 갖는다 — 탭 숫자와 목록이 같은 값을 본다(A-14). */
  rules: AlertRule[];
  channels: NotificationChannel[];
  rulesLoading: boolean;
  rulesError: string | null;
  onReloadRules: () => void;
  /** 채널 조회 상태. 규칙의 채널 칸과 `채널 없음` 안내가 이 값을 본다. */
  channelsLoading: boolean;
  channelsError: string | null;
  onRetryChannels: () => void;
  onAddChannel: () => void;
  onToggleRule: (id: string) => void;
  togglingIds: Set<string>;
  addRequest?: RuleAddRequest | null;
  onAddRequestHandled?: () => void;
  target?: AlertTarget | null;
  onClearTarget?: () => void;
}

type SeverityFilter = 'all' | 'critical' | 'warning' | 'info';
type EnabledFilter = 'all' | 'on' | 'off';

/** 검색·심각도·켜짐·유형·상태 필터와 정렬. 상태 칩의 개수는 다른 필터를 따른다. */
function useRuleFilters(rules: AlertRule[], names: TargetNames, target?: AlertTarget | null, channelId?: string | null) {
  const [categoryFilter, setCategoryFilter] = useState<Exclude<CategoryKey, 'all'> | null>(null);
  const [status, setStatus] = useState<RuleStatus | null>(null);
  const [severityFilter, setSeverityFilter] = useState<SeverityFilter>('all');
  const [enabledFilter, setEnabledFilter] = useState<EnabledFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  // 기본은 발동 순이다: 지금 울리는 규칙이 맨 위다(DESIGN.md §4.5 알림 규칙 표).
  const [sortKey, setSortKey] = useState<SortKey>('firing');
  const [sortDir, setSortDir] = useState<SortDir>('asc');

  // 대상 필터는 주소(대상 화면의 `알림 규칙` 링크)에서 온다. 다른 필터와 따로 센다: 대상에 걸린 규칙이 없으면 빈 상태가 다르다.
  const targetRules = useMemo(() => target ? rules.filter(r => matchesAlertTarget(r, target)) : rules, [rules, target]);

  // 상태 칩의 개수는 대상·채널·유형·심각도·켜짐·검색을 적용한 목록에서 센다.
  const scopedRules = useMemo(() => targetRules.filter(r => {
      if (channelId && !(r.isEnabled && r.channelIds?.includes(channelId))) return false;
      if (categoryFilter && ruleCategory(r) !== categoryFilter) return false;
      if (severityFilter !== 'all' && r.severity !== severityFilter) return false;
      if (enabledFilter !== 'all' && (enabledFilter === 'on' ? !r.isEnabled : r.isEnabled)) return false;
      if (searchQuery) {
        const q = searchQuery.toLowerCase();
        const target = targetLabel(r, names).toLowerCase();
        if (!r.name.toLowerCase().includes(q) && !target.includes(q)) return false;
      }
      return true;
    }), [targetRules, categoryFilter, channelId, severityFilter, enabledFilter, searchQuery, names]);

  const filteredRules = useMemo(() => {
    const filtered = status ? scopedRules.filter(r => ruleStatus(r) === status) : [...scopedRules];
    return filtered.sort((a, b) => {
      let v = 0;
      if (sortKey === 'firing') v = compareRuleStatus(a, b);
      else if (sortKey === 'severity') v = compareRuleSeverity(a, b);
      else if (sortKey === 'name') v = a.name.localeCompare(b.name);
      else if (sortKey === 'target') v = targetLabel(a, names).localeCompare(targetLabel(b, names));
      else if (sortKey === 'category') v = ruleCategory(a).localeCompare(ruleCategory(b));
      return sortDir === 'asc' ? v : -v;
    });
  }, [scopedRules, status, sortKey, sortDir, names]);

  const onSort = (key: SortKey) => {
    if (sortKey === key) setSortDir(sortDir === 'asc' ? 'desc' : 'asc');
    else { setSortKey(key); setSortDir('asc'); }
  };

  const clearFilters = () => {
    setStatus(null);
    setCategoryFilter(null);
    setSeverityFilter('all');
    setEnabledFilter('all');
    setSearchQuery('');
  };

  return {
    categoryFilter, setCategoryFilter, status, setStatus, severityFilter, setSeverityFilter, enabledFilter, setEnabledFilter, searchQuery, setSearchQuery,
    sortKey, sortDir, onSort, clearFilters, targetRules, scopedRules, filteredRules,
  };
}

/** 채널이 0개면 규칙이 발동해도 아무 데도 보내지 않는다 — 규칙 목록 위에서 먼저 말한다(H4). 경고색은 아이콘에만 싣는다. */
export function NoChannelsNotice({ onAddChannel }: { onAddChannel: () => void }) {
  return (
    <div role="status" className="flex flex-wrap items-start gap-3 rounded-xl border border-border bg-surface px-4 py-3">
      <BellOff className="icon-lead text-attn-text" />
      <div className="min-w-0 flex-1 space-y-intra">
        <p className="type-label text-text">알림 채널이 없어 알림을 보내지 않습니다</p>
        <p className="type-body text-text-muted">채널을 추가하면 규칙이 발동할 때 그 채널로 보냅니다.</p>
      </div>
      <AdminOnly><Button size="sm" variant="secondary" onClick={onAddChannel}><Plus />채널 추가</Button></AdminOnly>
    </div>
  );
}

/**
 * 대상 필터 줄. 상자로 감싸지 않은 한 줄이다(목록 위의 상태 줄, alerts#93). 대상 이름은 잘리면 힌트로 끝까지 읽힌다.
 * 데스크톱 규칙 탭과 모바일 규칙 패널이 같이 쓴다.
 */
export function TargetFilterLine({ label, onClear, axis = '대상' }: { label: string; onClear?: () => void; axis?: string }) {
  return (
    <div className="flex min-w-0 items-center gap-2 type-control text-text" role="status">
      <Funnel className="shrink-0 text-text-muted" />
      <span className="shrink-0 text-text-muted">{axis}:</span>
      <Truncate text={label} />
      {onClear && <Button variant="ghost" size="sm" className="shrink-0" onClick={onClear}><X />{axis} 해제</Button>}
    </div>
  );
}

/** 대상에 걸린 규칙이 하나도 없을 때. `필터 해제`는 대상을 지우지 않아 아무 일도 하지 않았다(alerts#19). */
export function TargetRulesEmpty({ onAddRule, onClearTarget }: { onAddRule: () => void; onClearTarget?: () => void }) {
  return (
    <EmptyState icon={ListChecks} title="이 대상에 걸린 알림 규칙이 없습니다" headingLevel="h2">
      <div className="flex flex-wrap justify-center gap-2">
        <AdminOnly><Button variant="secondary" onClick={onAddRule}><Plus />규칙 추가</Button></AdminOnly>
        {onClearTarget && <Button variant="ghost" onClick={onClearTarget}><X />대상 해제</Button>}
      </div>
    </EmptyState>
  );
}

/** 규칙 삭제 확인. 데스크톱 규칙 탭과 모바일이 같은 문구를 쓴다. 이름 뒤에 바로 조사를 붙이지 않는다(`{이름} 규칙을`). */
export function DeleteRuleDialog({ rule, onClose, onConfirm, isProcessing }: {
  rule: Pick<AlertRule, 'name'> | null; onClose: () => void; onConfirm: () => void; isProcessing: boolean;
}) {
  return (
    <ConfirmDialog
      isOpen={rule !== null}
      onClose={onClose}
      onConfirm={onConfirm}
      title={`${rule?.name ?? ''} 규칙을 삭제할까요?`}
      message="이 규칙으로는 더 이상 알림을 보내지 않습니다. 지난 발송 이력은 남고, 되돌릴 수 없습니다."
      confirmLabel="규칙 삭제"
      variant="danger"
      isProcessing={isProcessing}
    />
  );
}

// 검색 → 심각도·켜짐·유형 선택, 그 아래 줄에 상태 칩. 칩을 같은 줄에 두면 넘칠 때 선택 상자 아래 가운데쯤에 떠 있었다(L11).
// 선택 상자의 이름은 지금 값이 아니라 무엇을 고르는지다: `전체 심각도`라는 이름은 `심각`을 고른 뒤에도 그대로 읽혔다(alerts#17).
function RulesToolbar({ filters }: { filters: ReturnType<typeof useRuleFilters> }) {
  return (
    <div className="space-y-lead">
      <ListToolbar search={
        <SearchInput
          value={filters.searchQuery}
          onChange={e => filters.setSearchQuery(e.target.value)}
          onClear={() => filters.setSearchQuery('')}
          resultCount={filters.filteredRules.length}
          aria-label="규칙 이름 또는 대상 검색"
          placeholder="규칙 이름 · 대상 검색"
        />
      }>
        <Select
          aria-label="심각도"
          value={filters.severityFilter}
          onChange={e => filters.setSeverityFilter(e.target.value as SeverityFilter)}
          wrapperClassName="w-36"
        >
          <option value="all">전체 심각도</option>
          <option value="critical">심각</option>
          <option value="warning">경고</option>
          <option value="info">정보</option>
        </Select>

        <Select
          aria-label="켜짐"
          value={filters.enabledFilter}
          onChange={e => filters.setEnabledFilter(e.target.value as EnabledFilter)}
          wrapperClassName="w-36"
        >
          <option value="all">전체 켜짐 상태</option>
          <option value="on">켜짐</option>
          <option value="off">꺼짐</option>
        </Select>
        <Select aria-label="유형" wrapperClassName="w-36" value={filters.categoryFilter ?? ''} onChange={e => filters.setCategoryFilter((e.target.value || null) as Exclude<CategoryKey, 'all'> | null)}>
          <option value="">전체 유형</option>
          {RULE_CATEGORIES.map((type) => <option key={type} value={type}>{categoryLabel(type)}</option>)}
        </Select>
      </ListToolbar>
      <FilterChips ariaLabel="상태 필터" value={filters.status} onChange={filters.setStatus} options={ruleStatusOptions(filters.scopedRules)} />
    </div>
  );
}

export function AlertRulesTab({ rules, channels, rulesLoading, rulesError, onReloadRules, channelsLoading, channelsError, onRetryChannels, onAddChannel, onToggleRule, togglingIds, addRequest, onAddRequestHandled, target, onClearTarget }: AlertRulesTabProps) {
  const { view } = useListView();
  const names = useTargetNames();
  const { params, setParam } = useListSearch();
  const channelId = params.get('channel');
  const channel = channels.find((item) => item.id === channelId);
  const filters = useRuleFilters(rules, names, target, channelId);
  const channelNotice = channelId && <TargetFilterLine axis="채널" label={channel?.name ?? channelId} onClear={() => setParam('channel', null)} />;
  const isAdmin = useIsAdmin();
  const form = useRuleFormPanel({ channels, target, onSaved: onReloadRules });
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  // 요청을 비워 두면 탭을 다시 열 때 폼이 또 열리지 않는다.
  useEffect(() => {
    if (!addRequest) return;
    onAddRequestHandled?.();
    form.openAdd(addRequest.initial);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 요청이 올 때 한 번만 연다. 대상 등은 그 시점의 값을 쓴다.
  }, [addRequest]);

  const handleDeleteConfirm = async () => {
    if (!deleteTargetId) return;
    setIsDeleting(true);
    try {
      await api.deleteAlertRule(deleteTargetId);
      toast.success('규칙을 삭제했습니다');
      setDeleteTargetId(null);
      onReloadRules();
    } catch (error) {
      toast.error(getErrorMessage(error));
    } finally {
      setIsDeleting(false);
    }
  };

  const selectedTargetLabel = target ? alertTargetName(target, names) : null;
  const targetNotice = selectedTargetLabel && <TargetFilterLine label={selectedTargetLabel} onClear={onClearTarget} />;

  if (rulesLoading) return <LoadingState label="알림 규칙" />;

  // 채널 조회 실패도 이 탭에서 알린다 — 채널 칸이 비어 보이는 이유다(H5).
  const errorBanner = <>
    {rulesError && <LoadErrorBanner title="알림 규칙을 불러오지 못했습니다" message={rulesError} onRetry={onReloadRules} />}
    {channelsError && <LoadErrorBanner title="알림 채널을 불러오지 못했습니다" message={channelsError} onRetry={onRetryChannels} retryLabel="채널 다시 시도" />}
    {!channelsLoading && !channelsError && channels.length === 0 && <NoChannelsNotice onAddChannel={onAddChannel} />}
  </>;

  // 조회에 실패했으면 빈 상태 대신 배너만 보인다 — "규칙이 없다"고 말하지 않는다.
  if (rules.length === 0 || filters.targetRules.length === 0) {
    return (
      <>
        {form.panel}
        {targetNotice}
      {channelNotice}
        {errorBanner}
        {!rulesError && (rules.length > 0
          ? <TargetRulesEmpty onAddRule={() => form.openAdd()} onClearTarget={onClearTarget} />
          : <EmptyState
              icon={ListChecks}
              title="알림 규칙이 없습니다"
              description="규칙을 추가하면 조건에 맞을 때 알림 채널로 보냅니다."
              headingLevel="h2"
              action={isAdmin ? { label: '규칙 추가', icon: Plus, onClick: () => form.openAdd() } : undefined}
            />)}
      </>
    );
  }

  const listProps = {
    rules: filters.filteredRules, channels, channelsFailed: !!channelsError, names,
    sortKey: filters.sortKey, sortDir: filters.sortDir, onSort: filters.onSort, onClearFilters: () => { filters.clearFilters(); setParam('channel', null); },
    actions: { onToggle: onToggleRule, togglingIds, onEdit: (rule: AlertRule) => void form.openEdit(rule), onDelete: setDeleteTargetId, isDeleting },
  };

  return (
    <>
      {form.panel}
      {targetNotice}
      {channelNotice}
      {errorBanner}
      <RulesToolbar filters={filters} />
      {view === 'card' ? <RulesCards {...listProps} /> : <RulesTable {...listProps} />}

      <DeleteRuleDialog
        rule={deleteTargetId === null ? null : rules.find(r => r.id === deleteTargetId) ?? { name: deleteTargetId }}
        onClose={() => setDeleteTargetId(null)}
        onConfirm={handleDeleteConfirm}
        isProcessing={isDeleting}
      />
    </>
  );
}
