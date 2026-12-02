import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Link, useLocation } from 'react-router-dom';
import { useHeaderActionSlot } from '../../../contexts/BreadcrumbContext';
import { useMediaQuery } from '../../../hooks/useMediaQuery';
import { collectedText, connectionText } from '../serverText';
import { DetailMeta, IconButton, OverflowMenu, PageHeader, RefreshStatus, StatusLight, Tooltip, type OverflowMenuItem } from '../../../components/common';
import { SERVERS_PATH } from '../serverPaths';
import { STATE_LABEL, type ServerRow } from '../serverStatus';
import { ArrowLeft, Settings } from 'lucide-react';
import { ViewerLock } from '../../../components/common/ViewerLock';

const META_ITEM = 'type-caption text-text-muted max-md:basis-full md:border-l md:border-border-strong md:pl-3';

export function ServerHeader({ row, onRefresh, refreshing, onSettings, updatedAt, refreshFailed, autoRefresh, onAutoRefreshChange, docker }: {
  row: ServerRow;
  onRefresh: () => void;
  /** 서버 데이터를 다시 불러오는 중이다. 새로고침이 회전하고 눌리지 않는다. */
  refreshing: boolean;
  onSettings: () => void;
  /** 서버 데이터를 마지막으로 성공해서 불러온 시각 */
  updatedAt: Date | null;
  /** 가장 최근 갱신에서 일부라도 불러오지 못했다(`갱신 실패`). */
  refreshFailed?: boolean;
  autoRefresh: boolean;
  onAutoRefreshChange: (enabled: boolean) => void;
  /** Docker Collector가 있는 서버의 조작(ADR 0012): 설치 전의 설치 명령과 더보기(다시 설치, API Key, 상세 수집, 비활성화). */
  docker?: { primary: ReactNode; menuItems: OverflowMenuItem[] };
}) {
  const { pathname } = useLocation();
  const slot = useHeaderActionSlot();
  const desktop = useMediaQuery('(min-width: 1024px)');
  const refreshStatus = <RefreshStatus updatedAt={updatedAt} failed={refreshFailed} onRefresh={onRefresh} refreshing={refreshing} autoRefresh={autoRefresh} onAutoRefreshChange={onAutoRefreshChange} />;
  const collected = collectedText(row);
  const cause = row.cause;
  // 원인 대상을 이미 보고 있으면 같은 화면으로 가는 링크를 두지 않는다.
  // 대상(모니터, 앱)은 자기 페이지가 있어 서버 화면에서 원인 대상을 보는 경우는 인프라 탭뿐이다. 그 탭에서는 링크를 두지 않는다.
  const causeLink = cause?.to && cause.to !== pathname ? cause.to : undefined;
  return (
    <header>
      {/* 넓은 화면의 갱신 상태는 상단 줄 오른쪽이다(G안, 메뉴 첫 화면과 같은 자리). */}
      {desktop && slot && createPortal(refreshStatus, slot)}
      {/* 데스크톱은 AppHeader 크럼이 이 역할을 한다 (DESIGN.md §3.4). 좁은 화면에서는 복귀 링크와 같은 줄의 오른쪽 끝에 갱신 상태를
          둔다 — 상태 줄 아래로 흘러 한 줄을 더 쓰던 것을 줄였다(2026-11-20 점검 B1). 넓은 화면은 상태 줄의 오른쪽 끝이다. */}
      <div className="mb-3 flex items-center justify-between gap-3 lg:hidden">
        <Link to={SERVERS_PATH} className="inline-flex min-h-11 items-center gap-1.5 type-control text-text-muted transition-colors hover:text-text">
          <ArrowLeft />서버 목록
        </Link>
        {refreshStatus}
      </div>
      {/* 조작은 모든 폭에서 서버 이름과 같은 줄의 오른쪽이다. 이름이 길면 이름이 말줄임되고 버튼은 줄지 않는다.
          버튼만 있는 줄이 탭과 본문을 밀어냈다(모바일에서는 상태 줄 아래 한 줄을 따로 썼다). */}
      <PageHeader
        title={row.server.name}
        compactActions
        truncateTitle
        meta={<>
          {row.server.description && (
            <Tooltip content={row.server.description}><p className="mb-2 truncate type-body text-text-muted">{row.server.description}</p></Tooltip>
          )}
          <DetailMeta
            status={<>
              <StatusLight tone={row.state} label={STATE_LABEL[row.state]} pulse={row.state === 'error'} />
              {cause && (causeLink
                ? <Link to={causeLink} className="inline-flex min-h-11 items-center text-text link-underline sm:min-h-6">{cause.text}</Link>
                // 링크와 같은 높이: 원인 대상을 보는 중이라 글자로 바뀌어도 탭 줄이 움직이지 않는다.
                : <span className="inline-flex min-h-11 items-center type-caption text-text-muted sm:min-h-6">{cause.text}</span>)}
              {/* G안 한 줄 메타: 연결 방식과 대상 수, 수집 중인 기능. 넓은 화면은 세로선으로 나눈다. 좁은 화면은 줄을 바꾼다:
                  줄이 넘치면 세로선이 다음 줄 맨 앞에 남았다(`│ 직접 연결 …`). */}
              <span className={META_ITEM}>{connectionText(row)}</span>
              {collected && <span className={META_ITEM}>{collected} 수집</span>}
            </>}
          />
        </>}
      >
        {/* 누구나 아는 아이콘이라 라벨 없이 둔다. 이름은 툴팁과 aria-label이 맡는다. 새로고침은 상태 줄의 갱신 시각 옆에 있다. */}
        {docker?.primary}
        <ViewerLock><IconButton icon={Settings} label="서버 설정" tone="quiet" onClick={onSettings} /></ViewerLock>
        {docker && docker.menuItems.length > 0 && <OverflowMenu items={docker.menuItems} />}
      </PageHeader>
    </header>
  );
}
