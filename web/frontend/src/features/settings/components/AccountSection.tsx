import { useAuth } from '../../../contexts/AuthContext';
import { SectionCard } from './SectionCard';

// Signed-in account summary (ver2 settings: 계정 · 인증). Info-only — there is
// no password-change endpoint yet.
export function AccountSection() {

  const { user } = useAuth();

  if (!user) return null;

  const initials = user.username.slice(0, 2).toUpperCase();

  return (
    <SectionCard title="계정 · 인증">
      <div className="flex items-center gap-3">
        <span className="w-10 h-10 rounded-full bg-border flex items-center justify-center type-control text-text shrink-0">
          {initials}
        </span>
        <div className="min-w-0 flex-1">
          <p className="type-label text-text truncate">{user.username}</p>
          <p className="mt-intra flex flex-wrap gap-x-3 type-caption text-text-faint">
            <span>{user.role === 'admin' ? '관리자' : user.role}</span><span>로그인 유지 7일</span><span>로컬 비밀번호</span>
          </p>
        </div>
      </div>
    </SectionCard>
  );
}
