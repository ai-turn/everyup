import { ArrowDown, ArrowUp, Funnel, Lock, Pencil, Trash2, X } from 'lucide-react';
import { formatAgo } from '../../../utils/incidentFormat';
import { Tooltip } from '../../../components/common/Tooltip';
import { Button, EmptyState, IconButton, NoValue, StatusLight, Toggle, FOLD_ABOVE, HIDE_BELOW } from '../../../components/common';
import { STATUS_TEXT } from '../../../components/common/statusTone';
import { elapsedSince, incidentTone } from '../../incidents/ackText';
import { CELL_SECONDARY } from '../../../components/common/tableColumns';
import { ViewerLock } from '../../../components/common/ViewerLock';
import { AdminOnly, useIsAdmin } from '../../../contexts/AuthContext';
import type { AlertRule, NotificationChannel } from '../../../services/api';
import { categoryLabel, compactTrigger, evaluationSummary, ruleCategory, SYSTEM_RULE_HINT, type TargetNames } from '../ruleDisplay';
import { RuleTargetLink } from './RuleTargetName';
import { ChannelAvatars } from './ChannelAvatars';
import { SeverityBadge } from './SeverityBadge';
import { HEAD_CELL, HEAD_CELL_END } from '../../../components/common/tableColumns';

export type SortKey = 'firing' | 'severity' | 'name' | 'target' | 'category';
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

const lastTriggered = (at: string) => formatAgo(at);

/**
 * 발동 칸(DESIGN.md §4.5 알림 규칙 표): 지금 발동 중이면 상태 모양 + `발동 중`과 그 아래 `12분째`(모양은 규칙 심각도: 경고는 `확인 필요` 세모),
 * 아니면 흐린 `45분 전`, 발동한 적 없으면 `-`. inline은 좁은 표의 규칙 아래 줄·카드처럼 한 줄에 둔다.
 */
export function RuleFiring({ rule, inline = false }: { rule: AlertRule; inline?: boolean }) {
  if (rule.firingSince && rule.isEnabled) {
    const tone = incidentTone({ severity: rule.severity }).tone;
    return <span className={inline ? 'inline-flex items-center gap-2' : 'block'}>
      <StatusLight tone={tone} label="발동 중" />
      <span className={`${inline ? '' : 'block mt-intra type-caption-stack'} tabular-nums ${STATUS_TEXT[tone]}`}>{elapsedSince(rule.firingSince)}</span>
    </span>;
  }
  if (rule.lastTriggeredAt) return <span className="tabular-nums text-text-muted">{inline ? `${lastTriggered(rule.lastTriggeredAt)} 발동` : lastTriggered(rule.lastTriggeredAt)}</span>;
  return inline ? <span className="text-text-muted">발동한 적 없음</span> : <NoValue reason="발동한 적 없음" className="text-text-faint" />;
}

/**
 * 켜짐 스위치. 켜짐은 규칙의 상태라 이름 바로 옆에 둔다: 표는 규칙 다음 `켜짐` 열, 카드는 제목 줄(채널 목록과 같은 자리, DESIGN §4.5).
 * 읽기 전용 계정에게는 꺼진 채 켜짐·꺼짐을 보인다(DESIGN §4.11).
 */
function RuleToggle({ rule, actions }: { rule: AlertRule; actions: RuleRowActions }) {
  return <ViewerLock><Toggle
    checked={rule.isEnabled}
    onChange={() => actions.onToggle(rule.id)}
    busy={actions.togglingIds.has(rule.id)}
    title={rule.isEnabled ? '끄기' : '켜기'}
    ariaLabel={rule.name}
  /></ViewerLock>;
}

/**
 * 수정·삭제. 표와 카드 모두 작은 버튼(32px)이다: 카드에서 32px와 40px이 한 줄에 섞였다(alerts#59).
 * 버튼 이름에 규칙 이름을 넣는다: 목록의 `수정`·`삭제`가 수십 개 같은 이름으로 읽혔다(alerts#49).
 * 읽기 전용 계정에게는 없다(서버가 거절한다). 표의 `작업` 열도 함께 없앤다.
 */
