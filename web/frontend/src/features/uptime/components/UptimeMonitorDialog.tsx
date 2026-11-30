import { useEffect, useId, useRef, useState } from 'react';
import { toast } from 'react-hot-toast';
import { Button, Input, OptionText, Select, IconButton, Textarea } from '../../../components/common';
import { SCRIM_MODAL_DIALOG } from '../../../hooks/useOverlay';
import { useModalDialog } from '../../../hooks/useModalDialog';
import { api, type UptimeKeywordMode, type UptimeMonitor, type UptimeMonitorInput, type UptimeMonitorType } from '../../../services/api';
import { ApiError, getErrorMessage } from '../../../utils/errors';
import { Field } from '../../alerts/components/FormLayout';
import { ApplyScope } from '../../connections/ApplyScope';
import { APPLY_SCOPE, connectAction } from '../../connections/connectCopy';
import { splitSeconds, UNIT_LABEL, UNIT_SECONDS, type TimeUnit } from '../monitorKind';
import { ChevronDown, Plus, X } from 'lucide-react';

type MonitorDraft = {
  name: string;
  type: UptimeMonitorType;
  target: string;
  port: string;
  /** HTTP만. 이 코드가 아니면 실패다(기본 200). */
  expectedStatus: string;
  interval: string;
  /** 초. API는 ms라 저장할 때 바꾼다 — 주기와 같은 단위로 보여 주려고. */
  timeout: string;
  // 아래는 HTTP의 "고급" 영역이다.
  method: string;
  /** 한 줄에 `이름: 값` 하나. */
  headers: string;
  body: string;
  keyword: string;
  keywordMode: UptimeKeywordMode;
  keywordCaseSensitive: boolean;
  /** 하트비트만. 작업 주기는 하루·한 시간 단위가 흔해 단위를 고른다. */
  every: string;
  everyUnit: TimeUnit;
  grace: string;
  graceUnit: TimeUnit;
};

const EMPTY_DRAFT: MonitorDraft = {
  name: '', type: 'http', target: '', port: '443', expectedStatus: '200', interval: '30', timeout: '5',
  method: 'GET', headers: '', body: '', keyword: '', keywordMode: 'contains', keywordCaseSensitive: false,
  every: '1', everyUnit: 'day', grace: '30', graceUnit: 'min',
};

const MAX_PUSH_WAIT = 31 * 86_400;
const toSeconds = (amount: string, unit: TimeUnit) => Number(amount) * UNIT_SECONDS[unit];
const ALERT_ON_DOWN = {
  check: '연속으로 실패하면 한 번, 복구되면 한 번 켜진 모든 채널로 보냅니다. 알림 규칙에서 바꿀 수 있습니다.',
  push: '신호가 늦거나 작업이 실패를 알리면 한 번, 다시 신호가 오면 한 번 켜진 모든 채널로 보냅니다. 알림 규칙에서 바꿀 수 있습니다.',
};

const METHODS = ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'];
const BODY_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
/** 서버가 인증류 헤더 값을 가리는 표시. 그대로 저장하면 원래 값이 유지된다. */
const MASKED = '***';

/** 서버가 주소를 거부한 오류. 문구(내부 주소는 켜는 방법까지)는 공용 오류 매핑에 있고, 여기서는 주소 칸 아래에 둔다. */
const TARGET_ERROR_CODES = new Set(['PRIVATE_TARGET_BLOCKED', 'METADATA_TARGET_BLOCKED']);

const formatHeaders = (headers?: Record<string, string>) => Object.entries(headers ?? {}).map(([name, value]) => `${name}: ${value}`).join('\n');

