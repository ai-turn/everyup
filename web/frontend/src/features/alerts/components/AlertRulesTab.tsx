import { Tooltip } from '../../../components/common/Tooltip';
import { useState, useEffect, useMemo } from 'react';
import { toast } from 'react-hot-toast';
import { getErrorMessage } from '../../../utils/errors';
import { Button, IconButton, EmptyState, ConfirmDialog, Toggle, FilterChips, SearchInput, ListToolbar, Select, FOLD_ABOVE, HIDE_BELOW } from '../../../components/common';
import { api, type AlertRule, type NotificationChannel } from '../../../services/api';
import { alertTargetName, categoryChipOptions, categoryLabel, compactTrigger, evaluationSummary, ruleCategory, SEVERITY_ORDER, targetLabel, useTargetNames, type CategoryKey } from '../ruleDisplay';
import { RuleTargetName } from './RuleTargetName';
import { ChannelAvatars } from './ChannelAvatars';
import { LoadErrorBanner } from '../../../components/common';
import { AlertRuleForm, type AlertRuleFormInitial } from './AlertRuleForm';
import { FormSidePanel } from './FormSidePanel';
import { FormActions } from './FormLayout';
import { SeverityBadge } from './SeverityBadge';
import { formatDistanceToNow } from 'date-fns';
import { ko } from 'date-fns/locale';
import { alertTargetInitial, matchesAlertTarget, type AlertTarget } from '../alertTarget';
import { useListView } from '../../../hooks/useListView';
import { Funnel, ListChecks, LoaderCircle, Lock, Pencil, Trash2 } from 'lucide-react';

type SortKey = 'severity' | 'name' | 'target' | 'category';
type SortDir = 'asc' | 'desc';

/** 상단 `추가`나 URL(`new=metric`)이 규칙 폼을 열 때 보내는 요청. 탭이 받아 폼을 연 뒤 onAddRequestHandled로 비운다. */
export interface RuleAddRequest { initial?: AlertRuleFormInitial }

interface AlertRulesTabProps {
  /** 규칙·채널은 AlertsPage 한 곳이 갖는다 — 탭 숫자와 목록이 같은 값을 본다(A-14). */
  rules: AlertRule[];
  channels: NotificationChannel[];
  rulesLoading: boolean;
  rulesError: string | null;
  onReloadRules: () => void;
  onToggleRule: (id: string) => void;
  togglingIds: Set<string>;
  addRequest?: RuleAddRequest | null;
  onAddRequestHandled?: () => void;
  target?: AlertTarget | null;
  onClearTarget?: () => void;
}

