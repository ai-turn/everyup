import { INSTALL_QUESTIONS, type LogSources } from '../infrastructure/collectorCommands';
import { COLLECTED_FROM_NOW, SERVER_LOGS, collectorSignals } from './appSetups';

export type LogOs = 'linux' | 'windows';
export const OS_OPTIONS = [{ value: 'linux', label: 'Linux' }, { value: 'windows', label: 'Windows' }] as const satisfies readonly { value: LogOs; label: string }[];
export type LogKind = LogSources['kind'];

/** 운영체제마다 고를 수 있는 로그. 새 앱의 첫 값은 파일이다. */
export const LOG_KINDS = {
  linux: [{ value: 'file', label: '로그 파일' }, { value: 'unit', label: 'systemd 서비스' }],
  windows: [{ value: 'file', label: '로그 파일' }, { value: 'event', label: 'Windows 이벤트 로그' }],
} as const satisfies Record<LogOs, readonly { value: LogKind; label: string }[]>;

/** 설치 스크립트가 받는 이름(collector_install.ps1의 Encoding). */
export const LOG_ENCODINGS = [{ value: 'utf-8', label: 'UTF-8' }, { value: 'euc-kr', label: 'CP949 (EUC-KR)' }, { value: 'utf-16le', label: 'UTF-16' }] as const;

/** 서버 로그로 연결한 앱의 수신 확인에 보일 말. */
export const SERVER_LOG_RECEIPTS = {
  logHint: COLLECTED_FROM_NOW,
  questions: INSTALL_QUESTIONS,
  collector: collectorSignals(SERVER_LOGS),
};

/** 한 줄에 하나씩 적은 이름. */
export const logNames = (text: string) => [...new Set(text.split('\n').map(line => line.trim()).filter(Boolean))];

/** 명령을 만들 수 없는 이유. 파일과 서비스가 실제로 있는지는 서버에서 명령이 확인한다. */
export function logNamesError(names: string[], os: LogOs, kind: LogKind): string | undefined {
  if (kind === 'file' && names.some(name => !(os === 'linux' ? /^\// : /^([A-Za-z]:|\\\\[^\\]+)\\/).test(name))) {
    return os === 'linux' ? '/로 시작하는 전체 경로를 입력하세요' : 'C:\\처럼 드라이브로 시작하는 전체 경로를 입력하세요';
  }
  if (kind === 'unit' && names.some(name => !/^[\w:.@\\][\w:.@\\-]*$/.test(name))) return 'nginx처럼 서비스 이름만 입력하세요';
}
