/** 새 비밀번호가 규칙에 맞지 않으면 그 이유. 최초 설정, 초대·재설정, 비밀번호 변경이 함께 쓴다. 서버(auth.go hashPassword)와 같다: 8자부터 72바이트까지. */
export function passwordError(password: string, label = '비밀번호'): string | undefined {
  if (password.length < 8) return `${label}를 8자 이상 입력하세요`;
  if (new TextEncoder().encode(password).length > 72) return '영문 72자, 한글 24자 이하로 입력하세요';
  return undefined;
}
