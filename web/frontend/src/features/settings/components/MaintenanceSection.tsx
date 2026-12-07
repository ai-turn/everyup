import { CalendarClock } from 'lucide-react';
import { api } from '../../../services/api';
import { MAINTENANCE_PATH } from '../../maintenance/maintenancePaths';
import { SummaryRow } from './SummaryRow';

const loadSummary = () => api.getMaintenanceWindows().then((windows) => {
  const upcoming = windows.filter((w) => w.state === 'upcoming').length;
  const active = windows.filter((w) => w.state === 'active').length;
  return upcoming + active === 0 ? '예정된 점검 없음' : [upcoming > 0 && `예정 ${upcoming}개`, active > 0 && `진행 중 ${active}개`].filter(Boolean).join(', ');
});

/** 환경 설정 홈 `관리` 목록의 점검 시간 줄. 목록과 편집은 하위 페이지(/settings/maintenance)에 있다(목업 §3.1). */
export function MaintenanceRow() {
  return <SummaryRow to={MAINTENANCE_PATH} icon={CalendarClock} title="점검 시간 관리" load={loadSummary}
    failedTitle="점검 시간을 불러오지 못했습니다" retryLabel="점검 시간 다시 시도" />;
}
