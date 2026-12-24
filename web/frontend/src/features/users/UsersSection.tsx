import { useAuth } from '../../contexts/AuthContext';
import { api } from '../../services/api';
import { SectionCard } from '../settings/components/SectionCard';
import { SettingRow } from '../settings/components/SettingRow';
import { SummaryRow } from '../settings/components/SummaryRow';
import { USERS_PATH } from './userPaths';
import { Users } from 'lucide-react';

/** 환경 설정 홈 `관리` 목록의 사용자 줄. 관리자에게만 보이고, 누르면 하위 페이지(/settings/users)로 간다. */
export function UsersRow() {
  return <SummaryRow to={USERS_PATH} icon={Users} title="사용자" load={loadSummary}
    failedTitle="사용자를 불러오지 못했습니다" retryLabel="사용자 다시 시도" />;
}

// 목록의 상태 라벨과 같은 이름으로 센다. 초대됨(링크를 아직 안 씀)과 첫 로그인 전(임시 비밀번호)은 할 일이 달라 나눈다.
const loadSummary = () => api.getUsers().then((users) => {
  const count = (status: string) => users.filter((u) => u.status === status).length;
  const [active, invited, pending] = [count('active'), count('invited'), count('pending')];
  return [`활성 ${active.toLocaleString()}명`, invited > 0 && `초대됨 ${invited.toLocaleString()}명`, pending > 0 && `첫 로그인 전 ${pending.toLocaleString()}명`].filter(Boolean).join(', ');
});

/** 읽기 전용 계정에게 관리 줄 대신 보이는 권한 안내. 누구에게 요청할지 말한다. */
export function ViewerNotice() {
  const { user } = useAuth();
  const admins = user?.admins?.length ? `관리자(${user.admins.join(', ')})` : '관리자';
  return (
    <SectionCard title="권한">
      {/* 역할은 사이드바 계정 줄이 늘 말한다(DESIGN.md §4.11). 여기서는 누구에게 요청할지만 말한다. */}
      <SettingRow label="사용자 관리와 설정 변경">
        <p className="min-w-0 type-body text-text-muted">{admins}에게 요청하세요</p>
      </SettingRow>
    </SectionCard>
  );
}