function RuleActions({ rule, actions }: { rule: AlertRule; actions: RuleRowActions }) {
  return (
    <>
      <IconButton icon={Pencil} label={`${rule.name} 수정`} tone="quiet" size="sm" onClick={() => actions.onEdit(rule)} />
      <IconButton
        icon={Trash2}
        label={rule.isSystem ? '시스템 규칙은 삭제할 수 없습니다' : `${rule.name} 삭제`}
        size="sm"
        tone="danger"
        // 시스템 규칙은 aria-disabled — 키보드로도 삭제 불가 이유를 확인한다.
        // 삭제 중에도 aria-disabled라 확인 창이 닫히며 돌아온 포커스가 이 버튼에 남는다. IconButton이 클릭을 무시한다.
        aria-disabled={rule.isSystem || actions.isDeleting || undefined}
        onClick={() => actions.onDelete(rule.id)}
      />
    </>
  );
}

/** 걸러서 비었을 때. 무엇이 걸렸는지 말하고 바로 풀 수 있게 한다(DESIGN §2.7 `필터 해제`). */
function FilteredEmpty({ onClearFilters }: { onClearFilters: () => void }) {
  return <EmptyState icon={Funnel} title="조건에 맞는 규칙이 없습니다" headingLevel="h2" action={{ label: '필터 해제', icon: X, onClick: onClearFilters }} />;
}

const CARD_SORTS = [{ key: 'firing', label: '발동' }, { key: 'name', label: '이름' }, { key: 'severity', label: '심각도' }, { key: 'target', label: '대상' }] as const;

/** 고르지 않은 정렬도 화살표 자리를 비워 둔다(표 머리글과 같다). 고를 때 버튼 폭이 바뀌어 옆 버튼이 밀리지 않는다. */
function SortArrow({ dir }: { dir: SortDir }) {
  return <>{dir === 'asc' ? <ArrowUp /> : <ArrowDown />}<span className="sr-only">{dir === 'asc' ? ' 오름차순' : ' 내림차순'}</span></>;
}

export function RulesCards({ rules, channels, channelsFailed, names, sortKey, sortDir, onSort, onClearFilters, actions }: RulesListProps) {
  return <div className="space-y-heading">
    <div className="flex flex-wrap gap-2" role="group" aria-label="규칙 정렬">{CARD_SORTS.map(({ key, label }) => <Button key={key} variant={sortKey === key ? 'secondary' : 'ghost'} size="sm" aria-pressed={sortKey === key} onClick={() => onSort(key)}>{label}{sortKey === key ? <SortArrow dir={sortDir} /> : <ArrowUp aria-hidden="true" className="invisible" />}</Button>)}</div>
    {rules.length === 0 ? <FilteredEmpty onClearFilters={onClearFilters} /> :
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{rules.map(rule => <article key={rule.id} data-layout-card aria-label={rule.name} className="min-w-0 surface-card p-5">
        {/* 이름은 이 카드의 주인공이라 자르지 않고 줄을 바꾼다. 꺼진 규칙은 흐린 이름과 토글이 말한다(내용에 opacity를 걸지 않는다). */}
        <div className="flex items-start justify-between gap-3"><div className="min-w-0"><h2 className={`wrap-anywhere type-card-title ${rule.isEnabled ? 'text-text' : 'text-text-muted'}`}>{rule.name}{rule.isSystem && <SystemRuleLock />}</h2><p className={`${CELL_SECONDARY} text-text-muted`}>{categoryLabel(ruleCategory(rule))}</p></div><div className="flex shrink-0 items-center gap-3"><SeverityBadge severity={rule.severity} /><RuleToggle rule={rule} actions={actions} /></div></div>
        <p className="mt-4 wrap-anywhere type-body text-text"><RuleTargetLink rule={rule} names={names} /></p><Tooltip content={evaluationSummary(rule)} focusable><p className="mt-2 wrap-anywhere type-body text-text-muted">{compactTrigger(rule)}</p></Tooltip>
        <div className="mt-3 space-y-label"><ChannelAvatars rule={rule} channels={channels} failed={channelsFailed} /><p className="type-caption"><RuleFiring rule={rule} inline /></p></div>
        <AdminOnly><div className="mt-4 flex items-center justify-end gap-2"><RuleActions rule={rule} actions={actions} /></div></AdminOnly>
      </article>)}</div>}
  </div>;
}

