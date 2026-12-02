import { useId, useRef, useState } from 'react';
import { toast } from 'react-hot-toast';
import { Button, IconButton, Input, OptionText, SegmentedControl } from '../../components/common';
import { SCRIM_MODAL_DIALOG } from '../../hooks/useOverlay';
import { useModalDialog } from '../../hooks/useModalDialog';
import type { MaintenanceInput, MaintenanceRepeat, Server, UptimeMonitor } from '../../services/api';
import { getErrorMessage } from '../../utils/errors';
import { Field } from '../alerts/components/FormLayout';
import { monitorAddress } from '../uptime/monitorKind';
import { validateDraft, type DraftErrors } from './maintenanceDraft';
import { durationHelp, fromLocalInput, toLocalInput, WEEKDAY_ORDER, WEEKDAYS } from './maintenanceText';
import { Plus, X } from 'lucide-react';
import { useLeaveGuard } from '../../hooks/useLeaveGuard';
import { hasChanges } from '../../utils/hasChanges';

const REPEAT_OPTIONS = [{ label: '한 번', value: 'once' }, { label: '매주', value: 'weekly' }] as const;

/** 서버와 업타임 모니터를 한 목록에 머리글로 나눈다. 서버를 고르면 그 서버의 모니터 전부(나중에 추가된 것도)가 대상이다. */
function TargetPicker({ servers, monitors, draft, onChange, invalid }: {
  servers: Server[]; monitors: UptimeMonitor[]; draft: MaintenanceInput; invalid: boolean;
  onChange: (next: Pick<MaintenanceInput, 'serverIds' | 'monitorIds'>) => void;
}) {
  const toggle = (list: string[], id: string) => list.includes(id) ? list.filter((value) => value !== id) : [...list, id];
  const countOf = (serverId: string) => monitors.filter((monitor) => monitor.serverId === serverId).length;
  const row = 'flex min-h-11 cursor-pointer items-center gap-3 px-3 type-body text-text hover:bg-surface-hover sm:min-h-9';
  const group = 'px-3 pt-3 pb-1 type-label-sm text-text-faint first:pt-2';
  return (
    <div role="group" aria-label="대상" data-scroll-y
      className={`max-h-64 overflow-y-auto rounded-lg border ${invalid ? 'border-crit' : 'border-border'}`}>
      {servers.length > 0 && <div className={group}>서버</div>}
      {servers.map((server) => (
        <label key={server.id} className={row}>
          <input type="checkbox" className="h-4 w-4 shrink-0 cursor-pointer accent-accent" checked={draft.serverIds.includes(server.id)}
            onChange={() => onChange({ serverIds: toggle(draft.serverIds, server.id), monitorIds: draft.monitorIds })} />
          <span className="min-w-0 truncate">{server.name}</span>
          <span className="ml-auto shrink-0 type-caption tabular-nums text-text-muted">모니터 {countOf(server.id)}개</span>
        </label>
      ))}
      {monitors.length > 0 && <div className={group}>업타임 모니터</div>}
      {monitors.map((monitor) => (
        <label key={monitor.id} className={row}>
          <input type="checkbox" className="h-4 w-4 shrink-0 cursor-pointer accent-accent" checked={draft.monitorIds.includes(monitor.id)}
            onChange={() => onChange({ serverIds: draft.serverIds, monitorIds: toggle(draft.monitorIds, monitor.id) })} />
          <span className="min-w-0 shrink-0 truncate">{monitor.name}</span>
          <span className="ml-auto min-w-0 truncate font-mono type-caption text-text-muted">{monitorAddress(monitor)}</span>
        </label>
      ))}
      {servers.length + monitors.length === 0 && <p className="px-3 py-4 type-body text-text-muted">고를 서버나 업타임 모니터가 없습니다.</p>}
    </div>
  );
}

