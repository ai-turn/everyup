import { useState } from 'react';
import { toast } from 'react-hot-toast';
import { Input } from '../../components/common';
import { useAuth } from '../../contexts/AuthContext';
import { api } from '../../services/api';
import { ApiError, getErrorMessage } from '../../utils/errors';
import { Field } from '../alerts/components/FormLayout';
import { passwordError } from './passwordRule';

type Errors = { current?: string; next?: string; confirm?: string };

/**
 * 내 비밀번호 변경 폼의 상태와 칸. 대화 상자와 임시 비밀번호의 첫 로그인 화면(ForcedPasswordPage)이 같이 쓴다.
 * 첫 로그인 화면에서는 지금 비밀번호가 관리자에게 받은 임시 비밀번호라 칸 이름과 오류도 그 말을 쓴다.
 */
export function usePasswordForm({ id, onDone }: { id: string; onDone: () => void }) {
  const { user, login } = useAuth();
  const currentLabel = user?.must_change_password ? '임시 비밀번호' : '현재 비밀번호';
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [logoutOthers, setLogoutOthers] = useState(false);
  const [errors, setErrors] = useState<Errors>({});
  const [busy, setBusy] = useState(false);

  // 오류를 띄우면 첫 오류 칸으로 포커스를 옮긴다(DESIGN.md §6). 제출 버튼에 남으면 무엇이 틀렸는지 듣지 못한다.
  const show = (found: Errors) => {
    setErrors(found);
    const first = (['current', 'next', 'confirm'] as const).find((key) => found[key]);
    if (first) document.getElementById(`${id}-${first === 'next' ? 'new' : first}`)?.focus();
  };

  const submit = async () => {
    const found: Errors = {
      current: current ? undefined : `${currentLabel}를 입력하세요`,
      next: passwordError(next, '새 비밀번호') ?? (next === current ? `${currentLabel}와 다른 비밀번호를 입력하세요` : undefined),
      confirm: confirm === next ? undefined : '새 비밀번호를 한 번 더 똑같이 입력하세요',
    };
    if (found.current || found.next || found.confirm) { show(found); return; }
    setErrors({});
    setBusy(true);
    try {
      login(await api.changePassword({ current_password: current, new_password: next, logout_others: logoutOthers }));
      toast.success('비밀번호를 변경했습니다');
      onDone();
    } catch (error) {
      // 칸에 속한 실패는 지금 비밀번호가 틀린 것 하나다. 나머지(연결·서버 실패)는 칸 밖의 실패 알림이다:
      // 대화 상자에서는 창 맨 아래의 role=alert 문단, 첫 로그인 화면에서는 토스트다(DESIGN.md §6, §7).
      if (error instanceof ApiError && error.code === 'WRONG_PASSWORD') show({ current: `${currentLabel}가 맞지 않습니다. 다시 입력하세요` });
      else toast.error(getErrorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  return {
    busy,
    /** 입력한 것이 있다. 창이 묻지 않고 닫히지 않게 한다(useLeaveGuard). */
    dirty: Boolean(current || next || confirm || logoutOthers),
    submit: () => void submit(),
    fields: (
      <>
        <Field label={currentLabel} htmlFor={`${id}-current`} required error={errors.current}>
          <Input id={`${id}-current`} name="current-password" type="password" autoComplete="current-password" data-autofocus value={current} invalid={Boolean(errors.current)}
            onChange={(e) => { setCurrent(e.target.value); setErrors({ ...errors, current: undefined }); }} />
        </Field>
        <Field label="새 비밀번호" htmlFor={`${id}-new`} required error={errors.next} hint="8자 이상">
          <Input id={`${id}-new`} name="new-password" type="password" autoComplete="new-password" value={next} invalid={Boolean(errors.next)}
            onChange={(e) => { setNext(e.target.value); setErrors({ ...errors, next: undefined }); }} />
        </Field>
        <Field label="새 비밀번호 확인" htmlFor={`${id}-confirm`} required error={errors.confirm}>
          <Input id={`${id}-confirm`} name="confirm-password" type="password" autoComplete="new-password" value={confirm} invalid={Boolean(errors.confirm)}
            onChange={(e) => { setConfirm(e.target.value); setErrors({ ...errors, confirm: undefined }); }} />
        </Field>
        <label className="flex max-sm:min-h-11 cursor-pointer items-start gap-3">
          <input type="checkbox" name="logout-others" checked={logoutOthers} onChange={(e) => setLogoutOthers(e.target.checked)} className="icon-lead h-4 w-4 shrink-0 cursor-pointer accent-accent" />
          <span className="type-label text-text">이 브라우저 말고 모든 곳에서 로그아웃</span>
        </label>
      </>
    ),
  };
}
