import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { LucideProvider } from 'lucide-react'
import './index.css'
import App from './App.tsx'
import { ErrorBoundary } from './components/error/index.ts'
import { AppProviders } from './components/AppProviders.tsx'
import { ToastLayer } from './components/feedback/ToastLayer.tsx'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {/* 아이콘 기본값은 여기 한 곳이다(DESIGN.md §4.1 아이콘): 16px, 선 1.75, flex 안에서 줄지 않음. 20px은 호출부가 size로 올린다.
        선 1.5는 16px·1배율 화면에서 1px 선이 번져 흐린 색(text-muted) 아이콘이 다크에서 잘 보이지 않았다(2026-11-29 비교).
        오류 화면(ErrorBoundary)의 아이콘도 같은 값을 받도록 가장 바깥에 둔다. */}
    <LucideProvider size={16} strokeWidth={1.75} className="shrink-0">
    <ErrorBoundary>
      <AppProviders>
        <App />
        <ToastLayer
          position="top-right"
          // 넓은 화면에서는 상단 바(h-16) 아래에 띄운다. 상단 바 오른쪽의 목록 복귀 링크와 조작을 덮으면, 누르려고 올린 포인터가
          // 토스트를 멈춰(hover 동안 사라지지 않는다) 링크를 계속 가렸다.
          containerClassName="lg:!top-20"
          toastOptions={{
            duration: 3000,
            style: {
              background: 'var(--surface)',
              color: 'var(--text)',
              border: '1px solid var(--border)',
            },
            success: {
              iconTheme: {
                primary: 'var(--ok)',
                // 다크의 밝은 상태색 위 흰 체크는 1.5:1 — 표면색으로 뚫어야 두 테마 모두 보인다.
                secondary: 'var(--surface)',
              },
            },
            error: {
              duration: 5000,
              iconTheme: {
                primary: 'var(--crit)',
                secondary: 'var(--surface)',
              },
            },
          }}
        />
      </AppProviders>
    </ErrorBoundary>
    </LucideProvider>
  </StrictMode>,
)
