import { useEffect, useRef, useState, type ReactNode } from 'react';
import { TriangleAlert } from 'lucide-react';
import { Tooltip } from '../../../components/common/Tooltip';
import { CollectionStatusBadge, LoadErrorBanner, SecretBox, SegmentedControl } from '../../../components/common';
import type { DirectSetupStatus, SignalReceipt } from '../../../services/api';
import { useSetupStatus } from '../useSetupStatus';
import { useConnectionAddress } from '../useConnectionAddress';
import { COLLECTOR_MISSING_KEY, REJECTION_COPY, UNIDENTIFIED_COPY } from '../rejectionCopy';
import { DOCKER_CAPABILITY_NAME } from '../../connections/connectCopy';
import { OS_OPTIONS, checkCommand, type SetupOs } from '../../telemetry/appSetups';
import { lastReceipt, receiptState } from '../../telemetry/signals';
import { formatAgo, formatFullDateTime } from '../../../utils/incidentFormat';

const labels: Record<string, string> = { ...DOCKER_CAPABILITY_NAME, traces: DOCKER_CAPABILITY_NAME.api };

/** hints는 아직 오지 않은 데이터 옆에, notes는 그 데이터의 줄 아래에 보인다. */
export function ReceiptList({ signals, expected, hints = {}, notes = {} }: { signals: SignalReceipt[]; expected: string[]; hints?: Record<string, string>; notes?: Record<string, ReactNode> }) {
  return <ul className="space-y-label" aria-live="polite">
    {expected.map(signal => {
      const last = lastReceipt(signals, signal);
      return <li key={signal} className="space-y-intra type-body text-text">
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-intra">
          <span className="self-center"><CollectionStatusBadge status={receiptState(last)} /></span>
          {labels[signal] ?? signal}
          {/* 받은 적이 없으면 배지(`수신 대기`)가 이미 말한다. */}
          {last && <Tooltip content={formatFullDateTime(last)} focusable><span className="text-text-muted">
            마지막 수신 {formatAgo(last)}
          </span></Tooltip>}
        </div>
        {notes[signal] ?? (!last && hints[signal] && <p className="text-text-muted">{hints[signal]}</p>)}
      </li>;
    })}
  </ul>;
}

/** One shape for every "did the data arrive?" block, wherever it is shown. */
// heading: 이 블록을 담은 제목의 한 단계 아래(설정 가이드 안이면 그 단계 제목과 같은 수준). null이면 바깥 제목이 이름이다.
export function ReceiptPanel({ signals, expected, error, note, heading: Heading = 'h4', hints, notes, children }: {
  signals: SignalReceipt[]; expected: string[]; error?: string; note?: string; heading?: 'h3' | 'h4' | null;
  hints?: Record<string, string>; notes?: Record<string, ReactNode>; children?: ReactNode;
}) {
  return <section aria-label="데이터 수신 확인" className="space-y-label surface-sunken p-4">
    {Heading && <Heading className="type-label text-text">데이터 수신 확인</Heading>}
    {/* 다시 시도 버튼이 없는 까닭: 5초마다 스스로 다시 확인한다. 그 사실을 말하지 않으면 멈춘 실패로 읽혔다. */}
    {error ? <LoadErrorBanner inline title="수신 상태를 확인하지 못했습니다" message={`${error} 5초마다 다시 확인합니다.`} /> : <ReceiptList signals={signals} expected={expected} hints={hints} notes={notes} />}
    {note && <p className="type-body text-text-muted">{note}</p>}
    {children}
  </section>;
}

/** 거절한 이유 한 줄과 할 일. 상태색은 모양에만 쓴다. */
function Problem({ title, at, children, action }: { title: ReactNode; at?: string; children: ReactNode; action?: ReactNode }) {
  return <div className="flex items-start gap-1.5">
    <TriangleAlert className="icon-lead text-attn-text" />
    <div className="min-w-0 space-y-intra">
      <p className="type-label text-text">{title}{at && <span className="ml-2 type-caption text-text-muted">{formatAgo(at)}</span>}</p>
      <p className="wrap-anywhere text-text-muted">{children}</p>
      {action}
    </div>
  </div>;
}

/** 이 시간이 지나도 아무것도 오지 않으면 확인할 것을 보인다. */
const SILENT_AFTER_MS = 2 * 60_000;

/** 기다리기 시작한 때부터 SILENT_AFTER_MS가 지났는가. since가 없으면 이 화면을 연 때부터 센다. */
function useWaitedLong(since?: string) {
  const [startedAt] = useState(() => since ? Date.parse(since) : Date.now());
  const [late, setLate] = useState(() => Date.now() - startedAt >= SILENT_AFTER_MS);
  useEffect(() => {
    const timer = setTimeout(() => setLate(true), Math.max(0, startedAt + SILENT_AFTER_MS - Date.now()));
    return () => clearTimeout(timer);
  }, [startedAt]);
  return late;
}

/** 앱이 있는 서버에서 실행할 확인 명령에 넣을 값. 모르면 저장된 주소, 키 자리 표시, 이 안에서 고르는 운영체제다. */
export interface CheckContext { endpoint?: string; apiKey?: string; os?: SetupOs }

const APP_QUESTIONS = ['환경 변수를 넣은 뒤 앱을 재시작했나요?', '앱에 요청을 보냈나요?', '앱이 있는 서버에서 EveryUp 주소에 접속할 수 있나요?'];

