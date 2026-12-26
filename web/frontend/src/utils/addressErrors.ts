// 업타임·채널 저장과 알림 발송 실패(deliveryError.ts)가 같은 안내를 쓴다.
export const ALLOW_PRIVATE_SETTING = 'EVERYUP_ALLOW_PRIVATE_NETWORKS=true';
export const ALLOW_PRIVATE_HOWTO = `EveryUp 서버에서 docker-compose.yml과 같은 폴더의 .env에 ${ALLOW_PRIVATE_SETTING}를 추가하고 docker compose up -d를 실행하세요`;
/** 서버가 찾지 못한 이름의 안내. 원문(Go)에서 이름을 읽는다: `failed to resolve hostname 'db01'`, `lookup db01 on …: no such host`. */
export function targetNotFound(raw: string): string | null {
  const name = raw.match(/hostname '([^']+)'/)?.[1] ?? raw.match(/lookup (\S+?)(?: on \S+)?: no such host/)?.[1];
  return name ? `${name}의 주소를 찾지 못했습니다. EveryUp 컨테이너에서 찾을 수 있는 이름인지 확인하거나 IP 주소를 입력하세요` : null;
}
