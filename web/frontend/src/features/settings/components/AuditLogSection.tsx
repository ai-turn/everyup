import { Tooltip } from '../../../components/common/Tooltip';
import { LoadErrorBanner } from '../../../components/common';
import { useEffect, useState } from 'react';
import { api, type AuditEvent } from '../../../services/api';
import { useAuth } from '../../../contexts/AuthContext';
import { env } from '../../../config/env';
import { SectionCard } from './SectionCard';
import { formatFullDateTime } from '../../../utils/incidentFormat';

const BODY_VIEW_ACTION = 'trace.body.view';
// Audit rows are human actions kept for the body-capture retention window, so
// this covers the whole trail in practice. The heading says "최근 N건" rather
// than a total, because the endpoint reports no unpaged count.
const AUDIT_LIMIT = 200;

function bodyCountOf(metadata?: string): number | undefined {
  if (!metadata) return undefined;
  try {
    const parsed = JSON.parse(metadata) as { capturedBodyEvents?: number };
    return parsed.capturedBodyEvents;
  } catch {
    return undefined;
  }
}

// Admin-only audit trail of captured-body views. Renders nothing for
// non-admins (mock mode has no audit endpoint and shows the empty trail), so it
// can be dropped into the settings views unconditionally.
export function AuditLogSection() {

  const { user } = useAuth();
  const [events, setEvents] = useState<AuditEvent[] | null>(env.useMock ? [] : null);
  const [failed, setFailed] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  const isAdmin = user?.role === 'admin';

  useEffect(() => {
    if (!isAdmin || env.useMock) return;
    let alive = true;
    // 조회 실패를 `열람 기록이 없습니다`로 보이지 않는다(DESIGN.md §2.8).
    api
      .getAuditEvents({ action: BODY_VIEW_ACTION, limit: AUDIT_LIMIT })
      .then((rows) => { if (alive) setEvents(rows); })
      .catch(() => { if (alive) setFailed(true); });
    return () => { alive = false; };
  }, [isAdmin, reloadKey]);

  if (!isAdmin) return null;

  return (
    <SectionCard title="요청·응답 본문 열람 기록">
      {failed ? (
        <LoadErrorBanner inline title="열람 기록을 불러오지 못했습니다" onRetry={() => { setFailed(false); setReloadKey((k) => k + 1); }} />
      ) : !events ? (
        <p className="type-body text-text-muted">불러오는 중…</p>
      ) : events.length === 0 ? (
        <p className="type-body text-text-muted">열람 기록이 없습니다</p>
      ) : (
        <>
        <p className="mb-2 type-caption text-text-faint">{`최근 ${events.length}건`}</p>
        <ul>
          {events.map((event) => {
            const count = bodyCountOf(event.metadata);
            return (
              <li key={event.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 type-body">
                <span className="font-medium text-text">{event.username}</span>
                <Tooltip content={event.traceId} focusable><span className="min-w-0 flex-1 truncate text-text-muted">
                  {`Trace ${(event.traceId ?? '').slice(0, 12)} 본문 열람`}
                </span></Tooltip>
                {typeof count === 'number' && (
                  <span className="type-caption text-text-muted">{`본문 ${count}건`}</span>
                )}
                <span className="type-caption text-text-faint">
                  {formatFullDateTime(event.createdAt)}
                </span>
              </li>
            );
          })}
        </ul>
        </>
      )}
    </SectionCard>
  );
}
