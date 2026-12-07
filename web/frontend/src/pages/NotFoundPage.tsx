import { House } from 'lucide-react';
import { ButtonLink } from '../components/common/Button';
import { useBreadcrumb } from '../contexts/BreadcrumbContext';

export function NotFoundPage() {
  // 크럼이 없는 화면도 자기 이름을 크럼으로 선언한다: 상단 줄과 탭 제목이 `페이지를 찾을 수 없음`이 된다(DESIGN.md §3.4).
  useBreadcrumb([{ label: '페이지를 찾을 수 없음' }]);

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
        개요로 가기
      </ButtonLink>
    </div>
  );
}
