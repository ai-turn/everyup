/** 폼 값이 처음 값과 다른가(저장하지 않은 입력, useLeaveGuard). 키 순서는 보지 않는다: react-hook-form의 값과 기본값은 순서가 어긋날 수 있다. */
export function hasChanges(current: unknown, initial: unknown): boolean {
  if (Object.is(current, initial)) return false;
  if (typeof current !== 'object' || typeof initial !== 'object' || current === null || initial === null) return true;
  if (Array.isArray(current) !== Array.isArray(initial)) return true;
  const a = current as Record<string, unknown>;
  const b = initial as Record<string, unknown>;
  for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) if (hasChanges(a[key], b[key])) return true;
  return false;
}
