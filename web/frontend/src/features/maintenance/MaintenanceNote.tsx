import { Link } from 'react-router-dom';
import { AdminOnly } from '../../contexts/AuthContext';
import type { ActiveMaintenance } from '../../services/api';
import { maintenanceEditPath } from './maintenancePaths';
import { alertsLabel, rangeLabel } from './maintenanceText';

/** 상세 머리말의 점검(서버·모니터 공통): 지금 회차와 이름, 수정 링크, 알림이 꺼졌는지. 앞의 `점검 중` 표시는 부르는 쪽이 둔다. */
export function MaintenanceNote({ maintenance }: { maintenance: ActiveMaintenance }) {
  return <>
    <span className="min-w-0 wrap-anywhere">{rangeLabel(maintenance.startsAt, maintenance.endsAt)}, {maintenance.name}
      <AdminOnly>{' '}<Link to={maintenanceEditPath(maintenance.id)} className="text-text-muted link-underline">점검 수정</Link></AdminOnly>
    </span>
    <span className="text-text-faint">{alertsLabel(maintenance.suppressAlerts)}</span>
  </>;
}
