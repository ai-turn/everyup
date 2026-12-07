import { House, SearchX } from 'lucide-react';
import { ButtonLink } from '../components/common/Button';
import { EmptyState } from '../components/common/EmptyState';
import { useBreadcrumb } from '../contexts/BreadcrumbContext';

// 화면 전체가 이 안내라 공용 빈 상태(h1)다. 예전의 `text-6xl` 404는 글자 체계(DESIGN.md §2) 밖이었다.
export function NotFoundPage() {
  // 크럼이 없는 화면도 자기 이름을 크럼으로 선언한다: 상단 줄과 탭 제목이 `페이지를 찾을 수 없음`이 된다(DESIGN.md §3.4).
  useBreadcrumb([{ label: '페이지를 찾을 수 없음' }]);

  return (
    <EmptyState icon={SearchX} title="페이지를 찾을 수 없습니다" description="주소가 바뀌었거나 없는 페이지입니다." headingLevel="h1">
      <ButtonLink to="/" variant="primary">
        <House />
        개요로 가기
      </ButtonLink>
    </EmptyState>
  );
}
