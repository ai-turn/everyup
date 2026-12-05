import { useEffect, useState } from 'react';
import { ListRow, LoadErrorBanner } from '../../components/common';
import { useAuth } from '../../contexts/AuthContext';
import { api } from '../../services/api';
import { SectionCard } from '../settings/components/SectionCard';
import { USERS_PATH } from './userPaths';
import { ChevronRight, Users } from 'lucide-react';

/** 환경 설정 홈 `관리` 목록의 사용자 줄. 관리자에게만 보이고, 누르면 하위 페이지(/settings/users)로 간다. */
export function UsersRow() {
  const [summary, setSummary] = useState('');
  const [failed, setFailed] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  useEffect(() => {
    let alive = true;
    // 조회 실패는 다른 관리 줄과 같이 배너와 다시 시도로 보인다(DESIGN.md §2.8).
    api.getUsers().then((users) => {
      if (!alive) return;
      const active = users.filter((u) => u.status === 'active').length;
      const waiting = users.filter((u) => u.status === 'invited' || u.status === 'pending').length;
      setSummary([`활성 ${active}명`, waiting > 0 && `초대 대기 ${waiting}명`].filter(Boolean).join(', '));
    }).catch(() => { if (alive) setFailed(true); });
    return () => { alive = false; };
  }, [reloadKey]);

  if (failed) {
    return <li className="px-3 py-2.5"><LoadErrorBanner inline title="사용자를 불러오지 못했습니다" onRetry={() => { setFailed(false); setReloadKey((k) => k + 1); }} /></li>;
  }
  return <ListRow to={USERS_PATH} marker={<Users className="text-text-muted" />} title="사용자 관리" detail={summary || '불러오는 중…'} detailSize="caption"
    trailing={<ChevronRight className="text-text-faint" />} />;
}

/** 읽기 전용 계정에게 관리 줄 대신 보이는 권한 안내. 누구에게 요청할지 말한다. */
export function ViewerNotice() {
  const { user } = useAuth();
  const admins = user?.admins?.length ? `관리자(${user.admins.join(', ')})` : '관리자';
  return (
    <SectionCard title="권한">
      <p className="type-body text-text-muted">읽기 전용 계정입니다. 사용자 관리와 설정 변경은 {admins}에게 요청하세요.</p>
    </SectionCard>
  );
}
