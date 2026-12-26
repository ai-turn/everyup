import { describeDeliveryError } from '../features/alerts/deliveryError';
import { ALLOW_PRIVATE_HOWTO, targetNotFound } from './addressErrors';

/**
 * 백엔드 `error.code` → 사용자 노출 메시지.
 *
 * 번역 사전이 아니라 백엔드 계약의 표시 매핑이다. 새 에러를 추가할 때는
 * `web/backend/internal/api/handlers/errors.go` 상수와 여기를 함께 고쳐야 한다.
 */
// 오류 문구는 무엇이 실패했는지와 다음 행동을 함께 말한다(DESIGN.md §7). 이 앱에서 `서버`는 사용자가
// 모니터링하는 서버이므로, EveryUp 자신의 실패는 `EveryUp 서버`·`EveryUp 데이터베이스`로 주어를 밝힌다.
const RETRY = '잠시 후 다시 시도하세요.';
const ERROR_MESSAGES: Record<string, string> = {
  DATABASE_ERROR: `EveryUp 데이터베이스 오류로 처리하지 못했습니다. ${RETRY}`,
  FETCH_ERROR: `데이터를 불러오지 못했습니다. ${RETRY}`,
  CREATE_ERROR: `만들지 못했습니다. ${RETRY}`,
  UPDATE_ERROR: `저장하지 못했습니다. ${RETRY}`,
  DELETE_ERROR: `삭제하지 못했습니다. ${RETRY}`,
  TOGGLE_ERROR: `상태를 바꾸지 못했습니다. ${RETRY}`,
  SECRET_ERROR: `EveryUp이 보안 정보를 처리하지 못했습니다. ${RETRY}`,
  HASH_ERROR: `EveryUp이 인증 정보를 처리하지 못했습니다. ${RETRY}`,
  TOKEN_ERROR: `EveryUp이 로그인 토큰을 만들지 못했습니다. ${RETRY}`,
  SEND_ERROR: '알림을 보내지 못했습니다. 채널 설정을 확인한 뒤 다시 시도하세요.',
  INVALID_CONFIG: '채널 설정이 올바르지 않습니다. 입력한 내용을 확인하세요.',
  QUERY_ERROR: `데이터를 조회하지 못했습니다. ${RETRY}`,
  INVALID_REQUEST: '요청 형식이 올바르지 않습니다. 페이지를 새로 고친 뒤 다시 시도하세요.',
  INVALID_INPUT: '입력값이 올바르지 않습니다. 입력한 내용을 확인하세요.',
  VALIDATION_ERROR: '입력값이 올바르지 않습니다. 입력한 내용을 확인하세요.',
  NOT_FOUND: '요청한 항목을 찾을 수 없습니다. 이미 삭제되었을 수 있습니다.',
  FORBIDDEN: '이 작업을 할 권한이 없습니다. 관리자에게 문의하세요.',
  CONFIG_UNAVAILABLE: `EveryUp 설정을 불러오지 못했습니다. ${RETRY}`,
  UPDATE_FAILED: `설정을 저장하지 못했습니다. ${RETRY}`,
  UNAUTHORIZED: '로그인이 필요합니다. 다시 로그인하세요.',
  INVALID_CREDENTIALS: '로그인 ID 또는 비밀번호가 올바르지 않습니다. 다시 입력하고, 비밀번호를 모르면 관리자에게 재설정 링크를 요청하세요.',
  ALREADY_SETUP: '초기 설정이 이미 끝났습니다. 이미 만든 관리자 계정으로 로그인하세요.',
  // 사용자·역할(handlers/users.go, middleware/jwtauth.go)
  ACCOUNT_LOCKED: '로그인에 10번 실패해 계정이 15분 동안 잠겼습니다. 15분 후 다시 시도하세요. 관리자에게 받은 재설정 링크로 비밀번호를 바꾸면 바로 풀립니다.',
  ACCOUNT_DISABLED: '비활성화된 계정입니다. 관리자에게 문의하세요.',
  READ_ONLY: '읽기 전용 계정은 바꿀 수 없습니다. 바꿔야 하면 관리자에게 요청하세요.',
  PASSWORD_CHANGE_REQUIRED: '임시 비밀번호를 먼저 바꾸세요.',
  WRONG_PASSWORD: '현재 비밀번호가 맞지 않습니다. 임시 비밀번호를 받았다면 그 값을 입력하세요.',
  LAST_ADMIN: '활성 관리자가 한 명은 남아야 합니다. 다른 사용자를 먼저 관리자로 바꾸세요.',
  SELF_CHANGE: '내 역할과 상태는 바꿀 수 없습니다. 다른 관리자에게 요청하세요.',
  USERNAME_TAKEN: '같은 이메일의 사용자가 이미 있습니다. 다른 이메일을 입력하세요.',
  USER_DISABLED: '비활성화된 사용자입니다. 먼저 다시 활성화하세요.',
  LINK_INVALID: '만료되었거나 이미 사용한 링크입니다. 관리자에게 새 링크를 요청하세요.',
  // UI가 부르는 제한은 로그인·링크 쪽이고 둘 다 15분 창이다(middleware/ratelimit.go).
  RATE_LIMITED: '시도가 너무 많습니다. 15분 후 다시 시도하세요.',
  HOST_NOT_FOUND: '호스트를 찾을 수 없습니다. 이미 삭제되었을 수 있습니다.',
  SERVICE_NOT_FOUND: '대상을 찾을 수 없습니다. 이미 삭제되었을 수 있습니다.',
  OBSERVED_SERVICE_NOT_FOUND: '앱 또는 컨테이너를 찾을 수 없습니다. 이미 삭제되었을 수 있습니다.',
  INFRASTRUCTURE_RESOURCE_NOT_FOUND: '인프라 리소스를 찾을 수 없습니다. 이미 삭제되었을 수 있습니다.',
  HOST_EXISTS: '이미 있는 호스트 ID입니다. 다른 ID를 입력하세요.',
  SERVICE_EXISTS: '이미 있는 ID입니다. 다른 ID를 입력하세요.',
  SERVER_NAME_TAKEN: '같은 이름의 서버가 이미 있습니다. 다른 이름을 입력하세요.',
  // 앱을 만드는 창은 이 오류 대신 이름 입력 아래에 있는 앱을 보인다(AppConnectForm). 여기 문구는 서버 옮기기가 쓴다.
  APP_NAME_TAKEN: '그 서버에는 같은 이름의 앱이 이미 있습니다. 다른 서버를 선택하세요.',
  // 서버 옮기기·합치기(handlers/servers.go serverWriteError). 서버 하나에 인프라 리소스와 Docker Collector는 하나씩이다.
  SERVER_HAS_INFRASTRUCTURE: '그 서버에는 이미 인프라 리소스가 있습니다. 다른 서버를 선택하세요.',
  SERVER_HAS_DOCKER: '그 서버에는 이미 Docker Collector가 있습니다. 다른 서버를 선택하세요.',
  SERVER_HAS_TWO_DOCKER: '두 서버 모두 Docker Collector가 있어서 합칠 수 없습니다. 서버 하나에 Docker Collector는 하나입니다.',
  INFRASTRUCTURE_SOURCE_REQUIRED: '호스트 지표를 받을 출처를 선택하세요.',
  SSRF_BLOCKED: '보안상 허용되지 않는 주소입니다. 외부에서 접속할 수 있는 다른 주소를 입력하세요.',
  // 업타임 모니터와 알림 채널(웹훅·이메일·ntfy)이 같은 스위치를 쓴다(netguard).
  PRIVATE_TARGET_BLOCKED: `내부 주소는 기본으로 막혀 있습니다. ${ALLOW_PRIVATE_HOWTO}.`,
  TARGET_NOT_FOUND: '주소를 찾지 못했습니다. EveryUp 컨테이너에서 찾을 수 있는 이름인지 확인하거나 IP 주소를 입력하세요.',
  METADATA_TARGET_BLOCKED: '링크 로컬·클라우드 메타데이터 주소는 쓸 수 없습니다. 다른 주소를 입력하세요.',
  // 상세 수집(handlers/instrumentation.go): Docker Collector가 앱 데이터를 받지 않는 수집 범위다.
  TELEMETRY_NOT_RECEIVED: '이 서버의 수집 범위에 API 요청을 먼저 추가하세요.',
  NO_COLLECTOR: '이 서버에서 수집 중인 정보가 없습니다.',
  // 지난 점검은 바꿀 수 없고 목록의 `다시 만들기`로 같은 설정의 새 점검을 만든다(handlers/maintenance.go).
  MAINTENANCE_ENDED: '이미 끝난 점검이라 바꿀 수 없습니다. 목록에서 그 점검의 메뉴를 열어 다시 만들기를 고르세요.',
  MAINTENANCE_NOT_ACTIVE: '진행 중인 점검이 아닙니다. 새로 고치면 최신 상태가 보입니다.',
  INCIDENT_RESOLVED: '이미 복구된 장애입니다. 새로 고치면 최신 상태가 보입니다.',
  COLLECT_FAILED: `시스템 정보를 수집하지 못했습니다. ${RETRY}`,
  UNKNOWN_ERROR: '처리하지 못했습니다. 다시 시도해도 같으면 EveryUp 서버 로그를 확인하세요.',
  // 클라이언트 쪽 분류(백엔드 코드가 아니다): 서버에 닿지 못한 요청, 코드 없이 5xx로 끝난 요청, 시간 제한에 걸린 요청.
  NETWORK_ERROR: 'EveryUp 서버에 연결하지 못했습니다. 네트워크 상태를 확인한 뒤 다시 시도하세요.',
  SERVER_ERROR: `EveryUp 서버에 오류가 생겼습니다. ${RETRY}`,
  // 응답이 REQUEST_TIMEOUT_MS(services/api/base.ts) 안에 오지 않았다.
  // 조회·저장·삭제 어디서나 쓰이므로 무엇을 못 했는지는 말하지 않는다.
  TIMEOUT: `EveryUp 서버의 응답이 늦습니다. ${RETRY}`,
};

