import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import type { AppSettings } from '../../../services/api';
import { Button, Input, LoadErrorBanner, PageHeader, Section } from '../../../components/common';
import { useAuth } from '../../../contexts/AuthContext';
import { useLeaveGuard } from '../../../hooks/useLeaveGuard';
import { env } from '../../../config/env';
import { getErrorMessage } from '../../../utils/errors';
import { UserDialog } from '../../users/UserDialogs';
import { Field } from '../../alerts/components/FormLayout';
import { formatDuration } from '../../../utils/incidentFormat';
import { isFromEnv, readSetting, RETENTION_KEYS, SETTING_LABEL, settingName, settingValueLabel, shortenWarning, type ChoiceKey, type SettingKey, type SettingValues } from '../settingsSave';
import { objectParticle } from '../../incidents/ackText';
import { AccountSection } from './AccountSection';
import { ChoiceEditor, SwitchRow, ValueRow, type Draft } from './SettingRow';

/** 모든 계정 삭제 창에 직접 입력해야 하는 낱말. 모든 계정을 지우는 일이라 버튼 한 번으로 끝나지 않게 한다. */
const RESET_WORD = '삭제';

/** 무엇이 지워지고 무엇이 남는지. 구역과 확인 창이 같은 말을 쓴다. */
const RESET_SCOPE = '모든 계정과 API 토큰을 지웁니다. 서버, 알림, 설정, 수집한 데이터는 남습니다';

const GROUPS: { title: string; keys: readonly SettingKey[] }[] = [
  { title: '모니터링', keys: ['consecutiveFailures', 'ackNotify', 'collectInterval'] },
  { title: '데이터 보존', keys: RETENTION_KEYS },
];

export type SaveSetting = <K extends SettingKey>(key: K, value: SettingValues[K]) => Promise<void>;

interface SettingsViewProps {
  /** null = 서버 값을 받지 못했다(불러오는 중이거나 실패). 이때는 조작부를 그리지 않는다. */
  settings: AppSettings | null;
  loading: boolean;
  loadError: string | null;
  onRetryLoad: () => void;
  /** 저장에 성공하면 끝나고, 실패하면 던진다. 성공한 뒤에만 `settings`가 바뀐다. */
  onSave: SaveSetting;
  /** 실패는 스스로 알린다(던지지 않는다). */
  onReset: () => Promise<void>;
}

/** 저장했지만 다시 시작하기 전이라 아직 쓰이지 않는 수집 주기. */
function pendingInterval({ system }: AppSettings): string | undefined {
  const running = system.runningCollectInterval;
  if (!running || running === system.collectInterval) return undefined;
  return `지금은 ${formatDuration(running, { exact: true })} 간격입니다. EveryUp을 다시 시작하면 바뀝니다.`;
}

/**
 * 모두에게 적용되는 값. 평소에는 지금 값만 보이고, 줄을 누르면 그 자리에서 펼쳐 바꾸고 저장한다. 한 번에 한 줄만 펼친다.
 * 고르기만 하고 저장하지 않은 채 다른 줄을 열거나 화면을 떠나면 먼저 묻는다(useLeaveGuard).
 */
