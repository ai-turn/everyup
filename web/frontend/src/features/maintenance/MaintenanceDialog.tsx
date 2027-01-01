import { useId, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'react-hot-toast';
import { Button, IconButton, Input, LoadErrorBanner, OptionText, SegmentedControl, SELECTED_CELL } from '../../components/common';
import { SCRIM_MODAL_DIALOG, backdropDismiss } from '../../hooks/useOverlay';
import { useModalDialog } from '../../hooks/useModalDialog';
import type { MaintenanceInput, MaintenanceRepeat, Server, UptimeMonitor } from '../../services/api';
import { getErrorMessage } from '../../utils/errors';
import { Field } from '../alerts/components/FormLayout';
import { monitorAddress } from '../uptime/monitorKind';
import { NEW_SERVER_PATH } from '../servers/serverPaths';
import { moveStart, runLength, validateDraft, withoutIncluded, type DraftErrors } from './maintenanceDraft';
import { durationHelp, silenceScope, WEEKDAY_ORDER, WEEKDAYS } from './maintenanceText';
import { Plus, X } from 'lucide-react';
import { useLeaveGuard } from '../../hooks/useLeaveGuard';
import { fromLocalInput, toLocalInput } from '../../utils/incidentFormat';
import { hasChanges } from '../../utils/hasChanges';

const REPEAT_OPTIONS = [{ label: '한 번', value: 'once' }, { label: '매주', value: 'weekly' }] as const;

/** 추가, 수정, 지난 점검의 다시 만들기. 창 제목이 시작한 버튼과 같다(DESIGN.md §9.17). */
export type DialogMode = 'add' | 'edit' | 'recreate';
const TITLE: Record<DialogMode, string> = { add: '점검 추가', edit: '점검 수정', recreate: '점검 다시 만들기' };

/** undefined = 불러오는 중, null = 실패. */
type Targets = { servers: Server[]; monitors: UptimeMonitor[] } | null | undefined;

type TargetKind = 'server' | 'monitor';

const ROW = 'flex min-h-11 items-center gap-3 px-3 py-2 type-body text-text sm:min-h-9 sm:py-1.5';
const LOCKED_ROW = `${ROW} cursor-not-allowed`;

/** `서버 2개 · 업타임 모니터 3개 선택`. 다시 만들기·수정으로 미리 고른 대상도 목록을 넘기지 않고 여기서 보인다. */
function selectionSummary(serverCount: number, monitorCount: number) {
  const parts = [serverCount > 0 && `서버 ${serverCount}개`, monitorCount > 0 && `업타임 모니터 ${monitorCount}개`].filter(Boolean);
  return parts.length ? `${parts.join(' · ')} 선택` : '선택한 대상 없음';
}

/**
 * 서버와 업타임 모니터를 그룹 전환(SegmentedControl)으로 한 그룹씩 보인다. 한 상자에 머리글로 이어 두었을 때는
 * 390px 창에서 서버 다섯 줄 아래 내부 스크롤에 `업타임 모니터`가 숨었다. 서버를 고르면 그 서버 전체(나중에 추가한 것도)가 대상이다. 모니터 수는 적지 않는다: 모니터가 없는 서버도 끌 알림이 있어 `모니터 0개`가 끌 것이 없다고 읽혔다.
 * 오류 때 포커스가 이 묶음으로 온다: 이름(`대상`)과 오류 문장이 묶음 자신에 걸려 있어 함께 읽힌다.
 */
function TargetPicker({ id, servers, monitors, draft, onChange, error }: {
  id: string; servers: Server[]; monitors: UptimeMonitor[]; draft: MaintenanceInput; error?: string;
  onChange: (next: Pick<MaintenanceInput, 'serverIds' | 'monitorIds'>) => void;
}) {
  // 처음 그룹: 모니터만 미리 골랐으면(다시 만들기) 모니터, 아니면 서버. 한쪽이 비었으면 다른 쪽.
  const [kind, setKind] = useState<TargetKind>(() =>
    servers.length === 0 || (draft.serverIds.length === 0 && draft.monitorIds.length > 0 && monitors.length > 0) ? 'monitor' : 'server');
  const toggle = (list: string[], value: string) => list.includes(value) ? list.filter((item) => item !== value) : [...list, value];
  const row = `${ROW} cursor-pointer hover:bg-hover-fill active:bg-press-fill`;
  const chosenServers = new Set(draft.serverIds);
  const chosenMonitors = new Set(withoutIncluded(draft, monitors).monitorIds);
  const selectedServers = servers.filter((server) => chosenServers.has(server.id)).length;
  const selectedMonitors = monitors.filter((monitor) => chosenMonitors.has(monitor.id)).length;
  return (
    <div id={id} tabIndex={-1} role="group" aria-label="대상" aria-invalid={error ? true : undefined} aria-describedby={error ? `${id}-error` : undefined} className="space-y-label">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-label">
        {servers.length > 0 && monitors.length > 0 && (
          <SegmentedControl ariaLabel="대상 종류" value={kind} onChange={setKind}
            options={[{ label: `서버 ${servers.length}`, value: 'server' }, { label: `업타임 모니터 ${monitors.length}`, value: 'monitor' }]} />
        )}
        {/* 고르지 않은 오류는 목록 위의 이 자리에 보인다. 긴 목록 아래에 두면 화면 밖이다. */}
        {error
          ? <p id={`${id}-error`} className="type-body text-crit-text">{error}</p>
          : <p className="type-label tabular-nums text-text">{selectionSummary(selectedServers, selectedMonitors)}</p>}
      </div>
      {/* 입력 컨트롤이라 경계는 field(쉴 때 border-strong, hover·오류·포커스 경로 포함)다. 목록은 높이를 자르지 않는다: 창 본문(modal-body) 하나만
          스크롤한다(DESIGN.md §7). 256px에서 잘라 스크롤 안에 스크롤이 겹쳤고, 1920에서도 대상이 6줄만 보였다. */}
      <div className={`field overflow-hidden rounded-control ${error ? '[--field-border:var(--crit)]' : ''}`}>
      <div>
      {kind === 'server' && servers.map((server) => (
        <label key={server.id} className={row}>
          <input type="checkbox" className="h-4 w-4 shrink-0 cursor-pointer accent-accent" checked={chosenServers.has(server.id)}
            onChange={() => onChange({ serverIds: toggle(draft.serverIds, server.id), monitorIds: draft.monitorIds })} />
          <span className="min-w-0 wrap-anywhere">{server.name}</span>
        </label>
      ))}
      {kind === 'monitor' && monitors.map((monitor) => {
        // 고른 서버의 모니터는 이미 대상이다. 체크된 채 잠그고 어느 서버에 들었는지 적는다.
        const server = chosenServers.has(monitor.serverId) ? servers.find((item) => item.id === monitor.serverId) : undefined;
        return (
        <label key={monitor.id} className={server ? LOCKED_ROW : row}>
          <input type="checkbox" className="h-4 w-4 shrink-0 cursor-pointer accent-accent disabled:cursor-not-allowed" disabled={Boolean(server)} checked={Boolean(server) || chosenMonitors.has(monitor.id)}
            onChange={() => onChange({ serverIds: draft.serverIds, monitorIds: toggle(draft.monitorIds, monitor.id) })} />
          {/* 이름 아래에 주소(mono). 한 줄에 두면 좁은 창에서 이름이 주소를 밀어내 주소가 잘렸다. */}
          <span className="min-w-0">
            <span className="block wrap-anywhere">{monitor.name}</span>
            <span className="block wrap-anywhere font-mono type-caption-stack text-text-muted">{monitorAddress(monitor)}</span>
            {server && <span className="block wrap-anywhere type-caption-stack text-text-muted">{server.name}에 포함</span>}
          </span>
        </label>
        );
      })}
      </div>
    </div>
    </div>
  );
}

/**
 * `대상` 칸: 불러오는 중, 실패(다시 시도), 고를 것 없음(먼저 추가), 고르기 목록.
 * 오류 문장은 목록 위 선택 요약 자리에 고르기 목록이 그린다.
 */
function TargetsField({ id, targets, error, draft, onRetry, onChange }: {
  id: string; targets: Targets; error?: string; draft: MaintenanceInput; onRetry: () => void;
  onChange: (next: Pick<MaintenanceInput, 'serverIds' | 'monitorIds'>) => void;
}) {
  // 고를 대상이 하나도 없으면 `대상을 선택하세요`는 이 창에서 고칠 수 없다. 그 자리에 먼저 추가하라는 문장만 둔다.
  const noTargets = targets != null && targets.servers.length + targets.monitors.length === 0;
  let body: React.ReactNode;
  if (targets === undefined) body = <p role="status" className="type-body text-text-muted">대상 목록을 불러오는 중…</p>;
  else if (targets === null) body = <LoadErrorBanner inline title="대상 목록을 불러오지 못했습니다" onRetry={onRetry} retryLabel="대상 목록 다시 불러오기" />;
  else if (noTargets) {
    body = (
      // 대상이 창 아래쪽이라, 제출하면 포커스가 이 문장으로 와서 보이게 한다.
      <p id={id} tabIndex={-1} className="type-body text-text-muted">
        점검할 서버나 업타임 모니터가 없습니다. 먼저 <Link to={NEW_SERVER_PATH} className="link-underline">서버를 추가</Link>하거나 업타임 모니터를 추가하세요
      </p>
    );
  } else {
    body = <TargetPicker id={id} servers={targets.servers} monitors={targets.monitors}
      draft={draft} error={error} onChange={onChange} />;
  }
  return (
    <Field label="대상" required hint={targets && !noTargets ? '점검 중 체크는 업타임 계산에서 제외합니다' : null}>
      {body}
    </Field>
  );
}

/** 요일 칩. 바로 위 `반복` 세그먼트와 같은 트랙·선택 칸(SELECTED_CELL)이라 강제 색상에서도 눌린 요일이 갈린다. */
function WeekdayField({ id, value, error, onChange }: { id: string; value: number[]; error?: string; onChange: (weekdays: number[]) => void }) {
  return (
    <Field label="요일" required>
      <div id={id} tabIndex={-1} role="group" aria-label="요일" aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        // 터치 화면(sm 미만)은 일곱 칸을 한 줄 격자로 나눈다: 44px 고정 폭이면 390px 창에서 일요일만 다음 줄로 내려갔다.
        className={`grid w-full grid-cols-7 gap-0.5 rounded-control selection-track bg-sunken sm:inline-flex sm:p-0.5 sm:w-auto sm:max-w-full sm:flex-wrap sm:items-center ${error ? 'shadow-[inset_0_0_0_1px_var(--crit)]' : 'shadow-[inset_0_0_0_1px_var(--edge)]'} outline-1 -outline-offset-1 outline-transparent`}>
        {WEEKDAY_ORDER.map((day) => {
          const on = value.includes(day);
          return (
            <button key={day} type="button" aria-pressed={on}
              onClick={() => onChange(on ? value.filter((item) => item !== day) : [...value, day])}
              className={`inline-flex h-11 min-w-0 items-center justify-center rounded-control type-label transition-[color,background-color,box-shadow] disabled:cursor-not-allowed disabled:text-text-faint sm:h-9 sm:w-9 sm:rounded-lg ${on ? SELECTED_CELL : 'text-text-muted enabled:hover:text-text enabled:active:bg-surface-active'}`}>
              {WEEKDAYS[day]}
            </button>
          );
        })}
      </div>
      {error && <p id={`${id}-error`} className="mt-intra type-body text-crit-text">{error}</p>}
    </Field>
  );
}

export function MaintenanceDialog({ initial, mode, targets, onRetryTargets, onClose, onSave }: {
  initial: MaintenanceInput;
  mode: DialogMode;
  targets: Targets;
  onRetryTargets: () => void;
  onClose: () => void;
  onSave: (input: MaintenanceInput) => Promise<void>;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [draft, setDraft] = useState(initial);
  const [errors, setErrors] = useState<DraftErrors>({});
  const [saving, setSaving] = useState(false);
  const id = useId();
  // 시작 칸에 들어올 때의 길이. 시작을 옮기는 동안(다 지우고 다시 쓰는 동안에도) 이 길이로 종료를 옮긴다.
  const length = useRef<number | undefined>(undefined);
  useModalDialog(true, dialogRef);
  const leave = useLeaveGuard(hasChanges(draft, initial) && !saving);

  const update = (patch: Partial<MaintenanceInput>, clear: (keyof DraftErrors)[]) => {
    setDraft((current) => ({ ...current, ...patch }));
    setErrors((current) => ({ ...current, ...Object.fromEntries(clear.map((key) => [key, undefined])) }));
  };

  // 창이 대상 목록을 받지 못했으면 거를 수 없어 그대로 보낸다(목록은 겹친 모니터를 접어 보인다).
  const effective = withoutIncluded(draft, targets?.monitors ?? []);
  const startField = {
    onFocus: () => { length.current = runLength(draft); },
    // 종료도 함께 움직이므로 두 칸의 오류를 모두 지운다.
    onChange: (event: React.ChangeEvent<HTMLInputElement>) =>
      update(moveStart(draft.repeat, draft.repeat === 'once' ? fromLocalInput(event.target.value) : event.target.value, length.current), ['start', 'end']),
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const found = validateDraft(draft);
    setErrors(found);
    // 화면에 놓인 순서와 같다.
    const first = (['name', 'weekdays', 'start', 'end', 'targets'] as const).find((key) => found[key]);
    if (first) {
      requestAnimationFrame(() => {
        document.getElementById(`${id}-${first}`)?.focus();
        // 대상 목록이 창보다 길면 묶음에 포커스가 가도 그 위쪽의 오류 문장이 스크롤 밖일 수 있다.
        document.getElementById(`${id}-${first}-error`)?.scrollIntoView({ block: 'nearest' });
      });
      return;
    }
    setSaving(true);
    try {
      await onSave({ ...effective, name: draft.name.trim() });
      onClose();
    } catch (error) {
      // 창이 열린 채의 실패는 ToastLayer가 창 안 role=alert 문단으로 그린다(DESIGN.md §7 토스트).
      toast.error(getErrorMessage(error));
    } finally {
      setSaving(false);
    }
  };

  const help = durationHelp(draft);
  return (
    // Backdrop click is supplemental; Escape and the labelled close/cancel buttons are keyboard equivalents.
    // ×·Escape·배경 클릭은 바뀐 입력이 있으면 먼저 묻는다(leave.dismiss). 바닥의 취소만 바로 닫는다.
    // react-doctor-disable-next-line no-noninteractive-element-interactions
    <dialog
      ref={dialogRef}
      aria-labelledby={`${id}-title`}
      onCancel={(event) => { event.preventDefault(); if (!saving) leave.dismiss(onClose); }}
      {...backdropDismiss(() => { if (!saving) leave.dismiss(onClose); })}
      className={`m-auto w-full max-w-lg rounded-card surface-float ${SCRIM_MODAL_DIALOG}`}
    >
      <form onSubmit={submit} noValidate>
        {/* 알림을 끄는 설명은 머리말과 아래 체크에 있다. 창 부제로 한 번 더 말하지 않는다. */}
        <div className="flex items-center justify-between gap-3 border-b border-border px-6 py-4">
          <h2 id={`${id}-title`} className="type-section-title text-text">{TITLE[mode]}</h2>
          <IconButton icon={X} label="닫기" tone="quiet" size="sm" onClick={() => leave.dismiss(onClose)} disabled={saving} />
        </div>
        <div className="modal-body">
        <fieldset className="@container min-w-0 space-y-heading p-6">
          <Field label="이름" htmlFor={`${id}-name`} required error={errors.name}>
            <Input id={`${id}-name`} data-autofocus maxLength={100} invalid={Boolean(errors.name)} value={draft.name} placeholder="예: DB 엔진 업그레이드"
              onChange={(event) => update({ name: event.target.value }, ['name'])} />
          </Field>
          <Field label="반복">
            <SegmentedControl ariaLabel="반복" options={REPEAT_OPTIONS} value={draft.repeat}
              onChange={(repeat: MaintenanceRepeat) => update({ repeat }, ['start', 'end', 'weekdays'])} />
          </Field>
          {draft.repeat === 'weekly' && (
            <WeekdayField id={`${id}-weekdays`} value={draft.weekdays} error={errors.weekdays} onChange={(weekdays) => update({ weekdays }, ['weekdays'])} />
          )}
          <div>
            {/* 좁은 창(320px)에서는 날짜 칸 둘이 나란히 들어가지 않아 한 줄씩 쌓는다. */}
            <div className="grid grid-cols-1 gap-tile @sm:grid-cols-2 @sm:gap-3">
              <Field label="시작" htmlFor={`${id}-start`} required error={errors.start}>
                {draft.repeat === 'once'
                  ? <Input id={`${id}-start`} type="datetime-local" className="tabular-nums" value={toLocalInput(draft.startsAt)} {...startField} />
                  : <Input id={`${id}-start`} type="time" className="tabular-nums" value={draft.startTime ?? ''} {...startField} />}
              </Field>
              <Field label="종료" htmlFor={`${id}-end`} required error={errors.end}>
                {draft.repeat === 'once'
                  ? <Input id={`${id}-end`} type="datetime-local" className="tabular-nums" value={toLocalInput(draft.endsAt)}
                    onChange={(event) => update({ endsAt: fromLocalInput(event.target.value) }, ['end'])} />
                  : <Input id={`${id}-end`} type="time" className="tabular-nums" value={draft.endTime ?? ''}
                    onChange={(event) => update({ endTime: event.target.value }, ['end'])} />}
              </Field>
            </div>
            {!errors.start && !errors.end && (
              <p className="mt-intra type-body tabular-nums text-text-muted">{help}{draft.repeat === 'weekly' && '. 삭제할 때까지 매주 반복합니다.'}</p>
            )}
          </div>
          <label className="flex items-start gap-3 pt-1">
            <input type="checkbox" checked={draft.suppressAlerts} onChange={(event) => update({ suppressAlerts: event.target.checked }, [])} className="icon-lead h-4 w-4 shrink-0 cursor-pointer accent-accent" />
            <OptionText title="점검 중 알림 끄기" description={silenceScope(effective)} />
          </label>
          {/* 대상 목록은 서버 수만큼 길어진다. 다른 칸을 창 밖으로 밀지 않게 맨 뒤에 둔다. */}
          <TargetsField id={`${id}-targets`} targets={targets} error={errors.targets} draft={draft} onRetry={onRetryTargets}
            onChange={(next) => update(next, ['targets'])} />
        </fieldset>
        </div>
        <div className="flex justify-end gap-2 border-t border-border px-6 py-4">
          <Button type="button" variant="secondary" onClick={onClose} disabled={saving}>취소</Button>
          <Button type="submit" loading={saving}>
            {mode !== 'edit' && <Plus />}
            {mode === 'edit' ? '저장' : '점검 추가'}
          </Button>
        </div>
      </form>
      {leave.dialog}
    </dialog>
  );
}
