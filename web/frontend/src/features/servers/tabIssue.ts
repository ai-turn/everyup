import type { StatusTone } from '../../components/common/statusTone';

export function tabIssue(tone?: StatusTone | null, label?: string) {
  return tone === 'error' || tone === 'warn'
    ? { tone, toneLabel: label ?? (tone === 'error' ? '장애' : '확인 필요') }
    : undefined;
}
