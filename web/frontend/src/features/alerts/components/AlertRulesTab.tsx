import { useState, useEffect, useMemo } from 'react';
import { toast } from 'react-hot-toast';
import { getErrorMessage } from '../../../utils/errors';
import { Button, EmptyState, ConfirmDialog, FilterChips, SearchInput, ListToolbar, Select, LoadErrorBanner } from '../../../components/common';
import { api, type AlertRule, type NotificationChannel } from '../../../services/api';
import { alertTargetName, categoryChipOptions, ruleCategory, SEVERITY_ORDER, targetLabel, useTargetNames, type CategoryKey, type TargetNames } from '../ruleDisplay';
import type { AlertRuleFormInitial } from './AlertRuleForm';
import { useRuleFormPanel } from './RuleFormPanel';
import { RulesCards, RulesTable, type SortDir, type SortKey } from './AlertRulesList';
import { matchesAlertTarget, type AlertTarget } from '../alertTarget';
import { useListView } from '../../../hooks/useListView';
import { BellOff, Funnel, ListChecks, LoaderCircle } from 'lucide-react';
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

/** 검색·심각도·활성·유형 필터와 정렬. 유형 칩의 개수는 유형 선택을 뺀 나머지 필터를 따른다. */
function useRuleFilters(rules: AlertRule[], names: TargetNames, target?: AlertTarget | null) {
  const [categoryFilter, setCategoryFilter] = useState<Exclude<CategoryKey, 'all'> | null>(null);
  const [severityFilter, setSeverityFilter] = useState<SeverityFilter>('all');
  const [enabledFilter, setEnabledFilter] = useState<EnabledFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortKey, setSortKey] = useState<SortKey>('severity');
  const [sortDir, setSortDir] = useState<SortDir>('asc');

  // 유형 칩의 개수는 다른 필터(대상, 심각도, 활성, 검색)를 따르고 유형 선택은 따르지 않는다(서버 목록의 상태 칩과 같다).
  const scopedRules = useMemo(() => rules.filter(r => {
      if (target && !matchesAlertTarget(r, target)) return false;
      if (severityFilter !== 'all' && r.severity !== severityFilter) return false;
      if (enabledFilter !== 'all' && (enabledFilter === 'on' ? !r.isEnabled : r.isEnabled)) return false;
      if (searchQuery) {
        const q = searchQuery.toLowerCase();
        const target = targetLabel(r, names).toLowerCase();
        if (!r.name.toLowerCase().includes(q) && !target.includes(q)) return false;
      }
      return true;
    }), [rules, severityFilter, enabledFilter, searchQuery, names, target]);

  const filteredRules = useMemo(() => {
    const filtered = categoryFilter ? scopedRules.filter(r => ruleCategory(r) === categoryFilter) : [...scopedRules];
    return filtered.sort((a, b) => {
      let v = 0;
      if (sortKey === 'severity') v = SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity];
      else if (sortKey === 'name') v = a.name.localeCompare(b.name);
      else if (sortKey === 'target') v = targetLabel(a, names).localeCompare(targetLabel(b, names));
      else if (sortKey === 'category') v = ruleCategory(a).localeCompare(ruleCategory(b));
      return sortDir === 'asc' ? v : -v;
    });
  }, [scopedRules, categoryFilter, sortKey, sortDir, names]);

  const onSort = (key: SortKey) => {
    if (sortKey === key) setSortDir(sortDir === 'asc' ? 'desc' : 'asc');
    else { setSortKey(key); setSortDir('asc'); }
  };

  const clearFilters = () => {
    setCategoryFilter(null);
    setSeverityFilter('all');
    setEnabledFilter('all');
    setSearchQuery('');
  };

  return {
    categoryFilter, setCategoryFilter, severityFilter, setSeverityFilter, enabledFilter, setEnabledFilter, searchQuery, setSearchQuery,
    sortKey, sortDir, onSort, clearFilters, scopedRules, filteredRules,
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
      <AdminOnly><Button size="sm" variant="secondary" onClick={onAddChannel}>채널 추가</Button></AdminOnly>
    </div>
  );
}