function NothingArrived({ questions, signal, check }: { questions?: string[]; signal: string; check: CheckContext }) {
  const address = useConnectionAddress();
  const [picked, setPicked] = useState<SetupOs>('unix');
  const os = check.os ?? picked;
  const endpoint = check.endpoint || address.endpoint;
  return <div role="status" className="space-y-label border-t border-border pt-3 type-body text-text">
    <p className="flex items-start gap-1.5 type-label"><TriangleAlert className="icon-lead text-attn-text" />2분이 지나도 데이터가 오지 않습니다</p>
    <ol className="list-decimal space-y-intra pl-5">{(questions ?? APP_QUESTIONS).map(question => <li key={question}>{question}</li>)}</ol>
    <p className="text-text-muted">아래 명령으로 연결을 확인하세요. {questions ? '200이 나오면 주소와 API Key가 맞습니다.' : '200이 나오면 주소와 API Key는 맞는 것이므로, 프로토콜이 http/protobuf인지 확인하세요.'}</p>
    {!check.os && <SegmentedControl options={OS_OPTIONS} value={os} onChange={setPicked} ariaLabel="확인 명령의 운영체제" />}
    {endpoint && <SecretBox value={checkCommand({ endpoint, apiKey: check.apiKey, signal, os })} label="확인 명령" toastMessage="확인 명령을 복사했습니다" />}
  </div>;
}

/**
 * 직접 연결(앱, OpenTelemetry Collector)의 수신 확인. 무엇이 왔는지, 거절했다면 이유와 할 일, 2분이 지나도 오지 않으면 확인할 것을 보인다.
 * 누가 보냈는지 모르는 거절(키가 틀리거나 없음)은 이 앱에서 온 것이 하나도 없을 때만 보인다. 서버가 관리자에게만 보낸다.
 */
export function TelemetryReceiptStatus({ path, expected, hints, note, heading, since, questions, collector = false, check = {}, onReceived, enableAction }: {
  path: string;
  expected: string[];
  hints?: Record<string, string>;
  note?: string;
  heading?: 'h3' | 'h4' | null;
  /** 기다리기 시작한 시각(앱을 만든 시각). 없으면 화면을 연 때다. */
  since?: string;
  /** 명령으로 연결한 앱이나 서버에서 확인할 것. 없으면 환경 변수를 직접 넣은 앱이고, 프로토콜도 말한다. */
  questions?: string[];
  /** 서버의 OpenTelemetry Collector가 보내는 연결(서버 로그, 인프라)이다. */
  collector?: boolean;
  check?: CheckContext;
  /** 기다리던 데이터의 첫 수신. 데이터마다 한 번이다. */
  onReceived?: () => void;
  /** 받지 않는 데이터가 오고 있을 때 그 자리에서 켜는 버튼. */
  enableAction?: (signal: string) => ReactNode;
}) {
  const { data, error } = useSetupStatus<DirectSetupStatus>(path);
  const late = useWaitedLong(since);
  const received = data ? expected.filter(signal => lastReceipt(data.signals, signal)).length : 0;
  const nothing = received === 0;

  const seen = useRef<number | null>(null);
  useEffect(() => {
    if (!data) return;
    if (received > (seen.current ?? received)) onReceived?.();
    seen.current = received;
  }, [data, received, onReceived]);

  // 서버 로그로 연결한 앱도 로그가 아닌 데이터는 앱이 보낸다.
  const fromCollector = (signal: string) => collector && (signal === 'logs' || expected[0] === 'infrastructure');
  const rejections = data?.rejections ?? [];
  const notes = Object.fromEntries(rejections.map(({ signal, reason, at }) => {
    const copy = REJECTION_COPY[reason];
    return [signal, <Problem key={signal} title={copy.title} at={at} action={reason === 'signal_off' && enableAction?.(signal)}>{copy.action(signal, fromCollector(signal))}</Problem>];
  }));
  // 받지 않는 데이터(꺼진 신호, 인프라에 온 로그)가 오면 그 데이터의 줄을 더한다.
  const extra = rejections.map(({ signal }) => signal).filter(signal => !expected.includes(signal));
  const strangers = nothing && rejections.length === 0 ? (data?.unidentified ?? []).slice(0, 3) : [];
  return <ReceiptPanel signals={data?.signals ?? []} expected={expected} error={error} note={note} heading={heading} hints={hints} notes={notes}>
    {extra.length > 0 && <ul className="space-y-label type-body">{extra.map(signal => <li key={signal} className="space-y-intra"><p className="text-text">{labels[signal] ?? signal}</p>{notes[signal]}</li>)}</ul>}
    {strangers.length > 0 && <ul className="space-y-label type-body">{strangers.map(({ source, reason, at }) => <li key={source}>
      <Problem at={at} title={`${source}에서 보낸 데이터를 거부했습니다`}>{collector && reason === 'missing_key' ? COLLECTOR_MISSING_KEY : UNIDENTIFIED_COPY[reason]}</Problem>
    </li>)}</ul>}
    {data && late && nothing && rejections.length === 0 && <NothingArrived questions={questions} signal={expected[0] === 'infrastructure' ? 'metrics' : expected[0]} check={check} />}
  </ReceiptPanel>;
}
