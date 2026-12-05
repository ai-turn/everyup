import { useEffect, useId, useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Button, Input } from '../../components/common';
import { useAuth } from '../../contexts/AuthContext';
import { api, type LinkInfo } from '../../services/api';
import { getErrorMessage } from '../../utils/errors';
import { Field } from '../../features/alerts/components/FormLayout';
import { usePasswordForm } from '../../features/users/usePasswordForm';
import { ROLE_LABEL } from '../../features/users/userDisplay';
import { CircleAlert, LoaderCircle } from 'lucide-react';
import logo from '../../assets/logo.webp';

/** 로그인 화면과 같은 가운데 카드. 로그인, 초대 수락, 비밀번호 재설정, 임시 비밀번호 변경이 쓴다. after는 카드 아래 흐름에 놓인다. */
export function AuthCard({ title, subtitle, children, after }: { title: string; subtitle?: ReactNode; children: ReactNode; after?: ReactNode }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-bg p-4">
      <div className="w-full max-w-[26rem]">
        <div className="mb-8 text-center">
          <div className="mb-heading inline-flex items-center gap-2 text-text">
            <img src={logo} alt="" className="h-6 w-6 rounded object-contain" />
            <span className="type-card-title">EveryUp</span>
          </div>
          <h1 className="type-page-title text-text">{title}</h1>
          {subtitle && <p className="mt-intra type-body text-text-muted">{subtitle}</p>}
        </div>
        <div className="flex flex-col gap-heading">
          <div className="space-y-heading rounded-xl border border-border bg-surface p-6 shadow-sm">{children}</div>
          {after}
        </div>
      </div>
    </div>
  );
}

function Alert({ children }: { children: ReactNode }) {
  return (
    <div role="alert" className="flex items-start gap-2 rounded-md bg-surface-hover px-3 py-2.5 type-body text-text">
      <CircleAlert className="icon-lead shrink-0 text-crit-text" />
      <span>{children}</span>
    </div>
  );
}

/**
 * 초대 링크(`/invite/:token`)와 비밀번호 재설정 링크(`/reset/:token`)의 공개 화면. 링크가 살아 있으면 누구의 링크인지 보이고,
 * 초대는 이름과 비밀번호를, 재설정은 비밀번호만 받는다. 마치면 그 계정으로 로그인된 채 개요로 간다.
 */
export function AccountLinkPage({ kind }: { kind: 'invite' | 'reset' }) {
  const { token = '' } = useParams();
  const { login } = useAuth();
  const navigate = useNavigate();
  const id = useId();
  const [info, setInfo] = useState<LinkInfo | null>(null);
  const [linkError, setLinkError] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [errors, setErrors] = useState<{ password?: string; confirm?: string; form?: string }>({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let alive = true;
    api.getLinkInfo(kind, token)
      .then((found) => { if (alive) { setInfo(found); setName(found.name); } })
      .catch((error) => { if (alive) setLinkError(getErrorMessage(error)); });
    return () => { alive = false; };
  }, [kind, token]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const found = {
      password: password.length < 8 ? '8자 이상 입력하세요' : undefined,
      confirm: confirm === password ? undefined : '비밀번호와 같지 않습니다',
    };
    setErrors(found);
    if (found.password || found.confirm) return;
    setSaving(true);
    try {
      login(await api.acceptLink(kind, token, { name: kind === 'invite' ? name : undefined, password }));
      navigate('/', { replace: true });
    } catch (error) {
      setErrors({ form: getErrorMessage(error) });
    } finally {
      setSaving(false);
    }
  };

  const title = kind === 'invite' ? '초대 수락' : '비밀번호 재설정';
  if (linkError) {
    return (
      <AuthCard title={title}>
        <Alert>{linkError}</Alert>
        <Link to="/login" className="inline-block type-body text-text underline underline-offset-2">로그인 화면으로</Link>
      </AuthCard>
    );
  }
  if (!info) {
    return <div className="flex min-h-screen items-center justify-center bg-bg"><LoaderCircle size={20} className="animate-spin text-text" /><span className="sr-only">링크를 확인하는 중</span></div>;
  }
  return (
    <AuthCard title={title} subtitle={<><span className="font-medium text-text">{info.username}</span> · {ROLE_LABEL[info.role]}</>}>
      {errors.form && <Alert>{errors.form}</Alert>}
      <form noValidate onSubmit={(event) => void submit(event)}>
        <fieldset disabled={saving} className="space-y-heading">
          {kind === 'invite' && (
            <Field label="이름" htmlFor={`${id}-name`} hint="다른 사용자에게 보이는 이름입니다.">
              <Input id={`${id}-name`} autoComplete="name" maxLength={100} value={name} onChange={(e) => setName(e.target.value)} />
            </Field>
          )}
          {/* 비밀번호 관리자가 계정을 알아보도록 로그인 ID를 숨은 칸으로 둔다. */}
          <input type="text" name="username" autoComplete="username" value={info.username} readOnly hidden />
          <Field label="비밀번호" htmlFor={`${id}-password`} required error={errors.password} hint="8자 이상">
            <Input id={`${id}-password`} type="password" autoComplete="new-password" autoFocus={kind === 'reset'} value={password}
              invalid={Boolean(errors.password)} onChange={(e) => setPassword(e.target.value)} />
          </Field>
          <Field label="비밀번호 확인" htmlFor={`${id}-confirm`} required error={errors.confirm}>
            <Input id={`${id}-confirm`} type="password" autoComplete="new-password" value={confirm}
              invalid={Boolean(errors.confirm)} onChange={(e) => setConfirm(e.target.value)} />
          </Field>
          <Button type="submit" loading={saving} className="mt-2 w-full">{kind === 'invite' ? '가입하고 시작' : '비밀번호 바꾸기'}</Button>
        </fieldset>
      </form>
    </AuthCard>
  );
}

/** 임시 비밀번호로 처음 들어오면 다른 화면 대신 이 화면만 보인다(서버도 비밀번호 변경 전에는 다른 요청을 막는다). */
export function ForcedPasswordPage() {
  const { user, logout } = useAuth();
  const id = useId();
  const form = usePasswordForm({ id, onDone: () => {} });
  return (
    <AuthCard title="새 비밀번호 정하기" subtitle={<>임시 비밀번호로 로그인했습니다. 계속하려면 비밀번호를 바꾸세요.</>}>
      <form noValidate onSubmit={(event) => { event.preventDefault(); form.submit(); }}>
        <fieldset disabled={form.busy} className="space-y-heading">
          <input type="text" name="username" autoComplete="username" value={user?.username ?? ''} readOnly hidden />
          {form.fields}
          <Button type="submit" loading={form.busy} className="mt-2 w-full">비밀번호 바꾸기</Button>
          <button type="button" onClick={logout} className="w-full type-body text-text-muted underline underline-offset-2 hover:text-text">로그아웃</button>
        </fieldset>
      </form>
    </AuthCard>
  );
}