function useSettingEditor(settings: AppSettings | null, onSave: SaveSetting) {
  const rowId = useId();
  const [open, setOpen] = useState<ChoiceKey | 'theme' | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [ack, setAck] = useState<{ to: boolean; saving: boolean; error?: string } | null>(null);
  const [saved, setSaved] = useState<SettingKey | null>(null);
  const editing = open !== 'theme' ? open : null;
  // 입력한 것도 닫는 것도 없는 화면이라, 공용 문구 대신 무엇이 그대로 남는지 묻는다.
  const name = editing ? settingName(editing) : '';
  const leave = useLeaveGuard(Boolean(settings && editing && draft && draft.value !== readSetting(settings, editing)), undefined, {
    title: `${name}${objectParticle(name)} 바꾸지 않을까요?`, message: '저장하지 않은 값은 사라집니다.', confirmLabel: '바꾸지 않기', cancelLabel: '계속 고르기',
  });

  // 저장·취소·Escape로 접으면 누른 버튼이 함께 사라진다. 포커스를 그 줄로 돌려보낸다.
  const focusRow = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (open || !focusRow.current) return;
    document.getElementById(focusRow.current)?.focus();
    focusRow.current = null;
  }, [open]);

  const show = (next: ChoiceKey | 'theme' | null) => {
    if (!next) focusRow.current = `${rowId}-${open}`;
    setSaved(null);
    setDraft(settings && next && next !== 'theme' ? { value: readSetting(settings, next), saving: false } : null);
    setOpen(next);
  };
  /** 버리는 뜻이 이름에 없는 길(다른 줄 열기, 같은 줄 다시 누르기, Escape)은 묻고, `취소`는 묻지 않는다(DESIGN.md §6). */
  const request = (next: ChoiceKey | 'theme' | null) => { if (!draft?.saving) leave.dismiss(() => show(next)); };

  const save = async () => {
    if (!editing || !draft) return;
    setDraft({ value: draft.value, saving: true });
    try {
      await onSave(editing, draft.value as never);
      show(null);
      setSaved(editing);
    } catch (error) {
      setDraft({ value: draft.value, saving: false, error: getErrorMessage(error) });
    }
  };
  const saveAck = async (to: boolean) => {
    setSaved(null);
    setAck({ to, saving: true, error: ack?.error });
    try {
      await onSave('ackNotify', to);
      setAck(null);
      setSaved('ackNotify');
    } catch (error) {
      setAck({ to, saving: false, error: getErrorMessage(error) });
    }
  };

  const status = !settings ? undefined
    : editing && draft ? shortenWarning(settings, editing, draft.value)
      : saved ? `저장했습니다: ${settingName(saved)} ${settingValueLabel(saved, readSetting(settings, saved))}` : undefined;
  return {
    open, draft, ack, saved, status, leave, save, saveAck,
    idOf: (key: ChoiceKey | 'theme') => `${rowId}-${key}`,
    setDraft: (value: Draft['value']) => setDraft({ value, saving: false }),
    toggle: (key: ChoiceKey | 'theme') => request(open === key ? null : key),
    cancel: () => show(null),
    onKeyDown: (event: KeyboardEvent) => {
      // 힌트를 닫은 Escape는 그대로 둔다. 기본 동작도 막아야 한다: 같은 키가 방금 연 확인 창까지 닫는다.
      if (event.key !== 'Escape' || !open || event.defaultPrevented) return;
      event.preventDefault();
      request(null);
    },
  };
}

function SystemRow({ setting, settings, editor }: { setting: SettingKey; settings: AppSettings | null; editor: ReturnType<typeof useSettingEditor> }) {
  const { isAdmin } = useAuth();
  const label = SETTING_LABEL[setting];
  const saved = editor.saved === setting;
  if (!settings) return <ValueRow label={label} chevronSpace={isAdmin} />;
  if (isFromEnv(settings, setting)) {
    // 수집 주기는 지금 쓰는 값이 환경변수 값이다. API로 저장한 값은 쓰이지 않는다.
    const value = (setting === 'collectInterval' && settings.system.runningCollectInterval) || readSetting(settings, setting);
    return <ValueRow label={label} scope="환경변수로 정함" value={settingValueLabel(setting, value)} chevronSpace={isAdmin} />;
  }
  const value = readSetting(settings, setting);
  const note = setting === 'collectInterval' ? pendingInterval(settings) : undefined;
  if (!isAdmin) return <ValueRow label={label} value={settingValueLabel(setting, value)} note={note} />;
  if (setting === 'ackNotify') {
    const { ack } = editor;
    // 저장하는 동안은 누른 쪽을, 실패하면 이전 값을 보인다.
    return <SwitchRow label={label} checked={ack?.saving ? ack.to : Boolean(value)} saving={ack?.saving ?? false} saved={saved} error={ack?.error}
      onChange={(on) => void editor.saveAck(on)} onRetry={() => void editor.saveAck(ack?.to ?? !value)} />;
  }
  const id = editor.idOf(setting);
  return (
    <ValueRow id={id} label={label} note={note} value={settingValueLabel(setting, value)} saved={saved} open={editor.open === setting} onToggle={() => editor.toggle(setting)}>
      {editor.draft && <ChoiceEditor id={id} setting={setting} settings={settings} draft={editor.draft}
        onChange={editor.setDraft} onSave={() => void editor.save()} onCancel={editor.cancel} />}
    </ValueRow>
  );
}

/**
 * 환경 설정 첫 화면(DESIGN.md §3.12). 왼쪽은 모두에게 적용되는 값, 오른쪽은 나에게만 적용되는 값이다. 좁으면 왼쪽 다음에 오른쪽이 온다.
 * 하위 화면(사용자, API 토큰, 감사 로그, 점검 시간)은 사이드바와 모바일 더보기에서 간다. 여기서 다시 늘어놓지 않는다.
 */