/** `이름: 값` 줄을 헤더로. 형식이 틀린 줄이 있으면 null. */
function parseHeaders(text: string): Record<string, string> | null {
  const headers: Record<string, string> = {};
  for (const line of text.split('\n').map(row => row.trim()).filter(Boolean)) {
    const colon = line.indexOf(':');
    const name = line.slice(0, colon).trim();
    if (colon < 1 || !/^[!#$%&'*+.^_`|~\w-]+$/.test(name)) return null;
    headers[name] = line.slice(colon + 1).trim();
  }
  return headers;
}

/** 접힌 "고급" 옆에 기본값과 다른 설정만 보여 준다. */
function advancedSummary(draft: MonitorDraft): string {
  const headerCount = Object.keys(parseHeaders(draft.headers) ?? {}).length;
  return [
    draft.keyword.trim() && `키워드 ${draft.keywordMode === 'absent' ? '없어야 함' : '있어야 함'}`,
    draft.method !== 'GET' && draft.method,
    headerCount > 0 && `헤더 ${headerCount}개`,
  ].filter(Boolean).join(' · ');
}

type DraftErrors = Partial<Record<keyof MonitorDraft, string>>;

const isInteger = (value: string, min: number, max = Infinity) => /^\d+$/.test(value.trim()) && Number(value) >= min && Number(value) <= max;

// 브라우저 기본 검증(말풍선) 대신 입력 아래에 오류를 둔다(폼은 noValidate, UI/UX 점검 A5). 조건은 이전 required·min·max·pattern과 같다.
function validate(draft: MonitorDraft): DraftErrors {
  const errors: DraftErrors = {};
  if (!draft.name.trim()) errors.name = '이름을 입력하세요';
  if (draft.type === 'push') {
    const every = toSeconds(draft.every, draft.everyUnit);
    if (!isInteger(draft.every, 1) || every < 30 || every > MAX_PUSH_WAIT) errors.every = '30초에서 31일 사이로 입력하세요';
    if (!isInteger(draft.grace, 0) || toSeconds(draft.grace, draft.graceUnit) > MAX_PUSH_WAIT) errors.grace = '0에서 31일 사이로 입력하세요';
    return errors;
  }
  if (draft.type === 'http') {
    if (!/^https?:\/\/\S+$/i.test(draft.target.trim())) errors.target = 'http:// 또는 https://로 시작하는 주소를 입력하세요';
    if (!isInteger(draft.expectedStatus, 100, 599)) errors.expectedStatus = '100~599 사이의 상태 코드를 입력하세요';
    if (!parseHeaders(draft.headers)) errors.headers = '한 줄에 하나씩 "이름: 값" 형식으로 입력하세요';
  } else {
    if (!draft.target.trim()) errors.target = '호스트를 입력하세요';
    if (draft.type === 'tcp' && !isInteger(draft.port, 1, 65535)) errors.port = '1~65535 사이의 포트를 입력하세요';
  }
  if (!isInteger(draft.interval, 5)) errors.interval = '5초 이상의 정수를 입력하세요';
  if (!(Number(draft.timeout) >= 0.1)) errors.timeout = '0.1초 이상으로 입력하세요';
  return errors;
}

const FIELD_ORDER: (keyof MonitorDraft)[] = ['name', 'target', 'port', 'expectedStatus', 'interval', 'timeout', 'headers', 'every', 'grace'];

function draftOf(monitor: UptimeMonitor): MonitorDraft {
  const every = splitSeconds(monitor.interval);
  const grace = monitor.gracePeriod ? splitSeconds(monitor.gracePeriod) : { amount: 0, unit: 'min' as const };
  return {
    name: monitor.name,
    type: monitor.type,
    target: monitor.url,
    port: String(monitor.port ?? 443),
    expectedStatus: String(monitor.expectedStatus || 200),
    interval: String(monitor.interval),
    timeout: String(monitor.timeout / 1000),
    method: monitor.method || 'GET',
    headers: formatHeaders(monitor.headers),
    body: monitor.body ?? '',
    keyword: monitor.keyword ?? '',
    keywordMode: monitor.keywordMode ?? 'contains',
    keywordCaseSensitive: monitor.keywordCaseSensitive ?? false,
    every: String(every.amount), everyUnit: every.unit,
    grace: String(grace.amount), graceUnit: grace.unit,
  };
}

/** 저장할 값. 하트비트는 주소·타임아웃이 없고 주기·유예를 초로 보낸다. */
function inputOf(draft: MonitorDraft): UptimeMonitorInput {
  const base = { name: draft.name.trim(), type: draft.type };
  if (draft.type === 'push') return { ...base, interval: toSeconds(draft.every, draft.everyUnit), gracePeriod: toSeconds(draft.grace, draft.graceUnit) };
  const keyword = draft.keyword.trim();
  return {
    ...base,
    ...(draft.type === 'http' ? {
      url: draft.target.trim(),
      expectedStatus: Number(draft.expectedStatus),
      method: draft.method,
      headers: parseHeaders(draft.headers) ?? {},
      body: BODY_METHODS.has(draft.method) ? draft.body : '',
      keyword,
      keywordMode: draft.keywordMode,
      keywordCaseSensitive: Boolean(keyword) && draft.keywordCaseSensitive,
    } : draft.type === 'tcp'
      ? { host: draft.target.trim(), port: Number(draft.port) }
      : { host: draft.target.trim() }),
    interval: Number(draft.interval),
    timeout: Math.round(Number(draft.timeout) * 1000),
  };
}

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
      <Field label="유예 시간" htmlFor={fieldId('grace')} error={errors.grace} hint="주기가 지나도 이만큼 더 기다립니다.">
        <DurationInput id={fieldId('grace')} label="유예 시간" amount={draft.grace} unit={draft.graceUnit} invalid={Boolean(errors.grace)}
          onAmount={(value) => update('grace', value)} onUnit={(value) => update('graceUnit', value)} />
      </Field>
    </div>
  );
}

