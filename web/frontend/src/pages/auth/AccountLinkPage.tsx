import { useEffect, useId, useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Button, Input, LoadErrorBanner } from '../../components/common';
import { useAuth } from '../../contexts/AuthContext';
import { api, type LinkInfo } from '../../services/api';
import { ApiError, getErrorMessage } from '../../utils/errors';
import { Field } from '../../features/alerts/components/FormLayout';
import { usePasswordForm } from '../../features/users/usePasswordForm';
import { ROLE_LABEL } from '../../features/users/userDisplay';
import { CircleAlert, LoaderCircle } from 'lucide-react';
import { BrandMark } from '../../components/layout/BrandMark';

/**
 * 로그인 화면과 같은 가운데 카드. 로그인, 초대 수락, 비밀번호 재설정, 임시 비밀번호 변경이 쓴다.
 * 가운데 정렬은 로고·제목·카드만 계산한다. `after`(계정 복구 안내)는 카드 바로 아래에 겹쳐 놓여, 펼쳐도 카드와 방금 누른 토글이
 * 제자리에 있고 문서 스크롤만 늘어난다. 예전에는 펼친 내용까지 가운데에 맞춰 토글이 손 밑에서 200px 넘게 위로 튀었다.
 */
export function AuthCard({ title, subtitle, children, after, alert = false }: {
  title: string; subtitle?: ReactNode; children?: ReactNode; after?: ReactNode;
  /** 제목이 실패를 말하는 화면(만료된 링크). 불러오는 표시 뒤에 바뀌므로 제목과 부제를 바로 읽힌다. */
  alert?: boolean;
}) {
  return (
    <AuthFrame>
      <div className="w-full max-w-[26rem]">
        <div className="mb-8 flex flex-col items-center gap-heading text-center">
          <BrandMark />
          <div role={alert ? 'alert' : undefined}>
            <h1 className="type-page-title text-text">{title}</h1>
            {subtitle && <p className="mt-intra type-body text-text-muted">{subtitle}</p>}
          </div>
        </div>
        {/* 할 일이 없는 화면(만료된 링크)은 카드 없이 제목과 부제만이다. */}
        {children && <div className="relative">
          <div className="flex flex-col gap-heading rounded-xl border border-border bg-surface p-6">{children}</div>
          {after && <div className="absolute inset-x-0 top-full pt-heading pb-4">{after}</div>}
        </div>}
      </div>
    </AuthFrame>
  );
}

/** 인증 화면의 바깥 틀: `main` 랜드마크, 휴대폰 도구 막대를 뺀 높이(`dvh`, 앱 셸과 같다). */
function AuthFrame({ children }: { children: ReactNode }) {
  return <main className="flex min-h-dvh items-center justify-center bg-bg p-4">{children}</main>;
}

/** 인증 화면 전체를 기다리는 동안의 표시. 400ms 안에 끝나면 나타나지 않는다(`appear-delayed`). */
export function AuthLoader({ label }: { label: string }) {
  return (
    <AuthFrame>
      <div className="appear-delayed">
        <LoaderCircle size={20} className="animate-spin text-text" />
        <span role="status" className="sr-only">{label}</span>
      </div>
    </AuthFrame>
  );
}

/** 폼 위의 실패 문단. 아이콘에만 색을 싣는다(§5.3). */
export function AuthAlert({ children }: { children: ReactNode }) {
  return (
    <div role="alert" className="flex items-start gap-3 rounded-md bg-surface-hover px-3 py-2.5 type-body text-text">
      <CircleAlert className="icon-lead text-crit-text" />
      <span>{children}</span>
    </div>
  );
}