export function MaintenanceDialog({ initial, editing, servers, monitors, onClose, onSave }: {
  initial: MaintenanceInput;
  /** 수정이면 true(제목과 버튼 문구만 바뀐다). */
  editing: boolean;
  servers: Server[];
  monitors: UptimeMonitor[];
  onClose: () => void;
  onSave: (input: MaintenanceInput) => Promise<void>;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [draft, setDraft] = useState(initial);
  const [errors, setErrors] = useState<DraftErrors>({});
  const [saving, setSaving] = useState(false);
  const id = useId();
  useModalDialog(true, dialogRef);
  const leave = useLeaveGuard(hasChanges(draft, initial));

  const update = (patch: Partial<MaintenanceInput>, clear: (keyof DraftErrors)[]) => {
    setDraft((current) => ({ ...current, ...patch }));
    setErrors((current) => ({ ...current, ...Object.fromEntries(clear.map((key) => [key, undefined])) }));
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const found = validateDraft(draft);
    setErrors(found);
    const first = (['name', 'targets', 'weekdays', 'time'] as const).find((key) => found[key]);
    if (first) {
      requestAnimationFrame(() => document.getElementById(`${id}-${first}`)?.focus());
      return;
    }
    setSaving(true);
    try {
      await onSave({ ...draft, name: draft.name.trim() });
      onClose();
    } catch (error) {
      toast.error(getErrorMessage(error));
    } finally {
      setSaving(false);
    }
  };

  const help = durationHelp(draft);
  return (
    // Backdrop click is supplemental; Escape and the labelled close/cancel buttons are keyboard equivalents.
    // react-doctor-disable-next-line no-noninteractive-element-interactions
    <dialog
      ref={dialogRef}
      aria-labelledby={`${id}-title`}
      onCancel={(event) => { event.preventDefault(); if (!saving) onClose(); }}
      onClick={(event) => { if (event.target === event.currentTarget && !saving) onClose(); }}
      className={`m-auto max-h-[calc(100dvh-2rem)] w-full max-w-lg overflow-y-auto rounded-xl border border-border bg-surface shadow-lg ${SCRIM_MODAL_DIALOG}`}
    >
      <form onSubmit={submit} noValidate>
        <div className="flex items-center justify-between gap-3 border-b border-border px-6 py-4">
          <div>
            <h2 id={`${id}-title`} className="type-card-title text-text">{editing ? '점검 수정' : '점검 추가'}</h2>
            <p className="mt-intra type-body text-text-muted">점검 중에는 알림을 보내지 않고 업타임에 장애로 세지 않습니다.</p>
          </div>
          <IconButton icon={X} label="닫기" tone="quiet" size="sm" onClick={onClose} disabled={saving} />
        </div>
        <fieldset disabled={saving} className="space-y-heading p-6">
          <Field label="이름" htmlFor={`${id}-name`} required error={errors.name} hint="상태 페이지에 그대로 보입니다.">
            <Input id={`${id}-name`} maxLength={100} invalid={Boolean(errors.name)} value={draft.name} placeholder="예: DB 엔진 업그레이드"
              onChange={(event) => update({ name: event.target.value }, ['name'])} />
          </Field>
          <Field label="대상" required error={errors.targets} hint="서버를 고르면 그 서버의 모니터 전부가 대상입니다. 나중에 추가한 모니터도 포함됩니다.">
            {/* 오류에 포커스할 수 있게 첫 체크박스 대신 목록 상자에 id를 둔다. */}
            <div id={`${id}-targets`} tabIndex={-1} className="outline-none">
              <TargetPicker servers={servers} monitors={monitors} draft={draft} invalid={Boolean(errors.targets)}
                onChange={(next) => update(next, ['targets'])} />
            </div>
          </Field>
          <Field label="반복">
            <SegmentedControl ariaLabel="반복" options={REPEAT_OPTIONS} value={draft.repeat}
              onChange={(repeat: MaintenanceRepeat) => update({ repeat }, ['time', 'weekdays'])} />
          </Field>
          {draft.repeat === 'weekly' && (
            <Field label="요일" required error={errors.weekdays}>
              <div id={`${id}-weekdays`} tabIndex={-1} role="group" aria-label="요일" className="flex flex-wrap gap-1 outline-none">
                {WEEKDAY_ORDER.map((day) => {
                  const on = draft.weekdays.includes(day);
                  return (
                    <button key={day} type="button" aria-pressed={on}
                      onClick={() => update({ weekdays: on ? draft.weekdays.filter((value) => value !== day) : [...draft.weekdays, day] }, ['weekdays'])}
                      className={`h-11 w-11 rounded-md border type-control transition-colors sm:h-9 sm:w-9 ${on ? 'border-text bg-surface-hover text-text' : 'border-border text-text-muted hover:text-text'}`}>
                      {WEEKDAYS[day]}
                    </button>
                  );
                })}
              </div>
            </Field>
          )}
          <div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="시작" htmlFor={`${id}-time`} required>
                {draft.repeat === 'once'
                  ? <Input id={`${id}-time`} type="datetime-local" className="tabular-nums" invalid={Boolean(errors.time)} value={toLocalInput(draft.startsAt)}
                    onChange={(event) => update({ startsAt: fromLocalInput(event.target.value) }, ['time'])} />
                  : <Input id={`${id}-time`} type="time" className="tabular-nums" invalid={Boolean(errors.time)} value={draft.startTime ?? ''}
                    onChange={(event) => update({ startTime: event.target.value }, ['time'])} />}
              </Field>
              <Field label="종료" htmlFor={`${id}-end`} required>
                {draft.repeat === 'once'
                  ? <Input id={`${id}-end`} type="datetime-local" className="tabular-nums" invalid={Boolean(errors.time)} value={toLocalInput(draft.endsAt)}
                    onChange={(event) => update({ endsAt: fromLocalInput(event.target.value) }, ['time'])} />
                  : <Input id={`${id}-end`} type="time" className="tabular-nums" invalid={Boolean(errors.time)} value={draft.endTime ?? ''}
                    onChange={(event) => update({ endTime: event.target.value }, ['time'])} />}
              </Field>
            </div>
            {errors.time
              ? <p role="alert" className="mt-intra type-body text-crit-text">{errors.time}</p>
              : <p className="mt-intra type-body tabular-nums text-text-muted">{help}{draft.repeat === 'weekly' && ' 지우기 전까지 반복합니다.'}</p>}
          </div>
          <label className="flex items-start gap-3 pt-1">
            <input type="checkbox" checked={draft.suppressAlerts} onChange={(event) => update({ suppressAlerts: event.target.checked }, [])} className="icon-lead h-4 w-4 shrink-0 cursor-pointer accent-accent" />
            <OptionText tone="secondary" title="점검 중 알림 끄기" description="대상의 장애·복구 알림을 보내지 않습니다." />
          </label>
          <label className="flex items-start gap-3">
            <input type="checkbox" checked={draft.showOnStatusPage} onChange={(event) => update({ showOnStatusPage: event.target.checked }, [])} className="icon-lead h-4 w-4 shrink-0 cursor-pointer accent-accent" />
            <OptionText tone="secondary" title="상태 페이지에 표시" description="공개한 모니터가 대상이면 예정 점검으로 미리 보입니다." />
          </label>
        </fieldset>
        <div className="flex justify-end gap-2 border-t border-border px-6 py-4">
          <Button type="button" variant="secondary" onClick={onClose} disabled={saving}>취소</Button>
          <Button type="submit" loading={saving}>
            {!editing && <Plus />}
            {editing ? '저장' : '추가'}
          </Button>
        </div>
      </form>
      {leave.dialog}
    </dialog>
  );
}
