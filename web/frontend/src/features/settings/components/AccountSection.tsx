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
    <SectionCard title="계정 · 인증">
      <div className="flex flex-wrap items-center gap-3">
        <span aria-hidden="true" className="w-10 h-10 rounded-full bg-border flex items-center justify-center type-control text-text shrink-0">
          {initial(name)}
        </span>
        <div className="min-w-0 flex-1">
          <p className="type-label text-text truncate">{name}</p>
          <p className="mt-intra flex flex-wrap gap-x-3 type-caption text-text-faint">
            {name !== user.username && <span>{user.username}</span>}<span>{roleLabel(user.role)}</span><span>로그인 유지 7일</span>
          </p>
        </div>
        <Button variant="secondary" onClick={() => setChanging(true)}>비밀번호 변경</Button>
      </div>
      {changing && <PasswordDialog onClose={() => setChanging(false)} />}
    </SectionCard>
  );
}