/** 첫 오류 칸으로 포커스를 옮긴다(DESIGN.md §6). 제출 버튼에 남으면 무엇이 틀렸는지 듣지 못한다. */
function focusFirstError(errors: Record<string, string | undefined>, ids: Record<string, string>) {
  const first = Object.keys(ids).find((key) => errors[key]);
  if (first) document.getElementById(ids[first])?.focus();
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
  // expired: 만료·사용한 링크(LINK_INVALID)라 다시 시도해도 같다. 그 밖(연결·서버 실패)은 다시 시도할 수 있다.
  const [linkError, setLinkError] = useState<{ message: string; expired: boolean } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [retrying, setRetrying] = useState(false);
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [errors, setErrors] = useState<{ password?: string; confirm?: string; form?: string }>({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let alive = true;
    api.getLinkInfo(kind, token)
      .then((found) => { if (alive) { setInfo(found); setName(found.name); setLinkError(null); } })
      .catch((error) => { if (alive) setLinkError({ message: getErrorMessage(error), expired: error instanceof ApiError && error.code === 'LINK_INVALID' }); })
      .finally(() => { if (alive) setRetrying(false); });
    return () => { alive = false; };
  }, [kind, token, attempt]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    // 바쁜 버튼은 aria-disabled라 클릭을 무시하지만, 입력 칸의 Enter는 폼을 다시 제출한다.
    if (saving) return;
    const found = {
      password: password.length < 8 ? '비밀번호를 8자 이상 입력하세요' : undefined,
      confirm: confirm === password ? undefined : '비밀번호를 한 번 더 똑같이 입력하세요',
    };
    setErrors(found);
    if (found.password || found.confirm) {
      focusFirstError(found, { password: `${id}-password`, confirm: `${id}-confirm` });
      return;
    }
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
  // 만료·사용한 링크는 제목이 상태를 말한다. 예전에는 제목이 `초대 수락` 그대로라 쓸 수 있는 링크처럼 읽혔고, 무효라는 말은 카드 안 회색 상자에 있었다.
  // 초대받은 사람은 아직 비밀번호가 없어 로그인 화면이 막다른 길이다. 재설정은 비밀번호가 떠오르면 로그인하면 된다.
  if (linkError?.expired) {
    return (
      <AuthCard alert title="링크가 만료되었습니다" subtitle={<>
        관리자에게 새 링크를 요청하세요
        {kind === 'reset' && <span className="mt-heading flex justify-center"><Link to="/login" className="type-body text-text link-underline max-sm:min-h-11">로그인 화면으로</Link></span>}
      </>} />
    );
  }
  if (linkError) {
    return (
      <AuthCard title={title}>
        <LoadErrorBanner inline title="링크를 확인하지 못했습니다" message={linkError.message} retrying={retrying}
          onRetry={() => { setRetrying(true); setAttempt((n) => n + 1); }} />
        {kind === 'reset' && <Link to="/login" className="self-start type-body text-text link-underline max-sm:min-h-11">로그인 화면으로</Link>}
      </AuthCard>
    );
  }
  if (!info) return <AuthLoader label="링크를 확인하는 중" />;
  return (
    // 구분자와 역할을 붙여 둔다: 긴 로그인 ID가 줄을 바꾸면 `관리자`만 다음 줄에 홀로 남았다.
    <AuthCard title={title} subtitle={<><span className="font-medium text-text">{info.username}</span>{`\u00a0·\u00a0${ROLE_LABEL[info.role]}`}</>}>
      {errors.form && <AuthAlert>{errors.form}</AuthAlert>}
      <form noValidate onSubmit={(event) => void submit(event)} className="flex flex-col gap-heading">
        {kind === 'invite' && (
          <Field label="표시 이름" htmlFor={`${id}-name`} hint="다른 사용자에게 보이는 이름입니다.">
            <Input id={`${id}-name`} name="name" autoComplete="name" maxLength={100} value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
        )}
        {/* 비밀번호 관리자가 계정을 알아보도록 로그인 ID를 숨은 칸으로 둔다. */}
        <input type="text" name="username" autoComplete="username" value={info.username} readOnly hidden />
        <Field label="비밀번호" htmlFor={`${id}-password`} required error={errors.password} hint="8자 이상">
          <Input id={`${id}-password`} name="new-password" type="password" autoComplete="new-password" autoFocus={kind === 'reset'} value={password}
            invalid={Boolean(errors.password)} onChange={(e) => { setPassword(e.target.value); setErrors((current) => ({ ...current, password: undefined })); }} />
        </Field>
        <Field label="비밀번호 확인" htmlFor={`${id}-confirm`} required error={errors.confirm}>
          <Input id={`${id}-confirm`} name="confirm-password" type="password" autoComplete="new-password" value={confirm}
            invalid={Boolean(errors.confirm)} onChange={(e) => { setConfirm(e.target.value); setErrors((current) => ({ ...current, confirm: undefined })); }} />
        </Field>
        <Button type="submit" loading={saving} className="mt-2 w-full">{kind === 'invite' ? '초대 수락' : '비밀번호 재설정'}</Button>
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
      <form noValidate onSubmit={(event) => { event.preventDefault(); if (!form.busy) form.submit(); }} className="flex flex-col gap-heading">
        <input type="text" name="username" autoComplete="username" value={user?.username ?? ''} readOnly hidden />
        {form.fields}
        <Button type="submit" loading={form.busy} className="mt-2 w-full">비밀번호 변경</Button>
        <button type="button" onClick={logout} className="self-center type-body text-text link-underline max-sm:min-h-11">로그아웃</button>
      </form>
    </AuthCard>
  );
}
