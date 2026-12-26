import { useEffect, useId, useRef, useState } from 'react';
import { toast } from 'react-hot-toast';
import { Button, COPY_ACTION_SUBTLE, CopyButton, Input, OptionText, Select, IconButton, Textarea } from '../../../components/common';
import { SCRIM_MODAL_DIALOG, backdropDismiss } from '../../../hooks/useOverlay';
import { useModalDialog } from '../../../hooks/useModalDialog';
import { useLeaveGuard } from '../../../hooks/useLeaveGuard';
import { hasChanges } from '../../../utils/hasChanges';
import { api, type UptimeKeywordMode, type UptimeMonitor, type UptimeMonitorInput, type UptimeMonitorType } from '../../../services/api';
import { ApiError, getErrorMessage } from '../../../utils/errors';
import { ALLOW_PRIVATE_SETTING } from '../../../utils/addressErrors';
import { copyOrWarn } from '../../../hooks/useClipboardCopy';
import { Field } from '../../alerts/components/FormLayout';
import { ApplyScope } from '../../connections/ApplyScope';
import { APPLY_SCOPE, connectAction } from '../../connections/connectCopy';
import { KNOWN_PORTS, MONITOR_TYPE_OPTIONS, portName, UNIT_LABEL, type TimeUnit } from '../monitorKind';
import { advancedSummary, BODY_METHODS, draftOf, EMPTY_DRAFT, FIELD_ORDER, inputOf, validate, type DraftErrors, type MonitorDraft } from '../monitorDraft';
import { ChevronDown, Plus, X } from 'lucide-react';

const ALERT_ON_DOWN = {
  check: '장애가 생기거나 복구되면 켜진 채널 전체로 알림을 한 번씩 보냅니다.',
  push: '신호가 늦거나 실패 신호가 오면, 그리고 복구되면 켜진 채널 전체로 알림을 한 번씩 보냅니다.',
  noChannel: '켜진 알림 채널이 없습니다. 채널을 추가하면 그때부터 알림이 옵니다.',
};
const METHODS = ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'];
/** 서버가 인증류 헤더 값을 가리는 표시. 그대로 저장하면 원래 값이 유지된다. */
const MASKED = '***';
/** 서버가 주소를 거부한 오류. 문구(내부 주소는 켜는 방법까지)는 공용 오류 매핑에 있고, 여기서는 주소 칸 아래에 둔다. */
const TARGET_ERROR_CODES = new Set(['PRIVATE_TARGET_BLOCKED', 'METADATA_TARGET_BLOCKED', 'TARGET_NOT_FOUND']);

type FieldsProps = {
  draft: MonitorDraft; errors: DraftErrors; fieldId: (key: keyof MonitorDraft) => string;
  update: <K extends keyof MonitorDraft>(key: K, value: MonitorDraft[K]) => void;
};

/**
 * 숫자와 단위(초·분·시간·일) 한 쌍. 라벨은 숫자 입력에 붙고 단위 선택은 따로 이름을 갖는다.
 * Field가 id로 알아보고 넘기는 오류·도움말 연결(aria-describedby)은 숫자 입력이 받는다.
 */
function DurationInput({ id, label, amount, unit, invalid, onAmount, onUnit, ...aria }: {
  id: string; label: string; amount: string; unit: TimeUnit; invalid: boolean;
  onAmount: (value: string) => void; onUnit: (value: TimeUnit) => void;
  'aria-describedby'?: string; 'aria-required'?: boolean;
}) {
  return (
    <div className="flex gap-2">
      <Input id={id} type="number" inputMode="numeric" min={0} invalid={invalid} value={amount} onChange={(event) => onAmount(event.target.value)} className="min-w-0 flex-1" {...aria} />
      <Select aria-label={`${label} 단위`} value={unit} onChange={(event) => onUnit(event.target.value as TimeUnit)} wrapperClassName="w-24 shrink-0">
        {(Object.keys(UNIT_LABEL) as TimeUnit[]).map((u) => <option key={u} value={u}>{UNIT_LABEL[u]}</option>)}
      </Select>
    </div>
  );
}

