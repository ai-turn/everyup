import { Button, DetailMeta, NoValue, StatusLight, type DetailMetaField } from '../../../components/common';
import type { ReactNode } from 'react';
import { AdminOnly } from '../../../contexts/AuthContext';
import { formatDateTime } from '../../../utils/incidentFormat';
import type { PanelStatus } from '../../servers/serverStatus';
import { KeyRound } from 'lucide-react';

// 서버 탭의 직접 연결(Logs·Metrics·API·Collector) 상세의 연결 메타데이터. 수집 키·마지막 수집은
// 대상의 속성이지 본문이 아니라서 카드가 아니라 제목 아래 DetailMeta로 둔다.
interface DirectConnectionMetaProps {
  apiKeyMasked?: string;
  lastSeenAt?: string | null;
  /** 신호 목록(직접 서비스) 또는 어댑터(Collector) */
  detail: { label: string; value: string };
  onRotateKey: () => void;
  /** 기능별 설정 — 로그의 수집 레벨처럼 그 상세에만 있는 칸 */
  extraFields?: DetailMetaField[];
  /** 좁은 화면에서 속성 목록을 접는다 — 본문(로그 목록)이 첫 화면 밖으로 밀리는 상세용 */
  collapseOnMobile?: boolean;
  collapseLabel?: string;
  /** 모든 폭에서 속성 목록을 접는다(서버 탭) */
  collapsed?: boolean;
  /** 상태 바로 뒤에 붙는 설명(예: 확인 필요의 원인) */
  statusDetail?: ReactNode;
  /** 상태 줄 오른쪽 끝(기간 선택, 조작). 좁으면 상태 줄 아래로 흐른다. */
  statusAside?: ReactNode;
  /** 탭이 정한 상태(탭의 상태 점과 같은 판정). 이전 정보이면 마지막 수집 시각을 숨긴다. */
  status: PanelStatus;
  /** 차트 등 상태 줄과 연결 속성 사이에 놓일 본문 */
  children?: ReactNode;
}

export function DirectConnectionMeta({
  apiKeyMasked,
  lastSeenAt,
  detail,
  onRotateKey,
  extraFields = [],
  collapseOnMobile = false,
  collapseLabel,
  collapsed = false,
  statusDetail,
  statusAside,
  status,
  children,
}: DirectConnectionMetaProps) {
  const statusLine = (
        <>
          {/* 상태 묶음과 조작 묶음을 나눈다. 한 줄의 flex-wrap에 섞여 있으면 폭에 따라 `마지막 수신`과 버튼이 아무 데서나 꺾였다. */}
          <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
            <StatusLight tone={status.tone} label={status.label} />
            {status.detail && <span>{status.detail}</span>}
            {statusDetail}
            {/* 아직 받지 않았으면 상태(`수신 대기`)가 이미 말한다. 같은 말을 두 번 두지 않는다. */}
            {!status.stale && lastSeenAt && <span className="tabular-nums">마지막 수신 {formatDateTime(lastSeenAt)}</span>}
          </span>
          {/* 연결 중지는 드물게 쓰는 조작이라 부르는 쪽의 더보기에 둔다(DESIGN.md §4.1). 상태 줄에 두면 390px에서 한 줄을 따로 차지했다. */}
          {/* 기간 선택과 `알림 규칙`·⋮은 한 묶음으로 오른쪽 끝에 선다. 좁으면 다음 줄 전체 폭으로 내려간다. */}
          {statusAside && <div className="ml-auto flex flex-wrap items-center justify-end gap-lead max-sm:w-full">{statusAside}</div>}
        </>
  );
  const fields = [
        {
          label: 'API Key',
          value: (
            // 키는 자르지 않는다(가린 키라 짧고, 잘리면 다시 읽을 길이 없었다). 좁으면 버튼이 다음 줄로 내려간다.
            // 버튼은 키 바로 뒤다. 칸 끝에 두면 키와 200px 떨어졌다.
            <span className="flex min-w-0 flex-wrap items-center gap-x-3">
              {apiKeyMasked ? <span className="min-w-0 break-all font-mono">{apiKeyMasked}</span> : <NoValue reason="저장된 API Key 없음" />}
              <AdminOnly><Button variant="ghost" onClick={onRotateKey}><KeyRound />API Key 재발급</Button></AdminOnly>
            </span>
          ),
        },
        // mono 아님 — 신호 목록('logs, metrics')도 어댑터명('OpenTelemetry Collector')도
        // 복사해 쓰는 코드가 아니라 읽는 값이다. 코드인 수집 키만 mono로 둔다.
        { label: detail.label, value: detail.value },
        ...extraFields,
  ];
  const foldProps = { collapseOnMobile, collapseLabel, collapsed };
  if (children) return <>
    <DetailMeta status={statusLine} />
    {children}
    <DetailMeta fields={fields} {...foldProps} />
  </>;
  return <DetailMeta status={statusLine} fields={fields} {...foldProps} />;
}