export function AlertRulesTab({ rules, channels, rulesLoading, rulesError, onReloadRules, onToggleRule, togglingIds, addRequest, onAddRequestHandled, target, onClearTarget }: AlertRulesTabProps) {
  const { view } = useListView();
  const names = useTargetNames();
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  // Rule form — right slide-over panel
  const [formOpen, setFormOpen] = useState(false);
  const [formRule, setFormRule] = useState<AlertRule | undefined>(undefined);
  const [formInitial, setFormInitial] = useState<AlertRuleFormInitial | undefined>(undefined);
  const [formLoading, setFormLoading] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Filters
  const [categoryFilter, setCategoryFilter] = useState<Exclude<CategoryKey, 'all'> | null>(null);
  const [severityFilter, setSeverityFilter] = useState<'all' | 'critical' | 'warning' | 'info'>('all');
  const [enabledFilter, setEnabledFilter] = useState<'all' | 'on' | 'off'>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Sort
  const [sortKey, setSortKey] = useState<SortKey>('severity');
  const [sortDir, setSortDir] = useState<SortDir>('asc');

  // 요청을 비워 두면 탭을 다시 열 때 폼이 또 열리지 않는다.
  useEffect(() => {
    if (!addRequest) return;
    onAddRequestHandled?.();
    handleAddRule(addRequest.initial);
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

  const closeForm = () => { setFormOpen(false); setFormRule(undefined); };
  const onFormSuccess = () => { closeForm(); onReloadRules(); };

  // 대상 필터가 걸린 목록에서 추가하면 그 대상을 폼에 채운다(A-09).
  const handleAddRule = (initial?: AlertRuleFormInitial) => {
    setFormRule(undefined);
    setFormInitial({ ...alertTargetInitial(target ?? null), ...initial });
    setFormLoading(false);
    setFormOpen(true);
  };

  // Edit fetches the full rule (list rows may omit channelIds) — same as the old page.
  const handleEdit = async (rule: AlertRule) => {
    setFormRule(undefined);
    setFormOpen(true);
    setFormLoading(true);
    try {
      setFormRule(await api.getAlertRuleById(rule.id));
    } catch (error) {
      toast.error(getErrorMessage(error));
      closeForm();
    } finally {
      setFormLoading(false);
    }
  };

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

  const selectedTargetLabel = target ? alertTargetName(target, names) : null;
  const targetNotice = selectedTargetLabel && (
    <div className="flex items-center gap-2 rounded-xl border border-border bg-surface px-3 py-2 type-control text-text" role="status">
      <Funnel className="text-text" />
      <span className="min-w-0 flex-1 truncate">대상: {selectedTargetLabel}</span>
      {onClearTarget && <Button variant="ghost" size="sm" onClick={onClearTarget}>대상 해제</Button>}
    </div>
  );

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

  // Inline expanding form — reuses AlertRuleForm; submit button lives here and
  // targets the form via form="alert-rule-form" (same wiring as the old page).
  const formActions = (
    <FormActions formId="alert-rule-form" isEdit={!!formRule} isSubmitting={isSubmitting} disabled={formLoading} onCancel={closeForm} />
  );

  const formPanel = (
    <FormSidePanel
      open={formOpen}
      title={formRule
        ? '알림 규칙 수정'
        : '새 알림 규칙'}
      onClose={closeForm}
      footer={formActions}
    >
      {formLoading ? (
        <div className="flex min-h-40 items-center justify-center">
          <LoaderCircle size={20} className="text-text animate-spin" />
        </div>
      ) : (
        <AlertRuleForm
          rule={formRule}
          initial={formInitial}
          channels={channels}
          onSuccess={onFormSuccess}
          onCancel={closeForm}
          onSubmittingChange={setIsSubmitting}
        />
      )}
    </FormSidePanel>
  );

  if (rulesLoading) {
    return (
      <div className="p-8 text-center text-text-muted">
        <LoaderCircle size={20} className="text-text animate-spin mx-auto mb-2 block" />
        로딩 중…
      </div>
    );
  }

  const errorBanner = rulesError && <LoadErrorBanner title="알림 규칙을 불러오지 못했습니다" message={rulesError} onRetry={onReloadRules} />;

  // 조회에 실패했으면 빈 상태 대신 배너만 보인다 — "규칙이 없다"고 말하지 않는다.
  if (rules.length === 0) {
    return (
      <>
        {formPanel}
        {targetNotice}
        {errorBanner}
        {!rulesError && <EmptyState
          icon={ListChecks}
          title="구성된 알림 규칙이 없습니다"
          action={{ label: '추가', onClick: () => handleAddRule() }}
        />}
      </>
    );
  }

  return (
    <>
      {formPanel}
      {targetNotice}
      {errorBanner}
      {/* 검색 → 심각도·활성 선택 → 유형 칩. 칩이 가장 넓어 줄이 넘치면 칩 묶음이 통째로 다음 줄로 간다(선택 하나만 떨어지지 않게). */}
      <ListToolbar search={
        <SearchInput
          value={searchQuery}
          onChange={e => setSearchQuery(e.target.value)}
          onClear={() => setSearchQuery('')}
          resultCount={filteredRules.length}
          shortcut
          aria-label="규칙 이름 또는 대상 검색"
          placeholder="규칙 이름 · 대상 검색"
        />
      }>
        <Select
          aria-label="전체 심각도"
          value={severityFilter}
          onChange={e => setSeverityFilter(e.target.value as typeof severityFilter)}
          wrapperClassName="w-36"
        >
          <option value="all">전체 심각도</option>
          <option value="critical">심각</option>
          <option value="warning">경고</option>
          <option value="info">정보</option>
        </Select>

        <Select
          aria-label="전체 상태"
          value={enabledFilter}
          onChange={e => setEnabledFilter(e.target.value as typeof enabledFilter)}
          wrapperClassName="w-36"
        >
          <option value="all">전체 상태</option>
          <option value="on">활성</option>
          <option value="off">비활성</option>
        </Select>

        <FilterChips ariaLabel="유형으로 거르기" value={categoryFilter} onChange={setCategoryFilter} options={categoryChipOptions(scopedRules)} />
      </ListToolbar>

      {/* Table */}
      {view === 'card' ? <div className="space-y-label">
        <div className="flex flex-wrap gap-2" role="group" aria-label="규칙 정렬">{([{ key: 'name', label: '이름' }, { key: 'severity', label: '심각도' }, { key: 'target', label: '대상' }] as const).map(({ key, label }) => <Button key={key} variant={sortKey === key ? 'secondary' : 'ghost'} size="sm" aria-pressed={sortKey === key} onClick={() => onSort(key)}>{label}{sortKey === key ? sortDir === 'asc' ? ' ↑' : ' ↓' : ''}</Button>)}</div>
        {filteredRules.length === 0 ? <p className="p-5 type-body text-text-muted">조건에 맞는 규칙이 없습니다 <Button variant="ghost" size="sm" onClick={clearFilters}>필터 초기화</Button></p> :
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{filteredRules.map(rule => <article key={rule.id} aria-label={rule.name} className="min-w-0 rounded-xl border border-border bg-surface p-4">
            <div className="flex items-start justify-between gap-3"><div className="min-w-0"><h2 className="truncate type-card-title">{rule.name}</h2><p className="mt-1 type-caption text-text-muted">{rule.isSystem ? '시스템 기본 규칙 · 삭제 불가' : categoryLabel(ruleCategory(rule))}</p></div><SeverityBadge severity={rule.severity} /></div>
            <p className="mt-4 break-words type-body text-text"><RuleTargetName rule={rule} names={names} /></p><Tooltip content={evaluationSummary(rule)} focusable><p className="mt-2 break-words type-body text-text-muted">{compactTrigger(rule)}</p></Tooltip>
            <div className="mt-3 space-y-label"><ChannelAvatars rule={rule} channels={channels} /><p className="type-caption text-text-muted">최근 발동 {rule.lastTriggeredAt ? formatDistanceToNow(new Date(rule.lastTriggeredAt), { addSuffix: true, locale: ko }) : '없음'}</p></div>
            <div className="mt-4 flex items-center justify-end gap-2"><Toggle checked={rule.isEnabled} onChange={() => onToggleRule(rule.id)} disabled={togglingIds.has(rule.id)} ariaLabel={rule.name} /><IconButton icon={Pencil} label="수정" tone="quiet" onClick={() => handleEdit(rule)} /><IconButton icon={Trash2} label={rule.isSystem ? '시스템 규칙은 삭제할 수 없습니다' : '삭제'} tone="danger" aria-disabled={rule.isSystem || undefined} disabled={isDeleting} onClick={() => { if (!rule.isSystem) setDeleteTargetId(rule.id); }} /></div>
          </article>)}</div>}
      </div> : (
        // 열 역할(DESIGN.md §4.5): 규칙·대상·발생 조건은 남는 폭을 나누는 글자 열, 나머지는 고정 열이다. 가로 스크롤 없이 목록 폭에 맞고,
        // 좁아지면 최근 발동(@5xl) → 채널(@4xl) → 발생 조건(@3xl) 순서로 숨는다. 숨긴 최근 발동·발생 조건은 규칙·대상 아래 줄로 접는다.
        // 예전에는 min-w-[1180px] + 가로 스크롤이라 1280px 화면에서도 작업 열이 잘렸다.
        <div className="@container table-bleed">
          <table aria-label="알림 규칙 그리드" className="w-full table-fixed type-control">
            <thead>
              <tr className="border-b border-border">
                <SortableTH label="규칙" active={sortKey === 'name'} dir={sortDir} onClick={() => onSort('name')} />
                <SortableTH className="w-20" label="심각도" active={sortKey === 'severity'} dir={sortDir} onClick={() => onSort('severity')} />
                <SortableTH label="대상" active={sortKey === 'target'} dir={sortDir} onClick={() => onSort('target')} />
                <th className={`${HIDE_BELOW['@3xl']} px-4 py-3 text-left type-label-sm text-text-muted`}>
                  발생 조건
                </th>
                <th className={`${HIDE_BELOW['@4xl']} w-28 px-4 py-3 text-left type-label-sm text-text-muted`}>
                  채널
                </th>
                <th className={`${HIDE_BELOW['@5xl']} w-28 px-4 py-3 text-left type-label-sm text-text-muted`}>
                  최근 발동
                </th>
                <th className="w-36 px-4 py-3 text-right type-label-sm text-text-muted">
                  작업
                </th>
              </tr>
            </thead>
            <tbody>
              {filteredRules.length === 0 ? (
                <tr>
                  <td colSpan={7} className="p-10 text-center type-control text-text-muted">
                    조건에 맞는 규칙이 없습니다{' · '}
                    <Button variant="ghost" size="sm" onClick={clearFilters}>필터 초기화</Button>
                  </td>
                </tr>
              ) : (
                filteredRules.map(rule => {
                  const cat = ruleCategory(rule);
                  return (
                    <tr
                      key={rule.id}
                      className={`transition-colors hover:bg-surface-hover ${!rule.isEnabled ? 'bg-surface-hover' : ''}`}
                    >
                      <td className="px-4 cell align-middle">
                        <div className="flex min-w-0 items-center gap-2">
                          <span className={`truncate font-medium ${rule.isEnabled ? 'text-text' : 'text-text-muted'}`}>
                            {rule.name}
                          </span>
                          {rule.isSystem && (
                            <Lock className="text-text-faint" />
                          )}
                        </div>
                        <Tooltip content={rule.isSystem ? '시스템 기본 규칙 · 삭제 불가, 채널만 변경 가능' : undefined}><p className="truncate type-caption text-text-faint">
                          {rule.isSystem
                            ? '시스템 기본 규칙 · 삭제 불가, 채널만 변경 가능'
                            : categoryLabel(cat)}
                          {rule.lastTriggeredAt && <span className={FOLD_ABOVE['@5xl']}>{` · ${formatDistanceToNow(new Date(rule.lastTriggeredAt), { addSuffix: true, locale: ko })} 발동`}</span>}
                        </p></Tooltip>
                      </td>
                      <td className="px-4 cell align-middle">
                        <SeverityBadge severity={rule.severity} />
                      </td>
                      <td className="px-4 cell align-middle">
                        {/* 잘린 이름을 마우스로 볼 수 있게만 한다. 글자는 DOM에 있어 낭독되므로 Tab 정지점을 만들지 않는다(A-15). */}
                        {/* 대상은 분류라 칩이 아니라 맨 텍스트다(§5.3 칩은 상태 전용). */}
                        <Tooltip content={targetLabel(rule, names)}><span
                          className="block max-w-full truncate type-control text-text"
                        >
                          <RuleTargetName rule={rule} names={names} stacked />
                        </span></Tooltip>
                        <p className={`${FOLD_ABOVE['@3xl']} truncate type-caption text-text-muted`}>{compactTrigger(rule)}</p>
                      </td>
                      <td className={`${HIDE_BELOW['@3xl']} px-4 cell align-middle type-control`}>
                        <Tooltip content={evaluationSummary(rule)} focusable><p className="truncate text-text">
                          {compactTrigger(rule)}
                        </p></Tooltip>
                      </td>
                      <td className={`${HIDE_BELOW['@4xl']} px-4 cell align-middle`}>
                        <ChannelAvatars rule={rule} channels={channels} />
                      </td>
                      <td className={`${HIDE_BELOW['@5xl']} px-4 cell align-middle type-control text-text-muted whitespace-nowrap`}>
                        {rule.lastTriggeredAt
                          ? formatDistanceToNow(new Date(rule.lastTriggeredAt), { addSuffix: true, locale: ko })
                          : <span className="text-text-faint">-</span>}
                      </td>
                      <td className="px-4 py-2 text-right align-middle whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1">
                          <Toggle
                            checked={rule.isEnabled}
                            onChange={() => onToggleRule(rule.id)}
                            disabled={togglingIds.has(rule.id)}
                            title={rule.isEnabled ? '비활성화' : '활성화'}
                            ariaLabel={rule.name}
                          />
                          <IconButton icon={Pencil} label="수정" tone="quiet" size="sm" onClick={() => handleEdit(rule)} />
                          <IconButton
                            icon={Trash2}
                            label={rule.isSystem ? '시스템 규칙은 삭제할 수 없습니다' : '삭제'}
                            size="sm"
                            tone="danger"
                            // 시스템 규칙은 aria-disabled — 키보드로도 삭제 불가 이유를 확인한다.
                            aria-disabled={rule.isSystem || undefined}
                            disabled={isDeleting}
                            onClick={() => { if (!rule.isSystem) setDeleteTargetId(rule.id); }}
                          />
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      )}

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

function SortableTH({ label, active, dir, onClick, className = '' }: { label: string; active: boolean; dir: SortDir; onClick: () => void; className?: string }) {
  return (
    <th
      aria-sort={active ? (dir === 'desc' ? 'descending' : 'ascending') : 'none'}
      className={`select-none px-4 py-3 text-left type-label-sm text-text-muted ${className}`}
    >
      <button
        type="button"
        onClick={onClick}
        className={`relative inline-flex cursor-pointer items-center gap-1 before:absolute before:-inset-x-1 before:-inset-y-3 before:content-[''] ${active ? 'text-text' : ''}`}
      >
        {label}
        <span className={active ? undefined : 'text-text-faint'}>{active && dir === 'desc' ? '↓' : '↑'}</span>
      </button>
    </th>
  );
}
