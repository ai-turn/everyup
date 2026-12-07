// 상태 모양의 종류. 색과 모양은 StatusShape 한 곳에서 정한다. 컴포넌트 파일에서 타입만 따로 두어 fast refresh 규칙을 피한다.
export type StatusTone = 'healthy' | 'warn' | 'error' | 'idle';
