import { House } from 'lucide-react';
import { ButtonLink } from '../components/common/Button';

export function NotFoundPage() {
  return (
    <div className="flex flex-col items-center justify-center min-h-[60vh] text-center p-8">
      {/* 404 텍스트 */}
      <h1 className="text-6xl font-bold text-text mb-2">
        404
      </h1>

      {/* 설명 */}
      <p className="type-body text-text-muted mb-8">
        페이지를 찾을 수 없습니다.
      </p>

      <ButtonLink to="/" variant="primary">
        <House />
        대시보드로 돌아가기
      </ButtonLink>
    </div>
  );
}
