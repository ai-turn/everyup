import { useEffect, useState } from 'react';
import { List, ListRow, LoadErrorBanner } from '../../../components/common';
import { api } from '../../../services/api';
import { MAINTENANCE_PATH } from '../../maintenance/maintenancePaths';
import { SectionCard } from './SectionCard';
import { CalendarClock, ChevronRight } from 'lucide-react';

/** 점검 시간의 요약 줄. 목록과 편집은 하위 페이지(/settings/maintenance)에 있다(목업 §3.1). */
export function MaintenanceSection() {
  const [summary, setSummary] = useState<string>('');
  const [failed, setFailed] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  useEffect(() => {
    let alive = true;
    api.getMaintenanceWindows().then((windows) => {
      if (!alive) return;
      const upcoming = windows.filter((w) => w.state === 'upcoming').length;
      const active = windows.filter((w) => w.state === 'active').length;
      setSummary(upcoming + active === 0 ? '예정된 점검 없음' : [upcoming > 0 && `예정 ${upcoming}개`, active > 0 && `진행 중 ${active}개`].filter(Boolean).join(', '));
    }).catch(() => { if (alive) setFailed(true); });
    return () => { alive = false; };
  }, [reloadKey]);
  return (
    <SectionCard title="점검 시간" subtitle="점검 중에는 알림을 보내지 않고 업타임에 장애로 세지 않습니다">
      {failed ? (
        <LoadErrorBanner inline title="점검 시간을 불러오지 못했습니다" onRetry={() => { setFailed(false); setReloadKey((k) => k + 1); }} />
      ) : (
        <List label="점검 시간">
          <ListRow to={MAINTENANCE_PATH} marker={<CalendarClock className="text-text-muted" />} title="점검 시간 관리" detail={summary || ' '} detailSize="caption"
            trailing={<ChevronRight className="text-text-faint" />} />
        </List>
      )}
    </SectionCard>
  );
}
