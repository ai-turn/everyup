import { Fragment, type ReactNode } from 'react';

/**
 * 기계 문자열(이메일, IP, 경로)에 줄바꿈 자리를 넣는다: `@`·`/`·`:` 뒤, `.` 앞. `wrap-anywhere`는 아무 글자에서나
 * 끊어 `doyun@demo.ever` / `yup.dev`처럼 읽기 어려웠다. 이 자리로도 모자라면 칸의 `wrap-break-word`가 마지막으로 끊는다.
 */
export function withWordBreaks(text: string): ReactNode {
  const parts = text.split(/(?<=[@/:])|(?=\.)/);
  return parts.length < 2 ? text : parts.map((part, i) => <Fragment key={i}>{i > 0 && <wbr />}{part}</Fragment>);
}
