import { useState } from 'react';
import { Button } from '../../../components/common';
import { useAuth } from '../../../contexts/AuthContext';
import { PasswordDialog } from '../../users/UserDialogs';
import { initial, roleLabel } from '../../users/userDisplay';
import { SectionCard } from './SectionCard';

// Signed-in account summary (계정 · 인증) and the own-password change dialog.
export function AccountSection() {

  const { user } = useAuth();
  const [changing, setChanging] = useState(false);

  if (!user) return null;

  const name = user.name || user.username;

  return (
    <SectionCard title="계정과 인증">
      {/* 좁으면 버튼을 아래 줄로 내린다. 한 줄에 두면 글자 열이 버튼에 밀려 320px에서 104px까지 줄었다. 이름은 자르지 않고 줄을 바꾼다. */}
      <div className="flex flex-col gap-heading px-4 sm:flex-row sm:items-center sm:justify-between sm:gap-lead">
        <div className="flex min-w-0 items-center gap-lead">
          {/* 사용자 목록의 이니셜 원과 같은 바탕·글자(선 토큰 border를 면으로 쓰지 않는다). */}
          <span aria-hidden="true" className="w-10 h-10 rounded-full bg-surface-hover flex items-center justify-center type-control text-text-muted shrink-0">
            {initial(name)}
          </span>
          <div className="min-w-0">
            <p className="type-label text-text wrap-anywhere">{name}</p>
            <p className="mt-intra flex flex-wrap gap-x-3 type-caption-stack text-text-faint">
              {name !== user.username && <span className="wrap-anywhere">{user.username}</span>}<span>{roleLabel(user.role)}</span><span>로그인 유지 7일</span>
            </p>
          </div>
        </div>
        <Button variant="secondary" className="self-start sm:self-auto" onClick={() => setChanging(true)}>비밀번호 변경</Button>
      </div>
      {changing && <PasswordDialog onClose={() => setChanging(false)} />}
    </SectionCard>
  );
}
