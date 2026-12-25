import { useEffect, useState } from 'react'
import { useNavigate, useLocation, Navigate } from 'react-router-dom'
import { useAuth } from '../../contexts/AuthContext'
import { Button, Input } from '../../components/common'
import { Field } from '../../features/alerts/components/FormLayout'
import { ApiError, getErrorMessage } from '../../utils/errors'
import { request } from '../../services/api/base'
import { safeReturnPath } from '../../utils/loginReturn'
import { passwordError } from '../../features/users/passwordRule'
import { useDataFetch } from '../../hooks/useDataFetch'
import { ChevronDown, ExternalLink } from 'lucide-react';
import { AuthAlert, AuthCard, AuthLoader } from './AccountLinkPage'

// 로그인 화면에서 401은 세션 만료가 아니라 "비밀번호가 틀림"이라 /login으로 다시 보내지 않는다.
const authRequest = <T,>(endpoint: string, init?: RequestInit) => request<T>(endpoint, init, { redirectOnUnauthorized: false })

// 이 앱에서 `서버`는 모니터링하는 서버라, EveryUp 자신이 응답하지 않을 때는 이름을 밝힌다(DESIGN.md §7).
const CONNECT_ERROR = 'EveryUp 서버에 연결하지 못했습니다. EveryUp 컨테이너가 실행 중인지 확인하세요.'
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

  // 복구 안내는 카드 아래에 열린다. 200% 확대·휴대폰 가로에서는 그 자리가 화면 밖이라, 열 때 제목이 보이는 곳까지만 스크롤한다
  // (패널 전체를 들이면 로그인 칸이 위로 밀려 나갔다).
  useEffect(() => {
    if (showForgot) document.getElementById(`${RECOVERY_ID}-title`)?.scrollIntoView({ block: 'nearest' })
  }, [showForgot])

  // 렌더 중에 navigate()를 부르면 렌더 단계 부작용이라 내비게이션 루프를 만들 수 있다.
  // 리다이렉트를 렌더 결과로 표현하는 것이 react-router가 의도한 방식이다.
  if (isAuthenticated) {
    return <Navigate to={from} replace />
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    // 바쁜 버튼은 aria-disabled라 클릭을 무시하지만, 입력 칸의 Enter는 폼을 다시 제출한다.
    if (loading) return
    // 브라우저 기본 검증(말풍선) 대신 입력 아래에 오류를 둔다(폼은 noValidate, UI/UX 점검 A5).
    const errors = {
      username: username.trim() ? undefined : '로그인 ID를 입력하세요',
      password: !password ? '비밀번호를 입력하세요' : needsSetup ? passwordError(password) : undefined,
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
      // 다른 사람이 먼저 초기 설정을 마쳤다: 설정 상태를 다시 받아 로그인 폼으로 바꾼다. 문구가 "로그인하세요"라고 하는데
      // 화면이 초기 설정 폼 그대로이면 갈 길이 없다. 새 계정용으로 친 비밀번호는 지운다.
      if (err instanceof ApiError && err.code === 'ALREADY_SETUP') {
        setPassword('')
        setupStatus.refetch()
      }
    } finally {
      setLoading(false)
    }
  }

  if (setupStatus.loading) return <AuthLoader label="로그인 화면을 불러오는 중" />

  const isSetup = needsSetup === true
  const bannerError = error || (setupStatus.error ? CONNECT_ERROR : '')

  return (
    <AuthCard
      title={isSetup ? '초기 설정' : '로그인'}
      subtitle={isSetup ? '첫 관리자 계정을 추가하세요.' : undefined}
      after={!isSetup && <RecoveryHelp open={showForgot} />}
    >
      {bannerError && <AuthAlert>{bannerError}</AuthAlert>}

      <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-heading">
        <Field label="로그인 ID" htmlFor="login-username" required error={fieldErrors.username}>
          <Input
            id="login-username"
            name="username"
            type="text"
            autoComplete="username"
            spellCheck={false}
            autoCapitalize="none"
            value={username}
            onChange={e => { setUsername(e.target.value); setError(''); setFieldErrors(current => ({ ...current, username: undefined })); }}
            autoFocus
            invalid={!!error || !!fieldErrors.username}
            placeholder="예: admin 또는 이메일"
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
          <button
            type="button"
            onClick={() => setShowForgot(!showForgot)}
            aria-expanded={showForgot}
            aria-controls={RECOVERY_ID}
            className="-mt-1 inline-flex items-center gap-1 self-end type-body text-text max-sm:min-h-11"
          >
            {/* 밑줄은 글자에만, 꺾쇠는 펼침 상태를 말한다(§6 접힘 영역과 같은 모양). */}
            <span className="link-underline">비밀번호를 잊었을 때</span>
            <ChevronDown className={`text-text-muted transition-transform ${showForgot ? 'rotate-180' : ''}`} />
          </button>
        )}
        <Button type="submit" loading={loading} className="w-full mt-2">
          {isSetup ? '관리자 계정 추가' : '로그인'}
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
 * 상자로 감싸지 않는다: 도움말이 두 번째 폼처럼 읽혔다. 방법 사이는 24px, 방법 안의 제목→내용 8px, 문단↔명령 16px이다.
 */