/** 하트비트의 작업 주기·유예 시간. */
function PushFields({ draft, errors, fieldId, update }: FieldsProps) {
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <Field label="작업 주기" htmlFor={fieldId('every')} required error={errors.every}>
        <DurationInput id={fieldId('every')} label="작업 주기" amount={draft.every} unit={draft.everyUnit} invalid={Boolean(errors.every)}
          onAmount={(value) => update('every', value)} onUnit={(value) => update('everyUnit', value)} />
      </Field>
      <Field label="유예 시간" htmlFor={fieldId('grace')} error={errors.grace} hint="이 시간이 더 지나도 신호가 없으면 장애로 기록합니다">
        <DurationInput id={fieldId('grace')} label="유예 시간" amount={draft.grace} unit={draft.graceUnit} invalid={Boolean(errors.grace)}
          onAmount={(value) => update('grace', value)} onUnit={(value) => update('graceUnit', value)} />
      </Field>
    </div>
  );
}

/** 포트 방식의 `무엇을`과 `몇 번`. 이름을 고르면 포트가 채워지고, 포트를 직접 적으면 이름이 따라온다. */
function PortFields({ draft, errors, fieldId, update }: FieldsProps) {
  const serviceId = useId();
  const [custom, setCustom] = useState(false);
  const known = portName(draft.port);
  const service = known ? draft.port.trim() : custom || draft.port ? 'custom' : '';
  const choose = (value: string) => {
    setCustom(value === 'custom');
    update('port', value === 'custom' ? '' : value);
    if (value === 'custom') requestAnimationFrame(() => document.getElementById(fieldId('port'))?.focus());
  };
  return (
    <div>
      <div className="grid grid-cols-[minmax(0,1fr)_8rem] gap-3">
        <Field label="확인할 서비스" htmlFor={serviceId}>
          <Select id={serviceId} value={service} onChange={(event) => choose(event.target.value)}>
            {!service && <option value="">선택하세요</option>}
            {KNOWN_PORTS.map(([port, name]) => <option key={port} value={port}>{name}</option>)}
            <option value="custom">직접 입력</option>
          </Select>
        </Field>
        <Field label="포트" htmlFor={fieldId('port')} required>
          <Input id={fieldId('port')} type="number" inputMode="numeric" placeholder="1~65535" invalid={Boolean(errors.port)} aria-describedby={`${fieldId('port')}-note`} value={draft.port} onChange={(event) => update('port', event.target.value)} />
        </Field>
      </div>
      {/* 두 칸에 걸친 한 줄이라 포트 칸(8rem) 아래가 아니라 묶음 아래에 둔다. */}
      <p id={`${fieldId('port')}-note`} className={`mt-intra type-body ${errors.port ? 'text-crit-text' : 'text-text-muted'}`}>
        {errors.port ?? '로그인하지 않고 포트가 열려 있는지만 확인합니다.'}
      </p>
    </div>
  );
}

