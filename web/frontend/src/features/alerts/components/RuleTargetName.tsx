import { Link } from 'react-router-dom';
import { ContainerName } from '../../../components/common/ContainerName';
import { Tooltip } from '../../../components/common/Tooltip';
import type { AlertRule } from '../../../services/api';
import { alertTargetPath } from '../alertTarget';
import { targetLabel, targetParts, type TargetNames } from '../ruleDisplay';

// 규칙 대상의 이름. 이름을 찾지 못한 대상은 설명(`이름을 불러오지 못한 대상`, `삭제된 대상`) 뒤에
// 내부 ID를 흐린 글자로 붙인다 — ID가 무엇을 가리키는지 확인할 단서는 남기되 이름처럼 읽히지 않게 한다.
// `stacked`: 한 줄로 말줄임하는 표 칸에서는 설명에 가려지지 않게 ID를 다음 줄에 둔다.
export function RuleTargetName({ rule, names, stacked = false }: { rule: AlertRule; names: TargetNames; stacked?: boolean }) {
  const { label, container, missingId } = targetParts(rule, names);
  if (!missingId) return <ContainerName wrap name={container} text={label} />;
  return stacked
    ? <>{label}<span className="block truncate type-caption text-text-faint">{missingId}</span></>
    : <>{label} <span className="text-text-faint">{missingId}</span></>;
}

/**
 * 규칙의 대상을 그 규칙이 보는 차트로 가는 텍스트 링크로(`alertTargetPath`, DESIGN.md §4.5 알림 규칙 표). 전체 대상이거나 지워진 대상은 글자다.
 * 규칙 표·카드, 모바일 카드, 발송 이력이 같이 쓴다. 표 칸에서 자를 때는 className에 truncate를 준다(링크가 잘리는 요소라 Tooltip overflow가 그대로 잰다).
 */
export function RuleTargetLink({ rule, names, stacked, className = '', overflow = false }: { rule: AlertRule; names: TargetNames; stacked?: boolean; className?: string; overflow?: boolean }) {
  const path = alertTargetPath(rule, names);
  const name = <RuleTargetName rule={rule} names={names} stacked={stacked} />;
  const target = path ? <Link to={path} className={`${className} link-underline`}>{name}</Link> : <span className={className}>{name}</span>;
  return overflow ? <Tooltip content={targetLabel(rule, names)} overflow>{target}</Tooltip> : target;
}