// 검색 → 심각도·활성 선택, 그 아래 줄에 유형 칩. 칩을 같은 줄에 두면 넘칠 때 선택 상자 아래 가운데쯤에 떠 있었다(L11).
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
          aria-label="전체 심각도"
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
          aria-label="전체 상태"
          value={filters.enabledFilter}
          onChange={e => filters.setEnabledFilter(e.target.value as EnabledFilter)}
          wrapperClassName="w-36"
        >
          <option value="all">전체 상태</option>
          <option value="on">활성</option>
          <option value="off">비활성</option>
        </Select>
      </ListToolbar>
      <FilterChips ariaLabel="유형 필터" value={filters.categoryFilter} onChange={filters.setCategoryFilter} options={categoryChipOptions(filters.scopedRules)} />
    </div>
  );
}

export function AlertRulesTab({ rules, channels, rulesLoading, rulesError, onReloadRules, channelsLoading, channelsError, onRetryChannels, onAddChannel, onToggleRule, togglingIds, addRequest, onAddRequestHandled, target, onClearTarget }: AlertRulesTabProps) {
  const { view } = useListView();
  const names = useTargetNames();
  const filters = useRuleFilters(rules, names, target);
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
      toast.success('규칙이 삭제되었습니다');
      setDeleteTargetId(null);
      onReloadRules();
    } catch (error) {
      toast.error(getErrorMessage(error));
    } finally {
      setIsDeleting(false);
    }
  };

  const selectedTargetLabel = target ? alertTargetName(target, names) : null;
  const targetNotice = selectedTargetLabel && (
    <div className="flex items-center gap-2 rounded-xl border border-border bg-surface px-3 py-2 type-control text-text" role="status">
      <Funnel className="text-text" />
      <span className="min-w-0 flex-1 truncate">대상: {selectedTargetLabel}</span>
      {onClearTarget && <Button variant="ghost" size="sm" onClick={onClearTarget}>대상 해제</Button>}
    </div>
  );

  if (rulesLoading) {
    return (
      <div className="p-8 text-center text-text-muted">
        <LoaderCircle size={20} className="text-text animate-spin mx-auto mb-2 block" />
        로딩 중…
      </div>
    );
  }

  // 채널 조회 실패도 이 탭에서 알린다 — 채널 칸이 비어 보이는 이유다(H5).
  const errorBanner = <>
    {rulesError && <LoadErrorBanner title="알림 규칙을 불러오지 못했습니다" message={rulesError} onRetry={onReloadRules} />}
    {channelsError && <LoadErrorBanner title="알림 채널을 불러오지 못했습니다" message={channelsError} onRetry={onRetryChannels} retryLabel="채널 다시 시도" />}
    {!channelsLoading && !channelsError && channels.length === 0 && <NoChannelsNotice onAddChannel={onAddChannel} />}
  </>;

  // 조회에 실패했으면 빈 상태 대신 배너만 보인다 — "규칙이 없다"고 말하지 않는다.
  if (rules.length === 0) {
    return (
      <>
        {form.panel}
        {targetNotice}
        {errorBanner}
        {!rulesError && <EmptyState
          icon={ListChecks}
          title="구성된 알림 규칙이 없습니다"
          action={isAdmin ? { label: '규칙 추가', onClick: () => form.openAdd() } : undefined}
        />}
      </>
    );
  }

  const listProps = {
    rules: filters.filteredRules, channels, channelsFailed: !!channelsError, names,
    sortKey: filters.sortKey, sortDir: filters.sortDir, onSort: filters.onSort, onClearFilters: filters.clearFilters,
    actions: { onToggle: onToggleRule, togglingIds, onEdit: (rule: AlertRule) => void form.openEdit(rule), onDelete: setDeleteTargetId, isDeleting },
  };

  return (
    <>
      {form.panel}
      {targetNotice}
      {errorBanner}
      <RulesToolbar filters={filters} />
      {view === 'card' ? <RulesCards {...listProps} /> : <RulesTable {...listProps} />}

      <ConfirmDialog
        isOpen={!!deleteTargetId}
        onClose={() => setDeleteTargetId(null)}
        onConfirm={handleDeleteConfirm}
        title="알림 규칙 삭제"
        message={`"${rules.find(r => r.id === deleteTargetId)?.name ?? deleteTargetId}" 규칙을 삭제하시겠습니까?`}
        description="이 작업은 되돌릴 수 없습니다."
        variant="danger"
        isProcessing={isDeleting}
      />
    </>
  );
}
