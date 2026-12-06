export function SettingRow({
  label,
  description,
  children,
}: {
  label: string;
  description?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-label py-4 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:gap-group">
      <div className="min-w-0 flex-1">
        <p className="type-label text-text">{label}</p>
        {/* 라벨 → 설명 4px, 모바일에서 설명 → 조작 8px(DESIGN.md §6 폼 리듬) */}
        {description && <p data-gap="intra" className="mt-intra type-body text-text-muted">{description}</p>}
      </div>
      <div className="max-w-full shrink-0 self-start sm:self-center">{children}</div>
    </div>
  );
}

/** 서버 값을 받지 못한 섹션. 기본값으로 조작부를 그리면 그 값이 저장돼 실제 설정을 덮어쓰므로 조작부 대신 이 줄을 둔다. */
export function SettingsUnavailable() {
  return <p className="type-body text-text-muted">지금 값을 불러오지 못해 바꿀 수 없습니다. 페이지 위쪽의 다시 시도를 누르세요.</p>;
}