/** HTTP·TCP·Ping의 대상·주기·타임아웃. */
function CheckFields({ draft, errors, fieldId, update }: FieldsProps) {
  return <>
    <Field label={draft.type === 'http' ? 'URL' : '호스트'} htmlFor={fieldId('target')} required error={errors.target}>
      <Input id={fieldId('target')} mono type={draft.type === 'http' ? 'url' : 'text'} invalid={Boolean(errors.target)} value={draft.target} onChange={(event) => update('target', event.target.value)} placeholder={draft.type === 'http' ? 'https://api.example.com/health' : 'db.example.com'} />
    </Field>
    {draft.type === 'tcp' && (
      <Field label="포트" htmlFor={fieldId('port')} required error={errors.port}>
        <Input id={fieldId('port')} type="number" inputMode="numeric" invalid={Boolean(errors.port)} value={draft.port} onChange={(event) => update('port', event.target.value)} />
      </Field>
    )}
    {draft.type === 'http' && (
      <Field label="기대 상태 코드" htmlFor={fieldId('expectedStatus')} required error={errors.expectedStatus} hint="응답 코드가 이 값과 다르면 실패로 기록합니다.">
        <Input id={fieldId('expectedStatus')} type="number" inputMode="numeric" invalid={Boolean(errors.expectedStatus)} value={draft.expectedStatus} onChange={(event) => update('expectedStatus', event.target.value)} />
      </Field>
    )}
    <div className="grid grid-cols-2 gap-3">
      <Field label="주기 (초)" htmlFor={fieldId('interval')} required error={errors.interval}>
        <Input id={fieldId('interval')} type="number" inputMode="numeric" invalid={Boolean(errors.interval)} value={draft.interval} onChange={(event) => update('interval', event.target.value)} />
      </Field>
      <Field label="타임아웃 (초)" htmlFor={fieldId('timeout')} required error={errors.timeout}>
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
  const [draft, setDraft] = useState<MonitorDraft>(() => monitor ? draftOf(monitor) : EMPTY_DRAFT);
  const push = draft.type === 'push';
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<DraftErrors>({});
  const id = useId();
  const fieldId = (key: keyof MonitorDraft) => `${id}-${key}`;
  // 추가할 때만 묻는다. 켜진 채널이 있으면 기본으로 켠다 — 모니터는 "다운되면 알려 달라"가 존재 이유다.
  const [alertOnDown, setAlertOnDown] = useState(false);
  useEffect(() => {
    if (monitor) return;
    let active = true;
    api.getNotificationChannels()
      .then(channels => { if (active) setAlertOnDown(channels.some(channel => channel.isEnabled)); })
      .catch(() => { /* 채널을 못 읽으면 꺼 둔다. 사용자가 직접 켤 수 있다. */ });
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
        // 저장 중에는 fieldset이 꺼져 있다. 다시 켜진 뒤에 포커스한다.
        requestAnimationFrame(() => document.getElementById(fieldId('target'))?.focus());
      } else {
        toast.error(getErrorMessage(error));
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
      onCancel={(event) => { event.preventDefault(); if (!saving) onClose(); }}
      onClick={(event) => { if (event.target === event.currentTarget && !saving) onClose(); }}
      className={`m-auto max-h-[calc(100dvh-2rem)] w-full max-w-lg overflow-y-auto rounded-xl border border-border bg-surface shadow-lg ${SCRIM_MODAL_DIALOG}`}
    >
      <form onSubmit={submit} noValidate>
        <div className="flex items-center justify-between gap-3 border-b border-border px-6 py-4">
          <div>
            <h2 id="uptime-monitor-dialog-title" className="type-card-title text-text">
              {monitor ? '업타임 모니터 수정' : connectAction('uptime')}
            </h2>
            <p className="mt-intra type-body text-text-muted">주소를 직접 확인하거나, 정기 작업이 보내는 신호를 받습니다.</p>
          </div>
          <IconButton icon={X} label="닫기" tone="quiet" size="sm" onClick={onClose} disabled={saving} />
        </div>
        <fieldset disabled={saving} className="space-y-heading p-6">
          {!monitor && <ApplyScope>{push ? APPLY_SCOPE.uptimePush : APPLY_SCOPE.uptime}</ApplyScope>}
          <Field label="이름" htmlFor={fieldId('name')} required error={errors.name}>
            <Input id={fieldId('name')} invalid={Boolean(errors.name)} value={draft.name} onChange={(event) => update('name', event.target.value)} placeholder="예: 공개 API" />
          </Field>
          <Field label="체크 방식" htmlFor={fieldId('type')} hint={push ? '백업 같은 정기 작업이 끝날 때마다 EveryUp 주소를 호출합니다. 신호가 끊기면 장애로 기록합니다.' : undefined}>
            <Select id={fieldId('type')} aria-label="체크 방식" value={draft.type} onChange={(event) => update('type', event.target.value as UptimeMonitorType)} disabled={Boolean(monitor)}>
              <option value="http">HTTP</option>
              <option value="tcp">TCP</option>
              <option value="icmp">Ping (ICMP)</option>
              <option value="push">하트비트 (작업이 신호를 보냄)</option>
            </Select>
          </Field>
          {push
            ? <PushFields draft={draft} errors={errors} fieldId={fieldId} update={update} />
            : <CheckFields draft={draft} errors={errors} fieldId={fieldId} update={update} />}
          {draft.type === 'http' && (
            <HttpAdvanced draft={draft} errors={errors} fieldId={fieldId} update={update} open={advancedOpen} onOpenChange={setAdvancedOpen} />
          )}
          {!monitor && (
            <label className="flex items-start gap-3">
              <input type="checkbox" checked={alertOnDown} onChange={(event) => setAlertOnDown(event.target.checked)} className="icon-lead h-4 w-4 shrink-0 cursor-pointer accent-accent" />
              <OptionText tone="secondary" title="다운되면 알림" description={push ? ALERT_ON_DOWN.push : ALERT_ON_DOWN.check} />
            </label>
          )}
        </fieldset>
        <div className="flex justify-end gap-2 border-t border-border px-6 py-4">
          <Button type="button" variant="secondary" onClick={onClose} disabled={saving}>취소</Button>
          <Button type="submit" loading={saving}>
            {!monitor && <Plus />}
            {monitor ? '저장' : '추가'}
          </Button>
        </div>
      </form>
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
      <summary className="-mx-3 flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-md px-3 type-control text-text transition-colors hover:bg-surface-hover sm:min-h-9">
        고급
        {summary && <span className="min-w-0 truncate type-caption text-text-muted">{summary}</span>}
        <ChevronDown className="ml-auto shrink-0 text-text-faint transition-transform group-open:rotate-180" />
      </summary>
      <div className="space-y-heading pt-2">
        <Field label="응답 키워드" htmlFor={fieldId('keyword')} hint="응답 앞 64KB에서 찾고, 조건에 맞지 않으면 실패로 기록합니다.">
          <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-2">
            <Select aria-label="키워드 조건" value={draft.keywordMode} onChange={(event) => update('keywordMode', event.target.value as UptimeKeywordMode)}>
              <option value="contains">있어야 함</option>
              <option value="absent">없어야 함</option>
            </Select>
            <Input id={fieldId('keyword')} value={draft.keyword} onChange={(event) => update('keyword', event.target.value)} placeholder="예: ok" />
          </div>
        </Field>
        {draft.keyword.trim() && (
          <label className="flex items-center gap-3">
            <input type="checkbox" checked={draft.keywordCaseSensitive} onChange={(event) => update('keywordCaseSensitive', event.target.checked)} className="h-4 w-4 shrink-0 cursor-pointer accent-accent" />
            <span className="type-body text-text-secondary">대소문자 구분</span>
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
          <Field label="본문" htmlFor={fieldId('body')}>
            <Textarea id={fieldId('body')} mono rows={3} className="resize-y" value={draft.body} onChange={(event) => update('body', event.target.value)} placeholder={'{"ping": true}'} />
          </Field>
        )}
      </div>
    </details>
  );
}