// 앱이 직접 만든 오류 문구는 한국어다. 그 밖의 원문(서버의 영어 메시지, 브라우저의 `Failed to fetch`)은
// 사용자에게 그대로 보이지 않고 위 문구로 바꾼다(DESIGN.md §7 — 오류 배너의 설명은 사용자의 말이다).
const HANGUL = /[가-힣]/;
// fetch가 서버에 닿지 못하면 브라우저마다 다른 문구의 TypeError를 던진다(Chrome·Firefox·Safari).
const NETWORK_FAILURE = /Failed to fetch|NetworkError|Load failed|Network request failed/i;

/**
 * Structured API error that carries the error code from the backend.
 * Use `getErrorMessage(error)` to resolve a user-facing message.
 */
export class ApiError extends Error {
  code: string;
  status?: number;

  constructor(message: string, code: string, status?: number) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
  }
}

/**
 * Resolves a user-facing message from any error.
 *
 * Priority:
 * 1. ApiError with a known code → mapped message
 * 2. Network failure (fetch TypeError) → NETWORK_ERROR
 * 3. Any other error whose message the app wrote in Korean → that message
 * 4. ApiError with an unmapped code: 5xx → SERVER_ERROR, otherwise UNKNOWN_ERROR.
 *    The raw backend message is never shown.
 * 5. Anything else → UNKNOWN_ERROR
 */
export function getErrorMessage(error: unknown): string {
  // 발송 실패는 서버가 채널의 거절 사유(영어 원문)를 함께 보낸다. 아는 사유면 일반 문구 대신 그 사유를 말한다.
  if (error instanceof ApiError && error.code === 'SEND_ERROR') {
    const cause = describeDeliveryError(error.message);
    if (cause !== error.message) return `알림을 보내지 못했습니다. ${cause}.`;
  }
  if (error instanceof ApiError && error.code === 'TARGET_NOT_FOUND') {
    const text = targetNotFound(error.message);
    if (text) return `${text}.`;
  }
  if (error instanceof ApiError && error.code && error.code !== 'UNKNOWN_ERROR' && ERROR_MESSAGES[error.code]) {
    return ERROR_MESSAGES[error.code];
  }
  if (error instanceof TypeError && NETWORK_FAILURE.test(error.message)) {
    return ERROR_MESSAGES.NETWORK_ERROR;
  }
  if (error instanceof Error && HANGUL.test(error.message)) {
    return error.message;
  }
  if (error instanceof ApiError && error.status && error.status >= 500) {
    return ERROR_MESSAGES.SERVER_ERROR;
  }
  return ERROR_MESSAGES.UNKNOWN_ERROR;
}
