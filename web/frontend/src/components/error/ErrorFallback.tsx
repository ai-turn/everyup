import { Button } from '../common';
import { CircleAlert } from 'lucide-react';

interface ErrorFallbackProps {
  error: Error | null;
  onReset: () => void;
}

export function ErrorFallback({ error, onReset }: ErrorFallbackProps) {

  const handleGoHome = () => {
    // 라우터 밖(오류 경계)이라 basename을 직접 붙인다. '/'만 쓰면 하위 경로에 둔 설치에서 다른 곳으로 갔다.
    window.location.href = import.meta.env.BASE_URL;
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-bg p-8">
      <div className="text-center max-w-md">
        <CircleAlert size={24} className="mx-auto mb-4 text-crit-text" />

        <h1 className="type-page-title text-text mb-2">
          화면을 표시하지 못했습니다
        </h1>

        <p className="type-body text-pretty text-text-muted mb-4">
          다시 시도해도 같으면 페이지를 새로고침하세요.
        </p>

        {import.meta.env.DEV && error && (
          <pre data-scroll-x data-scroll-y className="text-left type-caption bg-surface-hover p-4 rounded-lg mb-4 overflow-auto max-h-32">
            {error.message}
          </pre>
        )}

        <div className="flex gap-4 justify-center">
          <Button variant="secondary" onClick={onReset}>
            다시 시도
          </Button>
          <Button onClick={handleGoHome}>
            개요로 가기
          </Button>
        </div>
      </div>
    </div>
  );
}