// 열 역할(DESIGN.md §4.5): 규칙·대상·발생 조건은 남는 폭을 나누는 글자 열, 나머지는 고정 열이다. 가로 스크롤 없이 목록 폭에 맞고,
// 좁아지면 채널(@4xl) → 발생 조건(@3xl) → 발동(@xl) 순서로 숨는다. 숨긴 발동·발생 조건은 규칙·대상 아래 줄로 접는다.
// 발동은 지금 울리는지 말하는 상태 열이라 켜짐 바로 다음이고 가장 늦게 숨는다(2026-12-20, 그전에는 맨 오른쪽 흐린 `최근 발동`이었다).
// 대상 열은 26%다: 규칙·대상·발생 조건이 같은 auto일 때 `batch-host-01 / billing-work…`이 잘렸는데 작업 열(112px)은 아이콘 둘(72px)만 썼다.
// 예전에는 min-w-[1180px] + 가로 스크롤이라 1280px 화면에서도 작업 열이 잘렸다.
export function RulesTable({ rules, channels, channelsFailed, names, sortKey, sortDir, onSort, onClearFilters, actions }: RulesListProps) {
  const isAdmin = useIsAdmin();
  // 걸러서 비면 표 대신 빈 상태다. 숨은 열까지 걸친 colSpan 칸이 table-fixed의 폭을 흐트러뜨렸다(alerts#36).
  if (rules.length === 0) return <FilteredEmpty onClearFilters={onClearFilters} />;
  return (
    <div className="@container table-bleed">
      <table aria-label="알림 규칙 표" className="w-full table-fixed type-control">
        <thead>
          <tr className="border-b border-border">
            <SortableTH label="규칙" active={sortKey === 'name'} dir={sortDir} onClick={() => onSort('name')} />
            <th scope="col" className={`w-16 ${HEAD_CELL}`}>켜짐</th>
            <SortableTH className={`${HIDE_BELOW['@xl']} w-28`} label="발동" active={sortKey === 'firing'} dir={sortDir} onClick={() => onSort('firing')} />
            <SortableTH className="w-24" label="심각도" active={sortKey === 'severity'} dir={sortDir} onClick={() => onSort('severity')} />
            <SortableTH className="w-[26%]" label="대상" active={sortKey === 'target'} dir={sortDir} onClick={() => onSort('target')} />
            <th scope="col" className={`${HIDE_BELOW['@3xl']} ${HEAD_CELL}`}>
              발생 조건
            </th>
            <th scope="col" className={`${HIDE_BELOW['@4xl']} w-36 @6xl:w-48 ${HEAD_CELL}`}>
              채널
            </th>
            {isAdmin && <th scope="col" className={`w-25 ${HEAD_CELL_END}`}>
              작업
            </th>}
          </tr>
        </thead>
        <tbody className="border-b border-border">
          {rules.map(rule => <RuleRow key={rule.id} rule={rule} channels={channels} channelsFailed={channelsFailed} names={names} actions={actions} isAdmin={isAdmin} />)}
        </tbody>
      </table>
    </div>
  );
}

