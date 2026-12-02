import { useEffect, useRef, useState } from 'react';
import { Navigate, useParams, useSearchParams } from 'react-router-dom';
import { toast } from 'react-hot-toast';
import { Check, CircleAlert, CircleCheck, LoaderCircle } from 'lucide-react';
import { Button, ButtonLink, EmptyState } from '../../components/common';
import { api, type IncidentView } from '../../services/api';
import { ApiError, getErrorMessage } from '../../utils/errors';
import { formatFullDateTime } from '../../utils/incidentFormat';
import { ackLabel } from '../../features/incidents/ackText';

type State =
  | { kind: 'loading' }
  | { kind: 'done'; incident: IncidentView; mine: boolean }
  | { kind: 'error'; title: string; message?: string; incident?: IncidentView };

/**
 * 알림 메시지의 `확인하기` 링크(`/incidents/:id?ack=1`). 로그인이 필요하고, 로그인돼 있지 않으면 로그인 뒤 이리로 돌아온다.
 * 링크에는 ID만 있다(토큰·서명 없음): 메시지가 밖으로 전달돼도 계정 없이는 확인되지 않는다.
 * 업타임 장애는 확인하고 그 모니터로 간다(머리말에 "누가 언제 확인"이 보인다). 자원·API 요청 규칙 위반은 이 화면에 결과를 둔다.
 */
export function IncidentAckPage() {
  const { id = '' } = useParams();
  const [search] = useSearchParams();
  const ack = search.get('ack') === '1';
  const [state, setState] = useState<State>({ kind: 'loading' });
  const started = useRef(false);

  useEffect(() => {
    // 개발 모드의 StrictMode는 effect를 두 번 부른다. 확인은 먼저 한 사람이 남으므로 두 번 보내도 같지만 토스트가 둘이 된다.
    if (started.current) return;
    started.current = true;
    (async () => {
      try {
        const before = ack ? await api.getIncident(id) : undefined;
        const incident = ack && !before?.ack && !before?.resolvedAt ? await api.ackIncident(id, 'link') : before ?? await api.getIncident(id);
        const mine = Boolean(ack && !before?.ack && incident.ack);
        setState({ kind: 'done', incident, mine });
        if (mine) toast.success('확인했습니다. 반복 알림을 멈춥니다');
      } catch (error) {
        if (error instanceof ApiError && error.status === 404) setState({ kind: 'error', title: '장애를 찾을 수 없습니다', message: '삭제된 모니터나 규칙의 장애일 수 있습니다.' });
        else setState({ kind: 'error', title: '장애를 확인하지 못했습니다', message: getErrorMessage(error) });
      }
    })();
  }, [ack, id]);

  if (state.kind === 'loading') {
    return <div role="status" className="flex h-64 items-center justify-center gap-3 text-text-muted"><LoaderCircle size={20} className="animate-spin" />{ack ? '확인하는 중' : '불러오는 중'}</div>;
  }
  if (state.kind === 'error') {
    return <EmptyState icon={CircleAlert} title={state.title} description={state.message} headingLevel="h1"><ButtonLink variant="secondary" to="/">개요로</ButtonLink></EmptyState>;
  }
  const { incident, mine } = state;
  // 업타임 장애는 모니터 화면이 확인 상태를 보인다. 거기로 보낸다.
  if (incident.kind === 'outage' && (incident.ack || incident.resolvedAt)) return <Navigate to={incident.targetPath} replace />;

  const title = incident.resolvedAt ? '이미 복구되었습니다'
    : incident.ack ? (mine ? '확인했습니다' : `${ackLabel(incident.ack)}했습니다`) : '확인 전입니다';
  const description = [
    `${incident.targetName}, ${formatFullDateTime(incident.startedAt)} 시작`,
    incident.ack && !incident.resolvedAt ? '복구될 때까지 이 규칙은 다시 알리지 않습니다' : undefined,
  ].filter(Boolean).join('. ');
  const acknowledge = async () => {
    try {
      setState({ kind: 'done', incident: await api.ackIncident(id), mine: true });
    } catch (error) {
      toast.error(getErrorMessage(error));
    }
  };
  return (
    <EmptyState icon={incident.ack || incident.resolvedAt ? CircleCheck : CircleAlert} title={title} description={description} headingLevel="h1">
      <div className="flex flex-wrap justify-center gap-2">
        {!incident.ack && !incident.resolvedAt && <Button variant="primary" onClick={() => void acknowledge()}><Check />확인</Button>}
        <ButtonLink variant="secondary" to={incident.targetPath}>{incident.targetPath.startsWith('/alerts') ? '발송 이력 보기' : '대상 보기'}</ButtonLink>
      </div>
    </EmptyState>
  );
}
