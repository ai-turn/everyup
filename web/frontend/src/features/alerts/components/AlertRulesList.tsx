import { formatDistanceToNow } from 'date-fns';
import { ko } from 'date-fns/locale';
import { Lock, Pencil, Trash2 } from 'lucide-react';
import { Tooltip } from '../../../components/common/Tooltip';
import { Button, IconButton, Toggle, FOLD_ABOVE, HIDE_BELOW } from '../../../components/common';
import { ViewerLock } from '../../../components/common/ViewerLock';
import { AdminOnly } from '../../../contexts/AuthContext';
import type { AlertRule, NotificationChannel } from '../../../services/api';
import { categoryLabel, compactTrigger, evaluationSummary, ruleCategory, targetLabel, type TargetNames } from '../ruleDisplay';
import { RuleTargetName } from './RuleTargetName';
import { ChannelAvatars } from './ChannelAvatars';
import { SeverityBadge } from './SeverityBadge';

export type SortKey = 'severity' | 'name' | 'target' | 'category';
export type SortDir = 'asc' | 'desc';

/** 행마다 붙는 켜기·수정·삭제. 표와 카드가 같은 동작을 쓴다. */
export interface RuleRowActions {
  onToggle: (id: string) => void;
  togglingIds: Set<string>;
  onEdit: (rule: AlertRule) => void;
  onDelete: (id: string) => void;
  isDeleting: boolean;
}

interface RulesListProps {
  rules: AlertRule[];
  channels: NotificationChannel[];
  /** 채널 조회 실패 — 채널 칸에 `확인 불가`를 쓴다. */
  channelsFailed?: boolean;
  names: TargetNames;
  sortKey: SortKey;
  sortDir: SortDir;
  onSort: (key: SortKey) => void;
  onClearFilters: () => void;
  actions: RuleRowActions;
}

const lastTriggered = (at: string) => formatDistanceToNow(new Date(at), { addSuffix: true, locale: ko });

/** 표는 toggle에 title을 달고 아이콘 버튼을 작게 쓴다. 카드는 기본 크기다. 읽기 전용 계정에게는 스위치만 꺼진 채 남고 수정·삭제는 없다(DESIGN §4.11). */
function RuleActions({ rule, actions, compact }: { rule: AlertRule; actions: RuleRowActions; compact?: boolean }) {
  return (
    <>
      <ViewerLock><Toggle
        checked={rule.isEnabled}
        onChange={() => actions.onToggle(rule.id)}
        disabled={actions.togglingIds.has(rule.id)}
        title={compact ? (rule.isEnabled ? '비활성화' : '활성화') : undefined}
        ariaLabel={rule.name}
      /></ViewerLock>
      <AdminOnly><IconButton icon={Pencil} label="수정" tone="quiet" size={compact ? 'sm' : undefined} onClick={() => actions.onEdit(rule)} />
      <IconButton
        icon={Trash2}
        label={rule.isSystem ? '시스템 규칙은 삭제할 수 없습니다' : '삭제'}
        size={compact ? 'sm' : undefined}
        tone="danger"
        // 시스템 규칙은 aria-disabled — 키보드로도 삭제 불가 이유를 확인한다.
        // 삭제 중에도 aria-disabled라 확인 창이 닫히며 돌아온 포커스가 이 버튼에 남는다. IconButton이 클릭을 무시한다.
        aria-disabled={rule.isSystem || actions.isDeleting || undefined}
        onClick={() => actions.onDelete(rule.id)}
      /></AdminOnly>
    </>
  );
}

const CARD_SORTS = [{ key: 'name', label: '이름' }, { key: 'severity', label: '심각도' }, { key: 'target', label: '대상' }] as const;