/** 웹 주소·포트·Ping의 대상·주기·타임아웃. */
function CheckFields({ draft, errors, fieldId, update }: FieldsProps) {
  return <>
    <div>
      <Field label={draft.type === 'http' ? 'URL' : '호스트'} htmlFor={fieldId('target')} required error={errors.target}>
        <Input id={fieldId('target')} mono type={draft.type === 'http' ? 'url' : 'text'} invalid={Boolean(errors.target)} value={draft.target} onChange={(event) => update('target', event.target.value)} placeholder={draft.type === 'http' ? 'https://api.example.com/health' : '10.0.0.5'} />
      </Field>
      {errors.target?.includes(ALLOW_PRIVATE_SETTING) && (
        <CopyButton onCopy={() => copyOrWarn(ALLOW_PRIVATE_SETTING)} title=".env 설정 복사" className={COPY_ACTION_SUBTLE}>.env 설정 복사</CopyButton>
      )}
    </div>
    {draft.type === 'tcp' && <PortFields draft={draft} errors={errors} fieldId={fieldId} update={update} />}
    {draft.type === 'http' && (
      <Field label="성공 상태 코드" htmlFor={fieldId('expectedStatus')} required error={errors.expectedStatus} hint="상태 코드가 이 값과 다르면 실패로 기록합니다">
        <Input id={fieldId('expectedStatus')} type="number" inputMode="numeric" invalid={Boolean(errors.expectedStatus)} value={draft.expectedStatus} onChange={(event) => update('expectedStatus', event.target.value)} />
      </Field>
    )}
    <div className="grid grid-cols-2 gap-3">
      {/* 입력 범위는 오류가 나기 전에 라벨에서 보인다. */}
      <Field label="체크 주기 (초, 5 이상)" htmlFor={fieldId('interval')} required error={errors.interval}>
        <Input id={fieldId('interval')} type="number" inputMode="numeric" invalid={Boolean(errors.interval)} value={draft.interval} onChange={(event) => update('interval', event.target.value)} />
      </Field>
      <Field label="타임아웃 (초, 0.1 이상)" htmlFor={fieldId('timeout')} required error={errors.timeout}>
        {/* ms로 저장된 기존 값(예: 2550 → 2.55)을 그대로 열고 저장할 수 있어야 한다. */}
        <Input id={fieldId('timeout')} type="number" inputMode="decimal" step="any" invalid={Boolean(errors.timeout)} value={draft.timeout} onChange={(event) => update('timeout', event.target.value)} />
      </Field>
    </div>
  </>;
}

