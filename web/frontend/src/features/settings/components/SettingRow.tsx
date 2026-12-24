import { useId } from 'react';
import { Skeleton } from '../../../components/skeleton/SkeletonBase';

/**
 * 환경 설정 홈의 모든 줄이 쓰는 두 열: 첫째 열은 이름과 설명, 둘째 열은 값이나 조작이다. 본문 틀 전체 폭이고, 둘째 열은 사용자 표의 둘째 열
 * (1096px에서 약 470px)과 같은 자리에서 시작한다. 조작이 줄의 오른쪽 끝에 서면 이름에서 600px 넘게 떨어진다(DESIGN.md §3.3).
 * 줄마다 열을 따로 정하지 않는다: 섹션을 넘어 둘째 열이 한 세로선이어야 한다.
 */
// react-doctor-disable-next-line only-export-components
export const SETTING_ROW = 'grid gap-x-group gap-y-label px-4 py-3 sm:grid-cols-[minmax(0,3fr)_minmax(0,4fr)] sm:items-center';

/**
 * 설정 한 줄. 줄이 라벨과 설명을 이름·설명으로 갖는 묶음이라, 안의 조작(세그먼트)에 다시 이름을 주지 않는다.
 * 포커스 모드 낭독기도 `수집 주기, EveryUp을 다시 시작하면 적용됩니다`를 함께 듣는다.
 * 줄 모양은 표·두 줄 목록과 같다(DESIGN.md §4.5): 줄 사이 1px 선, 글자와 조작은 그 안쪽 16px. 같은 화면의 `관리` 목록과 두 열이 한 선이다.
 */
export function SettingRow({
  label,
  description,
  children,
}: {
  label: string;
  description?: string;
  children: React.ReactNode;
}) {
  const id = useId();
  return (
    <div role="group" aria-labelledby={`${id}-label`} aria-describedby={description ? `${id}-description` : undefined}
      className={`${SETTING_ROW} border-border not-first:border-t`}>
      <div className="min-w-0">
        <p id={`${id}-label`} className="type-label text-text">{label}</p>
        {/* 라벨 → 설명 4px, 모바일에서 설명 → 조작 8px(DESIGN.md §6 폼 리듬) */}
        {description && <p id={`${id}-description`} className="mt-intra type-body text-text-muted">{description}</p>}
      </div>
      {/* flex: 토글이 줄 상자 기준선에 앉아 세그먼트보다 3.5px 떠 있었다.
          세그먼트 칸은 같은 최소 폭(64px, `180일`이 들어간다)이다: 칸 폭이 글자를 따라가 줄마다 왼쪽 끝이 계단처럼 어긋났다. */}
      <div className="flex min-w-0 sm:[&_button[aria-pressed]]:min-w-16">{children}</div>
    </div>
  );
}

/** 설정의 세그먼트는 같은 폭(256px)에 칸을 고르게 나눠 왼쪽 끝도 한 선이다. 글자 폭대로면 줄마다 왼쪽 끝이 계단이었다(2026-12-18). */
// react-doctor-disable-next-line only-export-components
export const SEGMENT_ROW = 'w-64 max-w-full';

/** 값을 불러오는 동안 조작이 놓일 자리. 다 불러와도 줄 높이가 같아 아래 섹션이 밀리지 않는다. */
export function ControlSkeleton({ kind = 'segments' }: { kind?: 'segments' | 'toggle' }) {
  return kind === 'toggle'
    ? <Skeleton className="h-5 w-9 rounded-full" />
    : <Skeleton className="h-11 w-64 rounded-lg sm:h-10" />;
}

/** 서버 값을 받지 못한 섹션. 기본값으로 조작부를 그리면 그 값이 저장돼 실제 설정을 덮어쓰므로 조작부 대신 이 줄을 둔다. */
export function SettingsUnavailable() {
  return <p className="px-4 py-3 type-body text-text-muted">지금 값을 불러오지 못해 바꿀 수 없습니다. 페이지 위쪽의 다시 시도를 누르세요.</p>;
}
