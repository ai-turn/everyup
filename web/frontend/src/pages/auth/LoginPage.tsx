import { useState } from 'react'
import { useNavigate, useLocation, Navigate } from 'react-router-dom'
import { useAuth } from '../../contexts/AuthContext'
import { Button, Input } from '../../components/common'
import { Field } from '../../features/alerts/components/FormLayout'
import { ApiError, getErrorMessage } from '../../utils/errors'
import { request } from '../../services/api/base'
import { safeReturnPath } from '../../utils/loginReturn'
import { useDataFetch } from '../../hooks/useDataFetch'
import { CircleAlert, ExternalLink, LoaderCircle } from 'lucide-react';
import { AuthCard } from './AccountLinkPage'

// 로그인 화면에서 401은 세션 만료가 아니라 "비밀번호가 틀림"이라 /login으로 다시 보내지 않는다.
const authRequest = <T,>(endpoint: string, init?: RequestInit) => request<T>(endpoint, init, { redirectOnUnauthorized: false })

const CONNECT_ERROR = '서버에 연결할 수 없습니다. 백엔드가 실행 중인지 확인하세요.'
// 데모(mock) 모드는 인증을 건너뛰므로 로그인 화면으로 보면 된다.
const SETUP_STATUS_MOCK = { needs_setup: false }

