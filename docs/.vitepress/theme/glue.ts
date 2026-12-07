// 가운뎃점(·)이 줄 맨 앞에 오지 않게 앞 글자에 붙인다: "Slack·이메일·ntfy"가 "…이메일 / ·ntfy"로 꺾였다.
// keep-all은 한글 사이만 막고 · 앞의 줄바꿈은 막지 않는다. " · "는 앞 공백을 줄바꿈 없는 공백(U+00A0)으로, "A·B"는 · 앞에 WORD JOINER(U+2060)를 넣는다.
// · 뒤에서는 그대로 줄을 바꿀 수 있다. 두 문자 모두 화면에 보이지 않는다.
// 두 낱말로 된 제품 이름과 용어("Docker Collector", "감사 로그")도 사이를 줄바꿈 없는 공백으로 바꿔 한 줄에 둔다.
const NBSP = ' '
const WJ = '⁠'
const TERMS = /\b(eBPF|Docker|OpenTelemetry) (Observer|Collector)\b|감사 로그/g
export const glue = (s: string) =>
  s
    .replace(/ ·/g, `${NBSP}·`)
    .replace(/([^\s ⁠])·/g, `$1${WJ}·`)
    .replace(TERMS, (m) => m.replace(' ', NBSP))

// 홈 frontmatter(hero·news·cards)의 문자열에 glue를 건다. 아이콘 SVG·링크·이미지 이름은 건드리지 않는다.
const SKIP = new Set(['icon', 'link', 'image'])
export function glueDeep<T>(v: T): T {
  if (typeof v === 'string') return glue(v) as T
  if (Array.isArray(v)) return v.map(glueDeep) as T
  if (v && typeof v === 'object')
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, SKIP.has(k) ? x : glueDeep(x)])) as T
  return v
}
