import { useEffect, useRef, useState } from 'react';
import { Navigate, useParams, useSearchParams } from 'react-router-dom';
import { toast } from 'react-hot-toast';
import { Check, CircleAlert, LoaderCircle } from 'lucide-react';
import { Button, ButtonLink, DetailMeta, EmptyState, PageHeader, StatusLight } from '../../components/common';
import { useBreadcrumb } from '../../contexts/BreadcrumbContext';
import { api, type IncidentView } from '../../services/api';
import { ApiError, getErrorMessage } from '../../utils/errors';
import { ackLabel, incidentFacts } from '../../features/incidents/ackText';

type State =
  | { kind: 'loading' }
  | { kind: 'done'; incident: IncidentView }
  | { kind: 'error'; title: string; message?: string; incident?: IncidentView };

/**
 * 알림 메시지의 `확인하기` 링크(`/incidents/:id?ack=1`). 로그인이 필요하고, 로그인돼 있지 않으면 로그인 뒤 이리로 돌아온다.
 * 링크에는 ID만 있다(토큰·서명 없음): 메시지가 밖으로 전달돼도 계정 없이는 확인되지 않는다.
 * 업타임 장애는 확인하고 그 모니터로 간다(머리말에 "누가 언제 확인"이 보인다). 자원·API 요청 규칙 위반은 이 화면에 결과를 둔다.
 * 다른 상세처럼 머리말(대상 이름 + 상태 줄)이다. 빈 상태 틀을 빌리면 진행 중인 장애가 회색 아이콘과 16px 제목으로만 보였다(2026-12-18 점검).
 */
export function IncidentAckPage() {
  const { id = '' } = useParams();
  const [search] = useSearchParams();
  const ack = search.get('ack') === '1';
  const [state, setState] = useState<State>({ kind: 'loading' });
  const started = useRef(false);
  // 알림 섹션의 화면이다(navSections의 aliases): 경로는 `알림 / 장애`, 사이드바는 알림을 고른다.
  useBreadcrumb([{ label: '장애' }]);

  useEffect(() => {
    // 개발 모드의 StrictMode는 effect를 두 번 부른다. 확인은 먼저 한 사람이 남으므로 두 번 보내도 같지만 토스트가 둘이 된다.
    if (started.current) return;
    started.current = true;
    (async () => {
      try {
        const before = ack ? await api.getIncident(id) : undefined;
        const incident = ack && !before?.ack && !before?.resolvedAt ? await api.ackIncident(id, 'link') : before ?? await api.getIncident(id);
        setState({ kind: 'done', incident });
        if (ack && !before?.ack && incident.ack) toast.success('확인했습니다. 반복 알림을 멈춥니다');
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
  const { incident } = state;
  // 업타임 장애는 모니터 화면이 확인 상태를 보인다. 거기로 보낸다.
  if (incident.kind === 'outage' && (incident.ack || incident.resolvedAt)) return <Navigate to={incident.targetPath} replace />;

  const open = !incident.resolvedAt;
  const acknowledge = async () => {
    try {
      setState({ kind: 'done', incident: await api.ackIncident(id) });
      toast.success('확인했습니다. 반복 알림을 멈춥니다');
    } catch (error) {
      toast.error(getErrorMessage(error));
    }
  };
  return (
    <PageHeader
      title={incident.targetName}
      // 상태 줄: 상태와 맡은 사람, 그리고 시작·경과·규칙. 모니터 상세의 상태 줄과 같은 말(`맡은 사람 없음`, `…이 12:41에 확인`)이다.
      meta={<DetailMeta
        status={<>
          <StatusLight tone={open ? 'error' : 'healthy'} label={open ? '장애' : '복구됨'} pulse={open} />
          {incident.ack ? <span className="text-text">{ackLabel(incident.ack)}</span> : open && <span>맡은 사람 없음</span>}
          {incidentFacts(incident).map((fact) => <span key={fact} className="tabular-nums">{fact}</span>)}
        </>}
        fields={incident.message ? [{ label: '원인', value: incident.message }] : []}
      />}
      actions={<>
        {open && !incident.ack && <Button variant="primary" onClick={() => void acknowledge()}><Check />장애 확인</Button>}
        <ButtonLink variant="secondary" to={incident.targetPath}>{incident.targetPath.startsWith('/alerts') ? '발송 이력 보기' : '대상 보기'}</ButtonLink>
      </>}
    />
  );
}