export function LoginPage() {
  const { login, isAuthenticated } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  // Validate redirect path to prevent open redirect attacks
  // 라우터가 넘긴 state, 또는 세션이 끝나 새로 고침된 뒤의 `?from=`(services/api/base.ts). 앱 안의 경로만 받는다.
  const from = safeReturnPath((location.state as { from?: string })?.from ?? new URLSearchParams(location.search).get('from'))

  // Check if first-run setup is needed
  const setupStatus = useDataFetch(SETUP_STATUS_MOCK, () => authRequest<{ needs_setup: boolean }>('/auth/setup/status'))
  const needsSetup = setupStatus.data?.needs_setup ?? null
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [showForgot, setShowForgot] = useState(false)
  const [fieldErrors, setFieldErrors] = useState<{ username?: string; password?: string }>({})

  // 렌더 중에 navigate()를 부르면 렌더 단계 부작용이라 내비게이션 루프를 만들 수 있다.
  // 리다이렉트를 렌더 결과로 표현하는 것이 react-router가 의도한 방식이다.
  if (isAuthenticated) {
    return <Navigate to={from} replace />
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    // 브라우저 기본 검증(말풍선) 대신 입력 아래에 오류를 둔다(폼은 noValidate, UI/UX 점검 A5).
    const errors = {
      username: username.trim() ? undefined : '사용자 이름을 입력하세요',
      password: !password ? '비밀번호를 입력하세요' : needsSetup && password.length < 8 ? '비밀번호는 8자 이상이어야 합니다' : undefined,
    }
    setFieldErrors(errors)
    if (errors.username || errors.password) {
      document.getElementById(errors.username ? 'login-username' : 'login-password')?.focus()
      return
    }
    setLoading(true)
    setError('')

    const endpoint = needsSetup ? '/auth/setup' : '/auth/login'

    try {
      const user = await authRequest<Parameters<typeof login>[0]>(endpoint, {
        method: 'POST',
        body: JSON.stringify({ username, password }),
      })
      login(user)
      navigate(from, { replace: true })
    } catch (err) {
      // 서버 원문이 아니라 코드에 맞는 사용자 문구를 보인다(utils/errors.ts).
      setError(err instanceof ApiError ? getErrorMessage(err) : CONNECT_ERROR)
    } finally {
      setLoading(false)
    }
  }

  if (setupStatus.loading) {
    return (
      <div className="appear-delayed min-h-screen bg-bg flex items-center justify-center">
        <LoaderCircle size={20} className="text-text animate-spin" />
        <span role="status" className="sr-only">불러오는 중</span>
      </div>
    )
  }

  const isSetup = needsSetup === true
  const bannerError = error || (setupStatus.error ? CONNECT_ERROR : '')

  return (
    <AuthCard
      title={isSetup ? '초기 설정' : '로그인'}
      subtitle={isSetup ? '처음 시작했습니다. 관리자 계정을 만드세요.' : undefined}
      after={!isSetup && <RecoveryHelp open={showForgot} />}
    >
      {bannerError && (
        <div role="alert" className="flex items-start gap-2 text-text type-body bg-surface-hover rounded-md px-3 py-2.5">
          <span className="w-4 h-5 shrink-0 inline-flex items-center justify-center">
            <CircleAlert className="text-crit-text" />
          </span>
          <span>{bannerError}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} noValidate className="space-y-heading">
        <Field label="사용자 이름" htmlFor="login-username" required error={fieldErrors.username}>
          <Input
            id="login-username"
            name="username"
            type="text"
            autoComplete="username"
            value={username}
            onChange={e => { setUsername(e.target.value); setError(''); setFieldErrors(current => ({ ...current, username: undefined })); }}
            autoFocus
            invalid={!!error || !!fieldErrors.username}
            placeholder="예: admin"
          />
        </Field>
        <Field label="비밀번호" htmlFor="login-password" required hint={isSetup ? '8자 이상' : null} error={fieldErrors.password}>
          <Input
            id="login-password"
            name="password"
            type="password"
            autoComplete={isSetup ? 'new-password' : 'current-password'}
            value={password}
            onChange={e => { setPassword(e.target.value); setError(''); setFieldErrors(current => ({ ...current, password: undefined })); }}
            invalid={!!error || !!fieldErrors.password}
          />
        </Field>
        {!isSetup && (
          <div className="flex justify-end -mt-1">
            <button
              type="button"
              onClick={() => setShowForgot(!showForgot)}
              aria-expanded={showForgot}
              aria-controls={RECOVERY_ID}
              className="type-body text-text underline underline-offset-2 max-sm:min-h-11"
            >
              계정 정보를 잊으셨나요?
            </button>
          </div>
        )}
        <Button type="submit" loading={loading} className="w-full mt-2">
          {isSetup ? '계정 생성' : '로그인'}
        </Button>
      </form>
    </AuthCard>
  )
}

const RECOVERY_ID = 'login-recovery'

/**
 * 비밀번호를 잊었을 때의 안내. 단계는 백엔드와 맞춰 둔다: EVERYUP_ADMIN_* 계정은 시작할 때마다 Upsert된다
 * (cmd/server/main.go initAdminAccount), 환경 변수는 컨테이너를 다시 만들어야(`up -d`) 반영된다,
 * DB는 everyup-data 볼륨(/app/data/monitoring.db)에 있어 볼륨을 지우면 모든 데이터가 사라진다.
 */
function RecoveryHelp({ open }: { open: boolean }) {
  return (
    <section id={RECOVERY_ID} hidden={!open} aria-labelledby={`${RECOVERY_ID}-title`} className="bg-surface border border-border rounded-xl shadow-sm p-6 space-y-heading">
      <h2 id={`${RECOVERY_ID}-title`} className="type-card-title text-text">계정 복구</h2>
      <p className="type-body text-text-muted">
        다른 관리자가 있다면 비밀번호 재설정 링크를 요청하세요. 관리자 계정에 들어갈 수 없다면 서버에서 아래 방법을 쓰세요.
      </p>

      <div className="space-y-label">
        <h3 className="type-label text-text">방법 1: 환경 변수로 비밀번호 재설정</h3>
        <p className="type-body text-text-muted">
          <code className="font-mono">docker-compose.yml</code>에 관리자 이름과 새 비밀번호를 넣고 컨테이너를 다시 만들면 그 계정의
          비밀번호가 바뀌고 잠금이 풀립니다. 없는 이름을 넣으면 관리자 계정이 새로 생깁니다.
        </p>
        <pre data-scroll-x className="font-mono type-caption-stack bg-surface-hover rounded-md p-2.5 overflow-x-auto text-text">
{`environment:
  EVERYUP_ADMIN_USERNAME: admin
  EVERYUP_ADMIN_PASSWORD: <새 비밀번호>

docker compose up -d`}
        </pre>
        <p className="type-body text-text-muted">
          <code className="font-mono">restart</code>로는 바뀐 환경 변수가 반영되지 않으니 <code className="font-mono">up -d</code>를 쓰세요.
          비밀번호는 8자 이상이어야 하며 password, changeme는 쓸 수 없습니다. 로그인한 뒤에는 두 변수를 지우고 다시{' '}
          <code className="font-mono">up -d</code>를 실행하세요. 남겨 두면 시작할 때마다 비밀번호가 이 값으로 돌아갑니다.
        </p>
      </div>

      <div className="space-y-label">
        <h3 className="type-label text-text">방법 2: 모든 데이터 삭제 후 처음부터 시작</h3>
        <p className="type-body text-text-muted">
          방법 1을 쓸 수 없을 때만 사용하세요. 데이터 볼륨을 지우면 계정과 함께 모든 모니터링 기록과 설정이 삭제되며
          되돌릴 수 없습니다. 다시 시작하면 초기 설정 화면이 나옵니다.
        </p>
        <pre data-scroll-x className="font-mono type-caption-stack bg-surface-hover rounded-md p-2.5 overflow-x-auto text-text">
{`# everyup-data 볼륨까지 삭제
docker compose down -v
docker compose up -d`}
        </pre>
      </div>

      <a
        href="https://ai-turn.github.io/everyup/guide/users-roles"
        target="_blank"
        rel="noopener noreferrer"
        className="flex items-center gap-1.5 type-body text-text-faint hover:text-text transition-colors max-sm:min-h-11"
      >
        <ExternalLink />
        사용자와 역할 문서
      </a>
    </section>
  )
}