export function RulesCards({ rules, channels, channelsFailed, names, sortKey, sortDir, onSort, onClearFilters, actions }: RulesListProps) {
  return <div className="space-y-label">
    <div className="flex flex-wrap gap-2" role="group" aria-label="규칙 정렬">{CARD_SORTS.map(({ key, label }) => <Button key={key} variant={sortKey === key ? 'secondary' : 'ghost'} size="sm" aria-pressed={sortKey === key} onClick={() => onSort(key)}>{label}{sortKey === key ? sortDir === 'asc' ? ' ↑' : ' ↓' : ''}</Button>)}</div>
    {rules.length === 0 ? <p className="p-5 type-body text-text-muted">조건에 맞는 규칙이 없습니다 <Button variant="ghost" size="sm" onClick={onClearFilters}>필터 해제</Button></p> :
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{rules.map(rule => <article key={rule.id} aria-label={rule.name} className="min-w-0 rounded-xl border border-border bg-surface p-4">
        <div className="flex items-start justify-between gap-3"><div className="min-w-0"><h2 className="truncate type-card-title">{rule.name}</h2><p className="mt-1 type-caption text-text-muted">{rule.isSystem ? '시스템 기본 규칙 · 삭제 불가' : categoryLabel(ruleCategory(rule))}</p></div><SeverityBadge severity={rule.severity} /></div>
        <p className="mt-4 break-words type-body text-text"><RuleTargetName rule={rule} names={names} /></p><Tooltip content={evaluationSummary(rule)} focusable><p className="mt-2 break-words type-body text-text-muted">{compactTrigger(rule)}</p></Tooltip>
        <div className="mt-3 space-y-label"><ChannelAvatars rule={rule} channels={channels} failed={channelsFailed} /><p className="type-caption text-text-muted">최근 발동 {rule.lastTriggeredAt ? lastTriggered(rule.lastTriggeredAt) : '없음'}</p></div>
        <div className="mt-4 flex items-center justify-end gap-2"><RuleActions rule={rule} actions={actions} /></div>
      </article>)}</div>}
  </div>;
}

// 열 역할(DESIGN.md §4.5): 규칙·대상·발생 조건은 남는 폭을 나누는 글자 열, 나머지는 고정 열이다. 가로 스크롤 없이 목록 폭에 맞고,
// 좁아지면 최근 발동(@5xl) → 채널(@4xl) → 발생 조건(@3xl) 순서로 숨는다. 숨긴 최근 발동·발생 조건은 규칙·대상 아래 줄로 접는다.
// 예전에는 min-w-[1180px] + 가로 스크롤이라 1280px 화면에서도 작업 열이 잘렸다.
export function RulesTable({ rules, channels, channelsFailed, names, sortKey, sortDir, onSort, onClearFilters, actions }: RulesListProps) {
  return (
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
          {rules.length === 0 ? (
            <tr>
              <td colSpan={7} className="p-10 text-center type-control text-text-muted">
                조건에 맞는 규칙이 없습니다{' · '}
                <Button variant="ghost" size="sm" onClick={onClearFilters}>필터 해제</Button>
              </td>
            </tr>
          ) : rules.map(rule => <RuleRow key={rule.id} rule={rule} channels={channels} channelsFailed={channelsFailed} names={names} actions={actions} />)}
        </tbody>
      </table>
    </div>
  );
}

function RuleRow({ rule, channels, channelsFailed, names, actions }: { rule: AlertRule; channels: NotificationChannel[]; channelsFailed?: boolean; names: TargetNames; actions: RuleRowActions }) {
  return (
    <tr className={`transition-colors hover:bg-surface-hover ${!rule.isEnabled ? 'bg-surface-hover' : ''}`}>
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
            : categoryLabel(ruleCategory(rule))}
          {rule.lastTriggeredAt && <span className={FOLD_ABOVE['@5xl']}>{` · ${lastTriggered(rule.lastTriggeredAt)} 발동`}</span>}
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
        <ChannelAvatars rule={rule} channels={channels} failed={channelsFailed} />
      </td>
      <td className={`${HIDE_BELOW['@5xl']} px-4 cell align-middle type-control tabular-nums text-text-muted whitespace-nowrap`}>
        {rule.lastTriggeredAt
          ? lastTriggered(rule.lastTriggeredAt)
          : <span className="text-text-faint">-</span>}
      </td>
      <td className="px-4 py-2 text-right align-middle whitespace-nowrap">
        <div className="inline-flex items-center justify-end gap-1">
          <RuleActions rule={rule} actions={actions} compact />
        </div>
      </td>
    </tr>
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
