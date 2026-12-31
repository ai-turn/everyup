import { useHeldRows } from '../../hooks/useHeldRows';
import { useListSearch } from '../../hooks/useListSearch';
import type { AlertRule, AlertSeverity } from '../../services/api';
import { ruleAppliesTo, type AlertTarget } from './alertTarget';
import type { SortDir } from '../../components/common/SortButton';
import type { SortKey } from './components/AlertRulesList';
import { compareRuleSeverity, compareRuleStatus, RULE_CATEGORIES, ruleCategory, ruleStatus, ruleUsesChannel, SEVERITY_ORDER, targetLabel, type RuleStatus, type TargetNames } from './ruleDisplay';

const STATUSES: readonly RuleStatus[] = ['firing', 'quiet', 'off'];
const SORTS: readonly SortKey[] = ['firing', 'severity', 'name', 'target', 'category'];
const oneOf = <T extends string>(values: readonly T[], value: string | null): T | null => values.includes(value as T) ? value as T : null;

/**
 * 알림 규칙 목록의 조건. 주소에 두어 뒤로 가기와 새로고침에서 남는다. 상태 칩의 개수는 다른 조건을 따른다.
 * 직접 켜고 끈 규칙은 바꾸기 전 상태의 자리에 남는다(useHeldRows).
 *
 * @param compact 휴대폰 목록. 검색·심각도·정렬 조작이 없으므로 주소에 있어도 적용하지 않는다(풀 길이 없다).
 */
export function useRuleFilters(rules: AlertRule[], names: TargetNames, target: AlertTarget | null, compact = false) {
  const { params, query, search: typed, setQuery, setParam, setValues, clearFilters } = useListSearch();
  const channelId = params.get('channel');
  const status = oneOf(STATUSES, params.get('status'));
  const category = oneOf(RULE_CATEGORIES, params.get('type'));
  const severity = compact ? null : oneOf(Object.keys(SEVERITY_ORDER) as AlertSeverity[], params.get('severity'));
  const search = compact ? '' : typed;
  // 기본은 발동 순이다: 지금 울리는 규칙이 맨 위다(DESIGN.md §4.5 알림 규칙 표).
  const sortKey: SortKey = (compact ? null : oneOf(SORTS, params.get('sort'))) ?? 'firing';
  const sortDir: SortDir = !compact && params.get('dir') === 'desc' ? 'desc' : 'asc';
  const { hold, place } = useHeldRows<AlertRule>(JSON.stringify([target, channelId, status, category, severity, search, sortKey, sortDir]));

  // 대상 필터는 다른 조건과 따로 센다: 대상에 적용되는 규칙이 없으면 빈 상태가 다르다.
  const targetRules = target ? rules.filter((rule) => ruleAppliesTo(rule, target)) : rules;
  const matching = targetRules.filter((rule) => {
    if (category && ruleCategory(rule) !== category) return false;
    if (severity && rule.severity !== severity) return false;
    return !search || rule.name.toLowerCase().includes(search) || targetLabel(rule, names).toLowerCase().includes(search);
  });

  const sendsTo = (rule: AlertRule) => !channelId || (rule.isEnabled && ruleUsesChannel(rule, channelId));
  const compare = (a: AlertRule, b: AlertRule) => {
    if (sortKey === 'firing') return compareRuleStatus(a, b);
    if (sortKey === 'severity') return compareRuleSeverity(a, b);
    if (sortKey === 'name') return a.name.localeCompare(b.name);
    if (sortKey === 'target') return targetLabel(a, names).localeCompare(targetLabel(b, names));
    return ruleCategory(a).localeCompare(ruleCategory(b));
  };
  const visibleRules = matching
    .filter((rule) => sendsTo(place(rule)) && (!status || ruleStatus(place(rule)) === status))
    .sort((a, b) => compare(place(a), place(b)) * (sortDir === 'asc' ? 1 : -1));

  return {
    query, setQuery, channelId, status, category, severity, sortKey, sortDir, hold, targetRules, visibleRules,
    /** 상태 칩이 세는 규칙. 지금 상태로 센다. */
    countedRules: matching.filter(sendsTo),
    setStatus: (value: RuleStatus | null) => setParam('status', value),
    setCategory: (value: string | null) => setParam('type', value),
    setSeverity: (value: string | null) => setParam('severity', value),
    clearChannel: () => setParam('channel', null),
    onSort: (key: SortKey) => {
      const dir: SortDir = sortKey === key && sortDir === 'asc' ? 'desc' : 'asc';
      setValues({ sort: key === 'firing' ? null : key, dir: dir === 'asc' ? null : dir });
    },
    clear: () => clearFilters(['channel', 'status', 'type', 'severity']),
  };
}

export type RuleFilters = ReturnType<typeof useRuleFilters>;
