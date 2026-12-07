import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { EmptyState } from '../../../components/common';
import { useIsAdmin } from '../../../contexts/AuthContext';
import { connectSubject, type ConnectTarget } from '../../connections/connectCopy';
import { Activity, ChartLine, Cpu, Globe, ScrollText, type LucideIcon } from 'lucide-react';

// 빈 상태의 아이콘은 그 기능의 아이콘이다(DESIGN §4.1). 원 안의 ⊕는 누를 수 없는 추가 버튼처럼 보였다.
const ICON: Record<ConnectTarget, LucideIcon> = { uptime: Activity, infrastructure: Cpu, logs: ScrollText, api: Globe, metrics: ChartLine };

/**
 * 연결된 대상이 없는 기능 탭의 안내. children 자리에 연결을 시작하는 버튼을 둔다(AdminOnly).
 * 읽기 전용 계정에게는 누를 버튼이 없으므로 "연결을 누르면"을 말하지 않고, 관리자가 하면 여기에 보인다고 말한다(DESIGN §4.11).
 */
export function ConnectPrompt({ target, title, description, children }: { target: ConnectTarget; title: string; description: string; children: ReactNode }) {
  const admin = useIsAdmin();
  const verb = target === 'uptime' ? '추가' : '연결';
  // 서버 상세의 h1 바로 아래 탭 패널이므로 제목은 h2다.
  return admin
    ? <EmptyState icon={ICON[target]} title={title} description={description} headingLevel="h2">{children}</EmptyState>
    : <EmptyState icon={ICON[target]} title={`아직 ${verb}한 ${connectSubject(target)} 없습니다`} description={`관리자가 ${verb}하면 여기에 보입니다.`} headingLevel="h2" />;
}

/** 탭 줄 오른쪽의 조작 자리(ServerDetailPage)에 그린다. 자리가 아직 없으면 그리지 않는다. */
export function TabAction({ slot, children }: { slot?: HTMLElement | null; children: ReactNode }) {
  return slot ? createPortal(children, slot) : null;
}

/** 탭 본문의 자리 표시. 다른 화면으로 옮겨 가는 중이다. */
export function PanelPlaceholder() {
  return (
    <div role="status" className="h-96 rounded-xl bg-surface-hover">
      <span className="sr-only">불러오는 중…</span>
    </div>
  );
}
