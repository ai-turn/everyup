import { useState } from 'react';
import { Button, Section } from '../../../components/common';
import { useAuth } from '../../../contexts/AuthContext';
import { useTheme } from '../../../contexts/ThemeContext';
import { THEMES } from '../../../contexts/themes';
import { PasswordDialog } from '../../users/UserDialogs';
import { initial, roleLabel } from '../../users/userDisplay';
import { ValueRow } from './SettingRow';
import { ThemePicker } from './ThemePicker';

/** 나에게만 적용되는 것: 로그인한 계정, 비밀번호, 이 브라우저의 테마. 테마는 고르면 바로 바뀌어 저장 버튼이 없다. */
export function AccountSection({ themeId, themeOpen, onThemeToggle, onLogout }: { themeId: string; themeOpen: boolean; onThemeToggle: () => void; onLogout: () => void }) {
  const { user } = useAuth();
  const { theme, setTheme, followsSystem } = useTheme();
  const [changing, setChanging] = useState(false);
  const name = user?.name || user?.username || '';

  return (
    <Section title="내 계정" className="xl:row-span-2">
      {/* 카드의 테두리는 안쪽 그림자라 안의 채움이 덮는다. 1px 들여 줄의 hover가 테두리 안에서 끝나게 한다. */}
      <div className="p-px surface-card">
      <div className="divide-y divide-border overflow-hidden rounded-[calc(var(--radius-card)-1px)]">
        {/* 데모에는 로그인한 계정이 없다. 테마는 계정과 무관해 그대로 둔다. */}
        {user && <div className="flex min-w-0 items-center gap-lead p-5">
          {/* 사용자 목록의 이니셜 원과 같은 바탕·글자(선 토큰 border를 면으로 쓰지 않는다). */}
          <span aria-hidden="true" className="flex size-10 shrink-0 items-center justify-center rounded-full bg-surface-hover type-control text-text-muted">{initial(name)}</span>
          <div className="min-w-0 flex-1">
            <p className="wrap-anywhere type-label text-text">{name}</p>
            <p className="mt-intra flex flex-wrap gap-x-3 type-caption-stack text-text-faint">
              {name !== user.username && <span className="wrap-anywhere">{user.username}</span>}<span>{roleLabel(user.role)}</span>
            </p>
          </div>
          <Button variant="secondary" size="sm" onClick={onLogout}>로그아웃</Button>
        </div>}
        {user && <div className="flex min-h-13 items-center justify-between gap-heading px-5 py-2">
          <span className="type-label text-text">비밀번호</span>
          <Button variant="secondary" size="sm" aria-label="비밀번호 변경" onClick={() => setChanging(true)}>변경</Button>
        </div>}
        <div>
          <ValueRow id={themeId} label="테마" scope="이 브라우저에만 적용" inset="px-5" open={themeOpen} onToggle={onThemeToggle}
            value={followsSystem ? '시스템 설정' : THEMES.find((t) => t.value === theme)?.label ?? theme}>
            <ThemePicker value={theme} onChange={setTheme} />
          </ValueRow>
        </div>
      </div>
      </div>
      {changing && <PasswordDialog onClose={() => setChanging(false)} />}
    </Section>
  );
}
