import { useId } from 'react';
import { OptionText } from '../../../components/common';
import type { MergeInfrastructure } from '../../../services/api';

const NAME: Record<MergeInfrastructure, string> = { docker: 'Docker Collector', otel: 'OpenTelemetry Collector' };

/**
 * 호스트 지표 출처 고르기(서버당 하나, ADR 0012). Docker Collector와 OpenTelemetry Collector가 같은 호스트의 CPU·메모리·디스크를
 * 함께 모으게 되는 모든 흐름(합치기, 기존 서버에 Docker Collector 설치, 인프라 연결, Docker 기능 추가)이 같은 선택지를 쓴다.
 * 무엇이 바뀌는지는 흐름마다 달라서 설명(고르면 생기는 결과 한 문장)은 부르는 쪽이 준다.
 */
export function InfraSourceChoice({ value, onChange, descriptions, error, current }: {
  value: MergeInfrastructure | null;
  onChange: (value: MergeInfrastructure) => void;
  descriptions: Record<MergeInfrastructure, string>;
  /** 고르지 않고 제출했을 때의 안내. 제출 버튼을 미리 끄지 않고 제출할 때 알린다(바쁜 버튼·비활성 규칙, DESIGN.md §4.1). */
  error?: string;
  /** 지금 호스트 지표를 모으는 출처. 주면 선택지 이름이 `{출처} 유지`·`{출처}로 변경`이라 무엇이 바뀌는지 이름만으로 안다. */
  current?: MergeInfrastructure;
}) {
  const errorId = useId();
  return (
    <fieldset className="space-y-label" aria-describedby={error ? errorId : undefined}>
      <legend className="type-label text-text">호스트 지표 출처</legend>
      {/* 제출할 때 생기는 문장이라 바로 알린다(role=alert). 첫 선택지로 옮긴 포커스에서는 묶음의 설명으로 다시 읽힌다. */}
      {error && <p id={errorId} role="alert" className="type-body text-crit-text">{error}</p>}
      <div>{(['docker', 'otel'] as const).map((source) => (
        <label key={source} className="-mx-2 flex min-h-11 cursor-pointer items-start gap-3 rounded-md px-2 py-2 hover:bg-hover-fill active:bg-surface-active">
          <input type="radio" name="infrastructure-source" value={source} checked={value === source} onChange={() => onChange(source)}
            className="icon-lead h-4 w-4 shrink-0 cursor-pointer accent-accent" />
          <OptionText title={!current ? NAME[source] : source === current ? `${NAME[source]} 유지` : `${NAME[source]}로 변경`}
            description={descriptions[source]} />
        </label>
      ))}</div>
    </fieldset>
  );
}