function RecoveryHelp({ open }: { open: boolean }) {
  return (
    <section id={RECOVERY_ID} hidden={!open} aria-labelledby={`${RECOVERY_ID}-title`} className="space-y-group">
      <div className="space-y-label">
        <h2 id={`${RECOVERY_ID}-title`} className="type-card-title text-text">계정 복구</h2>
        <p className="type-body text-text-muted">
          관리자에게 비밀번호 재설정 링크를 요청하세요. 관리자 계정에 아무도 들어갈 수 없다면 EveryUp을 실행하는 호스트에서 아래 방법을 쓰세요.
        </p>
      </div>

      <div className="space-y-label">
        <h3 className="type-label text-text">방법 1: 환경 변수로 비밀번호 재설정</h3>
        <div className="space-y-heading">
          <p className="type-body text-text-muted">
            <code className="font-mono">docker-compose.yml</code>에 관리자 로그인 ID와 새 비밀번호를 넣고 컨테이너를 다시 만들면 그 계정의
            비밀번호가 바뀌고 잠금이 풀립니다. 없는 로그인 ID를 넣으면 관리자 계정이 새로 생깁니다.
          </p>
          <RecoveryCommand>
{`environment:
  EVERYUP_ADMIN_USERNAME: admin
  EVERYUP_ADMIN_PASSWORD: <새 비밀번호>

docker compose up -d`}
          </RecoveryCommand>
          <p className="type-body text-text-muted">
            <code className="font-mono whitespace-nowrap">restart</code>로는 바뀐 환경 변수가 반영되지 않으니 <code className="font-mono whitespace-nowrap">up -d</code>를 쓰세요.
            비밀번호는 8자 이상이어야 하며 password, changeme는 쓸 수 없습니다. 지키지 않으면 컨테이너가 시작되지 않습니다.
            로그인한 뒤에는 두 변수를 지우고 다시{' '}
            <code className="font-mono whitespace-nowrap">up -d</code>를 실행하세요. 남겨 두면 시작할 때마다 비밀번호가 이 값으로 돌아갑니다.
          </p>
        </div>
      </div>

      <div className="space-y-label">
        <h3 className="type-label text-text">방법 2: 모든 데이터 삭제 후 처음부터 시작</h3>
        <div className="space-y-heading">
          <p className="type-body text-text-muted">
            방법 1을 쓸 수 없을 때만 사용하세요. 데이터 볼륨을 지우면 계정과 함께 모든 모니터링 기록과 설정이 삭제되며
            되돌릴 수 없습니다. 다시 시작하면 초기 설정 화면이 나옵니다.
          </p>
          <RecoveryCommand>
{`# everyup-data 볼륨까지 삭제
docker compose down -v
docker compose up -d`}
          </RecoveryCommand>
        </div>
      </div>

      <a
        href="https://ai-turn.github.io/everyup/guide/users-roles"
        target="_blank"
        rel="noopener noreferrer"
        className="flex w-fit items-center gap-1.5 type-body text-text max-sm:min-h-11"
      >
        <ExternalLink className="text-text-muted" />
        <span className="link-underline">사용자와 역할 문서</span>
        <span className="sr-only">(새 탭에서 열림)</span>
      </a>
    </section>
  )
}

/** 복구 명령. 좁은 화면에서는 가로 스크롤 대신 줄을 바꾼다(DESIGN §3.9): 잘리던 곳이 바꿔 넣을 `<새 비밀번호>` 자리였다. 복사한 글자는 그대로다. */
function RecoveryCommand({ children }: { children: string }) {
  return <pre className="font-mono type-caption-stack surface-sunken p-2.5 text-text whitespace-pre-wrap break-all">{children}</pre>
}
