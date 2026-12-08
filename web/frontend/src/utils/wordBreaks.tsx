import { Fragment, type ReactNode } from 'react';

/**
 * 글 안의 가운뎃점 구분자. 양옆이 줄바꿈 없는 공백이라 점이 앞뒤 낱말에 붙는다: 줄 끝(`초과 ·`)이나 줄 머리(`· 수신 즉시`)에
 * 홀로 남지 않고, 줄은 점이 아닌 다른 낱말 사이에서 바뀐다(DESIGN.md §2.5).
 */
export const DOT = '\u00a0·\u00a0';

/**
 * 기계 문자열(이메일, IP, 경로)에 줄바꿈 자리를 넣는다: `@`·`/`·`:` 뒤, `.` 앞. `wrap-anywhere`는 아무 글자에서나
 * 끊어 `doyun@demo.ever` / `yup.dev`처럼 읽기 어려웠다. 이 자리로도 모자라면 칸의 `wrap-break-word`가 마지막으로 끊는다.
 */
export function withWordBreaks(text: string): ReactNode {
  const parts = text.split(/(?<=[@/:])|(?=\.)/);
  return parts.length < 2 ? text : parts.map((part, i) => <Fragment key={i}>{i > 0 && <wbr />}{part}</Fragment>);
}
