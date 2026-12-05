import { useEffect, useState } from 'react';
import { List, ListRow, LoadErrorBanner } from '../../components/common';
import { useAuth } from '../../contexts/AuthContext';
import { api } from '../../services/api';
import { SectionCard } from '../settings/components/SectionCard';
import { USERS_PATH } from './userPaths';
import { ChevronRight, Users } from 'lucide-react';

/**
 * 환경 설정 홈의 사용자 자리(목업 홈). 관리자는 요약 줄 하나와 하위 페이지(/settings/users)로 간다. 읽기 전용 계정은 그 자리에
 * "권한" 한 줄이 보이고, 누구에게 요청할지 말한다(관리 섹션은 숨는다).
 */
export function UsersSection() {
  const { user, isAdmin } = useAuth();
  const [summary, setSummary] = useState('');
  const [failed, setFailed] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  useEffect(() => {
    if (!isAdmin) return;
    let alive = true;
    // 조회 실패는 API 토큰·감사 로그 줄과 같이 배너와 다시 시도로 보인다(DESIGN.md §2.8).
    api.getUsers().then((users) => {
      if (!alive) return;
      const active = users.filter((u) => u.status === 'active').length;
      const waiting = users.filter((u) => u.status === 'invited' || u.status === 'pending').length;
      setSummary([`활성 ${active}명`, waiting > 0 && `초대 대기 ${waiting}명`].filter(Boolean).join(', '));
    }).catch(() => { if (alive) setFailed(true); });
    return () => { alive = false; };
  }, [isAdmin, reloadKey]);

  if (!isAdmin) {
    const admins = user?.admins?.length ? `관리자(${user.admins.join(', ')})` : '관리자';
    return (
      <SectionCard title="권한">
        <p className="type-body text-text-muted">읽기 전용 계정입니다. 사용자 관리와 설정 변경은 {admins}에게 요청하세요.</p>
      </SectionCard>
    );
  }
  return (
    <SectionCard title="사용자" subtitle="함께 쓰는 계정과 역할">
      {failed ? (
        <LoadErrorBanner inline title="사용자를 불러오지 못했습니다" onRetry={() => { setFailed(false); setReloadKey((k) => k + 1); }} />
      ) : (
        <List label="사용자">
          <ListRow to={USERS_PATH} marker={<Users className="text-text-muted" />} title="사용자 관리" detail={summary || '불러오는 중…'} detailSize="caption"
            trailing={<ChevronRight className="text-text-faint" />} />
        </List>
      )}
    </SectionCard>
  );
}