function RuleRow({ rule, channels, channelsFailed, names, actions, isAdmin }: { rule: AlertRule; channels: NotificationChannel[]; channelsFailed?: boolean; names: TargetNames; actions: RuleRowActions; isAdmin: boolean }) {
  return (
    // 꺼진 규칙은 흐린 이름과 토글이 말한다. 행 전체를 회색으로 칠하면 그 위의 배지 글자 대비가 떨어졌다(alerts#7).
    <tr className="border-t border-border">
      <td className="px-4 cell align-middle">
        {/* 규칙 이름은 행의 주인공이라 자르지 않고 줄을 바꾼다(alerts#1). */}
        <div className="flex min-w-0 items-center gap-2">
          <span className={`min-w-0 wrap-anywhere type-label ${rule.isEnabled ? 'text-text' : 'text-text-muted'}`}>
            {rule.name}
          </span>
          {rule.isSystem && (
            <SystemRuleLock />
          )}
        </div>
        {/* 보조 줄의 사실은 가운뎃점 대신 간격으로 나눈다(한 줄에 가운뎃점은 하나까지, DESIGN §2.5). */}
        <p className={`${CELL_SECONDARY} flex flex-wrap gap-x-3 text-text-muted`}>
          <span>{categoryLabel(ruleCategory(rule))}</span>
          {(rule.firingSince || rule.lastTriggeredAt) && <span className={FOLD_ABOVE['@xl']}><RuleFiring rule={rule} inline /></span>}
        </p>
      </td>
      <td className="px-4 cell align-middle">
        <RuleToggle rule={rule} actions={actions} />
      </td>
      <td className={`${HIDE_BELOW['@xl']} px-4 cell align-middle type-control`}>
        <RuleFiring rule={rule} />
      </td>
      <td className="px-4 cell align-middle">
        <SeverityBadge severity={rule.severity} />
      </td>
      <td className="px-4 cell align-middle">
        {/* 대상은 분류라 칩이 아니라 맨 텍스트다(§5.3 칩은 상태 전용). 잘렸을 때만 힌트가 생기고 키보드로도 열린다(Tooltip overflow). */}
        {/* 대상은 그 규칙이 보는 차트로 가는 링크다(alertTargetPath). 알림 → 대시보드 길이 없었다(2026-12-20). */}
        <RuleTargetLink rule={rule} names={names} stacked overflow className="block max-w-full truncate type-control text-text" />
        <p className={`${FOLD_ABOVE['@3xl']} ${CELL_SECONDARY} wrap-anywhere text-text-muted`}>{compactTrigger(rule)}</p>
      </td>
      <td className={`${HIDE_BELOW['@3xl']} px-4 cell align-middle type-control`}>
        {/* 조건은 자르지 않는다. 툴팁은 잘린 글을 되돌리는 것이 아니라 평가 방식을 덧붙인다. */}
        <Tooltip content={evaluationSummary(rule)} focusable><p className="wrap-anywhere text-text">
          {compactTrigger(rule)}
        </p></Tooltip>
      </td>
      <td className={`${HIDE_BELOW['@4xl']} px-4 cell align-middle`}>
        <ChannelAvatars rule={rule} channels={channels} failed={channelsFailed} />
      </td>
      {isAdmin && <td className="px-4 py-2 text-right align-middle whitespace-nowrap">
        <div className="inline-flex items-center justify-end gap-1">
          <RuleActions rule={rule} actions={actions} />
        </div>
      </td>}
    </tr>
  );
}

function SortableTH({ label, active, dir, onClick, className = '' }: { label: string; active: boolean; dir: SortDir; onClick: () => void; className?: string }) {
  return (
    <th
      scope="col"
      aria-sort={active ? (dir === 'desc' ? 'descending' : 'ascending') : 'none'}
      className={`${HEAD_CELL} ${className}`}
    >
      <button
        type="button"
        onClick={onClick}
        className={`group relative inline-flex cursor-pointer items-center gap-1 whitespace-nowrap before:absolute before:-inset-x-1 before:-inset-y-3 before:content-[''] ${active ? 'text-text' : ''}`}
      >
        {label}
        {/* 방향은 th의 aria-sort가 말한다. 화살표는 보이는 표시일 뿐이다. 화살표는 정렬한 열에만 늘 보이고, 다른 열은 가리키거나
            키보드로 닿을 때만 흐리게 보인다: 세 열 모두 ↑이면 어느 열로 정렬했는지 굵기로만 갈렸다. 자리는 늘 두어 머리 글자가 움직이지 않는다. */}
        <span aria-hidden="true" className={active ? undefined : 'text-text-faint opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100'}>{active && dir === 'desc' ? <ArrowDown /> : <ArrowUp />}</span>
      </button>
    </th>
  );
}

export function SystemRuleLock() {
  return <Tooltip content={SYSTEM_RULE_HINT} focusable>
    <span className="ms-1 inline-flex align-middle text-text-faint" aria-label="시스템 규칙"><Lock size={12} aria-hidden="true" /></span>
  </Tooltip>;
}