export function SettingsView({ settings, loading, loadError, onRetryLoad, onSave, onReset }: SettingsViewProps) {
  const { user, isAdmin, logout } = useAuth();
  const [resetOpen, setResetOpen] = useState(false);
  const editor = useSettingEditor(settings, onSave);
  const admins = user?.admins?.length ? `관리자(${user.admins.join(', ')})` : '관리자';

  return (
    // Escape는 펼친 줄 어디에 있든 접는다. 안의 버튼이 조작이고 이 div는 키를 받기만 한다.
    // react-doctor-disable-next-line no-static-element-interactions
    <div className="page-stack" onKeyDown={editor.onKeyDown}>
      <PageHeader menu title="환경 설정" />
      <p role="status" className="sr-only">{editor.status}</p>

      {/* 둘째 행이 남는 높이를 갖는다: 오른쪽 카드가 길어져도 왼쪽 두 구역이 벌어지지 않는다. */}
      <div className="grid gap-x-10 gap-y-section xl:grid-cols-[minmax(0,1fr)_22rem] xl:grid-rows-[auto_1fr]">
        {loadError && !settings ? (
          <Section title="모니터링과 데이터 보존">
            <LoadErrorBanner title="설정을 불러오지 못했습니다" message={loadError} onRetry={onRetryLoad} retrying={loading} />
          </Section>
        ) : (
          <div className="min-w-0 space-y-section" aria-busy={!settings}>
            {!settings && <span className="sr-only">불러오는 중…</span>}
            {GROUPS.map(({ title, keys }) => (
              <Section key={title} title={title}>
                <ul className="border-b border-border">
                  {keys.map((key) => <li key={key} className="border-t border-border"><SystemRow setting={key} settings={settings} editor={editor} /></li>)}
                </ul>
              </Section>
            ))}
          </div>
        )}
        <AccountSection themeId={editor.idOf('theme')} themeOpen={editor.open === 'theme'} onThemeToggle={() => editor.toggle('theme')}
          onLogout={() => editor.leave.dismiss(logout)} />
        {isAdmin ? (
          // 중립 섹션 + 붉은 글자 버튼(DESIGN.md §9 위험 구역 스타일 금지)
          <Section title="모든 계정 삭제">
            <div className="flex flex-wrap items-center justify-between gap-heading border-y border-border px-4 py-3">
              <p className="min-w-0 flex-1 basis-64 type-body text-pretty text-text-muted">
                {env.useMock ? `${RESET_SCOPE}. 데모에서는 쓸 수 없습니다.` : RESET_SCOPE}
              </p>
              <Button variant="destructive" size="sm" onClick={() => setResetOpen(true)} disabled={env.useMock}>모든 계정 삭제</Button>
            </div>
          </Section>
        ) : <p className="px-4 wrap-anywhere type-body text-text-muted">설정을 바꾸려면 {admins}에게 요청하세요</p>}
      </div>

      {editor.leave.dialog}
      {resetOpen && <ResetAccountDialog onClose={() => setResetOpen(false)} onConfirm={onReset} />}
    </div>
  );
}

/** 모든 계정 삭제 확인. 되돌릴 수 없으므로 `삭제`를 직접 입력해야 버튼이 켜진다. */
function ResetAccountDialog({ onClose, onConfirm }: { onClose: () => void; onConfirm: () => Promise<void> }) {
  const id = useId();
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const confirmed = typed.trim() === RESET_WORD;
  const submit = async () => {
    if (!confirmed) return;
    setBusy(true);
    try { await onConfirm(); } finally { setBusy(false); }
  };
  return (
    <UserDialog danger title="모든 계정을 삭제할까요?" description={`되돌릴 수 없습니다. ${RESET_SCOPE}.`} onClose={onClose} busy={busy} onSubmit={() => void submit()}
      footer={<>
        <Button type="button" variant="secondary" onClick={onClose}>취소</Button>
        <Button type="submit" variant="danger" disabled={!confirmed} loading={busy}>모든 계정 삭제</Button>
      </>}>
      <p className="type-body text-text-muted">모두 로그아웃되고, 다음에 처음 접속한 사람이 관리자 계정을 만듭니다.</p>
      <Field label={`확인하려면 "${RESET_WORD}"를 입력하세요`} htmlFor={`${id}-word`}>
        <Input id={`${id}-word`} data-autofocus autoComplete="off" spellCheck={false} value={typed} placeholder={RESET_WORD} onChange={(event) => setTyped(event.target.value)} />
      </Field>
    </UserDialog>
  );
}