export function UptimeMonitorDialog({
  monitor,
  onClose,
  onSave,
}: {
  monitor: UptimeMonitor | null;
  onClose: () => void;
  onSave: (input: UptimeMonitorInput) => Promise<void>;
}) {

  const dialogRef = useRef<HTMLDialogElement>(null);
  const [initial] = useState<MonitorDraft>(() => monitor ? draftOf(monitor) : EMPTY_DRAFT);
  const [draft, setDraft] = useState<MonitorDraft>(initial);
  const [saving, setSaving] = useState(false);
  // ×·Escape·배경 클릭은 바뀐 입력이 있으면 먼저 묻는다(DESIGN.md §6). 바닥의 취소만 바로 닫는다.
  // 저장하는 동안은 묻지 않는다: 추가에 성공하면 onSave가 만든 모니터의 상세로 옮겨 가고, 실패하면 다시 묻는다.
  const leave = useLeaveGuard(hasChanges(draft, initial) && !saving);
  const push = draft.type === 'push';
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [errors, setErrors] = useState<DraftErrors>({});
  const id = useId();
  const fieldId = (key: keyof MonitorDraft) => `${id}-${key}`;
  // 추가할 때만 묻고 채널이 없어도 기본으로 켠다: 규칙은 켜진 모든 채널로 보내므로 나중에 채널을 추가하면 그때부터 알림이 온다.
  // 예전에는 채널이 없으면 꺼져서, 채널보다 먼저 추가한 모니터의 장애를 아무도 듣지 못했다.
  const [alertOnDown, setAlertOnDown] = useState(true);
  const [noChannel, setNoChannel] = useState(false);
  useEffect(() => {
    if (monitor) return;
    let active = true;
    api.getNotificationChannels()
      .then(channels => { if (active) setNoChannel(!channels.some(channel => channel.isEnabled)); })
      .catch(() => { /* 채널을 못 읽으면 없다고 단정하지 않는다. */ });
    return () => { active = false; };
  }, [monitor]);

  useModalDialog(true, dialogRef);

  const update = <K extends keyof MonitorDraft>(key: K, value: MonitorDraft[K]) => {
    setDraft((current) => ({ ...current, [key]: value }));
    // 방식을 바꾸면 주소·포트·상태 코드의 조건이 바뀌므로 오류를 모두 지운다.
    setErrors((current) => key === 'type' ? {} : { ...current, [key]: undefined });
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const found = validate(draft);
    setErrors(found);
    const first = FIELD_ORDER.find((key) => found[key]);
    if (first) {
      // 닫힌 접힘 영역 안의 칸은 포커스할 수 없어 먼저 연다.
      if (first === 'headers') setAdvancedOpen(true);
      requestAnimationFrame(() => document.getElementById(fieldId(first))?.focus());
      return;
    }
    setSaving(true);
    try {
      await onSave({ ...inputOf(draft), ...(!monitor && alertOnDown ? { alertOnDown: true } : {}) });
      onClose();
    } catch (error) {
      if (error instanceof ApiError && TARGET_ERROR_CODES.has(error.code)) {
        setErrors({ target: getErrorMessage(error) });
        // 오류 문구가 그려진 다음 프레임에 포커스한다.
        requestAnimationFrame(() => document.getElementById(fieldId('target'))?.focus());
      } else {
        toast.error(`${monitor ? '모니터를 수정하지' : '모니터를 추가하지'} 못했습니다. ${getErrorMessage(error)}`);
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    // Backdrop click is supplemental; Escape and the labelled close/cancel buttons are keyboard equivalents.
    // react-doctor-disable-next-line no-noninteractive-element-interactions
    <dialog
      ref={dialogRef}
      aria-labelledby="uptime-monitor-dialog-title"
      onCancel={(event) => { event.preventDefault(); if (!saving) leave.dismiss(onClose); }}
      {...backdropDismiss(() => { if (!saving) leave.dismiss(onClose); })}
      className={`m-auto w-full max-w-lg rounded-card surface-float ${SCRIM_MODAL_DIALOG}`}
    >
      <form onSubmit={submit} noValidate>
        <div className="flex items-center justify-between gap-3 border-b border-border px-6 py-4">
          <div>
            <h2 id="uptime-monitor-dialog-title" className="type-section-title text-text">
              {monitor ? '업타임 모니터 수정' : connectAction('uptime')}
            </h2>
          </div>
          <IconButton icon={X} label="닫기" tone="quiet" size="sm" onClick={() => leave.dismiss(onClose)} disabled={saving} />
        </div>
        <div className="modal-body">
        <fieldset className="min-w-0 space-y-heading p-6">
          {!monitor && <ApplyScope scope={push ? APPLY_SCOPE.uptimePush : APPLY_SCOPE.uptime} />}
          <Field label="이름" htmlFor={fieldId('name')} required error={errors.name}>
            <Input id={fieldId('name')} invalid={Boolean(errors.name)} value={draft.name} onChange={(event) => update('name', event.target.value)} placeholder="예: 공개 API" />
          </Field>
          {/* 방식은 만든 뒤 바꿀 수 없다(저장된 기록의 뜻이 달라진다). 꺼진 이유를 칸 아래에 말한다. */}
          <Field label="방식" htmlFor={fieldId('type')} hint={monitor ? '만든 뒤에는 바꿀 수 없습니다.' : push ? '백업 같은 정기 작업이 끝날 때마다 보내는 신호를 받습니다. 신호가 끊기면 장애로 기록합니다.' : undefined}>
            <Select id={fieldId('type')} aria-label="방식" value={draft.type} onChange={(event) => update('type', event.target.value as UptimeMonitorType)} disabled={Boolean(monitor)}>
              {MONITOR_TYPE_OPTIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </Select>
          </Field>
          {push
            ? <PushFields draft={draft} errors={errors} fieldId={fieldId} update={update} />
            : <CheckFields draft={draft} errors={errors} fieldId={fieldId} update={update} />}
          {/* 기본으로 켜진 알림은 접힌 고급보다 먼저다. 휴대폰 첫 화면에서 고정 버튼 위에 보인다. 줄 전체가 44px 누르는 자리다. */}
          {!monitor && (
            <label className="flex min-h-11 cursor-pointer items-start gap-3 sm:min-h-9">
              <input type="checkbox" checked={alertOnDown} onChange={(event) => setAlertOnDown(event.target.checked)} className="icon-lead h-4 w-4 shrink-0 cursor-pointer accent-accent" />
              <OptionText title="장애가 생기면 알림" description={noChannel ? ALERT_ON_DOWN.noChannel : push ? ALERT_ON_DOWN.push : ALERT_ON_DOWN.check} />
            </label>
          )}
          {draft.type === 'http' && (
            <HttpAdvanced draft={draft} errors={errors} fieldId={fieldId} update={update} open={advancedOpen} onOpenChange={setAdvancedOpen} />
          )}
        </fieldset>
        </div>
        <div className="flex justify-end gap-2 border-t border-border px-6 py-4">
          <Button type="button" variant="secondary" onClick={onClose} disabled={saving}>취소</Button>
          <Button type="submit" loading={saving}>
            {!monitor && <Plus />}
            {monitor ? '저장' : '모니터 추가'}
          </Button>
        </div>
      </form>
      {leave.dialog}
    </dialog>
  );
}

/** HTTP 요청·응답 검사. 대부분 기본값으로 충분하므로 접어 두고, 바꾼 설정만 요약해 보여 준다. */
function HttpAdvanced({ draft, errors, fieldId, update, open, onOpenChange }: {
  draft: MonitorDraft;
  errors: DraftErrors;
  fieldId: (key: keyof MonitorDraft) => string;
  update: <K extends keyof MonitorDraft>(key: K, value: MonitorDraft[K]) => void;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const summary = advancedSummary(draft);
  return (
    <details open={open} onToggle={(event) => onOpenChange(event.currentTarget.open)} className="group">
      <summary className="-mx-3 flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-md px-3 type-control text-text transition-colors hover:bg-hover-fill active:bg-press-fill sm:min-h-9">
        고급 설정
        {summary && <span className="min-w-0 truncate type-caption text-text-muted">{summary}</span>}
        <ChevronDown className="ml-auto shrink-0 text-text-faint transition-transform group-open:rotate-180" />
      </summary>
      <div className="space-y-heading pt-2">
        <Field label="응답 키워드" htmlFor={fieldId('keyword')} hint="응답 바디의 처음 64KB에서 찾고, 조건과 다르면 실패로 기록합니다">
          <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-2">
            <Select aria-label="키워드 조건" value={draft.keywordMode} onChange={(event) => update('keywordMode', event.target.value as UptimeKeywordMode)}>
              <option value="contains">포함</option>
              <option value="absent">미포함</option>
            </Select>
            <Input id={fieldId('keyword')} value={draft.keyword} onChange={(event) => update('keyword', event.target.value)} placeholder="예: ok" />
          </div>
        </Field>
        {draft.keyword.trim() && (
          <label className="flex items-center gap-3">
            <input type="checkbox" checked={draft.keywordCaseSensitive} onChange={(event) => update('keywordCaseSensitive', event.target.checked)} className="h-4 w-4 shrink-0 cursor-pointer accent-accent" />
            <span className="type-body text-text-muted">대소문자 구분</span>
          </label>
        )}
        <Field label="메서드" htmlFor={fieldId('method')}>
          <Select id={fieldId('method')} value={draft.method} onChange={(event) => update('method', event.target.value)}>
            {METHODS.map(method => <option key={method} value={method}>{method}</option>)}
          </Select>
        </Field>
        <Field label="헤더" htmlFor={fieldId('headers')} error={errors.headers}
          hint={draft.headers.includes(MASKED) ? `${MASKED}로 가린 값은 그대로 두면 저장된 값을 유지합니다.` : null}>
          <Textarea id={fieldId('headers')} mono rows={3} className="resize-y" invalid={Boolean(errors.headers)} value={draft.headers} onChange={(event) => update('headers', event.target.value)} placeholder="Authorization: Bearer …" />
        </Field>
        {BODY_METHODS.has(draft.method) && (
          <Field label="바디" htmlFor={fieldId('body')}>
            <Textarea id={fieldId('body')} mono rows={3} className="resize-y" value={draft.body} onChange={(event) => update('body', event.target.value)} placeholder={'{"ping": true}'} />
          </Field>
        )}
      </div>
    </details>
  );
}
