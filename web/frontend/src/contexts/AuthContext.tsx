import { createContext, useContext, useEffect, useState, ReactNode } from 'react'
import { env } from '../config/env'
import { usersApi, type SessionUser } from '../services/api/users'

const USER_STORAGE_KEY = 'everyup_user'
// Legacy key — cleaned up on login/logout to remove any old tokens from localStorage
const LEGACY_TOKEN_KEY = 'everyup_jwt_token'

type User = SessionUser

interface AuthContextType {
  user: User | null
  login: (user: User) => void
  logout: () => void
  isAuthenticated: boolean
  /** 관리자거나 로그인 없는 데모다. 읽기 전용 계정은 추가 버튼·행 메뉴·관리 섹션이 숨는다(서버가 실제로 막는다). */
  isAdmin: boolean
}

const AuthContext = createContext<AuthContextType | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(() => {
    try {
      const stored = localStorage.getItem(USER_STORAGE_KEY)
      return stored ? JSON.parse(stored) : null
    } catch {
      return null
    }
  })

  function login(newUser: User) {
    // JWT token is now stored in httpOnly cookie by the backend — not in localStorage
    localStorage.setItem(USER_STORAGE_KEY, JSON.stringify(newUser))
    localStorage.removeItem(LEGACY_TOKEN_KEY) // Clean up legacy token
    setUser(newUser)
  }

  // 저장된 사용자는 지난 로그인 때의 것이다. 관리자가 그 사이 역할을 바꿨을 수 있어 앱을 열 때 한 번 서버에 묻는다.
  // 세션이 끝났으면 request가 401로 로그인 화면에 보낸다.
  const signedIn = user !== null
  useEffect(() => {
    if (!signedIn || env.useMock) return
    let alive = true
    usersApi.getMe().then((me) => {
      // 사용자 모양이 아닌 응답(가로챈 e2e 응답 등)으로 지금 사용자를 덮어쓰지 않는다.
      if (!alive || typeof me?.user_id !== 'number') return
      localStorage.setItem(USER_STORAGE_KEY, JSON.stringify(me))
      setUser(me)
    }).catch(() => {})
    return () => { alive = false }
  }, [signedIn])

  function logout() {
    localStorage.removeItem(USER_STORAGE_KEY)
    localStorage.removeItem(LEGACY_TOKEN_KEY)
    // Call backend to clear the httpOnly cookie
    fetch(`${env.apiBaseUrl}/auth/logout`, {
      method: 'POST',
      credentials: 'include',
    }).catch(() => {}) // Best-effort
    setUser(null)
  }

  const isAdmin = !user || user.role === 'admin'
  return (
    <AuthContext.Provider value={{ user, login, logout, isAuthenticated: !!user, isAdmin }}>
      {children}
    </AuthContext.Provider>
  )
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth(): AuthContextType {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used within AuthProvider')
  return ctx
}

/**
 * 읽기 전용 계정이 아니면 true. 공용 컴포넌트(OverflowMenu, AdminOnly)가 쓰며 AuthProvider 밖(공개 상태 페이지 번들)에서도
 * 던지지 않는다. 화면의 숨김은 안내일 뿐이고 권한은 서버의 RoleGuard다.
 */
// eslint-disable-next-line react-refresh/only-export-components
export function useIsAdmin(): boolean {
  return useContext(AuthContext)?.isAdmin ?? true
}

/** 관리자에게만 그린다(추가 버튼, 행 메뉴, 관리 섹션). 읽기 전용 계정에게는 자리째 없다(목업 "읽기 전용 화면" A안). */
export function AdminOnly({ children }: { children: ReactNode }) {
  return useIsAdmin() ? <>{children}</> : null
}
