import { useState } from 'react';
import { toast } from 'react-hot-toast';
import { Input, OptionText } from '../../components/common';
import { useAuth } from '../../contexts/AuthContext';
import { api } from '../../services/api';
import { getErrorMessage } from '../../utils/errors';
import { Field } from '../alerts/components/FormLayout';

/** 내 비밀번호 변경 폼의 상태와 칸. 대화 상자와 임시 비밀번호의 첫 로그인 화면(ForcedPasswordPage)이 같이 쓴다. */
export function usePasswordForm({ id, onDone }: { id: string; onDone: () => void }) {
  const { login } = useAuth();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [logoutOthers, setLogoutOthers] = useState(false);
  const [errors, setErrors] = useState<{ current?: string; next?: string; confirm?: string }>({});
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    const found = {
      current: current ? undefined : '현재 비밀번호를 입력하세요',
      next: next.length < 8 ? '8자 이상 입력하세요' : next === current ? '현재 비밀번호와 달라야 합니다' : undefined,
      confirm: confirm === next ? undefined : '새 비밀번호와 같지 않습니다',
    };
    setErrors(found);
    if (found.current || found.next || found.confirm) return;
    setBusy(true);
    try {
      login(await api.changePassword({ current_password: current, new_password: next, logout_others: logoutOthers }));
      toast.success('비밀번호를 바꿨습니다');
      onDone();
    } catch (error) {
      setErrors({ current: getErrorMessage(error) });
    } finally {
      setBusy(false);
    }
  };

  return {
    busy,
    submit: () => void submit(),
    fields: (
      <>
        <Field label="현재 비밀번호" htmlFor={`${id}-current`} error={errors.current}>
          <Input id={`${id}-current`} type="password" autoComplete="current-password" value={current} invalid={Boolean(errors.current)} onChange={(e) => setCurrent(e.target.value)} />
        </Field>
        <Field label="새 비밀번호" htmlFor={`${id}-new`} error={errors.next} hint="8자 이상">
          <Input id={`${id}-new`} type="password" autoComplete="new-password" value={next} invalid={Boolean(errors.next)} onChange={(e) => setNext(e.target.value)} />
        </Field>
        <Field label="새 비밀번호 확인" htmlFor={`${id}-confirm`} error={errors.confirm}>
          <Input id={`${id}-confirm`} type="password" autoComplete="new-password" value={confirm} invalid={Boolean(errors.confirm)} onChange={(e) => setConfirm(e.target.value)} />
        </Field>
        <label className="flex min-h-11 cursor-pointer items-start gap-3">
          <input type="checkbox" checked={logoutOthers} onChange={(e) => setLogoutOthers(e.target.checked)} className="icon-lead h-4 w-4 shrink-0 cursor-pointer accent-accent" />
          <OptionText title="다른 기기에서 로그아웃" description="이 브라우저를 뺀 모든 로그인을 끊습니다." />
        </label>
      </>
    ),
  };
}
