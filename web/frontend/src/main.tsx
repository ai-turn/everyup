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
    {/* 아이콘 기본값은 여기 한 곳이다(DESIGN.md §4.1 아이콘): 16px, 실제 선 1.5px, flex 안에서 줄지 않음. 20px은 호출부가 size로 올린다.
        선은 크기와 상관없이 1.5px다(absoluteStrokeWidth). 2026-11-29의 1.75는 24px 기준 비율이라 16px에서 1.17px로 13px 글자 획보다
        가늘었고, 그때 비교한 1.5도 비율로 줄어든 1.0px였다(2026-12-07 시험: 16px 아이콘만 굵어지고 20px은 1.46 → 1.5px로 거의 같다).
        오류 화면(ErrorBoundary)의 아이콘도 같은 값을 받도록 가장 바깥에 둔다. */}
    <LucideProvider size={16} strokeWidth={1.5} absoluteStrokeWidth className="shrink-0">
    <ErrorBoundary>
      <AppProviders>
        <App />
        {/* 성공은 3초 뒤 사라지고, 실패는 닫을 때까지 남는다(WCAG 2.2.1, DESIGN.md §7). 모양과 낭독은 ToastLayer가 맡는다. */}
        <ToastLayer toastOptions={{ duration: 3000, removeDelay: 200, error: { duration: Infinity } }} />
      </AppProviders>
    </ErrorBoundary>
    </LucideProvider>
  </StrictMode>,
)
